
import os
import random
import time
from pathlib import Path

import numpy as np
import pandas as pd
import torch
import torch.nn as nn
from torch.utils.data import Dataset, DataLoader

from sklearn.model_selection import GroupShuffleSplit
from sklearn.metrics import (
    accuracy_score,
    precision_score,
    recall_score,
    f1_score,
    balanced_accuracy_score,
    roc_auc_score,
    average_precision_score,
    confusion_matrix
)


# ============================================================
# CONFIGURATION
# ============================================================

ROOT = Path(__file__).resolve().parents[1]

METADATA_PATH = (
    ROOT / "results" / "corrected_epoch_dataset"
    / "stft_cache" / "metadata.csv"
)

OUTPUT_DIR = ROOT / "results" / "EEGNet_Nathan_LOSO_Pilot"

PILOT_SUBJECTS = ["N007", "N035", "N051", "N059", "N079"]

BATCH_SIZE = 128
EPOCHS = 8
LEARNING_RATE = 0.001
PATIENCE = 3
VALIDATION_SIZE = 0.15
RANDOM_SEED = 42

DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")


# ============================================================
# REPRODUCIBILITY
# ============================================================

def set_seed(seed):
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)

    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


set_seed(RANDOM_SEED)


# ============================================================
# MODEL
# ============================================================

class EEGNetSpectrogram(nn.Module):

    def __init__(self, num_channels=9, dropout=0.5):
        super().__init__()

        self.block1 = nn.Sequential(
            nn.Conv2d(
                num_channels, 16,
                kernel_size=(1, 5),
                padding=(0, 2),
                bias=False
            ),
            nn.BatchNorm2d(16),
            nn.ELU(),
            nn.AvgPool2d((1, 2)),
            nn.Dropout(dropout)
        )

        self.block2 = nn.Sequential(
            nn.Conv2d(
                16, 32,
                kernel_size=(9, 1),
                groups=16,
                padding=(4, 0),
                bias=False
            ),
            nn.BatchNorm2d(32),
            nn.ELU(),
            nn.AvgPool2d((2, 2)),
            nn.Dropout(dropout)
        )

        self.block3 = nn.Sequential(
            nn.Conv2d(
                32, 32,
                kernel_size=(1, 5),
                padding=(0, 2),
                groups=32,
                bias=False
            ),
            nn.Conv2d(32, 64, kernel_size=1, bias=False),
            nn.BatchNorm2d(64),
            nn.ELU(),
            nn.AdaptiveAvgPool2d((4, 4)),
            nn.Flatten(),
            nn.Dropout(dropout),
            nn.Linear(64 * 4 * 4, 64),
            nn.ELU(),
            nn.Dropout(dropout),
            nn.Linear(64, 1)
        )

    def forward(self, x):
        return self.block3(self.block2(self.block1(x)))


# ============================================================
# CACHE PATH RESOLUTION
# ============================================================

def resolve_cache_path(value):
    value = str(value).replace("\\", os.sep)
    value = value.replace("/", os.sep)

    candidates = [
        ROOT / value,
        METADATA_PATH.parent / Path(value).name,
        ROOT / "results" / "stft_cache" / Path(value).name,
        ROOT / "results" / "corrected_epoch_dataset"
        / "stft_cache" / Path(value).name
    ]

    for candidate in candidates:
        if candidate.exists():
            return candidate

    raise FileNotFoundError(
        f"Cannot locate cache file: {value}\n"
        f"Checked:\n" +
        "\n".join(str(p) for p in candidates)
    )


# ============================================================
# DATASET
# ============================================================

class EEGDataset(Dataset):

    def __init__(self, dataframe):
        self.df = dataframe.reset_index(drop=True)

    def __len__(self):
        return len(self.df)

    def __getitem__(self, index):
        row = self.df.iloc[index]

        cache_path = resolve_cache_path(row["cache_file"])
        spec = torch.load(
            cache_path,
            map_location="cpu",
            weights_only=True
        )

        spec = spec.float()

        # Same log-compression and per-epoch normalization
        # used in the basic CNN experiment.
        spec = torch.log1p(torch.clamp(spec, min=0))

        mean = spec.mean()
        std = spec.std().clamp_min(1e-6)
        spec = (spec - mean) / std

        label = torch.tensor(
            float(row["label"]),
            dtype=torch.float32
        )

        return spec, label


