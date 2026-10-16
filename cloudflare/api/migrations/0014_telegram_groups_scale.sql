-- 0014 — Telegram group scale columns + indexes (recovered)
--
-- FORENSIC NOTE (2026-10-16): production D1 records this migration in
-- `d1_migrations`, but it was never committed to the repository (schema drift).
-- The ALTER statements below were recreated verbatim from the live
-- `sqlite_master` schema of meetzo-db (telegram_groups carries the added
-- columns and both indexes).
--
-- ⚠️ SQLite lacks `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`: these statements
-- are only safe to run once per database, exactly like the original. On
-- production they are already applied and tracked in `d1_migrations`, so
-- `wrangler d1 migrations apply` will not re-run them.

ALTER TABLE telegram_groups ADD COLUMN owner_id TEXT DEFAULT '';
ALTER TABLE telegram_groups ADD COLUMN gtype TEXT DEFAULT '';
ALTER TABLE telegram_groups ADD COLUMN member_count INTEGER DEFAULT 0;
ALTER TABLE telegram_groups ADD COLUMN night_next_flip INTEGER;
ALTER TABLE telegram_groups ADD COLUMN settings_version INTEGER DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_tg_groups_owner ON telegram_groups (owner_id);

CREATE INDEX IF NOT EXISTS idx_tg_groups_night ON telegram_groups (night_next_flip)
  WHERE night_next_flip IS NOT NULL;
