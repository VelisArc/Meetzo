-- Keep client operation IDs scoped to their account and device. The feed uses
-- server-assigned sequences so equal or client-supplied timestamps cannot
-- cause pagination gaps.
ALTER TABLE sync_operations ADD COLUMN owner_uid TEXT;
ALTER TABLE sync_operations ADD COLUMN client_operation_id TEXT;

-- Legacy rows used "<uid>:<clientId>" in client_id. Prefer the longest
-- matching UID if an installation has IDs containing colons.
UPDATE sync_operations
SET owner_uid = (
  SELECT p.uid FROM profiles p
  WHERE substr(sync_operations.client_id, 1, length(p.uid) + 1) = p.uid || ':'
  ORDER BY length(p.uid) DESC LIMIT 1
), client_operation_id = id;

CREATE INDEX IF NOT EXISTS idx_sync_operations_owner_entity
  ON sync_operations(owner_uid, entity_type, entity_id);
CREATE TABLE IF NOT EXISTS sync_operation_feed (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  operation_key TEXT NOT NULL UNIQUE,
  owner_uid TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sync_operation_feed_owner
  ON sync_operation_feed(owner_uid, sequence);
CREATE TABLE IF NOT EXISTS sync_client_state (
  owner_uid TEXT NOT NULL,
  client_id TEXT NOT NULL,
  last_sync_timestamp TEXT NOT NULL,
  vector_clock TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY (owner_uid, client_id)
);
CREATE TABLE IF NOT EXISTS sync_entity_versions (
  owner_uid TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  vector_clock TEXT NOT NULL,
  PRIMARY KEY (owner_uid, entity_type, entity_id)
);
INSERT OR IGNORE INTO sync_operation_feed(operation_key, owner_uid)
SELECT id, owner_uid FROM sync_operations
WHERE owner_uid IS NOT NULL
ORDER BY timestamp, id;
INSERT OR IGNORE INTO sync_entity_versions(owner_uid, entity_type, entity_id, vector_clock)
SELECT owner_uid, entity_type, entity_id, vector_clock
FROM (
  SELECT f.owner_uid, o.entity_type, o.entity_id,
    CASE WHEN json_valid(o.vector_clock) THEN o.vector_clock ELSE '{}' END AS vector_clock,
    ROW_NUMBER() OVER (
      PARTITION BY f.owner_uid, o.entity_type, o.entity_id ORDER BY f.sequence DESC
    ) AS position
  FROM sync_operation_feed f JOIN sync_operations o ON o.id = f.operation_key
) WHERE position = 1;

CREATE TRIGGER IF NOT EXISTS sync_operations_feed_insert
AFTER INSERT ON sync_operations WHEN NEW.owner_uid IS NOT NULL
BEGIN
  INSERT OR REPLACE INTO sync_operation_feed(operation_key, owner_uid)
  VALUES (NEW.id, NEW.owner_uid);
END;
CREATE TRIGGER IF NOT EXISTS sync_operations_feed_update
AFTER UPDATE ON sync_operations
BEGIN
  DELETE FROM sync_operation_feed WHERE operation_key = OLD.id;
  INSERT OR REPLACE INTO sync_operation_feed(operation_key, owner_uid)
  SELECT NEW.id, NEW.owner_uid WHERE NEW.owner_uid IS NOT NULL;
END;
CREATE TRIGGER IF NOT EXISTS sync_operations_feed_delete
AFTER DELETE ON sync_operations
BEGIN
  DELETE FROM sync_operation_feed WHERE operation_key = OLD.id;
END;

-- Both permanent account deletion paths remove the profile. Remove the
-- corresponding sync payloads and device state in the same transaction.
CREATE TRIGGER IF NOT EXISTS profiles_delete_sync_history
AFTER DELETE ON profiles
BEGIN
  DELETE FROM sync_operations WHERE owner_uid = OLD.uid;
  DELETE FROM sync_operation_feed WHERE owner_uid = OLD.uid;
  DELETE FROM sync_client_state WHERE owner_uid = OLD.uid;
  DELETE FROM sync_entity_versions WHERE owner_uid = OLD.uid;
END;
