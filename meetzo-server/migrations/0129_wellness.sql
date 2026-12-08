-- Wellness & Relationship Insights
-- Mood tracking, wellness plans, relationship insights, health data

CREATE TABLE IF NOT EXISTS mood_entries (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  mood TEXT NOT NULL CHECK(mood IN ('very_happy','happy','neutral','sad','very_sad','anxious','excited','calm')),
  intensity INTEGER NOT NULL CHECK(intensity BETWEEN 1 AND 10),
  notes TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_mood_entries_uid ON mood_entries(uid, created_at DESC);

CREATE TABLE IF NOT EXISTS wellness_plans (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  plan_type TEXT NOT NULL CHECK(plan_type IN ('mental_health','dating_wellness','relationship_health','self_care')),
  category TEXT NOT NULL,
  duration_days INTEGER NOT NULL DEFAULT 30,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','paused','cancelled')),
  start_date TEXT NOT NULL,
  end_date TEXT,
  is_public INTEGER NOT NULL DEFAULT 0,
  progress INTEGER NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_wellness_plans_uid ON wellness_plans(uid, status);

CREATE TABLE IF NOT EXISTS wellness_plan_tasks (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  day_number INTEGER NOT NULL DEFAULT 1,
  is_completed INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (plan_id) REFERENCES wellness_plans(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_wellness_plan_tasks_plan ON wellness_plan_tasks(plan_id, day_number);

CREATE TABLE IF NOT EXISTS relationship_insights (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  partner_uid TEXT,
  insight_type TEXT NOT NULL CHECK(insight_type IN ('communication','trust','intimacy','conflict','growth','values','support','fun')),
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  strength TEXT NOT NULL DEFAULT 'medium' CHECK(strength IN ('low','medium','high')),
  is_read INTEGER NOT NULL DEFAULT 0,
  action_suggested TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE,
  FOREIGN KEY (partner_uid) REFERENCES users(uid) ON DELETE CASCADE
);
