-- Creator Economy & Monetization Database Tables
-- Subscriptions, tips, private messages, content monetization, analytics, payouts

-- Creator Profiles
CREATE TABLE IF NOT EXISTS creator_profiles (
  uid TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  bio TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('dating_coach', 'relationship_expert', 'lifestyle', 'entertainment', 'education', 'wellness', 'other')),
  tags_json TEXT NOT NULL DEFAULT '[]',
  is_verified INTEGER NOT NULL DEFAULT 0,
  verification_tier TEXT NOT NULL DEFAULT 'none' CHECK(verification_tier IN ('none', 'verified', 'premium', 'partner')),
  subscription_tiers_json TEXT NOT NULL DEFAULT '[]',
  total_subscribers INTEGER NOT NULL DEFAULT 0,
  total_earnings INTEGER NOT NULL DEFAULT 0, -- in cents
  monthly_earnings INTEGER NOT NULL DEFAULT 0, -- in cents
  payout_info_json TEXT,
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Creator Content
CREATE TABLE IF NOT EXISTS creator_content (
  id TEXT PRIMARY KEY,
  creator_uid TEXT NOT NULL,
  tier_id TEXT,
  type TEXT NOT NULL CHECK(type IN ('post', 'story', 'video', 'audio', 'live_replay', 'document', 'exclusive')),
  title TEXT NOT NULL,
  description TEXT,
  media_urls_json TEXT NOT NULL DEFAULT '[]',
  thumbnail_url TEXT,
  duration_seconds INTEGER,
  is_published INTEGER NOT NULL DEFAULT 0,
  published_at TEXT,
  scheduled_at TEXT,
  expires_at TEXT,
  view_count INTEGER NOT NULL DEFAULT 0,
  like_count INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,
  earnings INTEGER NOT NULL DEFAULT 0, -- in cents
  tags_json TEXT NOT NULL DEFAULT '[]',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_creator_content_creator ON creator_content(creator_uid, is_published, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_creator_content_scheduled ON creator_content(scheduled_at, is_published);

-- Content Likes
CREATE TABLE IF NOT EXISTS content_likes (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL,
  user_uid TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(content_id, user_uid)
);
CREATE INDEX IF NOT EXISTS idx_content_likes_content ON content_likes(content_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_content_likes_user ON content_likes(user_uid, created_at DESC);

-- Subscriptions
CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  subscriber_uid TEXT NOT NULL,
  creator_uid TEXT NOT NULL,
  tier_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'cancelled', 'expired', 'past_due', 'paused')),
  started_at TEXT NOT NULL,
  renews_at TEXT NOT NULL,
  cancelled_at TEXT,
  current_period_start TEXT NOT NULL,
  current_period_end TEXT NOT NULL,
  price_paid INTEGER NOT NULL, -- in cents
  currency TEXT NOT NULL DEFAULT 'USD',
  payment_method_id TEXT,
  auto_renew INTEGER NOT NULL DEFAULT 1,
  metadata_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_subscriber ON subscriptions(subscriber_uid, status, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscriptions_renewal ON subscriptions(renews_at, status) WHERE status = 'active' AND auto_renew = 1;

-- Tips
CREATE TABLE IF NOT EXISTS tips (
  id TEXT PRIMARY KEY,
  from_uid TEXT NOT NULL,
  to_uid TEXT NOT NULL,
  content_id TEXT,
  amount INTEGER NOT NULL, -- in cents
  currency TEXT NOT NULL DEFAULT 'USD',
  message TEXT,
  is_anonymous INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed', 'pending', 'failed', 'refunded')),
  payment_intent_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tips_content ON tips(content_id, created_at DESC);

-- Private Messages (Paid messaging)
CREATE TABLE IF NOT EXISTS private_messages (
  id TEXT PRIMARY KEY,
  from_uid TEXT NOT NULL,
  to_uid TEXT NOT NULL,
  creator_uid TEXT NOT NULL,
  subject TEXT NOT NULL,
  content TEXT NOT NULL,
  price INTEGER NOT NULL DEFAULT 0, -- in cents, 0 = free for subscribers
  status TEXT NOT NULL DEFAULT 'sent' CHECK(status IN ('sent', 'read', 'replied', 'expired')),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read_at TEXT,
  reply_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_private_messages_from ON private_messages(from_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_private_messages_to ON private_messages(to_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_private_messages_creator ON private_messages(creator_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_private_messages_reply ON private_messages(reply_id);

-- Creator Revenue (Detailed ledger)
CREATE TABLE IF NOT EXISTS creator_revenue (
  id TEXT PRIMARY KEY,
  creator_uid TEXT NOT NULL,
  amount INTEGER NOT NULL, -- gross amount in cents
  net_amount INTEGER NOT NULL, -- after platform fee
  platform_fee INTEGER NOT NULL, -- platform fee in cents
  type TEXT NOT NULL CHECK(type IN ('subscription', 'tip', 'content', 'message')),
  reference_id TEXT NOT NULL, -- subscription_id, tip_id, content_id, message_id
  tier_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_creator_revenue_creator ON creator_revenue(creator_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_creator_revenue_type ON creator_revenue(type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_creator_revenue_reference ON creator_revenue(reference_id);

-- Creator Payouts
CREATE TABLE IF NOT EXISTS creator_payouts (
  id TEXT PRIMARY KEY,
  creator_uid TEXT NOT NULL,
  amount INTEGER NOT NULL, -- in cents
  currency TEXT NOT NULL DEFAULT 'USD',
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'processing', 'completed', 'failed', 'cancelled')),
  payout_method TEXT NOT NULL,
  transaction_id TEXT,
  failure_reason TEXT,
  requested_at TEXT NOT NULL,
  processed_at TEXT,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_creator_payouts_creator ON creator_payouts(creator_uid, requested_at DESC);
CREATE INDEX IF NOT EXISTS idx_creator_payouts_status ON creator_payouts(status, requested_at DESC);

-- Creator Analytics Cache (for performance)
CREATE TABLE IF NOT EXISTS creator_analytics_cache (
  creator_uid TEXT NOT NULL,
  period TEXT NOT NULL CHECK(period IN ('day', 'week', 'month', 'year')),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  metrics_json TEXT NOT NULL DEFAULT '{}',
  computed_at TEXT NOT NULL,
  PRIMARY KEY(creator_uid, period, period_start)
);
CREATE INDEX IF NOT EXISTS idx_creator_analytics_cache_period ON creator_analytics_cache(period, period_start DESC);
