-- Durable in-app notification center.
--
-- Push notifications were fire-and-forget: a member who dismissed a system
-- banner or was offline never learned that a like, match, event change or
-- safety reminder had happened. This table is the canonical inbox; push is a
-- delivery channel beside it, not a replacement for it.

CREATE TABLE IF NOT EXISTS notifications (
  id           TEXT PRIMARY KEY,
  uid          TEXT NOT NULL,
  category     TEXT NOT NULL CHECK(category IN ('social','match','message','event','meetup','safety','billing','gamification','system')),
  kind         TEXT NOT NULL,
  title        TEXT NOT NULL,
  body         TEXT NOT NULL DEFAULT '',
  url          TEXT NOT NULL DEFAULT '',
  image_url    TEXT,
  actor_uid    TEXT,
  entity_type  TEXT,
  entity_id    TEXT,
  dedupe_key   TEXT,
  priority     INTEGER NOT NULL DEFAULT 2 CHECK(priority BETWEEN 1 AND 5),
  metadata_json TEXT NOT NULL DEFAULT '{}',
  read_at      TEXT,
  seen_at      TEXT,
  archived_at  TEXT,
  expires_at   TEXT,
  created_at   TEXT NOT NULL
);

-- One row per logical event per member. A repeated like, a replayed webhook or
-- two workers racing the same fan-out must not create duplicate cards.
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe
  ON notifications(uid, dedupe_key)
  WHERE dedupe_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_uid_created
  ON notifications(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_uid_unread
  ON notifications(uid, read_at, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_uid_category
  ON notifications(uid, category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_expiry
  ON notifications(expires_at)
  WHERE expires_at IS NOT NULL;

-- In-app and email preferences live here; push preferences stay on
-- profiles.notification_prefs for compatibility with the existing dispatch
-- path, and the preferences endpoint keeps the two in step.
CREATE TABLE IF NOT EXISTS notification_preferences (
  uid                TEXT PRIMARY KEY,
  in_app_json        TEXT NOT NULL DEFAULT '{}',
  push_json          TEXT NOT NULL DEFAULT '{}',
  email_json         TEXT NOT NULL DEFAULT '{}',
  digest_frequency   TEXT NOT NULL DEFAULT 'off' CHECK(digest_frequency IN ('off','daily','weekly')),
  digest_hour        INTEGER NOT NULL DEFAULT 9 CHECK(digest_hour BETWEEN 0 AND 23),
  last_digest_at     TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notification_preferences_digest
  ON notification_preferences(digest_frequency, last_digest_at)
  WHERE digest_frequency <> 'off';

-- Admin broadcast ledger. Delivery fans out into `notifications` in bounded
-- batches so the admin request stays responsive and the result is auditable.
CREATE TABLE IF NOT EXISTS notification_broadcasts (
  id              TEXT PRIMARY KEY,
  actor_uid       TEXT NOT NULL,
  title           TEXT NOT NULL,
  body            TEXT NOT NULL,
  url             TEXT NOT NULL DEFAULT '',
  category        TEXT NOT NULL DEFAULT 'system' CHECK(category IN ('social','match','message','event','meetup','safety','billing','gamification','system')),
  audience        TEXT NOT NULL DEFAULT 'all' CHECK(audience IN ('all','premium','free','verified','active_7d','inactive_30d')),
  status          TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sending','sent','cancelled')),
  recipient_count INTEGER NOT NULL DEFAULT 0,
  delivered_count INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL,
  sent_at         TEXT
);

CREATE INDEX IF NOT EXISTS idx_notification_broadcasts_created
  ON notification_broadcasts(created_at DESC);
