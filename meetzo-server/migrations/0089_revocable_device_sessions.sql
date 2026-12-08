-- Bind each Meetzo JWT pair to one durable device session. A revoked row is
-- retained until the refresh credential expires so an older, session-less
-- refresh token cannot recreate a session after it was signed out remotely.
ALTER TABLE user_sessions ADD COLUMN revoked_at TEXT;

CREATE INDEX IF NOT EXISTS idx_user_sessions_active
  ON user_sessions(uid, revoked_at, expires_at, last_seen_at DESC);
