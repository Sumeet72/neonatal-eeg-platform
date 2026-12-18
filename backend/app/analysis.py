"""EDF analysis, signal viewing, exports, reports and model information."""
import csv
import io
import json
import logging
import threading
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import ml_adapter
from .config import settings
from .database import SessionLocal, get_db
from .models import AnalysisResult, EEGRecording, Patient, Report, User
from .reports import make_report
from .security import require_doctor

from src.pipeline.analyze import analyze_recording
from src.pipeline.edf_io import EDFError, EDFReader
from src.pipeline.preprocess import preprocess_window
from src.pipeline.spec import CHANNELS, InputSpec
from src.pipeline.view import envelope

log = logging.getLogger("neuroai.analysis")
router = APIRouter(prefix="/api")
_one_at_a_time = threading.Lock()      # one GPU, and predictable memory use


def own_recording(recording_id: int, user: User, db: Session) -> tuple[EEGRecording, Patient]:
    recording = db.get(EEGRecording, recording_id)
    patient = db.get(Patient, recording.patient_id) if recording else None
    if not patient or patient.owner_doctor_id != user.id:
        raise HTTPException(404, "Recording not found.")
    return recording, patient


def latest(recording_id: int, db: Session, status: str | None = None):
    query = select(AnalysisResult).where(AnalysisResult.recording_id == recording_id)
    if status:
        query = query.where(AnalysisResult.status == status)
    return db.scalar(query.order_by(AnalysisResult.id.desc()).limit(1))


def completed(recording_id: int, db: Session):
    row = latest(recording_id, db, "completed")
    if not row:
        raise HTTPException(409, "Run the analysis first; there are no results yet.")
    return row, json.loads(row.results_json)


def open_edf(recording: EEGRecording) -> EDFReader:
    path = Path(recording.stored_path)
    if path.suffix.lower() != ".edf":
        raise HTTPException(400, "Only EDF recordings can be analysed or viewed here.")
    if not path.is_file():
        raise HTTPException(404, "The stored recording file is missing.")
    try:
        return EDFReader(path)
    except EDFError as exc:
        raise HTTPException(400, {"code": exc.code, "message": exc.message}) from exc


def fail_interrupted_analyses():
    """A restart ends background work, so do not leave it looking active."""
    with SessionLocal() as db:
        for row in db.scalars(select(AnalysisResult).where(
                AnalysisResult.status.in_(["queued", "running"]))):
            row.status = "failed"
            row.results_json = json.dumps({"error": "The server restarted during the analysis."})
        db.commit()


