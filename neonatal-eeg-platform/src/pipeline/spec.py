"""What the model input is. Stored in every checkpoint and checked at load time."""
from dataclasses import asdict, dataclass

from src.preprocessing.channel_selection import COMMON_CHANNELS
from src.preprocessing.filtering import FILTER_ORDER, HIGH_CUTOFF, LOW_CUTOFF

CHANNELS = tuple(COMMON_CHANNELS)
TARGET_RATE = 256
WINDOW_SECONDS = 30
FULL_SHAPE = (9, 129, 59)
UNKNOWN_LABEL = -1


@dataclass(frozen=True)
class InputSpec:
    """reference: "none" = as recorded, "car" = common average of the 9 channels.

    Frequency rows are 1 Hz apart. Rows above 30 lie outside the band-pass
    filter and mostly carry equipment differences, so new models drop them.
    """
    reference: str = "car"
    first_row: int = 1
    last_row: int = 30

    def __post_init__(self):
        if self.reference not in ("none", "car"):
            raise ValueError(f"Unknown reference: {self.reference}")
        if not 0 <= self.first_row <= self.last_row < FULL_SHAPE[1]:
            raise ValueError("Frequency rows are out of range.")

    @property
    def shape(self):
        return (len(CHANNELS), self.last_row - self.first_row + 1, FULL_SHAPE[2])

    def crop(self, spectrogram):
        """Select rows from [..., channel, frequency, time]."""
        return spectrogram[..., self.first_row:self.last_row + 1, :]

    def to_dict(self):
        return {**asdict(self), "channels": list(CHANNELS), "rate": TARGET_RATE,
                "window_seconds": WINDOW_SECONDS,
                "filter": [LOW_CUTOFF, HIGH_CUTOFF, FILTER_ORDER]}

    @classmethod
    def from_dict(cls, data):
        spec = cls(data["reference"], int(data["first_row"]), int(data["last_row"]))
        if spec.to_dict() != {**data, "channels": list(data["channels"]),
                              "filter": list(data["filter"])}:
            raise ValueError("The checkpoint was trained with different preprocessing "
                             "from the code in this repository.")
        return spec


# results/final_model/ResNet18_final.pt: as-recorded reference, all rows.
LEGACY_SPEC = InputSpec("none", 0, 128)
