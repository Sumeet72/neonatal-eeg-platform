"""Combined Nathan + Sumit training. Never overwrites an existing run.

1. One cross-validation fold (repeat for folds 0-4):
     python -m scripts.train_combined fold --model resnet18 --fold 0 --name resnet18_s42
2. Summary over the finished folds:
     python -m scripts.train_combined summary --name resnet18_s42
3. Final fit on all data, after choosing a setup from the summaries:
     python -m scripts.train_combined final --name resnet18_s42
"""
import argparse
import json
import platform
import subprocess
from pathlib import Path

import numpy as np
import pandas as pd

from src.data.combined_table import load_table, table_hash
from src.data.splits import make_folds, split_table
from src.evaluation.combined_metrics import best_f1_threshold, evaluate, subject_table
from src.pipeline.spec import InputSpec
from src.training.ledger import check_evidence, digest, expected_contribution

ROOT = Path("results/combined")
K = 5


def git_state():
    def run(*a):
        return subprocess.run(["git", *a], capture_output=True, text=True).stdout.strip()
    return {"commit": run("rev-parse", "HEAD"),
            "uncommitted_changes": bool(run("status", "--porcelain", "--untracked-files=no"))}


def versions():
    import sklearn
    import torch
    return {"python": platform.python_version(), "torch": torch.__version__,
            "cuda": torch.version.cuda, "numpy": np.__version__, "sklearn": sklearn.__version__}


def write(path, data):
    path.write_text(json.dumps(data, indent=2), encoding="utf-8")


def new_dir(path):
    if path.exists():
        raise SystemExit(f"{path} already exists. Choose another --name; runs are never replaced.")
    path.mkdir(parents=True)
    return path


def save_checkpoint(path, model, args, spec, role, threshold, extra):
    import torch
    from src.pipeline.model_store import COMBINED_FORMAT
    torch.save({"format": COMBINED_FORMAT, "architecture": args["model"], "role": role,
                "input_spec": spec.to_dict(), "threshold": float(threshold),
                "model_state_dict": {k: v.cpu() for k, v in model.state_dict().items()},
                **extra}, path)


def sumit_report(rows, threshold):
    """Non-seizure Sumit can be counted. Positive recordings are only listed."""
    negative = rows[~rows["recording_positive"]]
    positive = rows[rows["recording_positive"]]
    flagged = negative["probability"] >= threshold
    return {"negative_recordings": int(negative["recording"].nunique()),
            "negative_windows": len(negative), "false_positive_windows": int(flagged.sum()),
            "window_specificity": float(1 - flagged.mean()) if len(negative) else None,
            "positive_recordings": [
                {"recording": r, "max_probability": float(g["probability"].max()),
                 "windows_above_threshold": int((g["probability"] >= threshold).sum()),
                 "windows": len(g)} for r, g in positive.groupby("recording")],
            "note": "Seizure sensitivity is not estimated: three recordings from two babies, "
                    "with no window-level annotations."}


def run_fold(a):
    import torch
    from src.pipeline.model_store import build_model
    from src.training.combined import predict_frame, seed_everything, train_combined
    spec = InputSpec(a.reference)
    table = load_table(a.reference)
    folds = make_folds(table, K, a.split_seed)
    train, val, test = split_table(table, folds, a.fold, K)
    out = new_dir(ROOT / a.name / f"fold{a.fold}")
    config = {**vars(a), "table_hash": table_hash(table), "folds_hash": digest(folds),
              "git": git_state(), "versions": versions(),
              "expected_contribution": expected_contribution(train)}
    write(out / "config.json", config)
    write(out / "folds.json", folds)
    seed_everything(a.seed)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print("Device:", device, "| train:", json.dumps(config["expected_contribution"]))
    model = build_model(a.model, spec, pretrained=a.model == "resnet18").to(device)
    nathan_val = val[val["dataset"] == "nathan"]
    history, ledger, best = train_combined(model, train, spec, device, a.epochs, a.seed,
                                           validation=nathan_val, patience=a.patience)
    val_rows = predict_frame(model, val, spec, device)
    nv = val_rows[val_rows["dataset"] == "nathan"]
    threshold = best_f1_threshold(nv["label"], nv["probability"])   # validation subjects only
    test_rows = predict_frame(model, test, spec, device)
    nt = test_rows[test_rows["dataset"] == "nathan"]
    val_rows.assign(threshold=threshold).to_csv(out / "validation_predictions.csv", index=False)
    test_rows.assign(threshold=threshold).to_csv(out / "test_predictions.csv", index=False)
    pd.DataFrame(history).to_csv(out / "history.csv", index=False)
    write(out / "ledger.json", ledger)
    write(out / "metrics.json", {
        "fold": a.fold, "best_epoch": best, "nathan": evaluate(nt, threshold),
        "sumit": sumit_report(test_rows[test_rows["dataset"] == "sumit"], threshold)})
    save_checkpoint(out / "model.pt", model, vars(a), spec, "fold", threshold,
                    {"ledger_json": json.dumps(ledger)})
    print("Saved:", out)


