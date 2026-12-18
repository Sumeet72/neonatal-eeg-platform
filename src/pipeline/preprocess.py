"""Turn one raw 30-second window into the cached training representation.

The steps and their order match scripts/cache_corrected_stft_dataset.py
(reference="car") and scripts/predict_edf.py (reference="none"), and reuse the
same filter, resampler, normaliser and STFT functions.
"""
import numpy as np

from src.pipeline.spec import FULL_SHAPE, TARGET_RATE, WINDOW_SECONDS
from src.preprocessing.filtering import bandpass_filter
from src.preprocessing.normalization import zscore_normalize
from src.preprocessing.resampling import resample_eeg

SAMPLES = TARGET_RATE * WINDOW_SECONDS
FLAT_UV = 0.1            # a channel quieter than this after filtering is flat
MAX_FLAT_CHANNELS = 4    # more than this of 9 and the window is not scored
MAX_PAUSE_FRACTION = 0.2  # recording pauses: no channel changes between samples


def _training_stft(eeg):
    import torch
    from src.transforms.stft import eeg_to_stft, log_power
    _, _, power = eeg_to_stft(torch.from_numpy(eeg).float(), sampling_rate=TARGET_RATE)
    return log_power(power).cpu().numpy()


def window_quality(raw_volts, filtered_volts):
    """Report signal problems. Unusable windows are shown as gaps, never scored."""
    if not np.isfinite(raw_volts).all():
        return {"usable": False, "reasons": ["invalid samples"], "flat_channels": [],
                "pause_fraction": 0.0, "rms_uv": []}
    paused = float(np.all(np.diff(raw_volts, axis=1) == 0, axis=0).mean())
    rms = filtered_volts.std(axis=1) * 1e6
    flat = np.flatnonzero(rms < FLAT_UV).tolist()
    reasons = []
    if len(flat) > MAX_FLAT_CHANNELS:
        reasons.append("too many flat channels")
    if paused > MAX_PAUSE_FRACTION:
        reasons.append("recording pause")
    return {"usable": not reasons, "reasons": reasons, "flat_channels": flat,
            "pause_fraction": paused, "rms_uv": [round(float(v), 3) for v in rms]}


def preprocess_window(raw_volts, rate, reference, stft=_training_stft):
    """[9, samples] in volts -> (log-power [9, 129, 59] or None, quality)."""
    raw_volts = np.asarray(raw_volts)
    if raw_volts.ndim != 2 or raw_volts.shape[0] != FULL_SHAPE[0]:
        raise ValueError(f"Expected 9 channels, received shape {raw_volts.shape}.")
    if not np.isfinite(raw_volts).all():
        return None, window_quality(raw_volts, None)
    eeg = bandpass_filter(raw_volts, rate)
    eeg = resample_eeg(eeg, rate, TARGET_RATE)
    if eeg.shape[1] < SAMPLES:
        eeg = np.pad(eeg, ((0, 0), (0, SAMPLES - eeg.shape[1])))
    eeg = eeg[:, :SAMPLES]
    quality = window_quality(raw_volts, eeg)
    if reference == "car":
        eeg = eeg - np.mean(eeg, axis=0, keepdims=True)
    elif reference != "none":
        raise ValueError(f"Unknown reference: {reference}")
    spectrogram = np.asarray(stft(zscore_normalize(eeg)), dtype=np.float32)
    if spectrogram.shape != FULL_SHAPE or not np.isfinite(spectrogram).all():
        raise RuntimeError(f"Unexpected spectrogram: {spectrogram.shape}")
    return spectrogram, quality
