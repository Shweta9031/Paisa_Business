"""Partner (DSA) portal: a partner submits leads and follows their status.

Leads go into the same `leads` table the admin panel already shows (source = "dsa", dsa_id = the partner).
The partner's form answers are kept in Lead.details["dsa"]. No new table is needed.
"""
import io
import re
from datetime import timedelta, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Response
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

import models
from alerts import alert_admin
from commission import as_ist, check_month, month_standings
from db import get_db
from security import require_role

router = APIRouter(prefix="/api/partner", tags=["partner"])
dsa_user = require_role("dsa")

IST = timezone(timedelta(hours=5, minutes=30))  # fixed offset, so no extra timezone package is needed

LOAN_PRODUCTS = Literal["Business Loan", "CC / OD", "LAP / LRD", "Machinery Finance", "Project Funding"]
LEAD_DOCS = Literal["GST", "ITR", "Bank statement"]


def active_dsa(user: models.User = Depends(dsa_user)):
    """Only an approved partner can submit leads."""
    if user.status != "active":
        raise HTTPException(403, "Your partner account is not approved yet")
    return user


class LeadIn(BaseModel):
    applicant_type: Literal["Individual", "Business"]
    name: str = Field(min_length=2, max_length=200)
    phone: str
    business_name: str = Field(default="", max_length=200)
    loan_product: LOAN_PRODUCTS
    amount_lakh: float = Field(gt=0, le=500)
    turnover_lakh: Optional[float] = Field(default=None, ge=0, le=100000)
    cibil: Optional[int] = Field(default=None, ge=300, le=900)
    city: str = Field(min_length=2, max_length=100)
    state: str = Field(default="", max_length=100)
    existing_bank: str = Field(default="", max_length=100)  # bank where the customer already has a loan or account
    documents: list[LEAD_DOCS] = Field(default_factory=list)
    remarks: str = Field(default="", max_length=500)


def lead_row(l):
    d = (l.details or {}).get("dsa", {})
    return {
        "id": l.id, "name": l.name, "phone": l.phone, "status": l.status, "created_at": l.created_at.isoformat(),
        "applicant_type": d.get("applicant_type", ""), "business_name": d.get("business_name", ""),
        "loan_product": d.get("loan_product", ""), "amount_lakh": d.get("amount_lakh"), "city": d.get("city", ""),
        "source": l.source,
    }


@router.get("/me")
def me(user: models.User = Depends(dsa_user), db: Session = Depends(get_db)):
    p = db.scalar(select(models.DSAProfile).where(models.DSAProfile.user_id == user.id))
    return {
        "id": user.id, "name": user.name, "email": user.email, "phone": user.phone, "status": user.status,
        "code": f"PB-DSA-{user.id:04d}", "referral_code": user.referral_code or "",
        "firm_name": p.firm_name if p else "", "reject_reason": p.reject_reason if p else "",
    }


@router.get("/leads")
def my_leads(user: models.User = Depends(dsa_user), db: Session = Depends(get_db)):
    stmt = select(models.Lead).where(models.Lead.dsa_id == user.id).order_by(models.Lead.created_at.desc(), models.Lead.id.desc()).limit(500)
    return [lead_row(l) for l in db.scalars(stmt)]


@router.post("/leads")
def create_lead(body: LeadIn, db: Session = Depends(get_db), user: models.User = Depends(active_dsa)):
    if not re.fullmatch(r"[6-9]\d{9}", body.phone):
        raise HTTPException(422, "Enter a valid 10-digit mobile number")
    name = " ".join(body.name.split())
    business = " ".join(body.business_name.split())
    if body.applicant_type == "Business" and len(business) < 2:
        raise HTTPException(422, "Enter the firm or company name")

    # duplicate check: one open lead per mobile number. We never tell a partner whose lead it is.
    dup = db.scalar(select(models.Lead).where(models.Lead.phone == body.phone, models.Lead.status != "Rejected").order_by(models.Lead.id).limit(1))
    if dup:
        if dup.dsa_id == user.id:
            raise HTTPException(409, f"You have already submitted this mobile number (lead #{dup.id})")
        raise HTTPException(409, "A lead with this mobile number already exists with us, so we cannot accept it again")

    lead = models.Lead(
        name=name, phone=body.phone, score=0, temperature="Partner", status="New",
        source="dsa", dsa_id=user.id,
        details={"dsa": {
            "applicant_type": body.applicant_type, "business_name": business, "loan_product": body.loan_product,
            "amount_lakh": body.amount_lakh, "turnover_lakh": body.turnover_lakh, "cibil": body.cibil,
            "city": " ".join(body.city.split()), "state": " ".join(body.state.split()),
            "existing_bank": " ".join(body.existing_bank.split()),
            "documents": list(body.documents), "remarks": body.remarks.strip(),
        }},
    )
    db.add(lead)
    db.commit()
    alert_admin(
        f"New partner lead #{lead.id} from {user.name}",
        f"{user.name} ({user.email}) submitted a lead.\n{name} ({body.phone}), {body.loan_product}, Rs {body.amount_lakh} lakh"
        f"{', ' + business if business else ''}.\n\nOpen the admin panel, Leads tab, to follow it up.",
    )
    return lead_row(lead)


