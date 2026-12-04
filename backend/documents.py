"""Document upload for loan applications.

Files are saved on disk in backend/uploads/<application_id>/ under a random name.
They are never served as public files: every download goes through a login check.
"""
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import DateTime, ForeignKey, Integer, String, select
from sqlalchemy.orm import Mapped, Session, mapped_column

import models
from db import Base, get_db
from security import STAFF_ROLES, current_user, require_role, require_staff

UPLOAD_DIR = Path(__file__).parent / "uploads"
UPLOAD_DIR.mkdir(exist_ok=True)

MAX_BYTES = 5 * 1024 * 1024  # 5 MB per file
MAX_PER_APPLICATION = 20
LOCKED = ("Approved", "Disbursed")  # customer cannot remove files after this

DOC_TYPES = [
    "Aadhaar", "PAN", "Photo", "Bank statement", "GST certificate", "GST returns", "ITR",
    "Business proof", "Property papers", "Machinery quotation", "Project report", "Stock and debtor details", "Promoter details", "Other",
]

# extension -> (content type, the first bytes a real file of that type starts with)
FILE_TYPES = {
    ".pdf": ("application/pdf", b"%PDF"),
    ".jpg": ("image/jpeg", b"\xff\xd8\xff"),
    ".jpeg": ("image/jpeg", b"\xff\xd8\xff"),
    ".png": ("image/png", b"\x89PNG"),
}


class Document(Base):
    __tablename__ = "documents"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    application_id: Mapped[int] = mapped_column(ForeignKey("applications.id"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    doc_type: Mapped[str] = mapped_column(String(40))
    filename: Mapped[str] = mapped_column(String(200))  # original name, only for display
    stored_name: Mapped[str] = mapped_column(String(80))  # random name on disk
    content_type: Mapped[str] = mapped_column(String(50))
    size: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


router = APIRouter()


def doc_dict(d):
    return {"id": d.id, "application_id": d.application_id, "doc_type": d.doc_type, "filename": d.filename,
            "size": d.size, "created_at": d.created_at.isoformat()}


def own_application(db, app_id, user):
    a = db.get(models.Application, app_id)
    if not a or a.user_id != user.id:
        raise HTTPException(404, "Application not found")
    return a


def docs_of(db, app_id):
    stmt = select(Document).where(Document.application_id == app_id).order_by(Document.id.desc())
    return [doc_dict(d) for d in db.scalars(stmt)]


@router.post("/api/portal/applications/{app_id}/documents")
def upload_document(
    app_id: int,
    doc_type: str = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user=Depends(require_role("customer")),
):
    application = own_application(db, app_id, user)
    if doc_type not in DOC_TYPES:
        raise HTTPException(422, "Please choose a document type")

    count = len(docs_of(db, application.id))
    if count >= MAX_PER_APPLICATION:
        raise HTTPException(422, f"You can upload up to {MAX_PER_APPLICATION} documents for one application")

    original = (file.filename or "file").replace("\\", "/").split("/")[-1][:200] or "file"
    ext = Path(original).suffix.lower()
    if ext not in FILE_TYPES:
        raise HTTPException(422, "Only PDF, JPG or PNG files are allowed")

    data = file.file.read(MAX_BYTES + 1)
    if not data:
        raise HTTPException(422, "The file is empty")
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "File is too large. Maximum size is 5 MB")
    content_type, magic = FILE_TYPES[ext]
    if not data.startswith(magic):
        raise HTTPException(422, f"This does not look like a real {ext[1:].upper()} file")

    stored = f"{uuid.uuid4().hex}{ext}"
    folder = UPLOAD_DIR / str(application.id)
    folder.mkdir(exist_ok=True)
    (folder / stored).write_bytes(data)

    d = Document(application_id=application.id, user_id=user.id, doc_type=doc_type, filename=original,
                 stored_name=stored, content_type=content_type, size=len(data))
    db.add(d)
    db.commit()
    return doc_dict(d)


@router.get("/api/portal/applications/{app_id}/documents")
def my_documents(app_id: int, db: Session = Depends(get_db), user=Depends(require_role("customer"))):
    own_application(db, app_id, user)
    return docs_of(db, app_id)


@router.get("/api/applications/{app_id}/documents")
def staff_documents(app_id: int, db: Session = Depends(get_db), _staff=Depends(require_staff)):
    if not db.get(models.Application, app_id):
        raise HTTPException(404, "Application not found")
    return docs_of(db, app_id)


@router.delete("/api/portal/documents/{doc_id}")
def delete_document(doc_id: int, db: Session = Depends(get_db), user=Depends(require_role("customer"))):
    d = db.get(Document, doc_id)
    application = db.get(models.Application, d.application_id) if d else None
    if not d or not application or application.user_id != user.id:
        raise HTTPException(404, "Document not found")
    if application.status in LOCKED:
        raise HTTPException(403, "Documents cannot be removed after the application is approved")
    (UPLOAD_DIR / str(d.application_id) / d.stored_name).unlink(missing_ok=True)
    db.delete(d)
    db.commit()
    return {"ok": True}


@router.get("/api/documents/{doc_id}/file")
def download_document(doc_id: int, db: Session = Depends(get_db), user=Depends(current_user)):
    d = db.get(Document, doc_id)
    application = db.get(models.Application, d.application_id) if d else None
    if not d or not application:
        raise HTTPException(404, "Document not found")
    if user.role not in STAFF_ROLES and application.user_id != user.id:
        raise HTTPException(404, "Document not found")
    path = UPLOAD_DIR / str(d.application_id) / d.stored_name
    if not path.is_file():
        raise HTTPException(404, "File is missing on the server")
    return FileResponse(path, media_type=d.content_type, filename=d.filename,
                        content_disposition_type="inline", headers={"X-Content-Type-Options": "nosniff"})