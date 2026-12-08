-- Referral & Ambassador Program (Expansion)
-- Migration 0104

-- Expansion Referral Codes
CREATE TABLE IF NOT EXISTS expansion_referral_codes (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('personal','ambassador','campaign')),
  campaign_id TEXT,
  max_uses INTEGER,
  uses INTEGER DEFAULT 0,
  expires_at TEXT,
  is_active INTEGER DEFAULT 1,
  ip_address TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expansion_referral_codes_uid ON expansion_referral_codes(uid, type);
CREATE INDEX IF NOT EXISTS idx_expansion_referral_codes_code ON expansion_referral_codes(code);
CREATE INDEX IF NOT EXISTS idx_expansion_referral_codes_campaign ON expansion_referral_codes(campaign_id);

-- Expansion Referrals
CREATE TABLE IF NOT EXISTS expansion_referrals (
  id TEXT PRIMARY KEY,
  referrer_uid TEXT NOT NULL,
  referred_uid TEXT NOT NULL UNIQUE,
  code_id TEXT NOT NULL,
  code TEXT NOT NULL,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending','completed','expired','revoked','fraudulent')),
  tier INTEGER DEFAULT 1,
  reward_tier INTEGER DEFAULT 1,
  completed_at TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (code_id) REFERENCES expansion_referral_codes(id)
);
CREATE INDEX IF NOT EXISTS idx_expansion_referrals_referrer ON expansion_referrals(referrer_uid, status);
CREATE INDEX IF NOT EXISTS idx_expansion_referrals_referred ON expansion_referrals(referred_uid);
CREATE INDEX IF NOT EXISTS idx_expansion_referrals_code ON expansion_referrals(code);
CREATE INDEX IF NOT EXISTS idx_expansion_referrals_tier ON expansion_referrals(tier);

-- Expansion Referral Rewards
CREATE TABLE IF NOT EXISTS expansion_referral_rewards (
  id TEXT PRIMARY KEY,
  referral_id TEXT NOT NULL,
  referrer_uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('credits','premium_days','loyalty_points','badge','exclusive_access','cash','merch')),
  amount REAL NOT NULL,
  currency TEXT DEFAULT 'USD',
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending','issued','claimed','expired','revoked')),
  issued_at TEXT,
  claimed_at TEXT,
  expires_at TEXT,
  metadata_json TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expansion_referral_rewards_referral ON expansion_referral_rewards(referral_id);
CREATE INDEX IF NOT EXISTS idx_expansion_referral_rewards_referrer ON expansion_referral_rewards(referrer_uid, status);
CREATE INDEX IF NOT EXISTS idx_expansion_referral_rewards_type ON expansion_referral_rewards(type);

-- Expansion Ambassadors
CREATE TABLE IF NOT EXISTS expansion_ambassadors (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  tier TEXT NOT NULL CHECK (tier IN ('bronze','silver','gold','platinum','diamond')),
  status TEXT DEFAULT 'active' CHECK (status IN ('active','paused','revoked','pending_review')),
  total_referrals INTEGER DEFAULT 0,
  active_referrals INTEGER DEFAULT 0,
  total_earnings REAL DEFAULT 0,
  monthly_earnings REAL DEFAULT 0,
  referral_code TEXT NOT NULL,
  custom_link TEXT,
  perks_json TEXT DEFAULT '[]',
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_active_at TEXT NOT NULL DEFAULT (datetime('now')),
  review_notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expansion_ambassadors_tier ON expansion_ambassadors(tier, status);
CREATE INDEX IF NOT EXISTS idx_expansion_ambassadors_code ON expansion_ambassadors(referral_code);

-- Expansion Referral Campaigns
CREATE TABLE IF NOT EXISTS expansion_referral_campaigns (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  type TEXT NOT NULL CHECK (type IN ('general','seasonal','partner','influencer','reengagement')),
  start_date TEXT NOT NULL,
  end_date TEXT,
  reward_multiplier REAL DEFAULT 1,
  max_referrals_per_user INTEGER,
  target_audience_json TEXT DEFAULT '{}',
  tracking_params_json TEXT DEFAULT '{}',
  is_active INTEGER DEFAULT 1,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expansion_referral_campaigns_active ON expansion_referral_campaigns(is_active, start_date, end_date);
