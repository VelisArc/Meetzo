CREATE TABLE IF NOT EXISTS couple_ranking_opt_in (
  space_id TEXT NOT NULL REFERENCES couple_spaces(id) ON DELETE CASCADE,
  uid TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  PRIMARY KEY (space_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_couple_ranking_uid ON couple_ranking_opt_in(uid);
CREATE INDEX IF NOT EXISTS idx_messages_sender_timestamp ON messages(sender_uid, timestamp);
