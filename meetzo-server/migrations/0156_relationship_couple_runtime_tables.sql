-- Keep couple health records separate from older per-user wellness schemas.
CREATE TABLE IF NOT EXISTS relationship_couple_health_assessments (
  id TEXT PRIMARY KEY,
  couple_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  assessment_date TEXT NOT NULL,
  communication_score INTEGER NOT NULL CHECK(communication_score BETWEEN 0 AND 100),
  trust_score INTEGER NOT NULL CHECK(trust_score BETWEEN 0 AND 100),
  intimacy_score INTEGER NOT NULL CHECK(intimacy_score BETWEEN 0 AND 100),
  conflict_resolution_score INTEGER NOT NULL CHECK(conflict_resolution_score BETWEEN 0 AND 100),
  shared_values_score INTEGER NOT NULL CHECK(shared_values_score BETWEEN 0 AND 100),
  support_score INTEGER NOT NULL CHECK(support_score BETWEEN 0 AND 100),
  fun_score INTEGER NOT NULL CHECK(fun_score BETWEEN 0 AND 100),
  growth_score INTEGER NOT NULL CHECK(growth_score BETWEEN 0 AND 100),
  overall_score INTEGER NOT NULL CHECK(overall_score BETWEEN 0 AND 100),
  notes TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (couple_id) REFERENCES couples(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_relationship_couple_health_history
  ON relationship_couple_health_assessments(couple_id, uid, assessment_date DESC);

CREATE TABLE IF NOT EXISTS relationship_couple_conflict_events (
  id TEXT PRIMARY KEY,
  couple_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  trigger TEXT NOT NULL,
  intensity INTEGER NOT NULL CHECK(intensity BETWEEN 1 AND 10),
  resolution_style TEXT NOT NULL CHECK(resolution_style IN ('collaborative', 'competitive', 'avoiding', 'accommodating', 'compromising')),
  outcome TEXT NOT NULL CHECK(outcome IN ('resolved', 'unresolved', 'escalated', 'partial')),
  repair_attempt TEXT,
  resolved_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (couple_id) REFERENCES couples(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_relationship_couple_conflicts
  ON relationship_couple_conflict_events(couple_id, created_at DESC);

CREATE TABLE IF NOT EXISTS relationship_couple_intimacy_checkins (
  id TEXT PRIMARY KEY,
  couple_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  intimacy_type TEXT NOT NULL CHECK(intimacy_type IN ('emotional', 'physical', 'intellectual', 'spiritual', 'experiential')),
  satisfaction INTEGER NOT NULL CHECK(satisfaction BETWEEN 1 AND 10),
  frequency TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (couple_id) REFERENCES couples(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_relationship_couple_intimacy
  ON relationship_couple_intimacy_checkins(couple_id, created_at DESC);

CREATE TABLE IF NOT EXISTS relationship_couple_goals (
  id TEXT PRIMARY KEY,
  couple_id TEXT NOT NULL,
  created_by TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('communication', 'trust', 'intimacy', 'conflict_resolution', 'shared_values', 'support', 'fun', 'growth', 'finances')),
  title TEXT NOT NULL,
  description TEXT,
  milestone TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'completed', 'paused', 'abandoned')),
  progress INTEGER NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),
  target_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (couple_id) REFERENCES couples(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_relationship_couple_goals
  ON relationship_couple_goals(couple_id, status, target_date, created_at DESC);

CREATE TABLE IF NOT EXISTS relationship_couple_checkin_sessions (
  id TEXT PRIMARY KEY,
  couple_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  frequency TEXT NOT NULL CHECK(frequency IN ('weekly', 'monthly', 'quarterly', 'custom')),
  questions TEXT NOT NULL,
  ratings TEXT NOT NULL DEFAULT '{}',
  action_items TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  FOREIGN KEY (couple_id) REFERENCES couples(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_relationship_couple_checkins
  ON relationship_couple_checkin_sessions(couple_id, created_at DESC);

CREATE TABLE IF NOT EXISTS relationship_couple_insights (
  id TEXT PRIMARY KEY,
  couple_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  insight_type TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  strength TEXT NOT NULL DEFAULT 'medium' CHECK(strength IN ('low', 'medium', 'high')),
  is_read INTEGER NOT NULL DEFAULT 0 CHECK(is_read IN (0, 1)),
  action_suggested TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT,
  FOREIGN KEY (couple_id) REFERENCES couples(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_relationship_couple_insights
  ON relationship_couple_insights(uid, created_at DESC);
