-- Usage is capped at one row per account and UTC day. last_swipe_id makes
-- accounting idempotent when the same rewind request is retried.
CREATE TABLE IF NOT EXISTS swipe_rewind_usage (
  uid TEXT PRIMARY KEY,
  utc_day TEXT NOT NULL CHECK (length(utc_day) = 10),
  rewinds INTEGER NOT NULL DEFAULT 0 CHECK (rewinds >= 0),
  last_swipe_id INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
