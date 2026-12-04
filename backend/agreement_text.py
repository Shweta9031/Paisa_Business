"""The partner (DSA) agreement text, kept on the server so the website and the signed copy always match.
This is a PLACEHOLDER. When the legal advisor gives the final text, change the title, intro and points here
and bump VERSION (for example "v1"). Each signature stores the version and a hash of the exact text that was signed."""
import hashlib
import html
from datetime import timedelta, timezone

VERSION = "v0-draft"
TITLE = "Partner (DSA) Agreement"
INTRO = "Draft text. The final agreement approved by the company's legal advisor will replace this. By signing you accept the following terms:"
POINTS = [
    "I will submit only genuine leads, and only with the customer's knowledge and consent.",
    "My commission is paid as per the payout structure shared by Paisa Business, after the bank disburses the loan.",
    "TDS and other deductions required by law will be deducted from my commission.",
    "I will not collect any money from a customer in the name of Paisa Business.",
    "The details and documents I gave are mine and are correct. Paisa Business may verify them.",
    "Paisa Business may suspend or close my partner account if I break these terms.",
]

IST = timezone(timedelta(hours=5, minutes=30))


def as_dict():
    return {"version": VERSION, "title": TITLE, "intro": INTRO, "points": POINTS}


def text_hash():
    return hashlib.sha256("\n".join([VERSION, TITLE, INTRO, *POINTS]).encode("utf-8")).hexdigest()


def plain_text():
    return "\n".join([TITLE + " (" + VERSION + ")", "", INTRO, "", *[f"{i}. {p}" for i, p in enumerate(POINTS, 1)]])


def when_text(signed_at):
    return signed_at.astimezone(IST).strftime("%d %b %Y, %I:%M %p IST")


_CSS = ("body{font-family:Arial,Helvetica,sans-serif;max-width:720px;margin:32px auto;padding:0 20px;color:#1b2b24;line-height:1.6}"
        "h1{font-size:24px;margin:0 0 4px}.v{color:#5a6b63;margin:0 0 20px}li{margin:8px 0}"
        ".sig{margin-top:28px;padding:16px 18px;border:1px solid #dde7df;border-radius:10px;background:#f4f8f3}"
        ".sig b{font-size:20px}.meta{font-size:13px;color:#5a6b63;margin-top:10px;word-break:break-all}")


def signed_copy_html(name, email, signed_at, ip, version, digest):
    """A self-contained HTML copy of what was signed. Open it and use Print > Save as PDF if a PDF is needed."""
    e = html.escape
    points = "".join(f"<li>{e(p)}</li>" for p in POINTS)
    return (
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        f"<title>Signed {e(TITLE)} - {e(name)}</title><style>{_CSS}</style></head><body>"
        f"<h1>{e(TITLE)}</h1><p class=\"v\">Version {e(version)} &middot; Paisa Business</p>"
        f"<p>{e(INTRO)}</p><ol>{points}</ol>"
        f"<div class=\"sig\"><div>Signed electronically by</div><b>{e(name)}</b>"
        f"<div>{e(email)}</div><div>on {e(when_text(signed_at))}</div>"
        f"<div class=\"meta\">Verified with a one-time code sent to {e(email)}. IP address: {e(ip or '-')}.<br>"
        f"Agreement text fingerprint (SHA-256): {e(digest)}</div></div></body></html>"
    )