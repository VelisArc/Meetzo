-- A transaction-scoped guard prevents sync writes from also producing a
-- duplicate server operation. SQLite serializes writers and rolls this guard
-- back if the transaction fails.
CREATE TABLE IF NOT EXISTS sync_write_context (
  owner_uid TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  PRIMARY KEY (owner_uid, entity_type, entity_id)
);

CREATE TRIGGER IF NOT EXISTS profiles_sync_canonical_update
AFTER UPDATE OF full_name, bio, city, location, occupation, education,
  interests, languages, favorites, incognito ON profiles
WHEN (
  OLD.full_name IS NOT NEW.full_name OR OLD.bio IS NOT NEW.bio OR
  OLD.city IS NOT NEW.city OR OLD.location IS NOT NEW.location OR
  OLD.occupation IS NOT NEW.occupation OR OLD.education IS NOT NEW.education OR
  OLD.interests IS NOT NEW.interests OR OLD.languages IS NOT NEW.languages OR
  OLD.favorites IS NOT NEW.favorites OR OLD.incognito IS NOT NEW.incognito
) AND NOT EXISTS (
  SELECT 1 FROM sync_write_context
  WHERE owner_uid = NEW.uid AND entity_type = 'profile' AND entity_id = NEW.uid
)
BEGIN
  INSERT INTO sync_entity_versions(owner_uid, entity_type, entity_id, vector_clock)
  VALUES (NEW.uid, 'profile', NEW.uid, '{"server":1}')
  ON CONFLICT(owner_uid, entity_type, entity_id) DO UPDATE SET
    vector_clock = json_set(vector_clock, '$.server', COALESCE(json_extract(vector_clock, '$.server'), 0) + 1);

  INSERT INTO sync_operations
    (id, entity_type, entity_id, operation, payload, vector_clock, client_id,
     timestamp, checksum, owner_uid, client_operation_id)
  SELECT 'server:' || lower(hex(randomblob(16))), 'profile', NEW.uid, 'update',
    json_object(
      'full_name', NEW.full_name, 'bio', NEW.bio, 'city', NEW.city,
      'location', NEW.location, 'occupation', NEW.occupation, 'education', NEW.education,
      'interests', json(CASE WHEN json_valid(NEW.interests) THEN NEW.interests ELSE 'null' END),
      'languages', json(CASE WHEN json_valid(NEW.languages) THEN NEW.languages ELSE 'null' END),
      'favorites', json(CASE WHEN json_valid(NEW.favorites) THEN NEW.favorites ELSE 'null' END),
      'incognito', json(CASE WHEN NEW.incognito THEN 'true' ELSE 'false' END)
    ),
    vector_clock, NEW.uid || ':server', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    '', NEW.uid, NULL
  FROM sync_entity_versions
  WHERE owner_uid = NEW.uid AND entity_type = 'profile' AND entity_id = NEW.uid;
END;

CREATE TRIGGER IF NOT EXISTS notifications_sync_canonical_update
AFTER UPDATE OF read_at, seen_at, archived_at ON notifications
WHEN (OLD.read_at IS NOT NEW.read_at OR OLD.seen_at IS NOT NEW.seen_at OR
      OLD.archived_at IS NOT NEW.archived_at)
  AND NOT EXISTS (
    SELECT 1 FROM sync_write_context
    WHERE owner_uid = NEW.uid AND entity_type = 'notification' AND entity_id = NEW.id
  )
BEGIN
  INSERT INTO sync_entity_versions(owner_uid, entity_type, entity_id, vector_clock)
  VALUES (NEW.uid, 'notification', NEW.id, '{"server":1}')
  ON CONFLICT(owner_uid, entity_type, entity_id) DO UPDATE SET
    vector_clock = json_set(vector_clock, '$.server', COALESCE(json_extract(vector_clock, '$.server'), 0) + 1);

  INSERT INTO sync_operations
    (id, entity_type, entity_id, operation, payload, vector_clock, client_id,
     timestamp, checksum, owner_uid, client_operation_id)
  SELECT 'server:' || lower(hex(randomblob(16))), 'notification', NEW.id, 'update',
    json_object('read_at', NEW.read_at, 'seen_at', NEW.seen_at, 'archived_at', NEW.archived_at),
    vector_clock, NEW.uid || ':server', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    '', NEW.uid, NULL
  FROM sync_entity_versions
  WHERE owner_uid = NEW.uid AND entity_type = 'notification' AND entity_id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS notifications_sync_canonical_insert
AFTER INSERT ON notifications
WHEN EXISTS (SELECT 1 FROM profiles WHERE uid = NEW.uid)
  AND NOT EXISTS (
    SELECT 1 FROM sync_write_context
    WHERE owner_uid = NEW.uid AND entity_type = 'notification' AND entity_id = NEW.id
  )
BEGIN
  INSERT INTO sync_entity_versions(owner_uid, entity_type, entity_id, vector_clock)
  VALUES (NEW.uid, 'notification', NEW.id, '{"server":1}')
  ON CONFLICT(owner_uid, entity_type, entity_id) DO UPDATE SET
    vector_clock = json_set(vector_clock, '$.server', COALESCE(json_extract(vector_clock, '$.server'), 0) + 1);
  INSERT INTO sync_operations
    (id, entity_type, entity_id, operation, payload, vector_clock, client_id,
     timestamp, checksum, owner_uid, client_operation_id)
  SELECT 'server:' || lower(hex(randomblob(16))), 'notification', NEW.id, 'create',
    json_object('read_at', NEW.read_at, 'seen_at', NEW.seen_at, 'archived_at', NEW.archived_at),
    vector_clock, NEW.uid || ':server', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    '', NEW.uid, NULL
  FROM sync_entity_versions
  WHERE owner_uid = NEW.uid AND entity_type = 'notification' AND entity_id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS notifications_sync_canonical_delete
AFTER DELETE ON notifications
WHEN EXISTS (SELECT 1 FROM profiles WHERE uid = OLD.uid)
  AND NOT EXISTS (
    SELECT 1 FROM sync_write_context
    WHERE owner_uid = OLD.uid AND entity_type = 'notification' AND entity_id = OLD.id
  )
BEGIN
  INSERT INTO sync_entity_versions(owner_uid, entity_type, entity_id, vector_clock)
  VALUES (OLD.uid, 'notification', OLD.id, '{"server":1}')
  ON CONFLICT(owner_uid, entity_type, entity_id) DO UPDATE SET
    vector_clock = json_set(vector_clock, '$.server', COALESCE(json_extract(vector_clock, '$.server'), 0) + 1);
  INSERT INTO sync_operations
    (id, entity_type, entity_id, operation, payload, vector_clock, client_id,
     timestamp, checksum, owner_uid, client_operation_id)
  SELECT 'server:' || lower(hex(randomblob(16))), 'notification', OLD.id, 'delete',
    '{}', vector_clock, OLD.uid || ':server', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    '', OLD.uid, NULL
  FROM sync_entity_versions
  WHERE owner_uid = OLD.uid AND entity_type = 'notification' AND entity_id = OLD.id;
END;
