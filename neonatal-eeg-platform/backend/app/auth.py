"""Registration with an email code, sign-in and password reset."""
import hashlib
import hmac
import secrets
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field, field_validator
from pymongo.errors import DuplicateKeyError

from .config import settings
from .db import audit, col, insert, now, out
from .notify import email_ready, notify, send_email
from .phones import clean_phone, field_errors, public
from .security import (DUMMY_HASH, create_access_token, current_user, hash_password, limit,
                       verify_password)

router = APIRouter(prefix="/api/auth", tags=["auth"])
CODE_MINUTES, RESEND_SECONDS, CODE_TRIES = 10, 60, 5
SENT = {"message": "If this address can be used, a 6-digit code is on its way.",
        "expires_minutes": CODE_MINUTES, "resend_seconds": RESEND_SECONDS}


class Email(BaseModel):
    email: EmailStr

    @field_validator("email")
    @classmethod
    def lower(cls, v):
        return v.lower()


class Password(BaseModel):
    password: str = Field(min_length=8, max_length=72)
    confirm_password: str = Field(max_length=200)

    @field_validator("password")
    @classmethod
    def strong(cls, v):
        if len(v.encode()) > 72:
            raise ValueError("The password is too long.")
        if v.isdigit() or v.isalpha():
            raise ValueError("Use letters together with numbers or symbols.")
        return v

    @field_validator("confirm_password")
    @classmethod
    def same(cls, v, info):
        if "password" in info.data and v != info.data["password"]:
            raise ValueError("The two passwords are not the same.")
        return v


class Register(Email, Password):
    name: str = Field(min_length=2, max_length=120)
    role: Literal["parent", "doctor"]
    phone: str = Field(max_length=40)
    registration_number: str = Field("", max_length=60)
    qualification: str = Field("", max_length=120)
    specialty: str = Field("", max_length=120)
    clinic_name: str = Field("", max_length=160)
    clinic_address: str = Field("", max_length=300)

    @field_validator("name")
    @classmethod
    def full_name(cls, v):
        if len(v.strip()) < 2:
            raise ValueError("Enter your full name.")
        return v.strip()

    @field_validator("phone")
    @classmethod
    def valid_phone(cls, v):
        v = clean_phone(v)
        if not v:
            raise ValueError("Enter your phone number.")
        return v

    def check_doctor(self):
        if self.role == "doctor":
            field_errors({k: m for k, m in (
                ("registration_number", "Enter your medical registration number."),
                ("specialty", "Enter your specialty."),
                ("clinic_name", "Enter your clinic or hospital.")) if not getattr(self, k).strip()})


class Login(Email):
    password: str = Field(max_length=200)


class Code(Email):
    code: str = Field(pattern=r"^\d{6}$")


class Verify(Code):
    password: str = Field(max_length=200)


class Reset(Code, Password):
    pass


def _digest(user_id, purpose, code):
    return hmac.new(settings.jwt_secret.encode(), f"{user_id}:{purpose}:{code}".encode(),
                    hashlib.sha256).hexdigest()


def send_code(user, purpose):
    """Replace any earlier code. Waiting time and hourly limit are per account."""
    last = col("otps").find_one({"user_id": user["_id"], "purpose": purpose})
    if last and now() - last["sent_at"] < timedelta(seconds=RESEND_SECONDS):
        return
    limit(f"code:{user['_id']}", 5, 3600)
    code = f"{secrets.randbelow(10**6):06d}"
    col("otps").replace_one({"user_id": user["_id"], "purpose": purpose}, {
        "user_id": user["_id"], "purpose": purpose, "digest": _digest(user["_id"], purpose, code),
        "tries": 0, "sent_at": now(), "expires_at": now() + timedelta(minutes=CODE_MINUTES)},
        upsert=True)
    what = "confirm your email address" if purpose == "verify" else "choose a new password"
    send_email(user["email"], "Your NeuroAI code",
               f"Your code to {what} is {code}\n\nIt expires in {CODE_MINUTES} minutes. "
               "Do not share it. If you did not ask for it, ignore this message.", "code")


def use_code(user, purpose, code):
    """True once for a correct, unexpired code. Each guess is counted before it is checked."""
    entry = user and col("otps").find_one_and_update(
        {"user_id": user["_id"], "purpose": purpose, "tries": {"$lt": CODE_TRIES},
         "expires_at": {"$gt": now()}}, {"$inc": {"tries": 1}})
    if not entry or not hmac.compare_digest(entry["digest"], _digest(user["_id"], purpose, code)):
        raise HTTPException(400, "The code is wrong or has expired. Ask for a new one.")
    col("otps").delete_one({"_id": entry["_id"]})


@router.get("/settings")
def auth_settings():
    return {"email_ready": email_ready(), "countries": public()}


