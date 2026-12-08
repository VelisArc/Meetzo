-- AI Relationship Coach System
-- Coaching sessions, messages, insights, plans, and conversation analysis

CREATE TABLE IF NOT EXISTS ai_coaching_sessions (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('compatibility','conversation','conflict','planning','wellness','growth')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','archived')),
  context TEXT NOT NULL DEFAULT '{}', -- JSON
  messages TEXT NOT NULL DEFAULT '[]', -- JSON array of CoachMessage
  insights TEXT NOT NULL DEFAULT '[]', -- JSON array of CoachInsight
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS coaching_plans (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  goals TEXT NOT NULL DEFAULT '[]', -- JSON array of CoachingGoal
  milestones TEXT NOT NULL DEFAULT '[]', -- JSON array of CoachingMilestone
  daily_practices TEXT NOT NULL DEFAULT '[]', -- JSON array of DailyPractice
  progress TEXT NOT NULL DEFAULT '{}', -- JSON CoachingProgress
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_coaching_plans_uid ON coaching_plans(uid);

CREATE TABLE IF NOT EXISTS conversation_analyses (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  match_uid TEXT NOT NULL,
  analysis TEXT NOT NULL, -- JSON ConversationAnalysis
  suggestions TEXT NOT NULL DEFAULT '[]', -- JSON array of ConversationSuggestion
  generated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_conversation_analyses_pair ON conversation_analyses(uid, match_uid, generated_at DESC);

CREATE TABLE IF NOT EXISTS relationship_predictions (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  match_uid TEXT NOT NULL,
  prediction TEXT NOT NULL, -- JSON RelationshipPrediction
  generated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_relationship_predictions_pair ON relationship_predictions(uid, match_uid, generated_at DESC);

CREATE TABLE IF NOT EXISTS coaching_activities (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  activity_type TEXT NOT NULL CHECK(activity_type IN ('practice','milestone','goal','session')),
  activity_id TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_coaching_activities_uid ON coaching_activities(uid, completed_at DESC);
CREATE INDEX IF NOT EXISTS idx_coaching_activities_plan ON coaching_activities(plan_id, completed_at);
