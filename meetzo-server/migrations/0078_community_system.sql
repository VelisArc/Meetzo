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
    community_id TEXT NOT NULL,
    author_uid TEXT NOT NULL,
    content TEXT NOT NULL,
    likes INTEGER NOT NULL DEFAULT 0,
    replies INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    is_highlighted INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT,
    FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE,
    FOREIGN KEY (author_uid) REFERENCES profiles(uid) ON DELETE CASCADE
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

-- Insert default communities for interest-based groups
INSERT OR IGNORE INTO communities (id, name, description, category, is_moderated, created_at, created_by) VALUES
    ('travel_001', 'Adventure Seekers', 'Share your travel stories, tips, and dream destinations with fellow explorers.', 'Travel', 1, '2024-01-15', 'system_admin'),
    ('photos_001', 'Candid Moments', 'A sanctuary for nature photographers and candid moment chasers.', 'Photography', 1, '2024-02-03', 'system_admin'),
    ('music_001', 'Soundtrack of Life', 'From indie gems to classical symphonies, share the music that defines you.', 'Music', 0, '2024-01-28', 'system_admin'),
    ('gaming_001', 'Level Up Community', 'For gamers who love to discuss, share, and connect over their passion.', 'Gaming', 1, '2024-03-12', 'system_admin'),
    ('food_001', 'Flavor Explorers', 'Discover new cuisines, recipes, and restaurants with fellow food enthusiasts.', 'Food', 0, '2024-02-20', 'system_admin'),
    ('books_001', 'Literary Lounge', 'Discuss books, authors, and literary adventures with fellow readers.', 'Books', 0, '2024-02-10', 'system_admin'),
    ('fitness_001', 'Fit & Fabulous', 'Share your fitness journey, ask for advice, and stay motivated.', 'Fitness', 0, '2024-02-15', 'system_admin'),
    ('arts_001', 'Creative Canvas', 'Showcase your art, get inspired, and connect with creative souls.', 'Arts', 0, '2024-02-25', 'system_admin');