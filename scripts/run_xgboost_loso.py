
from pathlib import Path
import time
import warnings

import numpy as np
import pandas as pd
import torch
import xgboost as xgb

from sklearn.model_selection import GroupShuffleSplit
from sklearn.metrics import (
    accuracy_score, precision_score, recall_score, f1_score,
    roc_auc_score, average_precision_score,
    balanced_accuracy_score, confusion_matrix
)

warnings.filterwarnings("ignore")

ROOT = Path(__file__).resolve().parents[1]
META = ROOT / "results/corrected_epoch_dataset/stft_cache/metadata.csv"
OUT = ROOT / "results/XGBoost_Nathan_Enhanced_Pilot"
OUT.mkdir(parents=True, exist_ok=True)

PILOT_SUBJECTS = ["N007", "N035", "N051", "N059", "N079"]
SEED = 42


def safe_entropy(p):
    p = p / (p.sum() + 1e-12)
    p = p[p > 0]
    return float(-np.sum(p * np.log2(p)))


def hjorth(x):
    x = np.asarray(x, dtype=np.float64)
    dx = np.diff(x)
    ddx = np.diff(dx)

    activity = np.var(x)
    mobility = np.sqrt(np.var(dx) / (activity + 1e-12))
    complexity = (
        np.sqrt(np.var(ddx) / (np.var(dx) + 1e-12))
        / (mobility + 1e-12)
    )
    return activity, mobility, complexity


def extract_features(spec):
    spec = np.asarray(spec, dtype=np.float32)

    if spec.shape != (9, 129, 59):
        raise ValueError(f"Unexpected shape: {spec.shape}")

    features = []

    for channel in spec:
        channel = np.nan_to_num(
            channel, nan=0.0, posinf=0.0, neginf=0.0
        )
        channel = np.maximum(channel, 0)

        # Global statistics
        features.extend([
            np.mean(channel), np.std(channel),
            np.median(channel), np.max(channel),
            np.percentile(channel, 25),
            np.percentile(channel, 75),
        ])

        # Frequency profile
        freq = np.mean(channel, axis=1)
        total = np.sum(freq) + 1e-12
        normalized = freq / total

        features.extend([
            safe_entropy(freq),
            safe_entropy(normalized),
            np.std(freq),
            np.max(freq),
            np.argmax(freq) / len(freq),
        ])

        # Four relative frequency-index bands
        for band in np.array_split(freq, 4):
            features.append(np.sum(band) / total)

        # Spectral flatness
        features.append(
            np.exp(np.mean(np.log(freq + 1e-12)))
            / (np.mean(freq) + 1e-12)
        )

        # Spectral centroid and spread
        indices = np.arange(len(freq))
        centroid = np.sum(indices * freq) / total
        spread = np.sqrt(
            np.sum(((indices - centroid) ** 2) * freq) / total
        )
        features.extend([centroid, spread])

        # Temporal profile
        temporal = np.mean(channel, axis=0)
        features.extend([
            np.mean(temporal),
            np.std(temporal),
            np.max(temporal),
            np.min(temporal),
            np.mean(np.abs(np.diff(temporal))),
            np.std(np.diff(temporal)),
        ])

        # Hjorth parameters on temporal energy profile
        features.extend(hjorth(temporal))

        # Time-wise variability of frequency energy
        features.extend([
            np.mean(np.std(channel, axis=0)),
            np.std(np.std(channel, axis=0)),
        ])

    return np.nan_to_num(
        np.asarray(features, dtype=np.float32),
        nan=0.0, posinf=0.0, neginf=0.0
    )


def resolve_cache(path):
    candidates = [
        ROOT / path,
        ROOT / "results/corrected_epoch_dataset" / path
    ]
    for candidate in candidates:
        if candidate.exists():
            return candidate
    raise FileNotFoundError(path)


