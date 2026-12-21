"""Join cache, manifest and Sumit recording labels into one checked table."""
import hashlib
from pathlib import Path, PureWindowsPath

import pandas as pd

from src.pipeline.spec import UNKNOWN_LABEL

CORRECTED = Path("results/corrected_epoch_dataset")
CACHES = {"none": CORRECTED / "stft_cache/metadata.csv",
          "car": Path("results/corrected_epoch_dataset_car/stft_cache/metadata.csv")}


def build_table(cache, manifest, sumit):
    """Pure table logic. `recording` is the EDF file name, e.g. ID08_epoch1."""
    for name, frame in (("cache", cache), ("manifest", manifest)):
        if frame["epoch_id"].duplicated().any():
            raise ValueError(f"Duplicate epoch_id values in the {name}.")
    if set(cache["epoch_id"]) != set(manifest["epoch_id"]):
        raise ValueError("The cache and the manifest hold different windows.")
    table = manifest.merge(cache[["epoch_id", "cache_file", "label"]], on="epoch_id",
                           suffixes=("", "_cache"), validate="one_to_one")
    if (table["label"] != table["label_cache"]).any():
        raise ValueError("Cached labels disagree with the manifest.")
    table = table.drop(columns="label_cache")
    table["dataset"] = table["dataset"].str.strip().str.lower()
    table["subject_id"] = table["subject_id"].astype(str)
    # Forward slashes work on every system, including Windows.
    table["cache_file"] = table["cache_file"].astype(str).str.replace("\\", "/", regex=False)
    table["recording"] = [PureWindowsPath(str(p)).stem for p in table["edf_path"]]
    if set(table["dataset"]) != {"nathan", "sumit"}:
        raise ValueError("Both the Nathan and Sumit datasets must be present.")
    is_sumit = table["dataset"].eq("sumit")
    table["recording_positive"] = False
    labels = {PureWindowsPath(str(p)).stem: int(v)
              for p, v in zip(sumit["edf_path"], sumit["label"])}
    missing = set(table.loc[is_sumit, "recording"]) - set(labels)
    if missing:
        raise ValueError(f"Sumit recordings without a recording label: {sorted(missing)[:5]}")
    table.loc[is_sumit, "recording_positive"] = [
        labels[r] == 1 for r in table.loc[is_sumit, "recording"]]
    expected = table["recording_positive"].map({True: UNKNOWN_LABEL, False: 0})
    if (table.loc[is_sumit, "label"] != expected[is_sumit]).any():
        raise ValueError("Sumit windows must be -1 in positive recordings and 0 elsewhere.")
    if not set(table.loc[~is_sumit, "label"]) <= {0, 1}:
        raise ValueError("Nathan windows must be labelled 0 or 1.")
    if set(table.loc[is_sumit, "subject_id"]) & set(table.loc[~is_sumit, "subject_id"]):
        raise ValueError("A subject ID appears in both datasets.")
    return table.sort_values("epoch_id").reset_index(drop=True)


def load_table(reference):
    cache_file = CACHES[reference]
    paths = [cache_file, CORRECTED / "master_epochs.csv", Path("results/sumit_epochs.csv")]
    for path in paths:
        if not path.exists():
            raise FileNotFoundError(f"Required local file is missing: {path}")
    return build_table(*(pd.read_csv(p) for p in paths))


def table_hash(table):
    """Identifies exactly which windows and labels were used."""
    columns = ["epoch_id", "dataset", "subject_id", "recording", "start_second", "label"]
    return hashlib.sha256(table[columns].to_csv(index=False).encode()).hexdigest()
