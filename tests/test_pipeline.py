import numpy as np
import pytest

from scripts.make_demo_edf import synthetic_signal, write_edf
from src.pipeline.analyze import analyze_recording, merge_intervals
from src.pipeline.edf_io import EDFError, inspect_edf
from src.pipeline.preprocess import preprocess_window
from src.pipeline.spec import CHANNELS, FULL_SHAPE, LEGACY_SPEC, InputSpec
from tests.helpers import PlainReader, numpy_stft


def make(tmp_path, seconds=120, rate=256, names=None, **kw):
    path = tmp_path / "demo.edf"
    signal = synthetic_signal(seconds, rate, **kw)
    if names is not None and len(names) != 9:
        signal = np.resize(signal, (len(names), signal.shape[1]))
    write_edf(path, signal, rate, names)
    return path


def test_header_and_exact_window_count(tmp_path):
    info = inspect_edf(make(tmp_path, seconds=120))
    assert info["n_windows"] == 4            # not 3: the last full window is kept
    assert info["sampling_rate"] == 256 and info["duration_seconds"] == 120


@pytest.mark.parametrize("change,code", [
    (lambda b: b"hello", "invalid_edf"),
    (lambda b: b"1" + b[1:], "invalid_edf"),
    (lambda b: b[:-5000], "truncated_edf"),
    (lambda b: b[:300], "invalid_edf"),
])
def test_damaged_files(tmp_path, change, code):
    path = make(tmp_path)
    path.write_bytes(change(path.read_bytes()))
    with pytest.raises(EDFError) as error:
        inspect_edf(path)
    assert error.value.code == code


def test_unusable_recordings(tmp_path):
    cases = [(dict(names=[f"EEG {c}-REF" for c in CHANNELS[:8]]), "missing_channels"),
             (dict(rate=64), "unsupported_sampling_rate"), (dict(seconds=20), "too_short")]
    for kwargs, code in cases:
        with pytest.raises(EDFError) as error:
            inspect_edf(make(tmp_path, **kwargs))
        assert error.value.code == code


@pytest.mark.parametrize("rate", [200, 256])
@pytest.mark.parametrize("reference", ["none", "car"])
def test_window_shape_for_both_dataset_rates(rate, reference):
    raw = synthetic_signal(30, rate) * 1e-6
    spectrogram, quality = preprocess_window(raw, rate, reference, numpy_stft)
    assert spectrogram.shape == FULL_SHAPE and quality["usable"]
    assert (spectrogram < 0).any(), "log power must keep its negative values"


def test_car_removes_the_recording_reference():
    raw = synthetic_signal(30, 256, rhythmic=()) * 1e-6
    shifted = raw - raw[2:4].mean(axis=0)     # re-reference to mean of C3 and C4
    a, _ = preprocess_window(raw, 256, "car", numpy_stft)
    b, _ = preprocess_window(shifted, 256, "car", numpy_stft)
    c, _ = preprocess_window(shifted, 256, "none", numpy_stft)
    crop = InputSpec().crop
    assert np.abs(crop(a) - crop(b)).max() < 1e-2
    assert np.abs(crop(c)[2] - crop(c)[3]).max() < 1e-2   # C3 and C4 look identical without CAR


def test_spec_refuses_changed_preprocessing():
    data = InputSpec().to_dict()
    assert InputSpec.from_dict(data) == InputSpec()
    assert InputSpec().shape == (9, 30, 59) and LEGACY_SPEC.shape == FULL_SHAPE
    with pytest.raises(ValueError):
        InputSpec.from_dict({**data, "filter": [0.5, 40.0, 4]})


def test_full_recording_keeps_gaps_visible(tmp_path):
    reader = PlainReader(make(tmp_path, seconds=195, rhythmic=((60, 120),), pauses=((120, 150),)))
    seen = []

    def score(batch):          # test double: share of power near 2 Hz
        seen.append(batch.shape)
        return (batch[:, :, 1].mean(axis=(1, 2)) > 3.2).astype(float) * 0.9

    result = analyze_recording(reader, score, InputSpec("none"), 0.5, batch_size=4,
                               stft=numpy_stft)
    assert [w["usable"] for w in result["windows"]] == [True, True, True, True, False, True]
    assert result["windows"][4]["probability"] is None
    assert result["summary"]["windows_scored"] == 5
    assert result["summary"]["unanalysed_tail_seconds"] == 15
    assert [s[1:] for s in seen] == [(9, 30, 59), (9, 30, 59)]


def test_intervals_break_at_unusable_windows():
    def w(i, p):
        return {"start_second": i * 30, "end_second": i * 30 + 30, "prediction": p,
                "probability": None if p is None else 0.1 + 0.8 * p}
    merged = merge_intervals([w(0, 1), w(1, 1), w(2, None), w(3, 1), w(4, 0)])
    assert [(m["start_second"], m["end_second"]) for m in merged] == [(0, 60), (90, 120)]


def test_invalid_model_output_is_an_error(tmp_path):
    reader = PlainReader(make(tmp_path, seconds=60))
    with pytest.raises(RuntimeError):
        analyze_recording(reader, lambda b: np.full(len(b), np.nan), InputSpec(), 0.5,
                          stft=numpy_stft)


def test_numpy_stft_matches_training_stft():
    pytest.importorskip("torch")
    from src.pipeline.preprocess import _training_stft
    x = synthetic_signal(30, 256).astype(np.float32) / 20
    assert np.abs(_training_stft(x)[:, 1:31] - numpy_stft(x)[:, 1:31]).max() < 1e-2


def test_real_reader_matches_plain_reader(tmp_path):
    pytest.importorskip("mne")
    from src.pipeline.edf_io import EDFReader
    path = make(tmp_path, seconds=90)
    with EDFReader(path) as real:
        assert np.allclose(real.read(30, 30), PlainReader(path).read(30, 30), atol=1e-10)
