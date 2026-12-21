"""The complete doctor and parent workflow against a real MongoDB server.

Set TEST_MONGODB_URL to use another server. Every run uses its own new database
and removes it afterwards; the application's database is never touched.
"""
import os
import uuid
from datetime import datetime, timedelta, timezone

import pytest

for needed in ("fastapi", "mne", "torch", "pymongo"):
    pytest.importorskip(needed)

from fastapi.testclient import TestClient  # noqa: E402
from pymongo import MongoClient  # noqa: E402
from pymongo.errors import PyMongoError  # noqa: E402
from starlette.websockets import WebSocketDisconnect  # noqa: E402

from scripts.make_demo_edf import synthetic_signal, write_edf  # noqa: E402

URL = os.environ.get("TEST_MONGODB_URL", "mongodb://127.0.0.1:27017")
PASSWORD = "a-long-password-1"


class ModelDouble:
    """Test double. The application itself never creates one."""

    def __init__(self):
        from src.pipeline.spec import InputSpec
        self.spec, self.threshold, self.version = InputSpec(), 0.5, "test-double"

    def score(self, batch):
        return (batch[:, :, 1].mean(axis=(1, 2)) > 2.5).astype(float)

    def describe(self):
        return {"version": self.version, "note": "test", "is_final": False, "available": True}


@pytest.fixture()
def app(tmp_path, monkeypatch):
    server = MongoClient(URL, tz_aware=True, serverSelectionTimeoutMS=1500)
    try:
        server.admin.command("ping")
    except PyMongoError:
        pytest.skip("MongoDB is not running")
    from app import db, main, ml_adapter, notify
    from app.config import settings
    name = f"neuroai_test_{uuid.uuid4().hex[:12]}"
    monkeypatch.setattr(db, "client", server)
    monkeypatch.setattr(db, "db", server[name])
    monkeypatch.setattr(settings, "upload_dir", str(tmp_path / "uploads"))
    monkeypatch.setattr(settings, "report_dir", str(tmp_path / "reports"))
    monkeypatch.setattr(settings, "smtp_host", "")
    monkeypatch.setattr(settings, "anthropic_api_key", "")
    monkeypatch.setattr(ml_adapter, "_model", ModelDouble())
    monkeypatch.setattr(ml_adapter, "_error", None)
    mails = []

    def record(to, subject, text, kind, notification_id=None):
        mails.append({"to": to, "subject": subject, "text": text, "kind": kind})
    monkeypatch.setattr(notify, "send_email", record)
    from app import auth
    monkeypatch.setattr(auth, "send_email", record)
    with TestClient(main.app) as client:
        client.mails, client.db = mails, server[name]
        yield client
    server.drop_database(name)
    server.close()


def ok(response, status=200):
    assert response.status_code == status, response.text
    return response.json()


def code(app, email):
    return [m for m in app.mails if m["to"] == email and m["kind"] == "code"][-1]["text"].split(
        " is ")[1][:6]


def sign_in(app, email, password=PASSWORD):
    data = ok(app.post("/api/auth/login", json={"email": email, "password": password}))
    return {"Authorization": "Bearer " + data["access_token"]}


def register(app, name, role, **extra):
    email = f"{name.split()[0].lower()}@example.com"
    ok(app.post("/api/auth/register", json={"name": name, "email": email, "password": PASSWORD,
                                            "confirm_password": PASSWORD, "phone": "IN:98765 43210",
                                            "role": role, **extra}), 202)
    return email


def admin(app):
    from app.db import insert
    from app.security import hash_password
    if not app.db.users.find_one({"role": "admin"}):
        insert("users", name="Admin", email="admin@example.com", role="admin", status="active",
               token_version=1, password_hash=hash_password(PASSWORD))
    return sign_in(app, "admin@example.com")


def parent(app, name="Asha Rao"):
    email = register(app, name, "parent")
    ok(app.post("/api/auth/verify", json={"email": email, "code": code(app, email), "password": PASSWORD}))
    return sign_in(app, email)