@router.get("/referrals")
def my_referrals(user: models.User = Depends(dsa_user), db: Session = Depends(get_db)):
    """People who signed up through this partner's link. Only name, type and dates are shown, never contact details."""
    counts = dict(db.execute(
        select(models.Lead.user_id, func.count(models.Lead.id))
        .where(models.Lead.dsa_id == user.id, models.Lead.user_id.is_not(None))
        .group_by(models.Lead.user_id)
    ).all())
    rows = db.scalars(select(models.User).where(models.User.referred_by == user.id)
                      .order_by(models.User.created_at.desc(), models.User.id.desc()).limit(500))
    return [{"id": u.id, "name": u.name, "type": "Partner" if u.role == "dsa" else "Customer",
             "joined": u.created_at.isoformat(), "leads": counts.get(u.id, 0)} for u in rows]


@router.get("/earnings")
def my_earnings(user: models.User = Depends(dsa_user), db: Session = Depends(get_db)):
    """The partner's own commission. The company's margin (bank %) is never shown here."""
    stmt = (select(models.Commission, models.Lead.name)
            .join(models.Lead, models.Lead.id == models.Commission.lead_id)
            .where(models.Commission.dsa_id == user.id)
            .order_by(models.Commission.id.desc()).limit(500))
    found = db.execute(stmt).all()
    rows = [{
        "id": c.id, "lead_id": c.lead_id, "customer": name, "product": c.product, "disbursed_lakh": c.disbursed_lakh,
        "dsa_amount": c.dsa_amount, "tds_amount": c.tds_amount, "net_amount": c.net_amount, "status": c.status,
        "utr": c.utr, "paid_at": c.paid_at.isoformat() if c.paid_at else None, "created_at": c.created_at.isoformat(),
    } for c, name in found]
    return {
        "summary": {
            "pending": round(sum(c.dsa_amount for c, _ in found if c.status == "Pending"), 2),
            "paid": round(sum(c.net_amount or 0 for c, _ in found if c.status == "Paid"), 2),
            "tds": round(sum(c.tds_amount for c, _ in found if c.status == "Paid"), 2),
            "cases": len(found),
        },
        "rows": rows,
    }


def ist_date(dt):
    """dd-mm-yyyy in Indian time, or an empty string."""
    return as_ist(dt).strftime("%d-%m-%Y") if dt else ""


@router.get("/earnings/export")
def export_earnings(month: str = "", user: models.User = Depends(dsa_user), db: Session = Depends(get_db)):
    """Payout statement as an Excel file. month = YYYY-MM limits it to commissions created in that month (Indian time).
    The company's margin (bank %) is never included."""
    month = month.strip()
    if month and not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month):
        raise HTTPException(422, "Month must look like 2026-12")

    stmt = (select(models.Commission, models.Lead.name)
            .join(models.Lead, models.Lead.id == models.Commission.lead_id)
            .where(models.Commission.dsa_id == user.id)
            .order_by(models.Commission.id).limit(2000))
    found = db.execute(stmt).all()
    if month:
        found = [(c, n) for c, n in found if as_ist(c.created_at).strftime("%Y-%m") == month]

    dsa_code = f"PB-DSA-{user.id:04d}"
    wb = Workbook()
    ws = wb.active
    ws.title = "Payout statement"

    ws.append(["Paisa Business - Partner payout statement"])
    ws.append([f"Partner: {user.name}", f"DSA ID: {dsa_code}", f"Period: {month or 'All time'}"])
    ws.append([])
    head = ["DSA ID", "Lead ID", "Customer", "Product", "Bank", "Loan disbursed (Rs lakh)", "Disbursed on",
            "Partner share (Rs)", "TDS %", "TDS (Rs)", "Net payout (Rs)", "Status", "UTR", "Payment date"]
    ws.append(head)
    head_row = ws.max_row

    for c, customer in found:
        paid = c.status == "Paid"
        ws.append([
            dsa_code, c.lead_id, customer, c.product, c.bank, c.disbursed_lakh, ist_date(c.created_at),
            c.dsa_amount, c.tds_pct if paid else None, c.tds_amount if paid else None,
            c.net_amount if paid else None, c.status, c.utr if paid else "", ist_date(c.paid_at),
        ])
    last = ws.max_row

    # totals
    pending = sum(c.dsa_amount for c, _ in found if c.status == "Pending")
    paid_net = sum(c.net_amount or 0 for c, _ in found if c.status == "Paid")
    paid_tds = sum(c.tds_amount for c, _ in found if c.status == "Paid")
    ws.append([])
    ws.append(["Pending partner share (Rs)", None, None, None, None, None, None, round(pending, 2)])
    ws.append(["Total TDS deducted (Rs)", None, None, None, None, None, None, round(paid_tds, 2)])
    ws.append(["Total net paid (Rs)", None, None, None, None, None, None, round(paid_net, 2)])
    for r in range(last + 2, ws.max_row + 1):
        ws.cell(r, 1).font = Font(bold=True)
        ws.cell(r, 8).font = Font(bold=True)
        ws.cell(r, 8).number_format = "#,##0.00"

    # look
    ws["A1"].font = Font(bold=True, size=14)
    ws["A2"].font = Font(bold=True)
    fill = PatternFill("solid", fgColor="0A2E1F")
    for col in range(1, len(head) + 1):
        cell = ws.cell(head_row, col)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = fill
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    for r in range(head_row + 1, last + 1):
        for col in (8, 10, 11):
            ws.cell(r, col).number_format = "#,##0.00"
    for col, w in enumerate([14, 9, 24, 20, 18, 14, 13, 16, 8, 12, 16, 10, 18, 13], start=1):
        ws.column_dimensions[get_column_letter(col)].width = w
    ws.freeze_panes = ws.cell(head_row + 1, 1)

    buf = io.BytesIO()
    wb.save(buf)
    name = f"payout-{dsa_code}-{month or 'all'}.xlsx"
    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )

