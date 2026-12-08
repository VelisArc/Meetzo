-- Offline-first sync ownership.
--
-- 0135 created the offline-sync tables from a generated schema dump: every
-- table is keyed by a client-supplied id and nothing ties a row to an account.
-- The API that reads them (src/server/offlineSync.ts) is being wired up, so a
-- row must belong to exactly one Meetzo account before any client can query it.
--
-- These columns are nullable and the indexes are guarded: existing installs may
-- hold rows written before ownership existed. They keep uid = NULL and are
-- never returned to a client (every query filters by uid), while a fresh
-- database simply starts empty.

ALTER TABLE offline_entities ADD COLUMN uid TEXT;
ALTER TABLE local_versions ADD COLUMN uid TEXT;
ALTER TABLE device_registry ADD COLUMN uid TEXT;
ALTER TABLE search_index ADD COLUMN uid TEXT;

CREATE INDEX IF NOT EXISTS idx_offline_entities_uid_sync
  ON offline_entities(uid, entity_type, updated_at);
CREATE INDEX IF NOT EXISTS idx_local_versions_uid_device
  ON local_versions(uid, device_id);
CREATE INDEX IF NOT EXISTS idx_device_registry_uid
  ON device_registry(uid);
CREATE INDEX IF NOT EXISTS idx_search_index_uid
  ON search_index(uid, entity_type);
CREATE INDEX IF NOT EXISTS idx_analytics_buffer_user
  ON analytics_buffer(user_id, timestamp);
