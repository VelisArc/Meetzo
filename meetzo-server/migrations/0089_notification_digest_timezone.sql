-- Digest delivery times belong to the member's chosen local timezone.
ALTER TABLE notification_preferences
  ADD COLUMN digest_timezone TEXT NOT NULL DEFAULT 'UTC';

-- Keep the bounded digest worker fair when an account has more than one batch
-- of subscribers configured; a permanently not-yet-due first page must not
-- starve later accounts.
CREATE TABLE IF NOT EXISTS notification_digest_scan_state (
  id         INTEGER PRIMARY KEY CHECK(id = 1),
  last_uid   TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO notification_digest_scan_state(id, last_uid, updated_at)
VALUES (1, '', datetime('now'));

-- Email is an external side effect, so digest creation writes an outbox record
-- first. The ecosystem worker retries transient provider failures safely.
CREATE TABLE IF NOT EXISTS notification_digest_emails (
  id              TEXT PRIMARY KEY,
  uid             TEXT NOT NULL,
  period_key      TEXT NOT NULL,
  frequency       TEXT NOT NULL CHECK(frequency IN ('daily','weekly')),
  unread_count    INTEGER NOT NULL CHECK(unread_count > 0),
  status          TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sending','sent','dead','cancelled')),
  attempts        INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL,
  locked_at       TEXT,
  sent_at         TEXT,
  last_error      TEXT NOT NULL DEFAULT '',
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  UNIQUE(uid, period_key)
);

CREATE INDEX IF NOT EXISTS idx_notification_digest_emails_due
  ON notification_digest_emails(status, next_attempt_at, created_at);
