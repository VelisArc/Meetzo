-- Gifts Catalog and Analytics Infrastructure
-- Virtual gifts, activity logging, and analytics tables

-- Remove the references to non-existent gift_catalog from previous migration
-- and recreate properly

-- Gift Catalog - Core virtual gifts
CREATE TABLE IF NOT EXISTS gift_catalog (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  icon TEXT,
  category TEXT,
  rarity TEXT,
  price INTEGER NOT NULL,
  is_premium INTEGER DEFAULT 0,
  animation TEXT,
  sound TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

-- Insert standard gifts
INSERT OR IGNORE INTO gift_catalog (id, name, description, icon, category, rarity, price, animation, sound) VALUES
('gift_heart_explosion', 'Heart Explosion', 'A burst of animated hearts to celebrate a special moment', '💥❤️', 'celebration', 'epic', 50, 'heart_explosion', 'pop_hearts'),
('gift_party_hat', 'Party Hat', 'A festive party hat to celebrate any occasion', '🎉', 'celebration', 'common', 15, NULL, NULL),
('gift_confetti', 'Confetti', 'Colorful confetti shower for happy moments', '🎊', 'celebration', 'uncommon', 25, 'confetti_shower', NULL),
('gift_rose', 'Garden of Roses', 'A beautiful garden of roses for your special someone', '🌹🌹🌹', 'romantic', 'rare', 75, 'rose_bloom', 'gentle_chime'),
('gift_cupid_arrow', 'Cupid Arrow', 'A magical arrow to spark love between two hearts', '🏹', 'romantic', 'uncommon', 45, 'arrow_fly', NULL),
('gift_coffee', 'Virtual Coffee', 'A steaming cup of coffee to brighten their day', '☕', 'thoughtful', 'common', 10, NULL, NULL),
('gift_book', 'Book Recommendation', 'A classic novel recommendation for literary souls', '📚', 'thoughtful', 'uncommon', 30, NULL, NULL),
('gift_pizza', 'Pizza Party', 'An endless pizza party for food lovers', '🍕🍕', 'humorous', 'uncommon', 35, NULL, NULL),
('gift_ghost', 'Friendly Ghost', 'A playful ghost saying hello', '👻', 'humorous', 'common', 20, NULL, NULL),
('gift_diamond', 'Diamond', 'A legendary diamond for the most special moments', '💎💎💎', 'special', 'legendary', 100, 'diamond_shine', 'special_tone'),
('gift_trophy', 'Golden Trophy', 'Award them the title of Best Match', '🏆', 'special', 'epic', 80, 'trophy_glow', NULL),
('gift_champagne', 'Champagne Toast', 'Celebrate with premium champagne bubbles', '🍾', 'celebration', 'epic', 120, 'champagne_pop', NULL),
('gift_sunrise', 'Sunrise Moment', 'A beautiful sunrise to start their day', '🌅', 'thoughtful', 'rare', 90, 'sunrise_dawn', NULL),
('gift_doves', 'Doves Flying', 'Peaceful doves flying together for romantic moments', '🕊️🕊️', 'romantic', 'rare', 60, 'doves_flying', NULL),
('gift_stars', 'Starlight', 'A constellation of stars in their honor', '⭐⭐⭐', 'thoughtful', 'uncommon', 40, 'stars_twinkle', NULL),
('gift_heart_handshake', 'Heart Handshake', 'A symbolic heart handshake for connections', '🤝❤️', 'celebration', 'uncommon', 45, NULL, NULL),
('gift_smile', 'Big Smile', 'A cheerful grin to brighten someone's day', '😄', 'humorous', 'common', 15, NULL, NULL),
('gift_thumbs_up', 'Thumbs Up', 'Show appreciation with this classic', '👍', 'thoughtful', 'common', 5, NULL, NULL),
('gift_1up', 'Extra Life', 'A digital extra life for good luck', '🍀', 'special', 'uncommon', 60, NULL, NULL);

-- User gift inventory
CREATE TABLE IF NOT EXISTS gift_inventory (
  uid TEXT NOT NULL,
  gift_id TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 0,
  purchased_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (uid, gift_id),
  FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE,
  FOREIGN KEY (gift_id) REFERENCES gift_catalog(id) ON DELETE CASCADE
);

-- Gift transactions log
CREATE TABLE IF NOT EXISTS gift_transactions (
  id TEXT PRIMARY KEY,
  from_uid TEXT NOT NULL,
  to_uid TEXT NOT NULL,
  gift_id TEXT NOT NULL,
  gift_name TEXT NOT NULL,
  match_id TEXT NOT NULL,
  message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  status TEXT NOT NULL DEFAULT 'sent',
  FOREIGN KEY (from_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
  FOREIGN KEY (to_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
  FOREIGN KEY (gift_id) REFERENCES gift_catalog(id) ON DELETE CASCADE,
  FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
);

-- User activity log for analytics
CREATE TABLE IF NOT EXISTS user_activity_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL,
  event_type TEXT NOT NULL,
  reference_id TEXT,
  metadata TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- User matching preferences (advanced matching config)
CREATE TABLE IF NOT EXISTS user_matching_preferences (
  uid TEXT PRIMARY KEY,
  algorithm_weights TEXT NOT NULL DEFAULT '{}',
  preferred_min_age INTEGER DEFAULT 18,
  preferred_max_age INTEGER DEFAULT 60,
  max_distance_km INTEGER DEFAULT 1200,
  show_verified_only INTEGER DEFAULT 0,
  show_online_first INTEGER DEFAULT 1,
  hide_recently_added INTEGER DEFAULT 0,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- Matching experiments framework
CREATE TABLE IF NOT EXISTS matching_experiments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  algorithm TEXT NOT NULL,
  experiment_type TEXT DEFAULT 'control',
  is_active INTEGER DEFAULT 0,
  config_json TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_matching_experiments (
  uid TEXT NOT NULL,
  experiment_id TEXT NOT NULL,
  participation_status TEXT NOT NULL DEFAULT 'pending',
  enrolled_at TEXT NOT NULL,
  completed_at TEXT,
  results_json TEXT,
  PRIMARY KEY (uid, experiment_id),
  FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE,
  FOREIGN KEY (experiment_id) REFERENCES matching_experiments(id) ON DELETE CASCADE
);

-- Date safety plans
CREATE TABLE IF NOT EXISTS date_safety_plans (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  public_place INTEGER DEFAULT 0,
  venue_url TEXT,
  emergency_contact TEXT,
  share_token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active',
  custom_safety_items TEXT DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS date_safety_saved_locations (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  venue_url TEXT,
  is_safe INTEGER DEFAULT 1,
  created_at TEXT NOT NULL,
  FOREIGN KEY (plan_id) REFERENCES date_safety_plans(id) ON DELETE CASCADE
);

-- Relationship health tracking
CREATE TABLE IF NOT EXISTS relationship_health (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL,
  partner_uid TEXT NOT NULL,
  health_score REAL NOT NULL,
  last_healthy_check TEXT,
  suggestions TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE,
  FOREIGN KEY (partner_uid) REFERENCES profiles(uid) ON DELETE CASCADE,
  UNIQUE(uid, partner_uid)
);

-- Wellness plans
CREATE TABLE IF NOT EXISTS user_wellness_plans (
  uid TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL,
  started_at TEXT NOT NULL,
  next_checkin_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  completed_items TEXT DEFAULT '[]',
  total_items INTEGER DEFAULT 0,
  FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_wellness_progress (
  plan_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  completed_items TEXT DEFAULT '[]',
  next_checkin_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (plan_id, uid),
  FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_gift_inventory_uid 
  ON gift_inventory(uid, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_gift_inventory_gift_id 
  ON gift_inventory(gift_id);

CREATE INDEX IF NOT EXISTS idx_gift_transactions_from_uid 
  ON gift_transactions(from_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gift_transactions_to_uid 
  ON gift_transactions(to_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gift_transactions_match_id 
  ON gift_transactions(match_id);
CREATE INDEX IF NOT EXISTS idx_gift_transactions_status 
  ON gift_transactions(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_activity_uid_created 
  ON user_activity_log(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_activity_type_created 
  ON user_activity_log(event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_activity_reference 
  ON user_activity_log(reference_id);

CREATE INDEX IF NOT EXISTS idx_user_matching_preferences_uid 
  ON user_matching_preferences(uid);

CREATE INDEX IF NOT EXISTS idx_matching_experiments_active 
  ON matching_experiments(is_active, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_matching_exp_uid 
  ON user_matching_experiments(uid);

CREATE INDEX IF NOT EXISTS idx_date_safety_plans_uid 
  ON date_safety_plans(uid, status);
CREATE INDEX IF NOT EXISTS idx_date_safety_plans_share 
  ON date_safety_plans(share_token);

CREATE INDEX IF NOT EXISTS idx_relationship_health_uid 
  ON relationship_health(uid);
CREATE INDEX IF NOT EXISTS idx_relationship_health_updated 
  ON relationship_health(updated_at DESC);

-- Add gift_credits column to profiles if not exists
-- SQLite doesn't support IF NOT EXISTS for columns, so we try and ignore errors
-- This is handled in the migration process