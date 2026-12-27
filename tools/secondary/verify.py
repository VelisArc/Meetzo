#!/usr/bin/env python3
"""Check a received snapshot without opening it for writes."""

import argparse
from contextlib import closing
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sqlite3


def verify(directory: Path, max_age: int) -> None:
    manifest_path = directory / "manifest.json"
    manifest_bytes = manifest_path.read_bytes()
    manifest = json.loads(manifest_bytes)
    completed = datetime.fromisoformat(manifest["completed_at"])
    if completed.tzinfo is None:
        raise ValueError("Manifest timestamp lacks a timezone")
    age = (datetime.now(timezone.utc) - completed).total_seconds()
    if age < -60 or age > max_age:
        raise ValueError(f"Snapshot age outside allowed range: {age:.0f}s")
    db = directory / "meetzo.db"
    with db.open("rb") as data:
        digest = hashlib.file_digest(data, "sha256").hexdigest()
    if digest != manifest["database_sha256"]:
        raise ValueError("Database checksum does not match manifest")
    with closing(sqlite3.connect(db.resolve().as_uri() + "?mode=ro&immutable=1", uri=True)) as conn:
        if conn.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise ValueError("Database integrity check failed")
    if manifest_path.read_bytes() != manifest_bytes:
        raise ValueError("Snapshot changed during verification; retry")
    print(f"Replica verified, age {age:.0f}s")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    parser.add_argument("--max-age", type=int, default=300)
    args = parser.parse_args()
    verify(args.directory, args.max_age)
