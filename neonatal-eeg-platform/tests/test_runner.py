import csv

import pytest

import run_project as rp


@pytest.fixture()
def places(tmp_path, monkeypatch):
    here, old = tmp_path / "new", tmp_path / "old project"
    (here / "backend").mkdir(parents=True)
    (here / "backend/.env.example").write_text(
        "JWT_SECRET=replace-this-with-a-long-random-secret\nMODEL_PATH=x\n")
    for folder in rp.CACHES.values():
        cache = old / "results" / folder / "stft_cache"
        cache.mkdir(parents=True)
        rows = []
        for i in range(4):
            (cache / f"{i}.pt").write_bytes(b"x")
            rows.append([i, rf"results\{folder}\stft_cache\{i}.pt"])
        with (cache / "metadata.csv").open("w", newline="") as handle:
            csv.writer(handle).writerows([["epoch_id", "cache_file"], *rows])
    (old / "results/corrected_epoch_dataset/master_epochs.csv").write_text("epoch_id\n0\n1\n2\n3\n")
    (old / "results/sumit_epochs.csv").write_text("a\n1\n")
    monkeypatch.setattr(rp, "HERE", here)
    monkeypatch.setattr(rp, "REMEMBER", here / ".original_project.txt")
    return here, old


def test_prefers_car_and_falls_back_only_when_incomplete(places):
    here, old = places
    rp.connect(rp.find_source(old))
    rp.connect(old)                                   # a second run changes nothing
    assert rp.choose_cache() == "car"
    (old / "results/corrected_epoch_dataset_car/stft_cache/2.pt").unlink()
    assert rp.choose_cache() == "none"
    (old / "results/corrected_epoch_dataset/stft_cache/2.pt").unlink()
    with pytest.raises(rp.Stop, match="1 files missing"):
        rp.choose_cache()


def test_training_order_resume_and_gate(places, monkeypatch):
    here, old = places
    before = sorted(str(p) for p in old.rglob("*"))
    calls, fail = [], {"on": "fold 2"}

    def fake(args, failure, cwd=None):
        names = {"pytest": "pytest", "scripts.check_cache": "check_cache",
                 "scripts.verify_final_model": "verify"}
        kind = names.get(args[1]) or args[2]
        if kind == "fold":
            i = args[args.index("--fold") + 1]
            kind = f"fold {i}"
            folder = here / "results/combined/resnet18_car_s42" / f"fold{i}"
            folder.mkdir(parents=True)
        calls.append(kind)
        if kind == fail["on"]:
            raise rp.Stop(failure)
        base = here / "results/combined/resnet18_car_s42"
        if kind.startswith("fold"):
            (folder / "model.pt").write_bytes(b"m")
        if kind == "final":
            (base / "final").mkdir()
            (base / "final/model.pt").write_bytes(b"m")
        if kind == "summary":
            (base / "summary.json").write_text(
                '{"model":"resnet18","nathan_ranking":{"pooled_roc_auc":0.5,"pooled_pr_auc":0.5,'
                '"mean_subject_pr_auc":0.5,"mean_subject_roc_auc":0.5},'
                '"nathan_at_validation_thresholds":{"window":{"sensitivity":0.5,"specificity":0.5,'
                '"f1":0.5},"event":{"false_alarms_per_hour":1.0}}}')

    monkeypatch.setattr(rp, "run", fake)
    monkeypatch.setattr(rp, "ensure_packages", lambda: None)
    command = ["train", "--source", str(old), "--cpu"]
    assert rp.main(command) == 1
    assert calls == ["pytest", "check_cache", "fold 0", "fold 1", "fold 2"]
    calls.clear()
    fail["on"] = "verify"
    assert rp.main(command) == 1
    assert calls == ["pytest", "check_cache", "fold 2", "fold 3", "fold 4", "summary", "final",
                     "verify"]
    assert rp.prepare_app() is None                  # an unverified model is never used
    calls.clear()
    fail["on"] = None
    assert rp.main(command) == 0
    assert calls == ["pytest", "check_cache", "summary", "verify"]
    assert rp.prepare_app() == "final"
    assert sorted(str(p) for p in old.rglob("*")) == before


def test_app_settings_are_created_once(places):
    here, _ = places
    rp.prepare_app()
    first = (here / "backend/.env").read_text()
    assert "replace-this" not in first and first.count("MODEL_PATH=") == 1
    rp.prepare_app()
    assert (here / "backend/.env").read_text() == first


def test_failed_command_is_logged(places):
    with pytest.raises(rp.Stop, match="latest.log"):
        rp.run(["-c", "print('hello'); raise SystemExit(3)"], "It failed.", cwd=places[0])
    assert "hello" in (places[0] / "logs/latest.log").read_text()


def test_comparison_reuses_finished_models_and_app_uses_the_winner(places, monkeypatch):
    here, _ = places
    scores = {"resnet18": 0.6, "cnn": 0.7, "cnn_bilstm": 0.5}
    done = []

    def fake_folds(model, reference):
        name = f"{model}_{reference}_s42"
        folder = here / "results/combined" / name / "fold0"
        folder.mkdir(parents=True)
        (folder / "config.json").write_text('{"folds_hash": "same"}')
        return name

    def fake_finish(name):
        folder = here / "results/combined" / name / "final"
        folder.mkdir()
        (folder / "model.pt").write_bytes(b"m")
        (folder / "VERIFIED.txt").write_text("ok")
        done.append(name)

    monkeypatch.setattr(rp, "prepare_training", lambda args: "car")
    monkeypatch.setattr(rp, "cross_validate", fake_folds)
    monkeypatch.setattr(rp, "finish_model", fake_finish)
    monkeypatch.setattr(rp, "read_result", lambda n: {
        "model": n, "run": n, "mean_baby_pr_auc": scores[n.removesuffix("_car_s42")]})
    assert rp.main(["compare"]) == 0
    assert done == ["cnn_car_s42"]
    fake_finish("resnet18_car_s42")                  # newer, but it did not win
    assert rp.app_model().parent.name == "cnn_car_s42"


def test_second_training_window_is_refused(places):
    with rp.only_one_training():
        with pytest.raises(rp.Stop, match="already running"):
            with rp.only_one_training():
                pass
    with rp.only_one_training():
        pass
