import re
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

import enquiries
import lead_ops
import models
from alerts import alert_admin
from appointments import router as appointments_router
from auth import deliver, router as auth_router
from commission import router as commission_router
from dsa_admin import router as dsa_router
from documents import router as documents_router
from dsa_portal import router as partner_router
from db import Base, engine, get_db, migrate
from engine import evaluate
from lead_ops import router as lead_ops_router
from security import STAFF_ROLES, make_token, require_role, require_staff, verify_password

@asynccontextmanager
async def lifespan(app):
    Base.metadata.create_all(engine)
    migrate()  # adds new columns to old tables (SQLite create_all does not)
    yield


app = FastAPI(title="Paisa Business API", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173"], allow_methods=["*"], allow_headers=["*"])
app.include_router(auth_router)
app.include_router(dsa_router)
app.include_router(partner_router)
app.include_router(documents_router)
app.include_router(appointments_router)
app.include_router(commission_router)
app.include_router(lead_ops_router)


class EligibilityData(BaseModel):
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


class PortalApplyIn(BaseModel):
    lead_id: int


class LoginIn(BaseModel):
    email: str
    password: str


class StatusIn(BaseModel):
    status: Literal["New", "Applied", "Contacted", "Documents", "Login", "Credit Underwriting", "On Hold",
                    "Sanctioned", "Disbursed", "Rejected"]


def lead_dict(l, dsa_name=""):
    return {"id": l.id, "name": l.name, "phone": l.phone, "score": l.score, "temperature": l.temperature,
            "status": l.status, "source": l.source, "created_at": l.created_at.isoformat(), "details": l.details,
            "dsa_id": l.dsa_id, "dsa_name": dsa_name}


def check_phone(phone):
    if not re.fullmatch(r"[6-9]\d{9}", phone):
        raise HTTPException(422, "Enter a valid 10-digit mobile number")


# ---------------------------------------------------------------- customer side

@app.post("/api/portal/eligibility")
def portal_eligibility(body: EligibilityData, db: Session = Depends(get_db), user=Depends(require_role("customer"))):
    check_phone(body.phone)
    result = evaluate(body.model_dump())
    s = result["score"]
    lead = models.Lead(
        name=body.name.strip(),
        phone=body.phone,
        score=s,
        temperature="Hot" if s >= 70 else "Warm" if s >= 50 else "Cold",
                      source="referral" if user.referred_by else "customer_portal",
        dsa_id=user.referred_by,  # a customer who signed up through a partner link belongs to that partner
        user_id=user.id,
        details={"inputs": body.model_dump(exclude={"name", "phone"}), "result": result},
    )
    db.add(lead)
    db.commit()
    result["lead_id"] = lead.id
    return result


@app.post("/api/portal/apply")
def portal_apply(body: PortalApplyIn, db: Session = Depends(get_db), user=Depends(require_role("customer"))):
    lead = db.get(models.Lead, body.lead_id)
    if not lead or lead.user_id != user.id:
        raise HTTPException(404, "Lead not found")
    if lead.status == "New":
        lead.status = "Applied"
        db.commit()
    return {"ok": True}


@app.get("/api/portal/eligibility/latest")
def portal_latest_eligibility(db: Session = Depends(get_db), user=Depends(require_role("customer"))):
    lead = db.scalar(select(models.Lead).where(models.Lead.user_id == user.id).order_by(models.Lead.id.desc()))
    if not lead:
        return None
    res = (lead.details or {}).get("result", {})
    return {"score": lead.score, "temperature": lead.temperature, "band": res.get("band"),
            "approx_amount_lakh": res.get("approx_amount_lakh"), "created_at": lead.created_at.isoformat()}

# ------------------------------------------------------------------ staff side

@app.post("/api/auth/login")
def login(body: LoginIn, db: Session = Depends(get_db)):
    email = body.email.strip().lower()
    user = db.scalar(select(models.User).where(func.lower(models.User.email) == email))
    ok = False
    if user and user.password_hash and user.role in STAFF_ROLES and user.status == "active":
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
    leads = list(db.scalars(stmt))
    dsa_ids = {l.dsa_id for l in leads if l.dsa_id}
    names = dict(db.execute(select(models.User.id, models.User.name).where(models.User.id.in_(dsa_ids))).all()) if dsa_ids else {}
    more = lead_ops.extras(db, [l.id for l in leads])  # assignee and next follow-up of each lead
    return [{**lead_dict(l, names.get(l.dsa_id, "")), **more[l.id]} for l in leads]


@app.get("/api/stats")
def stats(db: Session = Depends(get_db), _staff: dict = Depends(require_staff)):
    total = db.scalar(select(func.count(models.Lead.id))) or 0
    by_temperature = dict(db.execute(select(models.Lead.temperature, func.count(models.Lead.id)).group_by(models.Lead.temperature)).all())
    by_status = dict(db.execute(select(models.Lead.status, func.count(models.Lead.id)).group_by(models.Lead.status)).all())
    return {"total": total, "by_temperature": by_temperature, "by_status": by_status}


@app.patch("/api/leads/{lead_id}")
def update_lead(lead_id: int, body: StatusIn, db: Session = Depends(get_db), staff=Depends(require_staff)):
    lead = db.get(models.Lead, lead_id)
    if not lead:
        raise HTTPException(404, "Lead not found")
    if lead.status == "Disbursed" and body.status != "Disbursed":
        if db.scalar(select(models.Commission.id).where(models.Commission.lead_id == lead.id)):
            raise HTTPException(409, "This lead has a commission entry. Cancel the pending commission first (Commissions tab).")
    if body.status == "Disbursed" and lead.dsa_id and lead.status != "Disbursed":
        raise HTTPException(409, "Use the Disbursed form to record the amount, so the partner commission is created.")
    old = lead.status
    lead.status = body.status
    if old != body.status:
        lead_ops.log_event(db, lead.id, "status", f"Status changed: {old} → {body.status}", staff)
    db.commit()
    return lead_dict(lead)


# ------------------------------------------------------------------- enquiries

class EnquiryIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    phone: str
    kind: Literal["loan", "partner", "other"] = "loan"
    message: str = Field(default="", max_length=1000)


class DoneIn(BaseModel):
    done: bool


def enq_dict(e):
    return {"id": e.id, "name": e.name, "phone": e.phone, "kind": e.kind, "message": e.message,
            "done": e.done, "created_at": e.created_at.isoformat()}


@app.post("/api/enquiry")
def create_enquiry(body: EnquiryIn, db: Session = Depends(get_db)):
    check_phone(body.phone)
    name = body.name.strip()
    if not name:
        raise HTTPException(422, "Please enter your name")
    db.add(enquiries.Enquiry(name=name, phone=body.phone, kind=body.kind, message=body.message.strip()))
    db.commit()
    return {"ok": True}


@app.get("/api/enquiries")
def list_enquiries(db: Session = Depends(get_db), _staff=Depends(require_staff)):
    stmt = select(enquiries.Enquiry).order_by(enquiries.Enquiry.created_at.desc(), enquiries.Enquiry.id.desc()).limit(500)
    return [enq_dict(e) for e in db.scalars(stmt)]


@app.patch("/api/enquiries/{enq_id}")
def update_enquiry(enq_id: int, body: DoneIn, db: Session = Depends(get_db), _staff=Depends(require_staff)):
    e = db.get(enquiries.Enquiry, enq_id)
    if not e:
        raise HTTPException(404, "Enquiry not found")
    e.done = body.done
    db.commit()
    return enq_dict(e)

# ---------------------------------------------------------------- applications

LOAN_TYPES = Literal["Business Loan", "CC / OD", "LAP / LRD", "Machinery Finance", "Project Funding"]
APP_STATUSES = Literal["Submitted", "Under Review", "Documents Needed", "Approved", "Rejected", "Disbursed"]


class ApplicationIn(BaseModel):
    loan_type: LOAN_TYPES
    amount: float = Field(gt=0, le=500)  # in lakh
    tenure_months: int = Field(ge=1, le=360)
    purpose: str = Field(default="", max_length=500)
    business_name: str = Field(min_length=1, max_length=200)
    business_type: str = Field(default="", max_length=50)
    city: str = Field(default="", max_length=100)
    name: str = Field(min_length=1, max_length=200)
    phone: str


class AppStatusIn(BaseModel):
    status: APP_STATUSES
    note: str = Field(default="", max_length=300)


def app_dict(a, email=""):
    return {"id": a.id, "loan_type": a.loan_type, "amount": a.amount, "tenure_months": a.tenure_months,
            "purpose": a.purpose, "business_name": a.business_name, "business_type": a.business_type,
            "city": a.city, "name": a.name, "phone": a.phone, "email": email, "status": a.status,
            "created_at": a.created_at.isoformat()}


@app.post("/api/portal/applications")
def create_application(body: ApplicationIn, db: Session = Depends(get_db), user=Depends(require_role("customer"))):
    check_phone(body.phone)
    a = models.Application(
        user_id=user.id, loan_type=body.loan_type, amount=body.amount, tenure_months=body.tenure_months,
        purpose=body.purpose.strip(), business_name=body.business_name.strip(),
        business_type=body.business_type.strip(), city=body.city.strip(),
        name=body.name.strip(), phone=body.phone,
    )
    db.add(a)
    db.flush()
    db.add(models.StatusHistory(application_id=a.id, old_status="", new_status="Submitted", note=""))
    db.commit()
    alert_admin(
        f"New loan application #{a.id} from {a.name}",
        f"{a.name} ({a.phone}, {user.email}) applied for {a.loan_type}, Rs {a.amount} lakh for {a.tenure_months} months.\n"
        f"Business: {a.business_name}, {a.city}\n\nOpen the admin panel to review it.",
    )
    return app_dict(a, user.email)


@app.get("/api/portal/applications")
def my_applications(db: Session = Depends(get_db), user=Depends(require_role("customer"))):
    stmt = select(models.Application).where(models.Application.user_id == user.id).order_by(models.Application.id.desc())
    return [app_dict(a, user.email) for a in db.scalars(stmt)]


@app.get("/api/portal/applications/{app_id}/history")
def application_history(app_id: int, db: Session = Depends(get_db), user=Depends(require_role("customer"))):
    a = db.get(models.Application, app_id)
    if not a or a.user_id != user.id:
        raise HTTPException(404, "Application not found")
    rows = db.scalars(
        select(models.StatusHistory).where(models.StatusHistory.application_id == a.id).order_by(models.StatusHistory.id)
    ).all()
    if not rows:  # older applications made before history existed
        return [{"id": 0, "old_status": "", "new_status": "Submitted", "note": "", "created_at": a.created_at.isoformat()}]
    return [{"id": r.id, "old_status": r.old_status, "new_status": r.new_status, "note": r.note,
             "created_at": r.created_at.isoformat()} for r in rows]


@app.get("/api/applications")
def list_applications(db: Session = Depends(get_db), _staff: dict = Depends(require_staff)):
    stmt = (select(models.Application, models.User.email)
            .join(models.User, models.User.id == models.Application.user_id)
            .order_by(models.Application.id.desc()).limit(500))
    return [app_dict(a, email) for a, email in db.execute(stmt).all()]


@app.patch("/api/applications/{app_id}")
def update_application(app_id: int, body: AppStatusIn, db: Session = Depends(get_db), _staff: dict = Depends(require_staff)):
    a = db.get(models.Application, app_id)
    if not a:
        raise HTTPException(404, "Application not found")
    note = body.note.strip()
    if body.status == a.status and not note:
        return app_dict(a)
    old = a.status
    a.status = body.status
    db.add(models.StatusHistory(application_id=a.id, old_status=old, new_status=body.status, note=note))
    db.commit()

    # email to the customer. In dev mode (no Resend key) this only prints in the terminal.
    owner = db.get(models.User, a.user_id)
    if owner and owner.email:
        lines = [f"Hello {a.name},", "", f"The status of your application #{a.id} ({a.loan_type}) is now: {a.status}."]
        if note:
            lines += ["", f"Note from our team: {note}"]
        lines += ["", "Log in to your Paisa Business account to see the full details."]
        try:
            deliver(owner.email, f"Your application #{a.id} is now {a.status}", "\n".join(lines))
        except Exception as e:  # a mail problem must never block the status change
            print(f"[EMAIL FAILED] {e}")
    return app_dict(a)