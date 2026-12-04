"""Email OTP login and signup for customers and DSA partners (no passwords).
Staff and admin keep their password login (/api/auth/login in main.py)."""
import hashlib
import hmac
import os
import re
import secrets
import time
import uuid
from datetime import datetime, timezone
from typing import Literal, Optional

import httpx
import jwt
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

import agreement_text
import dsa_kyc
import models
from db import get_db
from security import SECRET, STAFF_ROLES, current_user, make_token

router = APIRouter(prefix="/api/auth", tags=["auth"])

OTP_DEV = os.getenv("OTP_DEV", "0") == "1"  # dev only: returns the code in the response. Keep 0 in production
RESEND_API_KEY = os.getenv("RESEND_API_KEY", "")
MAIL_FROM = os.getenv("MAIL_FROM", "Paisa Business <onboarding@resend.dev>")  # resend.dev works only for your own email
SIGNUP_KEY = SECRET + "-signup"  # separate key: a signup token can never act as a login token

OTP_TTL = 600        # code valid for 10 minutes
MAX_TRIES = 5        # wrong guesses allowed per code
RESEND_GAP = 30      # seconds between two codes for the same email
MAX_PER_HOUR = 5     # codes per email per hour
SIGNUP_TTL = 1800    # 30 minutes to finish signup (a partner needs time to pick the KYC files)

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class EmailIn(BaseModel):
    email: str


class VerifyIn(BaseModel):
    email: str
    code: str


class SignupIn(BaseModel):
    signup_token: str
    name: str = Field(min_length=2, max_length=200)
    phone: str
    role: Literal["customer", "dsa"]
    ref: str = Field(default="", max_length=20)


def clean_email(raw):
    email = raw.strip().lower()
    if len(email) > 200 or not EMAIL_RE.match(email):
        raise HTTPException(422, "Enter a valid email address")
    return email


def code_hash(email, code):
    return hmac.new(SECRET.encode(), f"{email}:{code}".encode(), hashlib.sha256).hexdigest()


def user_dict(u):
    return {"id": u.id, "email": u.email, "name": u.name, "phone": u.phone, "role": u.role, "status": u.status}


def deliver(to, subject, text):
    """Send one plain-text email through Resend. Without an API key it only prints (dev mode)."""
    if not RESEND_API_KEY:
        print(f"[DEV EMAIL] to={to} | {subject}\n{text}")
        return
    try:
        r = httpx.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {RESEND_API_KEY}"},
            json={"from": MAIL_FROM, "to": [to], "subject": subject, "text": text},
            timeout=10,
        )
        r.raise_for_status()
    except httpx.HTTPError:
        raise HTTPException(502, "We could not send the email. Please try again")


def send_code(email, code):
    deliver(
        email,
        f"{code} is your Paisa Business login code",
        f"Your Paisa Business login code is {code}. It is valid for 10 minutes. If you did not ask for it, ignore this email.",
    )


def signup_token_for(email, now):
    return jwt.encode({"email": email, "exp": now + SIGNUP_TTL}, SIGNUP_KEY, algorithm="HS256")


def signup_email(token):
    try:
        return jwt.decode(token, SIGNUP_KEY, algorithms=["HS256"])["email"]
    except (jwt.PyJWTError, KeyError):
        raise HTTPException(401, "Please verify your email again")


def check_phone(phone):
    if not re.fullmatch(r"[6-9]\d{9}", phone):
        raise HTTPException(422, "Enter a valid 10-digit mobile number")


def referrer_id(db, ref):
    """Id of the approved partner who owns this referral code, or None. A wrong code never blocks a signup."""
    code = (ref or "").strip().upper()
    if not code:
        return None
    owner = db.scalar(select(models.User).where(
        models.User.referral_code == code, models.User.role == "dsa", models.User.status == "active"))
    return owner.id if owner else None


