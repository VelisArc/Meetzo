-- Advanced Gamification
-- Badges, achievements, levels, streaks, leaderboards, challenges

CREATE TABLE IF NOT EXISTS gamification_badges (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('social','dating','activity','safety','milestone','special')),
  icon TEXT NOT NULL,
  criteria TEXT NOT NULL DEFAULT '{}',
  points INTEGER NOT NULL DEFAULT 0,
  rarity TEXT NOT NULL DEFAULT 'common' CHECK(rarity IN ('common','uncommon','rare','epic','legendary')),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_badges (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  badge_id TEXT NOT NULL,
  earned_at TEXT NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE,
  FOREIGN KEY (badge_id) REFERENCES gamification_badges(id) ON DELETE CASCADE,
  UNIQUE(uid, badge_id)
);
CREATE INDEX IF NOT EXISTS idx_user_badges_uid ON user_badges(uid, earned_at DESC);

CREATE TABLE IF NOT EXISTS gamification_levels (
  id TEXT PRIMARY KEY,
  level_number INTEGER NOT NULL UNIQUE,
  points_required INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  perks TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_levels (
  uid TEXT PRIMARY KEY,
  current_level INTEGER NOT NULL DEFAULT 1,
  total_points INTEGER NOT NULL DEFAULT 0,
  points_to_next_level INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS streaks (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  streak_type TEXT NOT NULL CHECK(streak_type IN ('login','match','message','date','activity')),
  current_streak INTEGER NOT NULL DEFAULT 0,
  longest_streak INTEGER NOT NULL DEFAULT 0,
  last_activity_date TEXT,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE,
  UNIQUE(uid, streak_type)
);

CREATE TABLE IF NOT EXISTS challenges (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  challenge_type TEXT NOT NULL CHECK(challenge_type IN ('daily','weekly','monthly','special')),
  target_value INTEGER NOT NULL,
  reward_points INTEGER NOT NULL DEFAULT 0,
  badge_id TEXT,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  FOREIGN KEY (badge_id) REFERENCES gamification_badges(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS user_challenges (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  challenge_id TEXT NOT NULL,
  current_value INTEGER NOT NULL DEFAULT 0,
  is_completed INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  joined_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE,
  FOREIGN KEY (challenge_id) REFERENCES challenges(id) ON DELETE CASCADE,
  UNIQUE(uid, challenge_id)
);
CREATE INDEX IF NOT EXISTS idx_user_challenges_uid ON user_challenges(uid, is_completed);
