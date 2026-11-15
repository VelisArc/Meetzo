-- Keep one push target per browser/app installation instead of overwriting a
-- single token on the account profile when a member signs in on another device.
CREATE TABLE IF NOT EXISTS push_devices (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('web', 'fcm')),
  platform TEXT NOT NULL CHECK (platform IN ('web', 'android', 'ios')),
  token_hash TEXT NOT NULL,
  token TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  UNIQUE (uid, kind, token_hash)
);

CREATE INDEX IF NOT EXISTS idx_push_devices_uid_seen
  ON push_devices(uid, last_seen_at DESC);
