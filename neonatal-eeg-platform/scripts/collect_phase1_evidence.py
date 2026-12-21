"""Read-only evidence collector for the Phase 1 audit.

Run from the repository root:
    python scripts/collect_phase1_evidence.py

It opens existing files for reading only. It never trains, deletes, or edits
anything. It writes one new file in the repository root, phase1_evidence.zip, holding:
  - summary.json: versions, dataset counts, checks, recomputed metrics
  - copies of the small CSV/JSON files under results/ (up to 15 MB each)
No EEG signal, spectrogram tensor, or model weight is copied.
"""
import json
import platform
import sys
import zipfile
from importlib import metadata as pkg
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path.cwd()
RES = ROOT / "results"
OUT = ROOT / "phase1_evidence.zip"
MAX_BYTES = 15 * 1024 * 1024
CACHES = ["stft_cache", "corrected_epoch_dataset/stft_cache",
          "corrected_epoch_dataset_car/stft_cache"]
S = {"errors": []}


def step(name):
    """Record a failure and carry on, so one missing file does not stop the rest."""
    def wrap(fn):
        try:
            S[name] = fn()
        except Exception as exc:  # reported, not hidden
            S["errors"].append(f"{name}: {exc!r}")
        return fn
    return wrap


def scores(y, p, pred):
    from sklearn.metrics import average_precision_score, roc_auc_score
    y, p, pred = (np.asarray(v) for v in (y, p, pred))
    out = {"n": int(len(y)), "tp": int(((y == 1) & (pred == 1)).sum()),
           "fp": int(((y == 0) & (pred == 1)).sum()),
           "fn": int(((y == 1) & (pred == 0)).sum()),
           "tn": int(((y == 0) & (pred == 0)).sum())}
    if len(np.unique(y)) == 2:
        out["roc_auc"] = float(roc_auc_score(y, p))
        out["pr_auc"] = float(average_precision_score(y, p))
        out["prevalence"] = float(np.mean(y))
    return out


@step("environment")
def _():
    names = ["torch", "torchvision", "numpy", "scipy", "pandas", "scikit-learn",
             "mne", "xgboost", "lightgbm", "fastapi", "sqlalchemy"]
    vers = {}
    for n in names:
        try:
            vers[n] = pkg.version(n)
        except pkg.PackageNotFoundError:
            vers[n] = None
    env = {"python": sys.version, "executable": sys.executable,
           "platform": platform.platform(), "packages": vers}
    try:
        import torch
        env["cuda"] = torch.cuda.is_available()
        if env["cuda"]:
            prop = torch.cuda.get_device_properties(0)
            env["gpu"] = [prop.name, round(prop.total_memory / 2**30, 2)]
    except ImportError:
        pass
    return env


@step("root_listing")
def _():
    return sorted(p.name + ("/" if p.is_dir() else "") for p in ROOT.iterdir())


@step("checkpoints")
def _():
    return [{"path": str(p.relative_to(ROOT)), "mb": round(p.stat().st_size / 2**20, 2),
             "modified": pd.Timestamp(p.stat().st_mtime, unit="s").isoformat()}
            for ext in ("*.pt", "*.pth", "*.ckpt", "*.pkl", "*.joblib", "*.json", "*.ubj")
            for p in RES.rglob(ext)
            if "stft_cache" not in p.parts and not (ext == "*.json" and p.stat().st_size < 200_000)]


@step("manifest")
def _():
    m = pd.read_csv(RES / "corrected_epoch_dataset/master_epochs.csv")
    m["dataset"] = m["dataset"].str.lower()
    n = m[m.dataset == "nathan"]
    per = n.groupby("subject_id").label.agg(["size", "sum"])
    steps = n.sort_values(["subject_id", "start_second"]).groupby("subject_id").start_second.diff()
    return {
        "rows": len(m),
        "dataset_by_label": {f"{a}|{b}": int(v) for (a, b), v in
                             m.groupby(["dataset", "label"]).size().items()},
        "subjects": m.groupby("dataset").subject_id.nunique().to_dict(),
        "subjects_in_both_datasets": sorted(
            set(n.subject_id.astype(str)) & set(m[m.dataset == "sumit"].subject_id.astype(str))),
        "nathan_subjects_with_seizure_windows": int((per["sum"] > 0).sum()),
        "nathan_seizure_share_top5_subjects": float(
            per["sum"].nlargest(5).sum() / max(per["sum"].sum(), 1)),
        "nathan_per_subject": {str(k): [int(a), int(b)] for k, (a, b) in
                               zip(per.index, per.to_numpy())},
        "nathan_stride_seconds": steps.value_counts().head(4).to_dict(),
        "overlapping_windows": int((steps < 30).sum()),
    }


@step("sumit_table")
def _():
    t = pd.read_csv(RES / "sumit_epochs.csv")
    per_baby = t.drop_duplicates("baby_ID")
    return {
        "recordings": len(t), "babies": int(t.baby_ID.nunique()),
        "positives": t.loc[t.label == 1, ["file_ID", "baby_ID", "sampling_freq", "grade"]]
                      .astype(str).to_dict("records"),
        "babies_by_sampling_freq": per_baby.sampling_freq.astype(str).value_counts().to_dict(),
        "recordings_by_reference": t.reference.astype(str).value_counts().to_dict(),
        "recordings_by_grade": t.grade.astype(str).value_counts().to_dict(),
    }


