-- Store only daily request aggregates for Meetzo's scoped developer API.
-- Raw API keys, IP addresses, request bodies and query parameters are never recorded.
CREATE TABLE IF NOT EXISTS developer_api_usage_daily (
  key_id TEXT NOT NULL,
  usage_date TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  status_code INTEGER NOT NULL CHECK(status_code BETWEEN 100 AND 599),
  request_count INTEGER NOT NULL DEFAULT 0 CHECK(request_count >= 0),
  last_request_at TEXT NOT NULL,
  PRIMARY KEY (key_id, usage_date, endpoint, status_code),
  FOREIGN KEY (key_id) REFERENCES api_keys(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_developer_api_usage_key_date
  ON developer_api_usage_daily(key_id, usage_date);

CREATE INDEX IF NOT EXISTS idx_developer_api_usage_date
  ON developer_api_usage_daily(usage_date);