# ----------------------------------------------------- target, ranking, PDF

def mask(name):
    """Other partners are shown only as a first letter, never by full name."""
    name = (name or "").strip()
    return f"{name[:1].upper()}****" if name else "Partner"


@router.get("/standing")
def standing(month: str = "", user: models.User = Depends(dsa_user), db: Session = Depends(get_db)):
    """The partner's own monthly target, achievement and rank, and the month's top 5 (other names hidden)."""
    data = month_standings(db, check_month(month))
    rank_rows = data["ranking"]
    mine = next((p for p in rank_rows if p["dsa_id"] == user.id), None)
    top = [{"rank": p["rank"], "name": "You" if p["dsa_id"] == user.id else mask(p["name"]), "me": p["dsa_id"] == user.id,
            "cases": p["cases"], "disbursed_lakh": p["disbursed_lakh"]}
           for p in rank_rows[:5] if p["disbursed_lakh"] > 0]
    return {
        "month": data["month"],
        "target_lakh": mine["target_lakh"] if mine else 0,
        "achieved_lakh": mine["disbursed_lakh"] if mine else 0,
        "achievement_pct": mine["achievement_pct"] if mine else None,
        "cases": mine["cases"] if mine else 0,
        "rank": mine["rank"] if mine and mine["disbursed_lakh"] > 0 else None,
        "partners": len(rank_rows),
        "top": top,
    }


def pdf_tools():
    """reportlab is loaded only when a PDF is asked for, so the server starts even if it is not installed."""
    try:
        from reportlab.lib import colors
        from reportlab.lib.pagesizes import A4, landscape
        from reportlab.lib.styles import getSampleStyleSheet
        from reportlab.lib.units import mm
        from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
    except ImportError:
        raise HTTPException(503, "PDF is not set up on the server yet. Run: pip install reportlab, then restart the backend.")
    return colors, A4, landscape, getSampleStyleSheet, mm, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


