"""Email alerts for the admin. Without a Resend key this only prints in the terminal (see deliver in auth.py)."""
import os

from auth import deliver


def alert_admin(subject, text):
    to = os.getenv("ADMIN_EMAIL", "").strip()
    if not to:
        print(f"[ALERT SKIPPED] ADMIN_EMAIL is not set | {subject}")
        return
    try:
        deliver(to, subject, text)
    except Exception as e:  # an alert problem must never block the customer
        print(f"[ALERT FAILED] {e}")