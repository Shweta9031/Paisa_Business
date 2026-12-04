"""Partner commission: admin sets the rates, a disbursed partner lead creates a commission, admin marks it paid.

All money is in rupees. The loan amount is entered in lakh.
  company commission = disbursed amount x bank %      (what the bank pays us)
  partner share      = company commission x partner share %
TDS is decided when the commission is paid, so the tax rate is never hard-coded here.
The rates are copied into every commission, so changing a rate later never changes old commissions.

Rates (PayoutRate):
  - one row per revision; a change is a new row, so the table is also the revision history
  - a bank-wise rate (product + bank) wins over the product's default rate (bank left empty)
  - a new rate starts as Pending; an admin approves it, then it is used from its effective date
"""
import io
import re
from datetime import date, datetime, timedelta, timezone
from typing import Literal, get_args

from fastapi import APIRouter, Depends, HTTPException, Response
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

import lead_ops
import models
from auth import deliver
from db import get_db
from security import require_role, require_staff

router = APIRouter(prefix="/api/commission", tags=["commission"])
admin_only = require_role("admin")  # money decisions are an admin job

Product = Literal["Business Loan", "CC / OD", "LAP / LRD", "Machinery Finance", "Project Funding"]
PRODUCTS = list(get_args(Product))
LAKH = 100000
IST = timezone(timedelta(hours=5, minutes=30))


class RateIn(BaseModel):
    product: Product
    bank: str = Field(default="", max_length=100)  # empty = all banks (default rate)
    bank_pct: float = Field(gt=0, le=10)
    dsa_share_pct: float = Field(gt=0, le=100)
    effective_from: date


class DisburseIn(BaseModel):
    lead_id: int
    product: Product
    disbursed_lakh: float = Field(gt=0, le=10000)
    bank: str = Field(default="", max_length=100)


class TargetIn(BaseModel):
    target_lakh: float = Field(ge=0, le=100000)  # 0 removes the target


class PayIn(BaseModel):
    tds_pct: float = Field(ge=0, le=30)
    utr: str = Field(min_length=6, max_length=30)


def money(x):
    return round(float(x), 2)


def today_ist():
    return datetime.now(IST).date()


def bank_name(s):
    return " ".join((s or "").split())


def bank_key(s):
    return bank_name(s).lower()


def find_rate(db, product, bank, on_date):
    """The rate in force on a date: an Active rate whose effective date has come.
    A rate for this exact bank wins over the product's default (all banks) rate.
    Of several revisions, the latest effective date wins (then the newest row)."""
    key = bank_key(bank)
    keys = [key, ""] if key else [""]
    rows = db.scalars(
        select(models.PayoutRate).where(
            models.PayoutRate.product == product,
            models.PayoutRate.status == "Active",
            models.PayoutRate.effective_from <= on_date,
            models.PayoutRate.bank_key.in_(keys),
        )
    ).all()
    for want in keys:  # exact bank first, then the default
        group = [r for r in rows if r.bank_key == want]
        if group:
            return max(group, key=lambda r: (r.effective_from, r.id))
    return None


def rate_row(r, names, state):
    return {
        "id": r.id, "product": r.product, "bank": r.bank, "bank_pct": r.bank_pct, "dsa_share_pct": r.dsa_share_pct,
        "effective_from": r.effective_from.isoformat(), "status": r.status, "state": state,
        "created_by": names.get(r.created_by, "Migrated" if r.created_by is None else "Unknown"),
        "approved_by": names.get(r.approved_by, "") if r.approved_by else "",
        "created_at": r.created_at.isoformat(),
        "decided_at": r.decided_at.isoformat() if r.decided_at else None,
    }


