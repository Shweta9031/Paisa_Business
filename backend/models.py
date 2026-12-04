from datetime import date, datetime, timezone
from sqlalchemy import JSON, Boolean, Date, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column
from db import Base


def _now():
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(200), unique=True, index=True)
    password_hash: Mapped[str | None] = mapped_column(String(300), nullable=True)  # only staff/admin have one
    role: Mapped[str] = mapped_column(String(30), default="customer")  # customer / dsa / staff / admin
    status: Mapped[str] = mapped_column(String(20), default="active")  # active / pending / blocked
    name: Mapped[str] = mapped_column(String(200), default="")
    phone: Mapped[str] = mapped_column(String(15), default="")
    referral_code: Mapped[str | None] = mapped_column(String(12), unique=True, index=True, nullable=True)  # partners only, like PB0007
    referred_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)  # the partner whose link this person signed up with
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class Lead(Base):
    __tablename__ = "leads"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    phone: Mapped[str] = mapped_column(String(15), index=True)
    score: Mapped[int] = mapped_column(Integer)
    temperature: Mapped[str] = mapped_column(String(10))
    status: Mapped[str] = mapped_column(String(30), default="New")
    details: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # used by the DSA portal and customer dashboard later
    source: Mapped[str] = mapped_column(String(20), default="website")  # website / dsa / referral
    dsa_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)


class LeadEvent(Base):
    """One line of a lead's history (status change, note, follow-up, assignment, disbursement). Never edited."""
    __tablename__ = "lead_events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    lead_id: Mapped[int] = mapped_column(ForeignKey("leads.id"), index=True)
    kind: Mapped[str] = mapped_column(String(20))  # status / note / followup / assign / disburse
    text: Mapped[str] = mapped_column(Text)
    by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    by_name: Mapped[str] = mapped_column(String(200), default="")  # name at that time
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class LeadFollowup(Base):
    """A reminder to call a lead again on a date."""
    __tablename__ = "lead_followups"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    lead_id: Mapped[int] = mapped_column(ForeignKey("leads.id"), index=True)
    due_date: Mapped[date] = mapped_column(Date)
    note: Mapped[str] = mapped_column(String(200), default="")
    done: Mapped[bool] = mapped_column(Boolean, default=False)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class LeadAssignment(Base):
    """Which staff member looks after a lead. One row per lead."""
    __tablename__ = "lead_assignments"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    lead_id: Mapped[int] = mapped_column(ForeignKey("leads.id"), unique=True, index=True)
    staff_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    assigned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class EmailOtp(Base):
    """One row per login code sent by email. Only a hash of the code is stored."""
    __tablename__ = "email_otps"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(200), index=True)
    code_hash: Mapped[str] = mapped_column(String(64))
    created_ts: Mapped[int] = mapped_column(Integer)  # unix seconds
    expires_ts: Mapped[int] = mapped_column(Integer)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    used: Mapped[bool] = mapped_column(Boolean, default=False)