def doctor(app, name="Dev Mehta"):
    email = register(app, name, "doctor", registration_number="TEST-1", clinic_name="Test clinic",
                     specialty="Neonatology")
    ok(app.post("/api/auth/verify", json={"email": email, "code": code(app, email), "password": PASSWORD}))
    user = app.db.users.find_one({"email": email})
    ok(app.post(f"/api/admin/users/{user['_id']}/status", json={"status": "active"},
                headers=admin(app)))
    return sign_in(app, email), user["_id"]


def linked(app):
    mother = parent(app)
    dr, dr_id = doctor(app)
    baby = ok(app.post("/api/babies", json={"full_name": "Baby Rao", "date_of_birth": "2026-01-02",
                                            "sex": "Female", "parent_relationship": "Mother",
                                            "gestational_age_weeks": 38}, headers=mother), 201)
    link = ok(app.post(f"/api/babies/{baby['id']}/request-doctor", headers=mother,
                       json={"doctor_id": dr_id, "consent": True}), 201)
    assert app.get(f"/api/babies/{baby['id']}", headers=dr).status_code == 404   # not yet
    ok(app.post(f"/api/link-requests/{link['id']}/decide", json={"accept": True}, headers=dr))
    return mother, dr, baby["id"]


def recorded(app, dr, baby, tmp_path):
    path = tmp_path / "demo.edf"
    write_edf(path, synthetic_signal(195, 256, pauses=((120, 150),)), 256)
    with path.open("rb") as handle:
        done = ok(app.post("/api/eeg/upload", headers=dr, data={"baby_id": baby},
                           files={"file": ("demo.edf", handle)}))
    return done["recording"]["id"]


def test_registration_codes_and_password_reset(app):
    email = register(app, "Asha Rao", "parent")
    login = {"email": email, "password": PASSWORD}
    assert app.post("/api/auth/login", json=login).json()["detail"]["code"] == "pending_email"
    right = code(app, email)
    assert app.post("/api/auth/verify", json={"email": email, "code": right,
                                              "password": "not-the-password"}).status_code == 400
    wrong = f"{(int(right) + 1) % 10**6:06d}"
    for _ in range(5):
        assert app.post("/api/auth/verify", json={"email": email, "code": wrong, "password": PASSWORD}).status_code == 400
    # Five wrong guesses end the code, so even the right one fails now.
    assert app.post("/api/auth/verify", json={"email": email, "code": right, "password": PASSWORD}).status_code == 400
    sent = len(app.mails)
    ok(app.post("/api/auth/resend", json={"email": email}), 202)
    assert len(app.mails) == sent                       # one a minute
    app.db.otps.update_many({}, {"$set": {"sent_at": datetime.now(timezone.utc) - timedelta(minutes=2)}})
    ok(app.post("/api/auth/resend", json={"email": email}), 202)
    app.db.otps.update_many({}, {"$set": {"expires_at": datetime.now(timezone.utc)}})
    assert app.post("/api/auth/verify", json={"email": email, "code": code(app, email), "password": PASSWORD}).status_code == 400
    app.db.otps.delete_many({})
    ok(app.post("/api/auth/resend", json={"email": email}), 202)
    ok(app.post("/api/auth/verify", json={"email": email, "code": code(app, email), "password": PASSWORD}))
    old = sign_in(app, email)
    assert "password_hash" not in app.get("/api/auth/me", headers=old).text
    ok(app.post("/api/auth/forgot", json={"email": email}), 202)
    ok(app.post("/api/auth/reset", json={"email": email, "code": code(app, email),
                                         "password": "another-password-2",
                                         "confirm_password": "another-password-2"}))
    assert app.get("/api/auth/me", headers=old).status_code == 401      # old sessions end
    new = sign_in(app, email, "another-password-2")
    ok(app.post("/api/auth/logout", headers=new))
    assert app.get("/api/auth/me", headers=new).status_code == 401
    assert ok(app.post("/api/auth/forgot", json={"email": "nobody@example.com"}), 202)
    weak = app.post("/api/auth/register", json={"name": "X Y", "email": "x@example.com",
                                                "password": "short", "role": "parent"})
    assert weak.status_code == 422 and "short\"" not in weak.text
    assert app.post("/api/auth/register", json={"name": "X Y", "email": "x@example.com",
                    "password": PASSWORD, "confirm_password": PASSWORD, "phone": "IN:9876543210",
                    "role": "admin"}).status_code == 422


