"""Window, subject and event metrics for rows with start_second, label, probability."""
import numpy as np
from sklearn.metrics import average_precision_score, roc_auc_score


def best_f1_threshold(labels, probabilities):
    """Threshold that maximises F1. Give it validation or out-of-fold rows only."""
    y, p = np.asarray(labels), np.asarray(probabilities, dtype=float)
    if y.sum() == 0:
        raise ValueError("A threshold cannot be chosen without seizure windows.")
    order = np.argsort(-p, kind="stable")
    p_sorted, tp = p[order], np.cumsum(y[order])
    last_of_value = np.append(p_sorted[1:] != p_sorted[:-1], True)
    f1 = 2 * tp / (np.arange(1, len(y) + 1) + y.sum())
    return float(p_sorted[int(np.argmax(np.where(last_of_value, f1, -1)))])


def _ratio(a, b):
    return float(a / b) if b else None


def window_metrics(labels, probabilities, threshold):
    y, p = np.asarray(labels), np.asarray(probabilities, dtype=float)
    pred = p >= threshold
    tp, fp = int((pred & (y == 1)).sum()), int((pred & (y == 0)).sum())
    fn, tn = int((~pred & (y == 1)).sum()), int((~pred & (y == 0)).sum())
    sens, spec = _ratio(tp, tp + fn), _ratio(tn, tn + fp)
    both = tp + fn > 0 and tn + fp > 0
    return {"n": len(y), "tp": tp, "fp": fp, "fn": fn, "tn": tn,
            "accuracy": _ratio(tp + tn, len(y)), "precision": _ratio(tp, tp + fp),
            "sensitivity": sens, "specificity": spec, "f1": _ratio(2 * tp, 2 * tp + fp + fn),
            "balanced_accuracy": (sens + spec) / 2 if both else None,
            "roc_auc": float(roc_auc_score(y, p)) if both else None,
            "pr_auc": float(average_precision_score(y, p)) if both else None}


def _merge(starts):
    events = []
    for s in sorted(starts):
        if events and s <= events[-1][1]:
            events[-1][1] = s + 30
        else:
            events.append([s, s + 30])
    return events


def event_metrics(rows, threshold):
    """Events are runs of touching windows. True events come from window labels."""
    found = total = false_alarms = 0
    hours = 0.0
    for _, g in rows.groupby("recording"):
        truth = _merge(g.loc[g["label"] == 1, "start_second"])
        alarms = _merge(g.loc[g["probability"] >= threshold, "start_second"])
        covered = _merge(g["start_second"])
        hours += sum(b - a for a, b in covered) / 3600

        def overlaps(event, others):
            return any(event[0] < b and a < event[1] for a, b in others)
        total += len(truth)
        found += sum(overlaps(t, alarms) for t in truth)
        false_alarms += sum(not overlaps(a, truth) for a in alarms)
    return {"hours": hours, "seizure_events": total, "events_detected": found,
            "event_sensitivity": _ratio(found, total), "false_alarms": false_alarms,
            "false_alarms_per_hour": _ratio(false_alarms, hours)}


def subject_table(rows, threshold):
    return [{"subject_id": s, **window_metrics(g["label"], g["probability"], threshold)}
            for s, g in rows.groupby("subject_id")]


def mean_subject(rows, metric):
    """Mean over subjects that have both classes; other subjects cannot define it."""
    values = [r[metric] for r in subject_table(rows, 0.5) if r[metric] is not None]
    return float(np.mean(values)) if values else None


def evaluate(rows, threshold, bootstrap=500, seed=0):
    out = {"threshold": float(threshold),
           "window": window_metrics(rows["label"], rows["probability"], threshold),
           "event": event_metrics(rows, threshold),
           "mean_subject_roc_auc": mean_subject(rows, "roc_auc"),
           "mean_subject_pr_auc": mean_subject(rows, "pr_auc"),
           "subjects": int(rows["subject_id"].nunique())}
    if bootstrap:      # resample subjects, because windows of one subject are not independent
        rng = np.random.default_rng(seed)
        groups = [(g["label"].to_numpy(), g["probability"].to_numpy())
                  for _, g in rows.groupby("subject_id")]
        draws = []
        for _ in range(bootstrap):
            pick = [groups[i] for i in rng.integers(len(groups), size=len(groups))]
            y, p = (np.concatenate(v) for v in zip(*pick))
            if 0 < y.sum() < len(y):
                draws.append((roc_auc_score(y, p), average_precision_score(y, p)))
        if draws:
            lo, hi = np.percentile(draws, [2.5, 97.5], axis=0)
            out["roc_auc_95ci"], out["pr_auc_95ci"] = [[float(a), float(b)] for a, b in zip(lo, hi)]
    return out
