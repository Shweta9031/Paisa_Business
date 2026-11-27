import hashlib, hmac, os, secrets, time
import jwt
from dotenv import load_dotenv
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

load_dotenv()
SECRET = os.getenv("JWT_SECRET", "dev-secret-change-me")
bearer = HTTPBearer(auto_error=False)


def _hash(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), 200_000).hex()


def hash_password(password):
    salt = secrets.token_hex(16)
    return f"{salt}${_hash(password, salt)}"


def verify_password(password, stored):
    salt, digest = stored.split("$")
    return hmac.compare_digest(_hash(password, salt), digest)


def make_token(user_id, role):
    return jwt.encode({"sub": str(user_id), "role": role, "exp": int(time.time()) + 8 * 3600}, SECRET, algorithm="HS256")


def require_staff(creds: HTTPAuthorizationCredentials | None = Depends(bearer)):
    if not creds:
        raise HTTPException(401, "Please log in")
    try:
        return jwt.decode(creds.credentials, SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(401, "Session expired, please log in again")