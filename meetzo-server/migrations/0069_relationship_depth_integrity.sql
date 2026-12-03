-- Relationship-depth lifecycle and Spotlight analytics.
--
-- Migration 0067 adds paid Spotlight sessions. This migration ensures one
-- active session per member, makes start requests safely replayable, and
-- deduplicates exposures and taps per viewer/session pair. `utc_day` records
-- the first observed day for daily aggregates; each session counts one unique
-- viewer over its full lifetime.

ALTER TABLE spotlight_sessions ADD COLUMN idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_spotlight_one_active_per_uid
  ON spotlight_sessions(uid)
  WHERE status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS idx_spotlight_idempotency
  ON spotlight_sessions(uid, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS spotlight_exposures (
  session_id TEXT NOT NULL,
  viewer_uid TEXT NOT NULL,
  utc_day    TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(session_id, viewer_uid),
  FOREIGN KEY (session_id) REFERENCES spotlight_sessions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_spotlight_exposures_viewer
  ON spotlight_exposures(viewer_uid, created_at DESC);

CREATE TABLE IF NOT EXISTS spotlight_taps (
  session_id TEXT NOT NULL,
  viewer_uid TEXT NOT NULL,
  utc_day    TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(session_id, viewer_uid),
  FOREIGN KEY (session_id) REFERENCES spotlight_sessions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_spotlight_taps_viewer
  ON spotlight_taps(viewer_uid, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_album_grants_pair_status
  ON photo_album_grants(owner_uid, grantee_uid, status, expires_at);

CREATE INDEX IF NOT EXISTS idx_album_access_grant
  ON photo_album_access_log(granted_id, created_at DESC);
