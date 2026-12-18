# Run guide (Windows PowerShell)

## 1. Set up

```powershell
cd "C:\Users\Sumeet Mangat\OneDrive\Desktop\neonatal-eeg-platform"
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt scikit-learn pytest httpx
pytest -q -rs
```

`pip` keeps the installed CUDA build of PyTorch. `pytest` should report no
skipped tests here; the skipped ones need PyTorch, MNE or FastAPI.

## 2. Train the combined model

Run these in order. Nothing replaces an earlier experiment.

```powershell
python -m scripts.check_cache --reference car
python -m scripts.train_combined fold --model resnet18 --fold 0 --name resnet18_s42
```

Check the first fold before continuing. Its `ledger.json` shows what each
dataset contributed. Then finish the other folds and read the summary:

```powershell
1..4 | ForEach-Object { python -m scripts.train_combined fold --model resnet18 --fold $_ --name resnet18_s42 }
python -m scripts.train_combined summary --name resnet18_s42
```

Repeat with `--model cnn --name cnn_s42` and other seeds. Choose the setup
using `mean_subject_pr_auc`, with its confidence interval. Then fit on all data:

```powershell
python -m scripts.train_combined final --name resnet18_s42
python -m scripts.verify_final_model results/combined/resnet18_s42/final
```

The last command must print `RESULT: PASSED`. It fails if any Nathan window,
Sumit non-seizure window or positive Sumit recording did not contribute, or if
an unknown window was used with a window label.

If you compare several setups, report that. The cross-validation score of the
winner is slightly optimistic, because the same subjects were used to choose it.

## 3. Start the app

```powershell
Copy-Item backend\.env.example backend\.env
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Paste the printed value into `JWT_SECRET` in `backend\.env`. `MODEL_PATH`
starts with the older ResNet-18, which the app labels as not final. After
training, change it to `results/combined/resnet18_s42/final/model.pt`.

```powershell
cd backend
python create_doctor.py
uvicorn app.main:app
```

In a second window:

```powershell
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. For a demo without patient data, create a synthetic
recording with `python -m scripts.make_demo_edf demo.edf --minutes 10`. The
model's scores on it have no medical meaning.

API documentation: http://127.0.0.1:8000/docs

## 4. Deploy

- Use HTTPS, a fixed `JWT_SECRET`, and `SEED_DEMO_USER=false`.
- Build the frontend with `VITE_API_URL` set to the API address: `npm run build`.
- Set `FRONTEND_ORIGINS` to the exact site address.
- Run one backend process: analyses are queued inside it.
- For PostgreSQL, set `DATABASE_URL=postgresql+psycopg://...`.
- Do not use real patient data until your institution has approved the setup.
