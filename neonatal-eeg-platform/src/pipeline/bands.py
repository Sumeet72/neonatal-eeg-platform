"""Power in each EEG frequency band, with plain descriptions for newborn EEG.

Band limits are the ones this application calculates with. Descriptions follow
the IFCN glossary (Kane et al., 2017) and a delta-brush review (Whitehead et
al., 2017). They describe patterns and never say that a baby is well or unwell.
"""
import numpy as np
from scipy.signal import welch

GLOSSARY = {"label": "Kane et al. 2017, IFCN EEG glossary",
            "url": "https://pmc.ncbi.nlm.nih.gov/articles/PMC6123891"}
BRUSHES = {"label": "Whitehead et al. 2017, delta brush review",
           "url": "https://pmc.ncbi.nlm.nih.gov/articles/PMC6123866"}
TOTAL = (0.5, 30.0)
BANDS = [
    {"key": "delta", "name": "Delta", "low": 0.5, "high": 4.0,
     "represents": "The slowest waves, up to 4 per second.",
     "newborn": "Delta and theta make up most of the mixed activity seen in term newborns when "
                "awake or in active sleep. Delta is also the slow part of a delta brush, a normal "
                "pattern in preterm babies that becomes rare around term.",
     "caution": "Movement, breathing and sweating can also add slow activity.",
     "sources": [GLOSSARY, BRUSHES]},
    {"key": "theta", "name": "Theta", "low": 4.0, "high": 8.0,
     "represents": "Slow waves, 4 to 8 per second.",
     "newborn": "Part of the normal mixed background activity of term newborns, together with "
                "delta.",
     "caution": "Compare with the baby's age, sleep state and the other side of the head.",
     "sources": [GLOSSARY]},
    {"key": "alpha", "name": "Alpha", "low": 8.0, "high": 13.0,
     "represents": "Medium-speed waves, 8 to 13 per second.",
     "newborn": "This is a frequency range, not the adult \"alpha rhythm\". Near term, the fast "
                "part of a delta brush peaks at about 10-15 Hz, so it can appear here.",
     "caution": "Do not read it as an adult waking rhythm.",
     "sources": [GLOSSARY, BRUSHES]},
    {"key": "beta", "name": "Beta", "low": 13.0, "high": 30.0,
     "represents": "Fast waves, 13 to 30 per second.",
     "newborn": "Low fast activity can ride on slower waves. In preterm babies the fast part of a "
                "delta brush is often in this range.",
     "caution": "Muscle activity and electrical noise also appear here. The IFCN glossary starts "
                "beta at 14 Hz; this application starts it at 13 Hz so that no gap is left.",
     "sources": [GLOSSARY, BRUSHES]},
]


def band_powers(microvolts, rate, names):
    """Per channel and band: power (uV^2), RMS amplitude (uV) and share of 0.5-30 Hz power."""
    x = np.asarray(microvolts, dtype=float)
    if x.ndim != 2 or x.shape[1] < 4 * rate:
        raise ValueError("At least 4 seconds of signal are needed.")
    channels = []
    for name, signal in zip(names, x):
        if not np.isfinite(signal).all() or np.ptp(signal) == 0:
            channels.append({"channel": name, "usable": False, "bands": {}})
            continue
        f, density = welch(signal, fs=rate, nperseg=int(4 * rate), detrend="linear")
        step = f[1] - f[0]

        def power(low, high):
            return float(density[(f >= low) & (f < high)].sum() * step)
        total = power(*TOTAL)
        channels.append({"channel": name, "usable": True, "bands": {
            b["key"]: {"power_uv2": round(power(b["low"], b["high"]), 3),
                       "rms_uv": round(power(b["low"], b["high"]) ** 0.5, 2),
                       "share": round(power(b["low"], b["high"]) / total, 4) if total else None}
            for b in BANDS}})
    return {"definitions": BANDS, "channels": channels,
            "method": "Welch power spectrum, 4-second Hann segments, signal as recorded"}


def summarise(result):
    """Median over usable channels, for a report table."""
    rows = []
    for b in result["definitions"]:
        values = [c["bands"][b["key"]] for c in result["channels"] if c["usable"]]
        if values:
            rows.append({"band": b["name"], "range": f"{b['low']:g}-{b['high']:g} Hz",
                         **{k: float(np.median([v[k] for v in values]))
                            for k in ("power_uv2", "rms_uv", "share")}})
    return rows
