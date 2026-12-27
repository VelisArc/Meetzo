-- Narrow expiry sweeps to completed requests without scanning other statuses.
CREATE INDEX IF NOT EXISTS idx_export_completed_expiry
  ON data_export_requests(expires_at, created_at) WHERE status = 'completed';
