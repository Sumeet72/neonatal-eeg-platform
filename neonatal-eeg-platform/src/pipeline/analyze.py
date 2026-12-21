"""Score a recording window by window and describe the result."""
import numpy as np

from src.pipeline.preprocess import _training_stft, preprocess_window
from src.pipeline.spec import WINDOW_SECONDS


def merge_intervals(windows):
    """Join neighbouring positive windows. An unusable window always breaks a run."""
    intervals = []
    for w in windows:
        if w["prediction"] != 1:
            continue
        last = intervals[-1] if intervals else None
        if last and last["end_second"] == w["start_second"]:
            last["end_second"] = w["end_second"]
            last["max_probability"] = max(last["max_probability"], w["probability"])
            last["windows"] += 1
        else:
            intervals.append({"start_second": w["start_second"], "end_second": w["end_second"],
                              "max_probability": w["probability"], "windows": 1})
    return intervals


def analyze_recording(reader, score, spec, threshold, batch_size=16,
                      stft=_training_stft, progress=None):
    """score: array [n, 9, rows, 59] -> seizure probabilities [n]."""
    total = reader.info["n_windows"]
    windows, pending = [], []

    def flush():
        if not pending:
            return
        values = np.asarray(score(np.stack([s for _, s in pending])), dtype=float)
        if values.shape != (len(pending),) or not np.isfinite(values).all() \
                or values.min() < 0 or values.max() > 1:
            raise RuntimeError("The model returned invalid probabilities.")
        for (index, _), value in zip(pending, values):
            windows[index]["probability"] = float(value)
            windows[index]["prediction"] = int(value >= threshold)
        pending.clear()

    for index in range(total):
        start = index * WINDOW_SECONDS
        raw = reader.read(start, WINDOW_SECONDS)
        spectrogram, quality = preprocess_window(raw, reader.rate, spec.reference, stft)
        windows.append({"index": index, "start_second": start,
                        "end_second": start + WINDOW_SECONDS, "usable": quality["usable"],
                        "quality": quality["reasons"], "flat_channels": quality["flat_channels"],
                        "probability": None, "prediction": None})
        if quality["usable"]:
            pending.append((index, spec.crop(spectrogram)))
        if len(pending) == batch_size:
            flush()
        if progress:
            progress(index + 1, total)
    flush()
    scored = [w for w in windows if w["usable"]]
    intervals = merge_intervals(windows)
    return {
        "windows": windows, "intervals": intervals, "threshold": float(threshold),
        "summary": {
            "windows_total": total, "windows_scored": len(scored),
            "windows_unusable": total - len(scored),
            "windows_positive": sum(w["prediction"] for w in scored),
            "interval_count": len(intervals),
            "flagged_seconds": sum(i["end_second"] - i["start_second"] for i in intervals),
            "max_probability": max((w["probability"] for w in scored), default=None),
            "unanalysed_tail_seconds": round(
                reader.info["duration_seconds"] - total * WINDOW_SECONDS, 3),
        },
    }
