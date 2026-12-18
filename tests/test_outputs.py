import importlib.util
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
    pytest.importorskip("reportlab")
    spec = importlib.util.spec_from_file_location("reports", ROOT / "backend/app/reports.py")
    reports = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(reports)
    write_edf(tmp_path / "d.edf", synthetic_signal(195, 256, pauses=((120, 150),)), 256)
    result = analyze_recording(PlainReader(tmp_path / "d.edf"),
                               lambda b: np.linspace(0.1, 0.9, len(b)), InputSpec(), 0.5,
                               stft=numpy_stft)
    result.update(model={"version": "demo", "note": "demo"}, analyzed_at="2026-01-01T00:00:00")
    json.dumps(result, allow_nan=False)
    reports.make_report(tmp_path / "r.pdf", "NB-1", "<b>a&b.edf", 256.0, 195, result, "Dr <i>X")
    assert (tmp_path / "r.pdf").read_bytes().startswith(b"%PDF-")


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
