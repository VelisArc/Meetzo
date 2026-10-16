-- 0013 — Telegram group schema (recovered)
--
-- FORENSIC NOTE (2026-10-16): production D1 records this migration in
-- `d1_migrations`, but it was never committed to the repository (schema drift).
-- These statements were recreated verbatim from the live `sqlite_master`
-- schema of meetzo-db so that fresh databases and `wrangler d1 migrations
-- apply` produce an identical structure. It is a no-op on databases that
-- already ran it (IF NOT EXISTS everywhere).

CREATE TABLE IF NOT EXISTS telegram_groups (
  chat_id TEXT PRIMARY KEY,
  title TEXT DEFAULT '',
  settings TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS telegram_group_joins (
  chat_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (chat_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_tg_joins_chat_time ON telegram_group_joins (chat_id, joined_at);

CREATE TABLE IF NOT EXISTS telegram_group_admins (
  chat_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'administrator',
  first_name TEXT DEFAULT '',
  username TEXT DEFAULT '',
  synced_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (chat_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_tg_admins_user ON telegram_group_admins (user_id);

CREATE TABLE IF NOT EXISTS telegram_group_bans (
  chat_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  reason TEXT DEFAULT '',
  by_uid TEXT DEFAULT '',
  until INTEGER,
  created_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
  PRIMARY KEY (chat_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_tg_bans_user ON telegram_group_bans (user_id);

CREATE TABLE IF NOT EXISTS telegram_group_stats (
  chat_id TEXT PRIMARY KEY,
  joins INTEGER NOT NULL DEFAULT 0,
  leaves INTEGER NOT NULL DEFAULT 0,
  messages INTEGER NOT NULL DEFAULT 0,
  commands INTEGER NOT NULL DEFAULT 0,
  spam_blocked INTEGER NOT NULL DEFAULT 0,
  flood_mutes INTEGER NOT NULL DEFAULT 0,
  captchas_passed INTEGER NOT NULL DEFAULT 0,
  captchas_kicked INTEGER NOT NULL DEFAULT 0,
  warns INTEGER NOT NULL DEFAULT 0,
  bans INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);
