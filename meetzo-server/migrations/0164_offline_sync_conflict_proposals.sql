-- Retain rejected device edits until the user resolves the conflict.
CREATE TABLE IF NOT EXISTS offline_conflict_proposals (
  uid TEXT NOT NULL,
  device_id TEXT NOT NULL,
  entity_key TEXT NOT NULL,
  server_version INTEGER NOT NULL,
  operation TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (uid, device_id, entity_key)
);
CREATE INDEX IF NOT EXISTS idx_offline_conflict_entity ON offline_conflict_proposals(entity_key);
CREATE TRIGGER IF NOT EXISTS offline_conflict_entity_delete
AFTER DELETE ON offline_entities
BEGIN
  DELETE FROM offline_conflict_proposals WHERE entity_key = OLD.id;
END;
