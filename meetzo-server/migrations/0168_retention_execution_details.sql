-- Preserve per-assignment outcomes alongside the aggregate execution record.
CREATE TABLE IF NOT EXISTS retention_execution_details (
  execution_id TEXT NOT NULL REFERENCES retention_executions(id) ON DELETE CASCADE,
  assignment_id TEXT NOT NULL,
  table_name TEXT NOT NULL,
  cutoff_at TEXT,
  records_affected INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK(status IN ('completed','partial','failed','skipped_hold')),
  error_message TEXT,
  PRIMARY KEY (execution_id, assignment_id)
);
