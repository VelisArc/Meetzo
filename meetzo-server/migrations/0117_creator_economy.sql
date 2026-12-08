-- Creator Economy & Monetization
-- Creator profiles, subscriptions, content monetization, tipping, payouts

CREATE TABLE IF NOT EXISTS creator_profiles (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  bio TEXT,
  category TEXT NOT NULL,
  verification_tier TEXT NOT NULL DEFAULT 'none' CHECK(verification_tier IN ('none','verified','premium')),
  monthly_earnings REAL NOT NULL DEFAULT 0,
  subscriber_count INTEGER NOT NULL DEFAULT 0,
  rating REAL NOT NULL DEFAULT 0 CHECK(rating BETWEEN 0 AND 5),
  review_count INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  settings TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_creator_profiles_uid ON creator_profiles(uid);

CREATE TABLE IF NOT EXISTS creator_subscription_tiers (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  name TEXT NOT NULL,
  price_monthly REAL NOT NULL CHECK(price_monthly >= 0),
  billing_cycle TEXT NOT NULL DEFAULT 'monthly' CHECK(billing_cycle IN ('monthly','quarterly','yearly')),
  benefits TEXT NOT NULL DEFAULT '[]',
  subscriber_limit INTEGER,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (creator_id) REFERENCES creator_profiles(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_creator_subscription_tiers_creator ON creator_subscription_tiers(creator_id, is_active);

CREATE TABLE IF NOT EXISTS creator_content (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  title TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK(content_type IN ('video','audio','text','image','live','stream')),
  content_url TEXT NOT NULL,
  tier_required TEXT,
  is_scheduled INTEGER NOT NULL DEFAULT 0,
  scheduled_at TEXT,
  expires_at TEXT,
  view_count INTEGER NOT NULL DEFAULT 0,
  like_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (creator_id) REFERENCES creator_profiles(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_creator_content_creator ON creator_content(creator_id, created_at DESC);

CREATE TABLE IF NOT EXISTS content_likes (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (content_id) REFERENCES creator_content(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE,
  UNIQUE(content_id, uid)
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  tier_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','cancelled','expired','past_due')),
  started_at TEXT NOT NULL,
  expires_at TEXT,
  auto_renew INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (creator_id) REFERENCES creator_profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE,
  FOREIGN KEY (tier_id) REFERENCES creator_subscription_tiers(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tips (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  amount REAL NOT NULL CHECK(amount > 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  message TEXT,
  is_anonymous INTEGER NOT NULL DEFAULT 0,
  content_id TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (creator_id) REFERENCES creator_profiles(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE,
  FOREIGN KEY (content_id) REFERENCES creator_content(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_tips_creator ON tips(creator_id, created_at DESC);

CREATE TABLE IF NOT EXISTS creator_revenue (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('subscription','tip','content','private_message')),
  amount REAL NOT NULL,
  platform_fee REAL NOT NULL DEFAULT 0,
  net_amount REAL NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (creator_id) REFERENCES creator_profiles(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_creator_revenue_creator ON creator_revenue(creator_id, created_at DESC);

CREATE TABLE IF NOT EXISTS creator_payouts (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  amount REAL NOT NULL,
  provider TEXT NOT NULL,
  provider_reference TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','failed')),
  paid_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (creator_id) REFERENCES creator_profiles(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_creator_payouts_creator ON creator_payouts(creator_id, created_at DESC);

CREATE TABLE IF NOT EXISTS creator_analytics_cache (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  date TEXT NOT NULL,
  revenue REAL NOT NULL DEFAULT 0,
  subscribers INTEGER NOT NULL DEFAULT 0,
  views INTEGER NOT NULL DEFAULT 0,
  tips REAL NOT NULL DEFAULT 0,
  churn_rate REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (creator_id) REFERENCES creator_profiles(id) ON DELETE CASCADE,
  UNIQUE(creator_id, date)
);
