-- Keep the acted recommendation training window bounded by the timestamp
-- filter while excluding unacted impressions from the partial index.
CREATE INDEX IF NOT EXISTS idx_match_recommendations_training
  ON match_recommendations (shown_at, acted_at, uid, recommended_uid)
  WHERE action IS NOT NULL;
