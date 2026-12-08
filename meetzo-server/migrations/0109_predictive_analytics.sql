-- Predictive Analytics Database Tables
-- ML-powered predictions for churn, match success, revenue, engagement, LTV

-- Churn Predictions
CREATE TABLE IF NOT EXISTS churn_predictions (
  uid TEXT PRIMARY KEY,
  risk_level TEXT NOT NULL CHECK(risk_level IN ('low', 'medium', 'high', 'critical')),
  probability REAL NOT NULL CHECK(probability BETWEEN 0 AND 1),
  factors_json TEXT NOT NULL DEFAULT '[]',
  recommended_actions_json TEXT NOT NULL DEFAULT '[]',
  predicted_churn_date TEXT,
  model_version TEXT NOT NULL,
  computed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_churn_risk ON churn_predictions(risk_level, probability DESC);
CREATE INDEX IF NOT EXISTS idx_churn_computed ON churn_predictions(computed_at DESC);

-- Match Success Predictions
CREATE TABLE IF NOT EXISTS match_predictions (
  uid_a TEXT NOT NULL,
  uid_b TEXT NOT NULL,
  match_probability REAL NOT NULL CHECK(match_probability BETWEEN 0 AND 1),
  conversation_probability REAL NOT NULL CHECK(conversation_probability BETWEEN 0 AND 1),
  date_probability REAL NOT NULL CHECK(date_probability BETWEEN 0 AND 1),
  long_term_probability REAL NOT NULL CHECK(long_term_probability BETWEEN 0 AND 1),
  factors_json TEXT NOT NULL DEFAULT '[]',
  recommended_approach TEXT,
  model_version TEXT NOT NULL,
  computed_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY(uid_a, uid_b)
);
CREATE INDEX IF NOT EXISTS idx_match_pred_uid_a ON match_predictions(uid_a, match_probability DESC);
CREATE INDEX IF NOT EXISTS idx_match_pred_uid_b ON match_predictions(uid_b, match_probability DESC);
CREATE INDEX IF NOT EXISTS idx_match_pred_expires ON match_predictions(expires_at);

-- Revenue Forecasts
CREATE TABLE IF NOT EXISTS revenue_forecasts (
  id TEXT PRIMARY KEY,
  period TEXT NOT NULL CHECK(period IN ('week', 'month', 'quarter', 'year')),
  predicted_revenue INTEGER NOT NULL, -- in cents
  confidence_lower INTEGER NOT NULL,
  confidence_upper INTEGER NOT NULL,
  breakdown_json TEXT NOT NULL DEFAULT '[]',
  key_drivers_json TEXT NOT NULL DEFAULT '[]',
  model_version TEXT NOT NULL,
  computed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_revenue_forecast_period ON revenue_forecasts(period, computed_at DESC);

-- Engagement Predictions
CREATE TABLE IF NOT EXISTS engagement_predictions (
  uid TEXT PRIMARY KEY,
  predicted_daily_active_days INTEGER NOT NULL,
  predicted_session_length_minutes INTEGER NOT NULL,
  predicted_actions_json TEXT NOT NULL DEFAULT '[]',
  optimal_times_json TEXT NOT NULL DEFAULT '[]',
  content_recommendations_json TEXT NOT NULL DEFAULT '[]',
  model_version TEXT NOT NULL,
  computed_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_engagement_pred_computed ON engagement_predictions(computed_at DESC);

-- User Lifetime Value Predictions
CREATE TABLE IF NOT EXISTS ltv_predictions (
  uid TEXT PRIMARY KEY,
  predicted_ltv INTEGER NOT NULL, -- in cents
  predicted_lifespan_days INTEGER NOT NULL,
  current_value INTEGER NOT NULL,
  value_segments_json TEXT NOT NULL DEFAULT '[]',
  model_version TEXT NOT NULL,
  computed_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ltv_pred_ltv ON ltv_predictions(predicted_ltv DESC);
CREATE INDEX IF NOT EXISTS idx_ltv_pred_computed ON ltv_predictions(computed_at DESC);

-- A/B Test Predictions
CREATE TABLE IF NOT EXISTS ab_test_predictions (
  test_id TEXT PRIMARY KEY,
  variant TEXT NOT NULL,
  predicted_winner TEXT NOT NULL,
  confidence REAL NOT NULL CHECK(confidence BETWEEN 0 AND 1),
  expected_lift REAL NOT NULL,
  required_sample_size INTEGER NOT NULL,
  estimated_duration_days INTEGER NOT NULL,
  model_version TEXT NOT NULL,
  computed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ab_test_pred_computed ON ab_test_predictions(computed_at DESC);

-- Analytics Events (for training data)
CREATE TABLE IF NOT EXISTS analytics_events (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  event_type TEXT NOT NULL,
  event_data_json TEXT NOT NULL DEFAULT '{}',
  session_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_analytics_events_uid ON analytics_events(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_session ON analytics_events(session_id, created_at DESC);

-- Revenue Events (for forecasting)
CREATE TABLE IF NOT EXISTS revenue_events (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('subscription', 'tip', 'virtual_gift', 'boost', 'premium', 'content', 'message', 'other')),
  amount INTEGER NOT NULL, -- gross in cents
  net_amount INTEGER NOT NULL, -- after platform fee
  platform_fee INTEGER NOT NULL,
  reference_id TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_revenue_events_uid ON revenue_events(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_revenue_events_type ON revenue_events(type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_revenue_events_date ON revenue_events(created_at DESC);
