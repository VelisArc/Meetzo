-- Advanced Ecosystem Expansion Migration
-- Migration 0107: Complete ecosystem feature expansion including:
--   - Advanced compatibility scoring tables
--   - Community recommendation system
--   - Virtual economy system
--   - Creator economy marketplace
--   - Advanced gamification
--   - Enhanced analytics and insights
--   - Predictive signals system
--   - API key management
--   - Feature flags and experiments
--   - Content moderation enhancements

-- ============================================================================
-- ADVANCED COMPATIBILITY SCORING
-- ============================================================================

CREATE TABLE IF NOT EXISTS compatibility_insights (
  uid TEXT PRIMARY KEY,
  communication_style INTEGER CHECK (communication_style BETWEEN 0 AND 100),
  conflict_resolution INTEGER CHECK (conflict_resolution BETWEEN 0 AND 100),
  values_alignment INTEGER CHECK (values_alignment BETWEEN 0 AND 100),
  growth_mindset INTEGER CHECK (growth_mindset BETWEEN 0 AND 100),
  supportiveness INTEGER CHECK (supportiveness BETWEEN 0 AND 100),
  last_updated TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_compat_uid ON compatibility_insights(uid);

-- Compatibility pairings (for matching algorithm)
CREATE TABLE IF NOT EXISTS compatibility_scores (
  id TEXT PRIMARY KEY,
  uid_a TEXT NOT NULL,
  uid_b TEXT NOT NULL,
  score REAL NOT NULL CHECK (score BETWEEN 0 AND 100),
  factors_json TEXT NOT NULL,
  calculated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(uid_a, uid_b)
);

CREATE INDEX IF NOT EXISTS idx_compat_score_a ON compatibility_scores(uid_a);
CREATE INDEX IF NOT EXISTS idx_compat_score_b ON compatibility_scores(uid_b);
CREATE INDEX IF NOT EXISTS idx_compat_score_val ON compatibility_scores(score DESC);

-- Community connections and interests
CREATE TABLE IF NOT EXISTS community_connections (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  community_id TEXT NOT NULL,
  connection_strength REAL NOT NULL DEFAULT 0.5 CHECK (connection_strength BETWEEN 0 AND 1),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(uid, community_id)
);

CREATE INDEX IF NOT EXISTS idx_comm_conn_uid ON community_connections(uid);
CREATE INDEX IF NOT EXISTS idx_comm_conn_community ON community_connections(community_id);

CREATE TABLE IF NOT EXISTS community_scores (
  community_id TEXT PRIMARY KEY,
  activity_score REAL NOT NULL DEFAULT 0 CHECK (activity_score BETWEEN 0 AND 1),
  last_activity TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================================
-- VIRTUAL ECONOMY SYSTEM
-- ============================================================================

CREATE TABLE IF NOT EXISTS virtual_currencies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  symbol TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('earned', 'purchased', 'gift')),
  source TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_currency_type ON virtual_currencies(type);

CREATE TABLE IF NOT EXISTS virtual_transactions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  currency_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('earn', 'spend', 'transfer')),
  reference_id TEXT NOT NULL,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (currency_id) REFERENCES virtual_currencies(id)
);

CREATE INDEX IF NOT EXISTS idx_tx_user ON virtual_transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_tx_currency ON virtual_transactions(currency_id);
CREATE INDEX IF NOT EXISTS idx_tx_created ON virtual_transactions(created_at);

-- ============================================================================
-- CREATOR ECONOMY
-- ============================================================================

CREATE TABLE IF NOT EXISTS creator_service_profiles (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  bio TEXT,
  specialties TEXT, -- JSON array
  rating REAL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5),
  review_count INTEGER DEFAULT 0,
  monthly_earnings REAL DEFAULT 0,
  session_count INTEGER DEFAULT 0,
  verified INTEGER DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_creator_rating ON creator_service_profiles(rating DESC);
CREATE INDEX IF NOT EXISTS idx_creator_specialties ON creator_service_profiles(specialties);

