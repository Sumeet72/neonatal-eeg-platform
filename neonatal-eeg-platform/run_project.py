"""Everything behind START.bat: website, results, report, training and GitHub.

Your original project folder is only read. Its data folders are linked here,
not copied, and every new result is written inside this folder.
"""
import argparse
import csv
import ctypes
import hashlib
import json
import os
import secrets
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEFAULT_SOURCE = Path.home() / "OneDrive/Desktop/neonatal-eeg-platform"
REMEMBER = HERE / ".original_project.txt"
LINKS = ["corrected_epoch_dataset", "corrected_epoch_dataset_car", "stft_cache"]
CACHES = {"car": "corrected_epoch_dataset_car", "none": "corrected_epoch_dataset"}
IMPORTS = ("torch", "torchvision", "mne", "numpy", "scipy", "pandas", "sklearn", "fastapi",
           "uvicorn", "pymongo", "tzdata", "pydantic_settings", "multipart", "jose", "passlib", "bcrypt",
           "reportlab", "email_validator", "pytest", "httpx")


NAMES = {"resnet18": "ResNet-18", "cnn": "CNN", "cnn_bilstm": "CNN-BiLSTM",
         "transformer": "Transformer"}
COMPARED = ("resnet18", "cnn", "cnn_bilstm")


def combined():
    return HERE / "results/combined"


class Stop(Exception):
    """A problem explained in plain words."""


def say(text):
    print(f"\n=== {text}", flush=True)


def run(args, failure, cwd=HERE):
    """Run a Python command, show its output, and keep a copy in logs/."""
    logs = HERE / "logs"
    logs.mkdir(exist_ok=True)
    env = {**os.environ, "PYTHONUTF8": "1", "PYTHONUNBUFFERED": "1"}
    with (logs / "latest.log").open("a", encoding="utf-8") as log:
        log.write(f"\n\n##### {datetime.now():%Y-%m-%d %H:%M:%S} {' '.join(map(str, args))}\n")
        process = subprocess.Popen([sys.executable, *map(str, args)], cwd=cwd, env=env,
                                   stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                   text=True, encoding="utf-8", errors="replace")
        for line in process.stdout:
            print(line, end="", flush=True)
            log.write(line)
        if process.wait() != 0:
            raise Stop(f"{failure}\nSend Claude this file: {logs / 'latest.log'}")


def find_source(given=None):
    remembered = REMEMBER.read_text(encoding="utf-8").strip() if REMEMBER.exists() else None
    for option in (given, remembered, DEFAULT_SOURCE):
        if option and (Path(option) / "results").is_dir():
            source = Path(option).resolve()
            if source == HERE:
                raise Stop("Extract this project into its own new folder, not over the old one.")
            REMEMBER.write_text(str(source), encoding="utf-8")
            return source
    raise Stop("Your original project folder was not found. Run this again and type its location.")


def link_folder(target, link):
    if link.exists():
        if link.resolve() != target.resolve():
            raise Stop(f"{link} already exists and is not linked to your original project.")
        return
    link.parent.mkdir(parents=True, exist_ok=True)
    if os.name == "nt":          # a junction needs no administrator rights
        done = subprocess.run(["cmd", "/c", "mklink", "/J", str(link), str(target)],
                              capture_output=True, text=True)
        if done.returncode:
            raise Stop(f"Windows could not link {target}: {done.stderr.strip()}")
    else:
        link.symlink_to(target, target_is_directory=True)


def connect(source):
    for name in LINKS:
        if (source / "results" / name).is_dir():
            link_folder(source / "results" / name, HERE / "results" / name)
    for name in ("results/sumit_epochs.csv", "results/final_model/ResNet18_final.pt"):
        if (source / name).is_file() and not (HERE / name).exists():
            (HERE / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source / name, HERE / name)