# ============================================================
# SUBJECT-DISJOINT VALIDATION SPLIT
# ============================================================

def make_validation_split(train_df):
    groups = train_df["subject_id"].values

    for seed in range(100):
        splitter = GroupShuffleSplit(
            n_splits=1,
            test_size=VALIDATION_SIZE,
            random_state=RANDOM_SEED + seed
        )

        train_idx, val_idx = next(
            splitter.split(train_df, groups=groups)
        )

        train_part = train_df.iloc[train_idx]
        val_part = train_df.iloc[val_idx]

        if (
            train_part["label"].nunique() == 2
            and val_part["label"].nunique() == 2
        ):
            return train_part.copy(), val_part.copy()

    raise RuntimeError(
        "Could not create a subject-disjoint validation split "
        "containing both classes. Inspect the training subjects."
    )


# ============================================================
# THRESHOLD SELECTION
# ============================================================

def select_threshold(y_true, probabilities):
    candidates = np.unique(
        np.concatenate([
            np.linspace(0.05, 0.95, 91),
            probabilities
        ])
    )

    best_threshold = 0.5
    best_score = -1

    for threshold in candidates:
        predictions = (
            probabilities >= threshold
        ).astype(int)

        score = balanced_accuracy_score(
            y_true, predictions
        )

        if score > best_score:
            best_score = score
            best_threshold = float(threshold)

    return best_threshold


# ============================================================
# EVALUATION
# ============================================================

def evaluate_fold(y_true, probabilities, threshold):
    predictions = (
        probabilities >= threshold
    ).astype(int)

    tn, fp, fn, tp = confusion_matrix(
        y_true,
        predictions,
        labels=[0, 1]
    ).ravel()

    specificity = (
        tn / (tn + fp) if (tn + fp) else 0.0
    )

    sensitivity = (
        tp / (tp + fn) if (tp + fn) else 0.0
    )

    roc = (
        roc_auc_score(y_true, probabilities)
        if len(np.unique(y_true)) == 2
        else np.nan
    )

    pr = (
        average_precision_score(y_true, probabilities)
        if np.sum(y_true) > 0
        else np.nan
    )

    return {
        "accuracy": accuracy_score(y_true, predictions),
        "precision": precision_score(
            y_true, predictions, zero_division=0
        ),
        "sensitivity": sensitivity,
        "specificity": specificity,
        "f1": f1_score(
            y_true, predictions, zero_division=0
        ),
        "balanced_accuracy": (
            sensitivity + specificity
        ) / 2,
        "roc_auc": roc,
        "pr_auc": pr,
        "TN": int(tn),
        "FP": int(fp),
        "FN": int(fn),
        "TP": int(tp),
        "threshold": threshold
    }


# ============================================================
# TRAIN ONE FOLD
# ============================================================

