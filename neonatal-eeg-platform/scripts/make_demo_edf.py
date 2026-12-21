"""Write a synthetic EDF for demos and tests. It contains no patient data.

    python -m scripts.make_demo_edf demo.edf --minutes 5
"""
import argparse
from pathlib import Path

import numpy as np

from src.pipeline.spec import CHANNELS


LEFT = [CHANNELS.index(c) for c in ("F3", "C3", "O1", "T3")]


def synthetic_signal(seconds, rate, seed=0, rhythmic=((60, 120),), pauses=()):
    """Noise with an EEG-like spectrum, a rhythmic 2 Hz burst and optional pauses, in uV."""
    rng = np.random.default_rng(seed)
    n = int(seconds * rate)
    freq = np.fft.rfftfreq(n, 1 / rate)
    shape = np.where(freq > 0, 1 / np.maximum(freq, 0.5), 0)
    spectrum = shape * (rng.normal(size=(9, freq.size)) + 1j * rng.normal(size=(9, freq.size)))
    x = np.fft.irfft(spectrum, n)
    x = x / x.std(axis=1, keepdims=True) * 20
    t = np.arange(n) / rate
    for start, stop in rhythmic:
        # Left side only. A burst identical on all channels would vanish in the common average.
        inside = (t >= start) & (t < stop)
        x[np.ix_(LEFT, np.flatnonzero(inside))] += 60 * np.sin(2 * np.pi * 2 * t[inside])
    for start, stop in pauses:
        x[:, (t >= start) & (t < stop)] = 0
    return x


def write_edf(path, signal_uv, rate, names=None, limit_uv=500.0):
    """Minimal EDF writer: 1-second records, 16-bit samples."""
    names = names or [f"EEG {c}-REF" for c in CHANNELS]
    n, records = len(names), signal_uv.shape[1] // rate

    def field(value, width):
        return str(value)[:width].ljust(width).encode("ascii")

    head = (field("0", 8) + field("X X X X", 80) + field("Startdate 01-JAN-2000 X DEMO X", 80)
            + field("01.01.00", 8) + field("00.00.00", 8) + field(256 * (n + 1), 8)
            + field("", 44) + field(records, 8) + field(1, 8) + field(n, 4))
    columns = [(names, 16), ([""] * n, 80), (["uV"] * n, 8), ([-limit_uv] * n, 8),
               ([limit_uv] * n, 8), ([-32768] * n, 8), ([32767] * n, 8), ([""] * n, 80),
               ([rate] * n, 8), ([""] * n, 32)]
    head += b"".join(field(v, width) for values, width in columns for v in values)
    digital = np.round((signal_uv[:, :records * rate] + limit_uv) / (2 * limit_uv) * 65535 - 32768)
    digital = np.clip(digital, -32768, 32767).astype("<i2")
    body = digital.reshape(n, records, rate).transpose(1, 0, 2).tobytes()
    Path(path).write_bytes(head + body)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("output")
    parser.add_argument("--minutes", type=float, default=5)
    parser.add_argument("--rate", type=int, default=256)
    args = parser.parse_args()
    write_edf(args.output, synthetic_signal(args.minutes * 60, args.rate, pauses=((180, 215),)),
              args.rate)
    print(f"Wrote synthetic demo recording: {args.output}")
