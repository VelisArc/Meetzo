-- ============================================================
-- DATABASE FIXES FOR ECOSYSTEM EXPANSION
-- Version: 0134
-- Purpose: Fix column naming, missing tables, and schema mismatches
-- ============================================================


-- ============================================================
-- FIX MATCHES TABLE - Column naming issues
-- The code expects uid_a and uid_b, but the table has user1_uid and user2_uid
-- ============================================================

-- Add the expected columns
ALTER TABLE matches ADD COLUMN uid_a TEXT;
ALTER TABLE matches ADD COLUMN uid_b TEXT;

-- Populate them from existing columns
UPDATE matches SET 
    uid_a = json_extract(users, '$[0]'),
    uid_b = json_extract(users, '$[1]')
WHERE uid_a IS NULL AND users IS NOT NULL;

-- Create indexes for better performance
CREATE INDEX IF NOT EXISTS idx_matches_uid_a ON matches(uid_a);
CREATE INDEX IF NOT EXISTS idx_matches_uid_b ON matches(uid_b);

-- ============================================================
-- CREATE MISSING TABLES (if they don't exist)
-- ============================================================

-- Circle posts table with all expected columns
CREATE TABLE IF NOT EXISTS circle_posts (
    id TEXT PRIMARY KEY,
    circle_id TEXT NOT NULL,
    author_uid TEXT NOT NULL,
    content TEXT NOT NULL,
    media_urls_json TEXT DEFAULT '[]',
    media_types_json TEXT DEFAULT '[]',
    poll_data_json TEXT,
    event_data_json TEXT,
    is_pinned INTEGER NOT NULL DEFAULT 0,
    is_announcement INTEGER NOT NULL DEFAULT 0,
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
CREATE INDEX IF NOT EXISTS idx_circle_posts_circle ON circle_posts(circle_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_circle_posts_author ON circle_posts(author_uid, created_at DESC);

-- Notification preferences table
CREATE TABLE IF NOT EXISTS notification_preferences (
    uid TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
    quiet_hours_enabled INTEGER NOT NULL DEFAULT 1 CHECK(quiet_hours_enabled IN (0,1)),
    quiet_hours_start TEXT DEFAULT '22:00',
    quiet_hours_end TEXT DEFAULT '08:00',
    timezone TEXT DEFAULT 'UTC',
    categories_json TEXT DEFAULT '{}',
    channels_json TEXT DEFAULT '{}',
    digest_frequency TEXT DEFAULT 'daily' CHECK(digest_frequency IN ('off','hourly','daily','weekly')),
    digest_time TEXT DEFAULT '09:00',
    updated_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- Template key column on notifications (may need to be added)
ALTER TABLE notifications ADD COLUMN template_id TEXT;
ALTER TABLE notifications ADD COLUMN template_key TEXT;
ALTER TABLE notifications ADD COLUMN status TEXT DEFAULT 'sent' CHECK(status IN ('pending','queued','sent','delivered','failed'));
ALTER TABLE notifications ADD COLUMN active INTEGER DEFAULT 1 CHECK(active IN (0,1));

-- User purchases table with item_id
CREATE TABLE IF NOT EXISTS user_purchases (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    item_id TEXT,
    provider TEXT,
    provider_order_id TEXT,
    provider_payment_id TEXT,
    amount REAL,
    currency TEXT DEFAULT 'INR',
    status TEXT DEFAULT 'completed' CHECK(status IN ('completed','pending','failed','refunded')),
    rewards_granted INTEGER DEFAULT 0 CHECK(rewards_granted IN (0,1)),
    completed_at TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_user_purchases_uid_status ON user_purchases(uid, status, created_at DESC);

-- ============================================================
-- RECORD MIGRATION
-- ============================================================

CREATE TABLE IF NOT EXISTS migrations_applied (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT OR IGNORE INTO migrations_applied (name, applied_at) VALUES ('0134_database_fixes', datetime('now'));

-- ============================================================
-- COMPLETE TRANSACTION
-- ============================================================

