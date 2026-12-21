"""Video consultations: the server checks who may join and passes on connection messages.

Picture and sound go directly between the two browsers over encrypted WebRTC.
"""
import asyncio
import json

from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect
from starlette.concurrency import run_in_threadpool

from .care import can_join
from .config import settings
from .db import audit, col, now
from .notify import notify
from .security import active_assignment, current_user, user_from_token

router = APIRouter(tags=["calls"])
rooms: dict[str, dict[str, WebSocket]] = {}


@router.get("/api/calls/settings")
def call_settings(user=Depends(current_user)):
    return {"ice_servers": json.loads(settings.ice_servers)}


def admit(token, appointment_id):
    """The user, only for the appointment's own parent or doctor and only at its time."""
    user = user_from_token(token)
    a = user and col("appointments").find_one({"_id": appointment_id})
    if not a or user["_id"] not in (a["parent_id"], a["doctor_id"]) or not can_join(a):
        return None
    if not active_assignment(a["baby_id"], doctor_id=a["doctor_id"]):
        return None
    return user


def joined(user, appointment_id, first):
    audit(user, "call_joined", "appointment", appointment_id)
    if first:
        a = col("appointments").find_one({"_id": appointment_id})
        other = a["doctor_id"] if user["_id"] == a["parent_id"] else a["parent_id"]
        notify(other, "call", f"{user['name']} is waiting in the video consultation", "",
               "appointments", a["baby_id"], "important", email=False)


@router.websocket("/api/calls/{appointment_id}")
async def call(socket: WebSocket, appointment_id: str):
    origin = socket.headers.get("origin")
    allowed = {o.strip() for o in settings.frontend_origins.split(",")}
    if origin and origin not in allowed and origin.split("://")[-1] != socket.headers.get("host"):
        await socket.close(4403)
        return
    await socket.accept()
    try:
        # The token comes as a message, because addresses end up in server logs.
        hello = json.loads(await asyncio.wait_for(socket.receive_text(), 10))
        user = await run_in_threadpool(admit, str(hello["token"]), appointment_id)
    except (asyncio.TimeoutError, WebSocketDisconnect, ValueError, KeyError, TypeError):
        user = None
    if not user:
        try:
            await socket.close(4403)
        except RuntimeError:
            pass
        return
    me, room = user["_id"], rooms.setdefault(appointment_id, {})
    if me in room:                     # the newest tab takes over
        old = room.pop(me)
        try:
            await old.close(4409)
        except RuntimeError:
            pass
    others = [s for k, s in room.items() if k != me]
    room[me] = socket
    await run_in_threadpool(joined, user, appointment_id, not others)
    if others:
        await run_in_threadpool(lambda: col("appointments").update_one(
            {"_id": appointment_id}, {"$push": {"calls": {"started_at": now(), "ended_at": None}}}))
    await socket.send_json({"type": "ready", "other_here": bool(others)})
    for s in others:
        await s.send_json({"type": "joined"})
    try:
        while True:
            text = await socket.receive_text()
            if len(text) > 100_000:
                break
            if json.loads(text).get("type") not in ("offer", "answer", "candidate"):
                continue
            for k, s in list(room.items()):
                if k != me:
                    await s.send_text(text)
    except (WebSocketDisconnect, ValueError, AttributeError, RuntimeError):
        pass
    finally:
        if room.get(me) is socket:
            del room[me]
            for s in list(room.values()):
                try:
                    await s.send_json({"type": "left"})
                except RuntimeError:
                    pass
            await run_in_threadpool(lambda: col("appointments").update_one(
                {"_id": appointment_id, "calls.ended_at": None},
                {"$set": {"calls.$.ended_at": now()}}))
        if not room and rooms.get(appointment_id) is room:
            rooms.pop(appointment_id, None)