def _run(analysis_id: int):
    with _one_at_a_time, SessionLocal() as db:
        row = db.get(AnalysisResult, analysis_id)
        row.status = "running"
        db.commit()
        try:
            model = ml_adapter.get_model()
            recording = db.get(EEGRecording, row.recording_id)

            def progress(done, total):
                if done % 20 == 0:
                    row.results_json = json.dumps({"progress": done / total})
                    db.commit()

            with EDFReader(recording.stored_path) as reader:
                result = analyze_recording(reader, model.score, model.spec, model.threshold,
                                           progress=progress)
            result["model"] = model.describe()
            result["analyzed_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
            row.status, row.results_json = "completed", json.dumps(result, allow_nan=False)
        except EDFError as exc:
            row.status, row.results_json = "failed", json.dumps({"error": exc.message})
        except Exception:
            log.exception("Analysis %s failed", analysis_id)
            row.status = "failed"
            row.results_json = json.dumps({"error": "The analysis failed. See the server log."})
        db.commit()


@router.post("/analysis/{recording_id}/run", status_code=202)
def run_analysis(recording_id: int, tasks: BackgroundTasks,
                 user: User = Depends(require_doctor), db: Session = Depends(get_db)):
    recording, _ = own_recording(recording_id, user, db)
    if not recording.stored_path.lower().endswith(".edf"):
        raise HTTPException(400, "Seizure analysis needs an EDF recording.")
    model = ml_adapter.get_model()
    if model is None:
        raise HTTPException(503, ml_adapter.model_status()["message"])
    current = latest(recording_id, db)
    if current and current.status in ("queued", "running"):
        raise HTTPException(409, "This recording is already being analysed.")
    row = AnalysisResult(recording_id=recording.id, model_version=model.version,
                         threshold=model.threshold, status="queued", results_json="{}")
    db.add(row)
    db.commit()
    tasks.add_task(_run, row.id)
    return {"analysis_id": row.id, "status": "queued"}


@router.get("/analysis/{recording_id}")
def get_analysis(recording_id: int, user: User = Depends(require_doctor),
                 db: Session = Depends(get_db)):
    recording, patient = own_recording(recording_id, user, db)
    row = latest(recording_id, db)
    return {"recording": {"id": recording.id, "filename": recording.filename,
                          "patient": patient.patient_id, "sampling_rate": recording.sampling_rate,
                          "duration_seconds": recording.duration_seconds,
                          "channels": json.loads(recording.channels_json)},
            "status": row.status if row else "not_run",
            "result": json.loads(row.results_json) if row else None}


@router.get("/analyses")
def history(user: User = Depends(require_doctor), db: Session = Depends(get_db)):
    """Every recording, newest first, with its latest analysis."""
    rows = db.execute(select(EEGRecording, Patient).join(
        Patient, Patient.id == EEGRecording.patient_id).where(
        Patient.owner_doctor_id == user.id).order_by(EEGRecording.id.desc()).limit(200)).all()
    out = []
    for recording, patient in rows:
        row = latest(recording.id, db)
        result = json.loads(row.results_json) if row and row.status == "completed" else {}
        out.append({"recording_id": recording.id, "filename": recording.filename,
                    "patient": patient.patient_id, "duration_seconds": recording.duration_seconds,
                    "uploaded_at": recording.created_at, "status": row.status if row else "not_run",
                    "summary": result.get("summary"), "model": result.get("model"),
                    "analyzed_at": result.get("analyzed_at")})
    return out


@router.get("/analysis/{recording_id}/signal")
def signal(recording_id: int, start: float = Query(0, ge=0), seconds: float = Query(30, gt=0, le=120),
           user: User = Depends(require_doctor), db: Session = Depends(get_db)):
    recording, _ = own_recording(recording_id, user, db)
    with open_edf(recording) as reader:
        if start >= reader.info["duration_seconds"]:
            raise HTTPException(400, "The start time is after the end of the recording.")
        data = reader.read(start, seconds) * 1e6
        return {"start_second": start, "unit": "uV", "sampling_rate": reader.rate,
                **envelope(data, reader.rate, start, CHANNELS)}


@router.get("/analysis/{recording_id}/spectrogram")
def spectrogram(recording_id: int, window: int = Query(0, ge=0), channel: str = "C3",
                user: User = Depends(require_doctor), db: Session = Depends(get_db)):
    """The exact values the model receives for one window and channel."""
    recording, _ = own_recording(recording_id, user, db)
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


@router.get("/analysis/{recording_id}/export.csv")
def export_csv(recording_id: int, user: User = Depends(require_doctor),
               db: Session = Depends(get_db)):
    own_recording(recording_id, user, db)
    _, result = completed(recording_id, db)
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["window", "start_second", "end_second", "usable", "seizure_probability",
                     "predicted_seizure", "threshold", "quality_notes", "model_version",
                     "analyzed_at"])
    for w in result["windows"]:
        writer.writerow([w["index"], w["start_second"], w["end_second"], int(w["usable"]),
                         w["probability"], w["prediction"], result["threshold"],
                         "; ".join(w["quality"]), result["model"]["version"],
                         result["analyzed_at"]])
    return Response(out.getvalue(), media_type="text/csv", headers={
        "Content-Disposition": f'attachment; filename="recording_{recording_id}_windows.csv"'})


@router.post("/reports/generate")
def generate_report(recording_id: int, user: User = Depends(require_doctor),
                    db: Session = Depends(get_db)):
    recording, patient = own_recording(recording_id, user, db)
    row, result = completed(recording_id, db)
    path = (Path(settings.report_dir) / f"report_{recording.id}_{row.id}.pdf").resolve()
    make_report(path, patient.patient_id, recording.filename, recording.sampling_rate,
                recording.duration_seconds, result, user.name)
    report = Report(patient_id=patient.id, recording_id=recording.id, doctor_id=user.id,
                    pdf_path=str(path))
    db.add(report)
    db.commit()
    return {"report_id": report.id, "download_url": f"/api/reports/{report.id}/download"}


@router.get("/model")
def model_info():
    return ml_adapter.model_status()


@router.get("/model/performance")
def model_performance():
    """Only saved evaluation files are shown; nothing is typed in here."""
    from src.evaluation.published import load_performance
    return load_performance(ml_adapter.REPO_ROOT)
