"""KYC checks and file saving for DSA (partner) signup.

Files are saved in backend/uploads/dsa/<user_id>/ under a random name. They are never
served as public files: only an admin can open them, through a login check (see dsa_admin.py).
This module must not import auth.py (auth.py imports this one).
"""
import re
import shutil
import uuid
from datetime import date, datetime, timezone
from pathlib import Path

from fastapi import HTTPException

import models
from documents import FILE_TYPES, MAX_BYTES, UPLOAD_DIR

KYC_DIR = UPLOAD_DIR / "dsa"
KYC_DIR.mkdir(exist_ok=True)

ANY_FILE = ({".pdf", ".jpg", ".jpeg", ".png"}, "PDF, JPG or PNG")
IMAGE_ONLY = ({".jpg", ".jpeg", ".png"}, "JPG or PNG")

# key -> (label, required, allowed files). The order here is the order the admin sees them in.
KYC_DOCS = {
    "pan": ("PAN card", True, ANY_FILE),
    "aadhaar_front": ("Aadhaar card, front", True, ANY_FILE),
    "aadhaar_back": ("Aadhaar card, back", True, ANY_FILE),
    "address_proof": ("Address proof", True, ANY_FILE),
    "photo": ("Photo", True, IMAGE_ONLY),
    "cheque": ("Cancelled cheque or bank passbook", True, ANY_FILE),
    "gst": ("GST certificate", False, ANY_FILE),
}

# The same lists are in frontend Login.jsx. Keep both in step.
CATEGORIES = ["DSA", "CA", "Advocate", "Builder", "Individual"]
GENDERS = ["Male", "Female", "Other"]
ADDRESS_PROOFS = ["Electricity bill", "Rent agreement", "Passport", "Voter ID", "Driving licence"]

PAN_RE = re.compile(r"[A-Z]{5}[0-9]{4}[A-Z]")
GST_RE = re.compile(r"[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]")
IFSC_RE = re.compile(r"[A-Z]{4}0[A-Z0-9]{6}")


def _text(raw, key, label, low, high):
    value = " ".join((raw.get(key) or "").split())
    if not low <= len(value) <= high:
        raise HTTPException(422, f"Enter {label}")
    return value


def _choice(raw, key, options, label):
    value = (raw.get(key) or "").strip()
    if value not in options:
        raise HTTPException(422, f"Select {label}")
    return value


def _dob(raw):
    try:
        dob = datetime.strptime((raw.get("dob") or "").strip(), "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(422, "Enter your date of birth")
    today = date.today()
    age = today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
    if age < 18:
        raise HTTPException(422, "You must be at least 18 years old to become a partner")
    if age > 90:
        raise HTTPException(422, "Enter a valid date of birth")
    return dob


def clean_kyc(raw):
    """Check the text fields of the KYC form. Returns a dict with the same keys as DSAProfile."""
    pan = (raw.get("pan") or "").strip().upper()
    if not PAN_RE.fullmatch(pan):
        raise HTTPException(422, "Enter a valid PAN number, for example ABCDE1234F")
    aadhaar_last4 = (raw.get("aadhaar_last4") or "").strip()
    if not re.fullmatch(r"\d{4}", aadhaar_last4):
        raise HTTPException(422, "Enter the last 4 digits of your Aadhaar number")
    gst = (raw.get("gst") or "").strip().upper()
    if gst and not GST_RE.fullmatch(gst):
        raise HTTPException(422, "Enter a valid 15-character GST number, or leave it empty")
    bank_account = re.sub(r"\s", "", raw.get("bank_account") or "")
    if not re.fullmatch(r"\d{9,18}", bank_account):
        raise HTTPException(422, "Enter a valid bank account number (9 to 18 digits)")
    ifsc = (raw.get("ifsc") or "").strip().upper()
    if not IFSC_RE.fullmatch(ifsc):
        raise HTTPException(422, "Enter a valid IFSC code, for example SBIN0001234")
    experience = (raw.get("experience_years") or "").strip()
    if not re.fullmatch(r"\d{1,2}", experience) or int(experience) > 60:
        raise HTTPException(422, "Enter your experience in years (0 to 60)")
    pincode = (raw.get("pincode") or "").strip()
    if not re.fullmatch(r"[1-9]\d{5}", pincode):
        raise HTTPException(422, "Enter a valid 6-digit pincode")
    return {
        "dob": _dob(raw),
        "gender": _choice(raw, "gender", GENDERS, "your gender"),
        "category": _choice(raw, "category", CATEGORIES, "your category"),
        "experience_years": int(experience),
        "address": _text(raw, "address", "your full address", 10, 300),
        "pincode": pincode,
        "address_proof_type": _choice(raw, "address_proof_type", ADDRESS_PROOFS, "the type of your address proof"),
        "firm_name": _text(raw, "firm_name", "your firm or company name", 2, 200),
        "city": _text(raw, "city", "your city", 2, 100),
        "state": _text(raw, "state", "your state", 2, 100),
        "pan": pan,
        "aadhaar_last4": aadhaar_last4,
        "gst": gst,
        "bank_holder": _text(raw, "bank_holder", "the bank account holder name", 2, 200),
        "bank_account": bank_account,
        "ifsc": ifsc,
    }


def _read_one(upload, label, allowed):
    original = (upload.filename or "file").replace("\\", "/").split("/")[-1][:200] or "file"
    ext = Path(original).suffix.lower()
    extensions, names = allowed
    if ext not in extensions or ext not in FILE_TYPES:
        raise HTTPException(422, f"{label}: only {names} files are allowed")
    data = upload.file.read(MAX_BYTES + 1)
    if not data:
        raise HTTPException(422, f"{label}: the file is empty")
    if len(data) > MAX_BYTES:
        raise HTTPException(413, f"{label}: file is too large. Maximum size is 5 MB")
    content_type, magic = FILE_TYPES[ext]
    if not data.startswith(magic):
        raise HTTPException(422, f"{label}: this does not look like a real {ext[1:].upper()} file")
    return {"filename": original, "ext": ext, "content_type": content_type, "data": data}


def read_all(uploads):
    """uploads: {kyc key: UploadFile or None}. Checks every file and returns {key: file info}."""
    out = {}
    for key, (label, required, allowed) in KYC_DOCS.items():
        upload = uploads.get(key)
        if upload is None or not (upload.filename or "").strip():
            if required:
                raise HTTPException(422, f"Please upload: {label}")
            continue
        out[key] = _read_one(upload, label, allowed)
    return out


def save_files(db, user_id, files):
    """Write the checked files to disk and add one DSADocument row for each (the caller commits).
    Returns the random names of the files it wrote."""
    folder = KYC_DIR / str(user_id)
    folder.mkdir(parents=True, exist_ok=True)
    saved = []
    try:
        for key, f in files.items():
            stored = f"{uuid.uuid4().hex}{f['ext']}"
            (folder / stored).write_bytes(f["data"])
            saved.append(stored)
            db.add(models.DSADocument(
                user_id=user_id, doc_type=key, filename=f["filename"], stored_name=stored,
                content_type=f["content_type"], size=len(f["data"]),
            ))
    except Exception:
        remove_named(user_id, saved)
        raise
    return saved


def remove_named(user_id, names):
    """Delete only these files of a partner (used when a rejected partner applies again)."""
    for name in names:
        (KYC_DIR / str(user_id) / name).unlink(missing_ok=True)


def remove_files(user_id):
    shutil.rmtree(KYC_DIR / str(user_id), ignore_errors=True)