"""The application: API, background reminders and the website."""
import hashlib
import logging
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pymongo.errors import ConnectionFailure

from .config import BACKEND_DIR, settings
from .db import create_indexes
from .ml_adapter import REPO_ROOT, model_status      # also makes `src` importable
from . import assistant, auth, calls, care, recordings, reports  # noqa: E402

log = logging.getLogger("neuroai")


def keep_reminding(stop):
    while not stop.wait(30):
        try:
            care.send_due_reminders()
            care.send_appointment_reminders()
        except Exception:
            log.exception("Reminders could not be checked")


@asynccontextmanager
async def lifespan(_):
    create_indexes()
    recordings.fail_interrupted_analyses()
    stop = threading.Event()
    threading.Thread(target=keep_reminding, args=(stop,), daemon=True).start()
    yield
    stop.set()


app = FastAPI(title=settings.app_name, version="2.0.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_methods=["*"], allow_headers=["*"],
                   allow_origins=[x.strip() for x in settings.frontend_origins.split(",") if x.strip()])
for part in (auth, care, recordings, reports, assistant, calls):
    app.include_router(part.router)


@app.middleware("http")
async def headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    if request.url.path.startswith("/api"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(ConnectionFailure)
def no_database(_, exc):
    log.error("MongoDB: %s", exc)
    return JSONResponse({"detail": "The database cannot be reached. Check that MongoDB is running."},
                        503)


@app.exception_handler(RequestValidationError)
def invalid(_, exc):
    """Like FastAPI's own answer, but without repeating what was typed (it may be a password)."""
    return JSONResponse({"detail": jsonable_encoder([
        {"loc": e["loc"], "msg": e["msg"].removeprefix("Value error, ")} for e in exc.errors()])}, 422)


@app.get("/api/health")
def health():
    return {"status": "ok", "copy": hashlib.sha256(str(BACKEND_DIR.parent).encode()).hexdigest()[:16], "model": model_status()}


# The prebuilt website, when present. Mounted last so every API route wins.
_site = REPO_ROOT / "frontend" / "dist"
if _site.is_dir():
    app.mount("/", StaticFiles(directory=_site, html=True), name="site")
