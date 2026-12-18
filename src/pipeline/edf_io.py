"""EDF checks that give a user a clear reason, and window reading through MNE."""
import math
from pathlib import Path

from src.pipeline.spec import CHANNELS, WINDOW_SECONDS
from src.preprocessing.channel_selection import standardize_channel_names

MIN_RATE, MAX_RATE = 100, 2048
MAX_DURATION_HOURS = 48


class EDFError(ValueError):
    """A problem the user can act on. `code` is stable for the API and UI."""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        self.message = message


class _Names:
    """Lets the training channel-name cleaner run on a plain list of names."""

    def __init__(self, names):
        self.ch_names = list(names)
        self.map = {}

    def rename_channels(self, mapping):
        self.map = mapping


def channel_lookup(names):
    """Canonical channel name -> name in the file, for the 9 model channels."""
    holder = _Names(names)
    standardize_channel_names(holder)
    found = {}
    for original in names:
        clean = holder.map[original]
        if clean in CHANNELS:
            if clean in found:
                raise EDFError("duplicate_channel", f"Channel {clean} appears more than once.")
            found[clean] = original
    missing = [c for c in CHANNELS if c not in found]
    if missing:
        raise EDFError("missing_channels",
                       "The recording lacks required channels: " + ", ".join(missing) + ".")
    return found


def inspect_edf(path):
    """Read the EDF header only and check the file can be analysed."""
    path = Path(path)
    size = path.stat().st_size
    bad = EDFError("invalid_edf", "This is not a valid EDF file.")
    with path.open("rb") as handle:
        head = handle.read(256)
        if len(head) < 256 or head[:8].decode("latin-1").strip() != "0":
            raise bad
        try:
            header_bytes = int(head[184:192])
            records = int(head[236:244])
            record_seconds = float(head[244:252])
            count = int(head[252:256])
        except ValueError:
            raise bad from None
        if not 1 <= count <= 512 or header_bytes != 256 * (count + 1) \
                or not math.isfinite(record_seconds) or record_seconds <= 0:
            raise bad
        signals = handle.read(256 * count)
    if len(signals) != 256 * count:
        raise bad
    names = [signals[16 * i:16 * i + 16].decode("latin-1").strip() for i in range(count)]
    start = 216 * count
    try:
        samples = [int(signals[start + 8 * i:start + 8 * i + 8]) for i in range(count)]
    except ValueError:
        raise bad from None
    if min(samples) < 1:
        raise bad
    available = (size - header_bytes) // (2 * sum(samples))
    if records < 0:
        records = available
    if records < 1 or available < records:
        raise EDFError("truncated_edf", "The EDF file is incomplete; please export it again.")
    eeg_index = [i for i, name in enumerate(names) if "annotation" not in name.lower()]
    lookup = channel_lookup([names[i] for i in eeg_index])
    rates = {samples[names.index(original)] / record_seconds for original in lookup.values()}
    if len(rates) != 1:
        raise EDFError("mixed_sampling_rates", "The EEG channels use different sampling rates.")
    rate = rates.pop()
    if rate != int(rate) or not MIN_RATE <= rate <= MAX_RATE:
        raise EDFError("unsupported_sampling_rate",
                       f"Sampling rate {rate:g} Hz is not supported. Use a whole number "
                       f"from {MIN_RATE} to {MAX_RATE} Hz.")
    duration = records * record_seconds
    if duration < WINDOW_SECONDS:
        raise EDFError("too_short", "The recording is shorter than one 30-second window.")
    if duration > MAX_DURATION_HOURS * 3600:
        raise EDFError("too_long", f"Recordings over {MAX_DURATION_HOURS} hours are not supported.")
    return {"channels": [names[i] for i in eeg_index], "model_channels": lookup,
            "sampling_rate": rate, "duration_seconds": duration,
            "sample_count": int(round(duration * rate)),
            "n_windows": count_windows(duration)}


def count_windows(duration):
    """Same rule as scripts/build_corrected_epoch_dataset.py."""
    return int(math.floor((duration + 1e-6) / WINDOW_SECONDS))


class EDFReader:
    """Reads model channels in volts, in training order, without loading the file."""

    def __init__(self, path):
        import mne
        self.info = inspect_edf(path)
        try:
            self._raw = mne.io.read_raw_edf(str(path), preload=False, verbose="ERROR")
        except Exception as exc:
            raise EDFError("invalid_edf", "The EDF file could not be read.") from exc
        self.rate = float(self._raw.info["sfreq"])
        if self.rate != self.info["sampling_rate"]:
            self._raw.close()
            raise EDFError("mixed_sampling_rates",
                           "Another channel uses a higher sampling rate than the EEG.")
        self._picks = [self.info["model_channels"][c] for c in CHANNELS]

    def read(self, start_second, seconds, channels=None):
        picks = self._picks if channels is None else [
            self.info["model_channels"][c] for c in channels]
        start = int(round(start_second * self.rate))
        stop = min(start + int(round(seconds * self.rate)), self._raw.n_times)
        return self._raw.get_data(picks=picks, start=start, stop=stop)

    def close(self):
        self._raw.close()

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()