class Application(Base):
    """A loan application submitted by a customer from the portal."""
    __tablename__ = "applications"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    loan_type: Mapped[str] = mapped_column(String(40))
    amount: Mapped[float] = mapped_column(Float)  # in lakh
    tenure_months: Mapped[int] = mapped_column(Integer)
    purpose: Mapped[str] = mapped_column(Text, default="")
    business_name: Mapped[str] = mapped_column(String(200))
    business_type: Mapped[str] = mapped_column(String(50), default="")
    city: Mapped[str] = mapped_column(String(100), default="")
    name: Mapped[str] = mapped_column(String(200))
    phone: Mapped[str] = mapped_column(String(15))
    status: Mapped[str] = mapped_column(String(30), default="Submitted")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class Appointment(Base):
    """A call appointment booked by a customer from the portal."""
    __tablename__ = "appointments"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    phone: Mapped[str] = mapped_column(String(15))
    appt_date: Mapped[str] = mapped_column(String(10), index=True)  # YYYY-MM-DD
    slot: Mapped[str] = mapped_column(String(5))  # HH:MM, 24 hour
    purpose: Mapped[str] = mapped_column(String(40))
    note: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="Booked")  # Booked / Confirmed / Completed / Cancelled
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class StatusHistory(Base):
    """One row for every status change of a loan application."""
    __tablename__ = "status_history"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    application_id: Mapped[int] = mapped_column(ForeignKey("applications.id"), index=True)
    old_status: Mapped[str] = mapped_column(String(30), default="")
    new_status: Mapped[str] = mapped_column(String(30))
    note: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class DSAProfile(Base):
    """KYC details a DSA (partner) gives at signup. Approval itself lives in User.status."""
    __tablename__ = "dsa_profiles"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), unique=True, index=True)
    firm_name: Mapped[str] = mapped_column(String(200))
    city: Mapped[str] = mapped_column(String(100))
    state: Mapped[str] = mapped_column(String(100))
    pan: Mapped[str] = mapped_column(String(10))
    aadhaar_last4: Mapped[str] = mapped_column(String(4))  # only the last 4 digits are kept
    gst: Mapped[str] = mapped_column(String(15), default="")
    bank_holder: Mapped[str] = mapped_column(String(200))
    bank_account: Mapped[str] = mapped_column(String(20))
    ifsc: Mapped[str] = mapped_column(String(11))
    # round 4: personal details, category, address and agreement tick
    dob: Mapped[date | None] = mapped_column(Date, nullable=True)
    gender: Mapped[str] = mapped_column(String(10), default="")
    category: Mapped[str] = mapped_column(String(20), default="")  # DSA / CA / Advocate / Builder / Individual
    experience_years: Mapped[int | None] = mapped_column(Integer, nullable=True)
    address: Mapped[str] = mapped_column(Text, default="")
    pincode: Mapped[str] = mapped_column(String(6), default="")
    address_proof_type: Mapped[str] = mapped_column(String(30), default="")  # the file itself is a DSADocument (address_proof)
    agreement_accepted: Mapped[bool] = mapped_column(Boolean, default=False)
    agreement_accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    agreement_version: Mapped[str] = mapped_column(String(20), default="")  # which agreement text the partner saw
    reject_reason: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class DSADocument(Base):
    """One uploaded KYC file of a DSA. The file itself is on disk, see dsa_kyc.py."""
    __tablename__ = "dsa_documents"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    doc_type: Mapped[str] = mapped_column(String(20))  # pan / aadhaar_front / aadhaar_back / photo / cheque / gst
    filename: Mapped[str] = mapped_column(String(200))  # original name, only for display
    stored_name: Mapped[str] = mapped_column(String(80))  # random name on disk
    content_type: Mapped[str] = mapped_column(String(50))
    size: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class DSAAgreement(Base):
    """One electronic signature of the partner agreement. Never edited: a new version or a reapply is a new row.
    The signed copy (HTML) is on disk next to the KYC files, see agreement_text.py and dsa_admin.py."""
    __tablename__ = "dsa_agreements"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    version: Mapped[str] = mapped_column(String(20))
    text_hash: Mapped[str] = mapped_column(String(64))  # SHA-256 of the exact text that was shown
    signed_name: Mapped[str] = mapped_column(String(200))  # what the partner typed as the signature
    email: Mapped[str] = mapped_column(String(200))  # the email that received the signing code
    ip: Mapped[str] = mapped_column(String(45), default="")
    user_agent: Mapped[str] = mapped_column(String(300), default="")
    signed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    copy_name: Mapped[str] = mapped_column(String(80))  # random file name of the signed copy


class CommissionRate(Base):
    """OLD one-rate-per-product table. No longer used by the code; only migrate_rates.py reads it once.
    The live rates are in PayoutRate below."""
    __tablename__ = "commission_rates"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    product: Mapped[str] = mapped_column(String(40), unique=True)
    bank_pct: Mapped[float] = mapped_column(Float)
    dsa_share_pct: Mapped[float] = mapped_column(Float)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class PayoutRate(Base):
    """One rate revision. A rate is never edited: a change is a new row, so the rows are also the history.
    bank_key is the lower-case bank name; an empty bank means 'all banks' (the default rate of the product).
    A rate is used only when status is Active and effective_from is today or earlier."""
    __tablename__ = "payout_rates"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    product: Mapped[str] = mapped_column(String(40), index=True)
    bank: Mapped[str] = mapped_column(String(100), default="")  # as typed, for display
    bank_key: Mapped[str] = mapped_column(String(100), default="", index=True)  # lower-case, for matching
    bank_pct: Mapped[float] = mapped_column(Float)  # what the bank pays us, % of the disbursed amount
    dsa_share_pct: Mapped[float] = mapped_column(Float)  # partner's share of that commission
    effective_from: Mapped[date] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(10), default="Pending")  # Pending / Active / Rejected
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)  # empty for migrated rows
    approved_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class PartnerTarget(Base):
    """Monthly disbursement target (Rs lakh) the admin sets for a partner. One row per partner, used for every month."""
    __tablename__ = "partner_targets"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    dsa_id: Mapped[int] = mapped_column(ForeignKey("users.id"), unique=True, index=True)
    target_lakh: Mapped[float] = mapped_column(Float)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class Commission(Base):
    """One commission per disbursed partner lead. The rates are copied in, so a later rate change never touches it."""
    __tablename__ = "commissions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    lead_id: Mapped[int] = mapped_column(ForeignKey("leads.id"), unique=True, index=True)
    dsa_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    product: Mapped[str] = mapped_column(String(40))
    bank: Mapped[str] = mapped_column(String(100), default="")
    disbursed_lakh: Mapped[float] = mapped_column(Float)
    bank_pct: Mapped[float] = mapped_column(Float)
    dsa_share_pct: Mapped[float] = mapped_column(Float)
    gross: Mapped[float] = mapped_column(Float)  # company commission in rupees
    dsa_amount: Mapped[float] = mapped_column(Float)  # partner share in rupees, before TDS
    tds_pct: Mapped[float] = mapped_column(Float, default=0)
    tds_amount: Mapped[float] = mapped_column(Float, default=0)
    net_amount: Mapped[float | None] = mapped_column(Float, nullable=True)  # filled when paid
    status: Mapped[str] = mapped_column(String(10), default="Pending")  # Pending / Paid
    utr: Mapped[str] = mapped_column(String(30), default="")
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)