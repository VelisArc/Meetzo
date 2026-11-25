-- The original FTS table mapped SQLite's integer rowid to message_id, which is
-- TEXT. FTS5 integrity checks and backups then failed with SQLITE_ERROR.
-- Keep FTS rowids aligned with messages.rowid and store the text ID separately.
DROP TRIGGER IF EXISTS messages_ai;
DROP TRIGGER IF EXISTS messages_ad;
DROP TRIGGER IF EXISTS messages_au;
DROP TABLE IF EXISTS messages_fts;

CREATE VIRTUAL TABLE messages_fts USING fts5(
  message_id UNINDEXED,
  match_id UNINDEXED,
  sender_uid UNINDEXED,
  content,
  tokenize='porter unicode61'
);

INSERT INTO messages_fts(rowid, message_id, match_id, sender_uid, content)
SELECT rowid, id, match_id, sender_uid, encrypted_content FROM messages;

CREATE TRIGGER messages_ai AFTER INSERT ON messages BEGIN
  INSERT INTO messages_fts(rowid, message_id, match_id, sender_uid, content)
  VALUES (new.rowid, new.id, new.match_id, new.sender_uid, new.encrypted_content);
END;

CREATE TRIGGER messages_ad AFTER DELETE ON messages BEGIN
  DELETE FROM messages_fts WHERE rowid = old.rowid;
END;

CREATE TRIGGER messages_au AFTER UPDATE ON messages BEGIN
  DELETE FROM messages_fts WHERE rowid = old.rowid;
  INSERT INTO messages_fts(rowid, message_id, match_id, sender_uid, content)
  VALUES (new.rowid, new.id, new.match_id, new.sender_uid, new.encrypted_content);
END;
