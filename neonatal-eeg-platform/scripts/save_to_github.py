"""Save this folder to a separate branch on GitHub. The main branch is never changed."""
import re
import subprocess
import webbrowser

REMOTE = "https://github.com/Sumeet72/neonatal-eeg-platform.git"
BRANCH = "final-platform"
LIMIT = 50 * 1024 * 1024
# Never leaves this computer: secrets, patient files, recordings and databases.
PRIVATE = re.compile(r"(^|/)(\.env(\.(?!example$)[^/]*)?|\.original_project\.txt|logs/.*|"
                     r"backend/(uploads|reports)/.*|[^/]*\.(edf|bdf|fif|db|sqlite3?|log|pem|key|"
                     r"npy|npz|pkl|parquet|zip))$", re.IGNORECASE)
PUBLIC = ["frontend/dist", "results/combined_model_comparison", "results/combined/SELECTED.txt",
          "results/combined/model_comparison.csv"]


def save(here, final, yes, Stop, remote=REMOTE, open_page=True):
    def git(*args, ok=False, show=False):
        done = subprocess.run(["git", "-c", "core.longpaths=true", "-c", "core.quotepath=off",
                               "-c", "core.safecrlf=false", *map(str, args)], cwd=here, text=True,
                              encoding="utf-8", errors="replace",
                              stdout=None if show else subprocess.PIPE,
                              stderr=None if show else subprocess.PIPE)
        if done.returncode and not ok:
            raise Stop(f"Git could not finish '{args[0]}'.\n{(done.stderr or '').strip()}")
        return done

    try:
        subprocess.run(["git", "--version"], check=True, capture_output=True)
    except (OSError, subprocess.CalledProcessError):
        raise Stop("Git is not installed. Get it from https://git-scm.com/download/win, then "
                   "open START.bat again.") from None
    if not (here / ".git").exists():
        git("init", "-q")
    if git("remote", "get-url", "origin", ok=True).returncode:
        git("remote", "add", "origin", remote)
    address = git("remote", "get-url", "origin").stdout.strip()
    print(f"Connecting to {address}")
    git("fetch", "origin", show=True)

    def has(ref):
        return git("rev-parse", "--verify", "-q", ref, ok=True).returncode == 0
    theirs = f"refs/remotes/origin/{BRANCH}"
    base = theirs if has(theirs) else "refs/remotes/origin/main"
    if not has(base):
        raise Stop(f"{address} has no main branch to build on.")
    if has(f"refs/heads/{BRANCH}") and has(theirs) and git(
            "merge-base", "--is-ancestor", theirs, f"refs/heads/{BRANCH}", ok=True).returncode:
        raise Stop(f"The {BRANCH} branch on GitHub has newer changes that this folder does not "
                   "have, so nothing was sent. Ask Claude to combine them.")
    # Point at the branch and compare; the files in this folder are not touched.
    git("symbolic-ref", "HEAD", f"refs/heads/{BRANCH}")
    git("reset", "-q", "--mixed", f"refs/heads/{BRANCH}" if has(f"refs/heads/{BRANCH}") else base)
    git("add", "--ignore-removal", ".")
    wanted = [p for p in PUBLIC if (here / p).exists()]
    if final:
        run = final.parent.relative_to(here).as_posix()
        wanted += [p for p in (f"{run}/summary.json", f"{run}/final/training_record.json")
                   if (here / p).is_file()]
        print("\nThe website needs the trained model file to analyse recordings.")
        if yes("Upload it too? Only if your guide allows sharing a model trained on this data."):
            wanted.append(f"{run}/final/model.pt")
    if wanted:
        git("add", "-f", "--", *wanted)

    staged = [x for x in git("diff", "--cached", "--name-only", "-z").stdout.split("\0") if x]
    private = [f for f in staged if PRIVATE.search(f)]
    large = [f for f in staged if (here / f).is_file() and (here / f).stat().st_size > LIMIT]
    if private or large:
        git("reset", "-q")
        raise Stop("Nothing was sent, because these files must stay on your computer:\n  "
                   + "\n  ".join((private + large)[:20]))
    unsent = has(f"refs/heads/{BRANCH}") and (not has(theirs) or git(
        "rev-parse", theirs).stdout != git("rev-parse", f"refs/heads/{BRANCH}").stdout)
    if not staged and not unsent:
        print("\nGitHub already has everything in this folder.")
        return
    print(f"\nReady to send {len(staged)} new or changed files to the branch '{BRANCH}'.")
    for name in staged[:12]:
        print("  " + name)
    if len(staged) > 12:
        print(f"  and {len(staged) - 12} more")
    print("Your main branch is not changed. Passwords, patient files, EEG recordings and the "
          "database are not included.")
    if not yes("Send it to GitHub now?"):
        git("reset", "-q")
        print("Nothing was sent.")
        return
    for key, question in (("user.name", "Your name, shown on GitHub: "),
                          ("user.email", "Your GitHub email address: ")):
        if not git("config", key, ok=True).stdout.strip():
            git("config", key, input(question).strip())
    if staged:
        git("commit", "-q", "-m", "Neonatal EEG platform: website, models, results and launcher")
    print("\nA browser window may ask you to sign in to GitHub.")
    if git("push", "-u", "origin", f"refs/heads/{BRANCH}:refs/heads/{BRANCH}", ok=True,
           show=True).returncode:
        raise Stop("GitHub did not accept it. Your commit is kept on this computer, so choose 5 "
                   "to try again. Check the internet and that you signed in to the right account.")
    page = address.removesuffix(".git") + f"/tree/{BRANCH}"
    print(f"\nFINISHED. Your project is at {page}")
    if open_page and page.startswith("https://"):
        webbrowser.open(page)