def issue_code(db, email, sender):
    """Makes and emails a new 6-digit code (with the resend gap and hourly limit). Returns the code."""
    if not RESEND_API_KEY and not OTP_DEV:
        raise HTTPException(503, "Email service is not set up yet")
    now = int(time.time())
    last = db.scalar(select(models.EmailOtp).where(models.EmailOtp.email == email).order_by(models.EmailOtp.id.desc()).limit(1))
    if last and now - last.created_ts < RESEND_GAP:
        raise HTTPException(429, f"Please wait {RESEND_GAP} seconds before asking for a new code")
    recent = db.scalar(select(func.count(models.EmailOtp.id)).where(models.EmailOtp.email == email, models.EmailOtp.created_ts > now - 3600))
    if recent >= MAX_PER_HOUR:
        raise HTTPException(429, "Too many codes requested. Please try again after an hour")
    code = f"{secrets.randbelow(1_000_000):06d}"
    sender(email, code)
    db.add(models.EmailOtp(email=email, code_hash=code_hash(email, code), created_ts=now, expires_ts=now + OTP_TTL))
    db.commit()
    return code


def send_sign_code(email, code):
    deliver(
        email,
        f"{code} is your Paisa Business agreement signing code",
        f"Your code to sign the Paisa Business Partner Agreement is {code}. It is valid for 10 minutes. If you did not ask for it, ignore this email.",
    )


def consume_code(db, email, code):
    """Checks a 6-digit email code and marks it used. Same rules as /email/verify."""
    now = int(time.time())
    rec = db.scalar(select(models.EmailOtp).where(models.EmailOtp.email == email, models.EmailOtp.used == False).order_by(models.EmailOtp.id.desc()).limit(1))  # noqa: E712
    if not rec or now > rec.expires_ts:
        raise HTTPException(400, "Enter the signing code from your email. If it has expired, ask for a new one")
    if rec.attempts >= MAX_TRIES:
        raise HTTPException(429, "Too many wrong attempts. Please ask for a new code")
    rec.attempts += 1
    if not hmac.compare_digest(rec.code_hash, code_hash(email, (code or "").strip())):
        db.commit()
        if rec.attempts >= MAX_TRIES:
            raise HTTPException(429, "Too many wrong attempts. Please ask for a new code")
        raise HTTPException(400, "Wrong signing code")
    rec.used = True
    db.commit()


def client_ip(request):
    fwd = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    return (fwd or (request.client.host if request.client else ""))[:45]


@router.post("/email/request")
def email_request(body: EmailIn, db: Session = Depends(get_db)):
    email = clean_email(body.email)
    code = issue_code(db, email, send_code)
    return {"sent": True, **({"dev_otp": code} if OTP_DEV else {})}


@router.get("/agreement")
def get_agreement():
    """The agreement text shown on the partner signup form."""
    return agreement_text.as_dict()


class SignRequestIn(BaseModel):
    signup_token: str


@router.post("/sign/request")
def sign_request(body: SignRequestIn, db: Session = Depends(get_db)):
    """Emails the code a partner types to sign the agreement."""
    email = signup_email(body.signup_token)
    code = issue_code(db, email, send_sign_code)
    return {"sent": True, **({"dev_otp": code} if OTP_DEV else {})}


@router.post("/email/verify")
def email_verify(body: VerifyIn, db: Session = Depends(get_db)):
    email = clean_email(body.email)
    now = int(time.time())
    rec = db.scalar(select(models.EmailOtp).where(models.EmailOtp.email == email, models.EmailOtp.used == False).order_by(models.EmailOtp.id.desc()).limit(1))  # noqa: E712
    if not rec or now > rec.expires_ts:
        raise HTTPException(400, "Code expired. Please ask for a new one")
    if rec.attempts >= MAX_TRIES:
        raise HTTPException(429, "Too many wrong attempts. Please ask for a new code")
    rec.attempts += 1
    if not hmac.compare_digest(rec.code_hash, code_hash(email, body.code.strip())):
        db.commit()
        if rec.attempts >= MAX_TRIES:
            raise HTTPException(429, "Too many wrong attempts. Please ask for a new code")
        raise HTTPException(400, "Wrong code")
    rec.used = True
    db.commit()

    user = db.scalar(select(models.User).where(func.lower(models.User.email) == email))
    if user:
        if user.role in STAFF_ROLES:
            raise HTTPException(403, "Staff accounts log in from the admin page")
        if user.status == "blocked":
            raise HTTPException(403, "This account has been blocked. Please contact us")
        if user.role == "dsa" and user.status == "rejected":
            # a rejected partner is not logged in: they get a chance to fix the KYC and apply again
            p = db.scalar(select(models.DSAProfile).where(models.DSAProfile.user_id == user.id))
            return {"reapply": True, "signup_token": signup_token_for(email, now), "name": user.name,
                    "phone": user.phone, "reject_reason": p.reject_reason if p else ""}
        return {"token": make_token(user.id, user.role), "user": user_dict(user)}
    return {"new_user": True, "signup_token": signup_token_for(email, now)}


