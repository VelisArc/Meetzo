-- 0136: repair schema gaps found by tools/schema-audit.cjs — tables and columns
-- that server code (accessibilityEngine, advancedSafetyPlatform, crossPlatformSync,
-- developerPlatform, mlPipeline, realtimeCollaboration) queries but no earlier
-- migration created. Every endpoint touching these would have thrown
-- SQLITE_ERROR at runtime.
--
-- This file runs in the guarded per-statement mode (see src/migrate.ts): ALTER
-- TABLE ... ADD COLUMN statements are skipped when the column already exists,
-- so it is safe on databases created by several schema generations.

-- ============================================================
-- MISSING TABLES
-- ============================================================

-- Cross-platform sync operation log (crossPlatformSync.ts)
CREATE TABLE IF NOT EXISTS sync_operations (
    id TEXT PRIMARY KEY,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    operation TEXT NOT NULL,
    payload TEXT,
    vector_clock TEXT,
    client_id TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    checksum TEXT
);
CREATE INDEX IF NOT EXISTS idx_sync_operations_timestamp ON sync_operations(timestamp);
CREATE INDEX IF NOT EXISTS idx_sync_operations_client ON sync_operations(client_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_sync_operations_entity ON sync_operations(entity_type, entity_id);

-- Voice command execution log (accessibilityEngine.ts)
CREATE TABLE IF NOT EXISTS voice_command_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
    command_id TEXT,
    transcript TEXT,
    context TEXT,
    executed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_voice_command_logs_uid ON voice_command_logs(uid, executed_at DESC);

-- Daily accessibility usage metrics (accessibilityEngine.ts)
CREATE TABLE IF NOT EXISTS accessibility_metrics (
    uid TEXT NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
    date TEXT NOT NULL,
    session_duration REAL NOT NULL DEFAULT 0,
    feature_usage TEXT NOT NULL DEFAULT '{}',
    errors TEXT NOT NULL DEFAULT '[]',
    satisfaction REAL,
    PRIMARY KEY (uid, date)
);

-- Per-user safety & privacy settings (advancedSafetyPlatform.ts)
CREATE TABLE IF NOT EXISTS user_safety_settings (
    uid TEXT PRIMARY KEY REFERENCES profiles(uid) ON DELETE CASCADE,
    show_online_status INTEGER NOT NULL DEFAULT 1,
    show_last_seen INTEGER NOT NULL DEFAULT 1,
    show_read_receipts INTEGER NOT NULL DEFAULT 1,
    show_typing_indicator INTEGER NOT NULL DEFAULT 1,
    who_can_message TEXT NOT NULL DEFAULT 'everyone',
    who_can_super_like TEXT NOT NULL DEFAULT 'everyone',
    who_can_see_profile TEXT NOT NULL DEFAULT 'everyone',
    blur_explicit_images INTEGER NOT NULL DEFAULT 0,
    filter_offensive_language INTEGER NOT NULL DEFAULT 0,
    hide_deleted_messages INTEGER NOT NULL DEFAULT 0,
    hide_distance INTEGER NOT NULL DEFAULT 0,
    approximate_location INTEGER NOT NULL DEFAULT 0,
    share_location_with_matches INTEGER NOT NULL DEFAULT 0,
    share_location_with_trusted INTEGER NOT NULL DEFAULT 0,
    notify_on_match INTEGER NOT NULL DEFAULT 1,
    notify_on_message INTEGER NOT NULL DEFAULT 1,
    notify_on_safety_alert INTEGER NOT NULL DEFAULT 1,
    silent_hours TEXT NOT NULL DEFAULT '{"enabled":false,"start":"22:00","end":"08:00","timezone":"UTC"}',
    emergency_contacts TEXT NOT NULL DEFAULT '[]',
    trusted_contacts TEXT NOT NULL DEFAULT '[]',
    auto_block_reported INTEGER NOT NULL DEFAULT 0,
    auto_block_suspicious INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT
);

-- Threat detections (advancedSafetyPlatform.ts)
CREATE TABLE IF NOT EXISTS threat_detections (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'medium',
    status TEXT NOT NULL DEFAULT 'detected',
    affected_uids TEXT NOT NULL DEFAULT '[]',
    indicators TEXT NOT NULL DEFAULT '[]',
    confidence REAL NOT NULL DEFAULT 0,
    detected_at TEXT NOT NULL,
    auto_mitigated INTEGER NOT NULL DEFAULT 0,
    mitigated_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_threat_detections_status ON threat_detections(status, detected_at DESC);
CREATE INDEX IF NOT EXISTS idx_threat_detections_type ON threat_detections(type, detected_at DESC);

-- ML content moderation log (advancedSafetyPlatform.ts)
CREATE TABLE IF NOT EXISTS content_moderation_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
    content_type TEXT,
    content_id TEXT,
    content_hash TEXT,
    results TEXT,
    flagged INTEGER NOT NULL DEFAULT 0,
    max_severity REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_content_moderation_logs_uid ON content_moderation_logs(uid, created_at DESC);

-- ML inference log (mlPipeline.ts)
CREATE TABLE IF NOT EXISTS ml_inference_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT,
    model_id TEXT,
    entity_id TEXT,
    latency_ms REAL,
    prediction TEXT,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ml_inference_logs_model ON ml_inference_logs(model_id, created_at DESC);

-- ML training jobs (mlPipeline.ts)
CREATE TABLE IF NOT EXISTS ml_training_jobs (
    id TEXT PRIMARY KEY,
    model_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    progress INTEGER NOT NULL DEFAULT 0,
    logs TEXT NOT NULL DEFAULT '[]',
    config TEXT,
    started_at TEXT,
    completed_at TEXT,
    metrics TEXT,
    error TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ml_training_jobs_model ON ml_training_jobs(model_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ml_training_jobs_status ON ml_training_jobs(status, created_at DESC);

-- ML A/B tests (mlPipeline.ts)
CREATE TABLE IF NOT EXISTS ml_ab_tests (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    model_a TEXT,
    model_b TEXT,
    traffic_split REAL NOT NULL DEFAULT 0.5,
    status TEXT NOT NULL DEFAULT 'draft',
    start_date TEXT,
    end_date TEXT,
    metrics TEXT NOT NULL DEFAULT '{}',
    winner TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Collaboration session chat/messages (realtimeCollaboration.ts)
CREATE TABLE IF NOT EXISTS collaboration_messages (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    sender_uid TEXT NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
    type TEXT NOT NULL,
    content TEXT,
    metadata TEXT,
    timestamp TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_collaboration_messages_session ON collaboration_messages(session_id, timestamp DESC);

-- ============================================================
-- MISSING COLUMNS ON EXISTING TABLES
-- ============================================================

-- accessibilityEngine.ts reads/writes a flat per-user profile keyed by uid,
-- while 0114 created accessibility_profiles keyed by user_id with JSON blobs.
ALTER TABLE accessibility_profiles ADD COLUMN uid TEXT;
ALTER TABLE accessibility_profiles ADD COLUMN high_contrast INTEGER DEFAULT 0;
ALTER TABLE accessibility_profiles ADD COLUMN large_text INTEGER DEFAULT 0;
ALTER TABLE accessibility_profiles ADD COLUMN text_scaling REAL DEFAULT 1.0;
ALTER TABLE accessibility_profiles ADD COLUMN reduced_motion INTEGER DEFAULT 0;
ALTER TABLE accessibility_profiles ADD COLUMN color_blind_mode TEXT DEFAULT 'none';
ALTER TABLE accessibility_profiles ADD COLUMN focus_indicator TEXT DEFAULT 'default';
ALTER TABLE accessibility_profiles ADD COLUMN screen_reader_optimized INTEGER DEFAULT 0;
ALTER TABLE accessibility_profiles ADD COLUMN verbose_descriptions INTEGER DEFAULT 0;
ALTER TABLE accessibility_profiles ADD COLUMN announce_notifications INTEGER DEFAULT 1;
ALTER TABLE accessibility_profiles ADD COLUMN language TEXT DEFAULT 'en';
ALTER TABLE accessibility_profiles ADD COLUMN voice_control INTEGER DEFAULT 0;
ALTER TABLE accessibility_profiles ADD COLUMN switch_control INTEGER DEFAULT 0;
ALTER TABLE accessibility_profiles ADD COLUMN dwell_click INTEGER DEFAULT 0;
ALTER TABLE accessibility_profiles ADD COLUMN dwell_time INTEGER DEFAULT 1000;
ALTER TABLE accessibility_profiles ADD COLUMN large_targets INTEGER DEFAULT 0;
ALTER TABLE accessibility_profiles ADD COLUMN simplified_ui INTEGER DEFAULT 0;
ALTER TABLE accessibility_profiles ADD COLUMN reduced_clutter INTEGER DEFAULT 0;
ALTER TABLE accessibility_profiles ADD COLUMN reading_guide INTEGER DEFAULT 0;
ALTER TABLE accessibility_profiles ADD COLUMN dyslexia_font INTEGER DEFAULT 0;
ALTER TABLE accessibility_profiles ADD COLUMN auto_pause_animations INTEGER DEFAULT 0;
ALTER TABLE accessibility_profiles ADD COLUMN content_simplification TEXT DEFAULT 'none';
ALTER TABLE accessibility_profiles ADD COLUMN captions_enabled INTEGER DEFAULT 0;
ALTER TABLE accessibility_profiles ADD COLUMN captions_language TEXT DEFAULT 'en';
ALTER TABLE accessibility_profiles ADD COLUMN audio_descriptions INTEGER DEFAULT 0;
ALTER TABLE accessibility_profiles ADD COLUMN mono_audio INTEGER DEFAULT 0;
ALTER TABLE accessibility_profiles ADD COLUMN custom_css TEXT DEFAULT '';
UPDATE accessibility_profiles SET uid = user_id WHERE uid IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_accessibility_profiles_uid ON accessibility_profiles(uid);

-- accessibilityEngine.ts stores per-user WCAG audit runs on accessibility_audits.
ALTER TABLE accessibility_audits ADD COLUMN uid TEXT;
ALTER TABLE accessibility_audits ADD COLUMN page TEXT;
ALTER TABLE accessibility_audits ADD COLUMN wcag_level TEXT;
ALTER TABLE accessibility_audits ADD COLUMN issues TEXT;
ALTER TABLE accessibility_audits ADD COLUMN user_agent TEXT;
CREATE INDEX IF NOT EXISTS idx_accessibility_audits_uid ON accessibility_audits(uid, timestamp DESC);

-- Moderation actions applied to profiles (advancedSafetyPlatform.ts).
ALTER TABLE profiles ADD COLUMN suspended_until TEXT;
ALTER TABLE profiles ADD COLUMN restricted_features TEXT;
ALTER TABLE profiles ADD COLUMN verification_required INTEGER DEFAULT 0;

-- Content removal workflow (advancedSafetyPlatform.ts).
ALTER TABLE content ADD COLUMN status TEXT;
ALTER TABLE content ADD COLUMN removed_by TEXT;

-- Trust score tiers: advancedSafetyPlatform writes/reads components, risk_level,
-- dimensions_json, badges_json, risk_flags_json and version. (overall, overall_score,
-- factors, trend, last_calculated, user_id, tier already exist from earlier
-- migrations, so they are intentionally not re-added here.)
ALTER TABLE trust_scores ADD COLUMN components TEXT;
ALTER TABLE trust_scores ADD COLUMN risk_level TEXT;
ALTER TABLE trust_scores ADD COLUMN dimensions_json TEXT DEFAULT '{}';
ALTER TABLE trust_scores ADD COLUMN badges_json TEXT DEFAULT '[]';
ALTER TABLE trust_scores ADD COLUMN risk_flags_json TEXT DEFAULT '[]';
ALTER TABLE trust_scores ADD COLUMN version INTEGER DEFAULT 1;

-- advancedSafetyPlatform links incidents to arbitrary content and tracks SLAs.
ALTER TABLE safety_incidents ADD COLUMN content_id TEXT;
ALTER TABLE safety_incidents ADD COLUMN sla_deadline TEXT;

-- advancedSafetyPlatform dashboard groups actions by `type` (0018 uses action_type).
ALTER TABLE moderation_actions ADD COLUMN type TEXT;

-- developerPlatform.ts api_keys layout (0050 created the scopes_json layout).
ALTER TABLE api_keys ADD COLUMN permissions TEXT;
ALTER TABLE api_keys ADD COLUMN tier TEXT DEFAULT 'free';
ALTER TABLE api_keys ADD COLUMN rate_limit_requests INTEGER;
ALTER TABLE api_keys ADD COLUMN rate_limit_window_ms INTEGER;

-- developerPlatform.ts webhooks table (0135 created the application webhook layout).
ALTER TABLE webhooks ADD COLUMN uid TEXT;
ALTER TABLE webhooks ADD COLUMN events TEXT;
ALTER TABLE webhooks ADD COLUMN is_active INTEGER DEFAULT 1;
ALTER TABLE webhooks ADD COLUMN last_status INTEGER;
CREATE INDEX IF NOT EXISTS idx_webhooks_uid ON webhooks(uid, is_active);

-- developerPlatform.ts delivery log: webhook_id/event/payload/error already exist
-- from earlier migrations; it additionally stamps updated_at on every transition.
ALTER TABLE webhook_deliveries ADD COLUMN updated_at TEXT;
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_webhook ON webhook_deliveries(webhook_id, created_at DESC);

-- realtimeCollaboration.ts persists participants/state as flat columns.
ALTER TABLE collaboration_sessions ADD COLUMN participants TEXT;
ALTER TABLE collaboration_sessions ADD COLUMN state TEXT;

-- mlPipeline.ts stores model artifacts/config on ml_models.
ALTER TABLE ml_models ADD COLUMN artifacts_url TEXT;
ALTER TABLE ml_models ADD COLUMN config TEXT;
