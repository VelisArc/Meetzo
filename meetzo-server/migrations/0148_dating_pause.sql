-- Migration 0148: Dating Pause (Break Mode) ecosystem.
-- A member-chosen pause that hides the member from new discovery (deck,
-- daily picks) until they resume or the pause expires. History is kept in
-- dating_pauses; dating_pause_current holds at most one active pause per
-- member; dating_pause_notices records which matches were told, once per
-- lifecycle event, so notifications are never duplicated.

CREATE TABLE IF NOT EXISTS dating_pauses (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'ended', 'expired')),
  reason TEXT NOT NULL DEFAULT 'rest' CHECK(reason IN ('rest', 'busy', 'relationship_focus', 'travel', 'wellbeing', 'other')),
  note TEXT,
  duration_days INTEGER NOT NULL CHECK(duration_days BETWEEN 1 AND 90),
  notice_to_matches INTEGER NOT NULL DEFAULT 1 CHECK(notice_to_matches IN (0, 1)),
  matches_notified INTEGER NOT NULL DEFAULT 0,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  ended_at TEXT,
  ended_by TEXT CHECK(ended_by IN ('user', 'expiry')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dating_pauses_uid_status
  ON dating_pauses(uid, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dating_pauses_due
  ON dating_pauses(status, ends_at);

CREATE TABLE IF NOT EXISTS dating_pause_current (
  uid TEXT PRIMARY KEY,
  pause_id TEXT NOT NULL UNIQUE,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (pause_id) REFERENCES dating_pauses(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS dating_pause_notices (
  id TEXT PRIMARY KEY,
  pause_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  match_id TEXT NOT NULL,
  recipient_uid TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('started', 'extended', 'ended')),
  created_at TEXT NOT NULL,
  UNIQUE(pause_id, match_id, kind),
  FOREIGN KEY (pause_id) REFERENCES dating_pauses(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_dating_pause_notices_uid
  ON dating_pause_notices(uid, created_at DESC);

INSERT OR IGNORE INTO _cf_migrations (name, applied_at)
VALUES ('0148_dating_pause.sql', datetime('now'));