def rates_payload(db):
    """All rate rows, each tagged: Current (in force now), Scheduled (approved, starts later),
    Pending (waiting for approval), Rejected, or Old (replaced by a newer one)."""
    today = today_ist()
    rows = db.scalars(
        select(models.PayoutRate).order_by(
            models.PayoutRate.product, models.PayoutRate.bank_key,
            models.PayoutRate.effective_from.desc(), models.PayoutRate.id.desc(),
        )
    ).all()
    ids = {i for r in rows for i in (r.created_by, r.approved_by) if i}
    names = dict(db.execute(select(models.User.id, models.User.name).where(models.User.id.in_(ids))).all()) if ids else {}
    seen_current = set()
    out = []
    for r in rows:  # newest first inside every product + bank group
        group = (r.product, r.bank_key)
        if r.status == "Pending":
            state = "Pending"
        elif r.status == "Rejected":
            state = "Rejected"
        elif r.effective_from > today:
            state = "Scheduled"
        elif group not in seen_current:
            seen_current.add(group)
            state = "Current"
        else:
            state = "Old"
        out.append(rate_row(r, names, state))
    banks = sorted({r.bank for r in rows if r.bank}, key=str.lower)
    return {"rows": out, "banks": banks, "today": today.isoformat()}


def as_ist(dt):
    """SQLite gives back times without a timezone; they were saved as UTC, so say so before converting."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(IST)


def month_of(dt):
    return as_ist(dt).strftime("%Y-%m")


def check_month(month):
    """A valid YYYY-MM, or this month (Indian time) when empty."""
    month = (month or "").strip()
    if not month:
        return today_ist().strftime("%Y-%m")
    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month):
        raise HTTPException(422, "Month must look like 2026-12")
    return month


def month_standings(db, month):
    """Every active partner with the business of one month (Indian time), ranked by disbursed amount.
    Also gives the bank-wise split of the month. Used by the admin reports and by the partner's ranking."""
    partners = db.execute(select(models.User.id, models.User.name).where(
        models.User.role == "dsa", models.User.status == "active")).all()
    targets = {t.dsa_id: t.target_lakh for t in db.scalars(select(models.PartnerTarget))}
    comms = [c for c in db.scalars(select(models.Commission).order_by(models.Commission.id).limit(5000))
             if month_of(c.created_at) == month]

    by = {pid: {"dsa_id": pid, "name": name, "cases": 0, "disbursed_lakh": 0.0, "gross": 0.0, "dsa_amount": 0.0}
          for pid, name in partners}
    banks = {}
    for c in comms:
        p = by.get(c.dsa_id)
        if p:
            p["cases"] += 1
            p["disbursed_lakh"] += c.disbursed_lakh
            p["gross"] += c.gross
            p["dsa_amount"] += c.dsa_amount
        label = c.bank or "Not specified"
        b = banks.setdefault(label.lower(), {"bank": label, "cases": 0, "disbursed_lakh": 0.0, "gross": 0.0, "dsa_amount": 0.0})
        b["cases"] += 1
        b["disbursed_lakh"] += c.disbursed_lakh
        b["gross"] += c.gross
        b["dsa_amount"] += c.dsa_amount

    ranking = sorted(by.values(), key=lambda p: (-p["disbursed_lakh"], -p["cases"], p["dsa_id"]))
    for i, p in enumerate(ranking, start=1):
        p["rank"] = i
        p["target_lakh"] = targets.get(p["dsa_id"], 0)
        p["achievement_pct"] = round(p["disbursed_lakh"] / p["target_lakh"] * 100, 1) if p["target_lakh"] else None
        for k in ("disbursed_lakh", "gross", "dsa_amount"):
            p[k] = money(p[k])
    bank_rows = sorted(banks.values(), key=lambda b: -b["disbursed_lakh"])
    for b in bank_rows:
        for k in ("disbursed_lakh", "gross", "dsa_amount"):
            b[k] = money(b[k])
        b["margin"] = money(b["gross"] - b["dsa_amount"])
    return {"month": month, "ranking": ranking, "banks": bank_rows,
            "totals": {"cases": len(comms), "disbursed_lakh": money(sum(c.disbursed_lakh for c in comms)),
                       "gross": money(sum(c.gross for c in comms)), "dsa_amount": money(sum(c.dsa_amount for c in comms)),
                       "margin": money(sum(c.gross - c.dsa_amount for c in comms))}}


