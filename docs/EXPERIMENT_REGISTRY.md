# Experiment registry

Nothing here was rerun or changed. "Reference only" means the result must not
be presented as final-model performance.

| Run | Script | Test subjects | ROC-AUC | PR-AUC | Status |
| --- | --- | --- | --- | --- | --- |
| Baseline CNN, October | `run_cached_loso.py` at commit `85dd1dc` | 132 | 0.719 | 0.286 | Reference only: invalid Sumit window labels |
| ResNet-18, October | `run_cached_loso.py` | 132 | 0.815 | 0.459 | Reference only: same reason |
| ResNet-18 + MIL | `run_eeg_transformer_loso.py` | 79 Nathan | 0.558 | 0.148 | Reference only: no checkpoint saved |
| Transformer + MIL | `run_eeg_transformer_loso.py` | 79 Nathan | 0.547 | 0.154 | Reference only: no checkpoint saved |
| CNN pilot | `run_cnn_loso.py` | 5 Nathan | 0.649 | 0.317 | Invalid input |
| EEGNet-style pilot | `run_eegnet_loso.py` | 5 Nathan | 0.604 | 0.081 | Invalid input |
| XGBoost pilots | `run_xgboost_loso.py` | 5 Nathan | 0.443-0.479 | 0.155-0.163 | Invalid input in the surviving script |

**Invalid input:** the cache stores log10 power, where values below zero are
normal. The pilot scripts replace them with zero. The saved STFT figures in
`results/final_graphs/` show real values down to about -9.

The pilot scripts were missing from GitHub and are added here unchanged, as a
record. Do not reuse their input code.
