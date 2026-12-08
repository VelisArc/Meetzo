-- Developer Platform
-- API applications, keys, webhooks, documentation, marketplace

CREATE TABLE IF NOT EXISTS api_applications (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL,
  logo_url TEXT NOT NULL DEFAULT '',
  owner_uid TEXT NOT NULL,
  team_members TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','pending_review','approved','rejected','suspended','archived')),
  tier TEXT NOT NULL DEFAULT 'free' CHECK(tier IN ('free','starter','professional','enterprise','partner')),
  api_keys TEXT NOT NULL DEFAULT '[]',
  oauth_config TEXT,
  webhooks TEXT NOT NULL DEFAULT '[]',
  rate_limits TEXT NOT NULL DEFAULT '{}',
  scopes TEXT NOT NULL DEFAULT '[]',
  allowed_origins TEXT NOT NULL DEFAULT '[]',
  redirect_uris TEXT NOT NULL DEFAULT '[]',
  terms_accepted_at TEXT,
  privacy_policy_url TEXT NOT NULL DEFAULT '',
  support_email TEXT NOT NULL,
  categories TEXT NOT NULL DEFAULT '[]',
  pricing TEXT NOT NULL DEFAULT '{}',
  usage TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  approved_at TEXT,
  approved_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_api_applications_owner ON api_applications(owner_uid, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_api_applications_status ON api_applications(status, tier);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL,
  endpoint_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload TEXT NOT NULL,
  headers TEXT NOT NULL DEFAULT '{}',
  signature TEXT NOT NULL,
  delivery_attempts TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','delivered','failed','abandoned')),
  next_retry_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_retry ON webhook_deliveries(next_retry_at, status) WHERE next_retry_at IS NOT NULL;

-- API usage analytics
CREATE TABLE IF NOT EXISTS api_usage_analytics (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL,
  api_key_id TEXT,
  endpoint TEXT NOT NULL,
  method TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  latency_ms INTEGER NOT NULL,
  request_size INTEGER NOT NULL DEFAULT 0,
  response_size INTEGER NOT NULL DEFAULT 0,
  user_id TEXT,
  ip_hash TEXT,
  user_agent TEXT,
  timestamp TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_api_usage_endpoint ON api_usage_analytics(endpoint, method, timestamp DESC);

-- SDK generation requests
CREATE TABLE IF NOT EXISTS sdk_generations (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  language TEXT NOT NULL,
  config TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','failed')),
  result_url TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_sdk_generations_app ON sdk_generations(application_id, created_at DESC);

-- Marketplace listings
CREATE TABLE IF NOT EXISTS marketplace_listings (
  id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  long_description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '[]',
  logo_url TEXT NOT NULL DEFAULT '',
  screenshots TEXT NOT NULL DEFAULT '[]',
  video_url TEXT,
  pricing TEXT NOT NULL DEFAULT '{}',
  requirements TEXT NOT NULL DEFAULT '[]',
  compatibility TEXT NOT NULL DEFAULT '[]',
  support TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','pending_review','published','rejected','unlisted')),
  stats TEXT NOT NULL DEFAULT '{}',
  reviews TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_marketplace_category_status ON marketplace_listings(category, status, created_at DESC);