def test_doctor_needs_approval(app):
    email = register(app, "Dev Mehta", "doctor", registration_number="TEST-1",
                     specialty="Neonatology", clinic_name="Test clinic")
    assert ok(app.post("/api/auth/verify", json={"email": email, "code": code(app, email), "password": PASSWORD}))[
        "status"] == "pending_approval"
    r = app.post("/api/auth/login", json={"email": email, "password": PASSWORD})
    assert r.status_code == 403 and r.json()["detail"]["code"] == "pending_approval"


def test_full_cycle(app, tmp_path):
    mother, dr, baby = linked(app)
    rid = recorded(app, dr, baby, tmp_path)
    ok(app.post(f"/api/analysis/{rid}/run", headers=dr), 202)
    data = ok(app.get(f"/api/analysis/{rid}", headers=dr))
    assert data["status"] == "completed", data
    assert data["result"]["summary"]["windows_total"] == 6
    assert data["result"]["summary"]["windows_unusable"] == 1
    assert len(app.get(f"/api/analysis/{rid}/export.csv", headers=dr).text.strip().splitlines()) == 7
    bands = ok(app.get(f"/api/analysis/{rid}/bands", headers=dr))
    assert [b["band"] for b in bands["median"]] == ["Delta", "Theta", "Alpha", "Beta"]

    report = ok(app.post("/api/reports", json={"recording_id": rid}, headers=dr), 201)
    assert report["sections"]["interpretation"] == ""        # never written by software
    sign = {"signature": "Dev Mehta", "confirm": True}
    assert app.post(f"/api/reports/{report['id']}/approve", json=sign, headers=dr).status_code == 422
    sections = {**report["sections"], "clinical_observations": "Quiet sleep.",
                "interpretation": "Synthetic test text with delta brushes.",
                "recommendations": "Repeat the EEG."}
    ok(app.put(f"/api/reports/{report['id']}", headers=dr, json={"sections": sections}))
    assert app.get(f"/api/reports/{report['id']}/preview", headers=dr).content[:5] == b"%PDF-"
    assert ok(app.get("/api/reports", headers=mother)) == []
    assert app.get(f"/api/reports/{report['id']}", headers=mother).status_code == 404
    assert app.post(f"/api/reports/{report['id']}/approve", headers=dr,
                    json={"signature": "Someone", "confirm": True}).status_code == 422
    ok(app.post(f"/api/reports/{report['id']}/approve", json=sign, headers=dr))
    assert app.put(f"/api/reports/{report['id']}", headers=dr,
                   json={"sections": sections}).status_code == 409
    assert app.get(f"/api/reports/{report['id']}/pdf", headers=mother).content[:5] == b"%PDF-"
    kinds = [n["kind"] for n in ok(app.get("/api/notifications", headers=mother))["items"]]
    assert "report" in kinds and any("shared an EEG report" in m["subject"] for m in app.mails)
    assert not any("Baby Rao" in m["text"] + m["subject"] for m in app.mails)   # no details in email

    chat = ok(app.get("/api/conversations", headers=mother))[0]
    assert chat["unread"] == 1
    path = f"/api/conversations/{chat['id']}/messages"
    ok(app.post(path, data={"text": "Thank you"}, headers=mother), 201)
    sent = ok(app.post(path, data={"text": "See file"}, headers=mother,
                       files={"file": ("a.pdf", b"%PDF-1.4 x", "application/pdf")}), 201)
    assert app.post(path, headers=mother, files={"file": ("a.pdf", b"MZ", "application/pdf")}
                    ).status_code == 400
    assert ok(app.get(path, headers=mother))["messages"][-1]["read"] is False
    assert len(ok(app.get(path, headers=dr))["messages"]) == 3
    assert ok(app.get(path, headers=mother))["messages"][-1]["read"] is True
    assert app.get(f"/api/messages/{sent['id']}/file", headers=dr).content == b"%PDF-1.4 x"

    said = ok(app.post("/api/assistant", headers=mother, json={
        "question": "What are delta brushes in the report?", "report_id": report["id"]}))
    assert {"general", "report"} <= {p["kind"] for p in said["parts"]} and said["source"] == "built_in"

    second = ok(app.post(f"/api/reports/{report['id']}/revise", headers=dr), 201)
    assert second["version"] == 2
    assert app.post(f"/api/reports/{report['id']}/revise", headers=dr).status_code == 409
    ok(app.post(f"/api/reports/{second['id']}/approve", json=sign, headers=dr))
    assert {r["version"]: r["status"] for r in ok(app.get("/api/reports", headers=mother))} == {
        1: "superseded", 2: "approved"}


