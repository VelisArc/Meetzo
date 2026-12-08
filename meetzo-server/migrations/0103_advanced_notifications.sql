-- Advanced Notification System (Expansion)
-- Migration 0103

-- Expansion Notification Templates
CREATE TABLE IF NOT EXISTS expansion_notification_templates (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  channels_json TEXT NOT NULL DEFAULT '[]',
  priority TEXT NOT NULL CHECK (priority IN ('low','normal','high','urgent')),
  subject TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  html_body TEXT,
  action_url TEXT,
  action_text TEXT,
  variables_json TEXT DEFAULT '[]',
  conditions_json TEXT DEFAULT '[]',
  ab_test_id TEXT,
  variant TEXT CHECK (variant IN ('control','variant_a','variant_b')),
  send_immediately INTEGER DEFAULT 1,
  delay_minutes INTEGER,
  batchable INTEGER DEFAULT 0,
  batch_window_minutes INTEGER,
  digest_eligible INTEGER DEFAULT 0,
  max_per_user_per_hour INTEGER,
  max_per_user_per_day INTEGER,
  max_per_user_per_week INTEGER,
  enabled INTEGER DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expansion_notif_templates_key ON expansion_notification_templates(key);
CREATE INDEX IF NOT EXISTS idx_expansion_notif_templates_category ON expansion_notification_templates(category);
CREATE INDEX IF NOT EXISTS idx_expansion_notif_templates_enabled ON expansion_notification_templates(enabled);

-- Expansion User Notification Preferences
CREATE TABLE IF NOT EXISTS expansion_notification_preferences (
  uid TEXT PRIMARY KEY,
  enabled INTEGER DEFAULT 1,
  quiet_hours_enabled INTEGER DEFAULT 1,
  quiet_hours_start TEXT DEFAULT '22:00',
  quiet_hours_end TEXT DEFAULT '08:00',
  timezone TEXT DEFAULT 'UTC',
  categories_json TEXT DEFAULT '{}',
  channels_json TEXT DEFAULT '{}',
  digest_frequency TEXT DEFAULT 'daily' CHECK (digest_frequency IN ('off','daily','weekly')),
  digest_time TEXT DEFAULT '09:00',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Expansion Notifications
CREATE TABLE IF NOT EXISTS expansion_notifications (
  id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL,
  template_key TEXT NOT NULL,
  category TEXT NOT NULL,
  uid TEXT NOT NULL,
  actor_uid TEXT,
  entity_type TEXT,
  entity_id TEXT,
  subject TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  html_body TEXT,
  action_url TEXT,
  action_text TEXT,
  channels_json TEXT NOT NULL DEFAULT '[]',
  priority TEXT NOT NULL CHECK (priority IN ('low','normal','high','urgent')),
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending','queued','sent','delivered','failed','bounced','suppressed')),
  sent_at TEXT,
  delivered_at TEXT,
  failed_at TEXT,
  failure_reason TEXT,
  batch_id TEXT,
  is_digest INTEGER DEFAULT 0,
  digest_id TEXT,
  variables_json TEXT NOT NULL DEFAULT '{}',
  metadata_json TEXT DEFAULT '{}',
  opened_at TEXT,
  clicked_at TEXT,
  dismissed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expansion_notifications_uid ON expansion_notifications(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_expansion_notifications_template ON expansion_notifications(template_key);
CREATE INDEX IF NOT EXISTS idx_expansion_notifications_status ON expansion_notifications(status);
CREATE INDEX IF NOT EXISTS idx_expansion_notifications_batch ON expansion_notifications(batch_id);
CREATE INDEX IF NOT EXISTS idx_expansion_notifications_digest ON expansion_notifications(digest_id);
CREATE INDEX IF NOT EXISTS idx_expansion_notifications_category ON expansion_notifications(category);

-- Expansion Notification Batches
CREATE TABLE IF NOT EXISTS expansion_notification_batches (
  id TEXT PRIMARY KEY,
  template_key TEXT NOT NULL,
  category TEXT NOT NULL,
  notifications_json TEXT NOT NULL DEFAULT '[]',
  status TEXT DEFAULT 'building' CHECK (status IN ('building','ready','sending','sent','failed')),
  scheduled_for TEXT NOT NULL,
  sent_at TEXT,
  channel TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expansion_notif_batches_scheduled ON expansion_notification_batches(scheduled_for, status);

-- Expansion Notification Digests
CREATE TABLE IF NOT EXISTS expansion_notification_digests (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  frequency TEXT NOT NULL CHECK (frequency IN ('daily','weekly')),
  notifications_json TEXT NOT NULL DEFAULT '[]',
  status TEXT DEFAULT 'building' CHECK (status IN ('building','ready','sent','failed')),
  scheduled_for TEXT NOT NULL,
  sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expansion_notif_digests_uid ON expansion_notification_digests(uid, scheduled_for);

-- Expansion Push Devices
CREATE TABLE IF NOT EXISTS expansion_push_devices (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  token TEXT NOT NULL,
  platform TEXT CHECK (platform IN ('ios','android','web')),
  active INTEGER DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(uid, token)
);
CREATE INDEX IF NOT EXISTS idx_expansion_push_devices_uid ON expansion_push_devices(uid, active);
