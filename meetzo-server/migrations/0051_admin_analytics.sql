-- Meetzo Admin Analytics & A/B Testing Expansion
-- Real-time analytics, A/B testing framework, feature flags, experimentation, business intelligence

-- Real-time Analytics Events (high-volume event stream)
CREATE TABLE IF NOT EXISTS analytics_events (
  id TEXT PRIMARY KEY,
  event_name TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('user', 'engagement', 'matching', 'chat', 'call', 'billing', 'retention', 'acquisition', 'safety', 'moderation', 'performance', 'feature', 'experiment', 'system')),
  uid TEXT, -- nullable for anonymous events
  session_id TEXT,
  properties_json TEXT NOT NULL DEFAULT '{}',
  user_properties_json TEXT NOT NULL DEFAULT '{}', -- snapshot of user props at event time
  platform TEXT CHECK(platform IN ('web', 'ios', 'android', 'api', 'telegram', 'admin')),
  app_version TEXT,
  os_version TEXT,
  device_type TEXT,
  country TEXT,
  city TEXT,
  referrer TEXT,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  utm_content TEXT,
  utm_term TEXT,
  timestamp TEXT NOT NULL, -- ISO 8601 with milliseconds
  received_at TEXT NOT NULL, -- when server received it
  processing_time_ms INTEGER,
  is_test_event INTEGER NOT NULL DEFAULT 0 CHECK(is_test_event IN (0,1))
);
-- Partition by date for performance (SQLite doesn't support native partitioning, use separate tables or indexes)
CREATE INDEX IF NOT EXISTS idx_analytics_events_name_time ON analytics_events(event_name, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_uid_time ON analytics_events(uid, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_category_time ON analytics_events(category, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_session ON analytics_events(session_id, timestamp);

-- Daily Aggregated Metrics (pre-computed for dashboards)
CREATE TABLE IF NOT EXISTS daily_metrics (
  date TEXT NOT NULL, -- YYYY-MM-DD
  metric_key TEXT NOT NULL,
  dimension_json TEXT NOT NULL DEFAULT '{}', -- e.g., {"platform": "ios", "country": "US", "tier": "premium"}
  value REAL NOT NULL,
  sample_size INTEGER NOT NULL DEFAULT 1,
  min_value REAL,
  max_value REAL,
  sum_value REAL,
  sum_squares REAL, -- for variance/stddev calculation
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(date, metric_key, dimension_json)
);
CREATE INDEX IF NOT EXISTS idx_daily_metrics_key_date ON daily_metrics(metric_key, date DESC);
CREATE INDEX IF NOT EXISTS idx_daily_metrics_dimension ON daily_metrics(dimension_json, date DESC);

-- Funnel Analysis (multi-step conversion funnels)
CREATE TABLE IF NOT EXISTS funnels (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  steps_json TEXT NOT NULL, -- array of {step_key, event_name, filters_json, order}
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Funnel Daily Snapshots
CREATE TABLE IF NOT EXISTS funnel_daily_snapshots (
  funnel_id TEXT NOT NULL,
  date TEXT NOT NULL, -- YYYY-MM-DD
  dimension_json TEXT NOT NULL DEFAULT '{}',
  step_data_json TEXT NOT NULL, -- array of {step_key, entered, completed, conversion_rate, avg_time_to_next, dropoff_rate}
  overall_conversion_rate REAL,
  median_completion_time_seconds REAL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(funnel_id, date, dimension_json)
);
CREATE INDEX IF NOT EXISTS idx_funnel_snapshots_funnel_date ON funnel_daily_snapshots(funnel_id, date DESC);

-- Cohort Analysis (retention cohorts)
CREATE TABLE IF NOT EXISTS cohorts (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  definition_json TEXT NOT NULL, -- {event: "signup", filters: {...}, period: "weekly"}
  period_type TEXT NOT NULL CHECK(period_type IN ('daily', 'weekly', 'monthly')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL
);

-- Cohort Retention Matrix
CREATE TABLE IF NOT EXISTS cohort_retention (
  cohort_id TEXT NOT NULL,
  cohort_period TEXT NOT NULL, -- e.g., "2024-W01" for weekly
  period_number INTEGER NOT NULL, -- 0 = acquisition period, 1 = first period after, etc.
  dimension_json TEXT NOT NULL DEFAULT '{}',
  cohort_size INTEGER NOT NULL,
  retained_count INTEGER NOT NULL,
  retention_rate REAL NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(cohort_id, cohort_period, period_number, dimension_json)
);
CREATE INDEX IF NOT EXISTS idx_cohort_retention_cohort ON cohort_retention(cohort_id, cohort_period, period_number);

-- A/B Testing Framework
CREATE TABLE IF NOT EXISTS ab_experiments (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  hypothesis TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'running', 'paused', 'completed', 'archived')),
  type TEXT NOT NULL DEFAULT 'client_side' CHECK(type IN ('client_side', 'server_side', 'feature_flag')),
  targeting_json TEXT NOT NULL DEFAULT '{}', -- {audience: "all", filters: {...}, percentage: 100}
  variants_json TEXT NOT NULL, -- array of {id, name, description, config_json, weight, is_control}
  primary_metric_key TEXT NOT NULL,
  secondary_metric_keys_json TEXT NOT NULL DEFAULT '[]',
  minimum_sample_size INTEGER NOT NULL DEFAULT 1000,
  confidence_level REAL NOT NULL DEFAULT 0.95,
  minimum_detectable_effect REAL NOT NULL DEFAULT 0.05,
  max_duration_days INTEGER NOT NULL DEFAULT 30,
  started_at TEXT,
  ended_at TEXT,
  concluded_at TEXT,
  conclusion TEXT CHECK(conclusion IN ('variant_won', 'control_won', 'inconclusive', 'no_decision')),
  winning_variant_id TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ab_experiments_status ON ab_experiments(status, started_at);

-- Experiment Assignments (user -> variant)
CREATE TABLE IF NOT EXISTS experiment_assignments (
  experiment_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  assigned_at TEXT NOT NULL,
  exposure_event_logged INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(experiment_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_experiment_assignments_uid ON experiment_assignments(uid, experiment_id);
CREATE INDEX IF NOT EXISTS idx_experiment_assignments_variant ON experiment_assignments(experiment_id, variant_id);

-- Experiment Results (computed statistics)
CREATE TABLE IF NOT EXISTS experiment_results (
  experiment_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  metric_key TEXT NOT NULL,
  sample_size INTEGER NOT NULL,
  mean REAL NOT NULL,
  std_dev REAL,
  median REAL,
  percentile_25 REAL,
  percentile_75 REAL,
  conversion_rate REAL,
  confidence_interval_lower REAL,
  confidence_interval_upper REAL,
  p_value REAL,
  is_statistically_significant INTEGER NOT NULL DEFAULT 0 CHECK(is_statistically_significant IN (0,1)),
  relative_difference REAL, -- vs control
  computed_at TEXT NOT NULL,
  PRIMARY KEY(experiment_id, variant_id, metric_key)
);
CREATE INDEX IF NOT EXISTS idx_experiment_results_exp ON experiment_results(experiment_id, metric_key);

-- Keep the admin's typed feature-flag configuration separate from the legacy
-- simple rollout flags created by migration 0018.
CREATE TABLE IF NOT EXISTS admin_feature_flags (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL CHECK(category IN ('ui', 'matching', 'chat', 'calls', 'billing', 'safety', 'ai', 'gamification', 'social', 'admin', 'experimental')),
  type TEXT NOT NULL DEFAULT 'boolean' CHECK(type IN ('boolean', 'string', 'number', 'json', 'percentage')),
  default_value_json TEXT NOT NULL,
  targeting_rules_json TEXT NOT NULL DEFAULT '{}', -- advanced targeting: {environments, user_segments, percentage_rollout, schedule}
  variants_json TEXT NOT NULL DEFAULT '[]', -- for multivariate: [{key, value, weight}]
  dependencies_json TEXT NOT NULL DEFAULT '[]', -- other flags this depends on
  conflicts_json TEXT NOT NULL DEFAULT '[]', -- flags that conflict with this
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK(is_archived IN (0,1)),
  owner_uid TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_feature_flags_category
  ON admin_feature_flags(category, is_active, is_archived);

-- Feature Flag Evaluations (audit log)
CREATE TABLE IF NOT EXISTS feature_flag_evaluations (
  id TEXT PRIMARY KEY,
  flag_key TEXT NOT NULL,
  uid TEXT,
  context_json TEXT NOT NULL DEFAULT '{}', -- evaluation context
  variant_key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  rule_matched TEXT, -- which targeting rule matched
  evaluated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ffe_flag_time ON feature_flag_evaluations(flag_key, evaluated_at DESC);
CREATE INDEX IF NOT EXISTS idx_ffe_uid_time ON feature_flag_evaluations(uid, evaluated_at DESC);

-- Segments (user segments for targeting)
CREATE TABLE IF NOT EXISTS user_segments (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  definition_json TEXT NOT NULL, -- {filters: [...], logic: "AND"/"OR"}
  is_dynamic INTEGER NOT NULL DEFAULT 1 CHECK(is_dynamic IN (0,1)), -- auto-computed vs manual
  estimated_size INTEGER,
  last_computed_at TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Segment Memberships
CREATE TABLE IF NOT EXISTS segment_memberships (
  segment_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  added_at TEXT NOT NULL,
  expires_at TEXT, -- for time-limited membership
  PRIMARY KEY(segment_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_segment_memberships_uid ON segment_memberships(uid, segment_id);

-- Business Intelligence: Revenue Metrics
CREATE TABLE IF NOT EXISTS revenue_metrics (
  date TEXT NOT NULL, -- YYYY-MM-DD
  metric_type TEXT NOT NULL CHECK(metric_type IN ('mrr', 'arr', 'ltv', 'cac', 'churn_rate', 'expansion_revenue', 'contraction_revenue', 'reactivation_revenue', 'net_revenue_retention', 'gross_revenue_retention', 'arpu', 'arppu', 'paying_users', 'total_subscribers', 'new_subscribers', 'churned_subscribers', 'upgraded_subscribers', 'downgraded_subscribers')),
  dimension_json TEXT NOT NULL DEFAULT '{}', -- {plan: "premium_monthly", country: "US", channel: "organic"}
  value REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  created_at TEXT NOT NULL,
  PRIMARY KEY(date, metric_type, dimension_json)
);
CREATE INDEX IF NOT EXISTS idx_revenue_metrics_type_date ON revenue_metrics(metric_type, date DESC);

-- User Lifecycle Events (for lifecycle analytics)
CREATE TABLE IF NOT EXISTS user_lifecycle_events (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK(event_type IN ('signup', 'onboarding_started', 'onboarding_completed', 'first_profile_view', 'first_swipe', 'first_match', 'first_message', 'first_call', 'first_purchase', 'subscription_started', 'subscription_renewed', 'subscription_cancelled', 'subscription_expired', 'downgraded', 'upgraded', 'reactivated', 'churned', 'deleted_account', 'returned_after_churn')),
  previous_state TEXT,
  new_state TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  occurred_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lifecycle_uid_time ON user_lifecycle_events(uid, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_lifecycle_type_time ON user_lifecycle_events(event_type, occurred_at DESC);

-- Admin Dashboard Widgets (customizable)
CREATE TABLE IF NOT EXISTS admin_dashboard_widgets (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT,
  widget_type TEXT NOT NULL CHECK(widget_type IN ('metric_card', 'line_chart', 'bar_chart', 'pie_chart', 'funnel', 'cohort_heatmap', 'table', 'leaderboard', 'map', 'realtime_counter', 'alert_feed')),
  config_json TEXT NOT NULL, -- {metric_key, dimensions, time_range, visualization_options, refresh_interval}
  default_size TEXT NOT NULL DEFAULT 'medium' CHECK(default_size IN ('small', 'medium', 'large', 'full_width')),
  category TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  required_permissions_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Admin Dashboard Layouts (per user)
CREATE TABLE IF NOT EXISTS admin_dashboard_layouts (
  uid TEXT PRIMARY KEY,
  layout_json TEXT NOT NULL, -- array of {widget_id, x, y, w, h, config_overrides}
  updated_at TEXT NOT NULL
);

-- Alert Rules (automated monitoring)
CREATE TABLE IF NOT EXISTS alert_rules (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  metric_key TEXT NOT NULL,
  condition_json TEXT NOT NULL, -- {operator: ">", threshold: 100, window: "5m", aggregation: "avg"}
  severity TEXT NOT NULL DEFAULT 'warning' CHECK(severity IN ('info', 'warning', 'critical', 'emergency')),
  notification_channels_json TEXT NOT NULL DEFAULT '[]', -- ['email', 'slack', 'pagerduty', 'webhook', 'in_app']
  notification_template TEXT,
  cooldown_minutes INTEGER NOT NULL DEFAULT 60,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Alert Instances
CREATE TABLE IF NOT EXISTS alert_instances (
  id TEXT PRIMARY KEY,
  rule_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'firing' CHECK(status IN ('firing', 'acknowledged', 'resolved', 'suppressed')),
  metric_value REAL NOT NULL,
  threshold_value REAL NOT NULL,
  dimension_json TEXT NOT NULL DEFAULT '{}',
  started_at TEXT NOT NULL,
  acknowledged_at TEXT,
  acknowledged_by TEXT,
  resolved_at TEXT,
  resolved_by TEXT,
  notification_sent_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_alert_instances_rule ON alert_instances(rule_id, status, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_alert_instances_status ON alert_instances(status, started_at DESC);

-- Data Quality Checks
CREATE TABLE IF NOT EXISTS data_quality_checks (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  check_type TEXT NOT NULL CHECK(check_type IN ('completeness', 'validity', 'consistency', 'accuracy', 'timeliness', 'uniqueness', 'referential_integrity')),
  table_name TEXT NOT NULL,
  column_name TEXT,
  condition_sql TEXT NOT NULL, -- SQL that returns rows violating the check
  threshold REAL NOT NULL DEFAULT 0, -- max allowed violation rate (0-1)
  severity TEXT NOT NULL DEFAULT 'warning' CHECK(severity IN ('info', 'warning', 'critical')),
  schedule_cron TEXT NOT NULL DEFAULT '0 * * * *', -- hourly by default
  last_run_at TEXT,
  last_status TEXT CHECK(last_status IN ('passed', 'failed', 'error', 'skipped')),
  last_violation_count INTEGER,
  last_violation_rate REAL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Data Quality Results
CREATE TABLE IF NOT EXISTS data_quality_results (
  id TEXT PRIMARY KEY,
  check_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('passed', 'failed', 'error', 'skipped')),
  violation_count INTEGER NOT NULL DEFAULT 0,
  violation_rate REAL NOT NULL DEFAULT 0,
  sample_size INTEGER NOT NULL DEFAULT 0,
  details_json TEXT NOT NULL DEFAULT '{}',
  run_at TEXT NOT NULL,
  duration_ms INTEGER
);
CREATE INDEX IF NOT EXISTS idx_dq_results_check_time ON data_quality_results(check_id, run_at DESC);
