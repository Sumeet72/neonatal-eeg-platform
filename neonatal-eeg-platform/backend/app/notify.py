"""In-app notifications and email, with a delivery log."""
import logging
import smtplib
from concurrent.futures import ThreadPoolExecutor
from email.message import EmailMessage

from .config import settings
from .db import col, insert, now

log = logging.getLogger("neuroai.mail")
_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="mail")


def email_ready():
    return bool(settings.smtp_host and settings.smtp_from)


def _send(to, subject, text):
    message = EmailMessage()
    message["From"], message["To"], message["Subject"] = settings.smtp_from, to, subject
    message.set_content(text)
    if settings.smtp_port == 465:
        server = smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, timeout=20)
    else:
        server = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=20)
    with server:
        if settings.smtp_port != 465:
            server.starttls()
        if settings.smtp_user:
            server.login(settings.smtp_user, settings.smtp_password)
        server.send_message(message)


def send_email(to, subject, text, kind, notification_id=None):
    entry = insert("notificationLogs", channel="email", kind=kind, to=to, status="sending",
                   notification_id=notification_id)

    def work():
        status = "sent"
        try:
            if email_ready() and not to.endswith("@example.com"):   # demo accounts
                _send(to, subject, text)
            else:
                status = "not_configured"
                print(f"\n----- EMAIL (not sent: email is not set up) -----\nTo: {to}\n"
                      f"Subject: {subject}\n{text}\n-----\n", flush=True)
        except Exception:
            log.exception("Email could not be sent")
            status = "failed"
        col("notificationLogs").update_one({"_id": entry["_id"]},
                                           {"$set": {"status": status, "finished_at": now()}})
        if notification_id:
            col("notifications").update_one({"_id": notification_id},
                                            {"$set": {"email_status": status}})
    _pool.submit(work)


def notify(user_id, kind, title, body, link, baby_id=None, priority="normal", email=True):
    """Stored at once; the email follows separately so it cannot delay anything."""
    doc = insert("notifications", user_id=user_id, kind=kind, title=title, body=body, link=link,
                 baby_id=baby_id, priority=priority, read_at=None,
                 email_status="sending" if email else "not_requested")
    user = col("users").find_one({"_id": user_id})
    if email and user:
        # No medical details in email, because an inbox is not a protected record.
        text = (f"Hello {user['name']},\n\n{title}.\n\nSign in to read it: {settings.public_url}\n\n"
                "This service is not monitored for emergencies. If a baby is unwell, contact your "
                "local emergency service now.\n")
        prefix = "URGENT: " if priority == "urgent" else ""
        send_email(user["email"], f"{prefix}{title}", text, kind, doc["_id"])
    return doc
