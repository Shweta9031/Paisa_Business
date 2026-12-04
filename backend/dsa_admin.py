"""Admin side of the DSA (partner) portal: list partners, view KYC, approve, reject, block."""
import os
from datetime import timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

import models
from auth import deliver
from db import get_db
from dsa_kyc import KYC_DIR, KYC_DOCS
from security import require_role

router = APIRouter(prefix="/api/dsa", tags=["dsa-admin"])
admin_only = require_role("admin")  # approving partners is an admin decision
SITE_URL = os.getenv("SITE_URL", "http://localhost:5173")


class StatusIn(BaseModel):
    status: Literal["pending", "active", "rejected", "blocked"]
    reason: str = Field(default="", max_length=500)  # needed when rejecting, emailed to the partner


def utc_iso(dt):
    """SQLite gives back times without a zone. They are all UTC, so say so, or the browser reads them as local time."""
    if dt is None:
        return ""
    return (dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).isoformat()


def dsa_dict(u, leads=0, p=None):
    return {"id": u.id, "name": u.name, "email": u.email, "phone": u.phone, "status": u.status,
            "created_at": u.created_at.isoformat(), "leads": leads,
            "firm_name": p.firm_name if p else "", "city": p.city if p else "",
            "category": (p.category if p else "") or ""}


def profile_of(db, user_id):
    return db.scalar(select(models.DSAProfile).where(models.DSAProfile.user_id == user_id))


@router.get("")
def list_dsas(db: Session = Depends(get_db), _admin=Depends(admin_only)):
    counts = dict(db.execute(
        select(models.Lead.dsa_id, func.count(models.Lead.id)).where(models.Lead.dsa_id.is_not(None)).group_by(models.Lead.dsa_id)
    ).all())
    profiles = {p.user_id: p for p in db.scalars(select(models.DSAProfile))}
    stmt = select(models.User).where(models.User.role == "dsa").order_by(models.User.created_at.desc(), models.User.id.desc()).limit(500)
    return [dsa_dict(u, counts.get(u.id, 0), profiles.get(u.id)) for u in db.scalars(stmt)]


@router.get("/{dsa_id}/kyc")
def get_kyc(dsa_id: int, db: Session = Depends(get_db), _admin=Depends(admin_only)):
    u = db.get(models.User, dsa_id)
    if not u or u.role != "dsa":
        raise HTTPException(404, "Partner not found")
    p = profile_of(db, u.id)
    docs = list(db.scalars(select(models.DSADocument).where(models.DSADocument.user_id == u.id)))
    order = list(KYC_DOCS)
    docs.sort(key=lambda d: order.index(d.doc_type) if d.doc_type in order else len(order))
    ag = db.scalar(select(models.DSAAgreement).where(models.DSAAgreement.user_id == u.id).order_by(models.DSAAgreement.id.desc()).limit(1))
    agreement = None
    if ag:
        agreement = {"id": ag.id, "version": ag.version, "signed_name": ag.signed_name, "email": ag.email,
                     "ip": ag.ip, "signed_at": utc_iso(ag.signed_at)}
    profile = None
    if p:
        profile = {"firm_name": p.firm_name, "city": p.city, "state": p.state, "pan": p.pan,
                   "aadhaar_last4": p.aadhaar_last4, "gst": p.gst, "bank_holder": p.bank_holder,
                   "bank_account": p.bank_account, "ifsc": p.ifsc,
                   "dob": p.dob.isoformat() if p.dob else "", "gender": p.gender or "", "category": p.category or "",
                   "experience_years": p.experience_years, "address": p.address or "", "pincode": p.pincode or "",
                   "address_proof_type": p.address_proof_type or "",
                   "agreement_accepted": bool(p.agreement_accepted),
                   "agreement_accepted_at": utc_iso(p.agreement_accepted_at),
                   "agreement_version": p.agreement_version or ""}
    return {
        "id": u.id, "name": u.name, "email": u.email, "phone": u.phone, "status": u.status,
        "reject_reason": p.reject_reason if p else "", "profile": profile, "agreement": agreement,
        "documents": [{"id": d.id, "doc_type": d.doc_type, "label": KYC_DOCS[d.doc_type][0] if d.doc_type in KYC_DOCS else d.doc_type,
                       "filename": d.filename, "size": d.size} for d in docs],
    }


@router.get("/documents/{doc_id}/file")
def kyc_file(doc_id: int, db: Session = Depends(get_db), _admin=Depends(admin_only)):
    d = db.get(models.DSADocument, doc_id)
    if not d:
        raise HTTPException(404, "Document not found")
    path = KYC_DIR / str(d.user_id) / d.stored_name
    if not path.is_file():
        raise HTTPException(404, "File is missing on the server")
    return FileResponse(path, media_type=d.content_type, filename=d.filename,
                        content_disposition_type="inline", headers={"X-Content-Type-Options": "nosniff"})


@router.get("/agreements/{agr_id}/copy")
def agreement_copy(agr_id: int, db: Session = Depends(get_db), _admin=Depends(admin_only)):
    """The signed copy of the agreement (an HTML page). Open it and use Print > Save as PDF if a PDF is needed."""
    a = db.get(models.DSAAgreement, agr_id)
    if not a:
        raise HTTPException(404, "Signed agreement not found")
    path = KYC_DIR / str(a.user_id) / a.copy_name
    if not path.is_file():
        raise HTTPException(404, "File is missing on the server")
    return FileResponse(path, media_type="text/html; charset=utf-8", content_disposition_type="inline",
                        headers={"X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'"})


@router.patch("/{dsa_id}")
def set_status(dsa_id: int, body: StatusIn, db: Session = Depends(get_db), _admin=Depends(admin_only)):
    u = db.get(models.User, dsa_id)
    if not u or u.role != "dsa":
        raise HTTPException(404, "Partner not found")
    reason = body.reason.strip()
    if body.status == "rejected" and len(reason) < 3:
        raise HTTPException(422, "Please write a reason for rejecting this partner")
    old = u.status
    u.status = body.status
    p = profile_of(db, u.id)
    if p:
        if body.status == "rejected":
            p.reject_reason = reason
        elif body.status == "active":
            p.reject_reason = ""
    db.commit()
    if body.status == "active" and old != "active":
        try:  # best effort: a failed email must not undo the approval
            deliver(u.email, "Your Paisa Business partner account is approved",
                    f"Hello {u.name or 'Partner'},\n\nYour partner account is approved. Log in with this email to open your portal:\n{SITE_URL}/login\n\nPaisa Business")
        except HTTPException:
            pass
    if body.status == "rejected" and old != "rejected":
        try:
            deliver(u.email, "Update on your Paisa Business partner application",
                    f"Hello {u.name or 'Partner'},\n\nWe could not approve your partner application.\n\nReason: {reason}\n\nIf you think this is a mistake, please contact us.\n\nPaisa Business")
        except HTTPException:
            pass
    return dsa_dict(u, p=p)