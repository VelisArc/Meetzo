-- Advanced Matching Algorithms
-- Profile vectors, match recommendations, swipe feedback, quality signals

CREATE TABLE IF NOT EXISTS user_profile_vectors (
  uid TEXT PRIMARY KEY,
  embeddings TEXT NOT NULL DEFAULT '[]', -- JSON array of 128 floats
  demographics TEXT NOT NULL DEFAULT '{}', -- JSON object
  interests TEXT NOT NULL DEFAULT '{}', -- JSON object
  personality TEXT NOT NULL DEFAULT '{}', -- JSON object
  "values" TEXT NOT NULL DEFAULT '{}', -- JSON object (quoted: VALUES is a SQLite keyword)
  behavioral TEXT NOT NULL DEFAULT '{}', -- JSON object
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_profile_vectors_updated ON user_profile_vectors(updated_at DESC);

CREATE TABLE IF NOT EXISTS match_recommendations (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  recommended_uid TEXT NOT NULL,
  score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 100),
  factors TEXT NOT NULL DEFAULT '[]', -- JSON array
  match_type TEXT NOT NULL DEFAULT 'recommended' CHECK(match_type IN ('recommended','serendipity','boosted','mutual_interest','second_chance')),
  shown_at TEXT,
  acted_at TEXT,
  action TEXT CHECK(action IN ('like','pass','super_like','ignored')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_match_recommendations_uid ON match_recommendations(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_match_recommendations_acted ON match_recommendations(acted_at) WHERE acted_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS swipe_feedback (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  target_uid TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('like','pass','super_like')),
  match_id TEXT,
  predicted_action TEXT,
  prediction_confidence REAL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_swipe_feedback_uid ON swipe_feedback(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_swipe_feedback_target ON swipe_feedback(target_uid, created_at DESC);

CREATE TABLE IF NOT EXISTS match_quality_signals (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  signal_type TEXT NOT NULL, -- mutual_like, conversation_started, date_scheduled, relationship_formed, etc.
  value REAL NOT NULL,
  metadata TEXT DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_match_quality_match ON match_quality_signals(match_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_match_quality_uid ON match_quality_signals(uid, created_at DESC);

-- Matching algorithm configurations for A/B testing
CREATE TABLE IF NOT EXISTS matching_algorithms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  config TEXT NOT NULL, -- JSON
  is_active INTEGER NOT NULL DEFAULT 0 CHECK(is_active IN (0,1)),
  traffic_allocation REAL NOT NULL DEFAULT 0 CHECK(traffic_allocation BETWEEN 0 AND 1),
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Match outcomes for training
CREATE TABLE IF NOT EXISTS match_outcomes (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL,
  uid_a TEXT NOT NULL,
  uid_b TEXT NOT NULL,
  conversation_length INTEGER NOT NULL DEFAULT 0, -- messages exchanged
  message_count_a INTEGER NOT NULL DEFAULT 0,
  message_count_b INTEGER NOT NULL DEFAULT 0,
  response_rate_a REAL NOT NULL DEFAULT 0,
  response_rate_b REAL NOT NULL DEFAULT 0,
  meeting_occurred INTEGER NOT NULL DEFAULT 0 CHECK(meeting_occurred IN (0,1)),
  meeting_count INTEGER NOT NULL DEFAULT 0,
  relationship_outcome TEXT CHECK(relationship_outcome IN ('dating','relationship','friendship','no_connection','unknown')),
  feedback_score_a INTEGER CHECK(feedback_score_a BETWEEN 1 AND 5),
  feedback_score_b INTEGER CHECK(feedback_score_b BETWEEN 1 AND 5),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_match_outcomes_match ON match_outcomes(match_id);
CREATE INDEX IF NOT EXISTS idx_match_outcomes_users ON match_outcomes(uid_a, uid_b);
