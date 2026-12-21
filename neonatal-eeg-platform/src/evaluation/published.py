"""Collect saved evaluation results for the Model Performance page."""
import csv
import json
from pathlib import Path


def _number(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return value


def _rows(path):
    if not path.exists():
        return []
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return [{k: _number(v) for k, v in row.items()} for row in csv.DictReader(handle)]


def load_performance(root):
    root = Path(root)
    runs = []
    for path in sorted((root / "results/combined").glob("*/summary.json")):
        record = path.parent / "final/training_record.json"
        run = json.loads(path.read_text(encoding="utf-8"))
        run["subject_results"] = _rows(path.parent / "subjects.csv")
        run["final_fit"] = None
        if record.exists():
            data = json.loads(record.read_text(encoding="utf-8"))
            run["final_fit"] = {k: data[k] for k in
                                ("expected", "ledger", "failed_requirements", "threshold")}
        runs.append(run)
    return {"combined_runs": runs, "historical": {
        "models": _rows(root / "docs/model_comparison.csv"),
        "resnet18_thresholds": _rows(root / "results/final_graphs/threshold_metrics.csv"),
        "note": "Older 132-subject LOSO results. Nathan supplied 26,735 of the 26,904 windows. "
                "The Sumit window labels were not valid in this experiment, so these are a "
                "reference and not the final model's performance."}}