def test_alerts_prescriptions_and_reminders(app):
    mother, dr, baby = linked(app)
    alert = ok(app.post("/api/alerts", headers=dr, json={
        "baby_id": baby, "priority": "urgent", "reason": "Please call the clinic",
        "instructions": "Call today."}), 201)
    assert any(m["subject"].startswith("URGENT") for m in app.mails)
    assert app.post("/api/alerts", headers=mother, json={
        "baby_id": baby, "priority": "urgent", "reason": "xxxx", "instructions": "xxxx"}).status_code == 403
    assert ok(app.get("/api/alerts", headers=dr))[0]["viewed_at"] is None
    ok(app.get("/api/alerts", headers=mother))
    assert len(ok(app.get("/api/notifications", headers=mother))["urgent"]) == 1
    ok(app.post(f"/api/alerts/{alert['id']}/acknowledge", headers=mother))
    assert ok(app.get("/api/notifications", headers=mother))["urgent"] == []
    row = ok(app.get("/api/alerts", headers=dr))[0]
    assert row["viewed_at"] and row["acknowledged_at"]

    item = {"medicine": "Test medicine", "dosage": "Test dose", "route": "Oral",
            "frequency": "Once a day", "duration": "Two days"}
    draft = {"baby_id": baby, "items": [item]}
    rx = ok(app.post("/api/prescriptions", json=draft, headers=dr), 201)
    assert app.post("/api/prescriptions", json=draft, headers=mother).status_code == 403
    assert ok(app.get("/api/prescriptions", headers=mother)) == []
    today = datetime.now(timezone.utc).date()
    plan = {"baby_id": baby, "kind": "medication", "prescription_id": rx["id"], "item": 0,
            "start_date": str(today - timedelta(days=1)), "end_date": str(today + timedelta(days=2)),
            "times": ["08:00", "20:00"]}
    assert app.post("/api/reminders", json=plan, headers=dr).status_code == 422   # still a draft
    ok(app.post(f"/api/prescriptions/{rx['id']}/issue", headers=dr,
                json={"signature": "dev mehta", "confirm": True}))
    assert app.get(f"/api/prescriptions/{rx['id']}/pdf", headers=mother).content[:5] == b"%PDF-"
    ok(app.post(f"/api/prescriptions/{rx['id']}/received", headers=mother))
    reminder = ok(app.post("/api/reminders", json=plan, headers=dr), 201)
    assert reminder["title"] == "Test medicine: Test dose, Oral"
    from app.care import send_due_reminders
    later = datetime.now(timezone.utc) + timedelta(hours=24)
    send_due_reminders(later)
    send_due_reminders(later)                           # repeating must not duplicate
    events = ok(app.get("/api/reminders", headers=mother))[0]["events"]
    assert len(events) == 1
    ok(app.post(f"/api/reminder-events/{events[0]['id']}/done", headers=mother))
    new = ok(app.post("/api/prescriptions", headers=dr, json={**draft, "replaces": rx["id"]}), 201)
    ok(app.post(f"/api/prescriptions/{new['id']}/issue", headers=dr,
                json={"signature": "Dev Mehta", "confirm": True}))
    assert ok(app.get("/api/reminders", headers=mother))[0]["active"] is False
    old = [r for r in ok(app.get("/api/prescriptions", headers=mother)) if r["id"] == rx["id"]][0]
    assert old["status"] == "replaced"
    assert app.get(f"/api/prescriptions/{rx['id']}/pdf", headers=mother).status_code == 409
    assert app.post("/api/prescriptions", headers=dr, json={
        "baby_id": baby, "items": [{**item, "instructions": "\u0926\u0935\u093e"}]}).status_code == 422


