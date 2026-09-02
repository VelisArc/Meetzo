-- Blocks (user safety)
CREATE TABLE IF NOT EXISTS blocks (
  blocker_uid TEXT NOT NULL,
  blocked_uid TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (blocker_uid, blocked_uid)
);
CREATE INDEX IF NOT EXISTS idx_blocks_blocker ON blocks(blocker_uid);
CREATE INDEX IF NOT EXISTS idx_blocks_blocked ON blocks(blocked_uid);

-- Payments (Razorpay orders recorded for admin revenue dashboard)
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  order_id TEXT,
  rzp_payment_id TEXT,
  amount INTEGER NOT NULL,
  currency TEXT DEFAULT 'INR',
  plan_id TEXT,
  plan_name TEXT,
  status TEXT NOT NULL DEFAULT 'created',
  created_at TEXT NOT NULL,
  paid_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_payments_uid ON payments(uid);
CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status);

-- Login activity log (device history + new-device alerts)
CREATE TABLE IF NOT EXISTS login_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL,
  device TEXT,
  ip TEXT,
  country TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_logs_uid ON login_logs(uid);

-- Analytics events (self-hosted, privacy-friendly)
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  uid TEXT,
  locale TEXT,
  page TEXT,
  data TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_name ON events(name);
CREATE INDEX IF NOT EXISTS idx_events_created ON events(created_at);

-- Ban appeals (banned users can request review)
CREATE TABLE IF NOT EXISTS appeals (
  id TEXT PRIMARY KEY,
  uid TEXT,
  email TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT DEFAULT 'open',
  action TEXT,
  admin_reply TEXT,
  resolved_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Profile additions: locale for localized emails, notification prefs JSON,
-- passport (premium location spoofing), icebreaker prompts
ALTER TABLE profiles ADD COLUMN locale TEXT;
ALTER TABLE profiles ADD COLUMN notification_prefs TEXT;
ALTER TABLE profiles ADD COLUMN passport_city TEXT;
ALTER TABLE profiles ADD COLUMN passport_lat REAL;
ALTER TABLE profiles ADD COLUMN passport_lon REAL;
ALTER TABLE profiles ADD COLUMN passport_expires_at TEXT;
ALTER TABLE profiles ADD COLUMN icebreaker_question TEXT;
ALTER TABLE profiles ADD COLUMN icebreaker_answer TEXT;