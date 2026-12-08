-- Relationship Health Monitoring
-- Health assessments, conflicts, intimacy, goals, check-ins, insights, couples

CREATE TABLE IF NOT EXISTS couples (
  id TEXT PRIMARY KEY,
  uid_a TEXT NOT NULL,
  uid_b TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','separated')),
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (uid_a) REFERENCES users(uid) ON DELETE CASCADE,
  FOREIGN KEY (uid_b) REFERENCES users(uid) ON DELETE CASCADE,
  UNIQUE(uid_a, uid_b)
);

CREATE TABLE IF NOT EXISTS relationship_health (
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
  FOREIGN KEY (couple_id) REFERENCES couples(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS conflict_events (
  id TEXT PRIMARY KEY,
  couple_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  trigger TEXT NOT NULL,
  intensity INTEGER NOT NULL CHECK(intensity BETWEEN 1 AND 10),
  resolution_style TEXT NOT NULL CHECK(resolution_style IN ('collaborative','competitive','avoiding','accommodating','compromising')),
  outcome TEXT NOT NULL CHECK(outcome IN ('resolved','unresolved','escalated','partial')),
  repair_attempt TEXT,
  resolved_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (couple_id) REFERENCES couples(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_conflict_events_couple ON conflict_events(couple_id, created_at DESC);

CREATE TABLE IF NOT EXISTS intimacy_checkins (
  id TEXT PRIMARY KEY,
  couple_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  intimacy_type TEXT NOT NULL CHECK(intimacy_type IN ('emotional','physical','intellectual','spiritual','experiential')),
  satisfaction INTEGER NOT NULL CHECK(satisfaction BETWEEN 1 AND 10),
  frequency TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (couple_id) REFERENCES couples(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_intimacy_checkins_couple ON intimacy_checkins(couple_id, created_at DESC);

CREATE TABLE IF NOT EXISTS relationship_goals (
  id TEXT PRIMARY KEY,
  couple_id TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('communication','trust','intimacy','conflict_resolution','shared_values','support','fun','growth','finances')),
  title TEXT NOT NULL,
  description TEXT,
  milestone TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','paused','abandoned')),
  progress INTEGER NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),
  target_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (couple_id) REFERENCES couples(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_relationship_goals_couple ON relationship_goals(couple_id, status);

CREATE TABLE IF NOT EXISTS checkin_sessions (
  id TEXT PRIMARY KEY,
  couple_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  frequency TEXT NOT NULL CHECK(frequency IN ('weekly','monthly','quarterly','custom')),
  questions TEXT NOT NULL DEFAULT '[]',
  ratings TEXT NOT NULL DEFAULT '{}',
  action_items TEXT NOT NULL DEFAULT '[]',
  completed_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (couple_id) REFERENCES couples(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_checkin_sessions_couple ON checkin_sessions(couple_id, created_at DESC);

CREATE TABLE IF NOT EXISTS relationship_insights (
  id TEXT PRIMARY KEY,
  couple_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  insight_type TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  strength TEXT NOT NULL DEFAULT 'medium',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (couple_id) REFERENCES couples(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_relationship_insights_couple ON relationship_insights(couple_id, is_read, created_at DESC);
