"""EEG upload, seizure analysis, signal viewing and frequency bands."""
import csv
import io
import logging
import threading
from pathlib import Path

import numpy as np
from fastapi import (APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query,
                     UploadFile)
from fastapi.responses import Response

from . import ml_adapter
from .config import settings, stored_file
from .db import audit, col, insert, new_id, now, out
from .notify import notify
from .security import admin_only, baby_for, baby_ids_for, doctor_only

from src.pipeline.analyze import analyze_recording
from src.pipeline.bands import band_powers, summarise
from src.pipeline.edf_io import EDFError, EDFReader, inspect_edf
from src.pipeline.preprocess import preprocess_window
from src.pipeline.spec import CHANNELS, InputSpec
from src.pipeline.view import envelope

log = logging.getLogger("neuroai.analysis")
router = APIRouter(prefix="/api", tags=["eeg"])
_one_at_a_time = threading.Lock()      # one GPU, and predictable memory use


def recording_for(recording_id, user):
    recording = col("eegRecordings").find_one({"_id": recording_id})
    if not recording:
        raise HTTPException(404, "Recording not found.")
    return recording, baby_for(user, recording["baby_id"])


def latest(recording_id, status=None):
    query = {"recording_id": recording_id, **({"status": status} if status else {})}
    return col("analyses").find_one(query, sort=[("created_at", -1)])


def open_edf(recording):
    path = stored_file(recording["stored_path"])
    if not path.is_file():
        raise HTTPException(404, "The stored recording file is missing.")
    try:
        return EDFReader(path)
    except EDFError as exc:
        raise HTTPException(400, {"code": exc.code, "message": exc.message}) from exc


def fail_interrupted_analyses():
    """A restart ends background work, so do not leave it looking active."""
    col("analyses").update_many({"status": {"$in": ["queued", "running"]}}, {"$set": {
        "status": "failed", "active": False,
        "result": {"error": "The server restarted during the analysis."}}})


@router.post("/eeg/upload")
async def upload_eeg(baby_id: str = Form(...), file: UploadFile = File(...),
                     user=Depends(doctor_only)):
    baby = baby_for(user, baby_id)
    name = Path(file.filename or "").name[:200]
    if not name.lower().endswith(".edf"):
        raise HTTPException(400, "Upload an EDF recording.")
    folder = Path(settings.upload_dir)
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"eeg_{new_id()}.edf"
    most, size = settings.max_upload_size_mb * 1024 * 1024, 0
    try:
        with path.open("wb") as handle:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > most:
                    raise HTTPException(413, f"The limit is {settings.max_upload_size_mb} MB.")
                handle.write(chunk)
        try:
            info = inspect_edf(path)
        except EDFError as exc:
            raise HTTPException(400, {"code": exc.code, "message": exc.message}) from exc
    except Exception:
        path.unlink(missing_ok=True)
        raise
    recording = insert("eegRecordings", baby_id=baby_id, doctor_id=user["_id"], filename=name,
                       stored_path=str(path.resolve()), size=size, channels=info["channels"],
                       sampling_rate=float(info["sampling_rate"]),
                       sample_count=int(info["sample_count"]),
                       duration_seconds=float(info["duration_seconds"]))
    audit(user, "eeg_uploaded", "recording", recording["_id"])
    if baby["parent_id"]:
        notify(baby["parent_id"], "recording", "An EEG recording was added",
               "Your doctor will review it.", "babies", baby_id, email=False)
    return {"recording": out(recording)}


def _run(analysis_id):
    def save(**fields):
        col("analyses").update_one({"_id": analysis_id}, {"$set": fields})
    with _one_at_a_time:
        save(status="running")
        row = col("analyses").find_one({"_id": analysis_id})
        try:
            model = ml_adapter.get_model()
            recording = col("eegRecordings").find_one({"_id": row["recording_id"]})

            def progress(done, total):
                if done % 20 == 0:
                    save(result={"progress": done / total})
            with EDFReader(stored_file(recording["stored_path"])) as reader:
                result = analyze_recording(reader, model.score, model.spec, model.threshold,
                                           progress=progress)
            result["model"] = model.describe()
            result["analyzed_at"] = now().isoformat(timespec="seconds")
            save(status="completed", active=False, result=result)
        except EDFError as exc:
            save(status="failed", active=False, result={"error": exc.message})
        except Exception:
            log.exception("Analysis %s failed", analysis_id)
            save(status="failed", active=False,
                 result={"error": "The analysis failed. See the server log."})


@router.post("/analysis/{recording_id}/run", status_code=202)
def run_analysis(recording_id: str, tasks: BackgroundTasks, user=Depends(doctor_only)):
    recording_for(recording_id, user)
    model = ml_adapter.get_model()
    if model is None:
        raise HTTPException(503, ml_adapter.model_status()["message"])
    current = latest(recording_id)
    if current and current["status"] in ("queued", "running"):
        raise HTTPException(409, "This recording is already being analysed.")
    row = insert("analyses", recording_id=recording_id, model_version=model.version,
                 threshold=float(model.threshold), status="queued", active=True, result={})
    audit(user, "analysis_started", "recording", recording_id)
    tasks.add_task(_run, row["_id"])
    return {"analysis_id": row["_id"], "status": "queued"}


