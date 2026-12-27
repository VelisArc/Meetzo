-- Explicit, time-bounded jurisdiction assignments for regional retention.
CREATE TABLE IF NOT EXISTS retention_jurisdictions (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  code TEXT NOT NULL,
  source_reference TEXT NOT NULL,
  assigned_by TEXT NOT NULL,
  effective_at TEXT NOT NULL,
  expires_at TEXT,
  revoked_at TEXT,
  revoked_by TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_retention_jurisdiction_active
  ON retention_jurisdictions(uid, code) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_retention_jurisdiction_lookup
  ON retention_jurisdictions(uid, code, effective_at, expires_at) WHERE revoked_at IS NULL;
