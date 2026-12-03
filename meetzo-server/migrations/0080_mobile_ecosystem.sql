-- Mobile Ecosystem Expansion Migration (v2.34.0)
-- Adds tables for device management, account activity, profile exports, and webhooks
-- Compatible with existing ecosystem schema

--------------------------------------------------------------------------------
-- Mobile Devices Table - Device lifecycle management for native apps
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mobile_devices (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    platform TEXT NOT NULL CHECK (platform IN ('ios', 'android', 'web')),
    app_version TEXT NOT NULL,
    device_model TEXT,
    os_version TEXT,
    push_token TEXT,
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_mobile_devices_uid ON mobile_devices(uid, is_active, last_seen DESC);
CREATE INDEX IF NOT EXISTS idx_mobile_devices_push_token ON mobile_devices(push_token);

--------------------------------------------------------------------------------
-- Account Activity Log - Audit trail for user actions
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS account_activity (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('login', 'swipe', 'match', 'message', 'profile_update', 'purchase', 'logout', 'account_deletion')),
    timestamp TEXT NOT NULL,
    details TEXT,
    ip_address TEXT,
    user_agent TEXT,
    platform TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_account_activity_uid_timestamp ON account_activity(uid, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_account_activity_type ON account_activity(type, timestamp DESC);

--------------------------------------------------------------------------------
-- Profile Exports - GDPR data portability support
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS profile_exports (
    export_id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    requested_at TEXT NOT NULL,
    completed_at TEXT,
    expires_at TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'expired')),
    download_url TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_profile_exports_uid ON profile_exports(uid, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_profile_exports_expiry ON profile_exports(status, expires_at);

--------------------------------------------------------------------------------
-- User Sessions - Track active sessions across platforms
-- The base session table already exists in migration 0018.
ALTER TABLE user_sessions ADD COLUMN platform TEXT;
ALTER TABLE user_sessions ADD COLUMN app_version TEXT;
ALTER TABLE user_sessions ADD COLUMN created_at TEXT;
ALTER TABLE user_sessions ADD COLUMN last_seen_at TEXT;
UPDATE user_sessions SET platform = COALESCE(platform, 'web'), app_version = COALESCE(app_version, 'unknown'),
  created_at = COALESCE(created_at, started_at), last_seen_at = COALESCE(last_seen_at, last_activity);
CREATE INDEX IF NOT EXISTS idx_user_sessions_uid_last_seen ON user_sessions(uid, last_seen_at DESC);

--------------------------------------------------------------------------------
-- Event Types for Webhooks (if not exists)
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS event_types (
    key TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    category TEXT,
    payload_schema_json TEXT,
    is_public INTEGER NOT NULL DEFAULT 0,
    is_internal INTEGER NOT NULL DEFAULT 0,
    version TEXT NOT NULL,
    deprecated INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO event_types
  (key, name, description, category, payload_schema_json, is_public, is_internal, version, deprecated, created_at, updated_at)
VALUES
  ('device.registered', 'Device registered', 'A mobile device was registered for push notifications.', 'device',
   '{"type":"object","required":["deviceId","uid","platform"],"properties":{"deviceId":{"type":"string"},"uid":{"type":"string"},"platform":{"type":"string"}}}',
   0, 1, '1.0', 0, datetime('now'), datetime('now')),
  ('device.unregistered', 'Device unregistered', 'A mobile device was unregistered.', 'device',
   '{"type":"object","required":["deviceId","uid"],"properties":{"deviceId":{"type":"string"},"uid":{"type":"string"}}}',
   0, 1, '1.0', 0, datetime('now'), datetime('now')),
  ('account.activity', 'Account activity logged', 'An account action was logged.', 'account',
   '{"type":"object","required":["uid","type","timestamp"],"properties":{"uid":{"type":"string"},"type":{"type":"string"},"timestamp":{"type":"string","format":"date-time"}}}',
   0, 1, '1.0', 0, datetime('now'), datetime('now'));

--------------------------------------------------------------------------------
-- Migration Marker
--------------------------------------------------------------------------------
INSERT OR IGNORE INTO _cf_migrations (name, applied_at) 
VALUES ('0080_mobile_ecosystem.sql', datetime('now'));
