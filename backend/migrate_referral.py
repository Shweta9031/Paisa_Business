"""One-time migration: adds referral columns to the users table and gives every existing partner a referral code.
Run once from the backend folder:  python migrate_referral.py
Safe to run again."""
from sqlalchemy import text

from db import engine

with engine.begin() as conn:
    cols = {row[1] for row in conn.execute(text("PRAGMA table_info(users)"))}
    if "referral_code" not in cols:
        conn.execute(text("ALTER TABLE users ADD COLUMN referral_code VARCHAR(12)"))
    if "referred_by" not in cols:
        conn.execute(text("ALTER TABLE users ADD COLUMN referred_by INTEGER REFERENCES users(id)"))
    conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_referral_code ON users (referral_code)"))
    conn.execute(text("CREATE INDEX IF NOT EXISTS ix_users_referred_by ON users (referred_by)"))
    # existing partners get PB + 4-digit user id, like PB0007
    conn.execute(text("UPDATE users SET referral_code = 'PB' || printf('%04d', id) WHERE role = 'dsa' AND referral_code IS NULL"))
    n = conn.execute(text("SELECT COUNT(*) FROM users WHERE referral_code IS NOT NULL")).scalar()
print(f"Done. {n} partner(s) have a referral code.")