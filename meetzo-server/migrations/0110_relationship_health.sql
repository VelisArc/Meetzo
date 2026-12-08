-- Relationship Health Monitoring Database Tables
-- Comprehensive couple wellness: health scores, communication, conflicts, intimacy, goals, check-ins

-- Relationship Health Assessments
CREATE TABLE IF NOT EXISTS relationship_health (
  couple_id TEXT PRIMARY KEY,
  overall_score INTEGER NOT NULL CHECK(overall_score BETWEEN 0 AND 100),
  dimensions_json TEXT NOT NULL DEFAULT '[]',
  trend TEXT NOT NULL DEFAULT 'stable' CHECK(trend IN ('improving', 'stable', 'declining')),
  alerts_json TEXT NOT NULL DEFAULT '[]',
  strengths_json TEXT NOT NULL DEFAULT '[]',
  growth_areas_json TEXT NOT NULL DEFAULT '[]',
  assessed_at TEXT NOT NULL,
  next_check_in TEXT NOT NULL
);

-- Conflict Events
CREATE TABLE IF NOT EXISTS conflict_events (
  id TEXT PRIMARY KEY,
  couple_id TEXT NOT NULL,
  triggered_at TEXT NOT NULL,
  resolved_at TEXT,
  duration_minutes INTEGER,
  trigger TEXT NOT NULL,
  intensity INTEGER NOT NULL CHECK(intensity BETWEEN 1 AND 5),
  resolution_style TEXT NOT NULL DEFAULT 'collaborative' CHECK(resolution_style IN ('collaborative', 'compromise', 'avoidance', 'accommodation', 'competition')),
  outcome TEXT NOT NULL DEFAULT 'unresolved' CHECK(outcome IN ('resolved', 'escalated', 'unresolved', 'recurring')),
  repair_attempts INTEGER NOT NULL DEFAULT 0,
  repair_successful INTEGER NOT NULL DEFAULT 0,
  notes TEXT
);
CREATE INDEX IF NOT EXISTS idx_conflict_events_couple ON conflict_events(couple_id, triggered_at DESC);
CREATE INDEX IF NOT EXISTS idx_conflict_events_outcome ON conflict_events(outcome, triggered_at DESC);

-- Intimacy Check-ins
CREATE TABLE IF NOT EXISTS intimacy_checkins (
  id TEXT PRIMARY KEY,
  couple_id TEXT NOT NULL,
  user_uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('emotional', 'physical', 'intellectual', 'spiritual', 'experiential')),
  satisfaction INTEGER NOT NULL CHECK(satisfaction BETWEEN 1 AND 5),
  frequency TEXT NOT NULL CHECK(frequency IN ('daily', 'weekly', 'monthly', 'rarely', 'never')),
  desires_json TEXT NOT NULL DEFAULT '[]',
  concerns_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_intimacy_checkins_couple ON intimacy_checkins(couple_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_intimacy_checkins_user ON intimacy_checkins(user_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_intimacy_checkins_type ON intimacy_checkins(type, satisfaction DESC);

-- Relationship Goals
CREATE TABLE IF NOT EXISTS relationship_goals (
  id TEXT PRIMARY KEY,
  couple_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL CHECK(category IN ('communication', 'trust', 'intimacy', 'conflict', 'shared_values', 'support', 'fun', 'growth', 'future_planning')),
  target_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'not_started' CHECK(status IN ('not_started', 'in_progress', 'completed', 'paused')),
  progress INTEGER NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),
  milestones_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_relationship_goals_couple ON relationship_goals(couple_id, target_date ASC);
CREATE INDEX IF NOT EXISTS idx_relationship_goals_status ON relationship_goals(status, target_date ASC);

-- Check-in Sessions
CREATE TABLE IF NOT EXISTS checkin_sessions (
  id TEXT PRIMARY KEY,
  couple_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('weekly', 'monthly', 'quarterly', 'custom')),
  scheduled_at TEXT NOT NULL,
  completed_at TEXT,
  questions_json TEXT NOT NULL DEFAULT '[]',
  responses_json TEXT NOT NULL DEFAULT '[]',
  overall_rating INTEGER CHECK(overall_rating BETWEEN 1 AND 10),
  topics_json TEXT NOT NULL DEFAULT '[]',
  action_items_json TEXT NOT NULL DEFAULT '[]',
  next_check_in_date TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_checkin_sessions_couple ON checkin_sessions(couple_id, scheduled_at DESC);
CREATE INDEX IF NOT EXISTS idx_checkin_sessions_completed ON checkin_sessions(completed_at DESC);

-- Relationship Insights
CREATE TABLE IF NOT EXISTS relationship_insights (
  id TEXT PRIMARY KEY,
  couple_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('pattern', 'milestone', 'improvement', 'concern', 'celebration')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  related_dimension TEXT NOT NULL,
  actionable INTEGER NOT NULL DEFAULT 0,
  suggested_actions_json TEXT NOT NULL DEFAULT '[]',
  priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('low', 'medium', 'high')),
  created_at TEXT NOT NULL,
  acknowledged INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_relationship_insights_couple ON relationship_insights(couple_id, priority DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_relationship_insights_unacked ON relationship_insights(acknowledged, priority DESC) WHERE acknowledged = 0;

-- Couples table (if not exists from other migrations)
CREATE TABLE IF NOT EXISTS couples (
  id TEXT PRIMARY KEY,
  user_a TEXT NOT NULL,
  user_b TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'paused', 'ended')),
  started_at TEXT NOT NULL,
  ended_at TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  UNIQUE(user_a, user_b)
);
CREATE INDEX IF NOT EXISTS idx_couples_user_a ON couples(user_a, status);
CREATE INDEX IF NOT EXISTS idx_couples_user_b ON couples(user_b, status);
