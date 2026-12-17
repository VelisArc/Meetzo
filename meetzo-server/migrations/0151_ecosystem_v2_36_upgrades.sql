-- Ecosystem v2.36 upgrades:
-- 1. Remove all coin/XP-purchasable subscription / premium-pass items from shops & rewards.
-- 2. Enrich feedback table with sender identity, category, rating & client diagnostics.
-- 3. Add 7-day account deletion request grace period & reactivation lifecycle.
-- 4. Add durable error_events monitor with root-cause analysis & fingerprinting.

UPDATE shop_items
SET is_active = 0, updated_at = datetime('now')
WHERE key = 'vip_pass_7d'
   OR category = 'premium_time'
   OR json_extract(effect_json, '$.type') IN ('premium_time', 'premium_trial');

UPDATE rewards_catalog
SET is_active = 0, updated_at = datetime('now')
WHERE key = 'vip_trial_3d'
   OR type IN ('premium_trial', 'subscription');

ALTER TABLE feedback ADD COLUMN sender_name TEXT;
ALTER TABLE feedback ADD COLUMN category TEXT NOT NULL DEFAULT 'general';
ALTER TABLE feedback ADD COLUMN rating INTEGER;
ALTER TABLE feedback ADD COLUMN platform TEXT;
ALTER TABLE feedback ADD COLUMN app_version TEXT;
ALTER TABLE feedback ADD COLUMN device_info TEXT;
ALTER TABLE feedback ADD COLUMN source_screen TEXT;
ALTER TABLE feedback ADD COLUMN priority TEXT NOT NULL DEFAULT 'normal';

ALTER TABLE profiles ADD COLUMN deletion_requested_at TEXT;
ALTER TABLE profiles ADD COLUMN deletion_scheduled_at TEXT;

CREATE TABLE IF NOT EXISTS account_deletion_requests (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  email TEXT,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  requested_at TEXT NOT NULL,
  scheduled_for TEXT NOT NULL,
  cancelled_at TEXT,
  executed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_account_deletion_pending
  ON account_deletion_requests(status, scheduled_for);

CREATE TABLE IF NOT EXISTS error_events (
  id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL UNIQUE,
  level TEXT NOT NULL DEFAULT 'error',
  source TEXT NOT NULL DEFAULT 'server',
  error_name TEXT NOT NULL,
  error_code TEXT,
  message TEXT NOT NULL,
  stack TEXT,
  root_cause TEXT,
  http_method TEXT,
  http_path TEXT,
  http_status INTEGER,
  uid TEXT,
  platform TEXT,
  app_version TEXT,
  device_info TEXT,
  context_json TEXT,
  occurrences INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'open',
  resolution_note TEXT,
  resolved_by TEXT,
  resolved_at TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_error_events_status
  ON error_events(status, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_error_events_source
  ON error_events(source, last_seen_at DESC);