CREATE TABLE IF NOT EXISTS creator_sessions (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT,
  duration_minutes INTEGER,
  price_paid REAL NOT NULL,
  rating INTEGER CHECK (rating BETWEEN 1 AND 5),
  review TEXT,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'cancelled')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (creator_id) REFERENCES creator_service_profiles(id)
);

CREATE INDEX IF NOT EXISTS idx_session_creator ON creator_sessions(creator_id);
CREATE INDEX IF NOT EXISTS idx_session_user ON creator_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_session_status ON creator_sessions(status);

-- ============================================================================
-- ADVANCED GAMIFICATION
-- ============================================================================

CREATE TABLE IF NOT EXISTS gamification_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  value INTEGER NOT NULL DEFAULT 1,
  metadata TEXT, -- JSON
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_game_events_user ON gamification_events(user_id);
CREATE INDEX IF NOT EXISTS idx_game_events_type ON gamification_events(event_type);
CREATE INDEX IF NOT EXISTS idx_game_events_created ON gamification_events(created_at);

CREATE TABLE IF NOT EXISTS gamification_badges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  badge_type TEXT NOT NULL,
  earned_at TEXT NOT NULL DEFAULT (datetime('now')),
  metadata TEXT -- JSON
);

CREATE INDEX IF NOT EXISTS idx_badges_user ON gamification_badges(user_id);
CREATE INDEX IF NOT EXISTS idx_badges_type ON gamification_badges(badge_type);

-- ============================================================================
-- ADVANCED ANALYTICS TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS analytics_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  event_name TEXT NOT NULL,
  properties TEXT, -- JSON
  timestamp TEXT NOT NULL,
  session_id TEXT,
  platform TEXT NOT NULL CHECK (platform IN ('web', 'android', 'ios')),
  device_id TEXT,
  FOREIGN KEY (user_id) REFERENCES profiles(uid)
);

-- analytics_events is owned by migration 0018/0051 and keys users by `uid`;
-- indexing a `user_id` column that the canonical table never had aborted the
-- whole migration chain on a fresh database.
CREATE INDEX IF NOT EXISTS idx_analytics_user ON analytics_events(uid);
CREATE INDEX IF NOT EXISTS idx_analytics_name ON analytics_events(event_name);
CREATE INDEX IF NOT EXISTS idx_analytics_timestamp ON analytics_events(timestamp);
CREATE INDEX IF NOT EXISTS idx_analytics_session ON analytics_events(session_id);

CREATE TABLE IF NOT EXISTS ab_tests (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  key TEXT NOT NULL UNIQUE,
  enabled INTEGER NOT NULL DEFAULT 1,
  variants TEXT NOT NULL, -- JSON array
  targeting TEXT, -- JSON
  start_date TEXT NOT NULL,
  end_date TEXT,
  metrics TEXT NOT NULL, -- JSON
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_abtests_key ON ab_tests(key);
CREATE INDEX IF NOT EXISTS idx_abtests_enabled ON ab_tests(enabled);

CREATE TABLE IF NOT EXISTS ab_test_assignments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  test_id TEXT NOT NULL,
  variant_key TEXT NOT NULL,
  assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (test_id) REFERENCES ab_tests(id)
);

CREATE INDEX IF NOT EXISTS idx_ab_assignments_user ON ab_test_assignments(user_id);
CREATE INDEX IF NOT EXISTS idx_ab_assignments_test ON ab_test_assignments(test_id);

CREATE TABLE IF NOT EXISTS ab_metrics (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  test_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  metric_name TEXT NOT NULL,
  value REAL NOT NULL,
  recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (test_id) REFERENCES ab_tests(id)
);

CREATE INDEX IF NOT EXISTS idx_ab_metrics_user ON ab_metrics(user_id);
CREATE INDEX IF NOT EXISTS idx_ab_metrics_test ON ab_metrics(test_id);

-- ============================================================================
-- PREDICTIVE SIGNALS
-- ============================================================================

