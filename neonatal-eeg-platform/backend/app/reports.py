"""EEG reports: a factual draft, the doctor's edits, approval, PDF and versions."""
import hashlib
from pathlib import Path

import numpy as np
from scipy.signal import welch
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

from .care import Signature, check_signature, file_reply, name_of, parent_of, post_message
from .config import settings, stored_file
from .db import audit, col, insert, now, number, out
from .notify import notify
from .pdf import SECTIONS, clock, make_eeg_report, require_printable, when
from .recordings import bands_of, latest, open_edf, recording_for
from .security import baby_for, baby_ids_for, current_user, doctor_only

from src.pipeline.bands import summarise
from src.pipeline.spec import CHANNELS
from src.pipeline.view import envelope

router = APIRouter(prefix="/api/reports", tags=["reports"])
WRITTEN_BY_DOCTOR = ("clinical_observations", "interpretation", "recommendations")


class Start(BaseModel):
    recording_id: str
    start_second: float = Field(0, ge=0)


class Edit(BaseModel):
    sections: dict[str, str]
    include_charts: bool = True


def signal_snapshot(recording, start, seconds=10):
    with open_edf(recording) as reader:
        start = max(0, min(start, reader.info["duration_seconds"] - seconds))
        data = np.asarray(reader.read(start, seconds)) * 1e6
        drawn = envelope(data, reader.rate, start, CHANNELS, 600)["channels"]
    # Lowest and highest value of each step in turn, so short spikes stay visible.
    rows = [[v for pair in zip(c["low"], c["high"]) for v in pair] for c in drawn]
    scale = float(np.clip(np.ceil(np.percentile(np.abs(rows), 99) / 25) * 25, 25, 500))
    return {"start": float(start), "seconds": seconds, "scale_uv": scale, "channels": [
        {"name": name, "points": row} for name, row in zip(CHANNELS, rows)]}


def spectrum_snapshot(recording, start, seconds=30):
    """Power spectrum (0.5-30 Hz) of each channel and their median, for the report's frequency figure."""
    try:
        with open_edf(recording) as reader:
            start = max(0, min(start, reader.info["duration_seconds"] - 4))
            data = np.asarray(reader.read(start, seconds)) * 1e6
            rate = reader.rate
    except (OSError, ValueError):
        return None
    if data.ndim != 2 or data.shape[1] < 4 * rate:
        return None
    f, density = welch(data, fs=rate, nperseg=int(4 * rate), detrend="linear", axis=1)
    keep = (f >= 0.5) & (f <= 30)
    density = np.maximum(density[:, keep], 1e-6)
    return {"start": float(start), "frequency_hz": [round(float(x), 3) for x in f[keep]],
            "channels": {name: [round(float(v), 4) for v in row] for name, row in zip(CHANNELS, density)},
            "median": [round(float(v), 4) for v in np.median(density, axis=0)],
            "method": "Welch power spectrum, 4-second segments, signal as recorded"}


def draft_text(recording, bands, analysis, start):
    """Sentences made only from measured values. Findings are left for the doctor."""
    length = clock(recording["duration_seconds"])
    text = {"summary": f"An EEG recording of {length} (hours:minutes:seconds) was reviewed. "
                       f"It was sampled at {recording['sampling_rate']:g} Hz. The electrodes "
                       f"shown are {', '.join(CHANNELS)}."}
    if analysis:
        s = analysis["summary"]
        text["observations"] = (
            f"Research software scored {s['windows_scored']} of {s['windows_total']} windows of 30 "
            f"seconds. {s['windows_positive']} reached the threshold for review, in "
            f"{s['interval_count']} separate intervals. {s['windows_unusable']} could not be scored "
            "because of poor signal. These marks only point to parts for a doctor to look at. They "
            "are not confirmed seizures, and an unmarked part is not proof that it is normal.")
    else:
        text["observations"] = "No software analysis was run on this recording."
    if bands:
        top = max(bands, key=lambda r: r["share"])
        text["frequency"] = (
            f"In the 30 seconds from {clock(start)}, the largest share of the measured power was in "
            f"the {top['band'].lower()} range ({top['range']}), at {top['share']:.0%}. The table "
            "gives the middle value (median) over the electrodes. Band values change with age, "
            "sleep and movement, and do not show a diagnosis by themselves.")
    else:
        text["frequency"] = "Frequency values could not be calculated for this part."
    text.update(dict.fromkeys(WRITTEN_BY_DOCTOR, ""))
    text["limitations"] = (
        "This EEG covers only the time recorded, from nine electrodes. Movement and electrical "
        "noise can look like brain activity. The software is a research prototype that is not "
        "approved for clinical use, and it can miss seizures or mark parts that are not seizures.")
    return text


