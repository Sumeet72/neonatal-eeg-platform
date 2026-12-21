import copy
import json

import numpy as np
import pandas as pd
import pytest

from scripts.verify_final_model import verify
from src.data.combined_table import build_table, table_hash
from src.data.splits import make_folds, split_table
from src.evaluation.combined_metrics import best_f1_threshold, evaluate, event_metrics
from src.training.ledger import (ContributionLedger, check_evidence, digest,
                                 expected_contribution)


def frames(windows=12):
    """Same shape as the real data: 79 + 53 subjects, positives ID08 x1 and ID21 x2."""
    rng, rows, sumit = np.random.default_rng(0), [], []
    for s in range(1, 80):
        for w in range(windows):
            rows.append(["nathan", f"N{s:03d}", rf"C:\data\eeg{s}.edf", w * 15,
                         int(s % 2 == 0 and w < 1 + s % 5)])
    for b in range(1, 54):
        for e in (1, 2):
            pos = (b, e) in {(8, 1), (21, 1), (21, 2)}
            path = rf"C:\data\ID{b:02d}_epoch{e}.edf"
            sumit.append([path, int(pos)])
            rows += [["sumit", f"ID{b:02d}", path, w * 30, -1 if pos else 0]
                     for w in range(windows)]
    m = pd.DataFrame(rows, columns=["dataset", "subject_id", "edf_path", "start_second", "label"])
    m.insert(0, "epoch_id", rng.permutation(len(m)))
    cache = m[["epoch_id", "label"]].assign(cache_file="x.pt")
    return cache, m, pd.DataFrame(sumit, columns=["edf_path", "label"])


@pytest.fixture(scope="module")
def table():
    return build_table(*frames())


def test_unknown_labels_survive_and_wrong_ones_are_refused(table):
    assert set(table.loc[table["recording_positive"], "label"]) == {-1}
    for bad in (0, 1):
        cache, manifest, sumit = frames()
        for f in (cache, manifest):
            f.loc[manifest["label"] == -1, "label"] = bad
        with pytest.raises(ValueError):
            build_table(cache, manifest, sumit)


def test_folds_have_no_leakage_and_keep_a_positive_bag(table):
    for seed in range(20):
        folds = make_folds(table, seed=seed)
        tested = []
        for i in range(5):
            train, val, test = split_table(table, folds, i)
            assert len(train) + len(val) + len(test) == len(table)
            assert train.loc[train["recording_positive"], "recording"].nunique() >= 1
            assert set(val["dataset"]) == set(test["dataset"]) == {"nathan", "sumit"}
            tested += test["epoch_id"].tolist()
        assert sorted(tested) == sorted(table["epoch_id"])
    assert make_folds(table, seed=3) == make_folds(table, seed=3)


def full_ledger(table):
    ledger = ContributionLedger()
    nathan = table[table["dataset"] == "nathan"].to_dict("records")
    sumit = table[table["dataset"] == "sumit"]
    ledger.window_batch("nathan_windows", nathan, 0.5, 1.0)
    ledger.window_batch("sumit_negative_windows",
                        sumit[~sumit["recording_positive"]].to_dict("records"), 0.2, 0.5)
    for _, bag in sumit[sumit["recording_positive"]].groupby("recording"):
        ledger.bag(bag.to_dict("records"), True, 0.7, 0.1)
    return ledger


def test_ledger_blocks_unknown_windows_and_mixed_datasets(table):
    unknown = table[table["label"] == -1].head(3).to_dict("records")
    nathan = table[table["dataset"] == "nathan"].head(3).to_dict("records")
    ledger = ContributionLedger()
    for rows in (unknown, nathan):
        with pytest.raises(RuntimeError):
            ledger.window_batch("sumit_negative_windows", rows, 0.1)
    with pytest.raises(RuntimeError):
        ledger.bag(nathan, True, 0.1, 1.0)


def test_evidence_fails_for_every_missing_contribution(table):
    expected = expected_contribution(table)
    assert list(expected["positive_bags"]) == ["ID08_epoch1", "ID21_epoch1", "ID21_epoch2"]
    good = full_ledger(table).summary()
    assert check_evidence(good, expected) == []
    changes = [lambda l: l["components"]["nathan_windows"].update(unique_windows=5),
               lambda l: l["components"]["sumit_negative_windows"].update(unique_windows=0),
               lambda l: l["components"]["sumit_negative_windows"].update(mean_grad_norm=0.0),
               lambda l: l["positive_bags"].pop("ID08_epoch1"),
               lambda l: l["positive_bags"]["ID21_epoch1"].update(mean_grad_norm=0.0),
               lambda l: l.update(unknown_labels_in_window_losses=1)]
    for change in changes:
        bad = copy.deepcopy(good)
        change(bad)
        assert check_evidence(bad, expected), "a missing contribution was not noticed"


