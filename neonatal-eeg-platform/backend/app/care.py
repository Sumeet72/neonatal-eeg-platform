"""Babies, doctor links, chat, alerts, prescriptions, reminders, appointments and admin."""
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import AwareDatetime, BaseModel, Field, field_validator, model_validator
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from .config import settings, stored_file
from .db import audit, col, insert, new_id, now, number, out
from .notify import notify
from .pdf import make_prescription, require_printable
from .phones import clean_phone, field_errors
from .security import (active_assignment, admin_only, baby_for, baby_ids_for, current_user,
                       doctor_only, limit, parent_only)

router = APIRouter(prefix="/api", tags=["care"])


def name_of(user_id):
    user = col("users").find_one({"_id": user_id}) if user_id else None
    return user["name"] if user else None


def clean(model):
    return {k: (v.strip() if isinstance(v, str) else v) for k, v in model.model_dump().items()}


def file_reply(path, media_type, filename):
    path = stored_file(path)
    if not path.is_file():
        raise HTTPException(404, "The stored file is missing.")
    return FileResponse(path, media_type=media_type, filename=filename,
                        content_disposition_type="attachment",
                        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


# ---------------------------------------------------------------- babies
class BabyInput(BaseModel):
    full_name: str = Field(min_length=1, max_length=120)
    date_of_birth: date | None = None
    sex: str = Field("", max_length=30)
    blood_group: str = Field("", max_length=5)
    gestational_age_weeks: int | None = Field(None, ge=20, le=45)
    gestational_age_days: int | None = Field(None, ge=0, le=6)
    birth_weight_kg: float | None = Field(None, ge=0.2, le=8)
    birth_length_cm: float | None = Field(None, ge=15, le=70)
    head_circumference_cm: float | None = Field(None, ge=10, le=60)
    birth_type: str = Field("", max_length=60)
    birth_status: str = Field("", max_length=60)
    hospital_name: str = Field("", max_length=160)
    hospital_unit: str = Field("", max_length=80)
    parent_relationship: str = Field("", max_length=40)
    emergency_contact_name: str = Field("", max_length=120)
    emergency_contact_phone: str = Field("", max_length=40)
    allergies: str = Field("", max_length=1000)
    current_medications: str = Field("", max_length=1000)
    medical_history: str = Field("", max_length=4000)
    pregnancy_birth_notes: str = Field("", max_length=4000)

    @field_validator("full_name")
    @classmethod
    def has_name(cls, v):
        if not v.strip():
            raise ValueError("Enter the baby's name.")
        return v

    @field_validator("date_of_birth")
    @classmethod
    def not_in_future(cls, v):
        if v and v > date.today() + timedelta(days=1):
            raise ValueError("The date of birth is in the future.")
        return v

    @field_validator("emergency_contact_phone")
    @classmethod
    def valid_phone(cls, v):
        return clean_phone(v)

    def check_for(self, user):
        """A doctor may not know everything yet, so only parents must fill these in."""
        if user["role"] == "parent":
            field_errors({k: m for k, m in (
                ("date_of_birth", "Enter the date of birth."), ("sex", "Choose the baby's gender."),
                ("parent_relationship", "Choose your relationship to the baby."))
                if not getattr(self, k)})

    def stored(self):
        data = clean(self)
        data["date_of_birth"] = data["date_of_birth"] and data["date_of_birth"].isoformat()
        return data


def baby_view(baby):
    link = col("doctorAssignments").find_one({"baby_id": baby["_id"], "open": True})
    recording = col("eegRecordings").find_one({"baby_id": baby["_id"]}, sort=[("created_at", -1)])
    report = col("reports").find_one({"baby_id": baby["_id"], "status": "approved"},
                                     sort=[("approved_at", -1)])
    visit = col("appointments").find_one(
        {"baby_id": baby["_id"], "status": "scheduled", "ends_at": {"$gt": now()}},
        sort=[("starts_at", 1)])
    recording_status = "No recording yet"
    if recording:
        analysis = col("analyses").find_one({"recording_id": recording["_id"]},
                                            sort=[("created_at", -1)])
        recording_status = ("Being analysed" if analysis and analysis["status"] in
                            ("queued", "running") else "Recorded, with your doctor")
        if report and report["recording_id"] == recording["_id"]:
            recording_status = "Reviewed, report available"
    return {**out(baby), "parent_name": name_of(baby["parent_id"]),
            "link": link and {**out(link), "doctor_name": name_of(link["doctor_id"])},
            "recording_status": recording_status,
            "recorded_at": recording and recording["created_at"],
            "latest_report": report and {"id": report["_id"], "report_no": report["report_no"],
                                         "approved_at": report["approved_at"]},
            "next_appointment": visit and out(visit)}


@router.get("/babies")
def babies(user=Depends(current_user)):
    rows = col("babies").find({"_id": {"$in": baby_ids_for(user)}}).sort("created_at", -1)
    return [baby_view(b) for b in rows]


@router.post("/babies", status_code=201)
def add_baby(data: BabyInput, user=Depends(current_user)):
    """A parent adds their own baby. A doctor can add a record before a parent has joined."""
    if user["role"] not in ("parent", "doctor"):
        raise HTTPException(403, "Only parents and doctors can add a baby.")
    data.check_for(user)
    baby = insert("babies", patient_id=number("NB"),
                  parent_id=user["_id"] if user["role"] == "parent" else None,
                  entered_by=user["role"], **data.stored())
    if user["role"] == "doctor":
        insert("doctorAssignments", baby_id=baby["_id"], parent_id=None, doctor_id=user["_id"],
               status="active", open=True, reason="Added by the doctor", consent_at=None)
    audit(user, "baby_added", "baby", baby["_id"])
    return baby_view(baby)


@router.get("/babies/{baby_id}")
def baby_detail(baby_id: str, user=Depends(current_user)):
    baby = baby_for(user, baby_id)
    if user["role"] == "doctor":
        audit(user, "record_opened", "baby", baby_id)
    return baby_view(baby)


@router.put("/babies/{baby_id}")
def edit_baby(baby_id: str, data: BabyInput, user=Depends(current_user)):
    baby = baby_for(user, baby_id)
    if baby["parent_id"] != user["_id"] and baby["parent_id"] is not None:
        raise HTTPException(403, "Only the parent can change these details.")
    data.check_for(user)
    col("babies").update_one({"_id": baby_id}, {"$set": {**data.stored(), "updated_at": now()}})
    audit(user, "baby_changed", "baby", baby_id)
    return baby_view(col("babies").find_one({"_id": baby_id}))


class CareNote(BaseModel):
    text: str = Field(min_length=3, max_length=3000)
    shared: bool = False
    follow_up_date: date | None = None


@router.post("/babies/{baby_id}/notes", status_code=201)
def add_note(baby_id: str, data: CareNote, user=Depends(doctor_only)):
    baby = baby_for(user, baby_id)
    if len(data.text.strip()) < 3:
        field_errors({"text": "Write the note first."})
    note = insert("careNotes", baby_id=baby_id, doctor_id=user["_id"], text=data.text.strip(),
                  shared=data.shared,
                  follow_up_date=data.follow_up_date and data.follow_up_date.isoformat())
    audit(user, "care_note_added", "baby", baby_id, "shared" if data.shared else "private")
    if data.shared and baby["parent_id"]:
        notify(baby["parent_id"], "care_note", f"{user['name']} added a care note", "",
               f"babies/{baby_id}", baby_id)
    return out(note)


@router.get("/babies/{baby_id}/history")
def baby_history(baby_id: str, user=Depends(current_user)):
    """One baby's own record. Parents do not see drafts or the doctor's private notes."""
    baby_for(user, baby_id)
    parent = user["role"] == "parent"
    final = {"status": {"$ne": "draft"}} if parent else {}

    def rows(name, fields, **query):
        found = col(name).find({"baby_id": baby_id, **query}).sort("created_at", -1).limit(200)
        return [{"id": d["_id"], "created_at": d["created_at"], "doctor_name": name_of(
            d.get("doctor_id")), **{f: d.get(f) for f in fields}} for d in found]
    return {"recordings": rows("eegRecordings", ("filename", "duration_seconds")),
            "reports": rows("reports", ("report_no", "version", "status", "approved_at"), **final),
            "prescriptions": rows("prescriptions", ("rx_no", "status", "issued_at"), **final),
            "appointments": rows("appointments", ("kind", "starts_at", "status")),
            "notes": rows("careNotes", ("text", "shared", "follow_up_date"),
                          **({"shared": True} if parent else {}))}


# ---------------------------------------------------------------- doctor links
class LinkRequest(BaseModel):
    doctor_id: str
    reason: str = Field("", max_length=600)
    consent: bool


class Decision(BaseModel):
    accept: bool
    message: str = Field("", max_length=600)


@router.get("/doctors")
def doctors(user=Depends(parent_only)):
    found = []
    for u in col("users").find({"role": "doctor", "status": "active"}).sort("name", 1):
        p = col("doctors").find_one({"user_id": u["_id"]}) or {}
        found.append({"id": u["_id"], "name": u["name"], **{k: p.get(k, "") for k in (
            "specialty", "qualification", "registration_number", "clinic_name")}})
    return found


@router.post("/babies/{baby_id}/request-doctor", status_code=201)
def request_doctor(baby_id: str, data: LinkRequest, user=Depends(parent_only)):
    baby = baby_for(user, baby_id)
    if not data.consent:
        raise HTTPException(422, "Your permission is needed before a doctor can see the record.")
    if not col("users").find_one({"_id": data.doctor_id, "role": "doctor", "status": "active"}):
        raise HTTPException(404, "Doctor not found.")
    try:
        link = insert("doctorAssignments", baby_id=baby_id, parent_id=user["_id"],
                      doctor_id=data.doctor_id, status="requested", open=True,
                      reason=data.reason.strip(), consent_at=now())
    except DuplicateKeyError:
        raise HTTPException(409, "This baby already has a doctor or a waiting request.") from None
    audit(user, "consent_given", "baby", baby_id, f"doctor {data.doctor_id}")
    notify(data.doctor_id, "link_request", "A parent asks you to care for a baby",
           f"{user['name']} sent a request for patient {baby['patient_id']}.", "patients", baby_id)
    return out(link)


@router.get("/link-requests")
def link_requests(user=Depends(doctor_only)):
    rows = []
    for link in col("doctorAssignments").find(
            {"doctor_id": user["_id"], "status": "requested"}).sort("created_at", 1):
        baby = col("babies").find_one({"_id": link["baby_id"]})
        # Enough to decide; the medical history opens only after accepting.
        rows.append({**out(link), "parent_name": name_of(link["parent_id"]),
                     "baby_name": baby["full_name"], "patient_id": baby["patient_id"],
                     "date_of_birth": baby["date_of_birth"],
                     "gestational_age_weeks": baby["gestational_age_weeks"],
                     "hospital_name": baby["hospital_name"]})
    return rows


@router.post("/link-requests/{link_id}/decide")
def decide_link(link_id: str, data: Decision, user=Depends(doctor_only)):
    status = "active" if data.accept else "declined"
    link = col("doctorAssignments").find_one_and_update(
        {"_id": link_id, "doctor_id": user["_id"], "status": "requested"},
        {"$set": {"status": status, "open": data.accept, "decided_at": now(),
                  "reply": data.message.strip()}}, return_document=ReturnDocument.AFTER)
    if not link:
        raise HTTPException(404, "This request is no longer waiting.")
    if data.accept:
        insert("conversations", assignment_id=link_id, baby_id=link["baby_id"],
               parent_id=link["parent_id"], doctor_id=user["_id"], last_message_at=now(),
               open=True, read_at={})
    audit(user, f"link_{status}", "baby", link["baby_id"])
    notify(link["parent_id"], "link_answer",
           f"{user['name']} {'accepted' if data.accept else 'could not accept'} your request",
           data.message.strip(), "babies", link["baby_id"])
    return out(link)


@router.post("/babies/{baby_id}/end-link")
def end_link(baby_id: str, user=Depends(current_user)):
    """Either side can end it. The doctor loses access at once; records are kept."""
    baby_for(user, baby_id)
    link = col("doctorAssignments").find_one_and_update(
        {"baby_id": baby_id, "open": True},
        {"$set": {"status": "ended", "open": False, "ended_at": now(), "ended_by": user["_id"]}})
    if not link:
        raise HTTPException(404, "There is no doctor link to end.")
    col("conversations").update_one({"assignment_id": link["_id"]}, {"$set": {"open": False}})
    col("appointments").update_many(
        {"baby_id": baby_id, "doctor_id": link["doctor_id"],
         "status": {"$in": ["requested", "scheduled"]}},
        {"$set": {"status": "cancelled", "status_note": "The doctor link ended."}})
    audit(user, "link_ended", "baby", baby_id)
    other = link["doctor_id"] if user["role"] == "parent" else link["parent_id"]
    if other:
        notify(other, "link_ended", "A doctor and family link has ended",
               f"Ended by {user['name']}.", "babies" if user["role"] == "doctor" else "patients",
               baby_id)
    return {"message": "The link has ended."}


# ---------------------------------------------------------------- files
KINDS = {"application/pdf": (".pdf", lambda b: b.startswith(b"%PDF-")),
         "image/jpeg": (".jpg", lambda b: b.startswith(b"\xff\xd8\xff")),
         "image/png": (".png", lambda b: b.startswith(b"\x89PNG\r\n\x1a\n")),
         "image/webp": (".webp", lambda b: b.startswith(b"RIFF") and b[8:12] == b"WEBP")}


async def store_document(file: UploadFile):
    kind = KINDS.get((file.content_type or "").lower())
    content = await file.read(10 * 1024 * 1024 + 1)
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(413, "Files must be 10 MB or smaller.")
    if not kind or not kind[1](content):
        raise HTTPException(400, "Upload a PDF, JPG, PNG or WEBP file.")
    folder = Path(settings.upload_dir) / "documents"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{new_id()}{kind[0]}"
    path.write_bytes(content)
    return {"filename": Path(file.filename or "document").name[:200], "size": len(content),
            "content_type": file.content_type.lower(), "stored_path": str(path.resolve())}


@router.get("/documents")
def documents(user=Depends(current_user)):
    rows = col("documents").find({"baby_id": {"$in": baby_ids_for(user)}}).sort("created_at", -1)
    names = {b["_id"]: b["full_name"] for b in col("babies").find(
        {"_id": {"$in": baby_ids_for(user)}})}
    return [{**out(d), "baby_name": names[d["baby_id"]]} for d in rows]


@router.post("/documents", status_code=201)
async def add_document(baby_id: str = Form(...), title: str = Form("", max_length=180),
                       notes: str = Form("", max_length=1000), file: UploadFile = File(...),
                       user=Depends(parent_only)):
    baby_for(user, baby_id)
    stored = await store_document(file)
    doc = insert("documents", baby_id=baby_id, uploaded_by=user["_id"],
                 title=title.strip() or stored["filename"], notes=notes.strip(), **stored)
    audit(user, "document_added", "document", doc["_id"])
    return out(doc)


@router.get("/documents/{document_id}/download")
def get_document(document_id: str, user=Depends(current_user)):
    doc = col("documents").find_one({"_id": document_id})
    if not doc:
        raise HTTPException(404, "Document not found.")
    baby_for(user, doc["baby_id"])
    audit(user, "document_downloaded", "document", document_id)
    return file_reply(doc["stored_path"], doc["content_type"], doc["filename"])


# ---------------------------------------------------------------- chat
def conversation_for(user, conversation_id):
    chat = col("conversations").find_one({"_id": conversation_id})
    if chat and user["role"] == "parent" and chat["parent_id"] == user["_id"]:
        return chat
    if chat and chat["doctor_id"] == user["_id"] and active_assignment(
            chat["baby_id"], doctor_id=user["_id"]):
        return chat
    raise HTTPException(404, "Conversation not found.")


def message_view(m, chat):
    reader = chat["doctor_id"] if m["sender_id"] == chat["parent_id"] else chat["parent_id"]
    seen = chat["read_at"].get(reader)
    return {**out(m, ("attachment",)), "sender_name": name_of(m["sender_id"]),
            "read": bool(seen and seen >= m["created_at"]),
            "attachment": m["attachment"] and {k: m["attachment"][k] for k in ("filename", "size")}}


@router.get("/conversations")
def conversations(user=Depends(current_user)):
    query = {user["role"] + "_id": user["_id"]}
    if user["role"] == "doctor":
        query["baby_id"] = {"$in": baby_ids_for(user)}
        query["open"] = True
    rows = []
    for chat in col("conversations").find(query).sort("last_message_at", -1):
        baby = col("babies").find_one({"_id": chat["baby_id"]})
        seen = chat["read_at"].get(user["_id"], chat["created_at"])
        other = chat["doctor_id"] if user["role"] == "parent" else chat["parent_id"]
        rows.append({"id": chat["_id"], "open": chat["open"], "baby_id": baby["_id"],
                     "baby_name": baby["full_name"], "with": name_of(other),
                     "last_message_at": chat["last_message_at"],
                     "unread": col("messages").count_documents({
                         "conversation_id": chat["_id"], "sender_id": {"$ne": user["_id"]},
                         "created_at": {"$gt": seen}})})
    return rows


@router.get("/conversations/{conversation_id}/messages")
def messages(conversation_id: str, before: datetime | None = None, user=Depends(current_user)):
    conversation_for(user, conversation_id)
    query = {"conversation_id": conversation_id}
    if before:
        query["created_at"] = {"$lt": before}
    rows = list(col("messages").find(query).sort("created_at", -1).limit(50))[::-1]
    newest = max((m["created_at"] for m in rows), default=None)
    if newest:
        col("conversations").update_one({"_id": conversation_id},
                                        {"$max": {f"read_at.{user['_id']}": newest}})
    chat = col("conversations").find_one({"_id": conversation_id})
    return {"open": chat["open"], "more": len(rows) == 50,
            "messages": [message_view(m, chat) for m in rows]}


def post_message(chat, sender, text, attachment=None, report_id=None, tell=True):
    m = insert("messages", conversation_id=chat["_id"], sender_id=sender["_id"], text=text,
               attachment=attachment, report_id=report_id)
    col("conversations").update_one({"_id": chat["_id"]},
                                    {"$set": {"last_message_at": m["created_at"]}})
    other = chat["doctor_id"] if sender["_id"] == chat["parent_id"] else chat["parent_id"]
    unread = col("notifications").find_one({"user_id": other, "kind": "message",
                                            "link": f"messages/{chat['_id']}", "read_at": None})
    if tell and not unread:      # one notification for a run of unread messages
        notify(other, "message", f"New message from {sender['name']}", "",
               f"messages/{chat['_id']}", chat["baby_id"])
    return m


@router.post("/conversations/{conversation_id}/messages", status_code=201)
async def send_message(conversation_id: str, text: str = Form("", max_length=4000),
                       file: UploadFile | None = File(None), user=Depends(current_user)):
    chat = conversation_for(user, conversation_id)
    if not chat["open"]:
        raise HTTPException(409, "This conversation is closed. You can still read it.")
    if not text.strip() and not (file and file.filename):
        raise HTTPException(422, "Write a message or choose a file.")
    limit(f"message:{user['_id']}", 60, 300)
    attachment = await store_document(file) if file and file.filename else None
    return message_view(post_message(chat, user, text.strip(), attachment), chat)


@router.get("/messages/{message_id}/file")
def message_file(message_id: str, user=Depends(current_user)):
    m = col("messages").find_one({"_id": message_id})
    if not m or not m["attachment"]:
        raise HTTPException(404, "File not found.")
    conversation_for(user, m["conversation_id"])
    audit(user, "attachment_downloaded", "message", message_id)
    a = m["attachment"]
    return file_reply(a["stored_path"], a["content_type"], a["filename"])


# ---------------------------------------------------------------- notifications
@router.get("/notifications")
def notifications(user=Depends(current_user)):
    rows = col("notifications").find({"user_id": user["_id"]}).sort("created_at", -1).limit(200)
    waiting = col("medicalAlerts").find({"parent_id": user["_id"], "priority": "urgent",
                                         "acknowledged_at": None}).sort("created_at", -1)
    return {"unread": col("notifications").count_documents(
                {"user_id": user["_id"], "read_at": None}), "items": [out(n) for n in rows],
            # Shown on the parent's home page until confirmed, even if the notification was read.
            "urgent": [{"id": a["_id"], "reason": a["reason"], "created_at": a["created_at"],
                        "doctor_name": name_of(a["doctor_id"])} for a in waiting]}


@router.post("/notifications/read")
def read_notifications(notification_id: str | None = None, user=Depends(current_user)):
    query = {"user_id": user["_id"], "read_at": None}
    if notification_id:
        query["_id"] = notification_id
    col("notifications").update_many(query, {"$set": {"read_at": now()}})
    return {"ok": True}


# ---------------------------------------------------------------- alerts
class AlertInput(BaseModel):
    baby_id: str
    priority: Literal["normal", "important", "urgent"]
    reason: str = Field(min_length=3, max_length=200)
    instructions: str = Field(min_length=3, max_length=3000)


def parent_of(user, baby_id):
    """The baby, if this doctor is assigned and a parent account is linked."""
    baby = baby_for(user, baby_id)
    if not baby["parent_id"]:
        raise HTTPException(409, "No parent account is linked to this baby yet.")
    return baby


@router.post("/alerts", status_code=201)
def send_alert(data: AlertInput, user=Depends(doctor_only)):
    baby = parent_of(user, data.baby_id)
    alert = insert("medicalAlerts", doctor_id=user["_id"], parent_id=baby["parent_id"],
                   viewed_at=None, acknowledged_at=None, **clean(data))
    kind = {"normal": "Recommendation", "important": "Important recommendation",
            "urgent": "Urgent alert"}[data.priority]
    n = notify(baby["parent_id"], "alert", f"{kind} from {user['name']}", data.reason.strip(),
               "alerts", baby["_id"], data.priority)
    col("medicalAlerts").update_one({"_id": alert["_id"]}, {"$set": {"notification_id": n["_id"]}})
    audit(user, "alert_sent", "alert", alert["_id"], data.priority)
    return out(alert)


@router.get("/alerts")
def alerts(user=Depends(current_user)):
    ids = baby_ids_for(user)
    names = {b["_id"]: b["full_name"] for b in col("babies").find({"_id": {"$in": ids}})}
    rows = list(col("medicalAlerts").find({"baby_id": {"$in": ids}}).sort("created_at", -1))
    if user["role"] == "parent":
        col("medicalAlerts").update_many({"parent_id": user["_id"], "viewed_at": None},
                                         {"$set": {"viewed_at": now()}})
    view = []
    for a in rows:
        n = col("notifications").find_one({"_id": a.get("notification_id")})
        view.append({**out(a), "baby_name": names[a["baby_id"]],
                     "doctor_name": name_of(a["doctor_id"]),
                     "email_status": n["email_status"] if n else "sending"})
    return view


@router.post("/alerts/{alert_id}/acknowledge")
def acknowledge_alert(alert_id: str, user=Depends(parent_only)):
    alert = col("medicalAlerts").find_one_and_update(
        {"_id": alert_id, "parent_id": user["_id"], "acknowledged_at": None},
        {"$set": {"acknowledged_at": now()}})
    if not alert:
        raise HTTPException(404, "Alert not found, or already confirmed.")
    audit(user, "alert_acknowledged", "alert", alert_id)
    if active_assignment(alert["baby_id"], doctor_id=alert["doctor_id"]):
        notify(alert["doctor_id"], "alert_seen", f"{user['name']} confirmed your alert",
               alert["reason"], "care", alert["baby_id"], email=False)
    return {"ok": True}


# ---------------------------------------------------------------- prescriptions
class Medicine(BaseModel):
    medicine: str = Field(min_length=2, max_length=160)
    dosage: str = Field(min_length=1, max_length=120)
    route: str = Field(min_length=2, max_length=80)
    frequency: str = Field(min_length=2, max_length=120)
    duration: str = Field(min_length=1, max_length=120)
    instructions: str = Field("", max_length=1000)


class PrescriptionInput(BaseModel):
    baby_id: str
    items: list[Medicine] = Field(min_length=1, max_length=12)
    precautions: str = Field("", max_length=2000)
    follow_up_date: date | None = None
    replaces: str | None = None


class Signature(BaseModel):
    signature: str = Field(max_length=120)
    confirm: bool


def check_signature(data, user):
    if not data.confirm or data.signature.strip().casefold() != user["name"].strip().casefold():
        raise HTTPException(422, "Tick the confirmation and type your full name as on your account.")


def prescription_for(user, rx_id):
    rx = col("prescriptions").find_one({"_id": rx_id})
    if not rx or (user["role"] == "parent" and rx["status"] == "draft"):
        raise HTTPException(404, "Prescription not found.")
    baby_for(user, rx["baby_id"])
    return rx


@router.get("/prescriptions")
def prescriptions(user=Depends(current_user)):
    ids = baby_ids_for(user)
    query = {"baby_id": {"$in": ids}}
    if user["role"] == "parent":
        query["status"] = {"$ne": "draft"}
    names = {b["_id"]: b["full_name"] for b in col("babies").find({"_id": {"$in": ids}})}
    return [{**out(r), "baby_name": names[r["baby_id"]], "doctor_name": name_of(r["doctor_id"])}
            for r in col("prescriptions").find(query).sort("created_at", -1)]


@router.post("/prescriptions", status_code=201)
def draft_prescription(data: PrescriptionInput, user=Depends(doctor_only)):
    parent_of(user, data.baby_id)
    if data.replaces:
        old = prescription_for(user, data.replaces)
        if old["baby_id"] != data.baby_id or old["status"] != "issued":
            raise HTTPException(409, "Only an active prescription of this baby can be replaced.")
    fields = data.model_dump()
    fields["follow_up_date"] = data.follow_up_date and data.follow_up_date.isoformat()
    require_printable([v for item in fields["items"] for v in item.values()] + [data.precautions])
    rx = insert("prescriptions", rx_no=number("RX"), doctor_id=user["_id"], status="draft",
                issued_at=None, received_at=None, **fields)
    audit(user, "prescription_drafted", "prescription", rx["_id"])
    return out(rx)


@router.delete("/prescriptions/{rx_id}")
def delete_draft(rx_id: str, user=Depends(doctor_only)):
    rx = prescription_for(user, rx_id)
    if rx["status"] != "draft" or rx["doctor_id"] != user["_id"]:
        raise HTTPException(409, "Only your own draft can be deleted.")
    col("prescriptions").delete_one({"_id": rx_id, "status": "draft"})
    audit(user, "prescription_draft_deleted", "prescription", rx_id)
    return {"ok": True}


@router.post("/prescriptions/{rx_id}/issue")
def issue_prescription(rx_id: str, data: Signature, user=Depends(doctor_only)):
    rx = prescription_for(user, rx_id)
    if rx["status"] != "draft" or rx["doctor_id"] != user["_id"]:
        raise HTTPException(409, "Only your own draft can be issued.")
    check_signature(data, user)
    baby = parent_of(user, rx["baby_id"])
    profile = col("doctors").find_one({"user_id": user["_id"]})
    signed = {"status": "issued", "issued_at": now(), "signature": {
        "name": user["name"], "registration_number": profile["registration_number"],
        "qualification": profile["qualification"], "clinic_name": profile["clinic_name"],
        "clinic_address": profile["clinic_address"], "at": now()}}
    folder = Path(settings.report_dir)
    folder.mkdir(parents=True, exist_ok=True)
    path = (folder / f"{rx['rx_no']}.pdf").resolve()
    make_prescription(path, {**rx, **signed}, baby)
    done = col("prescriptions").update_one({"_id": rx_id, "status": "draft"},
                                           {"$set": {**signed, "pdf_path": str(path)}})
    if not done.modified_count:
        raise HTTPException(409, "This prescription was already issued.")
    if rx["replaces"]:
        stop_prescription(rx["replaces"], "replaced", f"Replaced by {rx['rx_no']}")
    audit(user, "prescription_issued", "prescription", rx_id)
    notify(baby["parent_id"], "prescription", f"New prescription from {user['name']}",
           f"Prescription {rx['rx_no']}", "prescriptions", baby["_id"], "important")
    return out(col("prescriptions").find_one({"_id": rx_id}))


def stop_prescription(rx_id, status, reason):
    col("prescriptions").update_one({"_id": rx_id, "status": "issued"}, {"$set": {
        "status": status, "stopped_at": now(), "stop_reason": reason}})
    col("medicationReminders").update_many({"prescription_id": rx_id}, {"$set": {"active": False}})


class Reason(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


@router.post("/prescriptions/{rx_id}/cancel")
def cancel_prescription(rx_id: str, data: Reason, user=Depends(doctor_only)):
    rx = prescription_for(user, rx_id)
    if rx["status"] != "issued":
        raise HTTPException(409, "This prescription is not active.")
    stop_prescription(rx_id, "cancelled", data.reason.strip())
    audit(user, "prescription_cancelled", "prescription", rx_id)
    baby = col("babies").find_one({"_id": rx["baby_id"]})
    notify(baby["parent_id"], "prescription", f"Prescription {rx['rx_no']} was cancelled",
           data.reason.strip(), "prescriptions", baby["_id"], "urgent")
    return {"ok": True}


@router.post("/prescriptions/{rx_id}/received")
def received_prescription(rx_id: str, user=Depends(parent_only)):
    prescription_for(user, rx_id)
    col("prescriptions").update_one({"_id": rx_id, "received_at": None},
                                    {"$set": {"received_at": now()}})
    audit(user, "prescription_received", "prescription", rx_id)
    return {"ok": True}


@router.get("/prescriptions/{rx_id}/pdf")
def prescription_pdf(rx_id: str, user=Depends(current_user)):
    rx = prescription_for(user, rx_id)
    if rx["status"] == "draft":
        raise HTTPException(409, "Issue the prescription first.")
    audit(user, "prescription_downloaded", "prescription", rx_id)
    if rx["status"] != "issued":
        raise HTTPException(409, "This prescription is no longer active, so its document is "
                                 "withdrawn. The details stay visible in the history.")
    return file_reply(rx["pdf_path"], "application/pdf", f"{rx['rx_no']}.pdf")


# ---------------------------------------------------------------- reminders
class ReminderInput(BaseModel):
    baby_id: str
    kind: Literal["medication", "follow_up", "eeg", "assessment", "consultation"]
    title: str = Field("", max_length=160)
    note: str = Field("", max_length=600)
    prescription_id: str | None = None
    item: int | None = Field(None, ge=0, le=11)
    start_date: date
    end_date: date
    times: list[str] = Field(min_length=1, max_length=12)

    @model_validator(mode="after")
    def check(self):
        self.times = sorted(set(self.times))
        for t in self.times:
            datetime.strptime(t, "%H:%M")
        if not self.start_date <= self.end_date <= self.start_date + timedelta(days=180):
            raise ValueError("The end date must be on or after the start, within 180 days.")
        if self.kind != "medication" and len(self.title.strip()) < 3:
            raise ValueError("Give the reminder a title.")
        return self


@router.post("/reminders", status_code=201)
def add_reminder(data: ReminderInput, user=Depends(doctor_only)):
    baby = parent_of(user, data.baby_id)
    fields = clean(data)
    if data.kind == "medication":
        # The wording comes from the issued prescription, never from this form.
        rx = col("prescriptions").find_one({"_id": data.prescription_id, "status": "issued",
                                            "baby_id": data.baby_id, "doctor_id": user["_id"]})
        if not rx or data.item is None or data.item >= len(rx["items"]):
            raise HTTPException(422, "Choose a medicine from a prescription you have issued.")
        m = rx["items"][data.item]
        fields["title"] = f"{m['medicine']}: {m['dosage']}, {m['route']}"
        fields["note"] = f"Prescription {rx['rx_no']}. {m['instructions']}".strip()
    else:
        fields["prescription_id"] = fields["item"] = None
    fields["start_date"], fields["end_date"] = data.start_date.isoformat(), data.end_date.isoformat()
    reminder = insert("medicationReminders", doctor_id=user["_id"], parent_id=baby["parent_id"],
                      active=True, timezone=settings.timezone, **fields)
    audit(user, "reminder_set", "reminder", reminder["_id"], data.kind)
    notify(baby["parent_id"], "reminder_set", f"{user['name']} set a reminder", fields["title"],
           "reminders", baby["_id"], email=False)
    return out(reminder)


@router.get("/reminders")
def reminders(user=Depends(current_user)):
    ids = baby_ids_for(user)
    names = {b["_id"]: b["full_name"] for b in col("babies").find({"_id": {"$in": ids}})}
    rows = []
    for r in col("medicationReminders").find({"baby_id": {"$in": ids}}).sort("created_at", -1):
        events = col("reminderEvents").find({"reminder_id": r["_id"]}).sort("due_at", -1).limit(30)
        rows.append({**out(r), "baby_name": names[r["baby_id"]],
                     "doctor_name": name_of(r["doctor_id"]), "events": [out(e) for e in events]})
    return rows


@router.post("/reminders/{reminder_id}/stop")
def stop_reminder(reminder_id: str, user=Depends(doctor_only)):
    r = col("medicationReminders").find_one({"_id": reminder_id})
    if not r:
        raise HTTPException(404, "Reminder not found.")
    baby_for(user, r["baby_id"])
    col("medicationReminders").update_one({"_id": reminder_id}, {"$set": {"active": False}})
    audit(user, "reminder_stopped", "reminder", reminder_id)
    return {"ok": True}


@router.post("/reminder-events/{event_id}/done")
def reminder_done(event_id: str, user=Depends(parent_only)):
    done = col("reminderEvents").update_one(
        {"_id": event_id, "parent_id": user["_id"], "done_at": None}, {"$set": {"done_at": now()}})
    if not done.modified_count:
        raise HTTPException(404, "Reminder not found, or already marked as done.")
    return {"ok": True}


def due_times(reminder, after, until):
    """Planned times in (after, until], in the clinic's time zone."""
    zone = ZoneInfo(reminder["timezone"])
    day = max(date.fromisoformat(reminder["start_date"]), after.astimezone(zone).date())
    last = min(date.fromisoformat(reminder["end_date"]), until.astimezone(zone).date())
    while day <= last:
        for t in reminder["times"]:
            at = datetime.combine(day, datetime.strptime(t, "%H:%M").time(), zone)
            if after < at <= until:
                yield at.astimezone(timezone.utc)
        day += timedelta(days=1)


def send_due_reminders(moment=None):
    """Safe to run repeatedly: the unique index allows one event for each planned time."""
    moment = moment or now()
    for r in list(col("medicationReminders").find({"active": True})):
        if not active_assignment(r["baby_id"], doctor_id=r["doctor_id"]):
            continue
        for at in due_times(r, max(r["created_at"], moment - timedelta(hours=12)), moment):
            try:
                insert("reminderEvents", reminder_id=r["_id"], parent_id=r["parent_id"],
                       baby_id=r["baby_id"], due_at=at, done_at=None)
            except DuplicateKeyError:
                continue
            notify(r["parent_id"], "reminder", "A care reminder is due", r["title"], "reminders",
                   r["baby_id"], "important")


# ---------------------------------------------------------------- appointments
class AppointmentInput(BaseModel):
    baby_id: str
    kind: Literal["clinic", "video", "eeg", "follow_up"]
    starts_at: AwareDatetime
    minutes: int = Field(30, ge=10, le=180)
    note: str = Field("", max_length=600)

    @model_validator(mode="after")
    def check(self):
        if not now() - timedelta(minutes=5) <= self.starts_at <= now() + timedelta(days=365):
            raise ValueError("Choose a time from now to one year ahead.")
        return self


class AppointmentChange(BaseModel):
    status: Literal["scheduled", "declined", "cancelled", "completed"]
    note: str = Field("", max_length=600)


class Hours(BaseModel):
    weekday: int = Field(ge=0, le=6)          # 0 is Monday
    start: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    end: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")


class Availability(BaseModel):
    hours: list[Hours] = Field(max_length=21)

    @model_validator(mode="after")
    def check(self):
        day = {}
        for h in sorted(self.hours, key=lambda x: (x.weekday, x.start)):
            if h.end <= h.start:
                raise ValueError("Each end time must be after its start time.")
            if day.get(h.weekday, "") > h.start:
                raise ValueError("Two periods on the same day overlap.")
            day[h.weekday] = h.end
        return self


@router.get("/availability")
def my_availability(user=Depends(doctor_only)):
    return {"hours": col("doctors").find_one({"user_id": user["_id"]}).get("availability", []),
            "timezone": settings.timezone}


@router.put("/availability")
def set_availability(data: Availability, user=Depends(doctor_only)):
    col("doctors").update_one({"user_id": user["_id"]}, {"$set": {
        "availability": [h.model_dump() for h in data.hours]}})
    audit(user, "availability_changed", "user", user["_id"])
    return {"ok": True}


def free_slots(doctor_id, day, minutes=30):
    """Free start times of one day, inside the doctor's hours and not already taken."""
    zone = ZoneInfo(settings.timezone)
    hours = (col("doctors").find_one({"user_id": doctor_id}) or {}).get("availability", [])
    begin = datetime.combine(day, datetime.min.time(), zone)
    taken = [(a["starts_at"], a["ends_at"]) for a in col("appointments").find({
        "doctor_id": doctor_id, "status": {"$in": ["requested", "scheduled"]},
        "starts_at": {"$lt": begin + timedelta(days=1)}, "ends_at": {"$gt": begin}})]
    slots = []
    for h in sorted(hours, key=lambda x: x["start"]):
        if h["weekday"] != day.weekday():
            continue
        at, end = (datetime.combine(day, datetime.strptime(h[k], "%H:%M").time(), zone)
                   for k in ("start", "end"))
        while at + timedelta(minutes=minutes) <= end:
            until = at + timedelta(minutes=minutes)
            if at > now() and not any(a < until and at < b for a, b in taken):
                slots.append(at.astimezone(timezone.utc))
            at += timedelta(minutes=30)
    return slots


@router.get("/babies/{baby_id}/slots")
def slots(baby_id: str, day: date, minutes: int = Query(30, ge=10, le=180),
          user=Depends(current_user)):
    baby_for(user, baby_id)
    link = active_assignment(baby_id)
    if not link:
        raise HTTPException(409, "The baby needs a linked doctor first.")
    profile = col("doctors").find_one({"user_id": link["doctor_id"]}) or {}
    return {"uses_hours": bool(profile.get("availability")), "timezone": settings.timezone,
            "weekdays": sorted({h["weekday"] for h in profile.get("availability", [])}),
            "slots": free_slots(link["doctor_id"], day, minutes)}


@router.get("/appointments")
def appointments(user=Depends(current_user)):
    query = {user["role"] + "_id": user["_id"]}
    if user["role"] == "doctor":
        query["baby_id"] = {"$in": baby_ids_for(user)}
    rows = []
    for a in col("appointments").find(query).sort("starts_at", -1).limit(200):
        baby = col("babies").find_one({"_id": a["baby_id"]})
        rows.append({**out(a), "baby_name": baby["full_name"],
                     "doctor_name": name_of(a["doctor_id"]), "parent_name": name_of(a["parent_id"]),
                     "can_join": can_join(a)})
    return rows


def can_join(a):
    return (a["kind"] == "video" and a["status"] == "scheduled" and
            a["starts_at"] - timedelta(minutes=15) <= now() <= a["ends_at"] + timedelta(hours=1))


@router.post("/appointments", status_code=201)
def add_appointment(data: AppointmentInput, user=Depends(current_user)):
    """A doctor's entry is scheduled at once. A parent's entry is a request."""
    baby = baby_for(user, data.baby_id)
    link = active_assignment(data.baby_id)
    if not link or not baby["parent_id"]:
        raise HTTPException(409, "The baby needs a linked parent and doctor first.")
    ends = data.starts_at + timedelta(minutes=data.minutes)
    if user["role"] == "parent":
        day = data.starts_at.astimezone(ZoneInfo(settings.timezone)).date()
        profile = col("doctors").find_one({"user_id": link["doctor_id"]}) or {}
        if profile.get("availability") and data.starts_at not in free_slots(
                link["doctor_id"], day, data.minutes):
            field_errors({"starts_at": "That time is not free. Please choose another one."})
    if user["role"] == "doctor" and col("appointments").find_one({
            "doctor_id": user["_id"], "status": "scheduled", "starts_at": {"$lt": ends},
            "ends_at": {"$gt": data.starts_at}}):
        raise HTTPException(409, "You already have an appointment at that time.")
    a = insert("appointments", doctor_id=link["doctor_id"], parent_id=baby["parent_id"],
               requested_by=user["role"], ends_at=ends, calls=[], status_note="",
               status="scheduled" if user["role"] == "doctor" else "requested", **clean(data))
    audit(user, "appointment_added", "appointment", a["_id"], data.kind)
    other = a["parent_id"] if user["role"] == "doctor" else a["doctor_id"]
    notify(other, "appointment", f"{user['name']} " + (
        "scheduled an appointment" if user["role"] == "doctor" else "asks for an appointment"),
        "", "appointments", data.baby_id)
    return out(a)


@router.post("/appointments/{appointment_id}/status")
def change_appointment(appointment_id: str, data: AppointmentChange, user=Depends(current_user)):
    a = col("appointments").find_one({"_id": appointment_id})
    if not a or a.get(user["role"] + "_id") != user["_id"]:
        raise HTTPException(404, "Appointment not found.")
    baby_for(user, a["baby_id"])
    allowed = {("doctor", "requested"): {"scheduled", "declined"},
               ("doctor", "scheduled"): {"completed", "cancelled"},
               ("parent", "requested"): {"cancelled"}, ("parent", "scheduled"): {"cancelled"}}
    if data.status not in allowed.get((user["role"], a["status"]), ()):
        raise HTTPException(409, "That change is not possible for this appointment.")
    if data.status == "scheduled" and (a["ends_at"] < now() or col("appointments").find_one({
            "doctor_id": user["_id"], "status": "scheduled", "starts_at": {"$lt": a["ends_at"]},
            "ends_at": {"$gt": a["starts_at"]}})):
        raise HTTPException(409, "That time has passed or overlaps another appointment.")
    done = col("appointments").update_one({"_id": appointment_id, "status": a["status"]}, {"$set": {
        "status": data.status, "status_note": data.note.strip(), "updated_at": now()}})
    if not done.modified_count:
        raise HTTPException(409, "The appointment was just changed. Reload and try again.")
    audit(user, f"appointment_{data.status}", "appointment", appointment_id)
    other = a["parent_id"] if user["role"] == "doctor" else a["doctor_id"]
    notify(other, "appointment", f"An appointment was {data.status} by {user['name']}",
           data.note.strip(), "appointments", a["baby_id"])
    return {"ok": True}


def send_appointment_reminders(moment=None):
    """Once a day before and once an hour before. The flag makes a repeat harmless."""
    moment = moment or now()
    for flag, hours, text in (("reminded_hour", 1, "in less than an hour"),
                              ("reminded_day", 24, "within the next 24 hours")):
        for a in list(col("appointments").find({
                "status": "scheduled", flag: {"$ne": True},
                "starts_at": {"$gt": moment, "$lte": moment + timedelta(hours=hours)}})):
            done = col("appointments").update_one(
                {"_id": a["_id"], "status": "scheduled", flag: {"$ne": True}},
                {"$set": {flag: True, "reminded_day": True}})
            # Nobody needs a reminder for something that was only just booked.
            if not done.modified_count or moment - a["created_at"] < timedelta(minutes=10):
                continue
            for person in (a["parent_id"], a["doctor_id"]):
                notify(person, "appointment_reminder", f"You have an appointment {text}", "",
                       "appointments", a["baby_id"], "important")


# ---------------------------------------------------------------- profile and admin
class Profile(BaseModel):
    phone: str = Field(max_length=40)
    qualification: str = Field("", max_length=120)
    specialty: str = Field("", max_length=120)
    clinic_name: str = Field("", max_length=160)
    clinic_address: str = Field("", max_length=300)

    @field_validator("phone")
    @classmethod
    def valid_phone(cls, v):
        v = clean_phone(v)
        if not v:
            raise ValueError("Enter your phone number.")
        return v


class AssistantConsent(BaseModel):
    allowed: bool


@router.put("/profile/assistant")
def assistant_consent(data: AssistantConsent, user=Depends(parent_only)):
    col("parents").update_one({"user_id": user["_id"]},
                              {"$set": {"assistant_consent": data.allowed}})
    audit(user, "assistant_consent_changed", "user", user["_id"], str(data.allowed))
    return {"ok": True}


@router.put("/profile")
def save_profile(data: Profile, user=Depends(current_user)):
    if user["role"] == "admin":
        raise HTTPException(403, "Administrators have no care profile.")
    fields = clean(data)
    if user["role"] == "doctor":
        field_errors({k: m for k, m in (("specialty", "Enter your specialty."),
                                        ("clinic_name", "Enter your clinic or hospital."))
                      if not fields[k]})
    keep = {"phone"} if user["role"] == "parent" else set(fields)
    col(user["role"] + "s").update_one({"user_id": user["_id"]},
                                       {"$set": {k: fields[k] for k in keep}})
    audit(user, "profile_changed", "user", user["_id"])
    return {"ok": True}


@router.get("/admin/overview")
def admin_overview(user=Depends(admin_only)):
    """Counts and account details only. Administrators cannot open medical records."""
    people = []
    for u in col("users").find().sort("created_at", -1).limit(500):
        p = col("doctors").find_one({"user_id": u["_id"]}) if u["role"] == "doctor" else None
        people.append({"id": u["_id"], "name": u["name"], "email": u["email"], "role": u["role"],
                       "status": u["status"], "created_at": u["created_at"], "doctor": p and {
                           k: p.get(k) for k in ("registration_number", "qualification",
                                                 "specialty", "clinic_name")}})
    return {"users": people, "counts": {name: col(name).count_documents({}) for name in (
        "babies", "eegRecordings", "reports", "prescriptions", "appointments")}}


class AccountStatus(BaseModel):
    status: Literal["active", "disabled"]


@router.post("/admin/users/{user_id}/status")
def set_status(user_id: str, data: AccountStatus, user=Depends(admin_only)):
    target = col("users").find_one({"_id": user_id, "status": {"$ne": "pending_email"}})
    if not target or target["role"] == "admin":
        raise HTTPException(404, "This account cannot be changed here.")
    col("users").update_one({"_id": user_id}, {"$set": {"status": data.status},
                                               "$inc": {"token_version": 1}})
    if target["role"] == "doctor" and data.status == "active":
        col("doctors").update_one({"user_id": user_id}, {"$set": {"approved_at": now(),
                                                                  "approved_by": user["_id"]}})
    audit(user, f"account_{data.status}", "user", user_id)
    if target["status"] == "pending_approval" and data.status == "active":
        notify(user_id, "approved", "Your doctor account is approved", "", "dashboard")
        linked = col("doctorAssignments").distinct("baby_id", {"open": True})
        for parent_id in col("babies").distinct("parent_id", {"_id": {"$nin": linked},
                                                              "parent_id": {"$ne": None}}):
            notify(parent_id, "doctor_joined", "A doctor has joined",
                   f"You can now send a request to {target['name']}.", "babies")
    return {"ok": True}


@router.get("/admin/audit")
def audit_log(limit: int = Query(200, ge=1, le=1000), user=Depends(admin_only)):
    return [out(a) for a in col("auditLogs").find().sort("created_at", -1).limit(limit)]


@router.get("/admin/deliveries")
def deliveries(user=Depends(admin_only)):
    return [out(a) for a in col("notificationLogs").find().sort("created_at", -1).limit(200)]
