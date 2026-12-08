-- Performance & Scale Optimization
-- Caching, query analysis, slow queries, indexes, load testing, capacity planning

CREATE TABLE IF NOT EXISTS slow_queries (
  id TEXT PRIMARY KEY,
  query TEXT NOT NULL,
  params TEXT NOT NULL DEFAULT '[]',
  duration_ms INTEGER NOT NULL,
  timestamp TEXT NOT NULL,
  user_id TEXT,
  endpoint TEXT,
  plan TEXT, -- JSON query plan
  stack_trace TEXT
);
CREATE INDEX IF NOT EXISTS idx_slow_queries_timestamp ON slow_queries(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_slow_queries_user ON slow_queries(user_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_slow_queries_endpoint ON slow_queries(endpoint, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_slow_queries_duration ON slow_queries(duration_ms DESC);

CREATE TABLE IF NOT EXISTS database_indexes (
  id TEXT PRIMARY KEY,
  "table" TEXT NOT NULL,
  columns TEXT NOT NULL DEFAULT '[]',
  type TEXT NOT NULL DEFAULT 'btree' CHECK(type IN ('btree','hash','gin','gist','spgist','brin')),
  "unique" INTEGER NOT NULL DEFAULT 0 CHECK("unique" IN (0,1)),
  partial TEXT DEFAULT '',
  size INTEGER NOT NULL DEFAULT 0,
  usage_count INTEGER NOT NULL DEFAULT 0,
  last_used TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_database_indexes_table ON database_indexes("table", usage_count DESC);

CREATE TABLE IF NOT EXISTS load_tests (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  scenario TEXT NOT NULL CHECK(scenario IN ('baseline','stress','spike','soak','breakpoint')),
  duration INTEGER NOT NULL,
  virtual_users INTEGER NOT NULL,
  ramp_up INTEGER NOT NULL DEFAULT 0,
  endpoints TEXT NOT NULL DEFAULT '[]',
  thresholds TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','completed','failed','aborted')),
  metrics TEXT DEFAULT '{}',
  errors TEXT DEFAULT '[]',
  recommendations TEXT DEFAULT '[]',
  created_at TEXT NOT NULL,
  started_at TEXT,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_load_tests_status ON load_tests(status, created_at DESC);

CREATE TABLE IF NOT EXISTS performance_metrics_snapshots (
  id TEXT PRIMARY KEY,
  timestamp TEXT NOT NULL,
  cpu_usage REAL NOT NULL,
  memory_usage INTEGER NOT NULL,
  memory_heap_used INTEGER NOT NULL,
  memory_heap_total INTEGER NOT NULL,
  event_loop_lag REAL NOT NULL,
  gc_count INTEGER NOT NULL,
  gc_duration_ms INTEGER NOT NULL,
  active_handles INTEGER NOT NULL,
  active_requests INTEGER NOT NULL,
  http_requests_per_second REAL NOT NULL,
  http_avg_latency_ms REAL NOT NULL,
  http_error_rate REAL NOT NULL,
  websocket_connections INTEGER NOT NULL,
  database_connections INTEGER NOT NULL,
  cache_hit_rate REAL NOT NULL,
  cache_size INTEGER NOT NULL,
  queue_depth INTEGER NOT NULL,
  background_jobs_pending INTEGER NOT NULL,
  background_jobs_processing INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_performance_metrics_time ON performance_metrics_snapshots(timestamp DESC);

CREATE TABLE IF NOT EXISTS capacity_plans (
  id TEXT PRIMARY KEY,
  current_cpu REAL NOT NULL,
  current_memory REAL NOT NULL,
  current_storage REAL NOT NULL,
  current_network REAL NOT NULL,
  current_db_connections INTEGER NOT NULL,
  current_rps REAL NOT NULL,
  projected_cpu REAL NOT NULL,
  projected_memory REAL NOT NULL,
  projected_storage REAL NOT NULL,
  projected_network REAL NOT NULL,
  projected_db_connections INTEGER NOT NULL,
  projected_rps REAL NOT NULL,
  recommendations TEXT NOT NULL DEFAULT '[]',
  estimated_cost REAL NOT NULL,
  time_to_capacity INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_capacity_plans_time ON capacity_plans(created_at DESC);
