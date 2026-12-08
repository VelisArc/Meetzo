-- Enterprise-grade features: Advanced analytics, A/B testing, and business intelligence
-- This migration adds comprehensive ecosystem expansion tables

-- Pre-aggregated daily metrics for analytics
CREATE TABLE IF NOT EXISTS daily_metrics (
    id TEXT PRIMARY KEY,
    metric_key TEXT NOT NULL,
    value REAL NOT NULL,
    date TEXT NOT NULL,
    dimension_json TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_daily_metrics_key_date ON daily_metrics(metric_key, date);
CREATE INDEX IF NOT EXISTS idx_daily_metrics_date ON daily_metrics(date);

-- Funnels for conversion analysis
CREATE TABLE IF NOT EXISTS funnels (
    id TEXT PRIMARY KEY,
    key TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT,
    steps_json TEXT NOT NULL,
    is_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);

-- Funnel daily snapshots
CREATE TABLE IF NOT EXISTS funnel_daily_snapshots (
    id TEXT PRIMARY KEY,
    funnel_id TEXT NOT NULL,
    date TEXT NOT NULL,
    step_data_json TEXT NOT NULL,
    dimension_json TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (funnel_id) REFERENCES funnels(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_funnel_snapshots_funnel_date ON funnel_daily_snapshots(funnel_id, date);

-- Cohorts for retention analysis
CREATE TABLE IF NOT EXISTS cohorts (
    id TEXT PRIMARY KEY,
    key TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT,
    definition_json TEXT NOT NULL,
    is_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);

-- Cohort retention metrics
CREATE TABLE IF NOT EXISTS cohort_retention (
    id TEXT PRIMARY KEY,
    cohort_id TEXT NOT NULL,
    cohort_period TEXT NOT NULL,
    period_number INTEGER NOT NULL,
    value REAL NOT NULL,
    dimension_json TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (cohort_id) REFERENCES cohorts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_cohort_retention_cohort_period ON cohort_retention(cohort_id, cohort_period);

-- A/B testing experiments
CREATE TABLE IF NOT EXISTS ab_experiments (
    id TEXT PRIMARY KEY,
    key TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT,
    hypothesis TEXT NOT NULL,
    type TEXT DEFAULT 'server_side',
    targeting_json TEXT DEFAULT '{}',
    variants_json TEXT NOT NULL,
    primary_metric_key TEXT NOT NULL,
    secondary_metric_keys_json TEXT DEFAULT '[]',
    minimum_sample_size INTEGER DEFAULT 1000,
    confidence_level REAL DEFAULT 0.95,
    minimum_detectable_effect REAL DEFAULT 0.05,
    max_duration_days INTEGER DEFAULT 30,
    status TEXT DEFAULT 'draft',
    started_at TEXT,
    ended_at TEXT,
    concluded_at TEXT,
    conclusion TEXT,
    winning_variant_id TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_ab_experiments_status ON ab_experiments(status);
CREATE INDEX IF NOT EXISTS idx_ab_experiments_created_at ON ab_experiments(created_at);

-- User experiment assignments
CREATE TABLE IF NOT EXISTS experiment_assignments (
    experiment_id TEXT NOT NULL,
    uid TEXT NOT NULL,
    variant_id TEXT NOT NULL,
    assigned_at TEXT NOT NULL,
    exposure_event_logged INTEGER DEFAULT 0,
    PRIMARY KEY (experiment_id, uid),
    FOREIGN KEY (experiment_id) REFERENCES ab_experiments(id) ON DELETE CASCADE
);

-- Experiment results
CREATE TABLE IF NOT EXISTS experiment_results (
    id TEXT PRIMARY KEY,
    experiment_id TEXT NOT NULL,
    variant_id TEXT NOT NULL,
    metric_key TEXT NOT NULL,
    value REAL NOT NULL,
    sample_size INTEGER NOT NULL,
    computed_at TEXT NOT NULL,
    FOREIGN KEY (experiment_id) REFERENCES ab_experiments(id) ON DELETE CASCADE,
    FOREIGN KEY (variant_id) REFERENCES ab_experiments(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_experiment_results_experiment ON experiment_results(experiment_id);

-- Analytics events for tracking user behavior
CREATE TABLE IF NOT EXISTS analytics_events (
    id TEXT PRIMARY KEY,
    event_name TEXT NOT NULL,
    category TEXT NOT NULL,
    uid TEXT,
    session_id TEXT,
    properties_json TEXT DEFAULT '{}',
    user_properties_json TEXT DEFAULT '{}',
    platform TEXT,
    app_version TEXT,
    os_version TEXT,
    device_type TEXT,
    country TEXT,
    city TEXT,
    referrer TEXT,
    utm_source TEXT,
    utm_medium TEXT,
    utm_campaign TEXT,
    utm_content TEXT,
    utm_term TEXT,
    timestamp TEXT NOT NULL,
    received_at TEXT NOT NULL,
    processing_time_ms INTEGER,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_analytics_events_name_category ON analytics_events(event_name, category);
CREATE INDEX IF NOT EXISTS idx_analytics_events_timestamp ON analytics_events(timestamp);
CREATE INDEX IF NOT EXISTS idx_analytics_events_uid ON analytics_events(uid);

-- Profile backup and restore functionality
CREATE TABLE IF NOT EXISTS profile_backup_tokens (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    token_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_profile_backup_token_hash ON profile_backup_tokens(token_hash);
CREATE INDEX IF NOT EXISTS idx_profile_backup_uid ON profile_backup_tokens(uid);
CREATE INDEX IF NOT EXISTS idx_profile_backup_expires ON profile_backup_tokens(expires_at);

-- Profile completeness tracking
CREATE TABLE IF NOT EXISTS profile_completeness_scores (
    uid TEXT PRIMARY KEY,
    completeness_score REAL NOT NULL DEFAULT 0,
    filled_fields INTEGER NOT NULL DEFAULT 0,
    total_fields INTEGER NOT NULL DEFAULT 15,
    last_calculated TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- User engagement metrics
CREATE TABLE IF NOT EXISTS user_engagement_metrics (
    uid TEXT NOT NULL,
    date TEXT NOT NULL,
    sessions INTEGER DEFAULT 0,
    total_time_ms INTEGER DEFAULT 0,
    swipes INTEGER DEFAULT 0,
    likes_sent INTEGER DEFAULT 0,
    likes_received INTEGER DEFAULT 0,
    messages_sent INTEGER DEFAULT 0,
    matches INTEGER DEFAULT 0,
    PRIMARY KEY (uid, date),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_engagement_date ON user_engagement_metrics(date);

-- Advanced notification preferences
CREATE TABLE IF NOT EXISTS notification_preferences_advanced (
    uid TEXT PRIMARY KEY,
    push_enabled INTEGER DEFAULT 1,
    email_enabled INTEGER DEFAULT 1,
    sms_enabled INTEGER DEFAULT 0,
    quiet_hours_start TEXT,
    quiet_hours_end TEXT,
    quiet_timezone TEXT DEFAULT 'UTC',
    categories TEXT DEFAULT '{}',
    frequency_limit INTEGER DEFAULT 100,
    daily_cap INTEGER DEFAULT 50,
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- Call/Spy metrics for quality monitoring
CREATE TABLE IF NOT EXISTS call_metrics (
    id TEXT PRIMARY KEY,
    match_id TEXT NOT NULL,
    caller_uid TEXT NOT NULL,
    callee_uid TEXT NOT NULL,
    call_type TEXT NOT NULL,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    duration_seconds INTEGER,
    call_status TEXT DEFAULT 'completed',
    quality_score REAL,
    packet_loss REAL,
    rtt_ms REAL,
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_call_metrics_caller ON call_metrics(caller_uid);
CREATE INDEX IF NOT EXISTS idx_call_metrics_callee ON call_metrics(callee_uid);
CREATE INDEX IF NOT EXISTS idx_call_metrics_type ON call_metrics(call_type);

-- Support ticket attachments
CREATE TABLE IF NOT EXISTS support_ticket_attachments (
    id TEXT PRIMARY KEY,
    ticket_id TEXT NOT NULL,
    url TEXT NOT NULL,
    mime_type TEXT,
    size_bytes INTEGER,
    uploaded_by TEXT,
    uploaded_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE
);

-- Feature flags for gradual rollout
CREATE TABLE IF NOT EXISTS feature_flags (
    key TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    enabled INTEGER DEFAULT 1,
    rollout_percent INTEGER DEFAULT 100,
    rules_json TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);

-- Business settings configuration
CREATE TABLE IF NOT EXISTS business_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT,
    updated_by TEXT,
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (updated_by) REFERENCES admin_users(uid) ON DELETE SET NULL
);

-- Admin audit log extensions
CREATE TABLE IF NOT EXISTS admin_audit_log_extended (
    id TEXT PRIMARY KEY,
    actor_uid TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    detail TEXT,
    ip_address TEXT,
    user_agent TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (actor_uid) REFERENCES profiles(uid) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_extended_audit_actor ON admin_audit_log_extended(actor_uid);
CREATE INDEX IF NOT EXISTS idx_extended_audit_created_at ON admin_audit_log_extended(created_at);

-- Platform feature flags (existing)
CREATE TABLE IF NOT EXISTS platform_feature_flags (
    key TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    enabled INTEGER DEFAULT 1,
    rollout_percent INTEGER DEFAULT 100,
    rules_json TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);

-- Admin roles table (for more granular permissions)
CREATE TABLE IF NOT EXISTS admin_roles (
    uid TEXT PRIMARY KEY,
    role TEXT NOT NULL,
    permissions_json TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- Moderation actions log
CREATE TABLE IF NOT EXISTS moderation_actions (
    id TEXT PRIMARY KEY,
    moderator_uid TEXT NOT NULL,
    action_type TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    reason TEXT,
    evidence_json TEXT,
    duration_hours INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (moderator_uid) REFERENCES profiles(uid) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_moderation_actions_moderator ON moderation_actions(moderator_uid);
CREATE INDEX IF NOT EXISTS idx_moderation_actions_target ON moderation_actions(target_type, target_id);

-- Payment refunds table
CREATE TABLE IF NOT EXISTS refunds (
    id TEXT PRIMARY KEY,
    payment_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    currency TEXT DEFAULT 'INR',
    reason TEXT,
    status TEXT DEFAULT 'processed',
    processed_by TEXT,
    processed_at TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_refunds_payment ON refunds(payment_id);
CREATE INDEX IF NOT EXISTS idx_refunds_status ON refunds(status);

-- User session tracking
CREATE TABLE IF NOT EXISTS user_sessions (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    device_info TEXT,
    ip_address TEXT,
    user_agent TEXT,
    started_at TEXT NOT NULL,
    last_activity TEXT NOT NULL,
    expires_at TEXT,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_uid ON user_sessions(uid);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON user_sessions(expires_at);
