-- Advanced Gamification System
-- Achievements, quests, levels, leaderboards, streaks, battle passes, tournaments

-- Achievements
CREATE TABLE IF NOT EXISTS achievements (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('onboarding','social','dating','communication','profile','activity','premium','special','seasonal','hidden')),
  subcategory TEXT,
  icon_url TEXT NOT NULL,
  icon_color TEXT,
  rarity TEXT NOT NULL CHECK(rarity IN ('common','uncommon','rare','epic','legendary','mythic')),
  tier INTEGER NOT NULL DEFAULT 1,
  max_tier INTEGER NOT NULL DEFAULT 1,
  requirements TEXT NOT NULL DEFAULT '[]',  -- JSON array of AchievementRequirement
  rewards TEXT NOT NULL DEFAULT '[]',      -- JSON array of AchievementReward
  display_order INTEGER NOT NULL DEFAULT 0,
  is_secret INTEGER NOT NULL DEFAULT 0 CHECK(is_secret IN (0,1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_achievements_category ON achievements(category, is_active, display_order);

-- User Achievements
CREATE TABLE IF NOT EXISTS user_achievements (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  achievement_id TEXT NOT NULL,
  tier INTEGER NOT NULL DEFAULT 1,
  progress INTEGER NOT NULL DEFAULT 0,      -- 0-100 for current tier
  current_value INTEGER NOT NULL DEFAULT 0,
  unlocked_at TEXT NOT NULL,
  claimed_at TEXT,
  notified_at TEXT,
  is_new INTEGER NOT NULL DEFAULT 1 CHECK(is_new IN (0,1)),
  UNIQUE(uid, achievement_id)
);
CREATE INDEX IF NOT EXISTS idx_user_achievements_uid ON user_achievements(uid, tier DESC);

-- Quests
CREATE TABLE IF NOT EXISTS quests (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('daily','weekly','monthly','seasonal','special','tutorial','social','dating')),
  subcategory TEXT,
  icon_url TEXT NOT NULL,
  icon_color TEXT,
  objectives TEXT NOT NULL DEFAULT '[]',     -- JSON array of QuestObjective
  rewards TEXT NOT NULL DEFAULT '[]',        -- JSON array of QuestReward
  bonus_rewards TEXT,                        -- JSON array for completing all objectives
  schedule TEXT NOT NULL,                    -- JSON QuestSchedule
  max_completions INTEGER,                   -- Per user per period
  max_participants INTEGER,
  current_participants INTEGER NOT NULL DEFAULT 0,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  is_repeatable INTEGER NOT NULL DEFAULT 1 CHECK(is_repeatable IN (0,1)),
  start_date TEXT NOT NULL,
  end_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_quests_active ON quests(is_active, category, display_order);
CREATE INDEX IF NOT EXISTS idx_quests_schedule ON quests(start_date, end_date, is_active);

-- User Quests
CREATE TABLE IF NOT EXISTS user_quests (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  quest_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available','in_progress','completed','claimed','expired','failed')),
  progress TEXT NOT NULL DEFAULT '[]',       -- JSON array of QuestProgress
  started_at TEXT,
  completed_at TEXT,
  claimed_at TEXT,
  expires_at TEXT NOT NULL,
  current_period TEXT NOT NULL,              -- e.g., "2024-01-15", "2024-W03", "2024-01"
  UNIQUE(uid, quest_id, current_period)
);
CREATE INDEX IF NOT EXISTS idx_user_quests_quest ON user_quests(quest_id, status);

-- User Levels/XP
CREATE TABLE IF NOT EXISTS user_levels (
  uid TEXT PRIMARY KEY,
  level INTEGER NOT NULL DEFAULT 1,
  xp INTEGER NOT NULL DEFAULT 0,             -- XP in current level
  total_xp INTEGER NOT NULL DEFAULT 0,       -- Lifetime XP
  prestige INTEGER NOT NULL DEFAULT 0,       -- Prestige levels
  title TEXT,                                -- Unlocked title
  title_unlocked_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_levels_level ON user_levels(level DESC, xp DESC);
CREATE INDEX IF NOT EXISTS idx_user_levels_total_xp ON user_levels(total_xp DESC);

-- Leaderboards
CREATE TABLE IF NOT EXISTS leaderboards (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL CHECK(type IN ('global','friends','circle','category','seasonal','event')),
  category TEXT,                             -- xp, likes, matches, messages, streak, etc.
  scope TEXT NOT NULL CHECK(scope IN ('all_time','daily','weekly','monthly','seasonal')),
  circle_id TEXT,                            -- For circle leaderboards
  score_metric TEXT NOT NULL,                -- Metric to rank by
  score_formula TEXT,                        -- Custom formula
  display_limit INTEGER NOT NULL DEFAULT 100,
  show_user_rank INTEGER NOT NULL DEFAULT 1 CHECK(show_user_rank IN (0,1)),
  show_percentile INTEGER NOT NULL DEFAULT 1 CHECK(show_percentile IN (0,1)),
  rank_rewards TEXT NOT NULL DEFAULT '[]',   -- JSON array of RankReward
  reset_schedule TEXT NOT NULL,              -- JSON LeaderboardSchedule
  current_period TEXT NOT NULL,
  next_reset_at TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_leaderboards_active ON leaderboards(is_active, type, category);

-- Leaderboard Entries (Materialized, updated periodically)
CREATE TABLE IF NOT EXISTS leaderboard_entries (
  id TEXT PRIMARY KEY,
  leaderboard_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  rank INTEGER NOT NULL,
  score REAL NOT NULL,
  percentile REAL NOT NULL,
  previous_rank INTEGER,
  rank_change INTEGER NOT NULL DEFAULT 0,
  metadata TEXT NOT NULL DEFAULT '{}',       -- JSON
  period TEXT NOT NULL,
  calculated_at TEXT NOT NULL,
  UNIQUE(leaderboard_id, uid, period)
);
CREATE INDEX IF NOT EXISTS idx_leaderboard_entries_rank ON leaderboard_entries(leaderboard_id, period, rank);
CREATE INDEX IF NOT EXISTS idx_leaderboard_entries_uid ON leaderboard_entries(uid, leaderboard_id);

-- Streaks
CREATE TABLE IF NOT EXISTS streaks (
  uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('login','activity','messaging','matching','custom')),
  current_streak INTEGER NOT NULL DEFAULT 0,
  longest_streak INTEGER NOT NULL DEFAULT 0,
  last_active_date TEXT NOT NULL,            -- YYYY-MM-DD
  timezone TEXT NOT NULL DEFAULT 'UTC',
  rewards_claimed TEXT NOT NULL DEFAULT '{}', -- JSON { "7": true, "30": true }
  metadata TEXT NOT NULL DEFAULT '{}',        -- JSON
  updated_at TEXT NOT NULL,
  PRIMARY KEY (uid, type)
);
CREATE INDEX IF NOT EXISTS idx_streaks_type ON streaks(type, current_streak DESC);

-- Streak Milestones (Reference)
CREATE TABLE IF NOT EXISTS streak_milestones (
  days INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  rewards TEXT NOT NULL DEFAULT '[]',        -- JSON array of QuestReward
  icon_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1))
);

-- Battle Pass
CREATE TABLE IF NOT EXISTS battle_passes (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  season INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  tiers TEXT NOT NULL DEFAULT '[]',          -- JSON array of BattlePassTier
  free_track INTEGER NOT NULL DEFAULT 1 CHECK(free_track IN (0,1)),
  premium_price INTEGER,                     -- In base currency
  premium_currency_id TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_battle_passes_active ON battle_passes(is_active, season);

-- User Battle Pass
CREATE TABLE IF NOT EXISTS user_battle_passes (
  uid TEXT NOT NULL,
  battle_pass_id TEXT NOT NULL,
  current_tier INTEGER NOT NULL DEFAULT 0,
  xp INTEGER NOT NULL DEFAULT 0,
  has_premium INTEGER NOT NULL DEFAULT 0 CHECK(has_premium IN (0,1)),
  claimed_tiers TEXT NOT NULL DEFAULT '{}',  -- JSON { "1": { "free": true, "premium": false } }
  purchased_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (uid, battle_pass_id)
);
CREATE INDEX IF NOT EXISTS idx_user_battle_passes_uid ON user_battle_passes(uid, battle_pass_id);

-- Tournaments
CREATE TABLE IF NOT EXISTS tournaments (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('solo','team','circle')),
  game_type TEXT NOT NULL CHECK(game_type IN ('matching','messaging','social','custom')),
  metric TEXT NOT NULL,
  schedule TEXT NOT NULL,                    -- JSON with start, end, registration dates
  max_participants INTEGER,
  min_level INTEGER,
  entry_fee TEXT,                            -- JSON { currencyId, amount }
  prize_pool TEXT NOT NULL DEFAULT '[]',     -- JSON array of TournamentPrize
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK(status IN ('upcoming','registration','active','completed','cancelled')),
  current_participants INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tournaments_status ON tournaments(status, schedule);

-- User Tournament Participation
CREATE TABLE IF NOT EXISTS user_tournaments (
  uid TEXT NOT NULL,
  tournament_id TEXT NOT NULL,
  team_id TEXT,
  rank INTEGER,
  score REAL NOT NULL DEFAULT 0,
  registered_at TEXT NOT NULL,
  rewards_claimed INTEGER NOT NULL DEFAULT 0 CHECK(rewards_claimed IN (0,1)),
  PRIMARY KEY (uid, tournament_id)
);
CREATE INDEX IF NOT EXISTS idx_user_tournaments_tournament ON user_tournaments(tournament_id, rank);
CREATE INDEX IF NOT EXISTS idx_user_tournaments_uid ON user_tournaments(uid, registered_at DESC);

-- Insert default streak milestones
INSERT OR IGNORE INTO streak_milestones (days, name, description, rewards, icon_url, is_active) VALUES
(1, 'First Day', 'Started your streak', '[{"type":"currency","value":"curr_coins","currencyId":"curr_coins","quantity":50}]', 'https://meetzo.online/icons/streak_1.svg', 1),
(3, 'Three Days', '3-day streak', '[{"type":"currency","value":"curr_coins","currencyId":"curr_coins","quantity":100}]', 'https://meetzo.online/icons/streak_3.svg', 1),
(7, 'One Week', '7-day streak', '[{"type":"currency","value":"curr_coins","currencyId":"curr_coins","quantity":300},{"type":"item","value":"consumable_rewind","itemId":"consumable_rewind","quantity":1}]', 'https://meetzo.online/icons/streak_7.svg', 1),
(14, 'Two Weeks', '14-day streak', '[{"type":"currency","value":"curr_gems","currencyId":"curr_gems","quantity":50}]', 'https://meetzo.online/icons/streak_14.svg', 1),
(21, 'Three Weeks', '21-day streak', '[{"type":"currency","value":"curr_gems","currencyId":"curr_gems","quantity":100}]', 'https://meetzo.online/icons/streak_21.svg', 1),
(30, 'One Month', '30-day streak', '[{"type":"currency","value":"curr_gems","currencyId":"curr_gems","quantity":200},{"type":"title","value":"Consistent"}]', 'https://meetzo.online/icons/streak_30.svg', 1),
(60, 'Two Months', '60-day streak', '[{"type":"currency","value":"curr_gems","currencyId":"curr_gems","quantity":500},{"type":"title","value":"Dedicated"}]', 'https://meetzo.online/icons/streak_60.svg', 1),
(100, 'Centurion', '100-day streak', '[{"type":"currency","value":"curr_gems","currencyId":"curr_gems","quantity":1000},{"type":"title","value":"Centurion"}]', 'https://meetzo.online/icons/streak_100.svg', 1),
(365, 'Legend', '365-day streak', '[{"type":"currency","value":"curr_gems","currencyId":"curr_gems","quantity":5000},{"type":"title","value":"Legend"}]', 'https://meetzo.online/icons/streak_365.svg', 1);
