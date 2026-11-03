-- Meetzo D1 schema v2 — feedback + admin

CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  email TEXT,
  subject TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  image_url TEXT,
  status TEXT DEFAULT 'open',
  admin_reply TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_feedback_uid ON feedback(uid);
CREATE INDEX IF NOT EXISTS idx_feedback_status ON feedback(status);
CREATE INDEX IF NOT EXISTS idx_feedback_created ON feedback(created_at);

CREATE TABLE IF NOT EXISTS email_log (
  id TEXT PRIMARY KEY,
  sender_uid TEXT,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  recipient_count INTEGER NOT NULL DEFAULT 0,
  sent_at TEXT NOT NULL
);
