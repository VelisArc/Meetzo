-- ============================================================
-- ECOSYSTEM COMPREHENSIVE FIX MIGRATION
-- Version: 0132
-- Purpose: Fix all missing tables, columns, and indexes from schema audit
-- ============================================================


-- ============================================================
-- SAFETY & TRUST SYSTEM FIXES
-- ============================================================

-- Add missing columns to profiles table
ALTER TABLE profiles ADD COLUMN is_admin INTEGER DEFAULT 0 CHECK(is_admin IN (0,1));
ALTER TABLE profiles ADD COLUMN is_moderator INTEGER DEFAULT 0 CHECK(is_moderator IN (0,1));
ALTER TABLE profiles ADD COLUMN is_blocked INTEGER DEFAULT 0 CHECK(is_blocked IN (0,1));
ALTER TABLE profiles ADD COLUMN location_sharing_enabled INTEGER DEFAULT 0 CHECK(location_sharing_enabled IN (0,1));
ALTER TABLE profiles ADD COLUMN spotlight_stats TEXT DEFAULT '{}';

-- Create activity_log table
CREATE TABLE IF NOT EXISTS activity_log (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    action TEXT NOT NULL,
    entity_type TEXT,
    entity_id TEXT,
    metadata TEXT,
    ip_address TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_activity_log_uid_action ON activity_log(uid, action, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_log_action_time ON activity_log(action, created_at DESC);

-- Create trust_scores table
CREATE TABLE IF NOT EXISTS trust_scores (
    uid TEXT PRIMARY KEY,
    overall_score REAL NOT NULL DEFAULT 0.5,
    identity_score REAL NOT NULL DEFAULT 0.5,
    behavior_score REAL NOT NULL DEFAULT 0.5,
    social_score REAL NOT NULL DEFAULT 0.5,
    activity_score REAL NOT NULL DEFAULT 0.5,
    financial_score REAL NOT NULL DEFAULT 0.5,
    badges_json TEXT DEFAULT '[]',
    risk_flags_json TEXT DEFAULT '[]',
    last_updated TEXT NOT NULL,
    next_review TEXT,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- Create moderation_queue table
CREATE TABLE IF NOT EXISTS moderation_queue (
    id TEXT PRIMARY KEY,
    content_id TEXT NOT NULL,
    content_type TEXT NOT NULL,
    uid TEXT NOT NULL,
    content TEXT,
    ai_result_json TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','reviewed','resolved','escalated')),
    priority INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_moderation_queue_status_priority ON moderation_queue(status, priority DESC, created_at);
CREATE INDEX IF NOT EXISTS idx_moderation_queue_content ON moderation_queue(content_type, content_id);

-- Create moderation_cases table
CREATE TABLE IF NOT EXISTS moderation_cases (
    id TEXT PRIMARY KEY,
    content_id TEXT NOT NULL,
    content_type TEXT NOT NULL,
    content_uid TEXT NOT NULL,
    reporter_uid TEXT NOT NULL,
    policy_id TEXT,
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewing','resolved','dismissed','escalated')),
    priority INTEGER NOT NULL DEFAULT 0,
    confidence REAL NOT NULL DEFAULT 0,
    matched_patterns TEXT DEFAULT '[]',
    ai_analysis TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (content_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (reporter_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_moderation_cases_status ON moderation_cases(status, priority DESC, created_at);
CREATE INDEX IF NOT EXISTS idx_moderation_cases_content ON moderation_cases(content_type, content_id);

-- Create moderation_policies table
CREATE TABLE IF NOT EXISTS moderation_policies (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'medium' CHECK(severity IN ('low','medium','high','critical')),
    action TEXT NOT NULL CHECK(action IN ('flag','remove','shadow_ban','suspend','ban')),
    auto_enforce INTEGER NOT NULL DEFAULT 1 CHECK(auto_enforce IN (0,1)),
    threshold REAL NOT NULL DEFAULT 0.7,
    languages TEXT DEFAULT '[]',
    patterns TEXT DEFAULT '[]',
    keywords TEXT DEFAULT '[]',
    contexts TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    created_by TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1))
);

-- Create moderation_actions table
CREATE TABLE IF NOT EXISTS moderation_actions (
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL,
    action TEXT NOT NULL CHECK(action IN ('flag','remove','shadow_ban','suspend','ban','warn','restrict')),
    target_uid TEXT,
    target_content_id TEXT,
    duration INTEGER,
    reasoning TEXT,
    moderator_uid TEXT,
    executed_at TEXT NOT NULL,
    expires_at TEXT,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
    FOREIGN KEY (case_id) REFERENCES moderation_cases(id) ON DELETE CASCADE,
    FOREIGN KEY (moderator_uid) REFERENCES profiles(uid) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_moderation_actions_target ON moderation_actions(target_uid, is_active);
ALTER TABLE profiles ADD COLUMN shadow_banned INTEGER DEFAULT 0 CHECK(shadow_banned IN (0,1));
ALTER TABLE profiles ADD COLUMN shadow_ban_reason TEXT;
ALTER TABLE profiles ADD COLUMN shadow_ban_at TEXT;
ALTER TABLE profiles ADD COLUMN suspension_reason TEXT;
ALTER TABLE profiles ADD COLUMN suspended_at TEXT;
ALTER TABLE profiles ADD COLUMN suspension_expires_at TEXT;
ALTER TABLE profiles ADD COLUMN ban_reason TEXT;
ALTER TABLE profiles ADD COLUMN banned_at TEXT;

-- ============================================================
-- COMMUNITY SYSTEM FIXES
-- ============================================================

-- Create community_groups table
CREATE TABLE IF NOT EXISTS community_groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL,
    tags TEXT NOT NULL DEFAULT '[]',
    cover_image_url TEXT DEFAULT '',
    icon_url TEXT DEFAULT '',
    privacy TEXT NOT NULL DEFAULT 'public' CHECK(privacy IN ('public','private','secret')),
    membership_type TEXT NOT NULL DEFAULT 'open' CHECK(membership_type IN ('open','closed','request')),
    owner_uid TEXT NOT NULL,
    member_count INTEGER NOT NULL DEFAULT 0,
    post_count INTEGER NOT NULL DEFAULT 0,
    is_verified INTEGER NOT NULL DEFAULT 0 CHECK(is_verified IN (0,1)),
    rules TEXT NOT NULL DEFAULT '',
    location TEXT,
    latitude REAL,
    longitude REAL,
    radius_km INTEGER,
    max_members INTEGER NOT NULL DEFAULT 5000 CHECK(max_members BETWEEN 2 AND 5000),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (owner_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_community_groups_category ON community_groups(category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_groups_owner ON community_groups(owner_uid);

-- Create group_posts table
CREATE TABLE IF NOT EXISTS group_posts (
    id TEXT PRIMARY KEY,
    group_id TEXT NOT NULL,
    author_uid TEXT NOT NULL,
    content TEXT NOT NULL CHECK(length(content) <= 10000),
    media_urls_json TEXT DEFAULT '[]',
    media_types_json TEXT DEFAULT '[]',
    poll_data_json TEXT,
    event_data_json TEXT,
    is_pinned INTEGER NOT NULL DEFAULT 0 CHECK(is_pinned IN (0,1)),
    is_announcement INTEGER NOT NULL DEFAULT 0 CHECK(is_announcement IN (0,1)),
    like_count INTEGER NOT NULL DEFAULT 0,
    comment_count INTEGER NOT NULL DEFAULT 0,
    share_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (group_id) REFERENCES community_groups(id) ON DELETE CASCADE,
    FOREIGN KEY (author_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_group_posts_group_created ON group_posts(group_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_posts_author ON group_posts(author_uid, created_at DESC);

-- Create group_post_likes table
CREATE TABLE IF NOT EXISTS group_post_likes (
    post_id TEXT NOT NULL,
    uid TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (post_id, uid),
    FOREIGN KEY (post_id) REFERENCES group_posts(id) ON DELETE CASCADE,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_group_post_likes_uid ON group_post_likes(uid);

-- Create group_comments table
CREATE TABLE IF NOT EXISTS group_comments (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL,
    author_uid TEXT NOT NULL,
    content TEXT NOT NULL CHECK(length(content) <= 2000),
    parent_comment_id TEXT,
    like_count INTEGER NOT NULL DEFAULT 0,
    reply_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (post_id) REFERENCES group_posts(id) ON DELETE CASCADE,
    FOREIGN KEY (author_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_group_comments_post ON group_comments(post_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_group_comments_parent ON group_comments(parent_comment_id);

-- Create group_invitations table
CREATE TABLE IF NOT EXISTS group_invitations (
    id TEXT PRIMARY KEY,
    group_id TEXT NOT NULL,
    inviter_uid TEXT NOT NULL,
    invitee_uid TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','rejected','expired')),
    message TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    accepted_at TEXT,
    FOREIGN KEY (group_id) REFERENCES community_groups(id) ON DELETE CASCADE,
    FOREIGN KEY (inviter_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (invitee_uid) REFERENCES profiles(uid) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_group_invitations_invitee ON group_invitations(invitee_uid, status);
CREATE INDEX IF NOT EXISTS idx_group_invitations_group_status ON group_invitations(group_id, status);

-- Create community_circles table
CREATE TABLE IF NOT EXISTS community_circles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    owner_uid TEXT NOT NULL,
    member_uids_json TEXT NOT NULL DEFAULT '[]',
    is_private INTEGER NOT NULL DEFAULT 0 CHECK(is_private IN (0,1)),
    color TEXT DEFAULT '#3B82F6',
    emoji TEXT DEFAULT '👥',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (owner_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_community_circles_owner ON community_circles(owner_uid);

-- ============================================================
-- CREATOR ECONOMY SYSTEM FIXES
-- ============================================================

-- Create subscriptions table
CREATE TABLE IF NOT EXISTS subscriptions (
    id TEXT PRIMARY KEY,
    subscriber_uid TEXT NOT NULL,
    creator_uid TEXT NOT NULL,
    tier_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','canceled','expired','paused')),
    current_period_start TEXT NOT NULL,
    current_period_end TEXT NOT NULL,
    cancel_at_period_end INTEGER NOT NULL DEFAULT 0 CHECK(cancel_at_period_end IN (0,1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (subscriber_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (creator_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- Create tips table
CREATE TABLE IF NOT EXISTS tips (
    id TEXT PRIMARY KEY,
    from_uid TEXT NOT NULL,
    to_uid TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    message TEXT,
    is_anonymous INTEGER NOT NULL DEFAULT 0 CHECK(is_anonymous IN (0,1)),
    status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('pending','completed','failed','refunded')),
    created_at TEXT NOT NULL,
    FOREIGN KEY (from_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (to_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- Create commissions table
CREATE TABLE IF NOT EXISTS commissions (
    id TEXT PRIMARY KEY,
    creator_uid TEXT NOT NULL,
    client_uid TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    budget_cents INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','in_progress','completed','delivered','canceled','paid')),
    requirements_json TEXT DEFAULT '{}',
    deliverables_json TEXT DEFAULT '[]',
    deadline TEXT,
    attachments_json TEXT DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (creator_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (client_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_commissions_creator_status ON commissions(creator_uid, status);
CREATE INDEX IF NOT EXISTS idx_commissions_client_status ON commissions(client_uid, status);

-- Create creator_profile_views table
CREATE TABLE IF NOT EXISTS creator_profile_views (
    id TEXT PRIMARY KEY,
    creator_uid TEXT NOT NULL,
    viewer_uid TEXT NOT NULL,
    viewed_at TEXT NOT NULL,
    referrer TEXT,
    device_type TEXT,
    FOREIGN KEY (creator_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (viewer_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_creator_profile_views_creator ON creator_profile_views(creator_uid, viewed_at DESC);
CREATE INDEX IF NOT EXISTS idx_creator_profile_views_viewer ON creator_profile_views(viewer_uid);

-- Create digital_goods table
CREATE TABLE IF NOT EXISTS digital_goods (
    id TEXT PRIMARY KEY,
    creator_uid TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL CHECK(type IN ('digital','service','subscription','bundle')),
    price_cents INTEGER NOT NULL DEFAULT 0,
    sale_price_cents INTEGER,
    sale_ends_at TEXT,
    media_urls_json TEXT DEFAULT '[]',
    preview_urls_json TEXT DEFAULT '[]',
    tags_json TEXT DEFAULT '[]',
    download_limit INTEGER DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
    is_exclusive INTEGER NOT NULL DEFAULT 0 CHECK(is_exclusive IN (0,1)),
    required_tier_id TEXT,
    sales_count INTEGER NOT NULL DEFAULT 0,
    revenue_cents INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (creator_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (required_tier_id) REFERENCES subscription_tiers(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_digital_goods_creator_active ON digital_goods(creator_uid, is_active);
CREATE INDEX IF NOT EXISTS idx_digital_goods_sales ON digital_goods(sales_count DESC);

-- ============================================================
-- NOTIFICATION SYSTEM FIXES
-- ============================================================

-- Create notification_batches table
CREATE TABLE IF NOT EXISTS notification_batches (
    id TEXT PRIMARY KEY,
    template_id TEXT NOT NULL,
    user_ids TEXT NOT NULL DEFAULT '[]',
    variables_json TEXT DEFAULT '{}',
    channels_json TEXT DEFAULT '{}',
    priority INTEGER NOT NULL DEFAULT 0,
    scheduled_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','sending','sent','failed','completed')),
    results_json TEXT DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notification_batches_status ON notification_batches(status, scheduled_at);

-- Create notification_digests table
CREATE TABLE IF NOT EXISTS notification_digests (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    frequency TEXT NOT NULL CHECK(frequency IN ('hourly','daily','weekly')),
    notifications_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'building' CHECK(status IN ('building','ready','sent','failed')),
    scheduled_for TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_notification_digests_uid_status ON notification_digests(uid, status);
CREATE INDEX IF NOT EXISTS idx_notification_digests_scheduled ON notification_digests(scheduled_for, status);

-- Create in_app_notifications table
CREATE TABLE IF NOT EXISTS in_app_notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    notification_id TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0 CHECK(read IN (0,1)),
    created_at TEXT NOT NULL,
    read_at TEXT,
    FOREIGN KEY (user_id) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_in_app_notifications_user_read ON in_app_notifications(user_id, read, created_at DESC);

-- ============================================================
-- ANALYTICS & ML SYSTEM FIXES
-- ============================================================

-- Create user_embeddings table
CREATE TABLE IF NOT EXISTS user_embeddings (
    user_id TEXT PRIMARY KEY,
    vector TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_user_embeddings_version ON user_embeddings(version);

-- Create recommendation_feedback table
CREATE TABLE IF NOT EXISTS recommendation_feedback (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    item_id TEXT NOT NULL,
    item_type TEXT NOT NULL,
    action TEXT NOT NULL CHECK(action IN ('view','click','like','dislike','skip','convert')),
    rating INTEGER CHECK(rating BETWEEN 1 AND 5),
    created_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_recommendation_feedback_uid_item ON recommendation_feedback(uid, item_id, item_type);

-- Create experiments table
CREATE TABLE IF NOT EXISTS experiments (
    id TEXT PRIMARY KEY,
    flag_key TEXT NOT NULL,
    name TEXT NOT NULL,
    hypothesis TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','running','completed','archived')),
    start_date TEXT,
    end_date TEXT,
    variants TEXT NOT NULL DEFAULT '[]',
    metrics TEXT NOT NULL DEFAULT '[]',
    assignment TEXT NOT NULL,
    analysis_method TEXT NOT NULL DEFAULT 'standard',
    minimum_sample_size INTEGER NOT NULL DEFAULT 100,
    confidence_level REAL NOT NULL DEFAULT 0.95,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_experiments_status ON experiments(status, start_date);

-- Create experiment_assignments table
CREATE TABLE IF NOT EXISTS experiment_assignments (
    id TEXT PRIMARY KEY,
    experiment_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    variant_key TEXT NOT NULL,
    assigned_at TEXT NOT NULL,
    FOREIGN KEY (experiment_id) REFERENCES experiments(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- ============================================================
-- TRAVEL MODE FIXES
-- ============================================================

-- Create travel_plans table
CREATE TABLE IF NOT EXISTS travel_plans (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    match_id TEXT,
    title TEXT NOT NULL,
    description TEXT,
    type TEXT NOT NULL CHECK(type IN ('trip','vacation','adventure','relaxation')),
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','completed','canceled')),
    date_time TEXT,
    timezone TEXT DEFAULT 'UTC',
    duration_minutes INTEGER,
    venue TEXT,
    backup_venues TEXT DEFAULT '[]',
    activities TEXT DEFAULT '[]',
    budget REAL,
    preparation TEXT,
    conversation_starters TEXT,
    outfit_suggestions TEXT,
    gifts TEXT DEFAULT '[]',
    transportation TEXT,
    accessibility TEXT,
    weather_plan TEXT,
    reminders TEXT DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- ============================================================
-- MATCHING SYSTEM FIXES
-- ============================================================

-- Add missing columns to matches table
ALTER TABLE matches ADD COLUMN responded_at TEXT;
ALTER TABLE matches ADD COLUMN status TEXT DEFAULT 'active' CHECK(status IN ('active','completed','canceled','expired'));

-- ============================================================
-- COMPLETE TRANSACTION
-- ============================================================

-- Record this migration
CREATE TABLE IF NOT EXISTS migrations_applied (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
);
INSERT OR IGNORE INTO migrations_applied (name, applied_at) VALUES ('0132_ecosystem_fix', datetime('now'));

