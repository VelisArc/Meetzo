-- A unique daily claim prevents retries and parallel like requests from
-- sending more than one match-request email to the same recipient per UTC day.
CREATE TABLE IF NOT EXISTS match_request_email_daily (
  recipient_uid TEXT NOT NULL,
  utc_day TEXT NOT NULL CHECK (length(utc_day) = 10),
  claimed_at TEXT NOT NULL,
  PRIMARY KEY (recipient_uid, utc_day),
  FOREIGN KEY (recipient_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_match_request_email_daily_utc_day
  ON match_request_email_daily (utc_day);
