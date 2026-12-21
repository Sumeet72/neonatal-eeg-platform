"""Classification accuracy of the three models on held-out Nathan babies.

Reads the saved test predictions of the five folds. Nothing is retrained, and
each fold keeps the threshold that was chosen on its own validation babies.
"""
import json
import sys
from pathlib import Path

import pandas as pd

from src.evaluation.combined_metrics import event_metrics, window_metrics

HERE = Path(__file__).resolve().parent
MODELS = {"resnet18": "ResNet-18", "cnn": "CNN", "cnn_bilstm": "CNN-BiLSTM"}
OUTPUT = Path("results/combined_model_comparison/classification_accuracy_comparison.csv")
KEY = ["fold", "epoch_id", "subject_id", "recording", "start_second", "label"]
SAME = ("table_hash", "folds_hash", "reference", "epochs", "patience", "seed", "split_seed")


def stop(message):
    raise SystemExit(f"\nSTOPPED: {message}")


def find_runs(root):
    """The input version (car or none) for which all three models are finished."""
    missing = {}
    for reference in ("car", "none"):
        runs = {m: root / "results/combined" / f"{m}_{reference}_s42" for m in MODELS}
        gaps = [f"{MODELS[m]} fold {i + 1}" for m, p in runs.items() for i in range(5)
                if not all((p / f"fold{i}" / f).is_file()
                           for f in ("test_predictions.csv", "config.json", "model.pt"))]
        if not gaps:
            return runs
        missing[reference] = gaps
    fewest = min(missing.values(), key=len)
    stop("training is not finished. Still missing: " + ", ".join(fewest)
         + ".\nChoose 4 in the START menu to finish it, then choose 2 again.")


def load(run):
    parts, configs = [], []
    for i in range(5):
        parts.append(pd.read_csv(run / f"fold{i}/test_predictions.csv").assign(fold=i))
        configs.append(json.loads((run / f"fold{i}/config.json").read_text(encoding="utf-8")))
    rows = pd.concat(parts, ignore_index=True)
    rows = rows[rows["dataset"] == "nathan"].sort_values("epoch_id").reset_index(drop=True)
    protocol = {tuple(str(c[k]) for k in SAME) for c in configs}
    if len(protocol) != 1:
        stop(f"the folds of {run.name} were trained with different settings.")
    if rows["epoch_id"].duplicated().any() or not set(rows["label"]) <= {0, 1}:
        stop(f"{run.name} has repeated or unlabelled Nathan windows.")
    if rows.groupby("subject_id")["fold"].nunique().max() != 1:
        stop(f"a baby was tested in more than one fold of {run.name}.")
    return rows, protocol.pop()


def measure(name, rows):
    decision = (rows["probability"] >= rows["threshold"]).astype(float)
    at = window_metrics(rows["label"], decision, 0.5)
    rank = window_metrics(rows["label"], rows["probability"], 0.5)
    event = event_metrics(rows.assign(probability=decision), 0.5)
    total = at["tp"] + at["tn"] + at["fp"] + at["fn"]

    def percent(value):
        return None if value is None else 100 * value
    return {"Model": name, "TP": at["tp"], "TN": at["tn"], "FP": at["fp"], "FN": at["fn"],
            "Accuracy (%)": (at["tp"] + at["tn"]) / total * 100,
            "Precision (%)": percent(at["precision"]),
            "Sensitivity/Recall (%)": percent(at["sensitivity"]),
            "Specificity (%)": percent(at["specificity"]), "F1-score (%)": percent(at["f1"]),
            "ROC-AUC": rank["roc_auc"], "PR-AUC": rank["pr_auc"],
            "False alarms per hour": event["false_alarms_per_hour"]}


def main(root=HERE):
    runs = find_runs(root)
    loaded = {m: load(p) for m, p in runs.items()}
    first, protocol = loaded["resnet18"]
    for model, (rows, settings) in loaded.items():
        if settings != protocol or not rows[KEY].equals(first[KEY]):
            stop(f"{MODELS[model]} was not tested on exactly the same babies and windows.")
    table = pd.DataFrame([measure(MODELS[m], rows) for m, (rows, _) in loaded.items()])
    output = root / OUTPUT
    output.parent.mkdir(parents=True, exist_ok=True)
    table.to_csv(output, index=False)

    babies, windows = first["subject_id"].nunique(), len(first)
    print(f"\nHELD-OUT NATHAN TEST RESULTS: {babies} babies, {windows:,} windows, 5 folds")
    print("Same babies, windows, folds and settings for every model: CONFIRMED\n")
    shown = table.set_index("Model").T.astype(object)
    for row in shown.index:
        digits = 3 if row in ("ROC-AUC", "PR-AUC") else 2
        shown.loc[row] = [f"{int(v):,}" if row in ("TP", "TN", "FP", "FN")
                          else "-" if pd.isna(v) else f"{v:.{digits}f}" for v in shown.loc[row]]
    shown.columns.name = None
    print(shown.to_string())
    always_no = 100 * (first["label"] == 0).mean()
    print(f"\nFor comparison: always answering 'no seizure' gives {always_no:.2f}% accuracy\n"
          "and finds no seizures, so read accuracy together with sensitivity and ROC-AUC.")
    print(f"\nSaved: {output}")
    return table


if __name__ == "__main__":
    sys.exit(0 if main() is not None else 1)