def pdf_response(data, name):
    return Response(content=data, media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="{name}"'})


def rs(v):
    return f"Rs {float(v or 0):,.2f}"


def esc(t):
    return str(t or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


@router.get("/earnings/export-pdf")
def export_earnings_pdf(month: str = "", user: models.User = Depends(dsa_user), db: Session = Depends(get_db)):
    """The same payout statement as the Excel, as a PDF. The company's margin (bank %) is never included."""
    month = month.strip()
    if month and not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month):
        raise HTTPException(422, "Month must look like 2026-12")
    colors, A4, landscape, styles, mm, Paragraph, Doc, Spacer, Table, TableStyle = pdf_tools()

    stmt = (select(models.Commission, models.Lead.name)
            .join(models.Lead, models.Lead.id == models.Commission.lead_id)
            .where(models.Commission.dsa_id == user.id).order_by(models.Commission.id).limit(2000))
    found = db.execute(stmt).all()
    if month:
        found = [(c, n) for c, n in found if as_ist(c.created_at).strftime("%Y-%m") == month]

    code = f"PB-DSA-{user.id:04d}"
    st = styles()
    buf = io.BytesIO()
    doc = Doc(buf, pagesize=landscape(A4), leftMargin=14 * mm, rightMargin=14 * mm, topMargin=14 * mm, bottomMargin=14 * mm,
              title="Payout statement")
    story = [Paragraph("Paisa Business - Partner payout statement", st["Title"]),
             Paragraph(f"Partner: <b>{esc(user.name)}</b> &nbsp;&nbsp; DSA ID: <b>{code}</b> &nbsp;&nbsp; Period: <b>{month or 'All time'}</b>", st["Normal"]),
             Spacer(1, 8 * mm)]
    head = ["Date", "Lead", "Customer", "Product", "Loan (Rs lakh)", "Partner share", "TDS", "Net payout", "Status", "UTR"]
    data = [head]
    for c, customer in found:
        paid = c.status == "Paid"
        data.append([ist_date(c.created_at), f"#{c.lead_id}", customer[:28], c.product, f"{c.disbursed_lakh:g}", rs(c.dsa_amount),
                     rs(c.tds_amount) if paid else "-", rs(c.net_amount) if paid else "-", c.status, c.utr if paid else "-"])
    if len(data) == 1:
        data.append(["No commission in this period"] + [""] * 9)
    table = Table(data, repeatRows=1)
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0A2E1F")), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"), ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#b9cbbf")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f1f6ef")]),
        ("ALIGN", (4, 1), (7, -1), "RIGHT"), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ]))
    story.append(table)

    pending = sum(c.dsa_amount for c, _ in found if c.status == "Pending")
    tds = sum(c.tds_amount for c, _ in found if c.status == "Paid")
    net = sum(c.net_amount or 0 for c, _ in found if c.status == "Paid")
    story += [Spacer(1, 8 * mm),
              Paragraph(f"Pending partner share: <b>{rs(pending)}</b> &nbsp;&nbsp; Total TDS deducted: <b>{rs(tds)}</b> &nbsp;&nbsp; Total net paid: <b>{rs(net)}</b>", st["Normal"]),
              Spacer(1, 4 * mm),
              Paragraph("System generated statement. TDS is deducted as applicable when the commission is paid.", st["Italic"])]
    doc.build(story)
    return pdf_response(buf.getvalue(), f"payout-{code}-{month or 'all'}.pdf")


@router.get("/earnings/{commission_id}/advice")
def payout_advice(commission_id: int, user: models.User = Depends(dsa_user), db: Session = Depends(get_db)):
    """A one-page payout advice for one PAID commission of this partner. It is not a GST tax invoice."""
    c = db.get(models.Commission, commission_id)
    if not c or c.dsa_id != user.id:
        raise HTTPException(404, "Commission not found")
    if c.status != "Paid":
        raise HTTPException(409, "A payout advice is available only after the commission is paid.")
    colors, A4, landscape, styles, mm, Paragraph, Doc, Spacer, Table, TableStyle = pdf_tools()

    lead = db.get(models.Lead, c.lead_id)
    profile = db.scalar(select(models.DSAProfile).where(models.DSAProfile.user_id == user.id))
    code = f"PB-DSA-{user.id:04d}"
    st = styles()
    buf = io.BytesIO()
    doc = Doc(buf, pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm, topMargin=20 * mm, bottomMargin=20 * mm, title="Payout advice")
    rows = [
        ["Advice no.", f"PA-{c.id:06d}"], ["Payment date", ist_date(c.paid_at)], ["UTR number", c.utr],
        ["Partner", user.name], ["Firm", profile.firm_name if profile else "-"], ["DSA ID", code],
        ["Lead", f"#{c.lead_id} - {lead.name if lead else ''}"], ["Product", c.product], ["Bank / lender", c.bank or "-"],
        ["Loan disbursed", f"Rs {c.disbursed_lakh:g} lakh"], ["Partner share (before TDS)", rs(c.dsa_amount)],
        [f"TDS ({c.tds_pct:g}%)", rs(c.tds_amount)], ["Net amount paid", rs(c.net_amount)],
    ]
    table = Table([[str(a), str(b)] for a, b in rows], colWidths=[62 * mm, 108 * mm])  # plain text cells: no escaping here
    table.setStyle(TableStyle([
        ("FONTSIZE", (0, 0), (-1, -1), 10), ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
        ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"), ("LINEBELOW", (0, 0), (-1, -1), 0.4, colors.HexColor("#b9cbbf")),
        ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#e8f4d9")), ("TOPPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ]))
    doc.build([Paragraph("Paisa Business", st["Title"]), Paragraph("Commission payout advice", st["Heading2"]), Spacer(1, 6 * mm), table,
               Spacer(1, 8 * mm),
               Paragraph("This is a system generated payout advice for the commission paid to you. It is not a GST tax invoice.", st["Italic"])])
    return pdf_response(buf.getvalue(), f"payout-advice-{c.id}.pdf")