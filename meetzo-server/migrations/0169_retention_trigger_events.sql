-- Subject-scoped events used by event-based retention policies.
CREATE TABLE IF NOT EXISTS retention_trigger_events (
  id TEXT PRIMARY KEY,
  event_name TEXT NOT NULL,
  uid TEXT NOT NULL,
  source_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(event_name, uid, source_id)
);
CREATE INDEX IF NOT EXISTS idx_retention_trigger_lookup
  ON retention_trigger_events(event_name, uid, occurred_at);
