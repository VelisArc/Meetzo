-- Advanced Ecosystem Expansion Migration
-- New tables for advanced features: ecosystem events, gifts, enhanced analytics, data exports

-- `events` is the legacy analytics table from 0001_init.sql. Keep member-created
-- events in a dedicated table so this migration works on both old and fresh DBs.
CREATE TABLE IF NOT EXISTS ecosystem_events (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT,
  location TEXT,
  location_lat REAL,
  location_lng REAL,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  max_attendees INTEGER,
  is_active INTEGER DEFAULT 1,
  cover_image_url TEXT,
  rsvp_type TEXT DEFAULT 'open' CHECK(rsvp_type IN ('open', 'request', 'approval')),
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_ecosystem_events_active ON ecosystem_events (is_active);
CREATE INDEX IF NOT EXISTS idx_ecosystem_events_starts_at ON ecosystem_events (starts_at);
CREATE INDEX IF NOT EXISTS idx_ecosystem_events_category ON ecosystem_events (category);
CREATE INDEX IF NOT EXISTS idx_ecosystem_events_creator ON ecosystem_events (uid);

-- Event Check-ins
CREATE TABLE IF NOT EXISTS event_checkins (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  event_id TEXT NOT NULL,
  location TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_event_checkins_uid ON event_checkins (uid);
CREATE INDEX IF NOT EXISTS idx_event_checkins_event ON event_checkins (event_id);

-- Virtual Gifts Catalog
CREATE TABLE IF NOT EXISTS virtual_gifts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT DEFAULT 'celebration',
  rarity TEXT DEFAULT 'common' CHECK(rarity IN ('common', 'uncommon', 'rare', 'epic', 'legendary')),
  gem_price INTEGER DEFAULT 100,
  coin_price INTEGER DEFAULT 1000,
  emoji TEXT,
  is_active INTEGER DEFAULT 1,
  sort_order INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_virtual_gifts_active ON virtual_gifts (is_active);
CREATE INDEX IF NOT EXISTS idx_virtual_gifts_category ON virtual_gifts (category);

-- User Virtual Gift Inventory
CREATE TABLE IF NOT EXISTS user_virtual_gift_inventory (
  uid TEXT NOT NULL,
  gift_id TEXT NOT NULL,
  quantity INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (uid, gift_id)
);

CREATE INDEX IF NOT EXISTS idx_gift_inventory_uid ON user_virtual_gift_inventory (uid);

-- Virtual Gifts Sent History
CREATE TABLE IF NOT EXISTS virtual_gifts_sent (
  id TEXT PRIMARY KEY,
  sender_uid TEXT NOT NULL,
  recipient_uid TEXT NOT NULL,
  gift_id TEXT NOT NULL,
  message TEXT,
  match_id TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_gifts_sent_sender ON virtual_gifts_sent (sender_uid);
CREATE INDEX IF NOT EXISTS idx_gifts_sent_recipient ON virtual_gifts_sent (recipient_uid);
CREATE INDEX IF NOT EXISTS idx_gifts_sent_match ON virtual_gifts_sent (match_id);

-- Enhanced AI Compatibility Scores
CREATE TABLE IF NOT EXISTS ai_compatibility_scores (
  uid_a TEXT NOT NULL,
  uid_b TEXT NOT NULL,
  overall_score INTEGER DEFAULT 0,
  dimensions_json TEXT DEFAULT '{}',
  personality_match REAL,
  values_alignment INTEGER DEFAULT 50,
  lifestyle_compatibility INTEGER DEFAULT 50,
  communication_style_match REAL,
  attraction_indicators REAL,
  long_term_potential REAL,
  model_version TEXT DEFAULT 'meetzo-advanced-compatibility-v2',
  computed_at TEXT DEFAULT (datetime('now')),
  expires_at TEXT,
  PRIMARY KEY (uid_a, uid_b)
);

CREATE INDEX IF NOT EXISTS idx_compatibility_expires ON ai_compatibility_scores (expires_at);

-- Notification Preferences (Enhanced)
CREATE TABLE IF NOT EXISTS ai_notification_preferences (
  uid TEXT PRIMARY KEY,
  optimal_send_times_json TEXT DEFAULT '[]',
  preferred_channels_json TEXT DEFAULT '["push","email"]',
  frequency_preference TEXT DEFAULT 'normal' CHECK(frequency_preference IN ('low', 'normal', 'high', 'all')),
  quiet_hours_start INTEGER DEFAULT 22,
  quiet_hours_end INTEGER DEFAULT 8,
  timezone TEXT DEFAULT 'UTC',
  personalized_content INTEGER DEFAULT 1,
  ab_test_variant TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Gamification Activity Events (more detailed)
CREATE TABLE IF NOT EXISTS gamification_activity_events (
  id TEXT PRIMARY KEY,
  attempt_id TEXT,
  uid TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('like_sent', 'message_sent', 'match_made', 'event_checkin', 'gift_sent', 'profile_view')),
  source_id TEXT,
  occurred_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_activity_events_uid ON gamification_activity_events (uid);
CREATE INDEX IF NOT EXISTS idx_activity_events_action ON gamification_activity_events (action);
CREATE INDEX IF NOT EXISTS idx_activity_events_occurred ON gamification_activity_events (occurred_at);

-- User Challenge Progress
CREATE TABLE IF NOT EXISTS user_challenge_progress (
  uid TEXT NOT NULL,
  challenge_id TEXT NOT NULL,
  progress INTEGER DEFAULT 0,
  completions INTEGER DEFAULT 0,
  claimed_rewards_json TEXT DEFAULT '[]',
  last_completed_at TEXT,
  started_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (uid, challenge_id)
);

-- User Season Progress
CREATE TABLE IF NOT EXISTS user_season_progress (
  uid TEXT NOT NULL,
  season_id TEXT NOT NULL,
  tier INTEGER DEFAULT 0,
  xp INTEGER DEFAULT 0,
  has_premium_pass INTEGER DEFAULT 0,
  claimed_tiers_json TEXT DEFAULT '[]',
  weekly_challenges_completed INTEGER DEFAULT 0,
  updated_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (uid, season_id)
);

-- Challenges
CREATE TABLE IF NOT EXISTS challenges (
  id TEXT PRIMARY KEY,
  key TEXT UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  type TEXT NOT NULL CHECK(type IN ('daily', 'weekly', 'seasonal', 'achievement')),
  category TEXT,
  is_active INTEGER DEFAULT 1,
  starts_at TEXT,
  ends_at TEXT,
  criteria_json TEXT DEFAULT '{}',
  reward_json TEXT DEFAULT '{}',
  xp_reward INTEGER DEFAULT 0,
  coin_reward INTEGER DEFAULT 0,
  max_completions INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_challenges_active ON challenges (is_active);
CREATE INDEX IF NOT EXISTS idx_challenges_type ON challenges (type);

-- Seasons
CREATE TABLE IF NOT EXISTS seasons (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  theme TEXT,
  description TEXT,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  is_active INTEGER DEFAULT 1,
  premium_price_gems INTEGER DEFAULT 500,
  battle_pass_tiers_json TEXT DEFAULT '[]',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_seasons_active ON seasons (is_active);

-- Leaderboards
CREATE TABLE IF NOT EXISTS leaderboards (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  metric TEXT NOT NULL CHECK(metric IN ('xp', 'matches', 'messages', 'likes')),
  period TEXT NOT NULL CHECK(period IN ('daily', 'weekly', 'monthly', 'all_time')),
  is_active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_leaderboards_active ON leaderboards (is_active);

-- Leaderboard Entries
CREATE TABLE IF NOT EXISTS leaderboard_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  leaderboard_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  rank INTEGER NOT NULL,
  score INTEGER NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(leaderboard_id, rank),
  UNIQUE(leaderboard_id, uid)
);

CREATE INDEX IF NOT EXISTS idx_leaderboard_entries_lb ON leaderboard_entries (leaderboard_id);
CREATE INDEX IF NOT EXISTS idx_leaderboard_entries_score ON leaderboard_entries (score DESC);

-- Data Exports
CREATE TABLE IF NOT EXISTS data_exports (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  export_type TEXT NOT NULL CHECK(export_type IN ('full', 'enhanced', 'messages_only', 'matches_only')),
  status TEXT NOT NULL CHECK(status IN ('pending', 'processing', 'completed', 'failed')),
  requested_at TEXT NOT NULL,
  completed_at TEXT,
  data_size INTEGER,
  error_message TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_data_exports_uid ON data_exports (uid);
CREATE INDEX IF NOT EXISTS idx_data_exports_status ON data_exports (status);

-- Admin Audit Log (enhanced)
CREATE TABLE IF NOT EXISTS admin_audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_uid TEXT NOT NULL,
  actor_role TEXT,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  detail TEXT,
  ip_address TEXT,
  user_agent TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_audit_actor ON admin_audit_log (actor_uid);
CREATE INDEX IF NOT EXISTS idx_audit_action ON admin_audit_log (action);
CREATE INDEX IF NOT EXISTS idx_audit_created ON admin_audit_log (created_at);

-- Feature Flags
CREATE TABLE IF NOT EXISTS feature_flags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  feature_key TEXT NOT NULL UNIQUE,
  enabled INTEGER DEFAULT 1,
  description TEXT,
  rollout_percentage INTEGER DEFAULT 100,
  config_json TEXT DEFAULT '{}',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- The existing feature_flags schema uses `key`; `feature_key` belongs to
-- platform_experiments and would fail against databases initialized before this migration.
CREATE INDEX IF NOT EXISTS idx_feature_key ON feature_flags (key);

-- User Preferences (extended)
CREATE TABLE IF NOT EXISTS user_preferences (
  uid TEXT PRIMARY KEY,
  theme TEXT DEFAULT 'light',
  language TEXT DEFAULT 'en',
  timezone TEXT DEFAULT 'UTC',
  two_factor_enabled INTEGER DEFAULT 0,
  backup_codes_json TEXT,
  notification_settings_json TEXT DEFAULT '{}',
  privacy_settings_json TEXT DEFAULT '{}',
  updated_at TEXT DEFAULT (datetime('now'))
);

-- App Subscriptions (for hybrid billing)
CREATE TABLE IF NOT EXISTS app_subscriptions (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  platform TEXT NOT NULL CHECK(platform IN ('ios', 'android', 'web')),
  store_subscription_id TEXT,
  store_product_id TEXT,
  status TEXT DEFAULT 'active',
  started_at TEXT,
  current_period_start TEXT,
  current_period_end TEXT,
  cancel_at_period_end INTEGER DEFAULT 0,
  grace_period_ends TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_app_subs_uid ON app_subscriptions (uid);
CREATE INDEX IF NOT EXISTS idx_app_subs_status ON app_subscriptions (status);

-- User Session Analytics
CREATE TABLE IF NOT EXISTS user_session_analytics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL,
  session_start TEXT NOT NULL,
  session_end TEXT,
  duration_seconds INTEGER,
  device_info TEXT,
  ip_address TEXT,
  actions_count INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_session_analytics_uid ON user_session_analytics (uid);
CREATE INDEX IF NOT EXISTS idx_session_analytics_created ON user_session_analytics (created_at);

-- Match Feedback
CREATE TABLE IF NOT EXISTS match_feedback (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL,
  from_uid TEXT NOT NULL,
  to_uid TEXT NOT NULL,
  feedback_type TEXT NOT NULL CHECK(feedback_type IN ('hide_match', 'not_interested', 'wrong_match', 'helpful', 'report')),
  reason TEXT,
  details TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_match_feedback_from ON match_feedback (from_uid);
CREATE INDEX IF NOT EXISTS idx_match_feedback_to ON match_feedback (to_uid);
CREATE INDEX IF NOT EXISTS idx_match_feedback_type ON match_feedback (feedback_type);

-- Virtual Economy Transactions
CREATE TABLE IF NOT EXISTS wallet_transactions (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('earn', 'spend', 'bonus', 'adjustment')),
  currency TEXT NOT NULL CHECK(currency IN ('coins', 'gems')),
  amount INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  description TEXT,
  reference_id TEXT,
  reference_type TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_wallet_tx_uid ON wallet_transactions (uid);
CREATE INDEX IF NOT EXISTS idx_wallet_tx_created ON wallet_transactions (created_at);
