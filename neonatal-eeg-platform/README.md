# Neonatal EEG Seizure Detection Platform

A research prototype for neonatal EEG analysis and seizure-epoch classification using signal preprocessing, short-time Fourier transform (STFT) features, and deep learning.

> **Research-use disclaimer:** This project is not a clinically validated medical device. Its predictions must not be used to diagnose or treat a newborn. Clinical use would require independent external validation, qualified EEG review, and the applicable regulatory process.

## Current status

- **Start:** double-click `START.bat`. One menu opens the website, shows accuracy, makes the report, trains the models and saves to GitHub. See [START_HERE.txt](START_HERE.txt).
- **Final result:** three models, trained on both datasets with five subject-separated folds and tested on 79 Nathan babies (26,735 windows) they had not seen:

  | Model | Accuracy | Sensitivity | Specificity | Precision | F1 | ROC-AUC | PR-AUC | False alarms per hour |
  |---|---:|---:|---:|---:|---:|---:|---:|---:|
  | **CNN (used in the app)** | 89.96% | 54.36% | 95.14% | 61.93% | 57.90% | 0.847 | 0.608 | 3.14 |
  | ResNet-18 | 86.67% | 52.80% | 91.59% | 47.75% | 50.15% | 0.830 | 0.584 | 6.42 |
  | CNN-BiLSTM | 89.46% | 51.59% | 94.97% | 59.86% | 55.42% | 0.794 | 0.501 | 3.61 |

  Always answering "no seizure" gives 87.30% accuracy and finds nothing, so read accuracy together with sensitivity and ROC-AUC. The app's model was chosen on these same folds, so its scores are slightly optimistic. Training data and fold checkpoints are not stored in Git.
- The website connects doctors and parents: accounts with email codes, doctor links, EEG review, approved reports, chat, alerts, prescriptions, reminders and video calls, on FastAPI and MongoDB. See [docs/RUN_GUIDE.md](docs/RUN_GUIDE.md).
- A phone app (Expo / React Native, in `mobile/`, first built by Smily Saini) does what the website does for doctors, parents and the administrator, against the same server: accounts with email codes, patients and link requests, EEG upload, analysis, viewer with spectrogram and bands, report writing and approval, alerts, prescriptions, reminders, appointments, messages with files, notifications, the word assistant, and doctor approval. Video calls stay on the website. START.bat option 7 starts it.
- The October ResNet-18 result below is a reference only. Its Sumit windows had recording-level labels on arbitrary 30-second segments, so it does not meet the combined-dataset requirement.
- Missing files: [docs/RESOURCES_NEEDED.md](docs/RESOURCES_NEEDED.md). Past runs: [docs/EXPERIMENT_REGISTRY.md](docs/EXPERIMENT_REGISTRY.md).

## Project overview

The project combines the **Nathan/Helsinki** and **Sumit/O'Toole** datasets as required by the project specification. It processes EEG recordings into 30-second epochs, transforms each epoch into a multi-channel log-power STFT representation, trains classifiers, and evaluates generalization using Leave-One-Subject-Out (LOSO) cross-validation.

### Combined dataset summary

| Item | Count |
|---|---:|
| Subjects / babies | 132 |
| EEG epochs | 26,904 |
| Normal epochs | 23,505 |
| Seizure epochs | 3,399 |

The datasets are imbalanced. The Sumit/O'Toole dataset contributes 169 epochs, including 3 official seizure-positive epochs, so its direct contribution to seizure learning is limited. The combined dataset remains part of the main experiment.

## Earlier experiment (October): adapted ResNet-18

ResNet-18 was adapted to accept the project's 9-channel STFT input. The baseline is a custom EEG-CNN. Both were compared using the same combined dataset, 132-subject LOSO evaluation, and the reported operating threshold of 0.40.

| Metric | Baseline EEG-CNN | ResNet-18 |
|---|---:|---:|
| Accuracy | 76.39% | **80.55%** |
| Sensitivity / Recall | 52.49% | **61.55%** |
| Specificity | 79.85% | **83.29%** |
| Precision | 27.36% | **34.76%** |
| F1-score | 35.97% | **44.43%** |
| ROC-AUC | 0.7191 | **0.8153** |
| PR-AUC | 0.2863 | **0.4590** |

ResNet-18 improves all reported metrics at this threshold. However, precision remains limited and the false-positive count is substantial; this should be presented as a promising academic research prototype, not a clinical-grade detector.

### ResNet-18 confusion counts at threshold 0.40

| | Predicted normal | Predicted seizure |
|---|---:|---:|
| Actual normal | 19,578 | 3,927 |
| Actual seizure | 1,307 | 2,092 |

**Interpretation note:** because 87.4% of the combined epochs are normal, accuracy alone is not an adequate model-quality measure. Sensitivity, precision, F1, ROC-AUC and PR-AUC should be considered together. Threshold choice should ideally be made on validation data only; selecting a threshold from pooled held-out test predictions can introduce test-set selection bias.

## Data representation and preprocessing

- Input tensor shape: **(9, 129, 59)** — 9 EEG channels, 129 frequency bins, and 59 time bins.
- Selected EEG channels: F3, F4, C3, C4, O1, O2, T3, T4, Cz.
- Target sampling rate: 256 Hz.
- Epoch duration: 30 seconds (7,680 samples per channel).
- STFT: 256-sample FFT/window, 128-sample hop, Hann window, `center=False`.
- Features: log power, `log10(power + 1e-10)`.
- Imbalance handling: weighted cross-entropy loss.
- Evaluation: subject-level Leave-One-Subject-Out cross-validation.

