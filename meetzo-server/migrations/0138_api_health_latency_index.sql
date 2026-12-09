-- Cover the bounded traffic window scans used by the API health percentile
-- queries. The timestamp leads so retention windows can use an index range;
-- latency and status keep those aggregates covered without fetching each row.
CREATE INDEX IF NOT EXISTS idx_traffic_created_latency_status
  ON traffic_log(created_at, path, method, status, ms);