def row(c, dsa_name="", lead_name=""):
    return {
        "id": c.id, "lead_id": c.lead_id, "lead_name": lead_name, "dsa_id": c.dsa_id, "dsa_name": dsa_name,
        "product": c.product, "bank": c.bank, "disbursed_lakh": c.disbursed_lakh,
        "bank_pct": c.bank_pct, "dsa_share_pct": c.dsa_share_pct, "gross": c.gross, "dsa_amount": c.dsa_amount,
        "tds_pct": c.tds_pct, "tds_amount": c.tds_amount, "net_amount": c.net_amount, "status": c.status,
        "utr": c.utr, "paid_at": c.paid_at.isoformat() if c.paid_at else None, "created_at": c.created_at.isoformat(),
    }


# ----------------------------------------------------------------------- rates

@router.get("/rates")
def get_rates(db: Session = Depends(get_db), _staff=Depends(require_staff)):
    return rates_payload(db)


@router.get("/rates/lookup")
def lookup_rate(product: str, bank: str = "", db: Session = Depends(get_db), _staff=Depends(require_staff)):
    """The rate that would be used today for this product and bank (for the Disbursed form)."""
    if product not in PRODUCTS:
        raise HTTPException(422, "Unknown loan product")
    r = find_rate(db, product, bank, today_ist())
    if not r:
        return {"set": False}
    return {"set": True, "bank_pct": r.bank_pct, "dsa_share_pct": r.dsa_share_pct,
            "effective_from": r.effective_from.isoformat(), "bank_match": bool(r.bank_key), "rate_bank": r.bank}


@router.post("/rates")
def add_rate(body: RateIn, db: Session = Depends(get_db), admin=Depends(admin_only)):
    """Adds a new rate revision. It stays Pending until an admin approves it."""
    if body.effective_from < today_ist():
        raise HTTPException(422, "The effective date cannot be in the past. Use today or a later date.")
    name = bank_name(body.bank)
    key = name.lower()
    clash = db.scalar(select(models.PayoutRate.id).where(
        models.PayoutRate.product == body.product, models.PayoutRate.bank_key == key,
        models.PayoutRate.effective_from == body.effective_from, models.PayoutRate.status == "Pending"))
    if clash:
        raise HTTPException(409, "A pending rate for the same product, bank and date already exists. Approve or reject it first.")
    r = models.PayoutRate(product=body.product, bank=name, bank_key=key, bank_pct=body.bank_pct,
                          dsa_share_pct=body.dsa_share_pct, effective_from=body.effective_from,
                          status="Pending", created_by=getattr(admin, "id", None))
    db.add(r)
    db.commit()
    return rates_payload(db)


def decide(rate_id, db, admin, new_status):
    r = db.get(models.PayoutRate, rate_id)
    if not r:
        raise HTTPException(404, "Rate not found")
    if r.status != "Pending":
        raise HTTPException(409, f"This rate is already {r.status}.")
    r.status = new_status
    r.approved_by = getattr(admin, "id", None)
    r.decided_at = datetime.now(timezone.utc)
    db.commit()
    return rates_payload(db)


@router.post("/rates/{rate_id}/approve")
def approve_rate(rate_id: int, db: Session = Depends(get_db), admin=Depends(admin_only)):
    return decide(rate_id, db, admin, "Active")


@router.post("/rates/{rate_id}/reject")
def reject_rate(rate_id: int, db: Session = Depends(get_db), admin=Depends(admin_only)):
    return decide(rate_id, db, admin, "Rejected")


# ----------------------------------------------------------------- commissions