def train_fold(test_subject, metadata):

    print("\n" + "=" * 65)
    print("TEST SUBJECT:", test_subject)
    print("=" * 65)

    test_df = metadata[
        metadata["subject_id"] == test_subject
    ].copy()

    train_df = metadata[
        metadata["subject_id"] != test_subject
    ].copy()

    train_df, val_df = make_validation_split(train_df)

    print("Training epochs:", len(train_df))
    print("Validation epochs:", len(val_df))
    print("Testing epochs:", len(test_df))
    print("Training subjects:", train_df["subject_id"].nunique())
    print("Validation subjects:", val_df["subject_id"].nunique())

    assert set(train_df["subject_id"]).isdisjoint(
        set(val_df["subject_id"])
    )

    assert test_subject not in set(train_df["subject_id"])
    assert test_subject not in set(val_df["subject_id"])

    train_loader = DataLoader(
        EEGDataset(train_df),
        batch_size=BATCH_SIZE,
        shuffle=True,
        num_workers=0,
        pin_memory=torch.cuda.is_available()
    )

    val_loader = DataLoader(
        EEGDataset(val_df),
        batch_size=BATCH_SIZE,
        shuffle=False,
        num_workers=0,
        pin_memory=torch.cuda.is_available()
    )

    test_loader = DataLoader(
        EEGDataset(test_df),
        batch_size=BATCH_SIZE,
        shuffle=False,
        num_workers=0,
        pin_memory=torch.cuda.is_available()
    )

    model = EEGNetSpectrogram().to(DEVICE)

    positives = int((train_df["label"] == 1).sum())
    negatives = int((train_df["label"] == 0).sum())

    pos_weight = torch.tensor(
        [negatives / max(positives, 1)],
        dtype=torch.float32,
        device=DEVICE
    )

    criterion = nn.BCEWithLogitsLoss(
        pos_weight=pos_weight
    )

    optimizer = torch.optim.AdamW(
        model.parameters(),
        lr=LEARNING_RATE,
        weight_decay=1e-4
    )

    best_val_loss = float("inf")
    best_state = None
    best_epoch = 0
    patience_counter = 0
    history = []

    # ---------------- TRAINING ----------------

    for epoch in range(EPOCHS):

        model.train()
        train_loss_total = 0.0

        for x, y in train_loader:
            x = x.to(DEVICE, non_blocking=True)
            y = y.to(DEVICE, non_blocking=True)

            optimizer.zero_grad(set_to_none=True)

            logits = model(x).squeeze(1)
            loss = criterion(logits, y)

            loss.backward()
            optimizer.step()

            train_loss_total += loss.item() * len(y)

        train_loss = train_loss_total / len(train_df)

        # ---------------- VALIDATION ----------------

        model.eval()
        val_loss_total = 0.0

        with torch.no_grad():
            for x, y in val_loader:
                x = x.to(DEVICE, non_blocking=True)
                y = y.to(DEVICE, non_blocking=True)

                logits = model(x).squeeze(1)
                loss = criterion(logits, y)

                val_loss_total += loss.item() * len(y)

        val_loss = val_loss_total / len(val_df)

        history.append({
            "subject_id": test_subject,
            "epoch": epoch + 1,
            "train_loss": train_loss,
            "validation_loss": val_loss
        })

        print(
            f"Epoch {epoch + 1}/{EPOCHS} | "
            f"Train loss: {train_loss:.4f} | "
            f"Validation loss: {val_loss:.4f}"
        )

        if val_loss < best_val_loss:
            best_val_loss = val_loss
            best_state = {
                key: value.detach().cpu().clone()
                for key, value in model.state_dict().items()
            }
            best_epoch = epoch + 1
            patience_counter = 0
        else:
            patience_counter += 1

        if patience_counter >= PATIENCE:
            print("Early stopping.")
            break

    if best_state is None:
        raise RuntimeError("No valid model checkpoint was saved.")

    model.load_state_dict(best_state)

    # ---------------- VALIDATION THRESHOLD ----------------

    model.eval()
    val_probabilities = []
    val_labels = []

    with torch.no_grad():
        for x, y in val_loader:
            x = x.to(DEVICE, non_blocking=True)
            probabilities = torch.sigmoid(
                model(x).squeeze(1)
            )

            val_probabilities.extend(
                probabilities.cpu().numpy()
            )
            val_labels.extend(y.numpy())

    threshold = select_threshold(
        np.asarray(val_labels),
        np.asarray(val_probabilities)
    )

    # ---------------- TEST ----------------

    test_probabilities = []
    test_labels = []

    with torch.no_grad():
        for x, y in test_loader:
            x = x.to(DEVICE, non_blocking=True)

            probabilities = torch.sigmoid(
                model(x).squeeze(1)
            )

            test_probabilities.extend(
                probabilities.cpu().numpy()
            )
            test_labels.extend(y.numpy())

    y_true = np.asarray(test_labels).astype(int)
    probabilities = np.asarray(test_probabilities)

    metrics = evaluate_fold(
        y_true, probabilities, threshold
    )

    metrics["subject_id"] = test_subject
    metrics["best_epoch"] = best_epoch
    metrics["test_epochs"] = len(test_df)

    print("\nFold results:")
    for key, value in metrics.items():
        if isinstance(value, (float, np.floating)):
            print(f"{key}: {value:.4f}")
        else:
            print(f"{key}: {value}")

    # Save checkpoint and fold predictions
    torch.save(
        best_state,
        OUTPUT_DIR / f"eegnet_best_{test_subject}.pt"
    )

    prediction_df = pd.DataFrame({
        "subject_id": test_subject,
        "y_true": y_true,
        "probability": probabilities,
        "prediction": (
            probabilities >= threshold
        ).astype(int),
        "threshold": threshold
    })

    return metrics, prediction_df, history


