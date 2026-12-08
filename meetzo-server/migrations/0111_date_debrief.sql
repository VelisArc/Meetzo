-- Date Debrief: private post-date reflections with an opt-in mutual reveal.
--
-- Every entry is private to its author by default. An author can opt a single
-- entry in to `share_with_partner`; while opted in, the partner only ever sees
-- aggregate, low-risk fields (mood / energy / spark / would_see_again / tags)
-- and only once they have also shared an entry for the same date (+-1 day).
-- The free-text note and the comfort (safety) score are NEVER shared.
-- Mutual sharing is computed, never stored as a separate flag, so revoking the
-- opt-in instantly un-reveals the entry for the partner.

CREATE TABLE IF NOT EXISTS date_debriefs (
  id                 TEXT PRIMARY KEY,
  owner_uid          TEXT NOT NULL,
  partner_uid        TEXT NOT NULL,
  date_on            TEXT NOT NULL,            -- YYYY-MM-DD, the day the date happened
  date_plan_id       TEXT,                     -- optional meetup/date plan link
  mood               INTEGER NOT NULL CHECK (mood BETWEEN 1 AND 5),
  energy             INTEGER NOT NULL CHECK (energy BETWEEN 1 AND 5),
  spark              INTEGER NOT NULL CHECK (spark BETWEEN 1 AND 5),
  comfort            INTEGER NOT NULL CHECK (comfort BETWEEN 1 AND 5),
  would_see_again    TEXT NOT NULL CHECK (would_see_again IN ('yes','maybe','no')),
  tags_json          TEXT NOT NULL DEFAULT '[]',
  note               TEXT NOT NULL DEFAULT '',
  share_with_partner INTEGER NOT NULL DEFAULT 0 CHECK (share_with_partner IN (0,1)),
  safety_flag        INTEGER NOT NULL DEFAULT 0 CHECK (safety_flag IN (0,1)),
  mutual_notified_at TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);

-- One entry per member per partner per date. Re-reflecting the same date
-- updates the existing row (enforced by the API via upsert semantics).
CREATE UNIQUE INDEX IF NOT EXISTS idx_date_debriefs_unique
  ON date_debriefs(owner_uid, partner_uid, date_on);
CREATE INDEX IF NOT EXISTS idx_date_debriefs_owner
  ON date_debriefs(owner_uid, date_on DESC);
CREATE INDEX IF NOT EXISTS idx_date_debriefs_shared
  ON date_debriefs(partner_uid, share_with_partner, date_on DESC);

INSERT OR IGNORE INTO achievements (
  id, key, name, description, category, tier, icon, criteria_json, reward_json,
  xp_reward, coin_reward, is_hidden, is_seasonal,
  prerequisite_achievement_ids_json, created_at, updated_at
) VALUES
  ('achievement_debrief_first_reflection', 'debrief_first_reflection', 'After the Date', 'Log your first post-date reflection.', 'social', 'bronze', 'notebook', '{"action":"debrief_created","count":1}', '{"xp":60,"coins":10}', 60, 10, 0, 0, '[]', '2026-12-06T00:00:00.000Z', '2026-12-06T00:00:00.000Z'),
  ('achievement_debrief_five_reflections', 'debrief_five_reflections', 'Pattern Spotter', 'Log five post-date reflections.', 'social', 'silver', 'notebook', '{"action":"debrief_created","count":5}', '{"xp":180,"coins":40}', 180, 40, 0, 0, '[]', '2026-12-06T00:00:00.000Z', '2026-12-06T00:00:00.000Z'),
  ('achievement_debrief_first_mutual', 'debrief_first_mutual', 'Both Sides of the Table', 'Share a mutual post-date reflection with a match.', 'social', 'silver', 'heart', '{"action":"debrief_mutual","count":1}', '{"xp":150,"coins":35}', 150, 35, 0, 0, '[]', '2026-12-06T00:00:00.000Z', '2026-12-06T00:00:00.000Z'),
  ('achievement_debrief_streak_4', 'debrief_streak_4', 'Reflection Ritual', 'Log reflections in four different weeks.', 'social', 'gold', 'flame', '{"action":"debrief_week_streak","count":4}', '{"xp":320,"coins":70}', 320, 70, 0, 0, '[]', '2026-12-06T00:00:00.000Z', '2026-12-06T00:00:00.000Z');
