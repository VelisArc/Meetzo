-- 0016 — match_participants: indexed match membership
--
-- WHY: the hottest query in the app ("which matches is this user in?") used
-- `WHERE EXISTS (SELECT 1 FROM json_each(users) WHERE value = ?)` — a JSON
-- parse of the ENTIRE matches table on every request (match list, likes list,
-- quota count, account deletion, presence allowlist).
--
-- This table replaces that scan. The Worker dual-writes it whenever a match is
-- created and removes rows on unmatch/account deletion. The JSON column stays
-- as a compatibility read until the cutover is verified.
--
-- NOTE: the backfill runs inline. The table is small at migration time
-- (2026-10); INSERT OR IGNORE + the primary key make it safe to re-run.
-- If it ever grows past D1's limits, move this statement into a batched
-- script before running.
CREATE TABLE IF NOT EXISTS match_participants (
  uid TEXT NOT NULL,
  match_id TEXT NOT NULL,
  PRIMARY KEY (uid, match_id)
);

CREATE INDEX IF NOT EXISTS idx_match_participants_match ON match_participants (match_id);

-- Backfill from the denormalized matches.users JSON.
INSERT OR IGNORE INTO match_participants (uid, match_id)
SELECT je.value, m.id FROM matches m, json_each(m.users) je;
