-- Settings sync needs a durable table with the exact fields its clients write.
-- The older user_preferences table serves AI matching and has a different
-- schema, so sharing it would create a cross-feature contract mismatch.
CREATE TABLE IF NOT EXISTS user_settings (
  uid TEXT PRIMARY KEY REFERENCES profiles(uid) ON DELETE CASCADE,
  theme TEXT NOT NULL DEFAULT 'light',
  locale TEXT NOT NULL DEFAULT 'en',
  timezone TEXT NOT NULL DEFAULT 'UTC',
  notifications_enabled INTEGER NOT NULL DEFAULT 1 CHECK (notifications_enabled IN (0, 1)),
  email_notifications INTEGER NOT NULL DEFAULT 1 CHECK (email_notifications IN (0, 1)),
  push_notifications INTEGER NOT NULL DEFAULT 1 CHECK (push_notifications IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