# ============================================================
# MAIN
# ============================================================

def main():

    start_time = time.time()
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    if not METADATA_PATH.exists():
        raise FileNotFoundError(
            f"Metadata not found: {METADATA_PATH}"
        )

    metadata = pd.read_csv(METADATA_PATH)

    required_columns = {
        "cache_file", "subject_id", "dataset", "label"
    }

    missing = required_columns - set(metadata.columns)

    if missing:
        raise ValueError(
            f"Missing metadata columns: {missing}"
        )

    metadata = metadata[
        (metadata["dataset"].str.lower() == "nathan")
        & (metadata["label"].isin([0, 1]))
    ].copy()

    metadata["label"] = metadata["label"].astype(int)

    print("Device:", DEVICE)

    if torch.cuda.is_available():
        print("GPU:", torch.cuda.get_device_name(0))

    print("Nathan epochs:", len(metadata))
    print("Nathan subjects:", metadata["subject_id"].nunique())
    print("Label counts:")
    print(metadata["label"].value_counts().sort_index())

    available_subjects = set(metadata["subject_id"].unique())

    missing_subjects = (
        set(PILOT_SUBJECTS) - available_subjects
    )

    if missing_subjects:
        raise ValueError(
            f"Pilot subjects missing: {missing_subjects}"
        )

    # Check one cache file before starting training.
    first_cache = resolve_cache_path(
        metadata.iloc[0]["cache_file"]
    )

    sample = torch.load(
        first_cache,
        map_location="cpu",
        weights_only=True
    )

    print("Cache sample shape:", tuple(sample.shape))

    if tuple(sample.shape) != (9, 129, 59):
        raise ValueError(
            f"Unexpected STFT shape: {tuple(sample.shape)}"
        )

    all_metrics = []
    all_predictions = []
    all_history = []

    for subject in PILOT_SUBJECTS:

        metrics, predictions, history = train_fold(
            subject, metadata
        )

        all_metrics.append(metrics)
        all_predictions.append(predictions)
        all_history.extend(history)

        pd.DataFrame(all_metrics).to_csv(
            OUTPUT_DIR / "fold_metrics.csv",
            index=False
        )

        pd.concat(all_predictions).to_csv(
            OUTPUT_DIR / "predictions.csv",
            index=False
        )

        pd.DataFrame(all_history).to_csv(
            OUTPUT_DIR / "training_history.csv",
            index=False
        )

    # ---------------- POOLED RESULTS ----------------

    predictions = pd.concat(
        all_predictions,
        ignore_index=True
    )

    pooled = evaluate_fold(
        predictions["y_true"].values,
        predictions["probability"].values,
        0.5
    )

    print("\n" + "=" * 65)
    print("POOLED PILOT RESULTS (fixed threshold 0.5)")
    print("=" * 65)

    for key, value in pooled.items():
        print(f"{key}: {value}")

    pd.DataFrame([pooled]).to_csv(
        OUTPUT_DIR / "pooled_metrics.csv",
        index=False
    )

    elapsed = (time.time() - start_time) / 60

    print("\nCompleted successfully.")
    print(f"Total runtime: {elapsed:.2f} minutes")
    print("Results saved to:", OUTPUT_DIR)


if __name__ == "__main__":
    main()
