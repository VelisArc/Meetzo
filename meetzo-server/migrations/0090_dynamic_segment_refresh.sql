-- Persist dynamic audience refresh claims and outcomes so the worker can retry
-- stale jobs without overlapping active refreshes or hiding failed refreshes.
ALTER TABLE user_segments ADD COLUMN refresh_status TEXT NOT NULL DEFAULT 'idle'
  CHECK (refresh_status IN ('idle', 'running', 'ok', 'error'));
ALTER TABLE user_segments ADD COLUMN last_refresh_attempted_at TEXT;
ALTER TABLE user_segments ADD COLUMN last_refresh_error_code TEXT;
ALTER TABLE user_segments ADD COLUMN refresh_claimed_at TEXT;

CREATE INDEX IF NOT EXISTS idx_user_segments_dynamic_refresh
  ON user_segments(is_dynamic, last_refresh_attempted_at, created_at);

CREATE INDEX IF NOT EXISTS idx_profiles_segment_city_nocase
  ON profiles(city COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_profiles_segment_premium_nocase
  ON profiles(premium_status COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_profiles_segment_plan_nocase
  ON profiles(plan_tier COLLATE NOCASE);