def test_video_call_is_private(app):
    mother, dr, baby = linked(app)
    stranger = parent(app, "Other Parent")
    soon = datetime.now(timezone.utc) + timedelta(minutes=5)
    body = {"baby_id": baby, "kind": "video", "starts_at": soon.isoformat()}
    visit = ok(app.post("/api/appointments", json=body, headers=dr), 201)
    assert app.post("/api/appointments", json=body, headers=dr).status_code == 409    # overlap
    token = lambda who: {"token": who["Authorization"].split()[1]}
    url = f"/api/calls/{visit['id']}"
    for wrong in (token(stranger), {"token": "x"}, {}):
        with app.websocket_connect(url) as s, pytest.raises(WebSocketDisconnect):
            s.send_json(wrong)
            s.receive_json()
    with pytest.raises(WebSocketDisconnect):
        with app.websocket_connect(url, headers={"origin": "https://evil.example"}) as s:
            s.receive_json()
    with app.websocket_connect(url) as a, app.websocket_connect(url) as b:
        a.send_json(token(dr))
        assert a.receive_json() == {"type": "ready", "other_here": False}
        b.send_json(token(mother))
        assert b.receive_json()["other_here"] is True
        assert a.receive_json() == {"type": "joined"}
        a.send_json({"type": "offer", "sdp": "x"})
        assert b.receive_json() == {"type": "offer", "sdp": "x"}
    ok(app.post(f"/api/appointments/{visit['id']}/status", json={"status": "completed"}, headers=dr))
    done = ok(app.get("/api/appointments", headers=mother))[0]
    assert done["status"] == "completed" and len(done["calls"]) == 1
    with app.websocket_connect(url) as s, pytest.raises(WebSocketDisconnect):
        s.send_json(token(mother))                      # finished, so nobody can join
        s.receive_json()


def test_nobody_sees_another_family(app, tmp_path):
    mother, dr, baby = linked(app)
    rid = recorded(app, dr, baby, tmp_path)
    report = ok(app.post("/api/reports", json={"recording_id": rid}, headers=dr), 201)
    chat = ok(app.get("/api/conversations", headers=mother))[0]["id"]
    stranger, (other, _) = parent(app, "Other Parent"), doctor(app, "Second Doctor")
    urls = [f"/api/babies/{baby}", f"/api/analysis/{rid}", f"/api/analysis/{rid}/signal",
            f"/api/analysis/{rid}/bands", f"/api/analysis/{rid}/export.csv",
            f"/api/reports/{report['id']}", f"/api/reports/{report['id']}/pdf",
            f"/api/conversations/{chat}/messages"]
    for url in urls:
        for who in (stranger, other, admin(app)):
            assert app.get(url, headers=who).status_code in (403, 404), url
        assert app.get(url).status_code == 401
    for path in ("babies", "reports", "prescriptions", "alerts", "reminders", "conversations",
                 "documents", "appointments"):
        assert ok(app.get(f"/api/{path}", headers=stranger)) == []
        assert ok(app.get(f"/api/{path}", headers=other)) == []
    assert app.get("/api/admin/audit", headers=dr).status_code == 403
    log = ok(app.get("/api/admin/audit", headers=admin(app)))
    assert "report_drafted" in {a["action"] for a in log} and "Baby Rao" not in str(log)
    # Withdrawing permission ends the doctor's access at once.
    ok(app.post(f"/api/babies/{baby}/end-link", headers=mother))
    for url in urls:
        assert app.get(url, headers=dr).status_code == 404, url
    assert ok(app.get(f"/api/babies/{baby}", headers=mother))["link"] is None


