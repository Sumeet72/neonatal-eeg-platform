"""Test doubles that let the pipeline run where PyTorch or MNE is not installed."""
import numpy as np

from src.pipeline.edf_io import inspect_edf
from src.pipeline.spec import CHANNELS


def numpy_stft(eeg):
    """Same definition as src/transforms/stft.py, used only in tests."""
    window = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(256) / 256)
    frames = np.lib.stride_tricks.sliding_window_view(eeg, 256, axis=-1)[:, ::128]
    power = np.abs(np.fft.rfft(frames * window, axis=-1)) ** 2
    return np.log10(power + 1e-10).transpose(0, 2, 1)


class PlainReader:
    """Small EDF sample reader with the EDFReader interface. Returns volts."""

    def __init__(self, path):
        self.info = inspect_edf(path)
        self.rate = self.info["sampling_rate"]
        n = len(self.info["channels"])
        data = np.frombuffer(open(path, "rb").read()[256 * (n + 1):], "<i2")
        data = data.reshape(-1, n, int(self.rate)).transpose(1, 0, 2).reshape(n, -1)
        order = [self.info["channels"].index(self.info["model_channels"][c]) for c in CHANNELS]
        self.data = ((data[order] + 32768.0) / 65535 * 1000 - 500) * 1e-6

    def read(self, start, seconds, channels=None):
        rows = slice(None) if channels is None else [CHANNELS.index(c) for c in channels]
        return self.data[rows, int(start * self.rate):int((start + seconds) * self.rate)]
