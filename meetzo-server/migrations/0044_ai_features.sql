-- Meetzo AI/ML Features Expansion
-- AI-powered profile optimization, smart matching, conversation starters, content moderation

-- AI Profile Analysis & Optimization
CREATE TABLE IF NOT EXISTS ai_profile_analyses (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  analysis_type TEXT NOT NULL CHECK(analysis_type IN ('photo_quality', 'bio_optimization', 'completeness', 'authenticity', 'attractiveness', 'safety')),
  score REAL NOT NULL CHECK(score BETWEEN 0 AND 100),
  insights_json TEXT NOT NULL DEFAULT '{}',
  recommendations_json TEXT NOT NULL DEFAULT '[]',
  model_version TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_profile_analyses_uid ON ai_profile_analyses(uid, analysis_type, created_at DESC);

-- AI Conversation Starters & Icebreakers
CREATE TABLE IF NOT EXISTS ai_conversation_starters (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  starter_text TEXT NOT NULL,
  starter_type TEXT NOT NULL CHECK(starter_type IN ('question', 'compliment', 'shared_interest', 'playful', 'deep', 'situational')),
  context_json TEXT NOT NULL DEFAULT '{}',
  ai_model TEXT NOT NULL,
  confidence_score REAL NOT NULL CHECK(confidence_score BETWEEN 0 AND 1),
  used_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_conversation_starters_match ON ai_conversation_starters(match_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_conversation_starters_sender ON ai_conversation_starters(sender_uid, created_at DESC);

-- AI Compatibility Scores (deep compatibility beyond mutual intent)
CREATE TABLE IF NOT EXISTS ai_compatibility_scores (
  uid_a TEXT NOT NULL,
  uid_b TEXT NOT NULL,
  overall_score REAL NOT NULL CHECK(overall_score BETWEEN 0 AND 100),
  dimensions_json TEXT NOT NULL DEFAULT '{}', -- personality, values, lifestyle, communication, attraction, long_term
  personality_match REAL,
  values_alignment REAL,
  lifestyle_compatibility REAL,
  communication_style_match REAL,
  attraction_indicators REAL,
  long_term_potential REAL,
  model_version TEXT NOT NULL,
  computed_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY(uid_a, uid_b)
);
CREATE INDEX IF NOT EXISTS idx_ai_compatibility_uid_a ON ai_compatibility_scores(uid_a, overall_score DESC);
CREATE INDEX IF NOT EXISTS idx_ai_compatibility_uid_b ON ai_compatibility_scores(uid_b, overall_score DESC);

-- AI Content Moderation (enhanced beyond current moderation_signals)
CREATE TABLE IF NOT EXISTS ai_content_moderation (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK(content_type IN ('message', 'profile_bio', 'profile_photo', 'event_description', 'circle_description', 'support_ticket')),
  uid TEXT NOT NULL,
  moderation_categories_json TEXT NOT NULL DEFAULT '[]', -- spam, harassment, hate_speech, sexual_content, violence, scam, self_harm, child_safety, pii
  severity_score REAL NOT NULL CHECK(severity_score BETWEEN 0 AND 100),
  action_taken TEXT NOT NULL DEFAULT 'none' CHECK(action_taken IN ('none', 'flagged', 'hidden', 'removed', 'user_warned', 'user_suspended', 'user_banned', 'escalated_to_human')),
  ai_model TEXT NOT NULL,
  confidence REAL NOT NULL CHECK(confidence BETWEEN 0 AND 1),
  human_reviewed INTEGER DEFAULT 0,
  reviewer_uid TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_moderation_content ON ai_content_moderation(content_id, content_type);
CREATE INDEX IF NOT EXISTS idx_ai_moderation_uid ON ai_content_moderation(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_moderation_queue ON ai_content_moderation(action_taken, severity_score DESC, created_at);

-- AI Smart Notifications (optimal timing, content personalization)
CREATE TABLE IF NOT EXISTS ai_notification_preferences (
  uid TEXT PRIMARY KEY,
  optimal_send_times_json TEXT NOT NULL DEFAULT '[]', -- array of {day_of_week: 0-6, hour: 0-23, timezone: string}
  preferred_channels_json TEXT NOT NULL DEFAULT '["push", "email"]',
  frequency_preference TEXT NOT NULL DEFAULT 'normal' CHECK(frequency_preference IN ('minimal', 'normal', 'high')),
  quiet_hours_start INTEGER NOT NULL DEFAULT 22, -- 22:00
  quiet_hours_end INTEGER NOT NULL DEFAULT 8, -- 08:00
  timezone TEXT NOT NULL DEFAULT 'UTC',
  personalized_content INTEGER DEFAULT 1,
  ab_test_variant TEXT,
  updated_at TEXT NOT NULL
);

-- AI Match Predictions (predict match probability, conversation quality, date likelihood)
CREATE TABLE IF NOT EXISTS ai_match_predictions (
  uid_a TEXT NOT NULL,
  uid_b TEXT NOT NULL,
  match_probability REAL NOT NULL CHECK(match_probability BETWEEN 0 AND 1),
  conversation_quality_score REAL NOT NULL CHECK(conversation_quality_score BETWEEN 0 AND 1),
  date_likelihood REAL NOT NULL CHECK(date_likelihood BETWEEN 0 AND 1),
  long_term_potential REAL NOT NULL CHECK(long_term_potential BETWEEN 0 AND 1),
  key_factors_json TEXT NOT NULL DEFAULT '[]',
  model_version TEXT NOT NULL,
  computed_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY(uid_a, uid_b)
);
CREATE INDEX IF NOT EXISTS idx_ai_match_pred_uid_a ON ai_match_predictions(uid_a, match_probability DESC);
CREATE INDEX IF NOT EXISTS idx_ai_match_pred_uid_b ON ai_match_predictions(uid_b, match_probability DESC);

-- AI Photo Analysis (quality, authenticity, attractiveness, safety)
CREATE TABLE IF NOT EXISTS ai_photo_analyses (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  photo_url TEXT NOT NULL,
  photo_index INTEGER NOT NULL,
  quality_score REAL NOT NULL CHECK(quality_score BETWEEN 0 AND 100),
  authenticity_score REAL NOT NULL CHECK(authenticity_score BETWEEN 0 AND 100),
  attractiveness_score REAL NOT NULL CHECK(attractiveness_score BETWEEN 0 AND 100),
  safety_flags_json TEXT NOT NULL DEFAULT '[]', -- nsfw, violence, hate_symbols, pii, fake, edited
  detected_objects_json TEXT NOT NULL DEFAULT '[]',
  face_analysis_json TEXT NOT NULL DEFAULT '{}', -- age_estimate, gender_estimate, emotion, landmarks
  model_version TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_photo_analyses_uid ON ai_photo_analyses(uid, photo_index);

-- AI Personality Assessment Results
CREATE TABLE IF NOT EXISTS ai_personality_assessments (
  uid TEXT PRIMARY KEY,
  big_five_json TEXT NOT NULL DEFAULT '{}', -- openness, conscientiousness, extraversion, agreeableness, neuroticism
  mbti_type TEXT,
  attachment_style TEXT CHECK(attachment_style IN ('secure', 'anxious', 'avoidant', 'fearful_avoidant', 'unknown')),
  love_language TEXT CHECK(love_language IN ('words_of_affirmation', 'acts_of_service', 'receiving_gifts', 'quality_time', 'physical_touch', 'unknown')),
  communication_style TEXT CHECK(communication_style IN ('direct', 'indirect', 'analytical', 'intuitive', 'functional', 'personal', 'unknown')),
  conflict_resolution TEXT CHECK(conflict_resolution IN ('collaborative', 'competing', 'compromising', 'avoiding', 'accommodating', 'unknown')),
  values_priorities_json TEXT NOT NULL DEFAULT '[]',
  assessment_version TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- AI Relationship Coaching Sessions
CREATE TABLE IF NOT EXISTS ai_coaching_sessions (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  session_type TEXT NOT NULL CHECK(session_type IN ('profile_review', 'conversation_analysis', 'date_preparation', 'relationship_advice', 'communication_skills', 'boundary_setting', 'conflict_resolution')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'completed', 'abandoned')),
  context_json TEXT NOT NULL DEFAULT '{}',
  advice_json TEXT NOT NULL DEFAULT '[]',
  user_feedback INTEGER CHECK(user_feedback BETWEEN 1 AND 5),
  started_at TEXT NOT NULL,
  completed_at TEXT,
  model_version TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_coaching_uid ON ai_coaching_sessions(uid, started_at DESC);
