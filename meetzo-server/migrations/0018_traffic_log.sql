-- Analytics: per-request traffic log powering the admin "Analytics" tab.
-- Written fire-and-forget from the worker fetch wrapper; pruned by the
-- scheduled() retention sweep (30 days).

CREATE TABLE IF NOT EXISTS traffic_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  status INTEGER NOT NULL,
  country TEXT,
  ms INTEGER,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_traffic_created ON traffic_log(created_at);
CREATE INDEX IF NOT EXISTS idx_traffic_path_created ON traffic_log(path, created_at);