@router.get("/analysis/{recording_id}")
def get_analysis(recording_id: str, user=Depends(doctor_only)):
    recording, baby = recording_for(recording_id, user)
    row = latest(recording_id)
    return {"recording": {**out(recording), "patient": f"{baby['full_name']} ({baby['patient_id']})"},
            "status": row["status"] if row else "not_run", "result": row["result"] if row else None}


@router.get("/analyses")
def history(user=Depends(doctor_only)):
    """Every recording of assigned babies, newest first, with its latest analysis."""
    ids = baby_ids_for(user)
    names = {b["_id"]: b["full_name"] for b in col("babies").find({"_id": {"$in": ids}})}
    rows = []
    for r in col("eegRecordings").find({"baby_id": {"$in": ids}}).sort("created_at", -1).limit(200):
        row = latest(r["_id"])
        result = row["result"] if row and row["status"] == "completed" else {}
        rows.append({"recording_id": r["_id"], "baby_id": r["baby_id"], "filename": r["filename"],
                     "patient": names[r["baby_id"]], "duration_seconds": r["duration_seconds"],
                     "uploaded_at": r["created_at"], "status": row["status"] if row else "not_run",
                     "summary": result.get("summary"), "analyzed_at": result.get("analyzed_at")})
    return rows


@router.get("/analysis/{recording_id}/signal")
def signal(recording_id: str, start: float = Query(0, ge=0),
           seconds: float = Query(30, gt=0, le=120), user=Depends(doctor_only)):
    recording, _ = recording_for(recording_id, user)
    with open_edf(recording) as reader:
        if start >= reader.info["duration_seconds"]:
            raise HTTPException(400, "The start time is after the end of the recording.")
        data = reader.read(start, seconds) * 1e6
        return {"start_second": start, "unit": "uV", "sampling_rate": reader.rate,
                **envelope(data, reader.rate, start, CHANNELS)}


@router.get("/analysis/{recording_id}/spectrogram")
def spectrogram(recording_id: str, window: int = Query(0, ge=0), channel: str = "C3",
                user=Depends(doctor_only)):
    """The exact values the model receives for one window and channel."""
    recording, _ = recording_for(recording_id, user)
    if channel not in CHANNELS:
        raise HTTPException(400, "Unknown channel.")
    model = ml_adapter.get_model()
    spec = model.spec if model else InputSpec()
    with open_edf(recording) as reader:
        if window >= reader.info["n_windows"]:
            raise HTTPException(400, "That window does not exist.")
        values, quality = preprocess_window(reader.read(window * 30, 30), reader.rate,
                                            spec.reference)
    rows = None if values is None else np.round(
        values[CHANNELS.index(channel), 1:31], 3).tolist()
    return {"window": window, "channel": channel, "reference": spec.reference,
            "frequency_hz": list(range(1, 31)), "log_power": rows, "quality": quality}


def bands_of(recording, start, seconds=30):
    with open_edf(recording) as reader:
        start = max(0, min(start, reader.info["duration_seconds"] - 4))
        data = reader.read(start, seconds) * 1e6
        return {"start_second": start, "seconds": data.shape[1] / reader.rate,
                **band_powers(data, reader.rate, CHANNELS)}


@router.get("/analysis/{recording_id}/bands")
def bands(recording_id: str, start: float = Query(0, ge=0), user=Depends(doctor_only)):
    recording, _ = recording_for(recording_id, user)
    result = bands_of(recording, start)
    return {**result, "median": summarise(result)}


@router.get("/analysis/{recording_id}/export.csv")
def export_csv(recording_id: str, user=Depends(doctor_only)):
    recording_for(recording_id, user)
    row = latest(recording_id, "completed")
    if not row:
        raise HTTPException(409, "Run the analysis first; there are no results yet.")
    result, text = row["result"], io.StringIO()
    writer = csv.writer(text)
    writer.writerow(["window", "start_second", "end_second", "usable", "seizure_score",
                     "above_threshold", "threshold", "quality_notes", "model_version",
                     "analyzed_at"])
    for w in result["windows"]:
        writer.writerow([w["index"], w["start_second"], w["end_second"], int(w["usable"]),
                         w["probability"], w["prediction"], result["threshold"],
                         "; ".join(w["quality"]), result["model"]["version"],
                         result["analyzed_at"]])
    audit(user, "csv_exported", "recording", recording_id)
    return Response(text.getvalue(), media_type="text/csv", headers={
        "Content-Disposition": 'attachment; filename="windows.csv"', "Cache-Control": "no-store"})


@router.get("/dashboard")
def dashboard(user=Depends(doctor_only)):
    ids = baby_ids_for(user)
    return {"babies": len(ids), "recordings": col("eegRecordings").count_documents(
                {"baby_id": {"$in": ids}}),
            "requests": col("doctorAssignments").count_documents(
                {"doctor_id": user["_id"], "status": "requested"}),
            "drafts": col("reports").count_documents({"baby_id": {"$in": ids}, "status": "draft"}),
            "unconfirmed_alerts": col("medicalAlerts").count_documents(
                {"baby_id": {"$in": ids}, "acknowledged_at": None, "priority": "urgent"}),
            "model": ml_adapter.model_status()}


@router.get("/admin/performance")
def model_performance(user=Depends(admin_only)):
    """Only saved evaluation files are shown; nothing is typed in here."""
    from src.evaluation.published import load_performance
    return {"performance": load_performance(ml_adapter.REPO_ROOT),
            "model": ml_adapter.model_status()}
