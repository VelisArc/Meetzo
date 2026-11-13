-- 0034 — the unmatch label.
--
-- Unmatching deleted the match row, its participants and its messages, so the
-- one signal that says "this person is not worth matching" was destroyed with
-- it. Worse, the `likes` row survived on both sides: a pair that ended in an
-- unmatch was scored exactly like a pair whose conversation is still running,
-- and `desirability` kept counting the like as evidence.
--
-- MATCHING.md calls the unmatch rate "a stronger label than likes alone". This
-- is the table that lets it be computed at all.
--
-- Only the pair and the timestamp are kept — no message content, no reason, no
-- profile data — so the table can be folded into counters and dropped, exactly
-- like the rest of profile_stats.
--
-- A pair can only match once, so one row per (from, to) is enough: the second
-- unmatch of the same pair is the same event.

CREATE TABLE IF NOT EXISTS unmatch_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  from_uid   TEXT NOT NULL,
  to_uid     TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_unmatch_pair ON unmatch_events (from_uid, to_uid);
CREATE INDEX IF NOT EXISTS idx_unmatch_inbound ON unmatch_events (to_uid);

-- Counters, not rates: the rates are smoothed in memory like every other one.
ALTER TABLE profile_stats ADD COLUMN inbound_unmatches  INTEGER NOT NULL DEFAULT 0;
ALTER TABLE profile_stats ADD COLUMN outbound_unmatches INTEGER NOT NULL DEFAULT 0;
-- P(a match they were part of survived). Stored so the ranker can read the
-- table without recomputing it, like every other rate here.
ALTER TABLE profile_stats ADD COLUMN retention_rate REAL NOT NULL DEFAULT 0.5;