def view(report):
    baby = col("babies").find_one({"_id": report["baby_id"]})
    return {**out(report, ("analysis", "signal", "spectrum")), "baby_name": baby["full_name"],
            "patient_id": baby["patient_id"], "doctor_name": name_of(report["doctor_id"]),
            "section_titles": dict(SECTIONS)}


def report_for(user, report_id):
    report = col("reports").find_one({"_id": report_id})
    if not report or (user["role"] == "parent" and report["status"] == "draft"):
        raise HTTPException(404, "Report not found.")
    baby_for(user, report["baby_id"])
    return report


def own_draft(user, report_id):
    report = report_for(user, report_id)
    if report["status"] != "draft":
        raise HTTPException(409, "An approved report cannot be changed. Start a new version.")
    return report


@router.get("")
def reports(user=Depends(current_user)):
    query = {"baby_id": {"$in": baby_ids_for(user)}}
    if user["role"] == "parent":
        query["status"] = {"$ne": "draft"}
    return [{k: v for k, v in view(r).items() if k not in ("sections", "facts")}
            for r in col("reports").find(query).sort("created_at", -1)]


@router.post("", status_code=201)
def start_report(data: Start, user=Depends(doctor_only)):
    recording, baby = recording_for(data.recording_id, user)
    result = latest(recording["_id"], "completed")
    analysis = result and result["result"]
    try:
        measured = bands_of(recording, data.start_second)
        rows, start = summarise(measured), measured["start_second"]
    except ValueError:
        rows, start = [], data.start_second
    facts = {"recording": [
        ["File", recording["filename"]], ["Added on", when(recording["created_at"])],
        ["Length", clock(recording["duration_seconds"])],
        ["Sampling rate", f"{recording['sampling_rate']:g} Hz"],
        ["Electrodes", ", ".join(CHANNELS)],
        ["Software analysis", analysis["model"]["version"] if analysis else "Not run"]],
        "bands": rows, "bands_note": f"Welch power spectrum of the unfiltered signal, 30 seconds "
                                     f"from {clock(start)}. Share is of the power from 0.5 to 30 Hz."}
    report = insert(
        "reports", report_no=number("EEG"), version=1, baby_id=baby["_id"], doctor_id=user["_id"],
        recording_id=recording["_id"], status="draft", facts=facts, include_charts=True,
        sections=draft_text(recording, rows, analysis, start), approved_at=None,
        signal=signal_snapshot(recording, data.start_second), spectrum=spectrum_snapshot(recording, start),
        analysis=analysis and {
            "threshold": analysis["threshold"], "windows": [
                {k: w[k] for k in ("usable", "probability", "prediction", "start_second", "end_second")
                 if k in w}
                for w in analysis["windows"]]})
    audit(user, "report_drafted", "report", report["_id"])
    return view(report)


@router.get("/{report_id}")
def get_report(report_id: str, user=Depends(current_user)):
    report = report_for(user, report_id)
    if user["role"] == "parent" and not report.get("opened_at"):
        col("reports").update_one({"_id": report_id}, {"$set": {"opened_at": now()}})
        audit(user, "report_opened", "report", report_id)
    return view(report)


@router.put("/{report_id}")
def edit_report(report_id: str, data: Edit, user=Depends(doctor_only)):
    own_draft(user, report_id)
    known = {k for k, _ in SECTIONS}
    if set(data.sections) != known or any(len(v) > 8000 for v in data.sections.values()):
        raise HTTPException(422, "Send every report section, each up to 8,000 characters.")
    sections = {k: v.strip() for k, v in data.sections.items()}
    col("reports").update_one({"_id": report_id, "status": "draft"}, {"$set": {
        "sections": sections, "include_charts": data.include_charts, "updated_at": now()}})
    audit(user, "report_edited", "report", report_id)
    return view(col("reports").find_one({"_id": report_id}))


