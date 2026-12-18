# Resources missing from GitHub

Checked on 18 December 2026 against every commit and both branches. No EEG
file, annotation file, cached tensor, prediction file or model checkpoint has
ever been committed. That is correct for EEG data: keep it out of Git.

## Needed on the training computer (do not upload)

| Resource | Expected path | Used for |
| --- | --- | --- |
| Window manifest | `results/corrected_epoch_dataset/master_epochs.csv` | All training |
| Sumit recording labels | `results/sumit_epochs.csv` | MIL bags |
| Spectrogram cache, common-average reference | `results/corrected_epoch_dataset_car/stft_cache/` | Recommended training input |
| Spectrogram cache, as recorded | `results/corrected_epoch_dataset/stft_cache/` and `results/stft_cache/` | Comparison runs |
| Nathan EDF files (79) and the three annotation CSVs | Paths in `configs/paths.yaml` | Cache check or rebuild |
| Sumit EDF files (169), `metadata.csv`, `eeg_grades.csv` | Paths in `configs/paths.yaml` | Cache check or rebuild |
| Machine-specific paths | `configs/paths.yaml` | Older dataset builders |
| Older ResNet-18 checkpoint | `results/final_model/ResNet18_final.pt` | Running the app before the final model exists |

A complete cache holds 47,015 tensors and takes about 13 GB.

## Needed for review (small, no EEG)

Run `python scripts/collect_phase1_evidence.py` and share `phase1_evidence.zip`.
It includes the prediction, fold-metric and history files of these runs, which
are described in the documents but are not on GitHub:

- `AllSumitMIL_transformer_Nathan_LOSO`, `AllSumitMIL_resnet18_Nathan_LOSO`
- `CNN_Nathan_LOSO_Pilot`, `EEGNet_Nathan_LOSO_Pilot`, `XGBoost_Nathan_Enhanced_Pilot`
- `ResNet18_loso_predictions`

## Cannot be recovered from what exists

- A checkpoint of either combined MIL run: the runner never saved one.
- The script for the 171-feature XGBoost baseline.

## Files on GitHub that are misleading

- `configs/dataset.yaml`, `model.yaml`, `preprocessing.yaml` and `training.yaml`
  are not read by any script. They list 200 Hz, a 40 Hz cut-off and a bipolar
  montage, while the code uses 256 Hz, 30 Hz and nine referential channels.
