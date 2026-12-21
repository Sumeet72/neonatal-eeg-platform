import json
from pathlib import Path

import numpy as np
import pytest

from scripts.make_demo_edf import synthetic_signal, write_edf
from src.evaluation.published import load_performance
from src.pipeline.analyze import analyze_recording
from src.pipeline.spec import CHANNELS, InputSpec
from src.pipeline.view import envelope
from tests.helpers import PlainReader, numpy_stft

ROOT = Path(__file__).resolve().parents[1]


def test_pdf_report_with_gaps_and_awkward_names(tmp_path):
    for needed in ("reportlab", "fastapi", "pydantic_settings"):
        pytest.importorskip(needed)
    from datetime import datetime, timezone
    from app.pdf import SECTIONS, make_eeg_report, require_printable
    write_edf(tmp_path / "d.edf", synthetic_signal(195, 256, pauses=((120, 150),)), 256)
    result = analyze_recording(PlainReader(tmp_path / "d.edf"),
                               lambda b: np.linspace(0.1, 0.9, len(b)), InputSpec(), 0.5,
                               stft=numpy_stft)
    json.dumps(result, allow_nan=False)
    report = {"report_no": "EEG-1", "version": 1, "include_charts": True, "analysis": result,
              "sections": {k: "Line <b>one & two\nline three" for k, _ in SECTIONS},
              "facts": {"recording": [["File", "<b>a&b.edf"]], "bands": [], "bands_note": ""},
              "signal": {"start": 0, "seconds": 10, "scale_uv": 100,
                         "channels": [{"name": c, "points": [0, 50, -400]} for c in CHANNELS]},
              "signature": {"name": "Dr <i>X", "registration_number": "1", "qualification": "",
                            "clinic_name": "", "clinic_address": "",
                            "at": datetime(2026, 1, 1, tzinfo=timezone.utc)}}
    baby = {"full_name": "A & <b>", "patient_id": "NB-1", "date_of_birth": None,
            "gestational_age_weeks": None, "gestational_age_days": None}
    make_eeg_report(tmp_path / "r.pdf", report, baby)
    assert (tmp_path / "r.pdf").read_bytes().startswith(b"%PDF-")
    require_printable(["\u2265 50 \u00b5V"])
    with pytest.raises(Exception, match="422"):
        require_printable(["\u0926\u0935\u093e"])


def test_envelope_keeps_a_single_sample_spike():
    data = np.zeros((9, 30 * 256))
    data[2, 1234] = 400
    out = envelope(data, 256, 60, CHANNELS)
    assert max(out["channels"][2]["high"]) > 399 and len(out["time"]) == 1500
    assert out["time"][0] == 60 and out["time"][-1] < 90


def test_performance_page_reads_saved_files():
    data = load_performance(ROOT)
    assert data["historical"]["models"][1]["roc_auc"] == pytest.approx(0.8153)
    assert len(data["historical"]["resnet18_thresholds"]) == 19
