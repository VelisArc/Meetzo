import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from replicate import snapshot_database


class SnapshotTests(unittest.TestCase):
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


if __name__ == "__main__":
    unittest.main()
