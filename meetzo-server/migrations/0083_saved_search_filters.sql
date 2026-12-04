CREATE TABLE IF NOT EXISTS saved_search_filters (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 60),
  filters_json TEXT NOT NULL CHECK(json_valid(filters_json)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(uid, name)
);

CREATE INDEX IF NOT EXISTS idx_saved_search_filters_uid_updated
  ON saved_search_filters(uid, updated_at DESC);

-- Several ecosystem modules predate the final profile schema. Add the fields
-- their read/write paths use so fresh installs and upgraded databases agree.
ALTER TABLE profiles ADD COLUMN virtual_credits INTEGER NOT NULL DEFAULT 0;
ALTER TABLE profiles ADD COLUMN wellness_score INTEGER NOT NULL DEFAULT 0;
ALTER TABLE platform_feature_flags ADD COLUMN updated_by TEXT;
ALTER TABLE notification_preferences_advanced ADD COLUMN categories_json TEXT NOT NULL DEFAULT '[]';

ALTER TABLE experiment_results ADD COLUMN mean REAL;
ALTER TABLE experiment_results ADD COLUMN std_dev REAL;
ALTER TABLE experiment_results ADD COLUMN median REAL;
ALTER TABLE experiment_results ADD COLUMN percentile_25 REAL;
ALTER TABLE experiment_results ADD COLUMN percentile_75 REAL;
ALTER TABLE experiment_results ADD COLUMN conversion_rate REAL;
ALTER TABLE experiment_results ADD COLUMN confidence_interval_lower REAL;
ALTER TABLE experiment_results ADD COLUMN confidence_interval_upper REAL;
ALTER TABLE experiment_results ADD COLUMN p_value REAL;
ALTER TABLE experiment_results ADD COLUMN is_statistically_significant INTEGER NOT NULL DEFAULT 0;
ALTER TABLE experiment_results ADD COLUMN relative_difference REAL;
UPDATE experiment_results SET mean = value WHERE mean IS NULL;
DELETE FROM experiment_results WHERE rowid NOT IN (
  SELECT MIN(rowid) FROM experiment_results GROUP BY experiment_id, variant_id, metric_key
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_experiment_results_unique_metric
  ON experiment_results(experiment_id, variant_id, metric_key);

CREATE TABLE IF NOT EXISTS profile_mutes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL,
  muted_until TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_profile_mutes_uid_expiry ON profile_mutes(uid, muted_until);

CREATE TABLE IF NOT EXISTS trust_scores (
  uid TEXT PRIMARY KEY,
  score REAL NOT NULL DEFAULT 50,
  level TEXT NOT NULL DEFAULT 'standard',
  factors_json TEXT NOT NULL DEFAULT '{}',
  last_updated TEXT NOT NULL,
  next_review TEXT
);

CREATE TABLE IF NOT EXISTS date_plans (
  id TEXT PRIMARY KEY,
  host_uid TEXT NOT NULL,
  target_uid TEXT,
  date_type TEXT NOT NULL,
  location TEXT,
  venue TEXT,
  start_time TEXT NOT NULL,
  end_time TEXT,
  safety_checkpoints_json TEXT NOT NULL DEFAULT '[]',
  emergency_contact_token_hash TEXT,
  emergency_contact_name TEXT,
  emergency_contact_phone TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS date_plan_checkins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  checked_by_uid TEXT,
  checked_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'acknowledged'
);
CREATE TABLE IF NOT EXISTS date_plan_reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id TEXT NOT NULL,
  remind_at TEXT NOT NULL,
  sent_at TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
);
CREATE INDEX IF NOT EXISTS idx_date_plan_checkins_plan_time ON date_plan_checkins(plan_id, checked_at);
CREATE INDEX IF NOT EXISTS idx_date_plan_reminders_status_time ON date_plan_reminders(status, remind_at);

CREATE TABLE IF NOT EXISTS group_challenges (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL,
  created_by TEXT NOT NULL,
  challenge_type TEXT NOT NULL,
  challenge_params TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active',
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  reward_tier TEXT NOT NULL DEFAULT 'bronze',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS group_challenge_participants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  challenge_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  progress REAL NOT NULL DEFAULT 0,
  completed_at TEXT,
  UNIQUE(challenge_id, uid)
);
CREATE TABLE IF NOT EXISTS ai_matching_signals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL,
  mutual_interest_score REAL NOT NULL DEFAULT 0,
  conversation_engagement REAL NOT NULL DEFAULT 0,
  response_time_avg REAL NOT NULL DEFAULT 0,
  peak_active_hours TEXT NOT NULL DEFAULT '[]',
  preferred_categories TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ai_matching_signals_uid ON ai_matching_signals(uid);

-- The original catalog was created before the gem wallet was added. Keep the
-- gift purchase API backed by an actual gem price and preserve relative value.
ALTER TABLE virtual_gifts ADD COLUMN gem_price INTEGER NOT NULL DEFAULT 100;
UPDATE virtual_gifts SET gem_price = MAX(1, CAST(coin_price / 10 AS INTEGER));

-- The relationship safety planner already owns date_safety_plans. Keep the
-- lighter wellness checklist in a separate table rather than reusing a schema
-- with different ownership and safety fields.
CREATE TABLE IF NOT EXISTS wellness_plans (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  public_place TEXT,
  venue_url TEXT,
  emergency_contact TEXT,
  share_token_hash TEXT UNIQUE,
  share_expires_at TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  custom_safety_items TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_wellness_plans_uid_status ON wellness_plans(uid, status, created_at DESC);
