#!/usr/bin/env python3
"""Collect your Codex and Claude Code sessions for this repo into one zip.

Run it from anywhere inside your clone:

    python3 collect-sessions.py

It looks through the sessions Codex keeps in ~/.codex/sessions and the ones
Claude Code keeps in ~/.claude/projects, and keeps each session that ran in
this repo (or a folder inside it). Those go into hackathon-3-sessions.zip at
the top of the repo, which git ignores. Hand that zip in where the course
tells you to. Do not commit it: session files hold every prompt and tool
output, and they are yours.

If you set CODEX_HOME or CLAUDE_CONFIG_DIR, it looks there instead.
"""
import json
import os
import subprocess
import sys
import zipfile
from pathlib import Path

OUT_NAME = "hackathon-3-sessions.zip"


def repo_root():
    here = Path(__file__).resolve().parent
    try:
        top = subprocess.run(["git", "rev-parse", "--show-toplevel"], cwd=here,
                             capture_output=True, text=True, check=True).stdout.strip()
        return Path(top).resolve()
    except (OSError, subprocess.CalledProcessError):
        return here


def inside(path, root):
    """True when path is root or a folder under it."""
    try:
        p = Path(os.path.realpath(path))
    except (OSError, ValueError):
        return False
    return p == root or root in p.parents


def codex_sessions(root):
    home = Path(os.environ.get("CODEX_HOME", Path.home() / ".codex"))
    found = []
    for folder in ("sessions", "archived_sessions"):
        base = home / folder
        if not base.is_dir():
            continue
        for f in base.rglob("*.jsonl"):
            try:
                with f.open(encoding="utf-8", errors="replace") as fh:
                    for _, line in zip(range(5), fh):
                        rec = json.loads(line)
                        if isinstance(rec, dict) and rec.get("type") == "session_meta":
                            if inside(rec.get("payload", {}).get("cwd", ""), root):
                                found.append((f, Path("codex") / f.relative_to(home)))
                            break
            except (OSError, ValueError):
                continue
    return found


def claude_sessions(root):
    home = Path(os.environ.get("CLAUDE_CONFIG_DIR", Path.home() / ".claude"))
    base = home / "projects"
    found = []
    if not base.is_dir():
        return found
    # Claude Code names each project folder after its path, with every other
    # character turned into "-". A file with no cwd in it (a bare summary) is
    # kept when it sits in this repo's folder.
    own = "".join(c if c.isalnum() else "-" for c in str(root))
    for f in base.rglob("*.jsonl"):
        cwd = None
        try:
            with f.open(encoding="utf-8", errors="replace") as fh:
                for line in fh:
                    try:
                        rec = json.loads(line)
                    except ValueError:
                        continue
                    cwd = rec.get("cwd") if isinstance(rec, dict) else None
                    if cwd:
                        break
        except OSError:
            continue
        top = f.relative_to(base).parts[0]
        if (cwd and inside(cwd, root)) or (not cwd and top == own):
            found.append((f, Path("claude") / f.relative_to(base)))
    return found


def main():
    root = repo_root()
    codex = codex_sessions(root)
    claude = claude_sessions(root)
    print(f"Repo: {root}")
    print(f"Codex sessions found: {len(codex)}")
    print(f"Claude Code sessions found: {len(claude)}")
    if not codex and not claude:
        print("\nNo sessions ran in this repo. Start Codex or Claude Code from inside the"
              "\nrepo (cd into it first), then run this again.")
        return 1
    out = root / OUT_NAME
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for src, name in codex + claude:
            z.write(src, name.as_posix())
    print(f"\nWrote {out} ({out.stat().st_size // 1024} KB). Hand in that file.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
