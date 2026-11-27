import hmac
import os
import re
import secrets
import time
from contextlib import asynccontextmanager
from typing import Literal

import jwt
from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

import models
from db import Base, engine, get_db
from engine import evaluate
from security import SECRET, make_token, require_staff, verify_password


@asynccontextmanager
async def lifespan(app):
    Base.metadata.create_all(engine)
    yield


app = FastAPI(title="Paisa Business API", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173"], allow_methods=["*"], allow_headers=["*"])


class Eligibility(BaseModel):
    vintage_years: float = Field(ge=0)
    turnover: float = Field(ge=0)
    existing_emi: float = Field(ge=0)
    avg_balance: float = Field(ge=0)
    net_profit: float = Field(ge=0)
    cibil: int = Field(ge=300, le=900)
    collateral: Literal["property", "machinery", "none"]
    purpose: Literal["working_capital", "machinery", "new_project", "expansion"]
    funding_required: float = Field(gt=0)
    gst_filed: bool
    name: str = Field(min_length=1, max_length=200)
    phone: str
    otp_token: str


class LoginIn(BaseModel):
    email: str
    password: str


class StatusIn(BaseModel):
    status: Literal["New", "Applied", "Contacted", "Documents", "Login", "Sanctioned", "Disbursed", "Rejected"]


def lead_dict(l):
    return {"id": l.id, "name": l.name, "phone": l.phone, "score": l.score, "temperature": l.temperature,
            "status": l.status, "created_at": l.created_at.isoformat(), "details": l.details}


OTP_KEY = SECRET + "-otp"  # separate key so an OTP token can never act as an admin token
OTP_DEV = os.getenv("OTP_DEV", "0") == "1"  # dev only: shows OTP on screen. Keep 0 in production
OTPS = {}  # in-memory for now; use Redis or the database in production


class PhoneIn(BaseModel):
    phone: str


class VerifyIn(BaseModel):
    phone: str
    code: str


class ApplyIn(BaseModel):
    lead_id: int
    otp_token: str


def check_phone(phone):
    if not re.fullmatch(r"[6-9]\d{9}", phone):
        raise HTTPException(422, "Enter a valid 10-digit mobile number")


def phone_from_token(token):
    try:
        payload = jwt.decode(token, OTP_KEY, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(401, "Phone not verified. Please verify the OTP again")
    return payload["phone"]


# ---------------------------------------------------------------- customer side

@app.post("/api/otp/send")
def otp_send(body: PhoneIn):
    check_phone(body.phone)
    old = OTPS.get(body.phone)
    if old and time.time() - old["sent"] < 30:
        raise HTTPException(429, "Please wait 30 seconds before asking for a new OTP")
    code = f"{secrets.randbelow(1_000_000):06d}"
    OTPS[body.phone] = {"code": code, "exp": time.time() + 300, "tries": 0, "sent": time.time()}
    if OTP_DEV:
        print(f"[DEV OTP] {body.phone}: {code}")
    # TODO: send the code by SMS (MSG91 / Twilio) before going live
    return {"sent": True, **({"dev_otp": code} if OTP_DEV else {})}


@app.post("/api/otp/verify")
def otp_verify(body: VerifyIn):
    rec = OTPS.get(body.phone)
    if not rec or time.time() > rec["exp"]:
        raise HTTPException(400, "OTP expired. Please ask for a new one")
    rec["tries"] += 1
    if rec["tries"] > 5:
        OTPS.pop(body.phone, None)
        raise HTTPException(429, "Too many wrong attempts. Please ask for a new OTP")
    if not hmac.compare_digest(rec["code"], body.code.strip()):
        raise HTTPException(400, "Wrong OTP")
    OTPS.pop(body.phone, None)
    token = jwt.encode({"phone": body.phone, "exp": int(time.time()) + 1800}, OTP_KEY, algorithm="HS256")
    return {"otp_token": token}


@app.post("/api/eligibility")
def eligibility(body: Eligibility, db: Session = Depends(get_db)):
    check_phone(body.phone)
    if phone_from_token(body.otp_token) != body.phone:
        raise HTTPException(401, "This OTP was verified for a different number")
    result = evaluate(body.model_dump())
    s = result["score"]
    lead = models.Lead(
        name=body.name,
        phone=body.phone,
        score=s,
        temperature="Hot" if s >= 70 else "Warm" if s >= 50 else "Cold",
        details={"inputs": body.model_dump(exclude={"name", "phone", "otp_token"}), "result": result},
    )
    db.add(lead)
    db.commit()
    result["lead_id"] = lead.id
    return result


@app.post("/api/apply")
def apply(body: ApplyIn, db: Session = Depends(get_db)):
    phone = phone_from_token(body.otp_token)
    lead = db.get(models.Lead, body.lead_id)
    if not lead or lead.phone != phone:
        raise HTTPException(404, "Lead not found")
    if lead.status == "New":
        lead.status = "Applied"
        db.commit()
    return {"ok": True}


# ------------------------------------------------------------------ staff side

@app.post("/api/auth/login")
def login(body: LoginIn, db: Session = Depends(get_db)):
    email = body.email.strip().lower()
    user = db.scalar(select(models.User).where(func.lower(models.User.email) == email))
    ok = False
    if user:
        try:
            ok = verify_password(body.password, user.password_hash)
        except ValueError:
            ok = False
    if not ok:
        raise HTTPException(401, "Wrong email or password")
    return {"token": make_token(user.id, user.role)}


@app.get("/api/leads")
def list_leads(
    q: str = "",
    temperature: str = "",
    status: str = "",
    db: Session = Depends(get_db),
    _staff: dict = Depends(require_staff),
):
    stmt = select(models.Lead)
    q = q.strip()
    if q:
        like = f"%{q}%"
        stmt = stmt.where(or_(models.Lead.name.ilike(like), models.Lead.phone.like(like)))
    if temperature in ("Hot", "Warm", "Cold"):
        stmt = stmt.where(models.Lead.temperature == temperature)
    if status:
        stmt = stmt.where(models.Lead.status == status)
    stmt = stmt.order_by(models.Lead.created_at.desc(), models.Lead.id.desc()).limit(500)
    return [lead_dict(l) for l in db.scalars(stmt)]


@app.get("/api/stats")
def stats(db: Session = Depends(get_db), _staff: dict = Depends(require_staff)):
    total = db.scalar(select(func.count(models.Lead.id))) or 0
    by_temperature = dict(db.execute(select(models.Lead.temperature, func.count(models.Lead.id)).group_by(models.Lead.temperature)).all())
    by_status = dict(db.execute(select(models.Lead.status, func.count(models.Lead.id)).group_by(models.Lead.status)).all())
    return {"total": total, "by_temperature": by_temperature, "by_status": by_status}


@app.patch("/api/leads/{lead_id}")
def update_lead(lead_id: int, body: StatusIn, db: Session = Depends(get_db), _staff: dict = Depends(require_staff)):
    lead = db.get(models.Lead, lead_id)
    if not lead:
        raise HTTPException(404, "Lead not found")
    lead.status = body.status
    db.commit()
    return lead_dict(lead)