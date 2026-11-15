-- Private date plans with revocable, expiring, read-only share links.
CREATE TABLE IF NOT EXISTS date_safety_plans (
  id                 TEXT PRIMARY KEY,
  owner_uid          TEXT NOT NULL,
  match_id           TEXT NOT NULL,
  partner_uid        TEXT NOT NULL,
  scheduled_at       TEXT NOT NULL,
  venue_label        TEXT NOT NULL DEFAULT '',
  status             TEXT NOT NULL DEFAULT 'planned'
                       CHECK (status IN ('planned', 'checked_in', 'cancelled')),
  checked_in_at      TEXT,
  share_token_hash   TEXT UNIQUE,
  share_expires_at   TEXT,
  reminder_attempts INTEGER NOT NULL DEFAULT 0,
  reminder_claimed_at TEXT,
  reminder_sent_at   TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_date_safety_owner_schedule
  ON date_safety_plans (owner_uid, scheduled_at DESC);
CREATE INDEX IF NOT EXISTS idx_date_safety_partner
  ON date_safety_plans (partner_uid, scheduled_at DESC);
