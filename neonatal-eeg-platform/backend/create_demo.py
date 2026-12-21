"""Create demo accounts: an approved doctor, a parent and two babies. All data is invented.

Running it again only sets a new password, and adds what is missing.
"""
import sys
from getpass import getpass

import app.notify
from app.care import (BabyInput, Decision, LinkRequest, add_baby, decide_link, request_doctor)
from app.db import audit, col, create_indexes, insert, now
from app.security import hash_password

DOCTOR, PARENT = "doctor.demo@example.com", "parent.demo@example.com"
BABIES = [
    BabyInput(full_name="Aarav", date_of_birth="2026-12-01", sex="Male", parent_relationship="Mother",
              gestational_age_weeks=38, gestational_age_days=2, birth_weight_kg=2.85,
              birth_length_cm=48, head_circumference_cm=34, birth_type="Caesarean section",
              birth_status="NICU admission", hospital_name="Sample Newborn Clinic",
              allergies="None known", medical_history="Demo text. Brief jerking movements of the "
              "left arm were noticed soon after birth."),
    BabyInput(full_name="Meera", date_of_birth="2026-12-05", sex="Female",
              parent_relationship="Mother", gestational_age_weeks=36, gestational_age_days=4,
              birth_weight_kg=2.4, birth_length_cm=46, head_circumference_cm=32.5,
              birth_type="Vaginal delivery", birth_status="Special care nursery",
              hospital_name="Sample Newborn Clinic", allergies="None known")]


def account(email, name, role, password, **profile):
    user = col("users").find_one({"email": email})
    if user:
        col("users").update_one({"_id": user["_id"]}, {
            "$set": {"password_hash": hash_password(password), "status": "active"},
            "$inc": {"token_version": 1}})
    else:
        user = insert("users", email=email, name=name, role=role, status="active", token_version=1,
                      password_hash=hash_password(password), verified_at=now())
        insert(role + "s", user_id=user["_id"], **profile)
    audit(user, "demo_account_set", "user", user["_id"])
    return col("users").find_one({"_id": user["_id"]})


def create(password):
    create_indexes()
    app.notify.send_email = lambda *_, **__: None      # nobody reads these inboxes
    doctor = account(DOCTOR, "Dr Meera Iyer (demo)", "doctor", password, phone="+91 9876543210",
                     registration_number="DEMO-12345", qualification="MBBS, MD (demo)",
                     specialty="Neonatology", clinic_name="Sample Newborn Clinic",
                     clinic_address="12 Demo Road", approved_at=now(),
                     availability=[{"weekday": d, "start": "10:00", "end": "13:00"}
                                   for d in range(7)])
    parent = account(PARENT, "Asha Rao (demo)", "parent", password, phone="+91 9876543211",
                     assistant_consent=False)
    if not col("babies").find_one({"parent_id": parent["_id"]}):
        for data in BABIES:
            baby = add_baby(data, parent)
            link = request_doctor(baby["id"], LinkRequest(
                doctor_id=doctor["_id"], reason="Demo request", consent=True), parent)
            decide_link(link["id"], Decision(accept=True), doctor)


def valid(password):
    return 8 <= len(password.encode()) <= 72 and not password.isdigit() and not password.isalpha()


def main():
    if "--needed" in sys.argv:       # used by START.bat: is there any doctor to choose?
        raise SystemExit(0 if not col("users").find_one({"role": "doctor", "status": "active"}) else 3)
    print("\nChoose ONE password for both demo accounts: 8 or more characters, with a letter and a\n"
          "number. It stays hidden while you type.")
    for _ in range(3):
        password = getpass("Demo password: ")
        if not valid(password):
            print("Use 8 or more characters, with a letter and a number.")
        elif getpass("Type it again: ") != password:
            print("The two passwords are not the same.")
        else:
            create(password)
            print(f"\nReady. Sign in on the website with your demo password and:\n"
                  f"  Doctor:  {DOCTOR}\n  Parent:  {PARENT}\n"
                  "The doctor is already approved and linked to the babies Aarav and Meera.")
            return
    raise SystemExit("The demo accounts were not created.")


if __name__ == "__main__":
    main()
