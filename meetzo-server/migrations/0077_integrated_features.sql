-- Integrated Features Extension Migration
-- Adds tables for priority matching, content recommendations, virtual events, and advanced analytics

-- Priority match requests for premium features
CREATE TABLE IF NOT EXISTS priority_match_requests (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    uid TEXT NOT NULL,
    target_uid TEXT NOT NULL,
    reason TEXT NOT NULL CHECK(reason IN ('compliment', 'super_like', 'boosts', 'premium_feature')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'processed', 'cancelled')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    processed_at TEXT,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (target_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    UNIQUE(uid, target_uid, reason)
);

CREATE INDEX IF NOT EXISTS idx_priority_match_uid ON priority_match_requests(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_priority_match_target ON priority_match_requests(target_uid);
CREATE INDEX IF NOT EXISTS idx_priority_match_status ON priority_match_requests(status);

-- Enhanced profile analytics
CREATE TABLE IF NOT EXISTS profile_analytics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL,
    viewer_uid TEXT NOT NULL,
    view_type TEXT CHECK(view_type IN ('profile', 'search_result', 'recommendation')),
    action TEXT CHECK(action IN ('view', 'like', 'pass', 'super_like', 'match')),
    duration_seconds INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (viewer_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    UNIQUE(uid, viewer_uid, created_at)
);

CREATE INDEX IF NOT EXISTS idx_profile_analytics_uid ON profile_analytics(uid);
CREATE INDEX IF NOT EXISTS idx_profile_analytics_viewer ON profile_analytics(viewer_uid);
CREATE INDEX IF NOT EXISTS idx_profile_analytics_created ON profile_analytics(created_at);

-- Virtual events platform
CREATE TABLE IF NOT EXISTS virtual_events (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    circle_id TEXT,
    host_uid TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    starts_at TEXT NOT NULL,
    ends_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published', 'live', 'completed', 'cancelled')),
    meeting_link TEXT,
    meeting_password TEXT,
    capacity INTEGER DEFAULT 100,
    active_participants INTEGER DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (circle_id) REFERENCES circles(id) ON DELETE SET NULL,
    FOREIGN KEY (host_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_virtual_events_host ON virtual_events(host_uid, starts_at);
CREATE INDEX IF NOT EXISTS idx_virtual_events_published ON virtual_events(status, starts_at, ends_at);
CREATE INDEX IF NOT EXISTS idx_virtual_events_circle ON virtual_events(circle_id);

-- Virtual event participants
CREATE TABLE IF NOT EXISTS virtual_event_participants (
    event_id TEXT NOT NULL,
    uid TEXT NOT NULL,
    joined_at TEXT NOT NULL DEFAULT (datetime('now')),
    left_at TEXT,
    status TEXT NOT NULL DEFAULT 'joined' CHECK(status IN ('joined', 'left', 'disconnected')),
    PRIMARY KEY (event_id, uid),
    FOREIGN KEY (event_id) REFERENCES virtual_events(id) ON DELETE CASCADE,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_ve_participants_event ON virtual_event_participants(event_id, status);
CREATE INDEX IF NOT EXISTS idx_ve_participants_uid ON virtual_event_participants(uid);

-- Virtual event sessions for secure joining
CREATE TABLE IF NOT EXISTS virtual_event_sessions (
    session_id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    event_id TEXT NOT NULL,
    uid TEXT NOT NULL,
    token_hash TEXT NOT NULL,
    joined_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (event_id) REFERENCES virtual_events(id) ON DELETE CASCADE,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    UNIQUE(token_hash)
);

CREATE INDEX IF NOT EXISTS idx_ve_sessions_event ON virtual_event_sessions(event_id);
CREATE INDEX IF NOT EXISTS idx_ve_sessions_uid ON virtual_event_sessions(uid);

-- Content recommendation logs
CREATE TABLE IF NOT EXISTS content_recommendation_logs (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    uid TEXT NOT NULL,
    recommendation_type TEXT NOT NULL,
    recommendation_data TEXT,
    action_taken TEXT CHECK(action_taken IN ('clicked', 'ignored', 'applied')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_recommendation_logs_uid ON content_recommendation_logs(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_recommendation_logs_type ON content_recommendation_logs(recommendation_type, created_at);

-- Gift transfers for the trading system
CREATE TABLE IF NOT EXISTS gift_transfers (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    sender_uid TEXT NOT NULL,
    receiver_uid TEXT NOT NULL,
    gift_id TEXT NOT NULL,
    message TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (sender_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (receiver_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (gift_id) REFERENCES virtual_gifts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_gift_transfers_sender ON gift_transfers(sender_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gift_transfers_receiver ON gift_transfers(receiver_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gift_transfers_gift ON gift_transfers(gift_id, created_at DESC);

-- Enhanced match analytics
CREATE TABLE IF NOT EXISTS match_analytics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL,
    match_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending', 'liked', 'super_liked', 'matched', 'messaged', 'unmatched')),
    days_to_first_message INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_match_analytics_uid ON match_analytics(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_match_analytics_match ON match_analytics(match_id);
CREATE INDEX IF NOT EXISTS idx_match_analytics_status ON match_analytics(status, created_at);

-- Advanced search sessions for personalization
CREATE TABLE IF NOT EXISTS advanced_search_sessions (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    uid TEXT NOT NULL,
    filters_json TEXT,
    results_count INTEGER,
    session_duration_seconds INTEGER,
    clicked_result_uid TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_search_sessions_uid ON advanced_search_sessions(uid, created_at DESC);

-- Community engagement metrics
CREATE TABLE IF NOT EXISTS community_metrics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    circle_id TEXT NOT NULL,
    metric_type TEXT NOT NULL CHECK(metric_type IN ('engagement', 'post_activity', 'event_attendance', 'member_growth')),
    metric_value INTEGER NOT NULL,
    recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (circle_id) REFERENCES circles(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_community_metrics_circle ON community_metrics(circle_id, recorded_at);
CREATE INDEX IF NOT EXISTS idx_community_metrics_type ON community_metrics(metric_type, recorded_at);

-- Gift tradability tracking
-- SQLite has no ALTER TABLE ... ADD COLUMN IF NOT EXISTS. This is a one-time
-- migration and the inventory table is created by migration 0055.
ALTER TABLE user_virtual_gift_inventory ADD COLUMN created_at TEXT;
UPDATE user_virtual_gift_inventory
  SET created_at = COALESCE(created_at, updated_at, datetime('now'));
ALTER TABLE user_virtual_gift_inventory ADD COLUMN tradable_count INTEGER NOT NULL DEFAULT 0;

-- Match improvement suggestions log
CREATE TABLE IF NOT EXISTS match_improvement_logs (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    uid TEXT NOT NULL,
    match_id TEXT NOT NULL,
    suggestion_type TEXT NOT NULL,
    is_applied INTEGER DEFAULT 0,
    applied_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_improvement_logs_uid ON match_improvement_logs(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_improvement_logs_match ON match_improvement_logs(match_id);

-- Virtual event posts for community interaction
CREATE TABLE IF NOT EXISTS circle_posts (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    circle_id TEXT NOT NULL,
    author_uid TEXT NOT NULL,
    content TEXT NOT NULL,
    visibility TEXT NOT NULL DEFAULT 'members' CHECK(visibility IN ('public', 'members', 'admins')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    likes_count INTEGER DEFAULT 0,
    replies_count INTEGER DEFAULT 0,
    FOREIGN KEY (circle_id) REFERENCES circles(id) ON DELETE CASCADE,
    FOREIGN KEY (author_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_circle_posts_circle ON circle_posts(circle_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_circle_posts_author ON circle_posts(author_uid, created_at DESC);

-- Event chat messages backup
CREATE TABLE IF NOT EXISTS event_message_backups (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    event_id TEXT NOT NULL,
    sender_uid TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (event_id) REFERENCES virtual_events(id) ON DELETE CASCADE,
    FOREIGN KEY (sender_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_event_message_backups_event ON event_message_backups(event_id, created_at);
CREATE INDEX IF NOT EXISTS idx_event_message_backups_sender ON event_message_backups(sender_uid, created_at);

-- Virtual event waitlist for capacity management
CREATE TABLE IF NOT EXISTS virtual_event_waitlist (
    event_id TEXT NOT NULL,
    uid TEXT NOT NULL,
    position INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (event_id, uid),
    FOREIGN KEY (event_id) REFERENCES virtual_events(id) ON DELETE CASCADE,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_ve_waitlist_event ON virtual_event_waitlist(event_id, position);
CREATE INDEX IF NOT EXISTS idx_ve_waitlist_uid ON virtual_event_waitlist(uid);