CREATE TABLE IF NOT EXISTS predictive_signals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  signal_type TEXT NOT NULL,
  probability REAL NOT NULL CHECK (probability BETWEEN 0 AND 1),
  confidence REAL NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  factors TEXT NOT NULL, -- JSON
  predicted_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT,
  FOREIGN KEY (user_id) REFERENCES profiles(uid)
);

CREATE INDEX IF NOT EXISTS idx_signal_user ON predictive_signals(user_id);
CREATE INDEX IF NOT EXISTS idx_signal_type ON predictive_signals(signal_type);
CREATE INDEX IF NOT EXISTS idx_signal_expires ON predictive_signals(expires_at);

-- ============================================================================
-- API KEY MANAGEMENT
-- ============================================================================

CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  scopes TEXT NOT NULL, -- JSON array
  uid TEXT, -- NULL for internal/system keys
  active INTEGER DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_used_at TEXT,
  rotated_at TEXT,
  FOREIGN KEY (uid) REFERENCES profiles(uid)
);

CREATE INDEX IF NOT EXISTS idx_api_keys_uid ON api_keys(uid);
CREATE INDEX IF NOT EXISTS idx_api_keys_active ON api_keys(active);

-- ============================================================================
-- FEATURE FLAGS AND EXPERIMENTS
-- ============================================================================

CREATE TABLE IF NOT EXISTS feature_flags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  key TEXT NOT NULL UNIQUE,
  enabled INTEGER NOT NULL DEFAULT 1,
  targeted_users TEXT, -- JSON array
  conditions TEXT, -- JSON array
  percentage INTEGER CHECK (percentage BETWEEN 0 AND 100),
  start_date TEXT,
  end_date TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_flags_key ON feature_flags(key);
CREATE INDEX IF NOT EXISTS idx_flags_enabled ON feature_flags(enabled);

CREATE TABLE IF NOT EXISTS experiments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  key TEXT NOT NULL UNIQUE,
  enabled INTEGER NOT NULL DEFAULT 1,
  variants TEXT NOT NULL, -- JSON array
  targeting TEXT, -- JSON
  start_date TEXT NOT NULL,
  end_date TEXT,
  metrics TEXT NOT NULL, -- JSON
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================================
-- CONTENT MODERATION ENHANCEMENTS
-- ============================================================================

CREATE TABLE IF NOT EXISTS moderation_policies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  auto_action TEXT NOT NULL CHECK (auto_action IN ('flag', 'warn', 'mute', 'ban', 'remove')),
  conditions TEXT NOT NULL, -- JSON array
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_mod_policies_enabled ON moderation_policies(enabled);
CREATE INDEX IF NOT EXISTS idx_mod_policies_severity ON moderation_policies(severity);

CREATE TABLE IF NOT EXISTS moderation_reports (
  id TEXT PRIMARY KEY,
  reporter_uid TEXT NOT NULL,
  reported_uid TEXT NOT NULL,
  content_type TEXT NOT NULL,
  content_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  details TEXT,
  evidence TEXT, -- JSON array
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'resolved', 'dismissed')),
  reviewer_uid TEXT,
  review_note TEXT,
  action_taken TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_mod_reports_reporter ON moderation_reports(reporter_uid);
CREATE INDEX IF NOT EXISTS idx_mod_reports_reported ON moderation_reports(reported_uid);
CREATE INDEX IF NOT EXISTS idx_mod_reports_status ON moderation_reports(status);
CREATE INDEX IF NOT EXISTS idx_mod_reports_created ON moderation_reports(created_at);

