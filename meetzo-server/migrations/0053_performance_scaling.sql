-- Meetzo Performance & Scaling Expansion
-- Caching, indexing, query optimization, read replicas, connection pooling, background jobs, monitoring

-- Redis-style Cache Layer (using SQLite with TTL for now, can be swapped to Redis)
CREATE TABLE IF NOT EXISTS cache_entries (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '[]', -- for cache invalidation by tag
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cache_expires ON cache_entries(expires_at) WHERE expires_at > datetime('now');
CREATE INDEX IF NOT EXISTS idx_cache_tags ON cache_entries(tags_json); -- GIN index in PostgreSQL, simple in SQLite

-- Cache Invalidation Log
CREATE TABLE IF NOT EXISTS cache_invalidations (
  id TEXT PRIMARY KEY,
  pattern TEXT NOT NULL, -- key pattern or tag
  tags_json TEXT NOT NULL DEFAULT '[]',
  invalidated_by TEXT, -- uid or 'system'
  reason TEXT,
  entries_affected INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cache_invalidations_time ON cache_invalidations(created_at DESC);

-- Materialized Views (pre-computed expensive queries)
CREATE TABLE IF NOT EXISTS materialized_views (
  name TEXT PRIMARY KEY,
  definition_sql TEXT NOT NULL,
  refresh_schedule TEXT NOT NULL, -- cron expression
  last_refreshed_at TEXT,
  next_refresh_at TEXT,
  refresh_duration_ms INTEGER,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'paused', 'error', 'refreshing')),
  depends_on_views_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Materialized View Refresh Log
CREATE TABLE IF NOT EXISTS materialized_view_refreshes (
  id TEXT PRIMARY KEY,
  view_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('started', 'completed', 'failed', 'skipped')),
  rows_affected INTEGER,
  duration_ms INTEGER,
  error_message TEXT,
  started_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_mv_refreshes_view_time ON materialized_view_refreshes(view_name, started_at DESC);

-- Query Performance Logs (slow query tracking)
CREATE TABLE IF NOT EXISTS query_performance_logs (
  id TEXT PRIMARY KEY,
  query_hash TEXT NOT NULL, -- hash of normalized query
  query_template TEXT NOT NULL, -- parameterized query
  execution_time_ms INTEGER NOT NULL,
  rows_examined INTEGER,
  rows_returned INTEGER,
  index_usage_json TEXT NOT NULL DEFAULT '{}',
  table_names_json TEXT NOT NULL DEFAULT '[]',
  uid TEXT, -- user who executed (if applicable)
  endpoint TEXT, -- API endpoint
  method TEXT,
  status_code INTEGER,
  timestamp TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_qpl_query_hash ON query_performance_logs(query_hash, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_qpl_time ON query_performance_logs(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_qpl_slow ON query_performance_logs(execution_time_ms DESC, timestamp DESC) WHERE execution_time_ms > 1000;

-- Database Index Usage Statistics
CREATE TABLE IF NOT EXISTS index_usage_stats (
  id TEXT PRIMARY KEY,
  table_name TEXT NOT NULL,
  index_name TEXT NOT NULL,
  scans INTEGER NOT NULL DEFAULT 0,
  tuples_read INTEGER NOT NULL DEFAULT 0,
  tuples_fetched INTEGER NOT NULL DEFAULT 0,
  last_used_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(table_name, index_name)
);

-- Connection Pool Metrics
CREATE TABLE IF NOT EXISTS connection_pool_metrics (
  id TEXT PRIMARY KEY,
  pool_name TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  total_connections INTEGER NOT NULL,
  active_connections INTEGER NOT NULL,
  idle_connections INTEGER NOT NULL,
  waiting_requests INTEGER NOT NULL DEFAULT 0,
  avg_wait_time_ms REAL,
  max_wait_time_ms REAL,
  connection_errors INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cpm_pool_time ON connection_pool_metrics(pool_name, timestamp DESC);

-- Background Job Queue (enhanced from durable_jobs)
CREATE TABLE IF NOT EXISTS job_queues (
  name TEXT PRIMARY KEY,
  description TEXT,
  priority INTEGER NOT NULL DEFAULT 0, -- higher = more important
  max_concurrency INTEGER NOT NULL DEFAULT 10,
  rate_limit_per_minute INTEGER,
  rate_limit_per_hour INTEGER,
  retry_policy_json TEXT NOT NULL DEFAULT '{"max_attempts": 5, "backoff_base_ms": 5000, "backoff_multiplier": 2, "max_backoff_ms": 300000}',
  dead_letter_queue TEXT, -- queue name for failed jobs
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  is_paused INTEGER NOT NULL DEFAULT 0 CHECK(is_paused IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Enhanced Job Definitions
CREATE TABLE IF NOT EXISTS job_definitions (
  id TEXT PRIMARY KEY,
  queue_name TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  handler_path TEXT NOT NULL, -- module path to handler function
  payload_schema_json TEXT NOT NULL, -- JSON Schema for payload validation
  priority INTEGER NOT NULL DEFAULT 0,
  max_concurrency INTEGER, -- override queue default
  timeout_ms INTEGER NOT NULL DEFAULT 300000, -- 5 minutes
  retry_policy_json TEXT, -- override queue default
  schedule_cron TEXT, -- for scheduled jobs
  schedule_timezone TEXT DEFAULT 'UTC',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  is_singleton INTEGER NOT NULL DEFAULT 0 CHECK(is_singleton IN (0,1)), -- only one instance at a time
  depends_on_job_ids_json TEXT NOT NULL DEFAULT '[]',
  tags_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_job_defs_queue ON job_definitions(queue_name, is_active);

-- Job Executions (detailed tracking)
CREATE TABLE IF NOT EXISTS job_executions (
  id TEXT PRIMARY KEY,
  job_definition_id TEXT NOT NULL,
  queue_name TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued', 'scheduled', 'running', 'completed', 'failed', 'cancelled', 'dead_letter')),
  attempt INTEGER NOT NULL DEFAULT 1,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  worker_id TEXT, -- which worker picked it up
  started_at TEXT,
  completed_at TEXT,
  duration_ms INTEGER,
  result_json TEXT,
  error_message TEXT,
  stack_trace TEXT,
  retry_at TEXT,
  queued_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_job_exec_queue_status ON job_executions(queue_name, status, priority DESC, queued_at);
CREATE INDEX IF NOT EXISTS idx_job_exec_definition ON job_executions(job_definition_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_job_exec_worker ON job_executions(worker_id, status);

-- Worker Registry (for distributed job processing)
CREATE TABLE IF NOT EXISTS workers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  hostname TEXT NOT NULL,
  pid INTEGER NOT NULL,
  queues_json TEXT NOT NULL DEFAULT '[]', -- queues this worker processes
  max_concurrency INTEGER NOT NULL DEFAULT 10,
  current_load INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'starting' CHECK(status IN ('starting', 'healthy', 'degraded', 'unhealthy', 'shutting_down', 'offline')),
  last_heartbeat_at TEXT NOT NULL,
  started_at TEXT NOT NULL,
  version TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  UNIQUE(hostname, pid, name)
);
CREATE INDEX IF NOT EXISTS idx_workers_status ON workers(status, last_heartbeat_at);

-- Horizontal Scaling: Shard Map (for future database sharding)
CREATE TABLE IF NOT EXISTS shard_map (
  shard_key TEXT PRIMARY KEY, -- e.g., 'uid', 'match_id'
  shard_count INTEGER NOT NULL DEFAULT 1,
  algorithm TEXT NOT NULL DEFAULT 'hash' CHECK(algorithm IN ('hash', 'range', 'directory')),
  shards_json TEXT NOT NULL, -- array of {id, range_start, range_end, host, port, database, status, weight}
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);

-- Read Replica Configuration
CREATE TABLE IF NOT EXISTS read_replicas (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  host TEXT NOT NULL,
  port INTEGER NOT NULL,
  database TEXT NOT NULL,
  username TEXT NOT NULL,
  password_encrypted TEXT NOT NULL,
  weight INTEGER NOT NULL DEFAULT 100, -- for load balancing
  max_connections INTEGER NOT NULL DEFAULT 20,
  region TEXT,
  latency_ms INTEGER,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'draining', 'maintenance', 'offline')),
  supported_operations_json TEXT NOT NULL DEFAULT '["SELECT"]',
  last_health_check_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- CDN / Asset Optimization
CREATE TABLE IF NOT EXISTS asset_optimization_jobs (
  id TEXT PRIMARY KEY,
  source_url TEXT NOT NULL,
  asset_type TEXT NOT NULL CHECK(asset_type IN ('image', 'video', 'audio', 'document', 'font')),
  original_size_bytes INTEGER NOT NULL,
  optimizations_json TEXT NOT NULL DEFAULT '[]', -- [{type: "webp", quality: 80}, {type: "resize", width: 800}]
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'processing', 'completed', 'failed', 'skipped')),
  optimized_urls_json TEXT NOT NULL DEFAULT '{}', -- {variant: url}
  total_savings_bytes INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  requested_by_uid TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_asset_opt_status ON asset_optimization_jobs(status, created_at);

-- Edge Computing / Worker Scripts (Cloudflare Workers style)
CREATE TABLE IF NOT EXISTS edge_scripts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  script_content TEXT NOT NULL, -- JavaScript/WASM
  triggers_json TEXT NOT NULL DEFAULT '[]', -- [{type: "fetch", pattern: "/api/*"}, {type: "cron", schedule: "0 * * * *"}]
  bindings_json TEXT NOT NULL DEFAULT '{}', -- KV, D1, R2, etc.
  compatibility_date TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  version INTEGER NOT NULL DEFAULT 1,
  deployed_at TEXT,
  deployed_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Performance Budgets (enforce limits)
CREATE TABLE IF NOT EXISTS performance_budgets (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  metric_type TEXT NOT NULL CHECK(metric_type IN ('api_latency_p50', 'api_latency_p95', 'api_latency_p99', 'page_load_time', 'ttfb', 'fcp', 'lcp', 'cls', 'fid', 'inp', 'bundle_size', 'image_size', 'api_error_rate', 'db_query_time', 'cache_hit_rate')),
  target_value REAL NOT NULL,
  warning_threshold REAL, -- percentage of target (e.g., 0.8 = warn at 80%)
  critical_threshold REAL, -- percentage of target (e.g., 1.0 = critical at 100%)
  measurement_window TEXT NOT NULL DEFAULT '5m' CHECK(measurement_window IN ('1m', '5m', '15m', '1h', '1d')),
  dimensions_json TEXT NOT NULL DEFAULT '{}', -- filter by endpoint, platform, etc.
  alert_channels_json TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Performance Budget Violations
CREATE TABLE IF NOT EXISTS performance_budget_violations (
  id TEXT PRIMARY KEY,
  budget_id TEXT NOT NULL,
  measured_value REAL NOT NULL,
  target_value REAL NOT NULL,
  severity TEXT NOT NULL CHECK(severity IN ('warning', 'critical')),
  dimensions_json TEXT NOT NULL DEFAULT '{}',
  sample_size INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL,
  acknowledged_at TEXT,
  acknowledged_by TEXT,
  resolved_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pbv_budget_time ON performance_budget_violations(budget_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pbv_severity_time ON performance_budget_violations(severity, created_at DESC);

-- Capacity Planning Metrics
CREATE TABLE IF NOT EXISTS capacity_metrics (
  id TEXT PRIMARY KEY,
  resource_type TEXT NOT NULL CHECK(resource_type IN ('cpu', 'memory', 'disk', 'network', 'database_connections', 'redis_connections', 'api_rate_limit', 'storage', 'bandwidth')),
  resource_identifier TEXT NOT NULL, -- e.g., 'primary-db', 'api-server-1', 'cdn-eu-west'
  timestamp TEXT NOT NULL,
  used REAL NOT NULL,
  capacity REAL NOT NULL,
  utilization_pct REAL NOT NULL,
  trend REAL, -- positive = growing
  projected_exhaustion_at TEXT, -- when will hit 100% at current trend
  alert_level TEXT CHECK(alert_level IN ('ok', 'watch', 'warning', 'critical')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_capacity_resource_time ON capacity_metrics(resource_type, resource_identifier, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_capacity_alert_time ON capacity_metrics(alert_level, timestamp DESC) WHERE alert_level != 'ok';
