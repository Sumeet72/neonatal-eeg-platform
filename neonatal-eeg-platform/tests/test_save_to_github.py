"""The GitHub step, against a local stand-in for GitHub."""
import shutil
import subprocess

import pytest

from scripts.save_to_github import save

pytestmark = pytest.mark.skipif(not shutil.which("git"), reason="git is not installed")


class Stop(Exception):
    pass


def git(cwd, *args):
    return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", *args],
                          cwd=cwd, check=True, capture_output=True, text=True).stdout


@pytest.fixture
def places(tmp_path, monkeypatch):
    for k, v in {"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.com", "GIT_COMMITTER_NAME": "t",
                 "GIT_COMMITTER_EMAIL": "t@example.com"}.items():
        monkeypatch.setenv(k, v)
    monkeypatch.setattr("builtins.input", lambda *_: "t@example.com")
    remote, seed, here = tmp_path / "remote.git", tmp_path / "seed", tmp_path / "project"
    git(tmp_path, "init", "-q", "--bare", "-b", "main", str(remote))
    git(tmp_path, "init", "-q", "-b", "main", str(seed))
    (seed / "old_experiment.txt").write_text("keep me")
    git(seed, "add", "."), git(seed, "commit", "-qm", "first"), git(seed, "push", "-q", str(remote), "main")
    final = here / "results/combined/cnn/final"
    for name, text in {"app.py": "1", ".gitignore": "results/\ndist/\n.env\n", "frontend/dist/index.html": "x",
                       "backend/.env": "SECRET", "results/combined/SELECTED.txt": "cnn",
                       "results/combined/cnn/final/model.pt": "m", "results/combined/cnn/predictions.csv": "p"}.items():
        (here / name).parent.mkdir(parents=True, exist_ok=True)
        (here / name).write_text(text)
    return remote, seed, here, final


def send(places, answer=True):
    remote, _, here, final = places
    save(here, final, lambda q: answer, Stop, str(remote), open_page=False)


def listed(remote, branch="final-platform"):
    return set(git(remote, "ls-tree", "-r", "--name-only", branch).split())


def test_sends_a_separate_branch_without_secrets(places):
    remote, *_ = places
    main = git(remote, "rev-parse", "main")
    send(places)
    files = listed(remote)
    assert {"app.py", "old_experiment.txt", "frontend/dist/index.html",
            "results/combined/cnn/final/model.pt"} <= files
    assert not {"backend/.env", "results/combined/cnn/predictions.csv"} & files
    assert git(remote, "rev-parse", "main") == main
    (places[2] / "app.py").write_text("2")
    send(places)
    assert git(remote, "show", "final-platform:app.py") == "2"
    send(places)                         # nothing new is not an error
    assert int(git(remote, "rev-list", "--count", "final-platform")) == 3


def test_saying_no_sends_nothing(places):
    send(places, answer=False)
    assert "final-platform" not in git(places[0], "branch")


def test_private_or_large_files_stop_it(places):
    (places[2] / ".gitignore").write_text("")
    with pytest.raises(Stop, match="backend/.env"):
        send(places)
    assert "final-platform" not in git(places[0], "branch")


def test_newer_work_on_github_is_not_overwritten(places):
    remote, seed, *_ = places
    send(places)
    git(seed, "fetch", "-q", str(remote), "final-platform"), git(seed, "checkout", "-q", "FETCH_HEAD")
    (seed / "teammate.txt").write_text("x")
    git(seed, "add", "."), git(seed, "commit", "-qm", "theirs"), git(seed, "push", "-q", str(remote), "HEAD:final-platform")
    with pytest.raises(Stop, match="newer changes"):
        send(places)