@router.post("/register", status_code=202)
def register(data: Register, request: Request):
    data.check_doctor()
    limit(f"register:{request.client.host}", 20, 3600)
    user = col("users").find_one({"email": data.email})
    if user and user["status"] != "pending_email":
        send_email(user["email"], "You already have a NeuroAI account",
                   "Someone tried to register with this address. If it was you, sign in or use "
                   "\"Forgot password\". Otherwise you can ignore this message.", "existing")
        return SENT
    fields = {"name": data.name, "role": data.role, "password_hash": hash_password(data.password)}
    if user:
        col("users").update_one({"_id": user["_id"], "status": "pending_email"}, {"$set": fields})
        user = {**user, **fields}
    else:
        try:
            user = insert("users", email=data.email, status="pending_email", token_version=1,
                          **fields)
        except DuplicateKeyError:
            return SENT
    col("doctors").delete_one({"user_id": user["_id"]})
    col("parents").delete_one({"user_id": user["_id"]})
    if data.role == "doctor":
        insert("doctors", user_id=user["_id"], phone=data.phone.strip(),
               registration_number=data.registration_number.strip(),
               qualification=data.qualification.strip(), specialty=data.specialty.strip(),
               clinic_name=data.clinic_name.strip(), clinic_address=data.clinic_address.strip(),
               approved_at=None)
    else:
        insert("parents", user_id=user["_id"], phone=data.phone.strip(), assistant_consent=False)
    send_code(user, "verify")
    return SENT


@router.post("/resend", status_code=202)
def resend(data: Email, request: Request):
    limit(f"resend:{request.client.host}", 20, 3600)
    user = col("users").find_one({"email": data.email, "status": "pending_email"})
    if user:
        send_code(user, "verify")
    return SENT


@router.post("/verify")
def verify(data: Verify, request: Request):
    """The password is asked again, so nobody else can register over a waiting account."""
    limit(f"verify:{request.client.host}", 40, 3600)
    user = col("users").find_one({"email": data.email, "status": "pending_email"})
    if user and not verify_password(data.password, user["password_hash"]):
        user = None
    use_code(user, "verify", data.code)
    # Doctors can see medical records, so a person checks their registration first.
    status = "pending_approval" if user["role"] == "doctor" else "active"
    col("users").update_one({"_id": user["_id"]}, {"$set": {"status": status, "verified_at": now()}})
    audit(user, "email_verified", "user", user["_id"])
    if status == "pending_approval":
        for admin in col("users").find({"role": "admin", "status": "active"}):
            notify(admin["_id"], "doctor_waiting", "A doctor account is waiting for approval",
                   user["name"], "doctors")
    return {"status": status}


@router.post("/login")
def login(data: Login, request: Request):
    limit(f"login:{data.email}:{request.client.host}", 10, 900)
    user = col("users").find_one({"email": data.email})
    correct = verify_password(data.password, user["password_hash"] if user else DUMMY_HASH)
    if not user or not correct:
        raise HTTPException(401, "Incorrect email or password.")
    problems = {"pending_email": "Confirm your email address first.",
                "pending_approval": "An administrator still has to approve this doctor account.",
                "disabled": "This account is disabled. Contact the administrator."}
    if user["status"] in problems:
        raise HTTPException(403, {"code": user["status"], "message": problems[user["status"]]})
    col("rateEvents").delete_many({"key": f"login:{data.email}:{request.client.host}"})
    audit(user, "signed_in")
    return {"access_token": create_access_token(user), "token_type": "bearer", "user": me(user)}


@router.post("/forgot", status_code=202)
def forgot(data: Email, request: Request):
    limit(f"forgot:{request.client.host}", 20, 3600)
    user = col("users").find_one({"email": data.email, "status": {"$ne": "pending_email"}})
    if user:
        send_code(user, "reset")
    return SENT


@router.post("/reset")
def reset(data: Reset, request: Request):
    limit(f"reset:{request.client.host}", 40, 3600)
    user = col("users").find_one({"email": data.email, "status": {"$ne": "pending_email"}})
    use_code(user, "reset", data.code)
    col("users").update_one({"_id": user["_id"]}, {
        "$set": {"password_hash": hash_password(data.password)}, "$inc": {"token_version": 1}})
    audit(user, "password_reset", "user", user["_id"])
    return {"message": "Password changed. Sign in with the new one."}


@router.post("/logout")
def logout(user=Depends(current_user)):
    col("users").update_one({"_id": user["_id"]}, {"$inc": {"token_version": 1}})
    audit(user, "signed_out")
    return {"message": "Signed out."}


@router.get("/me")
def me(user=Depends(current_user)):
    profile = None
    if user["role"] in ("doctor", "parent"):
        profile = out(col(user["role"] + "s").find_one({"user_id": user["_id"]}))
    return {"id": user["_id"], "name": user["name"], "email": user["email"], "role": user["role"],
            "profile": profile}
