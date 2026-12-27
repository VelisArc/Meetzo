CREATE TABLE IF NOT EXISTS ecosystem_worker_leases (
  name TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ecosystem_job_runs_started
  ON ecosystem_job_runs(started_at, status);
CREATE INDEX IF NOT EXISTS idx_ecosystem_job_runs_cursor
  ON ecosystem_job_runs(started_at DESC, id DESC);
