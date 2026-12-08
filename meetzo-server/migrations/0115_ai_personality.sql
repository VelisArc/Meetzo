-- AI Personality Assessment & Compatibility Engine
-- Big Five, attachment styles, love languages, communication styles, MBTI inference

CREATE TABLE IF NOT EXISTS personality_assessments (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  extraversion REAL NOT NULL CHECK(extraversion BETWEEN 0 AND 100),
  agreeableness REAL NOT NULL CHECK(agreeableness BETWEEN 0 AND 100),
  conscientiousness REAL NOT NULL CHECK(conscientiousness BETWEEN 0 AND 100),
  neuroticism REAL NOT NULL CHECK(neuroticism BETWEEN 0 AND 100),
  openness REAL NOT NULL CHECK(openness BETWEEN 0 AND 100),
  attachment_style TEXT NOT NULL DEFAULT 'secure' CHECK(attachment_style IN ('secure','anxious','avoidant','fearful_avoidant')),
  love_language_primary TEXT NOT NULL DEFAULT 'words_of_affirmation' CHECK(love_language_primary IN ('words_of_affirmation','acts_of_service','receiving_gifts','quality_time','physical_touch')),
  love_language_secondary TEXT NOT NULL DEFAULT 'quality_time' CHECK(love_language_secondary IN ('words_of_affirmation','acts_of_service','receiving_gifts','quality_time','physical_touch')),
  communication_style TEXT NOT NULL DEFAULT 'direct' CHECK(communication_style IN ('direct','indirect','expressive','reserved','collaborative','competitive')),
  conflict_style TEXT NOT NULL DEFAULT 'collaborative' CHECK(conflict_style IN ('collaborative','competitive','avoiding','accommodating','compromising')),
  mbti_type TEXT,
  values_priority TEXT NOT NULL DEFAULT '[]',
  lifestyle_tags TEXT NOT NULL DEFAULT '[]',
  assessment_version INTEGER NOT NULL DEFAULT 1,
  completed_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS personality_insights (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  insight_type TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  strength TEXT NOT NULL DEFAULT 'medium',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_personality_insights_uid ON personality_insights(uid, is_read, created_at DESC);

CREATE TABLE IF NOT EXISTS personality_matches (
  id TEXT PRIMARY KEY,
  uid_a TEXT NOT NULL,
  uid_b TEXT NOT NULL,
  personality_score REAL NOT NULL CHECK(personality_score BETWEEN 0 AND 100),
  attachment_score REAL NOT NULL CHECK(attachment_score BETWEEN 0 AND 100),
  love_language_score REAL NOT NULL CHECK(love_language_score BETWEEN 0 AND 100),
  communication_score REAL NOT NULL CHECK(communication_score BETWEEN 0 AND 100),
  conflict_score REAL NOT NULL CHECK(conflict_score BETWEEN 0 AND 100),
  lifestyle_score REAL NOT NULL CHECK(lifestyle_score BETWEEN 0 AND 100),
  values_score REAL NOT NULL CHECK(values_score BETWEEN 0 AND 100),
  total_score REAL NOT NULL CHECK(total_score BETWEEN 0 AND 100),
  confidence REAL NOT NULL CHECK(confidence BETWEEN 0 AND 100),
  details TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  FOREIGN KEY (uid_a) REFERENCES users(uid) ON DELETE CASCADE,
  FOREIGN KEY (uid_b) REFERENCES users(uid) ON DELETE CASCADE,
  UNIQUE(uid_a, uid_b)
);
CREATE INDEX IF NOT EXISTS idx_personality_matches_uid_a ON personality_matches(uid_a, total_score DESC);
CREATE INDEX IF NOT EXISTS idx_personality_matches_uid_b ON personality_matches(uid_b, total_score DESC);
