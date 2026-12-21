# Run guide (Windows PowerShell)

**Shortest route:** use the packaged project and follow `START_HERE.txt`.
`START.bat` opens one menu: the website, accuracy, report, training and GitHub.
The steps below do the same by hand.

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

On Windows, choice 1 in `START.bat` does all of this.
By hand, with MongoDB running on this computer:

```powershell
Copy-Item backend\.env.example backend\.env
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Paste the printed value into `JWT_SECRET` in `backend\.env`, set `MODEL_PATH`
to the final model, then:

```powershell
cd backend
python create_admin.py
uvicorn app.main:app
```

Open http://127.0.0.1:8000 for the built website. After changing the frontend,
rebuild it with `npm install`, `npm install esbuild` and `node build.mjs` in
`frontend`. API documentation: http://127.0.0.1:8000/docs

## 3b. Phone app

The Expo app in `mobile/` talks to the same server. `START.bat` option 7 (or
`python run_project.py phone`) starts the server on all network addresses,
prints `Server for the phone app: http://<laptop IP>:<port>`, and opens a second
window running `npm install` and `npx expo start --lan`. Needs Node.js LTS on the
laptop and Expo Go on the phone, both on the same private Wi-Fi. Doctors,
parents and the administrator sign in with their website accounts and get the
website's features. Video calls stay on the website (browsers allow the camera
only on localhost or https). Do not run it on public Wi-Fi.

## 4. Accounts and data

| Role | Can do |
|---|---|
| Parent | Own babies only: details, doctor link, reports, alerts, prescriptions, chat, visits |
| Doctor | Babies whose parent gave permission and whose request they accepted |
| Administrator | Accounts, doctor approval, activity log, model performance. No medical records |

Ending a doctor link removes the doctor's access at once. MongoDB collections:
`users`, `parents`, `doctors`, `babies`, `doctorAssignments`, `eegRecordings`,
`analyses`, `reports`, `conversations`, `messages`, `documents`,
`notifications`, `notificationLogs`, `medicalAlerts`, `prescriptions`,
`medicationReminders`, `reminderEvents`, `appointments`, `assistantChats`,
`auditLogs`, `otps`, `rateEvents`. Indexes are created at every start.

## 5. Before any real use

- Institutional approval, a legal review and a clinical safety review. None has been done.
- HTTPS. Browsers also need it for video calls from any other computer.
- A password on MongoDB, encrypted disks and tested backups.
- Real email (`SMTP_*`), and a TURN server in `ICE_SERVERS` for calls between networks.
- One backend process only: analyses, reminders and call rooms live inside it.

## 6. Tests

`pytest -q` runs everything. The workflow tests need MongoDB and use their own
temporary database, which they delete. Without MongoDB they are skipped.

## Note on the electrode reference

The common average removes activity that is identical on all nine electrodes.
One-sided or focal seizures are kept. If results are weak, run the same folds
with `--reference none` and compare the two summaries.