def test_assistant_limits():
    from app.assistant import answer
    kinds = lambda q: [p["kind"] for p in answer(q, None, False)[0]]
    assert kinds("My baby is turning blue")[0] == "urgent"
    assert kinds("How many mg of phenobarbital should I give?") == ["limit"]
    assert "limit" in kinds("Does my baby have epilepsy?")
    assert kinds("What is delta?") == ["general"]


def test_assistant_model_never_sees_medicine_questions(monkeypatch):
    from app import assistant
    calls = []
    monkeypatch.setattr(assistant, "ask_model", lambda q, r: calls.append(q) or "Text")
    assert assistant.answer("Should I stop the medicine?", None, True)[1] == "built_in" and not calls
    assert assistant.answer("What is an electrode?", None, True)[1] == "model" and len(calls) == 1

    def broken(*_):
        raise OSError
    monkeypatch.setattr(assistant, "ask_model", broken)
    assert assistant.answer("What is an electrode?", None, True)[0][0]["title"] == "Electrodes and channels"


def test_band_power_matches_a_known_wave():
    import numpy as np
    from src.pipeline.bands import band_powers
    t = np.arange(30 * 256) / 256
    result = band_powers(np.stack([20 * np.sin(2 * np.pi * 10 * t)]), 256, ["C3"])
    bands = result["channels"][0]["bands"]
    assert bands["alpha"]["share"] > .99
    assert abs(bands["alpha"]["rms_uv"] - 20 / 2 ** .5) < .1      # amplitude / sqrt(2)


def test_email_is_sent_securely(monkeypatch):
    from app import notify
    from app.config import settings
    steps = []

    class Server:
        def __init__(self, host, port, timeout):
            steps.append((host, port))

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def starttls(self):
            steps.append("encrypted")

        def login(self, user, password):
            steps.append("login")

        def send_message(self, message):
            steps.append(message["To"])
    monkeypatch.setattr(notify.smtplib, "SMTP", Server)
    for key, value in {"smtp_host": "mail.test", "smtp_port": 587, "smtp_user": "u",
                       "smtp_password": "p", "smtp_from": "a@example.com"}.items():
        monkeypatch.setattr(settings, key, value)
    notify._send("b@example.com", "Subject", "Text")
    assert steps == [("mail.test", 587), "encrypted", "login", "b@example.com"]


def fields_of(response):
    assert response.status_code == 422, response.text
    return {e["loc"][-1] for e in response.json()["detail"]}


def test_forms_are_checked_by_the_server(app):
    form = {"name": "Asha Rao", "email": "asha@example.com", "password": "abcd123!",
            "confirm_password": "abcd123!", "phone": "IN:9876543210", "role": "parent"}
    post = lambda **change: app.post("/api/auth/register", json={**form, **change})
    assert fields_of(post(confirm_password="abcd123?")) == {"confirm_password"}
    assert fields_of(post(password="abc12!", confirm_password="abc12!")) >= {"password"}
    assert fields_of(post(password="12345678", confirm_password="12345678")) >= {"password"}
    for bad in ("", "IN:12345", "IN:", "98765", "US:123"):
        assert fields_of(post(phone=bad)) == {"phone"}, bad
    assert fields_of(post(email="wrong")) == {"email"}
    assert fields_of(post(role="doctor")) == {"registration_number", "specialty", "clinic_name"}
    ok(post(), 202)                                       # 8 characters are enough
    assert app.db.parents.find_one()["phone"] == "+91 9876543210"
    mother = parent(app, "Other Parent")
    assert fields_of(app.post("/api/babies", json={"full_name": "Baby"}, headers=mother)) == {
        "date_of_birth", "sex", "parent_relationship"}


def test_phone_numbers():
    from app.phones import clean_phone
    assert clean_phone("IN:+91 98765-43210") == clean_phone("IN:098765 43210") == "+91 9876543210"
    assert clean_phone("GB:07400 123456") == "+44 7400123456"
    assert clean_phone("ZZ:+4915112345678") == "+4915112345678"


