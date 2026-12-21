import json

import numpy as np
import pandas as pd
import pytest

import show_accuracy as sa


@pytest.fixture()
def root(tmp_path):
    for k, model in enumerate(sa.MODELS):
        rng = np.random.default_rng(k)
        for fold in range(5):
            folder = tmp_path / "results/combined" / f"{model}_car_s42" / f"fold{fold}"
            folder.mkdir(parents=True)
            frame = pd.DataFrame({"epoch_id": np.arange(40) + 100 * fold, "dataset": "nathan",
                                  "subject_id": [f"N{fold}{i // 20}" for i in range(40)],
                                  "start_second": np.tile(np.arange(20) * 15, 2),
                                  "label": (np.arange(40) % 20 < 4).astype(int),
                                  "probability": rng.random(40), "threshold": 0.3 + 0.1 * fold})
            frame["recording"] = frame["subject_id"]
            sumit = frame.head(3).assign(dataset="sumit", epoch_id=[9001, 9002, 9003], label=-1)
            pd.concat([frame, sumit]).to_csv(folder / "test_predictions.csv", index=False)
            (folder / "config.json").write_text(json.dumps({k: 1 for k in sa.SAME}))
            (folder / "model.pt").write_bytes(b"m")
    return tmp_path


def test_counts_and_formula_use_each_folds_saved_threshold(root):
    table = sa.main(root)
    saved = pd.read_csv(root / sa.OUTPUT)
    assert list(saved["Model"]) == ["ResNet-18", "CNN", "CNN-BiLSTM"]
    d = pd.concat([pd.read_csv(p) for p in sorted(
        (root / "results/combined/cnn_car_s42").glob("fold*/test_predictions.csv"))])
    d = d[d["dataset"] == "nathan"]
    p, y = d["probability"] >= d["threshold"], d["label"] == 1
    row = table.iloc[1]
    assert (row["TP"], row["TN"], row["FP"], row["FN"]) == (
        (p & y).sum(), (~p & ~y).sum(), (p & ~y).sum(), (~p & y).sum())
    assert row[["TP", "TN", "FP", "FN"]].sum() == 200
    assert row["Accuracy (%)"] == pytest.approx(100 * (p == y).mean())


def test_refuses_different_windows_or_unfinished_training(root):
    path = root / "results/combined/cnn_car_s42/fold0/test_predictions.csv"
    original = path.read_text()
    frame = pd.read_csv(path)
    frame.iloc[1:].to_csv(path, index=False)
    with pytest.raises(SystemExit, match="same babies"):
        sa.main(root)
    path.write_text(original)
    (root / "results/combined/cnn_bilstm_car_s42/fold3/model.pt").unlink()
    with pytest.raises(SystemExit, match="CNN-BiLSTM fold 4"):
        sa.main(root)
