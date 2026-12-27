#!/usr/bin/env python3
"""Publish a consistent SQLite backup and media to a restricted SSH receiver."""

import hashlib
import ipaddress
import json
import os
from contextlib import closing
from pathlib import Path
import shlex
import sqlite3
import subprocess
import tempfile
from datetime import datetime, timezone


def snapshot_database(source: Path, destination: Path) -> None:
    if not source.is_file():
        raise FileNotFoundError(source)
    with closing(sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)) as reader:
        with closing(sqlite3.connect(destination)) as writer:
            reader.backup(writer, pages=256, sleep=0.05)
            if writer.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
                raise RuntimeError("SQLite backup failed quick_check")
    destination.chmod(0o600)


def main() -> None:
    host = str(ipaddress.IPv4Address(os.environ["REPLICA_HOST"]))
    db = Path(os.environ.get("PRIMARY_DB", "/opt/meetzo/repo/meetzo-server/data/meetzo.db"))
    photos = Path(os.environ.get("PRIMARY_PHOTOS", "/opt/meetzo/repo/meetzo-server/data/photos"))
    key = Path(os.environ.get("REPLICA_KEY", "/home/ubuntu/.ssh/meetzo_replica_sync"))
    known_hosts = Path(os.environ.get("REPLICA_KNOWN_HOSTS", "/home/ubuntu/.ssh/meetzo_replica_known_hosts"))
    if not photos.is_dir() or not key.is_file() or not known_hosts.is_file():
        raise RuntimeError("Missing media directory, SSH key, or pinned host key")
    ssh = shlex.join(["ssh", "-i", str(key), "-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes",
                      "-o", "StrictHostKeyChecking=yes", "-o", f"UserKnownHostsFile={known_hosts}",
                      "-o", "ConnectTimeout=10"])
    base = ["rsync", "-rt", "--chmod=F600,D700", "--timeout=60", "-e", ssh]
    remote = f"ubuntu@{host}:./"
    with tempfile.TemporaryDirectory(prefix="meetzo-replica-") as directory:
        staging = Path(directory)
        snapshot = staging / "meetzo.db"
        snapshot_database(db, snapshot)
        # Only the dedicated receiver's photos directory can be pruned.
        subprocess.run(base + ["--delete-delay", "--max-delete=1000", "--", str(photos) + "/", remote + "photos/"], check=True)
        # rsync writes to a temporary file and renames it after transfer.
        # Timestamp and size alone can match two distinct snapshots.
        subprocess.run(base + ["--checksum", "--", str(snapshot), remote + "meetzo.db"], check=True)
        with snapshot.open("rb") as data:
            digest = hashlib.file_digest(data, "sha256").hexdigest()
        manifest = staging / "manifest.json"
        manifest.write_text(json.dumps({"completed_at": datetime.now(timezone.utc).isoformat(),
                                         "database_sha256": digest}) + "\n", encoding="utf-8")
        subprocess.run(base + ["--checksum", "--", str(manifest), remote + "manifest.json"], check=True)
    print("Replica snapshot published successfully", flush=True)


if __name__ == "__main__":
    main()
