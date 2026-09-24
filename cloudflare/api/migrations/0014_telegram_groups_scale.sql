-- Telegram Group Manager 3.0: multi-group / multi-account scale upgrade.
-- Adds an admin roster (no per-message getChatMember API calls), local +
-- global bans, per-group stats counters, webhook update dedupe (Telegram
-- retries updates), join tracking for anti-raid, and an indexed night-mode
-- flip schedule so cron stays O(log n) at millions of groups.
-- Apply: cd cloudflare/api && npx wrangler d1 migrations apply meetzo-db --remote

-- ── Extend the group record ────────────────────────────────────────────────
ALTER TABLE telegram_groups ADD COLUMN owner_id TEXT DEFAULT '';
ALTER TABLE telegram_groups ADD COLUMN gtype TEXT DEFAULT '';
ALTER TABLE telegram_groups ADD COLUMN member_count INTEGER DEFAULT 0;
-- Unix epoch seconds of the next night lock/unlock flip. Cron scans this via
-- the partial index below; NULL = no night mode → excluded from the scan.
ALTER TABLE telegram_groups ADD COLUMN night_next_flip INTEGER;
ALTER TABLE telegram_groups ADD COLUMN settings_version INTEGER DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_tg_groups_owner ON telegram_groups(owner_id);
CREATE INDEX IF NOT EXISTS idx_tg_groups_night ON telegram_groups(night_next_flip)
  WHERE night_next_flip IS NOT NULL;

-- ── Admin roster (multi-account: any admin can manage, not just the claimer) ─
CREATE TABLE IF NOT EXISTS telegram_group_admins (
  chat_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'administrator',
  first_name TEXT DEFAULT '',
  username TEXT DEFAULT '',
  synced_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (chat_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_tg_admins_user ON telegram_group_admins(user_id);

-- ── Local bans (per group) + global bans (bot-owner federation list) ───────
CREATE TABLE IF NOT EXISTS telegram_group_bans (
  chat_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  reason TEXT DEFAULT '',
  by_uid TEXT DEFAULT '',
  until INTEGER,
  created_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
  PRIMARY KEY (chat_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_tg_bans_user ON telegram_group_bans(user_id);

CREATE TABLE IF NOT EXISTS telegram_global_bans (
  user_id TEXT PRIMARY KEY,
  reason TEXT DEFAULT '',
  by_uid TEXT DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
);

-- ── Per-group stats counters (atomic UPSERT increments, one write/update) ──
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

-- ── Update dedupe: Telegram retries non-acked updates → double processing ──
CREATE TABLE IF NOT EXISTS telegram_update_dedupe (
  update_id INTEGER PRIMARY KEY,
  chat_id TEXT DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
);
CREATE INDEX IF NOT EXISTS idx_tg_dedupe_created ON telegram_update_dedupe(created_at);

-- ── Join tracking for anti-raid (rolling window count) ─────────────────────
CREATE TABLE IF NOT EXISTS telegram_group_joins (
  chat_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (chat_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_tg_joins_chat_time ON telegram_group_joins(chat_id, joined_at);
