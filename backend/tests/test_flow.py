"""Full API workflow on a synthetic EDF: upload, analysis, viewer, CSV and PDF."""
import pytest

pytest.importorskip("fastapi")
pytest.importorskip("mne")
pytest.importorskip("torch")

from fastapi.testclient import TestClient  # noqa: E402

from scripts.make_demo_edf import synthetic_signal, write_edf  # noqa: E402


class ModelDouble:
    """Test double. The application itself never creates one."""

    def __init__(self):
        from src.pipeline.spec import InputSpec
        self.spec, self.threshold, self.version = InputSpec(), 0.5, "test-double"

    def score(self, batch):
        return (batch[:, :, 1].mean(axis=(1, 2)) > 2.5).astype(float)

    def describe(self):
        return {"version": self.version, "note": "test", "is_final": False}


@pytest.fixture()
def client(tmp_path, monkeypatch):
    from sqlalchemy import create_engine
    from app import database, main, ml_adapter
    from app.config import settings
    from app.models import User
    from app.security import hash_password
    engine = create_engine(f"sqlite:///{(tmp_path / 't.db').as_posix()}",
                           connect_args={"check_same_thread": False})
    database.SessionLocal.configure(bind=engine)
    monkeypatch.setattr(main, "engine", engine)
    monkeypatch.setattr(main, "UPLOAD_DIR", tmp_path)
    monkeypatch.setattr(settings, "report_dir", str(tmp_path / "reports"))
    monkeypatch.setattr(ml_adapter, "_model", ModelDouble())
    monkeypatch.setattr(ml_adapter, "_error", None)
    with TestClient(main.app) as c:
        with database.SessionLocal() as db:
            for name in ("one", "two"):
                db.add(User(name=name, email=f"{name}@example.com", role="doctor",
                            password_hash=hash_password("a-long-password")))
            db.commit()
        yield c
    database.SessionLocal.configure(bind=database.engine)
    engine.dispose()


def login(client, name="one"):
    r = client.post("/api/auth/login", json={"email": f"{name}@example.com",
                                             "password": "a-long-password"})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["access_token"]}


def upload(client, auth, path):
    patient = client.post("/api/patients", json={"name": "Study baby"}, headers=auth)
    assert patient.status_code == 200, patient.text
    with path.open("rb") as handle:
        return client.post("/api/eeg/upload", headers=auth, files={"file": (path.name, handle)},
                           data={"patient_id": patient.json()["id"]})


def test_edf_to_report(client, tmp_path):
    auth = login(client)
    path = tmp_path / "demo.edf"
    write_edf(path, synthetic_signal(195, 256, pauses=((120, 150),)), 256)
    r = upload(client, auth, path)
    assert r.status_code == 200, r.text
    rid = r.json()["recording"]["id"]
    assert client.get(f"/api/analysis/{rid}/export.csv", headers=auth).status_code == 409
    assert client.post(f"/api/analysis/{rid}/run", headers=auth).status_code == 202
    data = client.get(f"/api/analysis/{rid}", headers=auth).json()
    assert data["status"] == "completed", data
    assert data["result"]["summary"]["windows_total"] == 6
    assert data["result"]["summary"]["windows_unusable"] == 1
    signal = client.get(f"/api/analysis/{rid}/signal?start=30&seconds=30", headers=auth).json()
    assert len(signal["channels"]) == 9
    spec = client.get(f"/api/analysis/{rid}/spectrogram?window=1&channel=C3", headers=auth).json()
    assert len(spec["log_power"]) == 30 and len(spec["log_power"][0]) == 59
    rows = client.get(f"/api/analysis/{rid}/export.csv", headers=auth).text.strip().splitlines()
    assert len(rows) == 7
    report = client.post(f"/api/reports/generate?recording_id={rid}", headers=auth).json()
    assert client.get(report["download_url"], headers=auth).content.startswith(b"%PDF-")
    dash = client.get("/api/dashboard", headers=auth).json()
    assert dash["windows_analyzed"] == 5 and dash["total_recordings"] == 1
    assert len(client.get("/api/analyses", headers=auth).json()) == 1


def test_other_users_cannot_see_a_recording(client, tmp_path):
    path = tmp_path / "demo.edf"
    write_edf(path, synthetic_signal(60, 256), 256)
    rid = upload(client, login(client), path).json()["recording"]["id"]
    other = login(client, "two")
    for url in (f"/api/analysis/{rid}", f"/api/analysis/{rid}/signal",
                f"/api/analysis/{rid}/export.csv"):
        assert client.get(url, headers=other).status_code == 404
        assert client.get(url).status_code == 401


def test_clear_errors(client, tmp_path, monkeypatch):
    from app import ml_adapter
    auth = login(client)
    bad = tmp_path / "bad.edf"
    bad.write_bytes(b"not an edf")
    r = upload(client, auth, bad)
    assert r.status_code == 400 and r.json()["detail"]["code"] == "invalid_edf"
    good = tmp_path / "good.edf"
    write_edf(good, synthetic_signal(60, 256), 256)
    rid = upload(client, auth, good).json()["recording"]["id"]
    monkeypatch.setattr(ml_adapter, "_model", None)
    monkeypatch.setattr(ml_adapter, "_error", "No model is configured.")
    assert client.post(f"/api/analysis/{rid}/run", headers=auth).status_code == 503
