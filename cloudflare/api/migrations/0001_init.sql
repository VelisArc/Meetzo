-- Meetzo D1 schema — profiles, matches, likes, swipes, messages, reports,
-- blocks, compliments, appeals, events, feedback, login_logs, payments

CREATE TABLE IF NOT EXISTS profiles (
  uid TEXT PRIMARY KEY,
  email TEXT,
  full_name TEXT,
  age INTEGER,
  gender TEXT,
  looking_for TEXT DEFAULT 'everyone',
  age_min INTEGER DEFAULT 18,
  age_max INTEGER DEFAULT 60,
  bio TEXT DEFAULT '',
  location TEXT DEFAULT '',
  city TEXT DEFAULT '',
  latitude REAL,
  longitude REAL,
  height INTEGER,
  occupation TEXT DEFAULT '',
  education TEXT DEFAULT '',
  interests TEXT DEFAULT '[]',
  photos TEXT DEFAULT '[]',
  verified TEXT DEFAULT 'unverified',
  verified_photo_url TEXT,
  incognito INTEGER DEFAULT 0,
  referral_code TEXT,
  referred_by TEXT,
  fcm_token TEXT,
  push_subscription TEXT,
  smoking TEXT DEFAULT 'prefer_not_to_say',
  drinking TEXT DEFAULT 'prefer_not_to_say',
  exercise TEXT DEFAULT 'sometimes',
  diet TEXT DEFAULT 'omnivore',
  chronotype TEXT DEFAULT 'unsure',
  kids TEXT DEFAULT 'not_sure',
  politics TEXT DEFAULT 'not_political',
  religion TEXT DEFAULT 'prefer_not_to_say',
  ethnicity TEXT DEFAULT 'prefer_not_to_say',
  languages TEXT DEFAULT '[]',
  zodiac TEXT DEFAULT 'aries',
  favorites TEXT DEFAULT '[]',
  verified_photo INTEGER DEFAULT 0,
  plan_tier TEXT DEFAULT 'free',
  premium_status TEXT DEFAULT 'inactive',
  premium_expires_at TEXT,
  boost_active INTEGER DEFAULT 0,
  boost_expires_at TEXT,
  moderation_status TEXT DEFAULT 'clear',
  likes_remaining INTEGER DEFAULT 10,
  daily_likes_reset TEXT,
  super_likes_remaining INTEGER DEFAULT 1,
  super_likes_reset TEXT,
  compliments_remaining INTEGER DEFAULT 0,
  public_key TEXT,
  last_seen_at TEXT,
  locale TEXT,
  notification_prefs TEXT,
  icebreaker_question TEXT,
  icebreaker_answer TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  users TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  last_message_at TEXT,
  last_message TEXT,
  unread_by TEXT DEFAULT '[]',
  hidden_by TEXT DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS likes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_uid TEXT NOT NULL,
  to_uid TEXT NOT NULL,
  is_super_like INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS swipes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  swiper_uid TEXT NOT NULL,
  target_uid TEXT NOT NULL,
  action TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  encrypted_content TEXT,
  encrypted_key TEXT,
  iv TEXT,
  timestamp TEXT DEFAULT (datetime('now')),
  read INTEGER DEFAULT 0,
  edited INTEGER DEFAULT 0,
  deleted_by TEXT DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_uid TEXT NOT NULL,
  reported_uid TEXT NOT NULL,
  reason TEXT NOT NULL,
  details TEXT DEFAULT '',
  status TEXT DEFAULT 'open',
  created_at TEXT DEFAULT (datetime('now')),
  resolved_at TEXT,
  resolved_by TEXT
);

CREATE TABLE IF NOT EXISTS otps (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  purpose TEXT DEFAULT 'login',
  expires_at TEXT NOT NULL,
  attempts INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER DEFAULT 1,
  window_start TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS profile_views (
  viewer_uid TEXT NOT NULL,
  target_uid TEXT NOT NULL,
  viewed_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (viewer_uid, target_uid)
);

CREATE TABLE IF NOT EXISTS blocks (
  blocker_uid TEXT NOT NULL,
  blocked_uid TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (blocker_uid, blocked_uid)
);

CREATE TABLE IF NOT EXISTS compliments (
  id TEXT PRIMARY KEY,
  from_uid TEXT NOT NULL,
  to_uid TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS appeals (
  id TEXT PRIMARY KEY,
  uid TEXT,
  email TEXT NOT NULL,
  reason TEXT NOT NULL,
  details TEXT DEFAULT '',
  status TEXT DEFAULT 'open',
  admin_reply TEXT,
  action TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  uid TEXT,
  page TEXT,
  locale TEXT,
  data TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  email TEXT,
  subject TEXT DEFAULT '',
  message TEXT NOT NULL,
  image_url TEXT,
  status TEXT DEFAULT 'open',
  admin_reply TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS login_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL,
  device TEXT,
  ip TEXT,
  country TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  order_id TEXT,
  rzp_payment_id TEXT,
  amount REAL NOT NULL,
  currency TEXT DEFAULT 'INR',
  plan_id TEXT,
  plan_name TEXT,
  status TEXT DEFAULT 'captured',
  created_at TEXT DEFAULT (datetime('now')),
  paid_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_blocks_blocker ON blocks (blocker_uid);
CREATE INDEX IF NOT EXISTS idx_blocks_blocked ON blocks (blocked_uid);

CREATE INDEX IF NOT EXISTS idx_compliments_from ON compliments (from_uid);
CREATE INDEX IF NOT EXISTS idx_compliments_to ON compliments (to_uid);

CREATE INDEX IF NOT EXISTS idx_appeals_status ON appeals (status);
CREATE INDEX IF NOT EXISTS idx_appeals_uid ON appeals (uid);

CREATE INDEX IF NOT EXISTS idx_events_name ON events (name);
CREATE INDEX IF NOT EXISTS idx_events_uid ON events (uid);
CREATE INDEX IF NOT EXISTS idx_events_created ON events (created_at);

CREATE INDEX IF NOT EXISTS idx_feedback_status ON feedback (status);
CREATE INDEX IF NOT EXISTS idx_feedback_uid ON feedback (uid);

CREATE INDEX IF NOT EXISTS idx_login_logs_uid ON login_logs (uid);

CREATE INDEX IF NOT EXISTS idx_payments_uid ON payments (uid);
CREATE INDEX IF NOT EXISTS idx_payments_status ON payments (status);
CREATE INDEX IF NOT EXISTS idx_payments_paid_at ON payments (paid_at);

CREATE INDEX IF NOT EXISTS idx_likes_from ON likes (from_uid);
CREATE INDEX IF NOT EXISTS idx_likes_to ON likes (to_uid);

CREATE INDEX IF NOT EXISTS idx_swipes_swiper ON swipes (swiper_uid);

CREATE INDEX IF NOT EXISTS idx_matches_last_msg ON matches (last_message_at);

CREATE INDEX IF NOT EXISTS idx_messages_match ON messages (match_id);

CREATE INDEX IF NOT EXISTS idx_reports_status ON reports (status);
CREATE INDEX IF NOT EXISTS idx_reports_reported ON reports (reported_uid);

CREATE INDEX IF NOT EXISTS idx_profiles_moderation ON profiles (moderation_status);
CREATE INDEX IF NOT EXISTS idx_profiles_last_seen ON profiles (last_seen_at);
