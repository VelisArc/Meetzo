-- ============================================================
-- ECOSYSTEM COMPREHENSIVE FIX MIGRATION
-- Version: 0133
-- Purpose: Fix all missing tables, columns, and indexes from schema audit
-- This migration repairs the database schema to match all expected structures
-- ============================================================


-- Create tables for advanced features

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

CREATE TABLE IF NOT EXISTS group_posts (
    id TEXT PRIMARY KEY,
    circle_id TEXT NOT NULL,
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
    expires_at TEXT,
    viewer_uids_json TEXT DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (circle_id) REFERENCES community_groups(id) ON DELETE CASCADE,
    FOREIGN KEY (author_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_group_posts_group_created ON group_posts(circle_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_posts_author ON group_posts(author_uid, created_at DESC);

CREATE TABLE IF NOT EXISTS group_post_likes (
    post_id TEXT NOT NULL,
    uid TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (post_id, uid),
    FOREIGN KEY (post_id) REFERENCES group_posts(id) ON DELETE CASCADE,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_group_post_likes_uid ON group_post_likes(uid);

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
-- SAFETY & TRUST SYSTEM TABLES
-- ============================================================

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

-- ============================================================
-- CREATOR ECONOMY SYSTEM TABLES
-- ============================================================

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

CREATE TABLE IF NOT EXISTS digital_good_purchases (
    id TEXT PRIMARY KEY,
    good_id TEXT NOT NULL,
    buyer_uid TEXT NOT NULL,
    creator_uid TEXT NOT NULL,
    price_paid_cents INTEGER NOT NULL,
    platform_fee_cents INTEGER NOT NULL,
    creator_earnings_cents INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed','pending','failed','refunded')),
    download_count INTEGER NOT NULL DEFAULT 0,
    max_downloads INTEGER NOT NULL DEFAULT 5,
    purchased_at TEXT NOT NULL,
    FOREIGN KEY (good_id) REFERENCES digital_goods(id) ON DELETE CASCADE,
    FOREIGN KEY (buyer_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (creator_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_digital_good_purchases_creator ON digital_good_purchases(creator_uid, purchased_at DESC);

-- ============================================================
-- NOTIFICATION SYSTEM TABLES
-- ============================================================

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
-- MATCHES TABLE FIXES
-- ============================================================

-- Add missing columns to matches table
ALTER TABLE matches ADD COLUMN user1_uid TEXT;
ALTER TABLE matches ADD COLUMN user2_uid TEXT;

-- Populate user1_uid and user2_uid from users array if not already populated
UPDATE matches SET 
    user1_uid = json_extract(users, '$[0]'),
    user2_uid = json_extract(users, '$[1]')
WHERE user1_uid IS NULL OR user2_uid IS NULL;

-- Create indexes for better performance
CREATE INDEX IF NOT EXISTS idx_matches_user1 ON matches(user1_uid);
CREATE INDEX IF NOT EXISTS idx_matches_user2 ON matches(user2_uid);

-- ============================================================
-- MESSAGES TABLE FIXES
-- ============================================================

ALTER TABLE messages ADD COLUMN response_time_ms INTEGER;
ALTER TABLE messages ADD COLUMN metadata TEXT DEFAULT '{}';
ALTER TABLE group_chat_members ADD COLUMN inviter_uid TEXT;

-- ============================================================
-- PUSHS TABLE FIXES
-- ============================================================

ALTER TABLE push_devices ADD COLUMN active INTEGER DEFAULT 1 CHECK(active IN (0,1));
ALTER TABLE push_devices ADD COLUMN channels_json TEXT DEFAULT '{}';

-- ============================================================
-- VERIFICATION TABLES
-- ============================================================

CREATE TABLE IF NOT EXISTS video_verifications (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','verified','rejected','expired')),
    submitted_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    video_url TEXT,
    selfie_url TEXT,
    liveness_score REAL,
    face_match_score REAL,
    processed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_video_verifications_status ON video_verifications(status, created_at);

CREATE TABLE IF NOT EXISTS background_checks (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    provider TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','failed','expired')),
    checks_json TEXT DEFAULT '{}',
    requested_at TEXT NOT NULL,
    completed_at TEXT,
    cost REAL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_background_checks_status ON background_checks(status, created_at);

-- ============================================================
-- SAFETY SYSTEM TABLES
-- ============================================================

CREATE TABLE IF NOT EXISTS safety_reports (
    id TEXT PRIMARY KEY,
    reporter_uid TEXT NOT NULL,
    reported_uid TEXT NOT NULL,
    type TEXT NOT NULL,
    reason TEXT NOT NULL,
    evidence_urls_json TEXT DEFAULT '[]',
    match_id TEXT,
    message_id TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','reviewed','resolved','escalated')),
    priority INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (reporter_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (reported_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_safety_reports_status ON safety_reports(status, priority DESC, created_at);
CREATE INDEX IF NOT EXISTS idx_safety_reports_reporter ON safety_reports(reporter_uid, created_at DESC);

CREATE TABLE IF NOT EXISTS emergency_contacts (
    uid TEXT PRIMARY KEY,
    contacts_json TEXT DEFAULT '[]',
    share_location_with_json TEXT DEFAULT '[]',
    updated_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS safety_checkins (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('location','check_in','date_safety','manual')),
    status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status IN ('confirmed','pending','missed')),
    lat REAL,
    lng REAL,
    accuracy INTEGER,
    address TEXT,
    date_plan_id TEXT,
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS safety_settings (
    uid TEXT PRIMARY KEY,
    location_sharing INTEGER DEFAULT 0 CHECK(location_sharing IN (0,1)),
    share_location_with_json TEXT DEFAULT '[]',
    check_in_reminders INTEGER DEFAULT 1 CHECK(check_in_reminders IN (0,1)),
    crisis_detection INTEGER DEFAULT 1 CHECK(crisis_detection IN (0,1)),
    updated_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS date_safety_plans (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    partner_uid TEXT,
    match_id TEXT,
    meeting_location TEXT,
    safe_zone INTEGER DEFAULT 1 CHECK(safe_zone IN (0,1)),
    transportation_options TEXT DEFAULT '[]',
    check_in_reminders INTEGER DEFAULT 1 CHECK(check_in_reminders IN (0,1)),
    emergency_contact TEXT,
    share_link TEXT UNIQUE,
    checkin_status TEXT DEFAULT 'not_started' CHECK(checkin_status IN ('not_started','in_progress','checked_in','completed','missed')),
    checkin_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (partner_uid) REFERENCES profiles(uid) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_date_safety_plans_uid ON date_safety_plans(uid, created_at DESC);

CREATE TABLE IF NOT EXISTS safety_plans (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    meeting_location TEXT,
    transportation_options TEXT DEFAULT '[]',
    check_in_reminders TEXT DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- ============================================================
-- AI & PERSONALITY TABLES
-- ============================================================

CREATE TABLE IF NOT EXISTS personality_assessments (
    uid TEXT PRIMARY KEY,
    responses_json TEXT DEFAULT '{}',
    started_at TEXT NOT NULL,
    completed_at TEXT,
    current_question INTEGER DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'in_progress' CHECK(status IN ('in_progress','completed','expired')),
    version INTEGER NOT NULL DEFAULT 1,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS ai_coach_sessions (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    session_type TEXT NOT NULL CHECK(session_type IN ('compatibility','conversation','conflict','planning','wellness','growth','relationship')),
    match_id TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','paused')),
    current_step INTEGER NOT NULL DEFAULT 0,
    messages_json TEXT DEFAULT '[]',
    insights_json TEXT,
    plan_json TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- ============================================================
-- ANALYTICS & EXPERIMENTS
-- ============================================================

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

CREATE TABLE IF NOT EXISTS experiment_assignments (
    id TEXT PRIMARY KEY,
    experiment_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    variant_key TEXT NOT NULL,
    assigned_at TEXT NOT NULL,
    FOREIGN KEY (experiment_id) REFERENCES experiments(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_experiment_assignments (
    user_id TEXT NOT NULL,
    experiment_id TEXT NOT NULL,
    variant_id TEXT NOT NULL,
    assigned_at TEXT NOT NULL,
    PRIMARY KEY (user_id, experiment_id),
    FOREIGN KEY (experiment_id) REFERENCES experiments(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- ============================================================
-- COMMENTS TABLE
-- ============================================================

CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- ============================================================
-- TRUSTED CONTACTS
-- ============================================================

CREATE TABLE IF NOT EXISTS trusted_contacts (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    contact_uid TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','pending','blocked')),
    created_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (contact_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- ============================================================
-- TWO FACTOR AUTH
-- ============================================================

CREATE TABLE IF NOT EXISTS user_2fa (
    uid TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
    method TEXT NOT NULL CHECK(method IN ('totp','sms','email','backup')),
    secret TEXT,
    verified INTEGER NOT NULL DEFAULT 0 CHECK(verified IN (0,1)),
    created_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- ============================================================
-- SCREEN TIME TABLE
-- ============================================================

CREATE TABLE IF NOT EXISTS screen_time (
    uid TEXT NOT NULL,
    date TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (uid, date),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- ============================================================
-- VIRTUAL EVENTS TABLES
-- ============================================================

CREATE TABLE IF NOT EXISTS virtual_events (
    id TEXT PRIMARY KEY,
    host_uid TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    event_type TEXT NOT NULL CHECK(event_type IN ('meet','stream','workshop','class','party')),
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    capacity INTEGER NOT NULL DEFAULT 100,
    visible INTEGER NOT NULL DEFAULT 1 CHECK(visible IN (0,1)),
    thumbnail_url TEXT,
    banner_url TEXT,
    tags TEXT DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (host_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_virtual_events_host ON virtual_events(host_uid, start_at);

CREATE TABLE IF NOT EXISTS virtual_event_attendees (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL,
    uid TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'registered' CHECK(status IN ('registered','active','left','completed')),
    joined_at TEXT NOT NULL,
    left_at TEXT,
    FOREIGN KEY (event_id) REFERENCES virtual_events(id) ON DELETE CASCADE,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_virtual_event_attendees_event_status ON virtual_event_attendees(event_id, status);

-- ============================================================
-- LIVE STREAMING TABLES
-- ============================================================

CREATE TABLE IF NOT EXISTS streams (
    id TEXT PRIMARY KEY,
    host_uid TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    category TEXT,
    status TEXT NOT NULL DEFAULT 'offline' CHECK(status IN ('offline','starting','live','ended')),
   ViewersCount INTEGER NOT NULL DEFAULT 0,
    peak_viewers INTEGER NOT NULL DEFAULT 0,
    stream_key TEXT UNIQUE,
    playback_url TEXT,
    thumbnail_url TEXT,
    started_at TEXT,
    ended_at TEXT,
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (host_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_streams_status ON streams(status, started_at DESC);

-- ============================================================
-- TIME CAPSULES
-- ============================================================

CREATE TABLE IF NOT EXISTS time_capsules (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    locked_until TEXT NOT NULL,
    deliver_to_uid TEXT,
    deliver_to_email TEXT,
    is_private INTEGER NOT NULL DEFAULT 1 CHECK(is_private IN (0,1)),
    created_at TEXT NOT NULL,
    opened_at TEXT,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- ============================================================
-- TRAVEL MODE TABLES
-- ============================================================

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
-- SOCIAL GRAPH SYSTEM
-- ============================================================

CREATE TABLE IF NOT EXISTS connections (
    id TEXT PRIMARY KEY,
    user1_uid TEXT NOT NULL,
    user2_uid TEXT NOT NULL,
    connection_type TEXT NOT NULL CHECK(connection_type IN ('friend','follow','connection','mentor','mentee','crush','favorite')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','blocked')),
    created_at TEXT NOT NULL,
    UNIQUE(user1_uid, user2_uid, connection_type),
    FOREIGN KEY (user1_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (user2_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_connections_user1 ON connections(user1_uid, status, connection_type);
CREATE INDEX IF NOT EXISTS idx_connections_user2 ON connections(user2_uid, status, connection_type);

CREATE TABLE IF NOT EXISTS circles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    owner_uid TEXT NOT NULL,
    member_uids_json TEXT DEFAULT '[]',
    is_private INTEGER NOT NULL DEFAULT 0 CHECK(is_private IN (0,1)),
    rules TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (owner_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS circle_activities (
    id TEXT PRIMARY KEY,
    circle_id TEXT NOT NULL,
    uid TEXT NOT NULL,
    activity_type TEXT NOT NULL CHECK(activity_type IN ('post','event','poll','poll_vote')),
    content TEXT,
    metadata_json TEXT DEFAULT '{}',
    created_at TEXT NOT NULL,
    FOREIGN KEY (circle_id) REFERENCES circles(id) ON DELETE CASCADE,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS group_events (
    id TEXT PRIMARY KEY,
    circle_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    event_type TEXT NOT NULL CHECK(event_type IN ('meetup','virtual','workshop','social','support','game','study')),
    start_at TEXT NOT NULL,
    end_at TEXT,
    location TEXT,
    max_members INTEGER,
    rsvp_status TEXT DEFAULT 'open' CHECK(rsvp_status IN ('open','full','closed')),
    rsvps_json TEXT DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (circle_id) REFERENCES circles(id) ON DELETE CASCADE
);

-- ============================================================
-- PREDICTIVE ANALYTICS
-- ============================================================

CREATE TABLE IF NOT EXISTS churn_predictions (
    uid TEXT PRIMARY KEY,
    risk_score REAL NOT NULL DEFAULT 0.5,
    risk_level TEXT NOT NULL DEFAULT 'low' CHECK(risk_level IN ('low','medium','high','critical')),
    factors_json TEXT,
    last_updated TEXT NOT NULL,
    next_review TEXT,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS match_success_predictions (
    id TEXT PRIMARY KEY,
    user1_uid TEXT NOT NULL,
    user2_uid TEXT NOT NULL,
    success_probability REAL NOT NULL DEFAULT 0.5,
    factors_json TEXT,
    confidence_level REAL NOT NULL DEFAULT 0.8,
    predicted_at TEXT NOT NULL,
    FOREIGN KEY (user1_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (user2_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS engagement_predictions (
    uid TEXT PRIMARY KEY,
    predicted_active_days INTEGER NOT NULL DEFAULT 7,
    optimal_times TEXT,
    recommended_content TEXT,
    confidence_score REAL NOT NULL DEFAULT 0.7,
    last_updated TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS lifetime_value_predictions (
    uid TEXT PRIMARY KEY,
    ltv_score REAL NOT NULL DEFAULT 0,
    value_segment TEXT NOT NULL DEFAULT 'standard' CHECK(value_segment IN ('low','standard','high','premium')),
    factors_json TEXT,
    last_updated TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- ============================================================
-- RELATIONSHIP HEALTH SYSTEM
-- ============================================================

CREATE TABLE IF NOT EXISTS relationship_health_assessments (
    id TEXT PRIMARY KEY,
    couple_id TEXT NOT NULL,
    uid TEXT NOT NULL,
    assessment_date TEXT NOT NULL,
    communication_score REAL NOT NULL DEFAULT 0.5,
    trust_score REAL NOT NULL DEFAULT 0.5,
    intimacy_score REAL NOT NULL DEFAULT 0.5,
    conflict_score REAL NOT NULL DEFAULT 0.5,
    growth_score REAL NOT NULL DEFAULT 0.5,
    overall_score REAL NOT NULL DEFAULT 0.5,
    insights_json TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS relationship_goals (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    goal TEXT NOT NULL,
    milestone TEXT,
    is_completed INTEGER NOT NULL DEFAULT 0 CHECK(is_completed IN (0,1)),
    completed_at TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- ============================================================
-- CONTENT MODERATION
-- ============================================================

CREATE TABLE IF NOT EXISTS content (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    type TEXT NOT NULL,
    content TEXT,
    is_hidden INTEGER NOT NULL DEFAULT 0 CHECK(is_hidden IN (0,1)),
    is_removed INTEGER NOT NULL DEFAULT 0 CHECK(is_removed IN (0,1)),
    removed_at TEXT,
    removed_reason TEXT,
    hidden_at TEXT,
    hidden_reason TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS content_moderation (
    id TEXT PRIMARY KEY,
    content_id TEXT NOT NULL,
    content_type TEXT NOT NULL,
    uid TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','flagged','reviewed','approved','removed')),
    categories_json TEXT DEFAULT '[]',
    confidence REAL NOT NULL DEFAULT 0,
    action_taken TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (content_id) REFERENCES content(id) ON DELETE CASCADE,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS moderation_policies (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'medium',
    action TEXT NOT NULL,
    auto_enforce INTEGER NOT NULL DEFAULT 1,
    threshold REAL NOT NULL DEFAULT 0.7,
    languages TEXT DEFAULT '[]',
    patterns TEXT DEFAULT '[]',
    keywords TEXT DEFAULT '[]',
    contexts TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    created_by TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS moderation_cases (
    id TEXT PRIMARY KEY,
    content_id TEXT NOT NULL,
    content_type TEXT NOT NULL,
    content_uid TEXT NOT NULL,
    reporter_uid TEXT NOT NULL,
    policy_id TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    priority INTEGER NOT NULL DEFAULT 0,
    confidence REAL NOT NULL DEFAULT 0,
    matched_patterns TEXT DEFAULT '[]',
    ai_analysis TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS moderation_actions (
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL,
    action TEXT NOT NULL,
    target_uid TEXT,
    target_content_id TEXT,
    duration INTEGER,
    reasoning TEXT,
    moderator_uid TEXT,
    executed_at TEXT NOT NULL,
    expires_at TEXT,
    is_active INTEGER NOT NULL DEFAULT 1
);

-- ============================================================
-- FEATURE FLAGS & EXPERIMENTS
-- ============================================================

CREATE TABLE IF NOT EXISTS feature_flags (
    id TEXT PRIMARY KEY,
    key TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'boolean',
    default_value TEXT NOT NULL DEFAULT 'false',
    variants TEXT DEFAULT '[]',
    targeting_rules TEXT DEFAULT '{}',
    dependencies TEXT DEFAULT '[]',
    conflicts TEXT DEFAULT '[]',
    rollout_percentage INTEGER NOT NULL DEFAULT 100,
    is_active INTEGER NOT NULL DEFAULT 1,
    is_archived INTEGER NOT NULL DEFAULT 0,
    owner_id TEXT,
    tags TEXT DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    expires_at TEXT
);

CREATE TABLE IF NOT EXISTS flag_overrides (
    id TEXT PRIMARY KEY,
    flag_key TEXT NOT NULL,
    user_id TEXT NOT NULL,
    variant_key TEXT NOT NULL,
    reason TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT,
    UNIQUE(flag_key, user_id)
);

-- ============================================================
-- COMMENTS
-- ============================================================

CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    content TEXT NOT NULL,
    parent_id TEXT,
    is_deleted INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (parent_id) REFERENCES comments(id) ON DELETE CASCADE
);

-- ============================================================
-- MARKETPLACE PRODUCTS
-- ============================================================

CREATE TABLE IF NOT EXISTS marketplace_products (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    price_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'INR',
    category TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive','archived')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- ============================================================
-- RECORD MIGRATION
-- ============================================================

CREATE TABLE IF NOT EXISTS migrations_applied (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT OR IGNORE INTO migrations_applied (name, applied_at) VALUES ('0133_ecosystem_comprehensive_fix', datetime('now'));

-- ============================================================
-- COMPLETE TRANSACTION
-- ============================================================

