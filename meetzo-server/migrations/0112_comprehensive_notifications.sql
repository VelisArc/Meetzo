-- Comprehensive Notification System
-- Multi-channel notifications, preferences, templates, analytics

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  template_key TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('social','match','message','date','safety','billing','system','marketing','creator','security')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','critical')),
  channels TEXT NOT NULL DEFAULT '["in_app"]', -- JSON array
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  image_url TEXT,
  action_url TEXT,
  action_text TEXT,
  data TEXT NOT NULL DEFAULT '{}', -- JSON
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','queued','sent','delivered','failed','read','dismissed','archived')),
  sent_at TEXT,
  delivered_at TEXT,
  read_at TEXT,
  dismissed_at TEXT,
  channel_status TEXT NOT NULL DEFAULT '{}', -- JSON
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  scheduled_at TEXT,
  expires_at TEXT,
  dedupe_key TEXT,
  grouping_key TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_uid_read ON notifications(uid, read_at) WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_dedupe ON notifications(dedupe_key) WHERE dedupe_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS notification_preferences (
  uid TEXT PRIMARY KEY,
  global_prefs TEXT NOT NULL DEFAULT '{}', -- JSON
  channel_prefs TEXT NOT NULL DEFAULT '{}', -- JSON
  category_prefs TEXT NOT NULL DEFAULT '{}', -- JSON
  template_prefs TEXT NOT NULL DEFAULT '{}', -- JSON
  locale TEXT NOT NULL DEFAULT 'en',
  timezone TEXT NOT NULL DEFAULT 'UTC',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notification_templates (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL CHECK(category IN ('social','match','message','date','safety','billing','system','marketing','creator','security')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','critical')),
  channels TEXT NOT NULL DEFAULT '["in_app"]', -- JSON array
  default_enabled INTEGER NOT NULL DEFAULT 1 CHECK(default_enabled IN (0,1)),
  subject TEXT NOT NULL DEFAULT '{}', -- JSON LocalizedString
  body TEXT NOT NULL DEFAULT '{}', -- JSON LocalizedString
  push_title TEXT NOT NULL DEFAULT '{}', -- JSON LocalizedString
  push_body TEXT NOT NULL DEFAULT '{}', -- JSON LocalizedString
  email_subject TEXT NOT NULL DEFAULT '{}', -- JSON LocalizedString
  email_html TEXT NOT NULL DEFAULT '{}', -- JSON LocalizedString
  email_text TEXT NOT NULL DEFAULT '{}', -- JSON LocalizedString
  sms_body TEXT NOT NULL DEFAULT '{}', -- JSON LocalizedString
  in_app_title TEXT NOT NULL DEFAULT '{}', -- JSON LocalizedString
  in_app_body TEXT NOT NULL DEFAULT '{}', -- JSON LocalizedString
  action_url TEXT, -- JSON LocalizedString
  action_text TEXT, -- JSON LocalizedString
  image_url TEXT,
  variables TEXT NOT NULL DEFAULT '[]', -- JSON array
  conditions TEXT NOT NULL DEFAULT '[]', -- JSON array
  localization TEXT NOT NULL DEFAULT '{}', -- JSON object
  version INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notification_templates_category ON notification_templates(category, is_active);
CREATE INDEX IF NOT EXISTS idx_notification_templates_key ON notification_templates(key);

CREATE TABLE IF NOT EXISTS notification_batches (
  id TEXT PRIMARY KEY,
  notifications TEXT NOT NULL DEFAULT '[]', -- JSON array of notification IDs
  channel TEXT NOT NULL CHECK(channel IN ('push','email','sms','in_app','webhook')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','completed','failed')),
  scheduled_at TEXT NOT NULL,
  processed_at TEXT,
  results TEXT NOT NULL DEFAULT '[]', -- JSON array
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notification_batches_status ON notification_batches(status, scheduled_at);

-- Notification delivery tracking
CREATE TABLE IF NOT EXISTS notification_deliveries (
  id TEXT PRIMARY KEY,
  notification_id TEXT NOT NULL,
  channel TEXT NOT NULL CHECK(channel IN ('push','email','sms','in_app','webhook')),
  provider TEXT NOT NULL,
  provider_id TEXT,
  status TEXT NOT NULL CHECK(status IN ('sent','delivered','opened','clicked','bounced','complained','failed')),
  metadata TEXT DEFAULT '{}', -- JSON
  sent_at TEXT,
  delivered_at TEXT,
  opened_at TEXT,
  clicked_at TEXT,
  failed_at TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notification_deliveries_notification ON notification_deliveries(notification_id, channel);
CREATE INDEX IF NOT EXISTS idx_notification_deliveries_provider ON notification_deliveries(provider, status, created_at);