def finished_folds(name):
    runs = [ROOT / name / f"fold{i}" for i in range(K)]
    missing = [p.name for p in runs if not (p / "metrics.json").exists()]
    if missing:
        raise SystemExit("Finish these folds first: " + ", ".join(missing))
    configs = [json.loads((p / "config.json").read_text(encoding="utf-8")) for p in runs]
    same = ("model", "reference", "epochs", "seed", "split_seed", "table_hash", "folds_hash")
    for key in same:
        if len({str(c[key]) for c in configs}) != 1:
            raise SystemExit(f"The folds of {name} differ in {key}; they cannot be combined.")
    rows = pd.concat([pd.read_csv(p / "test_predictions.csv") for p in runs], ignore_index=True)
    if rows["epoch_id"].duplicated().any():
        raise SystemExit("A window was tested in more than one fold.")
    best = [json.loads((p / "metrics.json").read_text(encoding="utf-8"))["best_epoch"]
            for p in runs]
    return rows, configs[0], best


def run_summary(a):
    rows, config, best = finished_folds(a.name)
    rows["predicted"] = (rows["probability"] >= rows["threshold"]).astype(int)
    nathan = rows[rows["dataset"] == "nathan"]
    # Decisions use each fold's own validation threshold, so compare at 0.5 on 0/1 decisions.
    decided = nathan.assign(probability=nathan["predicted"].astype(float))
    result = {"name": a.name, "model": config["model"], "reference": config["reference"],
              "seed": config["seed"], "best_epochs": best,
              "nathan_ranking": {k: v for k, v in evaluate(nathan, 0.5).items()
                                 if "auc" in k},
              "nathan_at_validation_thresholds": {
                  k: v for k, v in evaluate(decided, 0.5, bootstrap=0).items()
                  if k in ("window", "event", "subjects")}}
    for key in ("roc_auc", "pr_auc"):
        result["nathan_at_validation_thresholds"]["window"].pop(key)
        result["nathan_ranking"][f"pooled_{key}"] = evaluate(nathan, 0.5, bootstrap=0)["window"][key]
    sumit = rows[rows["dataset"] == "sumit"]
    result["sumit"] = sumit_report(sumit.assign(probability=sumit["predicted"].astype(float)), 0.5)
    for item in result["sumit"]["positive_recordings"]:
        item["max_probability"] = float(
            sumit.loc[sumit["recording"] == item["recording"], "probability"].max())
    write(ROOT / a.name / "summary.json", result)
    pd.DataFrame(subject_table(nathan, 0.5)).to_csv(ROOT / a.name / "subjects.csv", index=False)
    rows.to_csv(ROOT / a.name / "out_of_fold_predictions.csv", index=False)
    print(json.dumps(result, indent=2))


def run_final(a):
    import torch
    from src.pipeline.model_store import build_model
    from src.training.combined import DEFAULTS, seed_everything, train_combined
    rows, config, best = finished_folds(a.name)
    nathan = rows[rows["dataset"] == "nathan"]
    threshold = best_f1_threshold(nathan["label"], nathan["probability"])  # out-of-fold only
    spec = InputSpec(config["reference"])
    table = load_table(config["reference"])
    if table_hash(table) != config["table_hash"]:
        raise SystemExit("The data changed since cross-validation. Run the folds again.")
    expected = expected_contribution(table)
    steps = -(-expected["nathan_windows"] // DEFAULTS["batch_nathan"])
    cover = -(-expected["sumit_negative_windows"] // (DEFAULTS["batch_sumit"] * steps))  # every Sumit window seen
    epochs = max(int(round(np.median(best))), cover, 2)             # bags start in epoch 2
    out = new_dir(ROOT / a.name / "final")
    seed_everything(config["seed"])
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = build_model(config["model"], spec, pretrained=config["model"] == "resnet18").to(device)
    print(f"Final fit: {epochs} epochs on {json.dumps(expected)}")
    history, ledger, _ = train_combined(model, table, spec, device, epochs, config["seed"])
    failed = check_evidence(ledger, expected)
    git = git_state()
    record = {"expected": expected, "ledger": ledger, "failed_requirements": failed,
              "epochs": epochs, "threshold": threshold, "table_hash": table_hash(table),
              "git": git, "versions": versions(), "cross_validation": config,
              "threshold_source": "maximum F1 on out-of-fold Nathan predictions"}
    pd.DataFrame(history).to_csv(out / "history.csv", index=False)
    write(out / "training_record.json", record)
    save_checkpoint(out / "model.pt", model, config, spec, "final", threshold,
                    {"evidence_ok": not failed, "record_hash": digest(record),
                     "ledger_json": json.dumps(ledger)})
    print("Saved:", out, "\nBoth-dataset evidence:", "PASSED" if not failed else failed)


def main():
    p = argparse.ArgumentParser(description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="command", required=True)
    f = sub.add_parser("fold")
    f.add_argument("--model", choices=["resnet18", "cnn", "cnn_bilstm", "transformer"], required=True)
    f.add_argument("--fold", type=int, choices=range(K), required=True)
    f.add_argument("--reference", choices=["car", "none"], default="car")
    f.add_argument("--epochs", type=int, default=10)
    f.add_argument("--patience", type=int, default=3)
    f.add_argument("--seed", type=int, default=42)
    f.add_argument("--split-seed", type=int, default=42)
    for command in (f, sub.add_parser("summary"), sub.add_parser("final")):
        command.add_argument("--name", required=True)
    a = p.parse_args()
    {"fold": run_fold, "summary": run_summary, "final": run_final}[a.command](a)


if __name__ == "__main__":
    main()
