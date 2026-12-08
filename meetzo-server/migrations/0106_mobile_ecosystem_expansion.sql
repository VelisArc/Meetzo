-- Mobile Ecosystem Expansion Migration (v2.0.0)
-- Adds advanced mobile features: device intelligence, analytics, scheduled push, sync
-- Compatible with existing ecosystem schema

--------------------------------------------------------------------------------
-- Device Security & Intelligence Tables
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS device_security_profiles (
    uid TEXT PRIMARY KEY,
    security_score INTEGER NOT NULL DEFAULT 50,
    last_scan_at TEXT NOT NULL DEFAULT (datetime('now')),
    encryption_status TEXT DEFAULT 'unknown',
    biometrics_status TEXT DEFAULT 'unknown',
    os_version_status TEXT DEFAULT 'unknown',
    app_version_status TEXT DEFAULT 'unknown',
    location_services TEXT DEFAULT 'unknown',
    notification_settings TEXT DEFAULT 'unknown',
    first_seen_at TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_device_security_uid ON device_security_profiles(uid);

CREATE TABLE IF NOT EXISTS location_events (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    city TEXT NOT NULL,
    country TEXT NOT NULL,
    accuracy INTEGER DEFAULT 100,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_location_events_uid_created ON location_events(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_location_events_city_country ON location_events(city, country);

--------------------------------------------------------------------------------
-- Mobile Analytics Tables
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mobile_sessions (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    duration_seconds INTEGER DEFAULT 0,
    platform TEXT NOT NULL CHECK (platform IN ('ios', 'android', 'web')),
    network_type TEXT DEFAULT 'wifi',
    battery_start INTEGER DEFAULT 100,
    battery_end INTEGER DEFAULT 100,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_mobile_sessions_uid ON mobile_sessions(uid, started_at DESC);

CREATE TABLE IF NOT EXISTS feature_usage (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    feature_name TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 1,
    last_used_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(uid, feature_name),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_feature_usage_uid ON feature_usage(uid);

--------------------------------------------------------------------------------
-- Scheduled Push Notifications Table
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS push_notifications_scheduled (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    title TEXT NOT NULL CHECK (LENGTH(title) <= 100),
    body TEXT NOT NULL CHECK (LENGTH(body) <= 500),
    scheduled_for TEXT NOT NULL,
    channel TEXT NOT NULL CHECK (channel IN ('match', 'message', 'event', 'birthday', 'anniversary', 'reminder', 'promotion')),
    priority TEXT DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
    status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'delivered', 'failed', 'cancelled')),
    sent_at TEXT,
    delivered_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_push_scheduled_uid_status ON push_notifications_scheduled(uid, status);
CREATE INDEX IF NOT EXISTS idx_push_scheduled_scheduled_for ON push_notifications_scheduled(scheduled_for);

--------------------------------------------------------------------------------
-- Cross-Device Synchronization Tables
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS device_sync_states (
    uid TEXT PRIMARY KEY,
    theme TEXT DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
    language TEXT DEFAULT 'en',
    preferences_json TEXT,
    last_sync_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS pending_sync_changes (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    device_id TEXT NOT NULL,
    change_type TEXT NOT NULL CHECK (change_type IN ('profile', 'swipe', 'match', 'message', 'notifications', 'settings')),
    change_json TEXT,
    pending_since TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_pending_sync_uid_device ON pending_sync_changes(uid, device_id);

--------------------------------------------------------------------------------
-- Account Analytics & Dashboard Tables
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS account_analytics (
    uid TEXT PRIMARY KEY,
    daily_score INTEGER DEFAULT 0,
    weekly_score INTEGER DEFAULT 0,
    monthly_score INTEGER DEFAULT 0,
    streak INTEGER DEFAULT 0,
    last_analytics_update TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS security_audit_logs (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('login', 'logout', 'password_change', 'device_add', 'device_remove', '2fa_enable', '2fa_disable', 'security_review', 'passcode_change')),
    details_json TEXT,
    ip_address TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

--------------------------------------------------------------------------------
-- Mobile Engagement Tracking
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mobile_engagement_score (
    uid TEXT PRIMARY KEY,
    swipes_count INTEGER DEFAULT 0,
    matches_count INTEGER DEFAULT 0,
    messages_count INTEGER DEFAULT 0,
    gifts_count INTEGER DEFAULT 0,
    events_count INTEGER DEFAULT 0,
    last_active_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

--------------------------------------------------------------------------------
-- Battery & Network Optimization Tables
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_performance_metrics (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    session_id TEXT NOT NULL,
    battery_start INTEGER NOT NULL DEFAULT (100),
    battery_end INTEGER DEFAULT (100),
    network_type TEXT NOT NULL CHECK (network_type IN ('wifi', 'cellular_4g', 'cellular_5g', 'offline')),
    data_used_kb INTEGER DEFAULT 0,
    cpu_time_ms INTEGER DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_performance_uid_created ON app_performance_metrics(uid, created_at DESC);

--------------------------------------------------------------------------------
-- Account Recovery & Migration Tables
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS account_recovery_methods (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    method_type TEXT NOT NULL CHECK (method_type IN ('email', 'phone', 'trusted_contact', 'security_question')),
    identifier TEXT NOT NULL,
    verified INTEGER NOT NULL DEFAULT 0,
    last_used_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_recovery_methods_uid ON account_recovery_methods(uid);

CREATE TABLE IF NOT EXISTS recovery_tokens (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    token_hash TEXT NOT NULL,
    purpose TEXT NOT NULL CHECK (purpose IN ('account_recovery', 'password_reset', 'data_export')),
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_recovery_tokens_uid_purpose ON recovery_tokens(uid, purpose);
CREATE INDEX IF NOT EXISTS idx_recovery_tokens_expires ON recovery_tokens(expires_at);

--------------------------------------------------------------------------------
-- Migration Marker
--------------------------------------------------------------------------------
INSERT OR IGNORE INTO _cf_migrations (name, applied_at) 
VALUES ('0106_mobile_ecosystem_expansion.sql', datetime('now'));