@router.post("/disburse")
def disburse(body: DisburseIn, db: Session = Depends(get_db), staff=Depends(require_staff)):
    """Marks a partner lead as Disbursed and creates (or updates, while still pending) its commission."""
    lead = db.get(models.Lead, body.lead_id)
    if not lead:
        raise HTTPException(404, "Lead not found")
    if not lead.dsa_id:
        raise HTTPException(422, "This lead has no partner, so there is no commission. Change its status normally.")
    rate = find_rate(db, body.product, body.bank, today_ist())
    if not rate:
        raise HTTPException(422, f"No approved commission rate is in force for {body.product}. Add and approve one first (Commissions tab, Rates).")
    c = db.scalar(select(models.Commission).where(models.Commission.lead_id == lead.id))
    if c and c.status == "Paid":
        raise HTTPException(409, "The commission of this lead is already paid.")

    gross = money(body.disbursed_lakh * LAKH * rate.bank_pct / 100)
    share = money(gross * rate.dsa_share_pct / 100)
    if not c:
        c = models.Commission(lead_id=lead.id, dsa_id=lead.dsa_id, product=body.product, disbursed_lakh=body.disbursed_lakh,
                              bank_pct=rate.bank_pct, dsa_share_pct=rate.dsa_share_pct, gross=gross, dsa_amount=share)
        db.add(c)
    c.product, c.disbursed_lakh = body.product, body.disbursed_lakh
    c.bank_pct, c.dsa_share_pct, c.gross, c.dsa_amount = rate.bank_pct, rate.dsa_share_pct, gross, share
    c.bank = bank_name(body.bank)
    old_status = lead.status
    lead.status = "Disbursed"
    lead_ops.log_event(db, lead.id, "disburse",
                       f"Marked Disbursed: {body.product}, Rs {body.disbursed_lakh:g} lakh" + (f", {c.bank}" if c.bank else "")
                       + f". Partner commission Rs {share:,.2f} (was {old_status})", staff)
    db.commit()
    return row(c)


@router.get("/reports")
def reports(month: str = "", db: Session = Depends(get_db), _admin=Depends(admin_only)):
    """Bank-wise business, partner ranking and target achievement for one month."""
    return month_standings(db, check_month(month))


@router.put("/targets/{dsa_id}")
def set_target(dsa_id: int, body: TargetIn, db: Session = Depends(get_db), _admin=Depends(admin_only)):
    u = db.get(models.User, dsa_id)
    if not u or u.role != "dsa":
        raise HTTPException(404, "Partner not found")
    t = db.scalar(select(models.PartnerTarget).where(models.PartnerTarget.dsa_id == dsa_id))
    if body.target_lakh == 0:
        if t:
            db.delete(t)
    elif t:
        t.target_lakh, t.updated_at = body.target_lakh, datetime.now(timezone.utc)
    else:
        db.add(models.PartnerTarget(dsa_id=dsa_id, target_lakh=body.target_lakh))
    db.commit()
    return {"ok": True}


@router.get("/reports/export")
def export_reports(month: str = "", db: Session = Depends(get_db), _admin=Depends(admin_only)):
    """Excel with two sheets: bank-wise report and partner ranking, for one month."""
    data = month_standings(db, check_month(month))
    wb = Workbook()
    fill = PatternFill("solid", fgColor="0A2E1F")

    def sheet(ws, title, head, rows, widths, money_cols):
        ws.append([title])
        ws.append([f"Month: {data['month']}", f"Created on: {today_ist().strftime('%d-%m-%Y')}"])
        ws.append([])
        ws.append(head)
        hr = ws.max_row
        for r in rows:
            ws.append(r)
        ws["A1"].font = Font(bold=True, size=14)
        for col in range(1, len(head) + 1):
            cell = ws.cell(hr, col)
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = fill
            cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        for r in range(hr + 1, ws.max_row + 1):
            for col in money_cols:
                ws.cell(r, col).number_format = "#,##0.00"
        for i, w in enumerate(widths, start=1):
            ws.column_dimensions[get_column_letter(i)].width = w
        ws.freeze_panes = ws.cell(hr + 1, 1)

    b = wb.active
    b.title = "Bank-wise"
    t = data["totals"]
    sheet(b, "Paisa Business - Bank-wise business report",
          ["Bank", "Cases", "Loan disbursed (Rs lakh)", "Company commission (Rs)", "Partner share (Rs)", "Company margin (Rs)"],
          [[x["bank"], x["cases"], x["disbursed_lakh"], x["gross"], x["dsa_amount"], x["margin"]] for x in data["banks"]]
          + [["Total", t["cases"], t["disbursed_lakh"], t["gross"], t["dsa_amount"], t["margin"]]],
          [26, 9, 18, 20, 18, 18], (3, 4, 5, 6))
    b.cell(b.max_row, 1).font = Font(bold=True)

    r = wb.create_sheet("Partner ranking")
    sheet(r, "Paisa Business - Partner ranking and target",
          ["Rank", "DSA ID", "Partner", "Cases", "Loan disbursed (Rs lakh)", "Target (Rs lakh)", "Achievement %", "Company commission (Rs)", "Partner share (Rs)"],
          [[x["rank"], f"PB-DSA-{x['dsa_id']:04d}", x["name"], x["cases"], x["disbursed_lakh"],
            x["target_lakh"] or None, x["achievement_pct"], x["gross"], x["dsa_amount"]] for x in data["ranking"]],
          [7, 14, 24, 9, 18, 14, 14, 20, 18], (5, 6, 8, 9))

    buf = io.BytesIO()
    wb.save(buf)
    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="business-report-{data["month"]}.xlsx"'},
    )