@router.post("/signup")
def signup(body: SignupIn, db: Session = Depends(get_db)):
    """Customer signup. A partner (DSA) signs up with KYC through /signup/partner instead."""
    email = signup_email(body.signup_token)
    check_phone(body.phone)
    if body.role == "dsa":
        raise HTTPException(422, "Partner signup needs KYC details. Please fill the partner form")
    user = models.User(email=email, name=body.name.strip(), phone=body.phone, role="customer", status="active",
                       referred_by=referrer_id(db, body.ref))
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "An account with this email already exists. Please log in")
    return {"token": make_token(user.id, user.role), "user": user_dict(user)}


@router.post("/signup/partner")
def signup_partner(
    request: Request,
    signup_token: str = Form(...),
    name: str = Form(...),
    phone: str = Form(...),
    firm_name: str = Form(...),
    city: str = Form(...),
    state: str = Form(...),
    pan: str = Form(...),
    aadhaar_last4: str = Form(...),
    gst: str = Form(""),
    bank_holder: str = Form(...),
    bank_account: str = Form(...),
    ifsc: str = Form(...),
    dob: str = Form(""),
    gender: str = Form(""),
    category: str = Form(""),
    experience_years: str = Form(""),
    address: str = Form(""),
    pincode: str = Form(""),
    address_proof_type: str = Form(""),
    signed_name: str = Form(""),
    sign_code: str = Form(""),
    agreement_version: str = Form(""),
    ref: str = Form(""),
    pan_file: Optional[UploadFile] = File(None),
    aadhaar_front: Optional[UploadFile] = File(None),
    aadhaar_back: Optional[UploadFile] = File(None),
    address_proof_file: Optional[UploadFile] = File(None),
    photo: Optional[UploadFile] = File(None),
    cheque_file: Optional[UploadFile] = File(None),
    gst_file: Optional[UploadFile] = File(None),
    db: Session = Depends(get_db),
):
    """Partner (DSA) signup with KYC details and documents in one request.
    The account stays 'pending' and no login token is given: the partner can log in after an admin approves.
    A rejected partner can call this again with the same email: the same account gets the new KYC and goes back to 'pending'."""
    email = signup_email(signup_token)
    name = " ".join(name.split())
    if len(name) < 2:
        raise HTTPException(422, "Enter your name")
    check_phone(phone)
    kyc = dsa_kyc.clean_kyc({
        "firm_name": firm_name, "city": city, "state": state, "pan": pan, "aadhaar_last4": aadhaar_last4,
        "gst": gst, "bank_holder": bank_holder, "bank_account": bank_account, "ifsc": ifsc,
        "dob": dob, "gender": gender, "category": category, "experience_years": experience_years,
        "address": address, "pincode": pincode, "address_proof_type": address_proof_type,
    })
    files = dsa_kyc.read_all({
        "pan": pan_file, "aadhaar_front": aadhaar_front, "aadhaar_back": aadhaar_back,
        "address_proof": address_proof_file, "photo": photo, "cheque": cheque_file, "gst": gst_file,
    })

    existing = db.scalar(select(models.User).where(func.lower(models.User.email) == email))
    if existing and not (existing.role == "dsa" and existing.status == "rejected"):
        raise HTTPException(409, "An account with this email already exists. Please log in")
    again = existing is not None

    # the electronic signature: the agreement version that was shown, the name typed as signature, and the email code
    if agreement_version != agreement_text.VERSION:
        raise HTTPException(409, "The agreement was updated. Please reload the page and read it again")
    if "".join(signed_name.lower().split()) != "".join(name.lower().split()):
        raise HTTPException(422, "Type your name exactly as you entered it in step 1 to sign")
    consume_code(db, email, sign_code)
    signed_at = datetime.now(timezone.utc)
    kyc.update(agreement_accepted=True, agreement_accepted_at=signed_at, agreement_version=agreement_text.VERSION)

    uid = None
    new_names = []
    old_names = []
    try:
        if again:
            user = existing
            uid = user.id
            if not user.referral_code:
                user.referral_code = f"PB{uid:04d}"
            old_docs = list(db.scalars(select(models.DSADocument).where(models.DSADocument.user_id == uid)))
            old_names = [d.stored_name for d in old_docs]
            for d in old_docs:
                db.delete(d)
            user.name = name
            user.phone = phone
            user.status = "pending"
            profile = db.scalar(select(models.DSAProfile).where(models.DSAProfile.user_id == uid))
            if profile:
                for k, v in kyc.items():
                    setattr(profile, k, v)
                profile.reject_reason = ""
            else:
                db.add(models.DSAProfile(user_id=uid, **kyc))
        else:
            user = models.User(email=email, name=name, phone=phone, role="dsa", status="pending",
                               referred_by=referrer_id(db, ref))
            db.add(user)
            db.flush()
            uid = user.id
            user.referral_code = f"PB{uid:04d}"
            db.add(models.DSAProfile(user_id=uid, **kyc))
        new_names = dsa_kyc.save_files(db, uid, files)
        # the signed copy and its record. A reapply adds a new row: the old signatures stay as history
        signed_name_clean = " ".join(signed_name.split())
        digest = agreement_text.text_hash()
        copy_name = f"agreement-{uuid.uuid4().hex}.html"
        (dsa_kyc.KYC_DIR / str(uid)).mkdir(parents=True, exist_ok=True)
        (dsa_kyc.KYC_DIR / str(uid) / copy_name).write_text(
            agreement_text.signed_copy_html(signed_name_clean, email, signed_at, client_ip(request), agreement_text.VERSION, digest),
            encoding="utf-8")
        new_names.append(copy_name)
        db.add(models.DSAAgreement(
            user_id=uid, version=agreement_text.VERSION, text_hash=digest, signed_name=signed_name_clean, email=email,
            ip=client_ip(request), user_agent=(request.headers.get("user-agent") or "")[:300], signed_at=signed_at, copy_name=copy_name))
        db.commit()
    except IntegrityError:
        db.rollback()
        if uid:
            dsa_kyc.remove_named(uid, new_names) if again else dsa_kyc.remove_files(uid)
        raise HTTPException(409, "An account with this email already exists. Please log in")
    except Exception as e:
        db.rollback()
        if uid:
            dsa_kyc.remove_named(uid, new_names) if again else dsa_kyc.remove_files(uid)
        print(f"[PARTNER SIGNUP FAILED] {e}")
        raise HTTPException(500, "We could not save your application. Please try again")

    if again:
        dsa_kyc.remove_named(uid, old_names)  # the new application is saved, the old files are not needed

    # both emails are best effort: a mail problem must never undo the signup
    try:
        deliver(email, "We received your Paisa Business partner application",
                f"Hello {name},\n\nWe received your partner application and KYC documents. Our team will review them and email you once your account is approved. You can log in after that.\n\n"
                f"You signed the Partner Agreement ({agreement_text.VERSION}) electronically on {agreement_text.when_text(signed_at)}. This is a copy of what you signed:\n\n{agreement_text.plain_text()}\n\nPaisa Business")
    except Exception as e:
        print(f"[EMAIL FAILED] {e}")
    try:
        from alerts import alert_admin  # imported here because alerts.py imports this file
        alert_admin(
            f"{'Partner applied again' if again else 'New partner application'}: {name}",
            f"{name} ({phone}, {email}) {'applied again after a rejection' if again else 'applied as a partner'}.\n"
            f"Firm: {kyc['firm_name']}, {kyc['city']} | Category: {kyc['category']}\n\nOpen the admin panel, Partners tab, to review the KYC documents.",
        )
    except Exception as e:
        print(f"[ALERT FAILED] {e}")
    return {"pending": True, "email": email}


@router.get("/me")
def me(user: models.User = Depends(current_user)):
    return user_dict(user)