"""Recompute a sample of windows from EDF and compare them with the cache.

    python -m scripts.check_cache --reference car
Run this before training: it proves the app and the cache share one pipeline.
"""
import argparse
from pathlib import Path

import numpy as np

from src.data.combined_table import load_table
from src.pipeline.edf_io import EDFReader
from src.pipeline.preprocess import preprocess_window
from src.pipeline.spec import InputSpec


def main():
    import torch
    p = argparse.ArgumentParser()
    p.add_argument("--reference", choices=["car", "none"], default="car")
    p.add_argument("--per-dataset", type=int, default=40)
    p.add_argument("--edf-root", default=".", help="folder that relative EDF paths start from")
    a = p.parse_args()
    table = load_table(a.reference)
    sample = table.groupby("dataset").sample(a.per_dataset, random_state=0)
    worst, unusable = 0.0, 0
    for path, rows in sample.groupby("edf_path"):
        with EDFReader(Path(a.edf_root) / path) as reader:
            for r in rows.itertuples():
                fresh, quality = preprocess_window(reader.read(r.start_second, 30), reader.rate,
                                                   a.reference)
                unusable += not quality["usable"]
                if fresh is None:
                    continue
                cached = torch.load(r.cache_file, weights_only=True).numpy()
                crop = InputSpec(a.reference).crop
                worst = max(worst, float(np.abs(crop(fresh) - crop(cached)).max()))
    print(f"Windows compared: {len(sample)} | unusable: {unusable} | "
          f"largest difference, 1-30 Hz: {worst:.2e}")
    if worst > 1e-3:
        raise SystemExit("FAILED: the cache does not match this pipeline. Do not train on it.")
    print("PASSED")


if __name__ == "__main__":
    main()
