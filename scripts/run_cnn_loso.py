
from pathlib import Path
import time
import random
import warnings

import numpy as np
import pandas as pd
import torch
import torch.nn as nn
from torch.utils.data import Dataset, DataLoader

from sklearn.model_selection import GroupShuffleSplit
from sklearn.metrics import (
    accuracy_score, precision_score, recall_score, f1_score,
    roc_auc_score, average_precision_score,
    balanced_accuracy_score, confusion_matrix
)

warnings.filterwarnings("ignore")

ROOT = Path(__file__).resolve().parents[1]
META = ROOT / "results/corrected_epoch_dataset/stft_cache/metadata.csv"
OUT = ROOT / "results/CNN_Nathan_LOSO_Pilot"
OUT.mkdir(parents=True, exist_ok=True)

PILOT_SUBJECTS = ["N007", "N035", "N051", "N059", "N079"]
SEED = 42
BATCH_SIZE = 64
EPOCHS = 8
PATIENCE = 3
NUM_WORKERS = 0

DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")


def set_seed(seed=42):
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def resolve_cache(path):
    candidates = [
        ROOT / path,
        ROOT / "results/corrected_epoch_dataset" / path
    ]
    for candidate in candidates:
        if candidate.exists():
            return candidate
    raise FileNotFoundError(path)


class EEGDataset(Dataset):
    def __init__(self, frame):
        self.frame = frame.reset_index(drop=True)

    def __len__(self):
        return len(self.frame)

    def __getitem__(self, index):
        row = self.frame.iloc[index]
        path = resolve_cache(row["cache_file"])

        spec = torch.load(
            path, map_location="cpu", weights_only=True
        ).float()

        # STFT magnitudes are nonnegative.
        # Log compression reduces extreme magnitude differences.
        spec = torch.log1p(torch.clamp(spec, min=0))

        # Per-epoch normalization, avoiding statistics from test subjects.
        mean = spec.mean()
        std = spec.std().clamp_min(1e-6)
        spec = (spec - mean) / std

        label = torch.tensor(float(row["label"]), dtype=torch.float32)
        return spec, label


class EEG_CNN(nn.Module):
    def __init__(self):
        super().__init__()

        self.features = nn.Sequential(
            nn.Conv2d(9, 32, kernel_size=3, padding=1),
            nn.BatchNorm2d(32),
            nn.ReLU(inplace=True),
            nn.MaxPool2d(2),

            nn.Conv2d(32, 64, kernel_size=3, padding=1),
            nn.BatchNorm2d(64),
            nn.ReLU(inplace=True),
            nn.MaxPool2d(2),

            nn.Conv2d(64, 128, kernel_size=3, padding=1),
            nn.BatchNorm2d(128),
            nn.ReLU(inplace=True),

            nn.AdaptiveAvgPool2d((1, 1))
        )

        self.classifier = nn.Sequential(
            nn.Flatten(),
            nn.Dropout(0.4),
            nn.Linear(128, 64),
            nn.ReLU(inplace=True),
            nn.Dropout(0.3),
            nn.Linear(64, 1)
        )

    def forward(self, x):
        return self.classifier(self.features(x)).squeeze(1)


def evaluate_loss(model, loader, criterion):
    model.eval()
    total_loss = 0
    total = 0

    with torch.no_grad():
        for X, y in loader:
            X = X.to(DEVICE)
            y = y.to(DEVICE)
            logits = model(X)
            loss = criterion(logits, y)
            total_loss += loss.item() * len(y)
            total += len(y)

    return total_loss / max(total, 1)


def train_one_epoch(model, loader, optimizer, criterion):
    model.train()
    total_loss = 0
    total = 0

    for X, y in loader:
        X = X.to(DEVICE)
        y = y.to(DEVICE)

        optimizer.zero_grad(set_to_none=True)
        logits = model(X)
        loss = criterion(logits, y)
        loss.backward()

        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        optimizer.step()

        total_loss += loss.item() * len(y)
        total += len(y)

    return total_loss / max(total, 1)


def predict(model, loader):
    model.eval()
    probabilities = []
    labels = []

    with torch.no_grad():
        for X, y in loader:
            logits = model(X.to(DEVICE))
            probabilities.extend(torch.sigmoid(logits).cpu().numpy())
            labels.extend(y.numpy())

    return np.asarray(labels).astype(int), np.asarray(probabilities)


