-- Meetzo Gamification System Expansion
-- Achievements, challenges, streaks, leaderboards, badges, rewards, virtual economy

-- Achievements System
CREATE TABLE IF NOT EXISTS achievements (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE, -- machine-readable key
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('profile', 'social', 'matching', 'chat', 'events', 'safety', 'premium', 'seasonal', 'special')),
  tier TEXT NOT NULL DEFAULT 'bronze' CHECK(tier IN ('bronze', 'silver', 'gold', 'platinum', 'diamond', 'legendary')),
  icon TEXT NOT NULL, -- emoji or icon identifier
  animation_url TEXT, -- for higher tiers
  criteria_json TEXT NOT NULL, -- {metric: "profile_views", threshold: 100, operator: ">="}
  reward_json TEXT NOT NULL DEFAULT '{}', -- {coins: 100, xp: 500, badge_id: "...", virtual_gift_id: "..."}
  xp_reward INTEGER NOT NULL DEFAULT 0,
  coin_reward INTEGER NOT NULL DEFAULT 0,
  is_hidden INTEGER NOT NULL DEFAULT 0 CHECK(is_hidden IN (0,1)), -- secret achievements
  is_seasonal INTEGER NOT NULL DEFAULT 0 CHECK(is_seasonal IN (0,1)),
  season_id TEXT,
  prerequisite_achievement_ids_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_achievements_category ON achievements(category, tier, is_hidden);

-- User Achievements (earned achievements)
CREATE TABLE IF NOT EXISTS user_achievements (
  uid TEXT NOT NULL,
  achievement_id TEXT NOT NULL,
  earned_at TEXT NOT NULL,
  progress_json TEXT NOT NULL DEFAULT '{}', -- current progress towards achievement
  notified INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(uid, achievement_id)
);
CREATE INDEX IF NOT EXISTS idx_user_achievements_uid ON user_achievements(uid, earned_at DESC);

-- Challenges (daily, weekly, monthly, seasonal)
CREATE TABLE IF NOT EXISTS challenges (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('daily', 'weekly', 'monthly', 'seasonal', 'one_time', 'streak')),
  category TEXT NOT NULL CHECK(category IN ('discovery', 'chat', 'profile', 'events', 'social', 'safety', 'premium')),
  criteria_json TEXT NOT NULL, -- {action: "swipe_right", count: 10, period: "day"}
  reward_json TEXT NOT NULL, -- {xp: 100, coins: 50, achievement_progress: {...}, virtual_gift: "..."}
  xp_reward INTEGER NOT NULL DEFAULT 0,
  coin_reward INTEGER NOT NULL DEFAULT 0,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  is_premium_only INTEGER NOT NULL DEFAULT 0 CHECK(is_premium_only IN (0,1)),
  max_completions INTEGER DEFAULT 1, -- for repeatable challenges
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_challenges_active ON challenges(is_active, type, starts_at, ends_at);
CREATE INDEX IF NOT EXISTS idx_challenges_category ON challenges(category, is_active);

-- User Challenge Progress
CREATE TABLE IF NOT EXISTS user_challenge_progress (
  uid TEXT NOT NULL,
  challenge_id TEXT NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0,
  completions INTEGER NOT NULL DEFAULT 0,
  last_completed_at TEXT,
  claimed_rewards_json TEXT NOT NULL DEFAULT '[]', -- array of claimed reward timestamps
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(uid, challenge_id)
);
CREATE INDEX IF NOT EXISTS idx_user_challenge_uid ON user_challenge_progress(uid, updated_at DESC);

-- Streaks (consecutive days of activity)
CREATE TABLE IF NOT EXISTS user_streaks (
  uid TEXT PRIMARY KEY,
  login_streak INTEGER NOT NULL DEFAULT 0,
  login_streak_best INTEGER NOT NULL DEFAULT 0,
  last_login_date TEXT, -- YYYY-MM-DD
  swipe_streak INTEGER NOT NULL DEFAULT 0,
  swipe_streak_best INTEGER NOT NULL DEFAULT 0,
  last_swipe_date TEXT,
  chat_streak INTEGER NOT NULL DEFAULT 0,
  chat_streak_best INTEGER NOT NULL DEFAULT 0,
  last_chat_date TEXT,
  match_streak INTEGER NOT NULL DEFAULT 0,
  match_streak_best INTEGER NOT NULL DEFAULT 0,
  last_match_date TEXT,
  event_streak INTEGER NOT NULL DEFAULT 0,
  event_streak_best INTEGER NOT NULL DEFAULT 0,
  last_event_date TEXT,
  total_xp INTEGER NOT NULL DEFAULT 0,
  level INTEGER NOT NULL DEFAULT 1,
  xp_to_next_level INTEGER NOT NULL DEFAULT 1000,
  updated_at TEXT NOT NULL
);

