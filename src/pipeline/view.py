"""Reduce a signal for display without hiding spikes."""
import numpy as np


def envelope(data, rate, start, names, points=1500):
    """Minimum and maximum of each time bin, so short peaks stay visible."""
    data = np.nan_to_num(data - np.nanmean(data, axis=1, keepdims=True))
    n = data.shape[1]
    bins = min(points, n)
    edges = np.linspace(0, n, bins, endpoint=False).astype(int)
    low = np.minimum.reduceat(data, edges, axis=1)
    high = np.maximum.reduceat(data, edges, axis=1)
    return {"time": np.round(start + edges / rate, 4).tolist(), "seconds": n / rate,
            "channels": [{"name": name, "low": np.round(a, 2).tolist(),
                          "high": np.round(b, 2).tolist()}
                         for name, a, b in zip(names, low, high)]}
