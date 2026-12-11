CREATE TABLE IF NOT EXISTS free_monthly_match_usage (
  uid TEXT NOT NULL,
  month_key TEXT NOT NULL,
  match_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (uid, month_key)
);

CREATE INDEX IF NOT EXISTS idx_free_monthly_match_usage_match
  ON free_monthly_match_usage(match_id);
