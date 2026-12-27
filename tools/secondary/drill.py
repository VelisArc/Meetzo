#!/usr/bin/env python3
"""Boot the staged release against a disposable copy of the received database."""

import argparse
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request


def drill(server: Path, snapshot: Path, node: str) -> None:
    if (server / ".env").exists():
        raise RuntimeError("Refusing to load a production .env during a drill")
    version = json.loads((server / "package.json").read_text())["version"]
    with tempfile.TemporaryDirectory(prefix="meetzo-restore-drill-") as tmp:
        root = Path(tmp)
        db = root / "meetzo.db"
        shutil.copyfile(snapshot, db)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        env = {"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": tmp, "NODE_ENV": "production",
               "HOST": "127.0.0.1", "PORT": str(port), "DATA_DIR": tmp, "DB_PATH": str(db),
               "PHOTOS_DIR": str(root / "photos"), "AUTO_MIGRATE": "false", "RESTORE_DRILL_MODE": "true",
               "RESTORE_DRILL_ID": "secondary-verification", "APP_VERSION": version}
        for name in ("JWT_SECRET", "REFRESH_SECRET", "INTERNAL_SECRET", "OTP_SECRET"):
            env[name] = secrets.token_hex(32)
        with (root / "server.log").open("w+") as log:
            process = subprocess.Popen([node, "dist/index.mjs"], cwd=server, env=env, stdout=log, stderr=log)
            try:
                deadline = time.monotonic() + 60
                while time.monotonic() < deadline:
                    if process.poll() is not None:
                        raise RuntimeError(f"Drill process exited with {process.returncode}")
                    try:
                        with urllib.request.urlopen(f"http://127.0.0.1:{port}/ready", timeout=2) as response:
                            ready = json.load(response)
                        if ready.get("ok") and ready.get("version") == version:
                            break
                    except (OSError, urllib.error.URLError):
                        pass
                    time.sleep(1)
                else:
                    raise RuntimeError("Drill readiness timed out")
                try:
                    urllib.request.urlopen(f"http://127.0.0.1:{port}/api/auth/login", timeout=2)
                except urllib.error.HTTPError as error:
                    if error.code != 503:
                        raise RuntimeError(f"Unexpected drill route status {error.code}") from error
                else:
                    raise RuntimeError("Drill unexpectedly allowed a normal API route")
                print(f"Restore drill passed for {version} on loopback")
            finally:
                if process.poll() is None:
                    process.terminate()
                    try:
                        process.wait(timeout=25)
                    except subprocess.TimeoutExpired:
                        process.kill()
                        process.wait()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("server", type=Path)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("--node", default="/usr/local/bin/node")
    args = parser.parse_args()
    drill(args.server.resolve(), args.snapshot.resolve(), args.node)
