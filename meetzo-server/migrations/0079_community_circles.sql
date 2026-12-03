-- Community circles and interest groups tables

CREATE TABLE IF NOT EXISTS circles (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT,
    topic TEXT NOT NULL,
    tags TEXT DEFAULT '[]',
    owner_uid TEXT NOT NULL,
    visibility TEXT DEFAULT 'public',
    status TEXT DEFAULT 'active',
    member_limit INTEGER DEFAULT 100,
    type TEXT DEFAULT 'interest',
    location TEXT,
    rules TEXT,
    avatar_url TEXT,
    banner_url TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (owner_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS circle_members (
    circle_id TEXT NOT NULL,
    uid TEXT NOT NULL,
    role TEXT DEFAULT 'member',
    status TEXT DEFAULT 'active',
    joined_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    notifications_enabled INTEGER DEFAULT 1,
    last_activity_at TEXT,
    PRIMARY KEY (circle_id, uid),
    FOREIGN KEY (circle_id) REFERENCES circles(id) ON DELETE CASCADE,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS circle_posts (
    id TEXT PRIMARY KEY,
    circle_id TEXT NOT NULL,
    author_uid TEXT NOT NULL,
    content TEXT,
    content_type TEXT DEFAULT 'text',
    poll_options TEXT,
    media_url TEXT,
    media_mime_type TEXT,
    parent_post_id TEXT,
    like_count INTEGER DEFAULT 0,
    comment_count INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    deleted INTEGER DEFAULT 0,
    FOREIGN KEY (circle_id) REFERENCES circles(id) ON DELETE CASCADE,
    FOREIGN KEY (author_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS circle_comments (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL,
    author_uid TEXT NOT NULL,
    content TEXT,
    like_count INTEGER DEFAULT 0,
    parent_comment_id TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    deleted INTEGER DEFAULT 0,
    FOREIGN KEY (post_id) REFERENCES circle_posts(id) ON DELETE CASCADE,
    FOREIGN KEY (author_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS circle_post_reactions (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL,
    uid TEXT NOT NULL,
    reaction_type TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (post_id) REFERENCES circle_posts(id) ON DELETE CASCADE,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    UNIQUE(post_id, uid)
);

CREATE TABLE IF NOT EXISTS circle_events (
    id TEXT PRIMARY KEY,
    circle_id TEXT NOT NULL,
    host_uid TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    starts_at TEXT NOT NULL,
    ends_at TEXT NOT NULL,
    location TEXT,
    location_url TEXT,
    capacity INTEGER DEFAULT 50,
    status TEXT DEFAULT 'published',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (circle_id) REFERENCES circles(id) ON DELETE CASCADE,
    FOREIGN KEY (host_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS circle_event_rsvps (
    event_id TEXT NOT NULL,
    uid TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    PRIMARY KEY (event_id, uid),
    FOREIGN KEY (event_id) REFERENCES circle_events(id) ON DELETE CASCADE,
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- Earlier circle migrations created the base tables with fewer columns.
-- Extend them additively for the current circle API before creating indexes.
ALTER TABLE circles ADD COLUMN type TEXT NOT NULL DEFAULT 'interest';
ALTER TABLE circles ADD COLUMN location TEXT;
ALTER TABLE circles ADD COLUMN rules TEXT;
ALTER TABLE circles ADD COLUMN avatar_url TEXT;
ALTER TABLE circles ADD COLUMN banner_url TEXT;
ALTER TABLE circle_members ADD COLUMN notifications_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE circle_members ADD COLUMN last_activity_at TEXT;
ALTER TABLE circle_posts ADD COLUMN content_type TEXT NOT NULL DEFAULT 'text';
ALTER TABLE circle_posts ADD COLUMN poll_options TEXT;
ALTER TABLE circle_posts ADD COLUMN media_url TEXT;
ALTER TABLE circle_posts ADD COLUMN media_mime_type TEXT;
ALTER TABLE circle_posts ADD COLUMN parent_post_id TEXT;
ALTER TABLE circle_posts ADD COLUMN like_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE circle_posts ADD COLUMN comment_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE circle_posts ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0;
UPDATE circle_members SET last_activity_at = COALESCE(last_activity_at, updated_at);
UPDATE circle_posts SET like_count = likes_count, comment_count = replies_count;

CREATE INDEX IF NOT EXISTS idx_circles_owner_uid ON circles(owner_uid);
CREATE INDEX IF NOT EXISTS idx_circles_status ON circles(status);
CREATE INDEX IF NOT EXISTS idx_circles_type ON circles(type);
CREATE INDEX IF NOT EXISTS idx_circle_members_status ON circle_members(status);
CREATE INDEX IF NOT EXISTS idx_circle_members_role ON circle_members(role);
CREATE INDEX IF NOT EXISTS idx_circle_posts_circle_id ON circle_posts(circle_id);
CREATE INDEX IF NOT EXISTS idx_circle_posts_created_at ON circle_posts(created_at);
CREATE INDEX IF NOT EXISTS idx_circle_posts_deleted ON circle_posts(deleted);
CREATE INDEX IF NOT EXISTS idx_circle_comments_post_id ON circle_comments(post_id);
CREATE INDEX IF NOT EXISTS idx_circle_events_circle_id ON circle_events(circle_id);
CREATE INDEX IF NOT EXISTS idx_circle_events_status ON circle_events(status);
CREATE INDEX IF NOT EXISTS idx_circle_events_starts_at ON circle_events(starts_at);
