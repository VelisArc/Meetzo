-- Keep platform experiment assignments separate from admin A/B assignments.
CREATE TABLE IF NOT EXISTS platform_experiment_assignments (
  experiment_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  variant TEXT NOT NULL,
  assigned_at TEXT NOT NULL,
  PRIMARY KEY (experiment_id, uid),
  FOREIGN KEY (experiment_id) REFERENCES platform_experiments(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_platform_experiment_assignments_variant
  ON platform_experiment_assignments(experiment_id, variant);
