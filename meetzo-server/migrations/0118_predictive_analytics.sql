-- Predictive Analytics Engine
-- Churn prediction, match success, revenue forecasting, engagement, LTV

CREATE TABLE IF NOT EXISTS churn_predictions (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  risk_score REAL NOT NULL CHECK(risk_score BETWEEN 0 AND 100),
  risk_level TEXT NOT NULL CHECK(risk_level IN ('low','medium','high','critical')),
  factors TEXT NOT NULL DEFAULT '{}',
  recommended_actions TEXT NOT NULL DEFAULT '[]',
  predicted_churn_date TEXT,
  model_version TEXT NOT NULL DEFAULT '1.0',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS match_predictions (
  id TEXT PRIMARY KEY,
  uid_a TEXT NOT NULL,
  uid_b TEXT NOT NULL,
  match_probability REAL NOT NULL CHECK(match_probability BETWEEN 0 AND 100),
  conversation_probability REAL NOT NULL CHECK(conversation_probability BETWEEN 0 AND 100),
  date_probability REAL NOT NULL CHECK(date_probability BETWEEN 0 AND 100),
  long_term_probability REAL NOT NULL CHECK(long_term_probability BETWEEN 0 AND 100),
  factors TEXT NOT NULL DEFAULT '{}',
  model_version TEXT NOT NULL DEFAULT '1.0',
  created_at TEXT NOT NULL,
  FOREIGN KEY (uid_a) REFERENCES users(uid) ON DELETE CASCADE,
  FOREIGN KEY (uid_b) REFERENCES users(uid) ON DELETE CASCADE,
  UNIQUE(uid_a, uid_b)
);
CREATE INDEX IF NOT EXISTS idx_match_predictions_uid_a ON match_predictions(uid_a, match_probability DESC);

CREATE TABLE IF NOT EXISTS revenue_forecasts (
  id TEXT PRIMARY KEY,
  period TEXT NOT NULL CHECK(period IN ('daily','weekly','monthly','quarterly','yearly')),
  forecast_date TEXT NOT NULL,
  predicted_revenue REAL NOT NULL,
  confidence_lower REAL,
  confidence_upper REAL,
  breakdown TEXT NOT NULL DEFAULT '{}',
  model_version TEXT NOT NULL DEFAULT '1.0',
  created_at TEXT NOT NULL,
  UNIQUE(period, forecast_date)
);

CREATE TABLE IF NOT EXISTS engagement_predictions (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  predicted_dau_days INTEGER NOT NULL,
  predicted_session_length REAL NOT NULL,
  action_probabilities TEXT NOT NULL DEFAULT '{}',
  optimal_engagement_times TEXT NOT NULL DEFAULT '[]',
  content_recommendations TEXT NOT NULL DEFAULT '[]',
  model_version TEXT NOT NULL DEFAULT '1.0',
  created_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS ltv_predictions (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  predicted_ltv REAL NOT NULL,
  value_segment TEXT NOT NULL CHECK(value_segment IN ('low','medium','high','vip')),
  factors TEXT NOT NULL DEFAULT '{}',
  model_version TEXT NOT NULL DEFAULT '1.0',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS ab_test_predictions (
  id TEXT PRIMARY KEY,
  experiment_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  early_winner TEXT,
  confidence REAL NOT NULL CHECK(confidence BETWEEN 0 AND 100),
  sample_size_estimate INTEGER NOT NULL,
  metric_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS revenue_events (
  id TEXT PRIMARY KEY,
  uid TEXT,
  source TEXT NOT NULL,
  amount REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_revenue_events_created ON revenue_events(created_at DESC);
