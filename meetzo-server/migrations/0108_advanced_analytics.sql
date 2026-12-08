-- Advanced Analytics Dashboard
-- Event tracking, funnels, cohorts, A/B tests, predictive insights, custom dashboards

CREATE TABLE IF NOT EXISTS analytics_events (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  event TEXT NOT NULL,
  properties TEXT NOT NULL DEFAULT '{}',
  timestamp TEXT NOT NULL,
  session_id TEXT,
  device_id TEXT,
  platform TEXT NOT NULL DEFAULT 'web' CHECK(platform IN ('web','android','ios','api')),
  version TEXT NOT NULL DEFAULT '1.0'
);
CREATE INDEX IF NOT EXISTS idx_analytics_events_uid_time ON analytics_events(uid, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_session ON analytics_events(session_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_platform ON analytics_events(platform, timestamp DESC);

-- User metrics cache (updated periodically)
CREATE TABLE IF NOT EXISTS user_metrics (
  uid TEXT PRIMARY KEY,
  dau INTEGER NOT NULL DEFAULT 0 CHECK(dau IN (0,1)),
  wau INTEGER NOT NULL DEFAULT 0 CHECK(wau IN (0,1)),
  mau INTEGER NOT NULL DEFAULT 0 CHECK(mau IN (0,1)),
  session_count INTEGER NOT NULL DEFAULT 0,
  total_session_time INTEGER NOT NULL DEFAULT 0, -- minutes
  actions_count INTEGER NOT NULL DEFAULT 0,
  features_used TEXT NOT NULL DEFAULT '[]',
  last_active TEXT NOT NULL,
  signup_date TEXT NOT NULL,
  retention_day1 INTEGER NOT NULL DEFAULT 0 CHECK(retention_day1 IN (0,1)),
  retention_day7 INTEGER NOT NULL DEFAULT 0 CHECK(retention_day7 IN (0,1)),
  retention_day30 INTEGER NOT NULL DEFAULT 0 CHECK(retention_day30 IN (0,1)),
  lifetime_value INTEGER NOT NULL DEFAULT 0, -- cents
  churn_risk TEXT NOT NULL DEFAULT 'low' CHECK(churn_risk IN ('low','medium','high')),
  engagement_score INTEGER NOT NULL DEFAULT 0 CHECK(engagement_score BETWEEN 0 AND 100),
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_metrics_engagement ON user_metrics(engagement_score DESC);
CREATE INDEX IF NOT EXISTS idx_user_metrics_churn ON user_metrics(churn_risk, engagement_score);

-- Funnel definitions and results
CREATE TABLE IF NOT EXISTS funnel_definitions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  steps TEXT NOT NULL, -- JSON array of step names
  description TEXT,
  is_global INTEGER NOT NULL DEFAULT 1 CHECK(is_global IN (0,1)),
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS funnel_results (
  id TEXT PRIMARY KEY,
  funnel_id TEXT NOT NULL,
  uid TEXT, -- NULL for global, UID for personal
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  step_results TEXT NOT NULL, -- JSON array with counts, rates, times
  overall_conversion REAL NOT NULL,
  median_time_to_complete INTEGER NOT NULL,
  recommendations TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_funnel_results_funnel_period ON funnel_results(funnel_id, period_start, period_end);
CREATE INDEX IF NOT EXISTS idx_funnel_results_uid ON funnel_results(uid, period_start);

-- Cohort analysis snapshots
CREATE TABLE IF NOT EXISTS cohort_snapshots (
  id TEXT PRIMARY KEY,
  cohort_id TEXT NOT NULL,
  cohort_name TEXT NOT NULL,
  period TEXT NOT NULL CHECK(period IN ('daily','weekly','monthly')),
  size INTEGER NOT NULL DEFAULT 0,
  retention_data TEXT NOT NULL DEFAULT '[]', -- JSON array
  metrics TEXT NOT NULL DEFAULT '{}', -- JSON object
  segments TEXT NOT NULL DEFAULT '[]', -- JSON array
  generated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cohort_snapshots_period ON cohort_snapshots(period, generated_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_cohort_snapshot ON cohort_snapshots(cohort_id);

-- Predictive insights
CREATE TABLE IF NOT EXISTS predictive_insights (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK(type IN ('churn','conversion','engagement','revenue','match','subscription')),
  target_uid TEXT NOT NULL,
  prediction TEXT NOT NULL,
  probability REAL NOT NULL CHECK(probability BETWEEN 0 AND 1),
  confidence REAL NOT NULL CHECK(confidence BETWEEN 0 AND 1),
  key_factors TEXT NOT NULL DEFAULT '[]', -- JSON array
  recommended_actions TEXT NOT NULL DEFAULT '[]', -- JSON array
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  acknowledged_at TEXT,
  action_taken TEXT
);
CREATE INDEX IF NOT EXISTS idx_predictive_insights_uid ON predictive_insights(target_uid, expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_predictive_insights_type ON predictive_insights(type, expires_at DESC);

-- Custom dashboards
CREATE TABLE IF NOT EXISTS custom_dashboards (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  widgets TEXT NOT NULL DEFAULT '[]', -- JSON array
  is_default INTEGER NOT NULL DEFAULT 0 CHECK(is_default IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_custom_dashboards_uid ON custom_dashboards(uid, is_default DESC, updated_at DESC);

-- Analytics alerts
CREATE TABLE IF NOT EXISTS analytics_alerts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  metric TEXT NOT NULL, -- metric name to monitor
  condition TEXT NOT NULL, -- JSON: {operator: 'gt', threshold: 100, window: '5m'}
  severity TEXT NOT NULL DEFAULT 'warning' CHECK(severity IN ('info','warning','critical')),
  channels TEXT NOT NULL DEFAULT '[]', -- JSON array: email, slack, webhook, in_app
  recipients TEXT NOT NULL DEFAULT '[]', -- JSON array of UIDs or emails
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  last_triggered TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_analytics_alerts_active ON analytics_alerts(is_active, metric);

-- Alert history
CREATE TABLE IF NOT EXISTS analytics_alert_history (
  id TEXT PRIMARY KEY,
  alert_id TEXT NOT NULL,
  metric_value REAL NOT NULL,
  threshold REAL NOT NULL,
  message TEXT NOT NULL,
  triggered_at TEXT NOT NULL,
  acknowledged_at TEXT,
  acknowledged_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_analytics_alert_history_alert ON analytics_alert_history(alert_id, triggered_at DESC);

-- Realtime metrics snapshots (for historical trending)
CREATE TABLE IF NOT EXISTS realtime_metrics_snapshots (
  id TEXT PRIMARY KEY,
  timestamp TEXT NOT NULL,
  active_users INTEGER NOT NULL DEFAULT 0,
  active_sessions INTEGER NOT NULL DEFAULT 0,
  events_per_second REAL NOT NULL DEFAULT 0,
  top_events TEXT NOT NULL DEFAULT '[]', -- JSON array
  top_pages TEXT NOT NULL DEFAULT '[]', -- JSON array
  errors_per_minute INTEGER NOT NULL DEFAULT 0,
  api_latency_p50 INTEGER NOT NULL DEFAULT 0,
  api_latency_p95 INTEGER NOT NULL DEFAULT 0,
  api_latency_p99 INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_realtime_metrics_time ON realtime_metrics_snapshots(timestamp DESC);
