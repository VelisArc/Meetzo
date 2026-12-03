-- Community & Groups System - Advanced Engagement Features

-- Communities Table
CREATE TABLE IF NOT EXISTS communities (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    member_count INTEGER NOT NULL DEFAULT 0,
    post_count INTEGER NOT NULL DEFAULT 0,
    activity_score REAL NOT NULL DEFAULT 0,
    is_moderated INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    created_by TEXT NOT NULL,
    FOREIGN KEY (created_by) REFERENCES profiles(uid) ON DELETE CASCADE,
    UNIQUE(name, category)
);

-- Community Members Table
CREATE TABLE IF NOT EXISTS community_members (
    uid TEXT NOT NULL,
    community_id TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('admin', 'moderator', 'member')),
    joined_at TEXT NOT NULL DEFAULT (datetime('now')),
    posts INTEGER NOT NULL DEFAULT 0,
    reputation INTEGER NOT NULL DEFAULT 0,
    last_active TEXT DEFAULT (datetime('now')),
    PRIMARY KEY (uid, community_id),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE
);

-- Community Posts Table
CREATE TABLE IF NOT EXISTS community_posts (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    community_id TEXT,
    author_uid TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL,
    tags TEXT NOT NULL DEFAULT '[]',
    likes INTEGER NOT NULL DEFAULT 0,
    comments INTEGER NOT NULL DEFAULT 0,
    shares INTEGER NOT NULL DEFAULT 0,
    replies INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    active INTEGER NOT NULL DEFAULT 1,
    is_highlighted INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT,
    FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE,
    FOREIGN KEY (author_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- The social community feed tracks likes separately from group-post counters.
CREATE TABLE IF NOT EXISTS community_post_likes (
    uid TEXT NOT NULL,
    post_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (uid, post_id),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (post_id) REFERENCES community_posts(id) ON DELETE CASCADE
);

-- Community Post Reactions Table
CREATE TABLE IF NOT EXISTS community_post_reactions (
    uid TEXT NOT NULL,
    post_id TEXT NOT NULL,
    reaction_type TEXT NOT NULL DEFAULT 'like',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (uid, post_id),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (post_id) REFERENCES community_posts(id) ON DELETE CASCADE
);

-- Community Member Invitations Table
CREATE TABLE IF NOT EXISTS community_invitations (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    community_id TEXT NOT NULL,
    invited_by TEXT NOT NULL,
    invited_email TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    token TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    accepted INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE,
    FOREIGN KEY (invited_by) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- Advanced Search Indexes
CREATE INDEX IF NOT EXISTS idx_communities_category ON communities(category);
CREATE INDEX IF NOT EXISTS idx_communities_search ON communities(name, description);
CREATE INDEX IF NOT EXISTS idx_community_members_community ON community_members(community_id, role, reputation DESC);
CREATE INDEX IF NOT EXISTS idx_community_posts_community ON community_posts(community_id, is_highlighted DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_posts_author ON community_posts(author_uid);
CREATE INDEX IF NOT EXISTS idx_community_posts_created ON community_posts(created_at DESC);

-- Seed defaults only when the reserved system profile exists. Some deployed
-- installations have no such profile, and the FK must never abort migration.
INSERT OR IGNORE INTO communities (id, name, description, category, is_moderated, created_at, created_by)
SELECT seed.id, seed.name, seed.description, seed.category, seed.is_moderated, seed.created_at, 'system_admin'
FROM (
    SELECT 'travel_001' AS id, 'Adventure Seekers' AS name, 'Share your travel stories, tips, and dream destinations with fellow explorers.' AS description, 'Travel' AS category, 1 AS is_moderated, '2024-01-15' AS created_at
    UNION ALL SELECT 'photos_001', 'Candid Moments', 'A sanctuary for nature photographers and candid moment chasers.', 'Photography', 1, '2024-02-03'
    UNION ALL SELECT 'music_001', 'Soundtrack of Life', 'From indie gems to classical symphonies, share the music that defines you.', 'Music', 0, '2024-01-28'
    UNION ALL SELECT 'gaming_001', 'Level Up Community', 'For gamers who love to discuss, share, and connect over their passion.', 'Gaming', 1, '2024-03-12'
    UNION ALL SELECT 'food_001', 'Flavor Explorers', 'Discover new cuisines, recipes, and restaurants with fellow enthusiasts.', 'Food', 0, '2024-02-20'
    UNION ALL SELECT 'books_001', 'Literary Lounge', 'Discuss books, authors, and literary adventures with fellow readers.', 'Books', 0, '2024-02-10'
    UNION ALL SELECT 'fitness_001', 'Fit & Fabulous', 'Share your fitness journey, ask for advice, and stay motivated.', 'Fitness', 0, '2024-02-15'
    UNION ALL SELECT 'arts_001', 'Creative Canvas', 'Showcase your art, get inspired, and connect with creative souls.', 'Arts', 1, '2024-02-25'
) AS seed
WHERE EXISTS (SELECT 1 FROM profiles WHERE uid = 'system_admin');
