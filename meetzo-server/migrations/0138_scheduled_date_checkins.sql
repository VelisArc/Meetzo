-- Durable reminders and missed-state tracking for scheduled date check-ins.
ALTER TABLE date_checkins ADD COLUMN reminder_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE date_checkins ADD COLUMN reminder_claimed_at TEXT;
ALTER TABLE date_checkins ADD COLUMN reminder_sent_at TEXT;
ALTER TABLE date_checkins ADD COLUMN missed_at TEXT;

CREATE INDEX IF NOT EXISTS idx_date_checkins_pending_schedule
  ON date_checkins(status, scheduled_at, reminder_sent_at);
