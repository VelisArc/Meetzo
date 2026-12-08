-- Meetzo API & Integrations Expansion
-- GraphQL, Webhooks, Third-party integrations, Developer platform, OpenAPI

-- API Keys for Developer Access
CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL, -- owner of the key
  name TEXT NOT NULL CHECK(length(name) BETWEEN 3 AND 100),
  key_hash TEXT NOT NULL UNIQUE, -- hashed API key
  key_prefix TEXT NOT NULL, -- first 8 chars for identification
  scopes_json TEXT NOT NULL DEFAULT '[]', -- array of permission strings
  rate_limit_per_minute INTEGER NOT NULL DEFAULT 60,
  rate_limit_per_day INTEGER NOT NULL DEFAULT 10000,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  last_used_at TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_api_keys_uid ON api_keys(uid, is_active, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_api_keys_prefix ON api_keys(key_prefix);

-- Webhook Subscriptions (real-time event notifications)
CREATE TABLE IF NOT EXISTS webhook_subscriptions (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL, -- subscriber
  url TEXT NOT NULL, -- callback URL
  secret TEXT NOT NULL, -- for signature verification
  events_json TEXT NOT NULL DEFAULT '[]', -- array of event types to subscribe to
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  retry_policy_json TEXT NOT NULL DEFAULT '{"max_retries": 5, "backoff_multiplier": 2, "initial_delay_ms": 1000}',
  failure_count INTEGER NOT NULL DEFAULT 0,
  last_failure_at TEXT,
  last_success_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhook_subscriptions_uid ON webhook_subscriptions(uid, is_active);

-- Webhook Delivery Logs
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id TEXT PRIMARY KEY,
  subscription_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  response_status INTEGER,
  response_body TEXT,
  attempt INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'delivered', 'failed', 'retrying', 'abandoned')),
  next_retry_at TEXT,
  delivered_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_subscription ON webhook_deliveries(subscription_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_status ON webhook_deliveries(status, next_retry_at);

-- Event Types Registry (for webhooks and internal events)
CREATE TABLE IF NOT EXISTS event_types (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('auth', 'profile', 'match', 'chat', 'call', 'event', 'billing', 'safety', 'moderation', 'system', 'ai', 'gamification')),
  payload_schema_json TEXT NOT NULL, -- JSON Schema for the event payload
  is_public INTEGER NOT NULL DEFAULT 1 CHECK(is_public IN (0,1)), -- available for webhook subscription
  is_internal INTEGER NOT NULL DEFAULT 0 CHECK(is_internal IN (0,1)), -- internal only
  version TEXT NOT NULL DEFAULT '1.0',
  deprecated INTEGER NOT NULL DEFAULT 0 CHECK(deprecated IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Third-Party Integrations (OAuth connections)
CREATE TABLE IF NOT EXISTS third_party_integrations (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  provider TEXT NOT NULL CHECK(provider IN ('google', 'apple', 'facebook', 'instagram', 'spotify', 'linkedin', 'twitter', 'github', 'discord', 'strava', 'fitbit', 'google_calendar', 'outlook_calendar', 'calendly', 'zoom', 'slack', 'notion')),
  provider_user_id TEXT NOT NULL,
  access_token_encrypted TEXT NOT NULL,
  refresh_token_encrypted TEXT,
  token_expires_at TEXT,
  scopes_json TEXT NOT NULL DEFAULT '[]',
  sync_enabled INTEGER NOT NULL DEFAULT 1 CHECK(sync_enabled IN (0,1)),
  sync_frequency TEXT NOT NULL DEFAULT 'daily' CHECK(sync_frequency IN ('realtime', 'hourly', 'daily', 'weekly', 'manual')),
  last_sync_at TEXT,
  last_sync_status TEXT CHECK(last_sync_status IN ('success', 'partial', 'failed', 'token_expired', 'revoked')),
  last_sync_error TEXT,
  data_json TEXT NOT NULL DEFAULT '{}', -- cached/synced data
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(uid, provider, provider_user_id)
);
CREATE INDEX IF NOT EXISTS idx_third_party_integrations_uid ON third_party_integrations(uid, provider, is_active);

-- Integration Sync Logs
CREATE TABLE IF NOT EXISTS integration_sync_logs (
  id TEXT PRIMARY KEY,
  integration_id TEXT NOT NULL,
  sync_type TEXT NOT NULL CHECK(sync_type IN ('full', 'incremental', 'webhook', 'manual')),
  status TEXT NOT NULL CHECK(status IN ('started', 'completed', 'failed', 'partial')),
  records_processed INTEGER NOT NULL DEFAULT 0,
  records_created INTEGER NOT NULL DEFAULT 0,
  records_updated INTEGER NOT NULL DEFAULT 0,
  records_deleted INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  started_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_integration_sync_logs_integration ON integration_sync_logs(integration_id, started_at DESC);

-- Developer Applications (OAuth clients for third-party apps)
CREATE TABLE IF NOT EXISTS developer_applications (
  id TEXT PRIMARY KEY,
  owner_uid TEXT NOT NULL,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 3 AND 100),
  description TEXT DEFAULT '',
  website_url TEXT,
  privacy_policy_url TEXT,
  terms_of_service_url TEXT,
  logo_url TEXT,
  redirect_uris_json TEXT NOT NULL DEFAULT '[]', -- array of allowed redirect URIs
  client_id TEXT NOT NULL UNIQUE,
  client_secret_hash TEXT NOT NULL,
  scopes_json TEXT NOT NULL DEFAULT '[]',
  grant_types_json TEXT NOT NULL DEFAULT '["authorization_code", "refresh_token"]',
  is_verified INTEGER NOT NULL DEFAULT 0 CHECK(is_verified IN (0,1)),
  verification_status TEXT CHECK(verification_status IN ('pending', 'approved', 'rejected', 'suspended')),
  verification_notes TEXT,
  status TEXT NOT NULL DEFAULT 'development' CHECK(status IN ('development', 'pending_review', 'approved', 'rejected', 'suspended', 'archived')),
  rate_limit_tier TEXT NOT NULL DEFAULT 'standard' CHECK(rate_limit_tier IN ('standard', 'elevated', 'partner', 'unlimited')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_developer_apps_owner ON developer_applications(owner_uid, status);

-- OAuth Authorization Codes
CREATE TABLE IF NOT EXISTS oauth_authorization_codes (
  code TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  scopes_json TEXT NOT NULL DEFAULT '[]',
  code_challenge TEXT,
  code_challenge_method TEXT CHECK(code_challenge_method IN ('S256', 'plain')),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_oauth_codes_client ON oauth_authorization_codes(client_id, expires_at);

-- OAuth Access Tokens (for third-party apps accessing Meetzo API)
CREATE TABLE IF NOT EXISTS oauth_access_tokens (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  scopes_json TEXT NOT NULL DEFAULT '[]',
  token_hash TEXT NOT NULL UNIQUE,
  refresh_token_hash TEXT UNIQUE,
  expires_at TEXT NOT NULL,
  refresh_expires_at TEXT,
  last_used_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_oauth_tokens_uid ON oauth_access_tokens(uid, client_id, revoked_at);
CREATE INDEX IF NOT EXISTS idx_oauth_tokens_hash ON oauth_access_tokens(token_hash);

-- API Documentation / OpenAPI Spec Versions
CREATE TABLE IF NOT EXISTS api_spec_versions (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL UNIQUE, -- semantic version
  title TEXT NOT NULL,
  description TEXT,
  spec_json TEXT NOT NULL, -- full OpenAPI 3.1 spec
  is_published INTEGER NOT NULL DEFAULT 0 CHECK(is_published IN (0,1)),
  is_deprecated INTEGER NOT NULL DEFAULT 0 CHECK(is_deprecated IN (0,1)),
  published_at TEXT,
  deprecated_at TEXT,
  created_at TEXT NOT NULL
);

-- SDK Releases (for mobile/web SDKs)
CREATE TABLE IF NOT EXISTS sdk_releases (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL CHECK(platform IN ('ios', 'android', 'web', 'react_native', 'flutter', 'unity', 'node', 'python', 'go')),
  version TEXT NOT NULL,
  changelog TEXT NOT NULL,
  download_url TEXT NOT NULL,
  min_api_version TEXT NOT NULL,
  max_api_version TEXT,
  is_latest INTEGER NOT NULL DEFAULT 0 CHECK(is_latest IN (0,1)),
  is_deprecated INTEGER NOT NULL DEFAULT 0 CHECK(is_deprecated IN (0,1)),
  release_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sdk_releases_platform ON sdk_releases(platform, is_latest, release_date DESC);

-- API Usage Analytics (aggregated)
CREATE TABLE IF NOT EXISTS api_usage_analytics (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL, -- YYYY-MM-DD
  hour INTEGER NOT NULL CHECK(hour BETWEEN 0 AND 23),
  endpoint TEXT NOT NULL,
  method TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  response_time_ms INTEGER NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 1,
  unique_users INTEGER NOT NULL DEFAULT 0,
  unique_api_keys INTEGER NOT NULL DEFAULT 0,
  error_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE(date, hour, endpoint, method, status_code)
);
CREATE INDEX IF NOT EXISTS idx_api_usage_date ON api_usage_analytics(date, hour);
CREATE INDEX IF NOT EXISTS idx_api_usage_endpoint ON api_usage_analytics(endpoint, date, hour);
