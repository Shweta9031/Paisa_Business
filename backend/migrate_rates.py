"""One-time script: copies the old per-product rates (table commission_rates) into the new payout_rates table.

Run it once from the backend folder, after replacing models.py and commission.py:
    python migrate_rates.py
It is safe to run twice: a product that already has a default rate in the new table is skipped.
The old table is only read, never changed or deleted.
"""
from sqlalchemy import select, inspect

from db import Base, SessionLocal, engine
import models

Base.metadata.create_all(engine)  # creates payout_rates if it does not exist yet

if not inspect(engine).has_table("commission_rates"):
    print("No old commission_rates table found. Nothing to copy.")
    raise SystemExit

with SessionLocal() as db:
    old = db.scalars(select(models.CommissionRate)).all()
    copied = skipped = 0
    for o in old:
        exists = db.scalar(select(models.PayoutRate.id).where(
            models.PayoutRate.product == o.product, models.PayoutRate.bank_key == ""))
        if exists:
            skipped += 1
            continue
        # the saved date is in UTC, which is never later than the Indian date, so the rate is in force from day one
        db.add(models.PayoutRate(
            product=o.product, bank="", bank_key="", bank_pct=o.bank_pct, dsa_share_pct=o.dsa_share_pct,
            effective_from=o.updated_at.date(), status="Active"))
        copied += 1
    db.commit()
    print(f"Copied {copied} rate(s), skipped {skipped} (already there).")