@router.delete("/{report_id}")
def delete_draft(report_id: str, user=Depends(doctor_only)):
    own_draft(user, report_id)
    col("reports").delete_one({"_id": report_id, "status": "draft"})
    audit(user, "report_draft_deleted", "report", report_id)
    return {"ok": True}


def signer(user):
    profile = col("doctors").find_one({"user_id": user["_id"]})
    return {"name": user["name"], "at": now(), **{k: profile[k] for k in (
        "registration_number", "qualification", "clinic_name", "clinic_address")}}


def render(report, user, baby, name):
    require_printable([*report["sections"].values(), baby["full_name"], user["name"]])
    path = (Path(settings.report_dir) / name).resolve()
    make_eeg_report(path, report, baby)
    return path


@router.get("/{report_id}/preview")
def preview(report_id: str, user=Depends(doctor_only)):
    report = own_draft(user, report_id)
    report = {**report, "report_no": "DRAFT " + report["report_no"],
              "signature": {**signer(user), "name": "DRAFT, not approved"}}
    path = render(report, user, baby_for(user, report["baby_id"]), f"preview_{report_id}.pdf")
    content = path.read_bytes()
    path.unlink()
    return Response(content, media_type="application/pdf")


@router.post("/{report_id}/approve")
def approve(report_id: str, data: Signature, user=Depends(doctor_only)):
    report = own_draft(user, report_id)
    check_signature(data, user)
    empty = [dict(SECTIONS)[k] for k in WRITTEN_BY_DOCTOR if not report["sections"][k]]
    if empty:
        raise HTTPException(422, "Fill in first: " + ", ".join(empty) + ".")
    baby = parent_of(user, report["baby_id"])
    fields = {"status": "approved", "approved_at": now(), "doctor_id": user["_id"],
              "signature": signer(user)}
    path = render({**report, **fields}, user, baby,
                  f"{report['report_no']}_v{report['version']}.pdf")
    fields |= {"pdf_path": str(path), "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}
    if not col("reports").update_one({"_id": report_id, "status": "draft",
                                      "sections": report["sections"]},
                                     {"$set": fields}).modified_count:
        raise HTTPException(409, "The report changed while you approved it. Reload and try again.")
    col("reports").update_many({"report_no": report["report_no"], "status": "approved",
                                "_id": {"$ne": report_id}}, {"$set": {"status": "superseded"}})
    audit(user, "report_approved", "report", report_id)
    notify(baby["parent_id"], "report", f"{user['name']} shared an EEG report",
           f"Report {report['report_no']}", f"reports/{report_id}", baby["_id"], "important")
    chat = col("conversations").find_one({"baby_id": baby["_id"], "doctor_id": user["_id"],
                                          "open": True})
    if chat:
        post_message(chat, user, f"I have shared EEG report {report['report_no']}, version "
                                 f"{report['version']}.", report_id=report_id, tell=False)
    return view(col("reports").find_one({"_id": report_id}))


@router.post("/{report_id}/revise", status_code=201)
def revise(report_id: str, user=Depends(doctor_only)):
    old = report_for(user, report_id)
    if old["status"] != "approved":
        raise HTTPException(409, "Only the current approved version can be revised.")
    copy = {k: old[k] for k in ("report_no", "baby_id", "recording_id", "facts", "include_charts",
                                "sections", "signal", "analysis", "spectrum") if k in old}
    try:
        new = insert("reports", version=old["version"] + 1, doctor_id=user["_id"], status="draft",
                     approved_at=None, **copy)
    except DuplicateKeyError:
        raise HTTPException(409, "A new version of this report is already started.") from None
    audit(user, "report_revision_started", "report", new["_id"])
    return view(new)


@router.get("/{report_id}/pdf")
def report_pdf(report_id: str, user=Depends(current_user)):
    report = report_for(user, report_id)
    if report["status"] == "draft":
        raise HTTPException(409, "Approve the report first.")
    path = stored_file(report["pdf_path"])
    if path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() != report["sha256"]:
        raise HTTPException(500, "The stored report was changed after approval and is withheld.")
    audit(user, "report_downloaded", "report", report_id)
    return file_reply(path, "application/pdf", f"{report['report_no']}_v{report['version']}.pdf")