@router.get("/export")
def export_commissions(month: str = "", db: Session = Depends(get_db), _admin=Depends(admin_only)):
    """Accounts report of all partners as an Excel file, with the company's commission and margin.
    month = YYYY-MM limits it to commissions created (leads disbursed) in that month, Indian time."""
    month = month.strip()
    if month and not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month):
        raise HTTPException(422, "Month must look like 2026-12")

    stmt = (select(models.Commission, models.User.name, models.Lead.name)
            .join(models.User, models.User.id == models.Commission.dsa_id)
            .join(models.Lead, models.Lead.id == models.Commission.lead_id)
            .order_by(models.Commission.id).limit(5000))
    found = db.execute(stmt).all()
    if month:
        found = [f for f in found if month_of(f[0].created_at) == month]

    def d(dt):
        return as_ist(dt).strftime("%d-%m-%Y") if dt else ""

    wb = Workbook()
    ws = wb.active
    ws.title = "Commission report"
    ws.append(["Paisa Business - Commission and payout report (all partners)"])
    ws.append([f"Period: {month or 'All time'}", f"Created on: {today_ist().strftime('%d-%m-%Y')}"])
    ws.append([])
    head = ["Disbursed on", "DSA ID", "Partner", "Lead ID", "Customer", "Product", "Bank", "Loan disbursed (Rs lakh)",
            "Bank %", "Company commission (Rs)", "Partner share %", "Partner share (Rs)", "Company margin (Rs)",
            "TDS %", "TDS (Rs)", "Net payout (Rs)", "Status", "UTR", "Payment date"]
    ws.append(head)
    head_row = ws.max_row

    for c, dsa_name, lead_name in found:
        paid = c.status == "Paid"
        ws.append([d(c.created_at), f"PB-DSA-{c.dsa_id:04d}", dsa_name, c.lead_id, lead_name, c.product, c.bank,
                   c.disbursed_lakh, c.bank_pct, c.gross, c.dsa_share_pct, c.dsa_amount, money(c.gross - c.dsa_amount),
                   c.tds_pct if paid else None, c.tds_amount if paid else None, c.net_amount if paid else None,
                   c.status, c.utr if paid else "", d(c.paid_at)])
    last = ws.max_row

    rows = [c for c, _, _ in found]
    totals = [
        ("Total loan disbursed (Rs lakh)", 8, sum(c.disbursed_lakh for c in rows)),
        ("Total company commission (Rs)", 10, sum(c.gross for c in rows)),
        ("Total partner share (Rs)", 12, sum(c.dsa_amount for c in rows)),
        ("Total company margin (Rs)", 13, sum(c.gross - c.dsa_amount for c in rows)),
        ("Partner share still pending (Rs)", 12, sum(c.dsa_amount for c in rows if c.status == "Pending")),
        ("Total TDS deducted (Rs)", 15, sum(c.tds_amount for c in rows if c.status == "Paid")),
        ("Total net paid to partners (Rs)", 16, sum(c.net_amount or 0 for c in rows if c.status == "Paid")),
    ]
    ws.append([])
    for label, col, value in totals:
        ws.append([label])
        r = ws.max_row
        ws.cell(r, col, money(value))
        ws.cell(r, 1).font = Font(bold=True)
        ws.cell(r, col).font = Font(bold=True)
        ws.cell(r, col).number_format = "#,##0.00"

    ws["A1"].font = Font(bold=True, size=14)
    ws["A2"].font = Font(bold=True)
    fill = PatternFill("solid", fgColor="0A2E1F")
    for col in range(1, len(head) + 1):
        cell = ws.cell(head_row, col)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = fill
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    for r in range(head_row + 1, last + 1):
        for col in (10, 12, 13, 15, 16):
            ws.cell(r, col).number_format = "#,##0.00"
    for col, w in enumerate([13, 14, 22, 9, 22, 18, 16, 14, 8, 16, 10, 16, 16, 8, 12, 16, 10, 18, 13], start=1):
        ws.column_dimensions[get_column_letter(col)].width = w
    ws.freeze_panes = ws.cell(head_row + 1, 1)

    buf = io.BytesIO()
    wb.save(buf)
    name = f"commission-report-{month or 'all'}.xlsx"
    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


