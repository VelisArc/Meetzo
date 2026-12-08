-- AI Dating Coach Database Tables
-- Comprehensive AI-powered dating coach with multiple session types, profile reviews, message analysis, date prep, relationship advice, and breakup support

-- AI Dating Coach Sessions (comprehensive coaching sessions)
CREATE TABLE IF NOT EXISTS dating_coach_sessions (
  id TEXT PRIMARY KEY,
  user_uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('conversation', 'profile_review', 'message_analysis', 'date_prep', 'relationship_advice', 'breakup_support')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'completed', 'archived')),
  context_json TEXT NOT NULL DEFAULT '{}',
  messages_json TEXT NOT NULL DEFAULT '[]',
  insights_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_dating_coach_sessions_user ON dating_coach_sessions(user_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dating_coach_sessions_status ON dating_coach_sessions(status, updated_at DESC);

-- Profile Reviews (AI-powered profile analysis and optimization)
CREATE TABLE IF NOT EXISTS profile_reviews (
  id TEXT PRIMARY KEY,
  user_uid TEXT NOT NULL,
  reviewed_uid TEXT NOT NULL,
  overall_score INTEGER NOT NULL CHECK(overall_score BETWEEN 0 AND 100),
  categories_json TEXT NOT NULL DEFAULT '{}',
  strengths_json TEXT NOT NULL DEFAULT '[]',
  improvements_json TEXT NOT NULL DEFAULT '[]',
  suggestions_json TEXT NOT NULL DEFAULT '[]',
  generated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_profile_reviews_user ON profile_reviews(user_uid, generated_at DESC);
CREATE INDEX IF NOT EXISTS idx_profile_reviews_reviewed ON profile_reviews(reviewed_uid, generated_at DESC);

-- Message Analyses (Communication pattern analysis)
CREATE TABLE IF NOT EXISTS message_analyses (
  id TEXT PRIMARY KEY,
  user_uid TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  messages_analyzed INTEGER NOT NULL DEFAULT 0,
  patterns_json TEXT NOT NULL DEFAULT '[]',
  suggestions_json TEXT NOT NULL DEFAULT '[]',
  emotional_tone_json TEXT NOT NULL DEFAULT '{}',
  attachment_signals_json TEXT NOT NULL DEFAULT '[]',
  generated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_message_analyses_user ON message_analyses(user_uid, generated_at DESC);
CREATE INDEX IF NOT EXISTS idx_message_analyses_conversation ON message_analyses(conversation_id, generated_at DESC);

-- Date Preparation Plans
CREATE TABLE IF NOT EXISTS date_prep_plans (
  id TEXT PRIMARY KEY,
  user_uid TEXT NOT NULL,
  match_uid TEXT,
  date_details_json TEXT NOT NULL DEFAULT '{}',
  conversation_starters_json TEXT NOT NULL DEFAULT '[]',
  topics_to_explore_json TEXT NOT NULL DEFAULT '[]',
  topics_to_avoid_json TEXT NOT NULL DEFAULT '[]',
  preparation_checklist_json TEXT NOT NULL DEFAULT '[]',
  mindset_reminders_json TEXT NOT NULL DEFAULT '[]',
  safety_plan TEXT,
  generated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_date_prep_user ON date_prep_plans(user_uid, generated_at DESC);
CREATE INDEX IF NOT EXISTS idx_date_prep_match ON date_prep_plans(match_uid, generated_at DESC);

-- Relationship Advice
CREATE TABLE IF NOT EXISTS relationship_advice (
  id TEXT PRIMARY KEY,
  user_uid TEXT NOT NULL,
  relationship_stage TEXT NOT NULL CHECK(relationship_stage IN ('dating', 'exclusive', 'committed', 'long_term', 'rough_patch', 'breakup')),
  situation TEXT NOT NULL,
  advice_json TEXT NOT NULL DEFAULT '[]',
  exercises_json TEXT NOT NULL DEFAULT '[]',
  resources_json TEXT NOT NULL DEFAULT '[]',
  follow_up_date TEXT,
  generated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_relationship_advice_user ON relationship_advice(user_uid, generated_at DESC);

-- Breakup Support
CREATE TABLE IF NOT EXISTS breakup_support (
  id TEXT PRIMARY KEY,
  user_uid TEXT NOT NULL,
  stage TEXT NOT NULL CHECK(stage IN ('shock', 'denial', 'anger', 'bargaining', 'depression', 'acceptance', 'growth')),
  days_since_breakup INTEGER NOT NULL,
  advice_json TEXT NOT NULL DEFAULT '[]',
  daily_practices_json TEXT NOT NULL DEFAULT '[]',
  warning_signs_json TEXT NOT NULL DEFAULT '[]',
  when_to_seek_help_json TEXT NOT NULL DEFAULT '[]',
  generated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_breakup_support_user ON breakup_support(user_uid, generated_at DESC);

-- Coach Profiles (User preferences and settings for AI coach)
CREATE TABLE IF NOT EXISTS coach_profiles (
  user_uid TEXT PRIMARY KEY,
  coaching_style TEXT NOT NULL DEFAULT 'balanced' CHECK(coaching_style IN ('gentle', 'balanced', 'direct', 'challenging')),
  focus_areas_json TEXT NOT NULL DEFAULT '[]', -- ['communication', 'boundaries', 'attachment', 'dating_strategy', 'self_awareness']
  preferred_session_length TEXT NOT NULL DEFAULT 'medium' CHECK(preferred_session_length IN ('short', 'medium', 'long')),
  notification_enabled INTEGER NOT NULL DEFAULT 1,
  daily_checkin_time TEXT, -- HH:MM format
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_coach_profiles_updated ON coach_profiles(updated_at DESC);

-- Coach Session Feedback (User ratings for coaching sessions)
CREATE TABLE IF NOT EXISTS coach_session_feedback (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  user_uid TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  helpful_aspects_json TEXT NOT NULL DEFAULT '[]',
  improvement_suggestions TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_coach_feedback_session ON coach_session_feedback(session_id);
CREATE INDEX IF NOT EXISTS idx_coach_feedback_user ON coach_session_feedback(user_uid, created_at DESC);

-- AI Coach Insights Library (Pre-generated insights for quick delivery)
CREATE TABLE IF NOT EXISTS ai_coach_insights (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL CHECK(category IN ('communication', 'attachment', 'boundaries', 'self_awareness', 'dating_strategy', 'profile_optimization', 'red_flags', 'green_flags')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  actionable INTEGER NOT NULL DEFAULT 1,
  priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('low', 'medium', 'high')),
  tags_json TEXT NOT NULL DEFAULT '[]',
  target_stages_json TEXT NOT NULL DEFAULT '[]', -- which relationship stages this applies to
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_coach_insights_category ON ai_coach_insights(category, priority DESC);
