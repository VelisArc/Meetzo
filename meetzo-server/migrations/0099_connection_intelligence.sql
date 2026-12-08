-- Migration 0099: Connection Intelligence
-- Values-alignment quiz results, relationship readiness assessments,
-- slow-dating preferences, re-engagement nudges, and cached compatibility
-- reports. All tables are private to the owner unless noted otherwise.

CREATE TABLE IF NOT EXISTS connection_values_quizzes (
  uid TEXT PRIMARY KEY REFERENCES profiles(uid) ON DELETE CASCADE,
  answers_json TEXT NOT NULL,
  dimension_scores_json TEXT NOT NULL,
  archetype TEXT NOT NULL,
  question_version INTEGER NOT NULL DEFAULT 1,
  completed_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS connection_readiness_assessments (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
  answers_json TEXT NOT NULL,
  score INTEGER NOT NULL CHECK (score >= 0 AND score <= 100),
  archetype TEXT NOT NULL,
  tips_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_readiness_uid_created
  ON connection_readiness_assessments(uid, created_at DESC);

CREATE TABLE IF NOT EXISTS slow_dating_preferences (
  uid TEXT PRIMARY KEY REFERENCES profiles(uid) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  max_new_conversations_per_week INTEGER NOT NULL DEFAULT 3 CHECK (max_new_conversations_per_week BETWEEN 1 AND 21),
  min_days_between_new_matches INTEGER NOT NULL DEFAULT 2 CHECK (min_days_between_new_matches BETWEEN 0 AND 30),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS connection_ghosting_nudges (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
  target_uid TEXT NOT NULL,
  match_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'reengage' CHECK (kind IN ('reengage', 'checkin')),
  message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ghosting_nudges_uid ON connection_ghosting_nudges(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ghosting_nudges_match ON connection_ghosting_nudges(uid, match_id, created_at DESC);

CREATE TABLE IF NOT EXISTS connection_compatibility_reports (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  match_id TEXT NOT NULL,
  partner_uid TEXT NOT NULL,
  overall_score INTEGER NOT NULL CHECK (overall_score BETWEEN 0 AND 100),
  values_alignment INTEGER CHECK (values_alignment IS NULL OR (values_alignment BETWEEN 0 AND 100)),
  interests_alignment INTEGER NOT NULL DEFAULT 50 CHECK (interests_alignment BETWEEN 0 AND 100),
  shared_interests_json TEXT NOT NULL DEFAULT '[]',
  strengths_json TEXT NOT NULL DEFAULT '[]',
  watchouts_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (uid, match_id)
);
CREATE INDEX IF NOT EXISTS idx_compat_reports_uid ON connection_compatibility_reports(uid, created_at DESC);

INSERT OR IGNORE INTO _cf_migrations (name, applied_at)
VALUES ('0099_connection_intelligence.sql', datetime('now'));