-- Badges (displayable on profile)
CREATE TABLE IF NOT EXISTS badges (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  icon TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#6366f1',
  glow_color TEXT,
  category TEXT NOT NULL CHECK(category IN ('verified', 'achievement', 'seasonal', 'premium', 'community', 'safety', 'supporter', 'special')),
  rarity TEXT NOT NULL DEFAULT 'common' CHECK(rarity IN ('common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic')),
  display_priority INTEGER NOT NULL DEFAULT 0,
  is_selectable INTEGER NOT NULL DEFAULT 1 CHECK(is_selectable IN (0,1)), -- user can choose to display
  max_display_count INTEGER NOT NULL DEFAULT 3, -- max badges of this type to show
  unlock_criteria_json TEXT, -- how to unlock (null = manual/admin only)
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_badges_category ON badges(category, rarity, display_priority DESC);

-- User Badges (earned/assigned badges)
CREATE TABLE IF NOT EXISTS user_badges (
  uid TEXT NOT NULL,
  badge_id TEXT NOT NULL,
  earned_at TEXT NOT NULL,
  earned_reason TEXT, -- why they got it
  is_displayed INTEGER NOT NULL DEFAULT 1 CHECK(is_displayed IN (0,1)),
  display_order INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT, -- for seasonal/temporary badges
  PRIMARY KEY(uid, badge_id)
);
CREATE INDEX IF NOT EXISTS idx_user_badges_uid ON user_badges(uid, display_order, earned_at DESC);

-- Virtual Economy: User Wallets
CREATE TABLE IF NOT EXISTS user_wallets (
  uid TEXT PRIMARY KEY,
  coins_balance INTEGER NOT NULL DEFAULT 0, -- free currency
  gems_balance INTEGER NOT NULL DEFAULT 0, -- premium currency (purchased)
  total_coins_earned INTEGER NOT NULL DEFAULT 0,
  total_coins_spent INTEGER NOT NULL DEFAULT 0,
  total_gems_purchased INTEGER NOT NULL DEFAULT 0,
  total_gems_spent INTEGER NOT NULL DEFAULT 0,
  last_daily_bonus_at TEXT,
  daily_bonus_streak INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

-- Virtual Economy: Transactions
CREATE TABLE IF NOT EXISTS wallet_transactions (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('earn', 'spend', 'purchase', 'refund', 'gift_sent', 'gift_received', 'daily_bonus', 'achievement_reward', 'challenge_reward', 'streak_reward', 'referral_bonus', 'admin_grant', 'admin_deduct')),
  currency TEXT NOT NULL CHECK(currency IN ('coins', 'gems')),
  amount INTEGER NOT NULL, -- positive for earn, negative for spend
  balance_after INTEGER NOT NULL,
  description TEXT NOT NULL,
  reference_id TEXT, -- achievement_id, challenge_id, purchase_id, gift_id, etc.
  reference_type TEXT, -- 'achievement', 'challenge', 'purchase', 'gift', 'streak', 'referral', 'admin'
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wallet_transactions_uid ON wallet_transactions(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_transactions_type ON wallet_transactions(type, created_at DESC);

-- Virtual Economy: Shop Items (what coins/gems can buy)
CREATE TABLE IF NOT EXISTS shop_items (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('boosts', 'super_likes', 'profile_features', 'chat_features', 'cosmetics', 'virtual_gifts', 'premium_time', 'consumables', 'bundles')),
  icon TEXT NOT NULL,
  coin_price INTEGER,
  gem_price INTEGER,
  real_money_price_cents INTEGER, -- for direct purchase
  duration_days INTEGER, -- for time-limited items
  effect_json TEXT NOT NULL DEFAULT '{}', -- {type: "profile_boost", multiplier: 2, duration_hours: 24}
  max_per_user INTEGER, -- purchase limit
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  is_premium_only INTEGER NOT NULL DEFAULT 0 CHECK(is_premium_only IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shop_items_category ON shop_items(category, is_active, sort_order);

-- User Purchases (shop item purchases)
CREATE TABLE IF NOT EXISTS user_purchases (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  shop_item_id TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  currency TEXT NOT NULL CHECK(currency IN ('coins', 'gems', 'real_money')),
  amount_paid INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('pending', 'completed', 'failed', 'refunded', 'expired')),
  expires_at TEXT, -- for time-limited items
  activated_at TEXT,
  transaction_id TEXT, -- payment provider transaction ID
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_purchases_uid ON user_purchases(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_purchases_item ON user_purchases(shop_item_id, status);

-- Leaderboards
CREATE TABLE IF NOT EXISTS leaderboards (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  metric TEXT NOT NULL, -- 'xp', 'coins_earned', 'matches_made', 'messages_sent', 'events_hosted', 'streak_days'
  period TEXT NOT NULL CHECK(period IN ('all_time', 'daily', 'weekly', 'monthly', 'seasonal')),
  category TEXT, -- optional filter
  min_rank_to_show INTEGER NOT NULL DEFAULT 100,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  reset_schedule TEXT, -- cron expression for periodic leaderboards
  season_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Leaderboard Entries (materialized view, updated by workers)
CREATE TABLE IF NOT EXISTS leaderboard_entries (
  leaderboard_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  rank INTEGER NOT NULL,
  score INTEGER NOT NULL,
  previous_rank INTEGER,
  score_breakdown_json TEXT NOT NULL DEFAULT '{}',
  computed_at TEXT NOT NULL,
  PRIMARY KEY(leaderboard_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_leaderboard_entries_rank ON leaderboard_entries(leaderboard_id, rank);
CREATE INDEX IF NOT EXISTS idx_leaderboard_entries_uid ON leaderboard_entries(uid, leaderboard_id);

-- Rewards Catalog (what can be claimed with XP/coins/achievements)
CREATE TABLE IF NOT EXISTS rewards_catalog (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('virtual_gift', 'profile_badge', 'chat_theme', 'profile_frame', 'animation', 'premium_trial', 'boost', 'super_likes', 'coins', 'gems', 'physical_merch', 'experience')),
  cost_xp INTEGER DEFAULT 0,
  cost_coins INTEGER DEFAULT 0,
  cost_gems INTEGER DEFAULT 0,
  reward_data_json TEXT NOT NULL DEFAULT '{}',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  stock INTEGER, -- null = unlimited
  per_user_limit INTEGER DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- User Claimed Rewards
CREATE TABLE IF NOT EXISTS user_claimed_rewards (
  uid TEXT NOT NULL,
  reward_id TEXT NOT NULL,
  claimed_at TEXT NOT NULL,
  cost_paid_json TEXT NOT NULL DEFAULT '{}', -- {xp: 1000, coins: 500}
  PRIMARY KEY(uid, reward_id)
);
CREATE INDEX IF NOT EXISTS idx_user_claimed_rewards_uid ON user_claimed_rewards(uid, claimed_at DESC);

-- Seasonal Events / Battle Pass
CREATE TABLE IF NOT EXISTS seasons (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  theme TEXT NOT NULL,
  description TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  battle_pass_tiers_json TEXT NOT NULL DEFAULT '[]', -- [{tier: 1, free_reward: {...}, premium_reward: {...}, xp_required: 100}]
  premium_price_gems INTEGER NOT NULL DEFAULT 1000,
  is_active INTEGER NOT NULL DEFAULT 0 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL
);

-- User Season Progress
CREATE TABLE IF NOT EXISTS user_season_progress (
  uid TEXT NOT NULL,
  season_id TEXT NOT NULL,
  tier INTEGER NOT NULL DEFAULT 0,
  xp INTEGER NOT NULL DEFAULT 0,
  has_premium_pass INTEGER NOT NULL DEFAULT 0 CHECK(has_premium_pass IN (0,1)),
  claimed_tiers_json TEXT NOT NULL DEFAULT '[]', -- array of claimed tier numbers
  weekly_challenges_completed INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(uid, season_id)
);
CREATE INDEX IF NOT EXISTS idx_user_season_uid ON user_season_progress(uid, season_id);
