-- Ecosystem Expansion v2.33.0: Advanced Features, Analytics, and Infrastructure
-- 
-- This migration adds:
-- 1. Enhanced activity log for user transparency
-- 2. Advanced analytics event tracking
-- 3. Rate limit dashboard data
-- 4. Data export manifest table
-- 5. Enhanced swipe rewind usage tracking
-- 6. Spotlight audience analytics
-- 7. Private album access audit trail
-- 8. API health metrics and performance tracking

--------------------------------------------------------------------------------
-- User Activity Log Table
-- Tracks significant user actions for transparency and account export
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_activity_log (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  metadata_json TEXT,
  ip_address TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_activity_uid_created 
  ON user_activity_log(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_activity_entity 
  ON user_activity_log(entity_type, entity_id);

--------------------------------------------------------------------------------
-- Advanced Analytics Events (Extended)
-- Detailed event tracking for business intelligence
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS analytics_event_properties (
  event_id TEXT,
  property_key TEXT,
  property_value TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_analytics_props_event 
  ON analytics_event_properties(event_id);
CREATE INDEX IF NOT EXISTS idx_analytics_props_key 
  ON analytics_event_properties(property_key);

--------------------------------------------------------------------------------
-- Rate Limit Usage Dashboard
-- Track rate limit consumption across different operations
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rate_limit_usage (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  scope TEXT NOT NULL,
  identifier TEXT NOT NULL,
  window_start TEXT NOT NULL,
  requests INTEGER DEFAULT 0,
  limit_value INTEGER NOT NULL,
  remaining INTEGER DEFAULT 0,
  last_reset TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_uid_scope 
  ON rate_limit_usage(uid, scope);
CREATE INDEX IF NOT EXISTS idx_rate_limit_window 
  ON rate_limit_usage(window_start, scope);

--------------------------------------------------------------------------------
-- Data Export Requests
-- Track and manage data export requests from users
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS data_export_requests (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  format TEXT DEFAULT 'json',
  size_bytes INTEGER,
  file_key TEXT,
  completed_at TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_export_uid_status 
  ON data_export_requests(uid, status);
CREATE INDEX IF NOT EXISTS idx_export_created 
  ON data_export_requests(created_at);

--------------------------------------------------------------------------------
-- Enhanced Swipe Rewind Tracking
-- Detailed tracking of rewind usage with context
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS swipe_rewind_usage (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  source_uid TEXT NOT NULL,
  match_id TEXT,
  reason TEXT DEFAULT 'manual',
  is_premium INTEGER DEFAULT 0,
  consumed INTEGER DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rewind_uid_created 
  ON swipe_rewind_usage(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rewind_source 
  ON swipe_rewind_usage(source_uid, created_at);

--------------------------------------------------------------------------------
-- Spotlight Audience Analytics
-- Track audience reach for paid spotlight placements
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS spotlight_analytics (
  id TEXT PRIMARY KEY,
  spotlight_id TEXT NOT NULL,
  profile_uid TEXT NOT NULL,
  viewer_uid TEXT,
  action TEXT NOT NULL,
  session_id TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_spotlight_spotlight 
  ON spotlight_analytics(spotlight_id);
CREATE INDEX IF NOT EXISTS idx_spotlight_profile 
  ON spotlight_analytics(profile_uid);
CREATE INDEX IF NOT EXISTS idx_spotlight_action 
  ON spotlight_analytics(action, created_at);

--------------------------------------------------------------------------------
-- Private Album Access Audit
-- Track all access to private photo albums
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS album_access_audit (
  id TEXT PRIMARY KEY,
  album_id TEXT NOT NULL,
  accessor_uid TEXT NOT NULL,
  owner_uid TEXT NOT NULL,
  action TEXT NOT NULL,
  match_id TEXT,
  granted_at TEXT,
  revoked_at TEXT,
  accessed_at TEXT,
  ip_address TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_album_audit_album 
  ON album_access_audit(album_id, accessed_at);
CREATE INDEX IF NOT EXISTS idx_album_audit_owner 
  ON album_access_audit(owner_uid, created_at);
CREATE INDEX IF NOT EXISTS idx_album_audit_accessor 
  ON album_access_audit(accessor_uid, accessed_at);

--------------------------------------------------------------------------------
-- API Health Metrics
-- Performance and health tracking for the API
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS api_health_metrics (
  id TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL,
  method TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  response_time_ms INTEGER NOT NULL,
  request_size_bytes INTEGER,
  response_size_bytes INTEGER,
  uid TEXT,
  ip_address TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_api_health_endpoint 
  ON api_health_metrics(endpoint, method, created_at);
CREATE INDEX IF NOT EXISTS idx_api_health_status 
  ON api_health_metrics(status_code, created_at);
CREATE INDEX IF NOT EXISTS idx_api_health_errors 
  ON api_health_metrics(error_message IS NOT NULL, created_at);

--------------------------------------------------------------------------------
-- Feature Flag Evaluation History
-- Track how feature flags are evaluated for debugging and analysis
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS feature_flag_evaluation_log (
  id TEXT PRIMARY KEY,
  flag_key TEXT NOT NULL,
  uid TEXT NOT NULL,
  context_json TEXT,
  result_value_json TEXT,
  rule_evaluated TEXT,
  processing_time_ms INTEGER,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ff_eval_uid 
  ON feature_flag_evaluation_log(uid, created_at);
CREATE INDEX IF NOT EXISTS idx_ff_eval_flag 
  ON feature_flag_evaluation_log(flag_key, created_at);

--------------------------------------------------------------------------------
-- API Integration Credentials
-- Secure storage for third-party API credentials and OAuth tokens
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS api_integrations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  provider TEXT NOT NULL,
  credential_type TEXT NOT NULL,
  encrypted_value TEXT NOT NULL,
  refresh_token_encrypted TEXT,
  expires_at TEXT,
  scopes_json TEXT,
  active INTEGER DEFAULT 1,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_integrations_provider 
  ON api_integrations(provider, active);
CREATE INDEX IF NOT EXISTS idx_integrations_name 
  ON api_integrations(name);

--------------------------------------------------------------------------------
-- Virtual Gift Analytics
-- Track virtual gift sending and usage statistics
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS virtual_gift_transactions (
  id TEXT PRIMARY KEY,
  sender_uid TEXT NOT NULL,
  recipient_uid TEXT NOT NULL,
  gift_id TEXT NOT NULL,
  match_id TEXT,
  event_id TEXT,
  quantity INTEGER DEFAULT 1,
  coins_spent INTEGER NOT NULL,
  status TEXT DEFAULT 'sent',
  delivered_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_gift_sender 
  ON virtual_gift_transactions(sender_uid, created_at);
CREATE INDEX IF NOT EXISTS idx_gift_recipient 
  ON virtual_gift_transactions(recipient_uid, delivered_at);
CREATE INDEX IF NOT EXISTS idx_gift_match 
  ON virtual_gift_transactions(match_id);

--------------------------------------------------------------------------------
-- Accessibility Presets (Predefined configurations)
-- Pre-built accessibility settings for quick application
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS accessibility_presets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  config_json TEXT NOT NULL,
  is_public INTEGER DEFAULT 0,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_presets_public 
  ON accessibility_presets(is_public, name);

--------------------------------------------------------------------------------
-- Community Moderation Queue
-- Dedicated queue for community-specific moderation tasks
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS community_moderation_queue (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL,
  moderator_uid TEXT NOT NULL,
  action_type TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  reason TEXT,
  status TEXT DEFAULT 'pending',
  assigned_at TEXT NOT NULL,
  reviewed_at TEXT,
  resolved_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cm_queue_circle_status 
  ON community_moderation_queue(circle_id, status, assigned_at);
CREATE INDEX IF NOT EXISTS idx_cm_queue_moderator 
  ON community_moderation_queue(moderator_uid, status);
CREATE INDEX IF NOT EXISTS idx_cm_queue_target 
  ON community_moderation_queue(target_type, target_id);

--------------------------------------------------------------------------------
-- API Keys for Internal Services
-- Secure key management for internal API consumers
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS internal_api_keys (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  permissions_json TEXT NOT NULL,
  last_used_at TEXT,
  expires_at TEXT,
  active INTEGER DEFAULT 1,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_api_keys_active 
  ON internal_api_keys(active, name);
CREATE INDEX IF NOT EXISTS idx_api_keys_expires 
  ON internal_api_keys(expires_at);

--------------------------------------------------------------------------------
-- Migration Version Tracking
-- Mark this migration as applied
--------------------------------------------------------------------------------
INSERT OR IGNORE INTO _cf_migrations (name, applied_at) 
VALUES ('0077_ecosystem_expansion.sql', datetime('now'));
