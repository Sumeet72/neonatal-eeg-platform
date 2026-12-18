# Corrected Sumit epoch pipeline

These scripts create a separate corrected training manifest/cache. They do not overwrite the historical master manifest, original STFT cache, saved ResNet-18 checkpoint, or old result tables.

## Why this is necessary

The Sumit table contains 169 one-hour EDF recordings. Its `seizures_YN` field is recording-level, not a list of seizure start/end times. The old master-builder assigned one 30-second interval based on `epoch_number` and created only one row for each recording. That does not construct the intended event-aligned 30-second training windows.

This corrected epoch-level experiment preserves the existing Nathan annotated epochs, expands recordings marked `N` into non-overlapping 30-second windows, and excludes the recordings marked `Y` because their event intervals are not available in this metadata. This avoids inventing seizure-positive 30-second labels.

**Important limitation:** this adds Sumit normal windows but no Sumit seizure-positive windows. Therefore, the outer test folds are restricted to Nathan subjects while Sumit negatives can be included in the training/validation pool. This is more interpretable than pooling performance over all Sumit-negative test subjects, but it is not a complete cross-dataset evaluation. For a fair final model comparison, evaluate baseline and Transformer using the same corrected manifest, split policy, and test subjects.

## Install these additive scripts

Extract the zip into the repository root, preserving the `scripts/` and `docs/` folders. Then, from the repository root with `.venv` activated, run:

```powershell
python -m scripts.build_corrected_epoch_dataset
python -m scripts.cache_corrected_stft_dataset
python -m scripts.patch_transformer_runner_paths
```

The first command writes `results/corrected_epoch_dataset/master_epochs.csv` and audit CSVs. The second writes corrected cache metadata and new Sumit tensors under `results/corrected_epoch_dataset/stft_cache/`, reusing existing Nathan tensor files read-only. It can be rerun to retry missing windows. The third command updates the Transformer runner to allow alternate inputs/outputs and saves a `.bak` copy first.

## Run a one-fold pilot

Only start after the corrected STFT cache reports zero missing windows. In PowerShell:

```powershell
$env:TRANSFORMER_METADATA_FILE = "results/corrected_epoch_dataset/stft_cache/metadata.csv"
$env:TRANSFORMER_OUTPUT_DIR = "results/corrected_epoch_dataset/EEGTransformer_LOSO_NathanTest"
$env:TRANSFORMER_TEST_DATASET = "nathan"
$env:MAX_LOSO_FOLDS = "1"
$env:TRANSFORMER_EPOCHS = "2"
$env:TRANSFORMER_PATIENCE = "1"
python -m scripts.run_eeg_transformer_loso
```

This performs one Nathan-held-out fold as an initial training pilot. It is **not** the full LOSO experiment. Check GPU memory, loss curves, fold output, and training time before increasing `MAX_LOSO_FOLDS`.

To restore the Transformer runner before the environment-variable patch, copy `scripts/run_eeg_transformer_loso.py.pre_corrected_paths.bak` over `scripts/run_eeg_transformer_loso.py`.