CREATE TABLE IF NOT EXISTS moderation_appeals (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL,
  appellant_uid TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied', 'needs_review')),
  reviewer_uid TEXT,
  review_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_mod_appeals_status ON moderation_appeals(status);
CREATE INDEX IF NOT EXISTS idx_mod_appeals_created ON moderation_appeals(created_at);

CREATE TABLE IF NOT EXISTS trust_scores (
  uid TEXT PRIMARY KEY,
  score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 100),
  factors TEXT NOT NULL, -- JSON
  last_updated TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_trust_scores_score ON trust_scores(score DESC);

-- ============================================================================
-- API USAGE TRACKING
-- ============================================================================

CREATE TABLE IF NOT EXISTS api_usage (
  id TEXT PRIMARY KEY,
  integration_id TEXT,
  user_id TEXT,
  endpoint TEXT NOT NULL,
  method TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  latency_ms INTEGER NOT NULL,
  timestamp TEXT NOT NULL DEFAULT (datetime('now')),
  user_agent TEXT,
  ip TEXT,
  FOREIGN KEY (integration_id) REFERENCES api_keys(id),
  FOREIGN KEY (user_id) REFERENCES profiles(uid)
);

CREATE INDEX IF NOT EXISTS idx_api_usage_endpoint ON api_usage(endpoint);
CREATE INDEX IF NOT EXISTS idx_api_usage_method ON api_usage(method);
CREATE INDEX IF NOT EXISTS idx_api_usage_timestamp ON api_usage(timestamp);
CREATE INDEX IF NOT EXISTS idx_api_usage_status ON api_usage(status_code);

-- ============================================================================
-- USER INSIGHTS
-- ============================================================================

CREATE TABLE IF NOT EXISTS user_insights (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  insight_type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  strength TEXT NOT NULL CHECK (strength IN ('low', 'medium', 'high')),
  action_suggested TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES profiles(uid)
);

CREATE INDEX IF NOT EXISTS idx_insights_user ON user_insights(user_id);
CREATE INDEX IF NOT EXISTS idx_insights_type ON user_insights(insight_type);
CREATE INDEX IF NOT EXISTS idx_insights_expires ON user_insights(expires_at);

-- ============================================================================
-- MESSENGER ANALYTICS
-- ============================================================================

CREATE TABLE IF NOT EXISTS message_insights (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  message_sent INTEGER DEFAULT 0,
  message_received INTEGER DEFAULT 0,
  response_time_avg REAL DEFAULT 0,
  conversation_depth INTEGER DEFAULT 0,
  last_30d_sent INTEGER DEFAULT 0,
  last_30d_received INTEGER DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES profiles(uid)
);

CREATE INDEX IF NOT EXISTS idx_msg_insights_user ON message_insights(user_id);

-- ============================================================================
-- SOCIAL GRAPH ENHANCEMENTS
-- ============================================================================

CREATE TABLE IF NOT EXISTS social_graph_edges (
  id TEXT PRIMARY KEY,
  source_uid TEXT NOT NULL,
  target_uid TEXT NOT NULL,
  edge_type TEXT NOT NULL CHECK (edge_type IN ('friend', 'follow', 'block', 'mute', 'report')),
  strength REAL DEFAULT 0 CHECK (strength BETWEEN 0 AND 1),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(source_uid, target_uid, edge_type)
);

CREATE INDEX IF NOT EXISTS idx_graph_source ON social_graph_edges(source_uid);
CREATE INDEX IF NOT EXISTS idx_graph_target ON social_graph_edges(target_uid);
CREATE INDEX IF NOT EXISTS idx_graph_type ON social_graph_edges(edge_type);

-- ============================================================================
-- VIRTUAL EVENTS EXTENSIONS
-- ============================================================================

CREATE TABLE IF NOT EXISTS event_sessions (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  host_uid TEXT NOT NULL,
  session_type TEXT NOT NULL CHECK (session_type IN ('virtual', 'hybrid', 'onsite')),
  capacity INTEGER NOT NULL DEFAULT 100,
  attending INTEGER DEFAULT 0,
  waitlist INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'in_progress', 'completed', 'cancelled')),
  start_time TEXT NOT NULL,
  end_time TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sessions_event ON event_sessions(event_id);
CREATE INDEX IF NOT EXISTS idx_sessions_host ON event_sessions(host_uid);
CREATE INDEX IF NOT EXISTS idx_sessions_status ON event_sessions(status);
