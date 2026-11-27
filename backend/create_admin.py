import sys
import models
from db import Base, SessionLocal, engine
from security import hash_password

if len(sys.argv) != 3:
    sys.exit("Usage: python create_admin.py <email> <password>")
Base.metadata.create_all(engine)
email, password = sys.argv[1], sys.argv[2]
with SessionLocal() as db:
    user = db.query(models.User).filter_by(email=email).first()
    if user:
        user.password_hash = hash_password(password)
    else:
        db.add(models.User(email=email, password_hash=hash_password(password)))
    db.commit()
print("Admin ready:", email)