-- A monotonic cursor per changed entity avoids timestamp ties and clock skew.
-- Keep only the latest sequence for each entity; deleted entities remain as
-- tombstones until the owning account or entity is physically removed.
CREATE TABLE IF NOT EXISTS offline_entity_changes (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_key TEXT NOT NULL UNIQUE,
  uid TEXT NOT NULL,
  entity_type TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_offline_entity_changes_pull
  ON offline_entity_changes(uid, entity_type, sequence);
CREATE INDEX IF NOT EXISTS idx_local_versions_entity_lookup
  ON local_versions(uid, device_id, entity_type, entity_id);

-- Successful operation receipts make retries safe after a lost response.
CREATE TABLE IF NOT EXISTS offline_operation_receipts (
  uid TEXT NOT NULL,
  device_id TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  entity_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (uid, device_id, operation_id)
);
CREATE INDEX IF NOT EXISTS idx_offline_receipts_entity ON offline_operation_receipts(entity_key);

INSERT OR IGNORE INTO offline_entity_changes (entity_key, uid, entity_type)
SELECT id, uid, entity_type FROM offline_entities
WHERE uid IS NOT NULL AND entity_type IS NOT NULL
ORDER BY CAST(updated_at AS INTEGER), id;

CREATE TRIGGER IF NOT EXISTS offline_entities_change_insert
AFTER INSERT ON offline_entities
WHEN NEW.uid IS NOT NULL AND NEW.entity_type IS NOT NULL
BEGIN
  INSERT OR REPLACE INTO offline_entity_changes (entity_key, uid, entity_type)
  VALUES (NEW.id, NEW.uid, NEW.entity_type);
END;

CREATE TRIGGER IF NOT EXISTS offline_entities_change_update
AFTER UPDATE ON offline_entities
BEGIN
  DELETE FROM offline_entity_changes WHERE entity_key = OLD.id;
  INSERT OR REPLACE INTO offline_entity_changes (entity_key, uid, entity_type)
  SELECT NEW.id, NEW.uid, NEW.entity_type
  WHERE NEW.uid IS NOT NULL AND NEW.entity_type IS NOT NULL;
END;

CREATE TRIGGER IF NOT EXISTS offline_entities_change_delete
AFTER DELETE ON offline_entities
BEGIN
  DELETE FROM offline_entity_changes WHERE entity_key = OLD.id;
  DELETE FROM offline_operation_receipts WHERE entity_key = OLD.id;
END;
