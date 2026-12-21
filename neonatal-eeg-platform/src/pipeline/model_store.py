"""Load a checkpoint for inference and say plainly what kind of model it is."""
import hashlib
from pathlib import Path

from src.pipeline.spec import LEGACY_SPEC, InputSpec

COMBINED_FORMAT = "neonatal-combined-v1"


def build_model(name, spec, pretrained=False):
    if name == "resnet18":
        from src.models.ResNet18 import ResNet18EEG
        return ResNet18EEG(num_channels=9, num_classes=2, pretrained=pretrained)
    if name == "cnn":
        from src.models.cnn import EEGCNN
        return EEGCNN(num_channels=9, num_classes=2)
    if name == "cnn_bilstm":
        from src.models.cnn_bilstm import CNNBiLSTM
        return CNNBiLSTM(channels=9, classes=2)
    if name == "transformer":
        from src.models.eeg_transformer import EEGSpatioTemporalTransformer
        return EEGSpatioTemporalTransformer(num_frequency_bins=spec.shape[1])
    raise ValueError(f"Unknown model: {name}")


class LoadedModel:
    def __init__(self, path, device=None):
        import torch
        self._torch = torch
        path = Path(path)
        data = torch.load(path, map_location="cpu", weights_only=True)
        if data.get("format") == COMBINED_FORMAT:
            self.spec = InputSpec.from_dict(data["input_spec"])
            architecture = data["architecture"]
            self.role = data["role"]
            self.evidence_ok = bool(data.get("evidence_ok", False))
        elif data.get("model_name") == "ResNet18EEG":
            self.spec, architecture = LEGACY_SPEC, "resnet18"
            self.role, self.evidence_ok = "legacy", False
        else:
            raise ValueError("Unrecognised checkpoint format.")
        self.threshold = float(data["threshold"])
        self.architecture = architecture
        digest = hashlib.sha256(path.read_bytes()).hexdigest()[:12]
        self.version = f"{architecture}-{self.role}-{digest}"
        self.device = torch.device(device or ("cuda" if torch.cuda.is_available() else "cpu"))
        self._model = build_model(architecture, self.spec)
        self._model.load_state_dict(data["model_state_dict"])
        self._model.to(self.device).eval()

    def score(self, batch):
        torch = self._torch
        with torch.inference_mode():
            x = torch.from_numpy(batch).float().to(self.device)
            return torch.softmax(self._model(x), dim=1)[:, 1].cpu().numpy()

    def describe(self):
        notes = {
            "legacy": "Older ResNet-18. Its Sumit window labels were not valid, so it does not "
                      "meet the combined-dataset requirement and is not the final model.",
            "fold": "One cross-validation fold. For development only.",
            "final": "Final fit on both datasets." if self.evidence_ok else
                     "Final fit, but its training evidence is incomplete.",
        }
        return {"version": self.version, "architecture": self.architecture, "role": self.role,
                "is_final": self.role == "final" and self.evidence_ok,
                "threshold": self.threshold, "input": self.spec.to_dict(),
                "device": str(self.device), "note": notes[self.role]}
