CREATE TABLE IF NOT EXISTS media_reconciliation_state (
  namespace TEXT PRIMARY KEY,
  cursor TEXT NOT NULL DEFAULT '',
  next_run_at INTEGER NOT NULL DEFAULT 0,
  lease_owner TEXT NOT NULL DEFAULT '',
  lease_until INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_profiles_verified_photo_url
  ON profiles(verified_photo_url) WHERE verified_photo_url IS NOT NULL;