def test_history_and_private_notes(app):
    mother, dr, baby = linked(app)
    ok(app.post(f"/api/babies/{baby}/notes", json={"text": "Private thought"}, headers=dr), 201)
    ok(app.post(f"/api/babies/{baby}/notes", headers=dr, json={
        "text": "Come back soon", "shared": True, "follow_up_date": "2027-01-05"}), 201)
    assert len(ok(app.get(f"/api/babies/{baby}/history", headers=dr))["notes"]) == 2
    seen = ok(app.get(f"/api/babies/{baby}/history", headers=mother))["notes"]
    assert [n["text"] for n in seen] == ["Come back soon"]
    assert app.post(f"/api/babies/{baby}/notes", json={"text": "xxxx"}, headers=mother).status_code == 403
    assert app.get(f"/api/babies/{baby}/history", headers=parent(app, "Other Parent")).status_code == 404


def test_availability_booking_and_reminders(app):
    from app.care import send_appointment_reminders
    mother, dr, baby = linked(app)
    day = (datetime.now(timezone.utc) + timedelta(days=3)).date()
    wrong = {"hours": [{"weekday": 0, "start": "12:00", "end": "10:00"}]}
    assert app.put("/api/availability", json=wrong, headers=dr).status_code == 422
    ok(app.put("/api/availability", headers=dr, json={"hours": [
        {"weekday": day.weekday(), "start": "10:00", "end": "11:30"}]}))
    url = f"/api/babies/{baby}/slots?day={day}"
    free = ok(app.get(url, headers=mother))
    assert len(free["slots"]) == 3
    assert ok(app.get(f"/api/babies/{baby}/slots?day={day + timedelta(days=1)}", headers=mother))["slots"] == []
    body = {"baby_id": baby, "kind": "clinic", "starts_at": free["slots"][1]}
    visit = ok(app.post("/api/appointments", json=body, headers=mother), 201)
    assert visit["status"] == "requested"
    assert fields_of(app.post("/api/appointments", json=body, headers=mother)) == {"starts_at"}
    assert len(ok(app.get(url, headers=mother))["slots"]) == 2
    ok(app.post(f"/api/appointments/{visit['id']}/status", json={"status": "scheduled"}, headers=dr))
    count = lambda: app.db.notifications.count_documents({"kind": "appointment_reminder"})
    starts = datetime.fromisoformat(free["slots"][1])
    send_appointment_reminders(starts - timedelta(hours=30))
    assert count() == 0
    for hours, expected in ((20, 2), (19, 2), (0.5, 4), (0.4, 4)):
        send_appointment_reminders(starts - timedelta(hours=hours))
        assert count() == expected


def test_files_are_found_after_the_folder_moves(app, tmp_path):
    from app.config import stored_file
    folder = tmp_path / "uploads" / "documents"
    folder.mkdir(parents=True)
    (folder / "a.pdf").write_bytes(b"x")
    assert stored_file("/old/place/uploads/documents/a.pdf") == folder / "a.pdf"


def test_waiting_parents_hear_when_a_doctor_joins(app):
    mother = parent(app)
    baby = {"full_name": "Aarav", "date_of_birth": "2026-12-01", "sex": "Male",
            "parent_relationship": "Mother"}
    ok(app.post("/api/babies", json=baby, headers=mother), 201)
    assert ok(app.get("/api/doctors", headers=mother)) == []
    doctor(app)
    titles = [n["title"] for n in ok(app.get("/api/notifications", headers=mother))["items"]]
    assert "A doctor has joined" in titles
    assert len(ok(app.get("/api/doctors", headers=mother))) == 1


def test_demo_accounts_are_linked_and_can_be_repeated(app):
    import create_demo
    from app import notify
    keep = notify.send_email
    try:
        create_demo.create("Demo-pass-1")
        create_demo.create("Demo-pass-2")
    finally:
        notify.send_email = keep
    assert app.post("/api/auth/login", json={"email": create_demo.PARENT,
                                             "password": "Demo-pass-1"}).status_code == 401
    for email in (create_demo.PARENT, create_demo.DOCTOR):
        babies = ok(app.get("/api/babies", headers=sign_in(app, email, "Demo-pass-2")))
        assert {(b["full_name"], b["link"]["status"]) for b in babies} == {
            ("Aarav", "active"), ("Meera", "active")}
