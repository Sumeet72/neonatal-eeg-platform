"""Passwords, sign-in tokens, rate limits and who may open which record."""
from datetime import timedelta

from fastapi import Depends, HTTPException
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from passlib.context import CryptContext

from .config import settings
from .db import col, now

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")
DUMMY_HASH = pwd_context.hash("not-a-real-password")


def hash_password(password):
    return pwd_context.hash(password)


def verify_password(password, hashed):
    return pwd_context.verify(password, hashed)


def create_access_token(user):
    return jwt.encode({"sub": user["_id"], "v": user["token_version"],
                       "exp": now() + timedelta(minutes=settings.jwt_expire_minutes)},
                      settings.jwt_secret, algorithm="HS256")


def user_from_token(token):
    """The active user, or None. Signing out or a new password ends older tokens."""
    try:
        data = jwt.decode(token, settings.jwt_secret, algorithms=["HS256"])
    except JWTError:
        return None
    user = col("users").find_one({"_id": str(data.get("sub", ""))})
    if not user or user["status"] != "active" or user["token_version"] != data.get("v"):
        return None
    return user


def current_user(token: str = Depends(oauth2_scheme)):
    user = user_from_token(token)
    if not user:
        raise HTTPException(401, "Please sign in again.")
    return user


def require(role):
    def check(user=Depends(current_user)):
        if user["role"] != role:
            raise HTTPException(403, f"This page is for {role} accounts.")
        return user
    return check


doctor_only, parent_only, admin_only = require("doctor"), require("parent"), require("admin")


def limit(key, most, seconds):
    """Allow `most` events per key in the period; then refuse."""
    since = now() - timedelta(seconds=seconds)
    if col("rateEvents").count_documents({"key": key, "at": {"$gt": since}}) >= most:
        raise HTTPException(429, "Too many attempts. Please wait a while and try again.")
    col("rateEvents").insert_one({"key": key, "at": now()})


def active_assignment(baby_id, **who):
    return col("doctorAssignments").find_one({"baby_id": baby_id, "status": "active", **who})


def baby_for(user, baby_id):
    """The baby, only for its own parent or its currently assigned doctor."""
    baby = col("babies").find_one({"_id": baby_id})
    allowed = baby and (
        (user["role"] == "parent" and baby["parent_id"] == user["_id"]) or
        (user["role"] == "doctor" and active_assignment(baby_id, doctor_id=user["_id"])))
    if not allowed:
        # The same answer for "missing" and "not yours", so IDs cannot be probed.
        raise HTTPException(404, "Baby record not found.")
    return baby


def baby_ids_for(user):
    if user["role"] == "parent":
        return [b["_id"] for b in col("babies").find({"parent_id": user["_id"]}, {"_id": 1})]
    return [a["baby_id"] for a in col("doctorAssignments").find(
        {"doctor_id": user["_id"], "status": "active"}, {"baby_id": 1})]
