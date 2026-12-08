-- Couple Pulse intelligence.
--
-- Weekly, privacy-aware relationship check-ins for an active Couple Space. A
-- member always owns their own row, while partner-facing projections are
-- derived only when the sharing member explicitly opts in.
--
-- Both tables are owned by Couple Space. Deleting a space (or removing a
-- member) cascades its pulse data so private relationship history cannot be
-- orphaned.

CREATE TABLE IF NOT EXISTS couple_pulse_checkins (
  id                TEXT PRIMARY KEY,
  space_id          TEXT NOT NULL,
  uid               TEXT NOT NULL,
  period_key        TEXT NOT NULL
                    CHECK (period_key GLOB '[0-9][0-9][0-9][0-9]-W[0-9][0-9]'),
  connection        INTEGER NOT NULL CHECK (connection BETWEEN 1 AND 5),
  communication     INTEGER NOT NULL CHECK (communication BETWEEN 1 AND 5),
  trust             INTEGER NOT NULL CHECK (trust BETWEEN 1 AND 5),
  support           INTEGER NOT NULL CHECK (support BETWEEN 1 AND 5),
  fun               INTEGER NOT NULL CHECK (fun BETWEEN 1 AND 5),
  growth            INTEGER NOT NULL CHECK (growth BETWEEN 1 AND 5),
  gratitude         TEXT NOT NULL DEFAULT '',
  concern           TEXT NOT NULL DEFAULT '',
  private_note      TEXT NOT NULL DEFAULT '',
  share_with_partner INTEGER NOT NULL DEFAULT 0
                    CHECK (share_with_partner IN (0,1)),
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  UNIQUE (space_id, uid, period_key),
  FOREIGN KEY (space_id) REFERENCES couple_spaces(id) ON DELETE CASCADE,
  FOREIGN KEY (space_id, uid) REFERENCES couple_members(space_id, uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_couple_pulse_checkins_space_period
  ON couple_pulse_checkins(space_id, period_key DESC);
CREATE INDEX IF NOT EXISTS idx_couple_pulse_checkins_uid_period
  ON couple_pulse_checkins(uid, space_id, period_key DESC);
CREATE INDEX IF NOT EXISTS idx_couple_pulse_checkins_shared_period
  ON couple_pulse_checkins(space_id, period_key, uid)
  WHERE share_with_partner = 1;

CREATE TABLE IF NOT EXISTS couple_pulse_actions (
  id           TEXT PRIMARY KEY,
  space_id     TEXT NOT NULL,
  period_key   TEXT NOT NULL
               CHECK (period_key GLOB '[0-9][0-9][0-9][0-9]-W[0-9][0-9]'),
  category     TEXT NOT NULL,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  assigned_to  TEXT,
  status       TEXT NOT NULL DEFAULT 'open'
               CHECK (status IN ('open','completed')),
  completed_by TEXT,
  completed_at TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  UNIQUE (space_id, period_key, category),
  FOREIGN KEY (space_id) REFERENCES couple_spaces(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_couple_pulse_actions_space_period
  ON couple_pulse_actions(space_id, period_key DESC, status);
CREATE INDEX IF NOT EXISTS idx_couple_pulse_actions_open
  ON couple_pulse_actions(space_id, status, period_key DESC)
  WHERE status = 'open';
