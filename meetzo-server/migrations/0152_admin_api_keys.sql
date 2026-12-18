-- Admin console API keys.
--
-- Distinct from member developer keys (api_keys / mz_live_...) and used only as
-- admin-console credentials. A key is bound to an admin identity (owner_uid)
-- and stores a capability cap: `role` plus an optional `full_access` flag that
-- only a live owner can mint. The effective role is recomputed on every request
-- from the owner's LIVE admin role and the key's declared role, so demotions
-- take effect immediately. Only the SHA-256 hash of the secret is persisted;
-- the raw key is returned once at creation or rotation.

CREATE TABLE IF NOT EXISTS admin_api_keys (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 3 AND 100),
  key_hash TEXT NOT NULL UNIQUE,
  key_prefix TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('owner', 'admin', 'manager', 'viewer')),
  full_access INTEGER NOT NULL DEFAULT 0 CHECK(full_access IN (0, 1)),
  owner_uid TEXT NOT NULL,
  created_by TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0, 1)),
  revoked_at TEXT,
  revoked_by TEXT,
  expires_at TEXT,
  last_used_at TEXT,
  rate_limit_per_minute INTEGER NOT NULL DEFAULT 120 CHECK(rate_limit_per_minute > 0),
  rate_limit_per_day INTEGER NOT NULL DEFAULT 10000 CHECK(rate_limit_per_day > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_admin_api_keys_owner
  ON admin_api_keys(owner_uid, is_active, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_api_keys_prefix
  ON admin_api_keys(key_prefix);

-- Daily aggregates only: no request bodies, query strings, IP addresses, raw
-- keys or hashes are recorded. Rows are retained for 90 days.
CREATE TABLE IF NOT EXISTS admin_api_key_usage_daily (
  key_id TEXT NOT NULL,
  usage_date TEXT NOT NULL,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  status_code INTEGER NOT NULL CHECK(status_code BETWEEN 100 AND 599),
  request_count INTEGER NOT NULL DEFAULT 0 CHECK(request_count >= 0),
  last_request_at TEXT NOT NULL,
  PRIMARY KEY (key_id, usage_date, method, path, status_code),
  FOREIGN KEY (key_id) REFERENCES admin_api_keys(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_admin_api_key_usage_key_date
  ON admin_api_key_usage_daily(key_id, usage_date);
CREATE INDEX IF NOT EXISTS idx_admin_api_key_usage_date
  ON admin_api_key_usage_daily(usage_date);
