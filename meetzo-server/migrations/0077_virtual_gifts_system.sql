-- Virtual gifts and mentoring support. The gift catalog itself was introduced
-- by migration 0046 with a different, already-used schema; extend that table
-- additively instead of creating a second incompatible shape.

ALTER TABLE virtual_gifts ADD COLUMN image_url TEXT;
ALTER TABLE virtual_gifts ADD COLUMN trade_value_coins INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_gifts_category ON virtual_gifts(category);
CREATE INDEX IF NOT EXISTS idx_gifts_rarity ON virtual_gifts(rarity);
CREATE INDEX IF NOT EXISTS idx_gifts_active ON virtual_gifts(is_active);

UPDATE virtual_gifts
SET image_url = COALESCE(image_url, thumbnail_url),
    trade_value_coins = CASE
      WHEN trade_value_coins > 0 THEN trade_value_coins
      ELSE MAX(1, CAST(coin_price / 2 AS INTEGER))
    END;

CREATE TABLE IF NOT EXISTS gift_inventories (
    uid TEXT NOT NULL,
    gift_id TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 0,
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

-- This is the transaction shape consumed by the current gifting API.
CREATE TABLE IF NOT EXISTS gift_transactions (
    id TEXT PRIMARY KEY,
    sender_uid TEXT NOT NULL,
    recipient_uid TEXT NOT NULL,
    gift_id TEXT NOT NULL,
    match_id TEXT,
    credits_spent INTEGER NOT NULL DEFAULT 0,
    sent_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_gift_trans_sender ON gift_transactions(sender_uid);
CREATE INDEX IF NOT EXISTS idx_gift_trans_recipient ON gift_transactions(recipient_uid);
CREATE INDEX IF NOT EXISTS idx_gift_trans_gift ON gift_transactions(gift_id);
CREATE INDEX IF NOT EXISTS idx_gift_trans_match ON gift_transactions(match_id);

-- Seed only values accepted by the canonical catalog's CHECK constraints.
INSERT OR IGNORE INTO virtual_gifts
  (id, name, description, emoji, animation_url, thumbnail_url, image_url,
   coin_price, trade_value_coins, category, rarity, is_active, is_seasonal, created_at)
VALUES
  ('gift_heart', 'Sending Heart', 'A simple heart to show you care', '💖', '', '', '', 1, 1, 'romantic', 'common', 1, 0, datetime('now')),
  ('gift_rose', 'Red Rose', 'Classic symbol of love', '🌹', '', '', '', 5, 2, 'romantic', 'rare', 1, 0, datetime('now')),
  ('gift_star', 'Shooting Star', 'Make a wish together', '⭐', '', '', '', 10, 5, 'celebration', 'rare', 1, 0, datetime('now')),
  ('gift_moon', 'Crescent Moon', 'For the night owls', '🌙', '', '', '', 25, 12, 'romantic', 'rare', 1, 0, datetime('now')),
  ('gift_firework', 'Fireworks', 'Celebrate a special moment', '🎆', '', '', '', 40, 20, 'celebration', 'epic', 1, 0, datetime('now')),
  ('gift_kiss', 'Gentle Kiss', 'A sweet gesture', '💋', '', '', '', 75, 37, 'romantic', 'epic', 1, 0, datetime('now')),
  ('gift_diamond', 'Diamond', 'Show your sparkle', '💎', '', '', '', 120, 60, 'premium', 'epic', 1, 0, datetime('now')),
  ('gift_hearts', 'Heart Box', 'Multiple hearts for multiple feelings', '💕💕💕', '', '', '', 200, 100, 'romantic', 'legendary', 1, 0, datetime('now')),
  ('gift_cake', 'Birthday Cake', 'Celebrate together', '🎂', '', '', '', 15, 7, 'celebration', 'common', 1, 0, datetime('now')),
  ('gift_champagne', 'Champagne', 'Pour a little celebratory toast', '🍾', '', '', '', 50, 25, 'celebration', 'rare', 1, 0, datetime('now'));

CREATE TABLE IF NOT EXISTS mentor_profiles (
    uid TEXT PRIMARY KEY,
    specialties TEXT NOT NULL DEFAULT '[]',
    expertise_tags TEXT NOT NULL DEFAULT '[]',
    rating REAL NOT NULL DEFAULT 0,
    reviews INTEGER NOT NULL DEFAULT 0,
    available INTEGER NOT NULL DEFAULT 0,
    response_time_hours INTEGER NOT NULL DEFAULT 24,
    hourly_rate REAL,
    languages TEXT NOT NULL DEFAULT '[]',
    certifications TEXT NOT NULL DEFAULT '[]',
    bio TEXT,
    active INTEGER NOT NULL DEFAULT 0,
    active_tags INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_mentor_profiles_discovery
  ON mentor_profiles(active, available, rating DESC);

CREATE TABLE IF NOT EXISTS mentorship_requests (
    id TEXT PRIMARY KEY,
    mentor_uid TEXT NOT NULL,
    mentee_uid TEXT NOT NULL,
    match_id TEXT,
    goals TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'active', 'completed', 'closed')),
    start_date TEXT,
    end_date TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (mentor_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    FOREIGN KEY (mentee_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_mentorship_mentor_status
  ON mentorship_requests(mentor_uid, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mentorship_mentee_status
  ON mentorship_requests(mentee_uid, status, created_at DESC);
