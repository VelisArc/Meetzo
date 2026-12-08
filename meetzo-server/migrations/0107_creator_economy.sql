-- Creator Economy Platform
-- Creator profiles, content, subscriptions, tips, payouts, brand deals

CREATE TABLE IF NOT EXISTS creator_profiles (
  uid TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  cover_url TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'other' CHECK(category IN (
    'dating_coach','relationship_expert','lifestyle','wellness','entertainment',
    'education','comedy','music','art','fitness','travel','food','fashion','tech','other'
  )),
  tags TEXT NOT NULL DEFAULT '[]',
  social_links TEXT NOT NULL DEFAULT '[]',
  verified INTEGER NOT NULL DEFAULT 0 CHECK(verified IN (0,1)),
  verification_tier TEXT NOT NULL DEFAULT 'none' CHECK(verification_tier IN ('none','verified','partner','premium_partner')),
  subscriber_count INTEGER NOT NULL DEFAULT 0,
  total_earnings INTEGER NOT NULL DEFAULT 0, -- in cents
  monthly_earnings INTEGER NOT NULL DEFAULT 0, -- in cents
  join_date TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  settings TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS creator_content (
  id TEXT PRIMARY KEY,
  creator_uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('post','story','video','live_stream','audio','article','poll','qa','ama')),
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  content_url TEXT,
  thumbnail_url TEXT,
  visibility TEXT NOT NULL DEFAULT 'subscribers' CHECK(visibility IN ('public','subscribers','tier_specific','private')),
  tier_ids TEXT NOT NULL DEFAULT '[]',
  tags TEXT NOT NULL DEFAULT '[]',
  scheduled_at TEXT,
  published_at TEXT,
  expires_at TEXT,
  stats TEXT NOT NULL DEFAULT '{"views":0,"likes":0,"comments":0,"shares":0,"tips":0,"tipAmount":0}',
  moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK(moderation_status IN ('pending','approved','rejected','flagged')),
  moderation_notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_creator_content_creator ON creator_content(creator_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_creator_content_published ON creator_content(published_at DESC) WHERE published_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_creator_content_scheduled ON creator_content(scheduled_at) WHERE scheduled_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_creator_content_moderation ON creator_content(moderation_status, created_at);

CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  fan_uid TEXT NOT NULL,
  creator_uid TEXT NOT NULL,
  tier_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','canceled','past_due','paused')),
  started_at TEXT NOT NULL,
  renews_at TEXT NOT NULL,
  canceled_at TEXT,
  payment_method_id TEXT,
  amount INTEGER NOT NULL, -- in cents
  currency TEXT NOT NULL DEFAULT 'USD',
  is_yearly INTEGER NOT NULL DEFAULT 0 CHECK(is_yearly IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_renewal ON subscriptions(status, renews_at) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS tips (
  id TEXT PRIMARY KEY,
  fan_uid TEXT NOT NULL,
  creator_uid TEXT NOT NULL,
  content_id TEXT,
  amount INTEGER NOT NULL, -- in cents
  currency TEXT NOT NULL DEFAULT 'USD',
  message TEXT,
  is_anonymous INTEGER NOT NULL DEFAULT 0 CHECK(is_anonymous IN (0,1)),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','failed','refunded')),
  payment_intent_id TEXT,
  created_at TEXT NOT NULL,
  processed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_tips_fan ON tips(fan_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tips_creator ON tips(creator_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tips_content ON tips(content_id, created_at DESC);

CREATE TABLE IF NOT EXISTS payouts (
  id TEXT PRIMARY KEY,
  creator_uid TEXT NOT NULL,
  amount INTEGER NOT NULL, -- in cents (gross)
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','completed','failed','canceled')),
  provider TEXT NOT NULL,
  provider_payout_id TEXT,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  breakdown TEXT NOT NULL DEFAULT '{}', -- JSON: subscriptions, tips, gifts, brandDeals, other
  fees TEXT NOT NULL DEFAULT '{}', -- JSON: platform, paymentProcessor, total
  net_amount INTEGER NOT NULL, -- in cents
  requested_at TEXT NOT NULL,
  processed_at TEXT,
  failure_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payouts_creator ON payouts(creator_uid, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_payouts_status ON payouts(status, requested_at);

CREATE TABLE IF NOT EXISTS brand_deals (
  id TEXT PRIMARY KEY,
  creator_uid TEXT NOT NULL,
  brand_uid TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL CHECK(type IN ('sponsored_post','product_placement','affiliate','ambassador','event','custom')),
  status TEXT NOT NULL DEFAULT 'negotiating' CHECK(status IN ('negotiating','accepted','in_progress','delivered','completed','canceled','disputed')),
  compensation TEXT NOT NULL DEFAULT '{}', -- JSON: type, flatFee, commissionRate, currency, paymentTerms
  deliverables TEXT NOT NULL DEFAULT '[]', -- JSON array
  timeline TEXT NOT NULL DEFAULT '{}', -- JSON: startDate, endDate, milestones
  contract_url TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_brand_deals_creator ON brand_deals(creator_uid, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_brand_deals_brand ON brand_deals(brand_uid, status, created_at DESC);

-- Creator analytics snapshots for trend tracking
CREATE TABLE IF NOT EXISTS creator_analytics_snapshots (
  id TEXT PRIMARY KEY,
  creator_uid TEXT NOT NULL,
  snapshot_date TEXT NOT NULL, -- YYYY-MM-DD
  total_subscribers INTEGER NOT NULL DEFAULT 0,
  active_subscribers INTEGER NOT NULL DEFAULT 0,
  churn_rate REAL NOT NULL DEFAULT 0,
  total_earnings INTEGER NOT NULL DEFAULT 0,
  monthly_earnings INTEGER NOT NULL DEFAULT 0,
  total_content INTEGER NOT NULL DEFAULT 0,
  total_views INTEGER NOT NULL DEFAULT 0,
  engagement_rate REAL NOT NULL DEFAULT 0,
  snapshot_data TEXT NOT NULL DEFAULT '{}', -- Full analytics JSON
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_creator_analytics_creator_date ON creator_analytics_snapshots(creator_uid, snapshot_date DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_creator_analytics_daily ON creator_analytics_snapshots(creator_uid, snapshot_date);
