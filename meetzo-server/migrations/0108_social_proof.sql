-- Social Proof & Verification System Tables
CREATE TABLE IF NOT EXISTS verification_badges (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('photo', 'video', 'phone', 'email', 'social', 'background', 'income', 'education', 'employment')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected', 'expired')),
    provider TEXT NOT NULL,
    provider_reference TEXT,
    metadata TEXT NOT NULL DEFAULT '{}',
    verified_at TEXT,
    expires_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_verification_badges_user ON verification_badges(user_id);
CREATE INDEX IF NOT EXISTS idx_verification_badges_type ON verification_badges(type);
CREATE INDEX IF NOT EXISTS idx_verification_badges_status ON verification_badges(status);

CREATE TABLE IF NOT EXISTS verification_requests (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('photo', 'video', 'phone', 'email', 'social', 'background', 'income', 'education', 'employment')),
    provider TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_review', 'approved', 'rejected', 'expired')),
    submitted_data TEXT NOT NULL DEFAULT '{}',
    review_notes TEXT,
    reviewed_by TEXT,
    reviewed_at TEXT,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_verification_requests_user ON verification_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_verification_requests_status ON verification_requests(status);

CREATE TABLE IF NOT EXISTS social_links (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    platform TEXT NOT NULL CHECK (platform IN ('instagram', 'linkedin', 'twitter', 'github', 'facebook', 'tiktok', 'youtube', 'website', 'other')),
    username TEXT NOT NULL,
    url TEXT NOT NULL,
    verified INTEGER NOT NULL DEFAULT 0,
    verification_method TEXT CHECK (verification_method IN ('oauth', 'manual', 'dns', 'meta_tag')),
    verified_at TEXT,
    display_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_social_links_user ON social_links(user_id);
CREATE INDEX IF NOT EXISTS idx_social_links_platform ON social_links(platform);
CREATE UNIQUE INDEX IF NOT EXISTS idx_social_links_user_platform_username ON social_links(user_id, platform, username);

CREATE TABLE IF NOT EXISTS trust_scores (
    user_id TEXT PRIMARY KEY,
    overall_score INTEGER NOT NULL DEFAULT 0,
    breakdown TEXT NOT NULL DEFAULT '{}',
    tier TEXT NOT NULL DEFAULT 'new' CHECK (tier IN ('new', 'building', 'established', 'trusted', 'verified')),
    last_calculated TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_trust_scores_score ON trust_scores(overall_score);

CREATE TABLE IF NOT EXISTS endorsements (
    id TEXT PRIMARY KEY,
    from_user_id TEXT NOT NULL,
    to_user_id TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('vouch', 'date_feedback', 'character', 'professional', 'fun', 'respectful', 'communicative')),
    message TEXT,
    is_public INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'withdrawn', 'flagged')),
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_endorsements_from ON endorsements(from_user_id);
CREATE INDEX IF NOT EXISTS idx_endorsements_to ON endorsements(to_user_id);
CREATE INDEX IF NOT EXISTS idx_endorsements_status ON endorsements(status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_endorsements_unique ON endorsements(from_user_id, to_user_id, type);
