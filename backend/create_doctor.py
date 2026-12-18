"""Create a reviewer account: python create_doctor.py"""
from getpass import getpass

from sqlalchemy import select

from app.database import Base, SessionLocal, engine
from app.models import User
from app.security import hash_password


def main():
    Base.metadata.create_all(bind=engine)
    name = input("Name: ").strip()
    email = input("Email: ").strip().lower()
    password = getpass("Password (12 or more characters): ")
    if not name or "@" not in email or not 12 <= len(password.encode()) <= 72:
        raise SystemExit("Enter a name, a valid email and a password of 12 to 72 characters.")
    with SessionLocal() as db:
        if db.scalar(select(User).where(User.email == email)):
            raise SystemExit("That email already has an account.")
        db.add(User(name=name, email=email, password_hash=hash_password(password), role="doctor"))
        db.commit()
    print("Account created.")


if __name__ == "__main__":
    main()