def test_verifier_ties_checkpoint_to_record(table):
    ledger = full_ledger(table).summary()
    record = {"expected": expected_contribution(table), "ledger": ledger,
              "table_hash": table_hash(table)}
    good = {"record_hash": digest(record), "role": "final", "ledger_json": json.dumps(ledger)}
    assert verify(record, good, expected_contribution(table), table_hash(table)) == []
    assert verify(record, {**good, "record_hash": "other"})
    assert verify(record, {**good, "role": "fold"})
    assert verify(record, good, table_hash_now="changed")


def test_threshold_is_the_best_f1():
    rng = np.random.default_rng(1)
    y = rng.integers(0, 2, 300)
    p = np.round(np.clip(y * 0.3 + rng.random(300) * 0.7, 0, 1), 2)
    chosen = best_f1_threshold(y, p)

    def f1(t):
        pred = p >= t
        return 2 * (pred & (y == 1)).sum() / (pred.sum() + y.sum())
    assert f1(chosen) == pytest.approx(max(f1(t) for t in np.unique(p)))


def test_event_metrics_by_hand():
    rows = pd.DataFrame({"recording": "a", "subject_id": "a", "start_second": np.arange(8) * 15,
                         "label": [0, 1, 1, 0, 0, 0, 0, 0],
                         "probability": [0, .9, 0, 0, 0, 0, .9, 0]})
    out = event_metrics(rows, 0.5)
    assert out["seizure_events"] == out["events_detected"] == out["false_alarms"] == 1
    assert out["hours"] == pytest.approx(135 / 3600)
    assert evaluate(rows, 0.5, bootstrap=20)["window"]["tp"] == 1


def test_combined_training_uses_both_datasets(tmp_path):
    """Runs the real training loop on tiny synthetic tensors."""
    torch = pytest.importorskip("torch")
    from src.models.cnn import EEGCNN
    from src.pipeline.spec import FULL_SHAPE, InputSpec
    from src.training.combined import train_combined
    small = build_table(*frames(windows=3))
    keep = [f"N{i:03d}" for i in range(1, 9)] + ["ID01", "ID02", "ID08", "ID21"]
    small = small[small["subject_id"].isin(keep)].reset_index(drop=True)
    for i in small.index:
        x = torch.randn(FULL_SHAPE) + 2.0 * (small.at[i, "label"] == 1)
        path = tmp_path / f"{i}.pt"
        torch.save(x, path)
        small.at[i, "cache_file"] = str(path)
    model = EEGCNN()
    before = {k: v.clone() for k, v in model.state_dict().items()}
    history, ledger, best = train_combined(
        model, small, InputSpec(), torch.device("cpu"), epochs=3, seed=0,
        config={"batch_nathan": 4, "batch_sumit": 4, "bag_every": 1, "bag_top_k": 2},
        validation=small[small["dataset"] == "nathan"])
    assert len(history) == 3 and 2 <= best <= 3    # epoch 1 has no MIL yet
    assert {b: v["updates"] > 0 for b, v in ledger["positive_bags"].items()} == {
        "ID08_epoch1": True, "ID21_epoch1": True, "ID21_epoch2": True}
    _, full, _ = train_combined(EEGCNN(), small, InputSpec(), torch.device("cpu"), 3, 0,
                                {"batch_nathan": 4, "batch_sumit": 4, "bag_every": 1})
    assert check_evidence(full, expected_contribution(small)) == []
    assert any(not torch.equal(before[k], v) for k, v in model.state_dict().items())


def test_checkpoint_round_trip(tmp_path):
    torch = pytest.importorskip("torch")
    from src.models.cnn import EEGCNN
    from src.pipeline.model_store import COMBINED_FORMAT, LoadedModel
    from src.pipeline.spec import InputSpec
    torch.save({"format": COMBINED_FORMAT, "architecture": "cnn", "role": "fold",
                "input_spec": InputSpec().to_dict(), "threshold": 0.3,
                "model_state_dict": EEGCNN().state_dict()}, tmp_path / "m.pt")
    model = LoadedModel(tmp_path / "m.pt", "cpu")
    p = model.score(np.zeros((2, 9, 30, 59), dtype=np.float32))
    assert p.shape == (2,) and model.threshold == 0.3 and not model.describe()["is_final"]


@pytest.mark.parametrize("name", ["resnet18", "cnn", "cnn_bilstm", "transformer"])
def test_every_model_accepts_the_new_input(name):
    torch = pytest.importorskip("torch")
    from src.pipeline.model_store import build_model
    from src.pipeline.spec import InputSpec
    assert build_model(name, InputSpec())(torch.randn(2, 9, 30, 59)).shape == (2, 2)