def main():
    set_seed(SEED)
    start = time.time()

    print("Device:", DEVICE)
    if torch.cuda.is_available():
        print("GPU:", torch.cuda.get_device_name(0))

    print("Loading metadata...")
    df = pd.read_csv(META)

    df = df[
        (df["dataset"].str.lower() == "nathan")
        & (df["label"].isin([0, 1]))
    ].reset_index(drop=True)

    print("Nathan epochs:", len(df))
    print("Nathan subjects:", df["subject_id"].nunique())

    fold_metrics = []
    all_predictions = []
    history = []

    for fold, test_subject in enumerate(PILOT_SUBJECTS, 1):
        print(f"\nFold {fold}/{len(PILOT_SUBJECTS)}: {test_subject}")

        test_df = df[df["subject_id"] == test_subject].copy()
        train_df = df[df["subject_id"] != test_subject].copy()

        # Subject-disjoint validation set.
        splitter = GroupShuffleSplit(
            n_splits=1,
            test_size=0.20,
            random_state=SEED
        )

        tr_idx, val_idx = next(
            splitter.split(
                train_df,
                train_df["label"],
                groups=train_df["subject_id"]
            )
        )

        train_part = train_df.iloc[tr_idx].copy()
        val_part = train_df.iloc[val_idx].copy()

        print(
            "Train subjects:", train_part["subject_id"].nunique(),
            "| Validation subjects:", val_part["subject_id"].nunique(),
            "| Test subject:", test_subject
        )

        print(
            "Train labels:",
            train_part["label"].value_counts().to_dict()
        )

        train_ds = EEGDataset(train_part)
        val_ds = EEGDataset(val_part)
        test_ds = EEGDataset(test_df)

        train_loader = DataLoader(
            train_ds, batch_size=BATCH_SIZE,
            shuffle=True, num_workers=NUM_WORKERS,
            pin_memory=torch.cuda.is_available()
        )
        val_loader = DataLoader(
            val_ds, batch_size=BATCH_SIZE,
            shuffle=False, num_workers=NUM_WORKERS
        )
        test_loader = DataLoader(
            test_ds, batch_size=BATCH_SIZE,
            shuffle=False, num_workers=NUM_WORKERS
        )

        positives = max(int((train_part["label"] == 1).sum()), 1)
        negatives = max(int((train_part["label"] == 0).sum()), 1)

        pos_weight = torch.tensor(
            [negatives / positives],
            dtype=torch.float32,
            device=DEVICE
        )

        model = EEG_CNN().to(DEVICE)
        criterion = nn.BCEWithLogitsLoss(pos_weight=pos_weight)

        optimizer = torch.optim.AdamW(
            model.parameters(),
            lr=0.0005,
            weight_decay=0.0001
        )

        scheduler = torch.optim.lr_scheduler.ReduceLROnPlateau(
            optimizer, mode="min", factor=0.5, patience=1
        )

        best_val_loss = float("inf")
        best_state = None
        patience_counter = 0

        for epoch in range(1, EPOCHS + 1):
            train_loss = train_one_epoch(
                model, train_loader, optimizer, criterion
            )
            val_loss = evaluate_loss(model, val_loader, criterion)
            scheduler.step(val_loss)

            history.append({
                "fold": fold,
                "subject_id": test_subject,
                "epoch": epoch,
                "train_loss": train_loss,
                "val_loss": val_loss
            })

            print(
                f"Epoch {epoch}/{EPOCHS} | "
                f"Train loss={train_loss:.4f} | "
                f"Val loss={val_loss:.4f}"
            )

            if val_loss < best_val_loss:
                best_val_loss = val_loss
                best_state = {
                    k: v.detach().cpu().clone()
                    for k, v in model.state_dict().items()
                }
                patience_counter = 0
            else:
                patience_counter += 1

            if patience_counter >= PATIENCE:
                print("Early stopping.")
                break

        if best_state is None:
            raise RuntimeError("No valid model checkpoint was produced.")

        model.load_state_dict(best_state)

        # Select threshold using validation subjects only.
        val_y, val_prob = predict(model, val_loader)

        best_threshold = 0.5
        best_score = -1

        for threshold in np.arange(0.10, 0.91, 0.05):
            val_pred = (val_prob >= threshold).astype(int)
            score = balanced_accuracy_score(val_y, val_pred)

            if score > best_score:
                best_score = score
                best_threshold = float(threshold)

        # Evaluate the untouched held-out subject.
        test_y, test_prob = predict(model, test_loader)
        test_pred = (test_prob >= best_threshold).astype(int)

        tn, fp, fn, tp = confusion_matrix(
            test_y, test_pred, labels=[0, 1]
        ).ravel()

        result = {
            "subject_id": test_subject,
            "epochs": len(test_y),
            "threshold": best_threshold,
            "accuracy": accuracy_score(test_y, test_pred),
            "precision": precision_score(
                test_y, test_pred, zero_division=0
            ),
            "sensitivity": recall_score(
                test_y, test_pred, zero_division=0
            ),
            "specificity": tn / (tn + fp) if tn + fp else 0,
            "f1": f1_score(test_y, test_pred, zero_division=0),
            "balanced_accuracy": balanced_accuracy_score(
                test_y, test_pred
            ),
            "roc_auc": (
                roc_auc_score(test_y, test_prob)
                if len(np.unique(test_y)) == 2 else np.nan
            ),
            "pr_auc": (
                average_precision_score(test_y, test_prob)
                if np.sum(test_y == 1) > 0 else np.nan
            ),
            "TN": tn, "FP": fp, "FN": fn, "TP": tp
        }

        fold_metrics.append(result)

        for truth, probability, prediction in zip(
            test_y, test_prob, test_pred
        ):
            all_predictions.append({
                "subject_id": test_subject,
                "true_label": int(truth),
                "probability": float(probability),
                "predicted_label": int(prediction),
                "threshold": best_threshold
            })

        torch.save(
            best_state,
            OUT / f"cnn_best_{test_subject}.pt"
        )

        print(
            f"TEST | Accuracy={result['accuracy']:.4f} | "
            f"Sensitivity={result['sensitivity']:.4f} | "
            f"Specificity={result['specificity']:.4f} | "
            f"F1={result['f1']:.4f} | "
            f"PR-AUC={result['pr_auc']:.4f}"
        )

    pd.DataFrame(fold_metrics).to_csv(
        OUT / "fold_metrics.csv", index=False
    )
    pd.DataFrame(all_predictions).to_csv(
        OUT / "predictions.csv", index=False
    )
    pd.DataFrame(history).to_csv(
        OUT / "training_history.csv", index=False
    )

    print("\nCNN pilot completed.")
    print("Output:", OUT)
    print("Elapsed minutes:", round((time.time() - start) / 60, 2))

    if fold_metrics:
        print("\nMean fold metrics:")
        print(
            pd.DataFrame(fold_metrics)
            .select_dtypes(include="number")
            .mean()
            .round(4)
        )


if __name__ == "__main__":
    main()
