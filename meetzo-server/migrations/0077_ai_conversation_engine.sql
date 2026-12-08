-- AI Conversation Engine - Advanced Conversation Features
-- Provides AI-powered conversation starters, suggestions, and moderation

-- AI Conversation Suggestions Table
CREATE TABLE IF NOT EXISTS ai_conversation_suggestions (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    match_id TEXT NOT NULL,
    sender_uid TEXT NOT NULL,
    recipient_uid TEXT NOT NULL,
    prompt TEXT NOT NULL,
    suggested_reply TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'general',
    confidence REAL NOT NULL DEFAULT 0.5,
    used INTEGER NOT NULL DEFAULT 0,
    used_at TEXT,
    accepted INTEGER DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
    FOREIGN KEY (sender_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (recipient_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- Conversation Templates Table
CREATE TABLE IF NOT EXISTS conversation_templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL,
    template TEXT NOT NULL,
    context TEXT NOT NULL,
    usage_count INTEGER NOT NULL DEFAULT 0,
    success_rate REAL NOT NULL DEFAULT 0.0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Insert default templates
INSERT OR IGNORE INTO conversation_templates (category, template, context, usage_count, success_rate) VALUES
    ('icebreaker', 'I noticed we have similar interests in {interest}. What got you into that?', 'first_message', 0, 0),
    ('icebreaker', 'Your profile caught my eye because of {prompt}. I have a similar story...', 'introduction', 0, 0),
    ('icebreaker', 'If you could travel anywhere tomorrow, where would you go?', 'break_the_ice', 0, 0),
    ('deep_talk', 'What''s something you''re passionate about that most people don''t know?', 'connection_building', 0, 0),
    ('deep_talk', 'If you had a superpower for a day, what would you choose and why?', 'getting_closer', 0, 0),
    ('deep_talk', 'What''s the best advice you''ve ever received?', 'emotional_depth', 0, 0),
    ('fun', 'What''s your go-to karaoke song?', 'light_conversation', 0, 0),
    ('fun', 'If you could only eat one cuisine for the rest of your life, what would it be?', 'playing_around', 0, 0),
    ('fun', 'What''s the weirdest food you''ve ever tried?', 'fun_moment', 0, 0);

-- Premium Features Configuration Table
CREATE TABLE IF NOT EXISTS premium_features_config (
    feature_key TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    description TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    limit_value INTEGER NOT NULL DEFAULT 0,
    unit TEXT NOT NULL DEFAULT 'count',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Insert premium features
INSERT OR IGNORE INTO premium_features_config 
    (feature_key, display_name, description, enabled, limit_value, unit, sort_order) VALUES
    ('unlimited_likes', 'Unlimited Likes', 'Send unlimited likes without daily restrictions', 1, 0, 'likes', 1),
    ('advanced_filters', 'Advanced Filters', 'Filter by detailed preferences, habits, and interests', 1, 0, 'filters', 2),
    ('ai_suggestions', 'AI Conversation Starter', 'Get intelligent conversation suggestions during chats', 1, 0, 'suggestions', 3),
    ('read_receipts', 'Read Receipts', 'See when your messages are read', 1, 0, 'receipts', 4),
    ('profile_boost', 'Profile Boost', 'Get 3x more visibility in search results for 24 hours', 1, 10, 'boosts', 5),
    ('incognito_mode', 'Incognito Mode', 'Browse profiles anonymously', 0, 0, 'mode', 6),
    ('super_swipe', 'Super Swipe', 'Make your profile stand out with a premium swipe', 1, 5, 'swipes', 7);

-- AI Analytics Summary Table (for fast queries)
CREATE TABLE IF NOT EXISTS ai_analytics_summary (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day_date TEXT NOT NULL UNIQUE,
    total_suggestions INTEGER NOT NULL DEFAULT 0,
    used_suggestions INTEGER NOT NULL DEFAULT 0,
    avg_confidence REAL NOT NULL DEFAULT 0.5,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Create indexes for better performance
CREATE INDEX IF NOT EXISTS idx_ai_suggestions_match ON ai_conversation_suggestions(match_id);
CREATE INDEX IF NOT EXISTS idx_ai_suggestions_sender ON ai_conversation_suggestions(sender_uid);
CREATE INDEX IF NOT EXISTS idx_ai_suggestions_created ON ai_conversation_suggestions(created_at);
CREATE INDEX IF NOT EXISTS idx_ai_suggestions_used ON ai_conversation_suggestions(used, used_at);
CREATE INDEX IF NOT EXISTS idx_ai_templates_category ON conversation_templates(category);
CREATE INDEX IF NOT EXISTS idx_ai_analytics_date ON ai_analytics_summary(day_date);
