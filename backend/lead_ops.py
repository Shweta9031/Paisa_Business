"""Staff tools on a lead: history timeline, notes, follow-up reminders and assignment.

History rows (lead_events) are added by log_event() whenever something happens to a lead, and are never edited.
The "lead received" line at the bottom of the timeline is made from the lead itself, so old leads have it too.
"""
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

import models
from db import get_db
from security import STAFF_ROLES, require_staff

router = APIRouter(prefix="/api/leads", tags=["lead-ops"])
IST = timezone(timedelta(hours=5, minutes=30))
SOURCE_TEXT = {"dsa": "submitted by a partner", "website": "from the website", "referral": "through a partner link",
               "customer_portal": "from the customer portal"}


class NoteIn(BaseModel):
    text: str = Field(min_length=1, max_length=500)


class FollowupIn(BaseModel):
    due_date: date
    note: str = Field(default="", max_length=200)


class AssignIn(BaseModel):
    staff_id: Optional[int] = None  # empty removes the assignment


def today_ist():
    return datetime.now(IST).date()


def iso_utc(dt):
    """SQLite gives back times without a timezone; they were saved as UTC, so say so for the browser."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.isoformat()


def who(user):
    return (getattr(user, "name", "") or getattr(user, "email", "") or "Staff") if user else ""


def log_event(db, lead_id, kind, text, user=None):
    """Adds one history line. The caller commits."""
    db.add(models.LeadEvent(lead_id=lead_id, kind=kind, text=text, by_id=getattr(user, "id", None), by_name=who(user)))


def extras(db, lead_ids):
    """For the leads list: who a lead is assigned to and its next open follow-up date."""
    out = {i: {"assignee": "", "assignee_id": None, "next_followup": None} for i in lead_ids}
    if not lead_ids:
        return out
    rows = db.execute(
        select(models.LeadAssignment.lead_id, models.User.id, models.User.name, models.User.email)
        .join(models.User, models.User.id == models.LeadAssignment.staff_id)
        .where(models.LeadAssignment.lead_id.in_(lead_ids))).all()
    for lid, uid, name, email in rows:
        out[lid]["assignee"], out[lid]["assignee_id"] = (name or email), uid
    due = db.execute(
        select(models.LeadFollowup.lead_id, func.min(models.LeadFollowup.due_date))
        .where(models.LeadFollowup.lead_id.in_(lead_ids), models.LeadFollowup.done == False)  # noqa: E712
        .group_by(models.LeadFollowup.lead_id)).all()
    for lid, d in due:
        out[lid]["next_followup"] = d.isoformat()
    return out


def get_lead(db, lead_id):
    lead = db.get(models.Lead, lead_id)
    if not lead:
        raise HTTPException(404, "Lead not found")
    return lead


@router.get("/staff")
def staff_list(db: Session = Depends(get_db), _staff=Depends(require_staff)):
    """Active staff and admins, for the Assigned to list."""
    users = db.scalars(select(models.User).where(models.User.role.in_(STAFF_ROLES), models.User.status == "active")
                       .order_by(models.User.name, models.User.id))
    return [{"id": u.id, "name": u.name or u.email} for u in users]


@router.get("/{lead_id}/timeline")
def timeline(lead_id: int, db: Session = Depends(get_db), _staff=Depends(require_staff)):
    lead = get_lead(db, lead_id)
    events = db.scalars(select(models.LeadEvent).where(models.LeadEvent.lead_id == lead_id)
                        .order_by(models.LeadEvent.id.desc()).limit(200))
    items = [{"id": e.id, "kind": e.kind, "text": e.text, "by": e.by_name, "at": iso_utc(e.created_at)} for e in events]
    items.append({"id": 0, "kind": "created", "text": f"Lead received ({SOURCE_TEXT.get(lead.source, 'website')})",
                  "by": "", "at": iso_utc(lead.created_at)})
    today = today_ist()
    fus = db.scalars(select(models.LeadFollowup).where(models.LeadFollowup.lead_id == lead_id, models.LeadFollowup.done == False)  # noqa: E712
                     .order_by(models.LeadFollowup.due_date, models.LeadFollowup.id))
    ex = extras(db, [lead_id])[lead_id]
    return {
        "events": items,
        "followups": [{"id": f.id, "due_date": f.due_date.isoformat(), "note": f.note, "overdue": f.due_date < today} for f in fus],
        "assigned_to": {"id": ex["assignee_id"], "name": ex["assignee"]} if ex["assignee_id"] else None,
    }


@router.post("/{lead_id}/note")
def add_note(lead_id: int, body: NoteIn, db: Session = Depends(get_db), staff=Depends(require_staff)):
    get_lead(db, lead_id)
    text = " ".join(body.text.split())
    if not text:
        raise HTTPException(422, "Write a note first")
    log_event(db, lead_id, "note", text, staff)
    db.commit()
    return {"ok": True}


@router.post("/{lead_id}/followup")
def add_followup(lead_id: int, body: FollowupIn, db: Session = Depends(get_db), staff=Depends(require_staff)):
    get_lead(db, lead_id)
    if body.due_date < today_ist():
        raise HTTPException(422, "The follow-up date cannot be in the past")
    note = " ".join(body.note.split())
    db.add(models.LeadFollowup(lead_id=lead_id, due_date=body.due_date, note=note, created_by=getattr(staff, "id", None)))
    log_event(db, lead_id, "followup", f"Follow-up set for {body.due_date:%d-%m-%Y}" + (f": {note}" if note else ""), staff)
    db.commit()
    return {"ok": True}


@router.post("/followups/{followup_id}/done")
def finish_followup(followup_id: int, db: Session = Depends(get_db), staff=Depends(require_staff)):
    f = db.get(models.LeadFollowup, followup_id)
    if not f:
        raise HTTPException(404, "Follow-up not found")
    if not f.done:
        f.done, f.done_at = True, datetime.now(timezone.utc)
        log_event(db, f.lead_id, "followup", f"Follow-up done (was due {f.due_date:%d-%m-%Y})", staff)
        db.commit()
    return {"ok": True}


@router.put("/{lead_id}/assign")
def assign(lead_id: int, body: AssignIn, db: Session = Depends(get_db), staff=Depends(require_staff)):
    get_lead(db, lead_id)
    cur = db.scalar(select(models.LeadAssignment).where(models.LeadAssignment.lead_id == lead_id))
    if body.staff_id is None:
        if cur:
            db.delete(cur)
            log_event(db, lead_id, "assign", "Assignment removed", staff)
            db.commit()
        return {"ok": True}
    target = db.get(models.User, body.staff_id)
    if not target or target.role not in STAFF_ROLES or target.status != "active":
        raise HTTPException(422, "Choose an active staff member")
    if cur and cur.staff_id == target.id:
        return {"ok": True}
    if cur:
        cur.staff_id, cur.assigned_at = target.id, datetime.now(timezone.utc)
    else:
        db.add(models.LeadAssignment(lead_id=lead_id, staff_id=target.id))
    log_event(db, lead_id, "assign", f"Assigned to {target.name or target.email}", staff)
    db.commit()
    return {"ok": True}