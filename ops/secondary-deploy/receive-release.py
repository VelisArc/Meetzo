#!/usr/bin/env python3
"""Restricted SSH receiver. Stage and test code without starting a production writer."""
import fcntl
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import uuid


def prune_releases(root, current):
    # Only remove releases created by this receiver. Keep current and two older builds.
    candidates = [p for p in root.iterdir()
                  if re.fullmatch(r"[0-9a-f]{40}-[0-9a-f]{8}", p.name)
                  and p != current and p.is_dir() and not p.is_symlink()]
    for old in sorted(candidates, key=lambda p: p.stat().st_mtime, reverse=True)[2:]:
        try:
            shutil.rmtree(old)
        except OSError as error:
            print(f"Could not remove old staged release {old.name}: {error}", file=sys.stderr)


def main():
    match = re.fullmatch(r"deploy ([0-9a-f]{40})", os.environ.get("SSH_ORIGINAL_COMMAND", ""))
    if not match:
        raise ValueError("Expected deploy followed by a full commit SHA")
    sha = match.group(1)
    base = Path("/opt/meetzo/secondary-deploy")
    root = base / "releases"
    root.mkdir(parents=True, exist_ok=True)
    with (root / ".deploy.lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        stage = Path(tempfile.mkdtemp(prefix=".incoming-", dir=root))
        try:
            total = 0
            with tarfile.open(fileobj=sys.stdin.buffer, mode="r|*") as archive:
                for member in archive:
                    path = PurePosixPath(member.name)
                    if (not path.parts or path.parts[0] != "meetzo-server" or
                            path.is_absolute() or ".." in path.parts or
                            any(part in (".env", "node_modules", "data", ".git") for part in path.parts) or
                            not (member.isdir() or member.isfile())):
                        raise ValueError(f"Rejected archive entry: {member.name}")
                    total += member.size
                    if total > 200 * 1024 * 1024:
                        raise ValueError("Archive exceeds size limit")
                    target = stage.joinpath(*path.parts)
                    if member.isdir():
                        target.mkdir(parents=True, exist_ok=True)
                    else:
                        target.parent.mkdir(parents=True, exist_ok=True)
                        with archive.extractfile(member) as src, target.open("xb") as dst:
                            shutil.copyfileobj(src, dst)
                        target.chmod(0o755 if member.mode & 0o111 else 0o644)
            server = stage / "meetzo-server"
            env = {"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": str(Path.home()),
                   "npm_config_audit": "false", "npm_config_fund": "false"}
            for command in (["npm", "ci", "--no-audit", "--no-fund"],
                            ["npm", "run", "typecheck"], ["npm", "run", "build"]):
                subprocess.run(command, cwd=server, env=env, check=True, timeout=900)
            snapshot = Path("/srv/meetzo-replica/incoming/meetzo.db")
            subprocess.run(["python3", "/opt/meetzo/ops/verify.py", str(snapshot.parent), "--max-age", "600"],
                           check=True, timeout=120)
            subprocess.run(["python3", "/opt/meetzo/ops/drill.py", str(server), str(snapshot)],
                           check=True, timeout=120)
            release = root / f"{sha}-{uuid.uuid4().hex[:8]}"
            stage.rename(release)
            link = base / f".current-{uuid.uuid4().hex}"
            try:
                link.symlink_to(release / "meetzo-server", target_is_directory=True)
                os.replace(link, base / "current")
            finally:
                link.unlink(missing_ok=True)
            print(f"Secondary staged and verified {sha}", flush=True)
            prune_releases(root, release)
        finally:
            if stage.exists():
                shutil.rmtree(stage)


if __name__ == "__main__":
    main()