## Repository structure

```text
configs/             YAML model, data, preprocessing and training settings
scripts/             Dataset audit/build, STFT caching, LOSO and test scripts
src/data/            EEG and cached-dataset loaders
src/preprocessing/   Filtering, resampling, channel selection and epoching
src/transforms/      STFT transform
src/models/cnn.py    Baseline EEG-CNN
src/training/        LOSO and loss utilities
src/evaluation/      Metrics, ROC and evaluation report utilities
docs/                ML methodology and experimental results
requirements.txt     Python dependencies
```

The full experimental methodology, metric definitions, confusion counts, limitations and next steps are documented in [docs/ML_METHODOLOGY_AND_RESULTS.md](docs/ML_METHODOLOGY_AND_RESULTS.md).

## Setup

Use a supported Python environment and install dependencies:

```bash
python -m venv .venv
```

Windows PowerShell:

```powershell
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python scripts/check_environment.py
```

Dataset paths are machine-specific. Keep local absolute paths in an untracked `configs/paths.yaml` file or set paths through your local environment; do not commit personal directory paths. Do not commit raw EDF recordings, the generated STFT tensor cache, virtual environments, or model checkpoint files.

Run repository scripts from the project root with module execution where appropriate, for example:

```powershell
python -m scripts.test_real_preprocessing
python -m scripts.run_cached_loso
```

The LOSO command can take substantial time and requires the datasets plus the generated cache. Do not run it just to view the documented results.

## Pure EEG Transformer experiment

A separate **pure factorized spatio-temporal Transformer** has been added; it contains no CNN/convolution layers.

- Model: `src/models/eeg_transformer.py`
- LOSO runner: `scripts/run_eeg_transformer_loso.py`
- Experiment guide: [docs/EEG_TRANSFORMER_EXPERIMENT.md](docs/EEG_TRANSFORMER_EXPERIMENT.md)

The model accepts the existing `(9, 129, 59)` log-power STFT input. It projects each channel/time-frame spectrum to a token, applies temporal self-attention per channel, and then applies channel self-attention per time frame. The initial configuration uses embedding dimension 64, four attention heads, two temporal encoder layers, one channel encoder layer, and dropout 0.20.

Run the model shape/gradient smoke test from the repository root:

```powershell
python -m src.models.eeg_transformer
```

Run one LOSO outer fold first (pilot only):

```powershell
$env:MAX_LOSO_FOLDS = "1"
python -m scripts.run_eeg_transformer_loso
```

After that succeeds, run or resume the full experiment across 132 subjects:

```powershell
$env:MAX_LOSO_FOLDS = "132"
python -m scripts.run_eeg_transformer_loso
```

The runner uses the existing STFT cache and writes predictions, fold metrics, training histories, and a pooled summary to `results/EEGTransformer_LOSO/`. A summary marked `partial_loso_pilot` is not a completed LOSO result. It selects a threshold on validation-subject predictions within each fold, then applies it to that fold's held-out subject.

**Data-label caveat:** before interpreting or publishing the new Transformer results, confirm that Sumit recording-level seizure labels correspond to the selected 30-second cached segment. Consistent labels between cache and master CSV do not prove time-localized ground-truth validity.

## Evaluation figures

The following plots are generated by the local evaluation/visualization scripts. Commit these PNG files from `results/final_graphs/` to display them here:

- [ROC curve](results/final_graphs/01_ROC_curve.png)
- [Precision–Recall curve](results/final_graphs/02_precision_recall_curve.png)
- [Confusion matrix at threshold 0.40](results/final_graphs/03_confusion_matrix_threshold_040.png)
- [Sensitivity and specificity by threshold](results/final_graphs/04_sensitivity_specificity_vs_threshold.png)
- [F1-score by threshold](results/final_graphs/05_f1_vs_threshold.png)
- [CNN vs ResNet-18 comparison](results/final_graphs/06_CNN_vs_ResNet18.png)
- [Training loss](results/final_graphs/07_training_loss.png)
- [Training accuracy](results/final_graphs/08_training_accuracy.png)
- [Normal EEG STFT example](results/final_graphs/09_normal_STFT_example.png)
- [Seizure EEG STFT example](results/final_graphs/10_seizure_STFT_example.png)

Training charts show training-set history only; validation curves were not saved for the final all-data fit.

## Outputs and reproducibility

Small, shareable output artifacts such as final plots, summary CSVs and training history can be committed after reviewing them for privacy and consistency. The trained checkpoint (`*.pt` / `*.pth`), raw EEG, cached tensors, and per-epoch prediction dumps should remain out of Git by default. The inference checkpoint can be recreated by running the training workflow on an authorized local copy of the data.

## Limitations and next steps

1. Address the substantial false-positive burden and modest seizure precision.
2. Choose the operating threshold on validation data only and evaluate once on held-out subjects.
3. Add event-level metrics such as seizure-event sensitivity, false alarms per hour, and detection latency.
4. Save validation curves and assess overfitting explicitly.
5. Perform independent external validation and obtain expert clinical evaluation before considering clinical use.

## Acknowledgment

The project uses the Nathan/Helsinki and Sumit/O'Toole EEG datasets. Follow the original dataset licences, access terms, and citation requirements when obtaining or reusing data.
