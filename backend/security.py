import hashlib, hmac, os, secrets, time
import jwt
from dotenv import load_dotenv
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

import models
from db import get_db

load_dotenv()
SECRET = os.getenv("JWT_SECRET", "dev-secret-change-me")
bearer = HTTPBearer(auto_error=False)
STAFF_ROLES = ("admin", "staff")


def _hash(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 200_000).hex()


def hash_password(password):
    salt = secrets.token_hex(16)
    return f"{salt}${_hash(password, salt)}"


def verify_password(password, stored):
    salt, digest = stored.split("$")
    return hmac.compare_digest(_hash(password, salt), digest)


def make_token(user_id, role):
    hours = 8 if role in STAFF_ROLES else 24
    return jwt.encode({"sub": str(user_id), "role": role, "exp": int(time.time()) + hours * 3600}, SECRET, algorithm="HS256")


def current_user(creds: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)):
    """Any logged-in, non-blocked user. Role and status are read from the database, not from the token."""
    if not creds:
        raise HTTPException(401, "Please log in")
    try:
        payload = jwt.decode(creds.credentials, SECRET, algorithms=["HS256"])
        user = db.get(models.User, int(payload["sub"]))
    except (jwt.PyJWTError, KeyError, ValueError):
        raise HTTPException(401, "Session expired, please log in again")
    if not user or user.status == "blocked":
        raise HTTPException(401, "Session expired, please log in again")
    return user


def require_role(*roles):
    def check(user: models.User = Depends(current_user)):
        if user.role not in roles:
            raise HTTPException(403, "You do not have access to this")
        return user
    return check


require_staff = require_role(*STAFF_ROLES)