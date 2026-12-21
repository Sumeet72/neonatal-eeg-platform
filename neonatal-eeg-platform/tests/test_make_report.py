import numpy as np
import pandas as pd
import pytest

import make_report as mr


def test_unfinished_final_model_is_refused(tmp_path):
    with pytest.raises(SystemExit, match="not finished"):
        mr.verified_final(tmp_path)


def test_interval_separates_a_real_lead_from_a_tie():
    rng = np.random.default_rng(0)
    base = pd.DataFrame({"subject_id": np.repeat(np.arange(40), 50), "label": rng.random(2000) < .2})
    base["label"] = base["label"].astype(int)
    good = base.assign(probability=base["label"] * 1.0 + rng.normal(size=2000))
    poor = base.assign(probability=rng.normal(size=2000))
    low, _ = mr.lead_interval({"a": good, "b": poor}, "a", "b", draws=100)
    assert low > 0
    low, high = mr.lead_interval({"a": good, "b": good}, "a", "b", draws=20)
    assert low == high == 0
