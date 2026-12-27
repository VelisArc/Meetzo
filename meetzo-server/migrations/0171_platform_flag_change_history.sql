ALTER TABLE platform_feature_flags ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS platform_flag_changes (
  id TEXT PRIMARY KEY,
  flag_key TEXT NOT NULL,
  revision INTEGER NOT NULL,
  previous_json TEXT,
  current_json TEXT NOT NULL,
  actor_uid TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE(flag_key, revision)
);
CREATE INDEX IF NOT EXISTS idx_platform_flag_changes_key ON platform_flag_changes(flag_key, revision DESC);