@router.get("")
def list_commissions(db: Session = Depends(get_db), _admin=Depends(admin_only)):
    stmt = (select(models.Commission, models.User.name, models.Lead.name)
            .join(models.User, models.User.id == models.Commission.dsa_id)
            .join(models.Lead, models.Lead.id == models.Commission.lead_id)
            .order_by(models.Commission.id.desc()).limit(500))
    rows = [row(c, dsa_name, lead_name) for c, dsa_name, lead_name in db.execute(stmt).all()]
    return {
        "summary": {
            "pending": money(sum(r["dsa_amount"] for r in rows if r["status"] == "Pending")),
            "paid": money(sum(r["net_amount"] or 0 for r in rows if r["status"] == "Paid")),
            "count": len(rows),
        },
        "rows": rows,
    }


@router.post("/{commission_id}/pay")
def pay(commission_id: int, body: PayIn, db: Session = Depends(get_db), _admin=Depends(admin_only)):
    c = db.get(models.Commission, commission_id)
    if not c:
        raise HTTPException(404, "Commission not found")
    if c.status == "Paid":
        raise HTTPException(409, "This commission is already paid.")
    c.tds_pct = body.tds_pct
    c.tds_amount = money(c.dsa_amount * body.tds_pct / 100)
    c.net_amount = money(c.dsa_amount - c.tds_amount)
    c.utr = body.utr.strip()
    c.status = "Paid"
    c.paid_at = datetime.now(timezone.utc)
    db.commit()

    u = db.get(models.User, c.dsa_id)
    if u and u.email:
        try:  # best effort: a mail problem must never undo the payment record
            deliver(u.email, f"Commission paid: Rs {c.net_amount:,.2f}",
                    f"Hello {u.name or 'Partner'},\n\nYour commission for lead #{c.lead_id} ({c.product}) has been paid.\n"
                    f"Partner share: Rs {c.dsa_amount:,.2f}\nTDS ({c.tds_pct}%): Rs {c.tds_amount:,.2f}\n"
                    f"Net paid: Rs {c.net_amount:,.2f}\nUTR: {c.utr}\n\nPaisa Business")
        except Exception as e:
            print(f"[EMAIL FAILED] {e}")
    return row(c)


@router.delete("/{commission_id}")
def cancel(commission_id: int, db: Session = Depends(get_db), admin=Depends(admin_only)):
    """Cancels a commission that is still pending (for example a wrong amount). The lead status stays as it is."""
    c = db.get(models.Commission, commission_id)
    if not c:
        raise HTTPException(404, "Commission not found")
    if c.status == "Paid":
        raise HTTPException(409, "A paid commission cannot be cancelled.")
    lead_ops.log_event(db, c.lead_id, "disburse", f"Pending commission cancelled (Rs {c.dsa_amount:,.2f})", admin)
    db.delete(c)
    db.commit()
    return {"ok": True}