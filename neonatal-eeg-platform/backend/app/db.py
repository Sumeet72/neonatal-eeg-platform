"""MongoDB access, indexes and small shared helpers."""
import secrets
import uuid
from datetime import datetime, timezone

from pymongo import ASCENDING, DESCENDING, MongoClient

from .config import settings

client = MongoClient(settings.mongodb_url, tz_aware=True, serverSelectionTimeoutMS=4000)
db = client[settings.mongodb_database]


def use_database(name):
    """Point every module at another database. Used by the tests."""
    global db
    db = client[name]


def col(name):
    return db[name]


def now():
    return datetime.now(timezone.utc)


def new_id():
    return uuid.uuid4().hex


def number(prefix):
    """Readable unique number; the unique index guards against a collision."""
    return f"{prefix}-{now():%y%m%d}-{secrets.token_hex(3).upper()}"


def insert(name, /, **fields):
    doc = {"_id": new_id(), "created_at": now(), **fields}
    col(name).insert_one(doc)
    return doc


def out(doc, hide=()):
    """A document for JSON, without internal fields."""
    if doc is None:
        return None
    secret = {"_id", "password_hash", "stored_path", "pdf_path", "token_version", *hide}
    return {"id": doc["_id"], **{k: v for k, v in doc.items() if k not in secret}}


def audit(user, action, entity="", entity_id="", detail=""):
    """Who did what to which record. Never holds medical text."""
    insert("auditLogs", user_id=user["_id"] if user else None,
           user_name=user["name"] if user else "Unknown", role=user["role"] if user else "",
           action=action, entity=entity, entity_id=entity_id, detail=detail)


def create_indexes():
    one, newest = ASCENDING, DESCENDING
    col("users").create_index("email", unique=True)
    col("doctors").create_index("user_id", unique=True)
    col("parents").create_index("user_id", unique=True)
    col("babies").create_index("patient_id", unique=True)
    col("babies").create_index([("parent_id", one), ("created_at", newest)])
    # One waiting or active doctor for each baby, enforced by the database.
    col("doctorAssignments").create_index("baby_id", unique=True, name="one_open_per_baby",
                                          partialFilterExpression={"open": True})
    col("doctorAssignments").create_index([("doctor_id", one), ("status", one)])
    col("eegRecordings").create_index([("baby_id", one), ("created_at", newest)])
    col("analyses").create_index([("recording_id", one), ("created_at", newest)])
    col("reports").create_index([("report_no", one), ("version", one)], unique=True)
    col("reports").create_index([("baby_id", one), ("created_at", newest)])
    col("conversations").create_index("assignment_id", unique=True)
    col("messages").create_index([("conversation_id", one), ("created_at", one)])
    col("notifications").create_index([("user_id", one), ("created_at", newest)])
    col("appointments").create_index([("doctor_id", one), ("starts_at", one)])
    col("appointments").create_index([("parent_id", one), ("starts_at", one)])
    col("prescriptions").create_index("rx_no", unique=True)
    col("prescriptions").create_index([("baby_id", one), ("created_at", newest)])
    col("medicalAlerts").create_index([("baby_id", one), ("created_at", newest)])
    col("medicationReminders").create_index([("active", one)])
    col("reminderEvents").create_index([("reminder_id", one), ("due_at", one)], unique=True)
    col("careNotes").create_index([("baby_id", one), ("created_at", newest)])
    col("appointments").create_index([("status", one), ("starts_at", one)])
    col("auditLogs").create_index([("created_at", newest)])
    col("notificationLogs").create_index([("created_at", newest)])
    col("otps").create_index("expires_at", expireAfterSeconds=0)
    col("otps").create_index([("user_id", one), ("purpose", one)], unique=True)
    col("rateEvents").create_index("at", expireAfterSeconds=24 * 3600)
    col("rateEvents").create_index([("key", one), ("at", newest)])
