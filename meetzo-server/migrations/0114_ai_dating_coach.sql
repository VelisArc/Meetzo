-- AI Dating Coach System
-- Session-based AI coaching: profile review, message analysis, date prep, relationship advice, breakup support

CREATE TABLE IF NOT EXISTS dating_coach_sessions (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  session_type TEXT NOT NULL CHECK(session_type IN ('conversation','profile_review','message_analysis','date_prep','relationship_advice','breakup_support')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','expired','cancelled')),
  topic TEXT,
  context_payload TEXT NOT NULL DEFAULT '{}',
  ai_response TEXT NOT NULL DEFAULT '{}',
  satisfaction_rating INTEGER CHECK(satisfaction_rating BETWEEN 1 AND 5),
  feedback_text TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS profile_reviews (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  overall_score INTEGER NOT NULL CHECK(overall_score BETWEEN 0 AND 100),
  category_scores TEXT NOT NULL DEFAULT '{}',
  strengths TEXT NOT NULL DEFAULT '[]',
  growth_areas TEXT NOT NULL DEFAULT '[]',
  actionable_tips TEXT NOT NULL DEFAULT '[]',
  ai_summary TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  FOREIGN KEY (session_id) REFERENCES dating_coach_sessions(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS message_analyses (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  message_text TEXT NOT NULL,
  emotional_tone TEXT,
  attachment_signals TEXT NOT NULL DEFAULT '[]',
  improvement_suggestions TEXT NOT NULL DEFAULT '[]',
  analysis_payload TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  FOREIGN KEY (session_id) REFERENCES dating_coach_sessions(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS date_prep_plans (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  conversation_starters TEXT NOT NULL DEFAULT '[]',
  topics_to_explore TEXT NOT NULL DEFAULT '[]',
  topics_to_avoid TEXT NOT NULL DEFAULT '[]',
  preparation_checklist TEXT NOT NULL DEFAULT '[]',
  mindset_reminders TEXT NOT NULL DEFAULT '[]',
  safety_plan TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  FOREIGN KEY (session_id) REFERENCES dating_coach_sessions(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS relationship_advice (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  relationship_stage TEXT NOT NULL,
  guidance TEXT NOT NULL DEFAULT '[]',
  exercises TEXT NOT NULL DEFAULT '[]',
  resources TEXT NOT NULL DEFAULT '[]',
  follow_up_scheduled_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (session_id) REFERENCES dating_coach_sessions(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS breakup_support (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  stage TEXT NOT NULL,
  personalized_advice TEXT NOT NULL DEFAULT '[]',
  daily_practices TEXT NOT NULL DEFAULT '[]',
  warning_signs TEXT NOT NULL DEFAULT '[]',
  professional_help_guidance TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  FOREIGN KEY (session_id) REFERENCES dating_coach_sessions(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS coach_profiles (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  specialty TEXT NOT NULL,
  rating REAL NOT NULL DEFAULT 0 CHECK(rating BETWEEN 0 AND 5),
  session_count INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS coach_session_feedback (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  comment TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (session_id) REFERENCES dating_coach_sessions(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS ai_coach_insights (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  insight_type TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  strength TEXT NOT NULL DEFAULT 'medium',
  is_read INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
