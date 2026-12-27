import sqlite3
import tempfile
import unittest
import os
import shutil
import subprocess
import sys
import hashlib
import json
from datetime import datetime, timedelta, timezone
from contextlib import closing
from pathlib import Path

from replicate import snapshot_database
from verify import verify


class SnapshotTests(unittest.TestCase):
    def test_verifier_rejects_stale_and_corrupt_snapshots(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            db = root / "meetzo.db"
            with closing(sqlite3.connect(db)) as conn:
                conn.execute("CREATE TABLE test (id INTEGER)")
            manifest = {"completed_at": datetime.now(timezone.utc).isoformat(),
                        "database_sha256": hashlib.sha256(db.read_bytes()).hexdigest()}
            path = root / "manifest.json"
            path.write_text(json.dumps(manifest))
            verify(root, 300)
            manifest["completed_at"] = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
            path.write_text(json.dumps(manifest))
            with self.assertRaisesRegex(ValueError, "age"):
                verify(root, 300)
            manifest["completed_at"] = datetime.now(timezone.utc).isoformat()
            manifest["database_sha256"] = "invalid"
            path.write_text(json.dumps(manifest))
            with self.assertRaisesRegex(ValueError, "checksum"):
                verify(root, 300)

    def test_online_backup_includes_committed_wal_without_changing_source(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "primary.db"
            snapshot = Path(directory) / "snapshot.db"
            with closing(sqlite3.connect(source)) as live:
                live.execute("PRAGMA journal_mode=WAL")
                live.execute("CREATE TABLE messages (body TEXT)")
                live.execute("INSERT INTO messages VALUES ('committed')")
                live.commit()
                live.execute("INSERT INTO messages VALUES ('uncommitted')")
                snapshot_database(source, snapshot)
                with closing(sqlite3.connect(snapshot)) as copied:
                    self.assertEqual(copied.execute("SELECT body FROM messages").fetchall(), [("committed",)])
                    self.assertEqual(copied.execute("PRAGMA integrity_check").fetchone(), ("ok",))
                live.rollback()
                self.assertEqual(live.execute("SELECT body FROM messages").fetchall(), [("committed",)])

    def test_missing_source_does_not_create_a_backup(self):
        with tempfile.TemporaryDirectory() as directory:
            dest = Path(directory) / "snapshot.db"
            with self.assertRaises(FileNotFoundError):
                snapshot_database(Path(directory) / "missing.db", dest)
            self.assertFalse(dest.exists())

    @unittest.skipUnless(os.name == "posix" and shutil.which("rsync") and Path("/usr/bin/rrsync").exists(),
                         "requires Linux rsync and rrsync")
    def test_restricted_receiver_round_trip(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            receiver, photos, bin_dir = (root / name for name in ("receiver", "photos", "bin"))
            for path in (receiver, photos, bin_dir):
                path.mkdir()
            (photos / "old.jpg").write_bytes(b"old")
            db = root / "primary.db"
            with closing(sqlite3.connect(db)) as live:
                live.execute("PRAGMA journal_mode=WAL")
                live.execute("CREATE TABLE messages (body TEXT)")
                live.execute("INSERT INTO messages VALUES ('first')")
                live.commit()
                fake_ssh = bin_dir / "ssh"
                fake_ssh.write_text("#!/usr/bin/env python3\nimport os, sys, shlex\n"
                                    "i = sys.argv.index('rsync')\n"
                                    "os.environ['SSH_ORIGINAL_COMMAND'] = shlex.join(sys.argv[i:])\n"
                                    "os.execv('/usr/bin/rrsync', ['rrsync', '-wo', os.environ['TEST_RECEIVER']])\n")
                fake_ssh.chmod(0o700)
                key = root / "key"
                key.touch()
                env = {**os.environ, "PATH": str(bin_dir) + os.pathsep + os.environ["PATH"],
                       "TEST_RECEIVER": str(receiver), "REPLICA_HOST": "192.0.2.1", "PRIMARY_DB": str(db),
                       "PRIMARY_PHOTOS": str(photos), "REPLICA_KEY": str(key), "REPLICA_KNOWN_HOSTS": str(key)}
                command = [sys.executable, str(Path(__file__).with_name("replicate.py"))]
                subprocess.run(command, env=env, check=True, capture_output=True, text=True)
                self.assertEqual((receiver / "photos/old.jpg").read_bytes(), b"old")
                (photos / "old.jpg").unlink()
                (photos / "new.jpg").write_bytes(b"new")
                live.execute("INSERT INTO messages VALUES ('second')")
                live.commit()
                subprocess.run(command, env=env, check=True, capture_output=True, text=True)
                self.assertFalse((receiver / "photos/old.jpg").exists())
                self.assertEqual((receiver / "photos/new.jpg").read_bytes(), b"new")
                manifest = json.loads((receiver / "manifest.json").read_text())
                self.assertEqual(hashlib.sha256((receiver / "meetzo.db").read_bytes()).hexdigest(),
                                 manifest["database_sha256"])
                with closing(sqlite3.connect(receiver / "meetzo.db")) as copy:
                    self.assertEqual(copy.execute("SELECT count(*) FROM messages").fetchone(), (2,))
                self.assertEqual(live.execute("SELECT count(*) FROM messages").fetchone(), (2,))


if __name__ == "__main__":
    unittest.main()