def main():
    start = time.time()

    print("Loading Nathan metadata...")
    df = pd.read_csv(META)

    df = df[
        (df.dataset.str.lower() == "nathan")
        & (df.label.isin([0, 1]))
    ].reset_index(drop=True)

    print("Epochs:", len(df))
    print("Subjects:", df.subject_id.nunique())

    feature_file = OUT / "enhanced_features.npy"
    label_file = OUT / "labels.npy"
    subject_file = OUT / "subjects.npy"

    if feature_file.exists():
        print("Loading enhanced feature cache...")
        X = np.load(feature_file)
        y = np.load(label_file)
        groups = np.load(subject_file, allow_pickle=True)
    else:
        print("Extracting enhanced features...")
        features, labels, subjects = [], [], []

        for i, row in enumerate(df.itertuples(index=False), 1):
            path = resolve_cache(row.cache_file)
            tensor = torch.load(
                path, map_location="cpu", weights_only=True
            )
            features.append(extract_features(tensor.numpy()))
            labels.append(int(row.label))
            subjects.append(str(row.subject_id))

            if i % 1000 == 0:
                print(f"Processed {i}/{len(df)}")

        X = np.stack(features)
        y = np.asarray(labels)
        groups = np.asarray(subjects)

        np.save(feature_file, X)
        np.save(label_file, y)
        np.save(subject_file, groups)

    print("Feature shape:", X.shape)
    print("Pilot subjects:", PILOT_SUBJECTS)

    metrics = []
    all_predictions = []

    for fold, subject in enumerate(PILOT_SUBJECTS, 1):
        print(f"\nFold {fold}/5: {subject}")

        test_mask = groups == subject
        train_mask = ~test_mask

        X_train_all = X[train_mask]
        y_train_all = y[train_mask]
        g_train_all = groups[train_mask]

        X_test = X[test_mask]
        y_test = y[test_mask]

        splitter = GroupShuffleSplit(
            n_splits=1, test_size=0.20, random_state=SEED
        )
        tr, va = next(
            splitter.split(X_train_all, y_train_all, g_train_all)
        )

        X_train, y_train = X_train_all[tr], y_train_all[tr]
        X_val, y_val = X_train_all[va], y_train_all[va]

        if len(np.unique(y_train)) < 2:
            print("Skipping: training data has one class.")
            continue

        pos = max(np.sum(y_train == 1), 1)
        neg = max(np.sum(y_train == 0), 1)

        model = xgb.XGBClassifier(
            n_estimators=200,
            max_depth=4,
            learning_rate=0.04,
            min_child_weight=5,
            subsample=0.8,
            colsample_bytree=0.8,
            reg_lambda=2,
            scale_pos_weight=neg / pos,
            objective="binary:logistic",
            eval_metric="logloss",
            tree_method="hist",
            n_jobs=4,
            random_state=SEED
        )

        model.fit(
            X_train, y_train,
            eval_set=[(X_val, y_val)],
            verbose=False
        )

        # Validation-only threshold selection
        val_prob = model.predict_proba(X_val)[:, 1]
        best_threshold, best_score = 0.5, -1

        for threshold in np.arange(0.10, 0.91, 0.05):
            pred = (val_prob >= threshold).astype(int)
            score = balanced_accuracy_score(y_val, pred)
            if score > best_score:
                best_score = score
                best_threshold = float(threshold)

        # Held-out subject evaluation
        test_prob = model.predict_proba(X_test)[:, 1]
        test_pred = (test_prob >= best_threshold).astype(int)

        tn, fp, fn, tp = confusion_matrix(
            y_test, test_pred, labels=[0, 1]
        ).ravel()

        result = {
            "subject_id": subject,
            "epochs": len(y_test),
            "threshold": best_threshold,
            "accuracy": accuracy_score(y_test, test_pred),
            "precision": precision_score(
                y_test, test_pred, zero_division=0
            ),
            "sensitivity": recall_score(
                y_test, test_pred, zero_division=0
            ),
            "specificity": tn / (tn + fp) if tn + fp else 0,
            "f1": f1_score(y_test, test_pred, zero_division=0),
            "balanced_accuracy": balanced_accuracy_score(
                y_test, test_pred
            ),
            "roc_auc": (
                roc_auc_score(y_test, test_prob)
                if len(np.unique(y_test)) == 2 else np.nan
            ),
            "pr_auc": (
                average_precision_score(y_test, test_prob)
                if np.sum(y_test == 1) > 0 else np.nan
            ),
            "TN": tn, "FP": fp, "FN": fn, "TP": tp
        }
        metrics.append(result)

        for truth, probability, prediction in zip(
            y_test, test_prob, test_pred
        ):
            all_predictions.append({
                "subject_id": subject,
                "true_label": int(truth),
                "probability": float(probability),
                "predicted_label": int(prediction),
                "threshold": best_threshold
            })

        print(
            f"Accuracy={result['accuracy']:.4f} | "
            f"Sensitivity={result['sensitivity']:.4f} | "
            f"Specificity={result['specificity']:.4f} | "
            f"F1={result['f1']:.4f} | "
            f"PR-AUC={result['pr_auc']:.4f}"
        )

    pd.DataFrame(metrics).to_csv(
        OUT / "fold_metrics.csv", index=False
    )
    pd.DataFrame(all_predictions).to_csv(
        OUT / "predictions.csv", index=False
    )

    print("\nEnhanced pilot completed.")
    print("Output:", OUT)
    print("Elapsed minutes:", round((time.time() - start) / 60, 2))

    if metrics:
        print("\nMean metrics:")
        print(
            pd.DataFrame(metrics)
            .select_dtypes(include="number")
            .mean()
            .round(4)
        )


if __name__ == "__main__":
    main()