@step("caches")
def _():
    man = pd.read_csv(RES / "corrected_epoch_dataset/master_epochs.csv").set_index("epoch_id")
    out = {}
    for name in CACHES:
        f = RES / name / "metadata.csv"
        if not f.exists():
            out[name] = "absent"
            continue
        d = pd.read_csv(f)
        paths = [Path(str(v).replace("\\", "/")) for v in d.cache_file]
        shared = d[d.epoch_id.isin(man.index)]
        info = {"rows": len(d), "missing_tensors": sum(not (ROOT / p).exists() for p in paths),
                "duplicate_ids": int(d.epoch_id.duplicated().sum()),
                "ids_not_in_corrected_manifest": int((~d.epoch_id.isin(man.index)).sum()),
                "manifest_ids_not_cached": int((~man.index.isin(d.epoch_id)).sum()),
                "labels_disagreeing": int(
                    (shared.label.to_numpy() != man.label.loc[shared.epoch_id].to_numpy()).sum()),
                "by_dataset_label": {f"{a}|{b}": int(v) for (a, b), v in
                                     d.groupby(["dataset", "label"]).size().items()}}
        try:
            import torch
            pick = d.groupby("dataset", group_keys=False).sample(
                n=100, random_state=0, replace=True).drop_duplicates("epoch_id")
            stats = []
            for r in pick.itertuples():
                p = ROOT / str(r.cache_file).replace("\\", "/")
                if not p.exists():
                    continue
                x = torch.load(p, map_location="cpu", weights_only=True).float().numpy()
                stats.append([r.dataset, x.shape == (9, 129, 59), bool(np.isfinite(x).all()),
                              float((x < 0).mean()), float((x[:, 1:31] < 0).mean()),
                              float(x[:, 1:31].mean()), float(x[:, 106:].mean()),
                              float(np.abs(x[2] - x[3]).mean())])
            q = pd.DataFrame(stats, columns=["dataset", "shape_ok", "finite", "frac_negative",
                                             "frac_negative_1_30Hz", "mean_1_30Hz",
                                             "mean_above_105Hz", "c3_c4_abs_diff"])
            info["tensor_sample"] = {k: v.drop(columns="dataset").astype(float).describe()
                                     .loc[["count", "mean", "min", "max"]].to_dict()
                                     for k, v in q.groupby("dataset")}
        except ImportError:
            info["tensor_sample"] = "torch not importable"
        out[name] = info
    return out


@step("recomputed_metrics")
def _():
    out, frames = {}, {}
    for f in RES.rglob("*.csv"):
        if "stft_cache" in f.parts or "predictions" not in str(f.relative_to(RES)).lower():
            continue
        d = pd.read_csv(f)
        d = d.rename(columns={"y_true": "true_label", "probability": "seizure_probability",
                              "prediction": "predicted_label"})
        if {"true_label", "seizure_probability", "predicted_label", "subject_id"} <= set(d):
            key = str(f.parent.relative_to(RES)) if f.name.lower() != "predictions.csv" \
                and "all_loso" not in f.name.lower() else str(f.relative_to(RES))
            frames.setdefault(key, []).append(d)
    for key, parts in frames.items():
        d = pd.concat(parts, ignore_index=True)
        d = d[d.true_label.isin([0, 1])]
        if d.empty:
            continue
        is_n = d.subject_id.astype(str).str.match(r"^N\d+")
        res = {"subjects": int(d.subject_id.nunique()),
               "duplicate_epoch_rows": int(d.duplicated(["subject_id", "epoch_id"]).sum())
               if "epoch_id" in d else None,
               "pooled_all": scores(d.true_label, d.seizure_probability, d.predicted_label)}
        n = d[is_n]
        if len(n):
            res["pooled_nathan_only"] = scores(n.true_label, n.seizure_probability,
                                               n.predicted_label)
            both = [scores(g.true_label, g.seizure_probability, g.predicted_label)
                    for _, g in n.groupby("subject_id") if g.true_label.nunique() == 2]
            res["nathan_subjects_with_both_classes"] = len(both)
            if both:
                auc = [b["roc_auc"] for b in both]
                res["nathan_per_subject_roc_auc"] = {
                    "mean": float(np.mean(auc)), "median": float(np.median(auc)),
                    "min": float(np.min(auc))}
        out[key] = res
    return out


def main():
    if not RES.is_dir():
        raise SystemExit("No results/ folder here. Run this from the repository root.")
    copied, skipped = [], []
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(p for e in ("*.csv", "*.json") for p in RES.rglob(e)):
            rel = str(f.relative_to(ROOT))
            (copied if f.stat().st_size <= MAX_BYTES else skipped).append(rel)
            if f.stat().st_size <= MAX_BYTES:
                z.write(f, rel)
        for extra in ("configs/paths.yaml", "requirements.txt", "README.md"):
            if (ROOT / extra).exists():
                z.write(ROOT / extra, extra)
        S["copied"], S["skipped_too_large"] = copied, skipped
        z.writestr("summary.json", json.dumps(S, indent=2, default=str))
    print(json.dumps({k: S.get(k) for k in ("environment", "recomputed_metrics", "errors")},
                     indent=2, default=str))
    print(f"\nWrote {OUT} ({OUT.stat().st_size / 2**20:.1f} MB), {len(copied)} files copied.")


if __name__ == "__main__":
    main()
