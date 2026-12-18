"""Subject-grouped folds over both datasets.

Outer fold i is the test set, fold i+1 is validation, the rest is training.
Babies with a positive Sumit recording go into folds that are never test and
validation together, so every training split keeps at least one positive bag.
"""
import numpy as np


def make_folds(table, k=5, seed=42):
    if k < 4:
        raise ValueError("At least 4 folds are needed to keep positive Sumit bags in training.")
    rng = np.random.default_rng(seed)
    folds = {}
    nathan = table[table["dataset"] == "nathan"].groupby("subject_id")["label"].sum()
    with_seizures = nathan[nathan > 0].sort_values(ascending=False, kind="stable").index
    without = rng.permutation(nathan[nathan == 0].index.to_numpy(dtype=object))
    for start in range(0, len(with_seizures), k):      # balance seizure burden block by block
        block = with_seizures[start:start + k]
        for subject, fold in zip(block, rng.permutation(k)):
            folds[subject] = int(fold)
    for i, subject in enumerate(without):
        folds[subject] = (i + len(with_seizures)) % k
    sumit = table[table["dataset"] == "sumit"].groupby("subject_id")["recording_positive"].max()
    positive = sorted(sumit[sumit].index)
    for i, subject in enumerate(positive):
        folds[subject] = (2 * i) % k
    for i, subject in enumerate(rng.permutation(sumit[~sumit].index.to_numpy(dtype=object))):
        folds[subject] = (i + len(positive)) % k
    return folds


def split_table(table, folds, test_fold, k=5):
    """Return train, validation and test rows, with the leakage checks applied."""
    fold = table["subject_id"].map(folds)
    if fold.isna().any():
        raise ValueError("Some subjects have no fold.")
    val_fold = (test_fold + 1) % k
    test, val = table[fold == test_fold], table[fold == val_fold]
    train = table[~fold.isin([test_fold, val_fold])]
    groups = [set(part["subject_id"]) for part in (train, val, test)]
    if groups[0] & groups[1] or groups[0] & groups[2] or groups[1] & groups[2]:
        raise RuntimeError("A subject appears in more than one split.")
    for name, part in (("training", train), ("validation", val), ("test", test)):
        if set(part.loc[part["dataset"] == "nathan", "label"]) != {0, 1}:
            raise RuntimeError(f"The {name} split lacks Nathan seizure or non-seizure windows.")
    if not train["recording_positive"].any():
        raise RuntimeError("No positive Sumit recording is left for MIL training.")
    return train, val, test
