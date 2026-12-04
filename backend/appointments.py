import re
from datetime import date, datetime, time, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

import models
from alerts import alert_admin
from db import get_db
from security import require_role, require_staff

router = APIRouter()

IST = timezone(timedelta(hours=5, minutes=30))
OPEN_HOUR, CLOSE_HOUR = 10, 18          # 10:00 to 18:00
SLOTS = [f"{h:02d}:{m:02d}" for h in range(OPEN_HOUR, CLOSE_HOUR) for m in (0, 30)]
MAX_DAYS_AHEAD = 30
MAX_ACTIVE = 3
ACTIVE = ("Booked", "Confirmed")

PURPOSES = Literal["Loan guidance", "Document help", "Application follow-up", "Other"]
APPT_STATUSES = Literal["Booked", "Confirmed", "Completed", "Cancelled"]


class BookIn(BaseModel):
    appt_date: str
    slot: str
    purpose: PURPOSES
    phone: str
    note: str = Field(default="", max_length=300)


class ApptStatusIn(BaseModel):
    status: APPT_STATUSES


def parse_date(s: str) -> date:
    try:
        return date.fromisoformat(s)
    except ValueError:
        raise HTTPException(422, "Invalid date")


def free_slots(d: date, db: Session) -> list[str]:
    now = datetime.now(IST)
    if d < now.date() or d > now.date() + timedelta(days=MAX_DAYS_AHEAD) or d.weekday() == 6:
        return []
    taken = set(db.scalars(
        select(models.Appointment.slot).where(
            models.Appointment.appt_date == d.isoformat(),
            models.Appointment.status.in_(ACTIVE),
        )
    ))
    out = []
    for s in SLOTS:
        if s in taken:
            continue
        if d == now.date():
            h, m = map(int, s.split(":"))
            if datetime.combine(d, time(h, m), tzinfo=IST) < now + timedelta(minutes=30):
                continue
        out.append(s)
    return out


def appt_dict(a, email=""):
    return {"id": a.id, "name": a.name, "phone": a.phone, "email": email, "appt_date": a.appt_date,
            "slot": a.slot, "purpose": a.purpose, "note": a.note, "status": a.status,
            "created_at": a.created_at.isoformat()}


# ---------------------------------------------------------------- customer side

@router.get("/api/portal/appointments/slots")
def get_slots(date: str, db: Session = Depends(get_db), user=Depends(require_role("customer"))):
    return {"slots": free_slots(parse_date(date), db)}


@router.post("/api/portal/appointments")
def book(body: BookIn, db: Session = Depends(get_db), user=Depends(require_role("customer"))):
    if not re.fullmatch(r"[6-9]\d{9}", body.phone):
        raise HTTPException(422, "Enter a valid 10-digit mobile number")
    d = parse_date(body.appt_date)
    today = datetime.now(IST).date().isoformat()
    active = db.scalar(
        select(func.count(models.Appointment.id)).where(
            models.Appointment.user_id == user.id,
            models.Appointment.status.in_(ACTIVE),
            models.Appointment.appt_date >= today,
        )
    ) or 0
    if active >= MAX_ACTIVE:
        raise HTTPException(400, f"You can have at most {MAX_ACTIVE} active appointments. Please cancel an old one first.")
    if body.slot not in free_slots(d, db):
        raise HTTPException(409, "This slot is no longer available. Please pick another slot.")
    a = models.Appointment(
        user_id=user.id, name=(user.name or "Customer"), phone=body.phone,
        appt_date=d.isoformat(), slot=body.slot, purpose=body.purpose, note=body.note.strip(),
    )
    db.add(a)
    db.commit()
    alert_admin(
        f"New appointment: {a.name} on {a.appt_date} at {a.slot}",
        f"{a.name} ({a.phone}, {user.email}) booked a call.\nDate: {a.appt_date}\nTime: {a.slot}\n"
        f"Purpose: {a.purpose}\nNote: {a.note or '-'}",
    )
    return appt_dict(a, user.email)


@router.get("/api/portal/appointments")
def my_appointments(db: Session = Depends(get_db), user=Depends(require_role("customer"))):
    stmt = (select(models.Appointment).where(models.Appointment.user_id == user.id)
            .order_by(models.Appointment.appt_date.desc(), models.Appointment.slot.desc()))
    return [appt_dict(a, user.email) for a in db.scalars(stmt)]


@router.patch("/api/portal/appointments/{appt_id}")
def cancel_mine(appt_id: int, db: Session = Depends(get_db), user=Depends(require_role("customer"))):
    a = db.get(models.Appointment, appt_id)
    if not a or a.user_id != user.id:
        raise HTTPException(404, "Appointment not found")
    if a.status not in ACTIVE:
        raise HTTPException(400, "This appointment cannot be cancelled")
    a.status = "Cancelled"
    db.commit()
    return appt_dict(a, user.email)


# ------------------------------------------------------------------ staff side

@router.get("/api/appointments")
def list_appointments(db: Session = Depends(get_db), _staff: dict = Depends(require_staff)):
    stmt = (select(models.Appointment, models.User.email)
            .join(models.User, models.User.id == models.Appointment.user_id)
            .order_by(models.Appointment.appt_date.desc(), models.Appointment.slot.desc()).limit(500))
    return [appt_dict(a, email) for a, email in db.execute(stmt).all()]


@router.patch("/api/appointments/{appt_id}")
def update_appointment(appt_id: int, body: ApptStatusIn, db: Session = Depends(get_db), _staff: dict = Depends(require_staff)):
    a = db.get(models.Appointment, appt_id)
    if not a:
        raise HTTPException(404, "Appointment not found")
    if body.status in ACTIVE and a.status not in ACTIVE:
        clash = db.scalar(select(models.Appointment.id).where(
            models.Appointment.appt_date == a.appt_date,
            models.Appointment.slot == a.slot,
            models.Appointment.status.in_(ACTIVE),
            models.Appointment.id != a.id,
        ))
        if clash:
            raise HTTPException(409, "Another booking already exists for this slot")
    a.status = body.status
    db.commit()
    return appt_dict(a)