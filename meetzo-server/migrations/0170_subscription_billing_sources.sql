-- Track the latest billing grant that owns the current subscription state.
-- Existing subscriptions have unknown provenance until their next grant.
CREATE TABLE IF NOT EXISTS subscription_billing_sources (
  uid TEXT PRIMARY KEY REFERENCES profiles(uid) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK(provider IN ('razorpay','revenuecat')),
  payment_id TEXT NOT NULL,
  provider_transaction_id TEXT,
  plan_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  prior_expires_at TEXT,
  prior_plan_id TEXT,
  prior_source_id TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS subscription_billing_grants (
  payment_id TEXT PRIMARY KEY,
  provider_transaction_id TEXT,
  uid TEXT NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  prior_expires_at TEXT,
  prior_plan_id TEXT,
  prior_source_id TEXT
);
CREATE TABLE IF NOT EXISTS subscription_billing_reviews (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  provider TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewed')),
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  reviewed_by TEXT,
  review_note TEXT
);
CREATE INDEX IF NOT EXISTS idx_subscription_billing_reviews_status ON subscription_billing_reviews(status,created_at);
