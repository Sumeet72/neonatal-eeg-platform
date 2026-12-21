"""Create the administrator: python create_admin.py"""
import sys
from getpass import getpass

from pymongo.errors import ConnectionFailure, DuplicateKeyError

from app.db import audit, col, create_indexes, insert
from app.security import hash_password


def main():
    try:
        create_indexes()
    except ConnectionFailure:
        raise SystemExit("MongoDB is not running.") from None
    if "--if-none" in sys.argv:
        if col("users").find_one({"role": "admin"}):
            return
        print("\nCreate the administrator login. The administrator approves doctor accounts.\n"
              "The password stays hidden while you type.")
    name, email = input("Name: ").strip(), input("Email: ").strip().lower()
    password = getpass("Password (12 or more characters): ")
    if not name or "@" not in email or not 12 <= len(password.encode()) <= 72:
        raise SystemExit("Enter a name, a valid email and a password of 12 to 72 characters.")
    try:
        user = insert("users", name=name, email=email, role="admin", status="active",
                      token_version=1, password_hash=hash_password(password))
    except DuplicateKeyError:
        raise SystemExit("That email already has an account. Use another one.") from None
    audit(user, "admin_created", "user", user["_id"])
    print("Administrator created.")


if __name__ == "__main__":
    main()
