-- Virtual Economy System
-- Currencies, transactions, items, inventory, gifts, subscriptions, rewards

-- Virtual Currencies
CREATE TABLE IF NOT EXISTS virtual_currencies (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,           -- e.g., 'COINS', 'GEMS', 'HEARTS', 'STARS', 'TOKENS'
  name TEXT NOT NULL,                   -- Display name
  symbol TEXT NOT NULL,                 -- Display symbol (💰, 💎, ❤️, ⭐, 🎫)
  description TEXT NOT NULL DEFAULT '',
  decimals INTEGER NOT NULL DEFAULT 0,  -- 0 for whole units, 2 for cents-like
  type TEXT NOT NULL CHECK(type IN ('earned','purchased','premium','event','social','loyalty')),
  convertible INTEGER NOT NULL DEFAULT 0 CHECK(convertible IN (0,1)),
  transferable INTEGER NOT NULL DEFAULT 0 CHECK(transferable IN (0,1)),
  max_balance INTEGER,                  -- Optional cap
  daily_earn_limit INTEGER,             -- Daily earning cap
  icon_url TEXT,
  color TEXT,                           -- Theme color (hex)
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- User Currency Balances
CREATE TABLE IF NOT EXISTS user_currency_balances (
  uid TEXT NOT NULL,
  currency_id TEXT NOT NULL,
  balance INTEGER NOT NULL DEFAULT 0,           -- Stored in smallest unit
  lifetime_earned INTEGER NOT NULL DEFAULT 0,
  lifetime_spent INTEGER NOT NULL DEFAULT 0,
  last_updated TEXT NOT NULL,
  PRIMARY KEY (uid, currency_id)
);
CREATE INDEX IF NOT EXISTS idx_user_currency_balances_uid ON user_currency_balances(uid);

-- Currency Transactions (append-only ledger)
CREATE TABLE IF NOT EXISTS currency_transactions (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  currency_id TEXT NOT NULL,
  amount INTEGER NOT NULL,              -- Positive for credit, negative for debit
  type TEXT NOT NULL CHECK(type IN ('earn','spend','transfer_in','transfer_out','gift','refund','bonus','purchase','conversion','reward','subscription','event','admin')),
  status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('pending','completed','failed','reversed','cancelled')),
  reference_id TEXT,                    -- Reference to purchase, gift, event, etc.
  reference_type TEXT,                  -- 'purchase' | 'gift' | 'marketplace' | 'event' | 'subscription' | 'admin' | 'conversion' | 'referral'
  description TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}',  -- JSON
  balance_before INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  related_uid TEXT,                     -- For transfers/gifts
  idempotency_key TEXT UNIQUE,          -- For safe retries
  created_at TEXT NOT NULL,
  completed_at TEXT,
  reversed_at TEXT,
  reversed_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_currency_transactions_uid ON currency_transactions(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_currency_transactions_currency ON currency_transactions(currency_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_currency_transactions_reference ON currency_transactions(reference_id, reference_type);
CREATE INDEX IF NOT EXISTS idx_currency_transactions_idempotency ON currency_transactions(idempotency_key);

-- Currency Conversions
CREATE TABLE IF NOT EXISTS currency_conversions (
  id TEXT PRIMARY KEY,
  from_currency_id TEXT NOT NULL,
  to_currency_id TEXT NOT NULL,
  rate REAL NOT NULL,                   -- 1 from = rate to
  min_amount INTEGER NOT NULL DEFAULT 1,
  max_amount INTEGER,
  fee_percent REAL NOT NULL DEFAULT 0,
  fee_flat INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(from_currency_id, to_currency_id)
);
CREATE INDEX IF NOT EXISTS idx_currency_conversions_active ON currency_conversions(is_active);

-- Virtual Items (Shop Catalog)
CREATE TABLE IF NOT EXISTS virtual_items (
  id TEXT PRIMARY KEY,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL CHECK(category IN ('gift','badge','theme','effect','boost','consumable','collectible','subscription','service')),
  subcategory TEXT,
  currency_id TEXT NOT NULL,
  price INTEGER NOT NULL,               -- In smallest currency unit
  original_price INTEGER,               -- For discounts
  sale_ends_at TEXT,
  inventory INTEGER NOT NULL DEFAULT -1, -- -1 for unlimited
  max_per_user INTEGER,                 -- Purchase limit per user
  metadata TEXT NOT NULL DEFAULT '{}',  -- JSON VirtualItemMetadata
  requirements TEXT,                    -- JSON array of ItemRequirement
  tags TEXT NOT NULL DEFAULT '',        -- Comma-separated
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  is_limited INTEGER NOT NULL DEFAULT 0 CHECK(is_limited IN (0,1)),
  limited_quantity INTEGER,
  limited_sold INTEGER NOT NULL DEFAULT 0,
  display_order INTEGER NOT NULL DEFAULT 0,
  icon_url TEXT,
  preview_url TEXT,                     -- Animation/video preview
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_virtual_items_category ON virtual_items(category, is_active, display_order);
CREATE INDEX IF NOT EXISTS idx_virtual_items_currency ON virtual_items(currency_id, is_active);
CREATE INDEX IF NOT EXISTS idx_virtual_items_limited ON virtual_items(is_limited, is_active);

-- User Inventory
CREATE TABLE IF NOT EXISTS user_inventory (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  item_id TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  acquired_at TEXT NOT NULL,
  acquired_via TEXT NOT NULL CHECK(acquired_via IN ('purchase','gift','reward','event','crafting','admin')),
  reference_id TEXT,                    -- Purchase txn, gift txn, etc.
  metadata TEXT NOT NULL DEFAULT '{}',  -- JSON
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  expires_at TEXT,                      -- For consumables/boosts
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_user_inventory_uid ON user_inventory(uid, is_active, acquired_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_inventory_item ON user_inventory(item_id, is_active);
CREATE INDEX IF NOT EXISTS idx_user_inventory_expires ON user_inventory(expires_at) WHERE expires_at IS NOT NULL;

-- Gift Transactions
CREATE TABLE IF NOT EXISTS gift_transactions (
  id TEXT PRIMARY KEY,
  from_uid TEXT NOT NULL,
  to_uid TEXT NOT NULL,
  item_id TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  currency_id TEXT NOT NULL,
  price_paid INTEGER NOT NULL DEFAULT 0, -- 0 if free gift
  message TEXT,
  is_anonymous INTEGER NOT NULL DEFAULT 0 CHECK(is_anonymous IN (0,1)),
  animation_played INTEGER NOT NULL DEFAULT 0 CHECK(animation_played IN (0,1)),
  status TEXT NOT NULL DEFAULT 'sent' CHECK(status IN ('sent','delivered','opened','expired','refunded')),
  sent_at TEXT NOT NULL,
  delivered_at TEXT,
  opened_at TEXT,
  expired_at TEXT
);

-- Subscription Tiers
CREATE TABLE IF NOT EXISTS subscription_tiers (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,            -- e.g., 'FREE', 'PREMIUM', 'VIP', 'ELITE'
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_monthly INTEGER NOT NULL,       -- In base currency (USD cents)
  price_yearly INTEGER,
  currency_allowances TEXT NOT NULL DEFAULT '[]', -- JSON array of CurrencyAllowance
  features TEXT NOT NULL DEFAULT '[]',  -- JSON array of feature strings
  limits TEXT NOT NULL DEFAULT '{}',    -- JSON SubscriptionLimits
  badge_icon TEXT,
  badge_color TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- User Subscriptions
CREATE TABLE IF NOT EXISTS user_subscriptions (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  tier_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('active','cancelled','expired','past_due','trial','grace_period')),
  billing_cycle TEXT NOT NULL CHECK(billing_cycle IN ('monthly','yearly')),
  current_period_start TEXT NOT NULL,
  current_period_end TEXT NOT NULL,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0 CHECK(cancel_at_period_end IN (0,1)),
  cancelled_at TEXT,
  trial_ends_at TEXT,
  payment_method_id TEXT,
  external_subscription_id TEXT,        -- Stripe, RevenueCat, etc.
  metadata TEXT NOT NULL DEFAULT '{}',  -- JSON
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_subscriptions_tier ON user_subscriptions(tier_id, status);

-- Reward Campaigns
CREATE TABLE IF NOT EXISTS reward_campaigns (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL CHECK(type IN ('login_streak','daily_login','first_purchase','referral','milestone','event','achievement','social_share','profile_complete','match_made','message_sent','custom')),
  trigger TEXT NOT NULL,                -- JSON RewardTrigger
  rewards TEXT NOT NULL DEFAULT '[]',   -- JSON array of RewardItem
  conditions TEXT NOT NULL DEFAULT '[]', -- JSON array of RewardCondition
  start_date TEXT NOT NULL,
  end_date TEXT,
  max_redemptions INTEGER,
  max_per_user INTEGER,
  current_redemptions INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reward_campaigns_active ON reward_campaigns(is_active, start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_reward_campaigns_trigger ON reward_campaigns(json_extract(trigger, '$.event'), is_active);

-- User Reward Redemptions
CREATE TABLE IF NOT EXISTS user_reward_redemptions (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  rewards_granted TEXT NOT NULL DEFAULT '[]', -- JSON array of RewardItem
  triggered_by TEXT NOT NULL,           -- Event that triggered it
  metadata TEXT NOT NULL DEFAULT '{}',  -- JSON
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_reward_redemptions_uid ON user_reward_redemptions(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_reward_redemptions_campaign ON user_reward_redemptions(campaign_id, created_at);

-- Insert default currency conversions
INSERT OR IGNORE INTO currency_conversions (id, from_currency_id, to_currency_id, rate, min_amount, max_amount, fee_percent, fee_flat, is_active, created_at, updated_at) VALUES
('conv_gems_coins', 'curr_gems', 'curr_coins', 100, 1, 1000, 5, 0, 1, datetime('now'), datetime('now')),
('conv_tokens_coins', 'curr_tokens', 'curr_coins', 10, 10, 10000, 2, 0, 1, datetime('now'), datetime('now')),
('conv_stars_coins', 'curr_stars', 'curr_coins', 50, 1, 500, 3, 0, 1, datetime('now'), datetime('now'));

-- Insert sample virtual items
INSERT OR IGNORE INTO virtual_items (id, sku, name, description, category, subcategory, currency_id, price, inventory, max_per_user, metadata, requirements, tags, is_active, is_limited, display_order, icon_url, preview_url, created_at, updated_at) VALUES
-- Gifts
('item_rose', 'gift_rose', 'Red Rose', 'A classic romantic gesture', 'gift', 'flower', 'curr_gems', 50, -1, null, '{"animationType":"particles","animationDuration":3000,"soundEffect":"rose","messageTemplate":"{sender} sent you a rose! 🌹"}', null, 'romantic,classic', 1, 0, 1, null, null, datetime('now'), datetime('now')),
('item_chocolate', 'gift_chocolate', 'Chocolate Box', 'Sweet treat for your match', 'gift', 'food', 'curr_gems', 30, -1, null, '{"animationType":"hearts","animationDuration":2500,"soundEffect":"chocolate","messageTemplate":"{sender} sent you chocolates! 🍫"}', null, 'sweet,caring', 1, 0, 2, null, null, datetime('now'), datetime('now')),
('item_teddy', 'gift_teddy', 'Teddy Bear', 'Cuddly companion', 'gift', 'plush', 'curr_gems', 80, -1, null, '{"animationType":"confetti","animationDuration":3000,"soundEffect":"teddy","messageTemplate":"{sender} sent you a teddy bear! 🧸"}', null, 'cute,comfort', 1, 0, 3, null, null, datetime('now'), datetime('now')),
('item_coffee', 'gift_coffee', 'Coffee Date', 'Virtual coffee invitation', 'gift', 'drink', 'curr_coins', 100, -1, null, '{"animationType":"particles","animationDuration":2000,"soundEffect":"coffee","messageTemplate":"{sender} invited you for coffee! ☕"}', null, 'casual,date', 1, 0, 4, null, null, datetime('now'), datetime('now')),
('item_fireworks', 'gift_fireworks', 'Fireworks', 'Spectacular celebration', 'gift', 'effect', 'curr_gems', 200, -1, null, '{"animationType":"fireworks","animationDuration":5000,"soundEffect":"fireworks","messageTemplate":"{sender} sent fireworks! 🎆"}', null, 'celebration,grand', 1, 0, 5, null, null, datetime('now'), datetime('now')),

-- Badges
('badge_verified', 'badge_verified', 'Verified Member', 'Identity verified badge', 'badge', 'verification', 'curr_gems', 0, -1, 1, '{"badgeIcon":"shield-check","badgeColor":"#00FFFF","badgeRarity":"rare"}', '[{"type":"verified","value":true,"operator":"=="}]', 'verification,trust', 1, 0, 10, null, null, datetime('now'), datetime('now')),
('badge_early', 'badge_early_adopter', 'Early Adopter', 'Joined during beta', 'badge', 'loyalty', 'curr_tokens', 0, -1, 1, '{"badgeIcon":"star","badgeColor":"#FFD700","badgeRarity":"epic"}', '[{"type":"achievement","value":"early_adopter","operator":"=="}]', 'loyalty,exclusive', 1, 1, 11, null, null, datetime('now'), datetime('now')),

-- Boosts
('boost_visibility', 'boost_visibility', 'Profile Spotlight', '30min top placement in discovery', 'boost', 'visibility', 'curr_gems', 100, -1, null, '{"boostType":"visibility","boostDuration":30,"boostMultiplier":5}', null, 'boost,visibility', 1, 0, 20, null, null, datetime('now'), datetime('now')),
('boost_matches', 'boost_matches', 'Match Magnet', '2x match rate for 1 hour', 'boost', 'matches', 'curr_gems', 150, -1, null, '{"boostType":"matches","boostDuration":60,"boostMultiplier":2}', null, 'boost,matches', 1, 0, 21, null, null, datetime('now'), datetime('now')),

-- Consumables
('consumable_rewind', 'consumable_rewind', 'Rewind Token', 'Undo your last pass', 'consumable', 'rewind', 'curr_coins', 500, -1, null, '{"consumableEffect":{"type":"rewind","count":1}}', null, 'utility,rewind', 1, 0, 30, null, null, datetime('now'), datetime('now')),
('consumable_incognito', 'consumable_incognito', 'Incognito Hour', 'Browse invisibly for 1 hour', 'consumable', 'privacy', 'curr_gems', 80, -1, null, '{"consumableEffect":{"type":"incognito","durationMinutes":60}}', null, 'privacy,utility', 1, 0, 31, null, null, datetime('now'), datetime('now')),

-- Themes
('theme_dark', 'theme_dark', 'Midnight Theme', 'Dark elegance for your profile', 'theme', 'profile', 'curr_gems', 300, -1, 1, '{"themeCss":"@import url(https://meetzo.online/themes/midnight.css);","themePreviewImages":["https://meetzo.online/themes/midnight/preview1.jpg"]}', null, 'theme,customization', 1, 0, 40, null, null, datetime('now'), datetime('now')),
('theme_rose', 'theme_rose', 'Rose Gold Theme', 'Elegant rose gold accents', 'theme', 'profile', 'curr_gems', 300, -1, 1, '{"themeCss":"@import url(https://meetzo.online/themes/rosegold.css);","themePreviewImages":["https://meetzo.online/themes/rosegold/preview1.jpg"]}', null, 'theme,customization', 1, 0, 41, null, null, datetime('now'), datetime('now'));
