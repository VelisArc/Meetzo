-- Virtual Gifts System - Enhanced social expression features
-- Provides gifting mechanics, collection tracking, and premium rewards

CREATE TABLE IF NOT EXISTS virtual_gifts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    icon TEXT,
    rarity TEXT DEFAULT 'common',
    price INTEGER DEFAULT 0,
    currency TEXT DEFAULT 'coins',
    category TEXT DEFAULT 'general',
    active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_gifts_category ON virtual_gifts(category);
CREATE INDEX IF NOT EXISTS idx_gifts_rarity ON virtual_gifts(rarity);
CREATE INDEX IF NOT EXISTS idx_gifts_active ON virtual_gifts(active);

CREATE TABLE IF NOT EXISTS gift_inventories (
    uid TEXT NOT NULL,
    gift_id TEXT NOT NULL,
    quantity INTEGER DEFAULT 0,
    acquired_at TEXT DEFAULT (datetime('now')),
    PRIMARY KEY (uid, gift_id)
);

CREATE INDEX IF NOT EXISTS idx_inventory_uid ON gift_inventories(uid);
CREATE INDEX IF NOT EXISTS idx_inventory_gift ON gift_inventories(gift_id);

CREATE TABLE IF NOT EXISTS sent_gifts (
    id TEXT PRIMARY KEY,
    from_uid TEXT NOT NULL,
    to_uid TEXT NOT NULL,
    match_id TEXT,
    gift_id TEXT NOT NULL,
    message TEXT,
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sent_from ON sent_gifts(from_uid);
CREATE INDEX IF NOT EXISTS idx_sent_to ON sent_gifts(to_uid);
CREATE INDEX IF NOT EXISTS idx_sent_match ON sent_gifts(match_id);

-- Gift transactions log
CREATE TABLE IF NOT EXISTS gift_transactions (
    id TEXT PRIMARY KEY,
    sender_uid TEXT NOT NULL,
    recipient_uid TEXT NOT NULL,
    gift_id TEXT NOT NULL,
    match_id TEXT,
    credits_spent INTEGER DEFAULT 0,
    sent_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_gift_trans_sender ON gift_transactions(sender_uid);
CREATE INDEX IF NOT EXISTS idx_gift_trans_recipient ON gift_transactions(recipient_uid);
CREATE INDEX IF NOT EXISTS idx_gift_trans_gift ON gift_transactions(gift_id);
CREATE INDEX IF NOT EXISTS idx_gift_trans_match ON gift_transactions(match_id);

-- Insert default virtual gifts
INSERT OR IGNORE INTO virtual_gifts (id, name, description, icon, rarity, price, currency, category, active) VALUES
('gift_heart', 'Sending Heart', 'A simple heart to show you care', '💖', 'common', 1, 'coins', 'romance', 1),
('gift_rose', 'Red Rose', 'Classic symbol of love', '🌹', 'uncommon', 5, 'coins', 'romance', 1),
('gift_star', 'Shooting Star', 'Make a wish together', '⭐', 'uncommon', 10, 'coins', 'celebration', 1),
('gift_moon', 'Crescent Moon', 'For the night owls', '🌙', 'rare', 25, 'coins', 'romance', 1),
('gift_firework', 'Fireworks', 'Celebrate a special moment', '🎆', 'rare', 40, 'coins', 'celebration', 1),
('gift_kiss', 'Gentle Kiss', 'A sweet gesture', '💋', 'epic', 75, 'coins', 'romance', 1),
('gift_diamond', 'Diamond', 'Show your sparkle', '💎', 'epic', 120, 'coins', 'luxury', 1),
('gift_hearts', 'Heart Box', 'Multiple hearts for multiple feelings', '💕💕💕', 'legendary', 200, 'gems', 'romance', 1),
('gift_cake', 'Birthday Cake', 'Celebrate together', '🎂', 'common', 15, 'coins', 'celebration', 1),
('gift_champagne', 'Champagne', 'Pour a little celebratory toast', '🍾', 'rare', 50, 'coins', 'celebration', 1);

-- Insert default mentor profiles for community members
INSERT OR IGNORE INTO mentor_profiles (uid, specialties, expertise_tags, rating, reviews, active, active_tags) VALUES
('system_mentor_dating', '["Dating Advice", "Conversation Skills", "Profile Optimization"]', '["dating", "conversation", "profile"]', 4.9, 1200, 1, 1),
('system_mentor_career', '["Career Guidance", "Networking", "Professional Development"]', '["career", "networking"]', 4.8, 850, 1, 1),
('system_mentor_wellness', '["Wellness", "Mental Health", "Self Improvement"]', '["wellness", "health", "improvement"]', 4.7, 650, 1, 1);