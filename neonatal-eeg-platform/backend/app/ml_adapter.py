"""Connects the API to the trained model. There are no substitute predictions."""
import logging
import sys
import threading
from pathlib import Path

from .config import settings

# `src` is the training package at the repository root: one preprocessing path.
REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

log = logging.getLogger("neuroai.model")
_lock = threading.Lock()
_model = None
_error = None


def model_file():
    if not settings.model_path:
        return None
    path = Path(settings.model_path)
    return path if path.is_absolute() else REPO_ROOT / path


def get_model():
    """Load once. Returns None, with the reason in model_status(), if it cannot load."""
    global _model, _error
    with _lock:
        if _model is None and _error is None:
            path = model_file()
            if path is None:
                _error = "No model is configured. Set MODEL_PATH in backend/.env."
            elif not path.is_file():
                _error = "The configured model file was not found."
            else:
                try:
                    from src.pipeline.model_store import LoadedModel
                    _model = LoadedModel(path)
                except Exception:
                    log.exception("Model loading failed")
                    _error = "The model file could not be loaded. See the server log."
        return _model


def model_status():
    model = get_model()
    if model is None:
        return {"available": False, "status": "model_not_available", "message": _error}
    return {"available": True, "status": "ready", **model.describe()}
