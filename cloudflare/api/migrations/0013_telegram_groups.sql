-- Telegram Group Manager: per-group config, warnings, flood tracking,
-- captcha gate, moderation log. Completely separate from dating data.
-- Apply: cd cloudflare/api && npx wrangler d1 migrations apply meetzo-db --remote

CREATE TABLE IF NOT EXISTS telegram_groups (
  chat_id TEXT PRIMARY KEY,
  title TEXT DEFAULT '',
  settings TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS telegram_warns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  reason TEXT DEFAULT '',
  by_uid TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_telegram_warns_group_user ON telegram_warns(chat_id, user_id);

CREATE TABLE IF NOT EXISTS telegram_flood (
  chat_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  hits TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (chat_id, user_id)
);

CREATE TABLE IF NOT EXISTS telegram_captcha (
  chat_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  msg_id INTEGER,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (chat_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_telegram_captcha_expires ON telegram_captcha(expires_at);

CREATE TABLE IF NOT EXISTS telegram_modlog (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_uid TEXT DEFAULT '',
  by_uid TEXT DEFAULT '',
  detail TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_telegram_modlog_group ON telegram_modlog(chat_id, created_at);