def rows_of(path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def choose_cache():
    """Prefer the common-average cache. Use the other only if it is the complete one."""
    manifest = HERE / "results/corrected_epoch_dataset/master_epochs.csv"
    for path in (manifest, HERE / "results/sumit_epochs.csv"):
        if not path.is_file():
            raise Stop(f"A required file is missing from your original project: "
                       f"{path.relative_to(HERE)}")
    wanted = {r["epoch_id"] for r in rows_of(manifest)}
    problems = []
    for reference, folder in CACHES.items():
        metadata = HERE / "results" / folder / "stft_cache/metadata.csv"
        if not metadata.is_file():
            problems.append(f"{folder}: no cache")
            continue
        rows = rows_of(metadata)
        missing = sum(not (HERE / r["cache_file"].replace("\\", "/")).is_file() for r in rows)
        if {r["epoch_id"] for r in rows} == wanted and not missing:
            print(f"Using {folder}: {len(rows):,} windows, all present.")
            if reference == "none":
                print("Note: the recommended common-average cache was not usable "
                      f"({problems[0]}), so electrode-reference differences between the two "
                      "hospitals remain in the input.")
            return reference
        problems.append(f"{folder}: {len(rows):,} of {len(wanted):,} windows listed, "
                        f"{missing:,} files missing")
    raise Stop("No complete spectrogram cache was found.\n- " + "\n- ".join(problems))


def ensure_packages():
    code = "import importlib.util,sys;print(','.join(m for m in sys.argv[1:] if importlib.util.find_spec(m) is None))"
    found = subprocess.run([sys.executable, "-c", code, *IMPORTS], capture_output=True, text=True)
    missing = found.stdout.strip()
    if missing:
        say(f"Installing missing packages: {missing}")
        run(["-m", "pip", "install", "-r", "requirements-dev.txt"],
            "Some packages could not be installed.")


def keep_awake():
    if os.name == "nt":          # only while this window is open
        ctypes.windll.kernel32.SetThreadExecutionState(0x80000000 | 0x00000001)


def is_verified(folder):
    return (folder / "model.pt").is_file() and (folder / "VERIFIED.txt").is_file()


def prepare_training(args):
    """Every check that must pass before any training starts."""
    source = find_source(args.source)
    say(f"Original project: {source}")
    ensure_packages()
    connect(source)
    import_check = "import torch;print('GPU:', torch.cuda.get_device_name(0)) if torch.cuda.is_available() else exit('PyTorch cannot see your NVIDIA GPU.')"
    if not args.cpu:
        run(["-c", import_check], "Training needs the GPU, or it would take days.")
    say("Testing the code")
    run(["-m", "pytest", "-q", "-rs"], "A test failed, so training was not started.")
    say("Checking your data")
    reference = choose_cache()
    run(["-m", "scripts.check_cache", "--reference", reference, "--edf-root", source],
        "The saved spectrograms could not be confirmed, so training was not started.")
    return reference


def cross_validate(model, reference):
    """Train the five folds that are not finished yet, then summarise them."""
    name = f"{model}_{reference}_s42"
    base = combined() / name
    say(f"Training {NAMES[model]}: five folds on both datasets")
    for fold in range(5):
        folder = base / f"fold{fold}"
        if (folder / "model.pt").is_file():
            print(f"Fold {fold + 1} is already finished.")
            continue
        if folder.exists():      # interrupted: keep it for reference and start again
            folder.rename(base / f"fold{fold}_interrupted_{datetime.now():%Y%m%d_%H%M%S}")
        started = time.time()
        print(f"\nFold {fold + 1} of 5")
        run(["-m", "scripts.train_combined", "fold", "--model", model, "--fold", fold,
             "--reference", reference, "--name", name], f"Training stopped in fold {fold + 1}.")
        print(f"Fold {fold + 1} took {(time.time() - started) / 60:.0f} minutes.")
    run(["-m", "scripts.train_combined", "summary", "--name", name], "The summary failed.")
    return name


def finish_model(name):
    """Fit on all data from both datasets and prove that both were used."""
    final = combined() / name / "final"
    say("Training the final model on all data from both datasets")
    if not (final / "model.pt").is_file():
        if final.exists():
            final.rename(final.parent / f"final_interrupted_{datetime.now():%Y%m%d_%H%M%S}")
        run(["-m", "scripts.train_combined", "final", "--name", name], "Final training stopped.")
    say("Proving that both datasets trained the model")
    run(["-m", "scripts.verify_final_model", final],
        "The final model did NOT pass the both-datasets check. Do not use it as final.")
    (final / "VERIFIED.txt").write_text(f"Passed {datetime.now().isoformat()}\n", encoding="utf-8")


def read_result(name):
    data = json.loads((combined() / name / "summary.json").read_text(encoding="utf-8"))
    rank, at = data["nathan_ranking"], data["nathan_at_validation_thresholds"]
    low, high = rank.get("roc_auc_95ci", (None, None))
    return {"model": NAMES[data["model"]], "run": name,
            "mean_baby_pr_auc": rank["mean_subject_pr_auc"],
            "mean_baby_roc_auc": rank["mean_subject_roc_auc"],
            "roc_auc": rank["pooled_roc_auc"], "roc_auc_low": low, "roc_auc_high": high,
            "pr_auc": rank["pooled_pr_auc"], "sensitivity": at["window"]["sensitivity"],
            "specificity": at["window"]["specificity"], "f1": at["window"]["f1"],
            "false_alarms_per_hour": at["event"]["false_alarms_per_hour"]}


def show(result):
    for key, value in result.items():
        if isinstance(value, float):
            print(f"  {key.replace('_', ' ')}: {value:.3f}")


@contextmanager
def only_one_training():
    """Two trainings at once would share the GPU and disturb each other's folders."""
    handle = (HERE / ".training.lock").open("a+")
    try:
        handle.seek(0)
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        handle.close()
        raise Stop("Another training window is already running. Let it finish first.") from None
    try:
        yield
    finally:
        handle.close()


def train(args):
    with only_one_training():
        name = cross_validate(args.model, prepare_training(args))
        finish_model(name)
    say("FINISHED. Results on Nathan babies the model had not seen:")
    show(read_result(name))
    print(f"\nSend Claude this file: {combined() / name / 'summary.json'}\n"
          "Next: choose 1 in the menu to open the website.")


def compare(args):
    """Same babies, same folds, same settings for every model; then finish the best one."""
    with only_one_training():
        reference = prepare_training(args)
        names = [cross_validate(m, reference) for m in COMPARED]
        used = {json.loads((combined() / n / "fold0/config.json").read_text(encoding="utf-8"))
                ["folds_hash"] for n in names}
        if len(used) != 1:
            raise Stop("The models were tested on different groups of babies, so they cannot be "
                       "compared.")
        results = sorted((read_result(n) for n in names),
                         key=lambda r: r["mean_baby_pr_auc"], reverse=True)
        table = combined() / "model_comparison.csv"
        with table.open("w", newline="", encoding="utf-8") as out:
            writer = csv.DictWriter(out, results[0])
            writer.writeheader()
            writer.writerows(results)
        finish_model(results[0]["run"])
        (combined() / "SELECTED.txt").write_text(results[0]["run"], encoding="utf-8")
    say("FINISHED. Models from best to worst, on Nathan babies they had not seen:")
    for result in results:
        print(f"\n{result['model']}")
        show(result)
    print(f"\nThe app will use: {results[0]['model']}"
          "\nRanked by mean baby PR-AUC. A small lead may be chance."
          f"\n\nSend Claude this file: {table}\nNext: choose 1 in the menu to open the website.")


def app_model():
    """The winner of the comparison, or else the newest model that passed the check."""
    selected = combined() / "SELECTED.txt"
    if selected.is_file():
        folder = combined() / selected.read_text(encoding="utf-8").strip() / "final"
        if is_verified(folder):
            return folder
    folders = [p for p in combined().glob("*/final") if is_verified(p)]
    return max(folders, key=lambda p: (p / "VERIFIED.txt").stat().st_mtime, default=None)


def nearby(pattern):
    """Earlier copies of this project next to this folder or in Downloads."""
    found = set()
    for base in {HERE.parent, HERE.parent.parent, Path.home() / "Downloads"}:
        for prefix in ("*/", "*/*/"):
            try:
                found.update(p.resolve() for p in base.glob(prefix + pattern))
            except OSError:
                continue
    return {p for p in found if HERE not in p.parents}


def copy_missing(source, target):
    for item in source.rglob("*"):
        goal = target / item.relative_to(source)
        if item.is_file() and not goal.exists() and "_interrupted_" not in str(item):
            goal.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(item, goal)


def finished_folds(folder):
    return sum(1 for m in COMPARED for _ in folder.glob(f"{m}_*_s42/fold[0-4]/model.pt"))


def adopt_trained_model():
    """Copy the trained models and their results from an earlier copy of this project."""
    if app_model() and finished_folds(combined()) >= 15:
        return
    best = None
    for folder in nearby("results/combined"):
        finals = [p.parent for p in folder.glob("*/final/VERIFIED.txt") if is_verified(p.parent)]
        if finals:
            rank = ((folder / "SELECTED.txt").is_file(), finished_folds(folder),
                    max((p / "VERIFIED.txt").stat().st_mtime for p in finals))
            if best is None or rank > best[0]:
                best = (rank, folder)
    if not best or (app_model() and best[0][1] <= finished_folds(combined())):
        return
    results = best[1].parent
    print(f"Copying your trained models and results from {results.parent}")
    for name in ("combined", "combined_model_comparison"):
        if (results / name).is_dir():
            copy_missing(results / name, HERE / "results" / name)


def adopt_settings():
    """Keep the login secret, email settings and uploaded files of an earlier copy."""
    if (HERE / "backend/.env").exists():
        return
    old = [p for p in nearby("backend/.env")
           if "MONGODB_URL" in p.read_text(encoding="utf-8", errors="ignore")]
    if not old:
        return
    newest = max(old, key=lambda p: p.stat().st_mtime)
    print(f"Copying your settings and uploaded files from {newest.parents[1]}")
    for name in ("uploads", "reports"):
        if (newest.parent / name).is_dir():
            copy_missing(newest.parent / name, HERE / "backend" / name)
    shutil.copy2(newest, HERE / "backend/.env")


def prepare_app():
    """Write backend/.env once, then only add missing settings and the model choice."""
    env_file = HERE / "backend/.env"
    example = (HERE / "backend/.env.example").read_text(encoding="utf-8")
    example = example.replace("replace-this-with-a-long-random-secret", secrets.token_urlsafe(48))
    text = env_file.read_text(encoding="utf-8") if env_file.exists() else example
    lines = [x for x in text.splitlines() if not x.startswith("MODEL_PATH=")]
    have = {x.split("=", 1)[0].strip() for x in lines if "=" in x and not x.startswith("#")}
    lines += [x for x in example.splitlines() if "=" in x and not x.startswith("#")
              and x.split("=", 1)[0] not in have | {"MODEL_PATH"}]
    final = app_model()
    legacy = HERE / "results/final_model/ResNet18_final.pt"
    model = final / "model.pt" if final else legacy if legacy.is_file() else None
    value = model.relative_to(HERE).as_posix() if model else ""
    env_file.write_text("\n".join([*lines, f"MODEL_PATH={value}"]) + "\n", encoding="utf-8")
    return "final" if final else "older" if model else None


NO_DATABASE = """MongoDB, the database, is not running.

Install it by hand, then choose 1 again:
  1. Open https://www.mongodb.com/try/download/community
  2. Download the Windows msi file and run it.
  3. Choose Complete, and keep "Install MongoDB as a Service" ticked.

If it is already installed, restart the laptop, or open Services in Windows and
start "MongoDB Server (MongoDB)"."""


def database_version():
    code = ("from app.db import client\n"
            "client.admin.command('ping')\n"
            "print(client.server_info()['version'])")
    done = subprocess.run([sys.executable, "-c", code], cwd=HERE / "backend",
                          capture_output=True, text=True)
    return None if done.returncode else done.stdout.strip().splitlines()[-1]


def check_database():
    version = database_version()
    if not version and shutil.which("winget"):
        print("\nMongoDB, the free database that the website needs, is not running.")
        if yes("Install it now? Windows will ask for permission."):
            subprocess.run(["winget", "install", "--id", "MongoDB.Server", "-e",
                            "--source", "winget"])
            for _ in range(10):
                version = database_version()
                if version:
                    break
                time.sleep(3)
    if not version:
        raise Stop(NO_DATABASE)
    print(f"Database: MongoDB {version}")


def yes(question):
    return input(f"{question} Type y or n: ").strip().lower() in ("y", "yes")


def find_address():
    """Return (address, running). Another copy of the project may be using a port."""
    this_copy = hashlib.sha256(str(HERE).encode()).hexdigest()[:16]
    for port in range(8000, 8010):
        url = f"http://127.0.0.1:{port}"
        with socket.socket() as probe:
            probe.settimeout(1)
            if probe.connect_ex(("127.0.0.1", port)):
                return url, False
        try:
            with urllib.request.urlopen(url + "/api/health", timeout=5) as answer:
                if json.load(answer).get("copy") == this_copy:
                    return url, True
        except (OSError, ValueError, AttributeError):
            pass
        print(f"An older copy or another program is using {url}, so this one uses the next "
              "address.\nClose the other black window if you do not need it.")
    raise Stop("Ports 8000 to 8009 are all in use. Restart the laptop and try again.")


def lan_address():
    """This laptop's address on the Wi-Fi network (no data is sent)."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        try:
            probe.connect(("10.255.255.255", 1))
            return probe.getsockname()[0]
        except OSError:
            return None


def start_expo(server):
    """Opens the Expo development server for the phone app in a second window."""
    mobile = HERE / "mobile"
    if not shutil.which("npm"):
        print("\nNode.js is not installed, so the phone app cannot start yet.\n"
              "  1. Install the LTS version from https://nodejs.org (keep the default options).\n"
              "  2. Close this window, open START.bat again and choose 7.")
        return
    first = "" if (mobile / "node_modules").is_dir() else "npm install && "
    command = f"{first}npx expo start --lan"
    env = {**os.environ, "EXPO_PUBLIC_SERVER": server}
    if os.name == "nt":
        subprocess.Popen(["cmd", "/c", "start", "NeuroAI phone app", "cmd", "/k", command],
                         cwd=mobile, env=env)
        print("A second window opens for the phone app. The first time it installs packages "
              "(a few minutes).\nThen scan its QR code with the Expo Go app on your phone.")
    else:
        print(f"Run this in another terminal, in the mobile folder:\n  EXPO_PUBLIC_SERVER={server} {command}")


def phone(args):
    args.phone = True
    app(args)


def app(args):
    for_phone = getattr(args, "phone", False)
    url, running = find_address()
    if running and for_phone:
        raise Stop("The website is already running in another window, but only for this laptop.\n"
                   "Close that black window, then choose 7 again.")
    if running:
        print("The website is already running. Opening it in your browser.")
        if not args.no_browser:
            webbrowser.open(url)
        return
    ensure_packages()
    adopt_trained_model()
    adopt_settings()
    try:
        connect(find_source(args.source))
    except Stop:
        if not app_model():
            raise
    kind = prepare_app()
    print({"final": "Model: the verified final model, trained on both datasets.",
           "older": "Model: the older ResNet-18. The app labels it as not final.",
           None: "No model was found. The app opens, but it cannot analyse recordings yet."}[kind])
    check_database()
    demo = HERE / "demo_synthetic.edf"
    if not demo.exists():
        run(["-m", "scripts.make_demo_edf", demo, "--minutes", 10], "The demo file failed.")
    if subprocess.run([sys.executable, "create_admin.py", "--if-none"],
                      cwd=HERE / "backend").returncode:
        raise Stop("No administrator was created. Choose 1 again to retry.")
    if sys.stdin.isatty() and backend_script("create_demo.py", "--needed") == 0:
        print("\nThere is no doctor on the website yet, so parents have nobody to choose.")
        if yes("Create a ready demo doctor, parent and two babies now?"):
            backend_script("create_demo.py")
    host, extra = "127.0.0.1", {}
    if for_phone:
        address = lan_address()
        if not address:
            raise Stop("This laptop is not connected to a Wi-Fi network. Connect it, then choose 7 again.")
        host = "0.0.0.0"
        server_address = f"http://{address}:{url.rsplit(':', 1)[1]}"
        # The app's web preview (Expo, port 8081) may call the server from the browser.
        extra = {"FRONTEND_ORIGINS": ",".join(["http://localhost:5173", "http://localhost:8081",
                                               "http://127.0.0.1:8081", f"http://{address}:8081"])}
        say(f"Server for the phone app: {server_address}\n"
            "Type this address on the app's sign-in screen. The phone and the laptop must use\n"
            "the same Wi-Fi. If Windows asks about network access, tick Private networks and\n"
            "click Allow. Do not use this on public Wi-Fi.")
        start_expo(server_address)
    say(f"Opening {url}   Keep this window open. Press Ctrl+C to stop the website.")
    print("Email codes appear in this window until you set up email (see START_HERE.txt).")
    if not args.no_browser:
        threading.Timer(6, webbrowser.open, [url]).start()
    # Links in emails must point to the address in use, unless you set your own.
    settings = (HERE / "backend/.env").read_text(encoding="utf-8")
    local = "PUBLIC_URL=http://127.0.0.1:8000" in settings
    public = {"PUBLIC_URL": url} if local else {}
    server = subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--host", host,
                               "--port", url.rsplit(":", 1)[1], "--no-access-log"], cwd=HERE / "backend",
                              env={**os.environ, "PYTHONUNBUFFERED": "1", "PYTHONUTF8": "1", **public, **extra})
    try:
        server.wait()
    except KeyboardInterrupt:        # Ctrl+C reaches the server too; let it close
        try:
            server.wait(timeout=10)
        except (KeyboardInterrupt, subprocess.TimeoutExpired):
            server.kill()
        print("\nThe website is stopped.")


def backend_script(*args):
    return subprocess.run([sys.executable, *args], cwd=HERE / "backend").returncode


def demo(args):
    ensure_packages()
    adopt_settings()
    prepare_app()
    check_database()
    if backend_script("create_demo.py"):
        raise Stop("The demo accounts were not created. Choose 6 to try again.")


def accuracy(args):
    ensure_packages()
    adopt_trained_model()
    run(["show_accuracy.py"], "The accuracy table could not be made.")


def report(args):
    ensure_packages()
    adopt_trained_model()
    run(["make_report.py"], "The report could not be made.")


def models(args):
    adopt_trained_model()
    if app_model() and finished_folds(combined()) >= 15:
        print("\nAll three models are already trained and the best one is in use."
              "\nYou do not need this step. It would only repeat the checks.")
        if not yes("Run the checks anyway?"):
            return
    compare(args)


MENU = """
==================================================
  NEONATAL EEG PROJECT
==================================================
  1  Open the website
  2  Show model accuracy
  3  Make the results report (Word)
  4  Train or check the models
  5  Save the project to GitHub
  6  Create demo accounts (doctor, parent and babies)
  7  Start the phone app (doctors, parents, administrator)
  0  Close
"""


def menu(args):
    from scripts.save_to_github import save
    jobs = {"1": app, "2": accuracy, "3": report, "4": models,
            "5": lambda _: save(HERE, app_model(), yes, Stop), "6": demo, "7": phone}
    while True:
        print(MENU)
        try:
            choice = input("Type a number and press Enter [1]: ").strip() or "1"
        except (EOFError, KeyboardInterrupt):
            return
        if choice == "0":
            return
        if choice not in jobs:
            print("Type one of the numbers above.")
            continue
        try:
            jobs[choice](args)
        except Stop as problem:
            say(f"STOPPED\n{problem}")
        except KeyboardInterrupt:
            say("Stopped by you. Finished work is kept.")
        except EOFError:
            return


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("command", nargs="?", default="menu",
                        choices=["menu", "train", "compare", "app", "phone", "accuracy", "report"])
    parser.add_argument("--source", help="location of the original project folder")
    parser.add_argument("--model", choices=list(NAMES), default="resnet18")
    parser.add_argument("--cpu", action="store_true", help="train without a GPU (very slow)")
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args(argv)
    for stream in (sys.stdout, sys.stderr):      # older Windows consoles lack some characters
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="replace")
    keep_awake()
    try:
        {"menu": menu, "train": train, "compare": compare, "app": app, "phone": phone,
         "accuracy": accuracy, "report": report}[args.command](args)
    except Stop as problem:
        say(f"STOPPED\n{problem}")
        return 1
    except KeyboardInterrupt:
        say("Stopped by you. Finished folds are kept; run it again to continue.")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
