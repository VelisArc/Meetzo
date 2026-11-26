-- Couple Space.
--
-- Matching and chat stop at the conversation; there is nowhere for two matched
-- members to keep the relationship itself: milestones, memories, a shared
-- bucket list, weekly check-ins and the small daily prompts that keep a couple
-- talking. This schema adds a private, mutually-consented space per match.
--
-- The space is never created unilaterally. One member requests it, the other
-- accepts, and only then does it become active. Both members can end it, and
-- ending it stops writes without destroying the shared history.

CREATE TABLE IF NOT EXISTS couple_spaces (
  id             TEXT PRIMARY KEY,
  match_id       TEXT NOT NULL UNIQUE,
  status         TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending','active','paused','ended')),
  title          TEXT NOT NULL DEFAULT '',
  theme          TEXT NOT NULL DEFAULT 'rose'
                 CHECK (theme IN ('rose','sunset','ocean','forest','midnight','lavender')),
  timezone       TEXT NOT NULL DEFAULT 'UTC',
  anniversary_on TEXT,
  requested_by   TEXT NOT NULL,
  activated_at   TEXT,
  ended_at       TEXT,
  ended_by       TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_couple_spaces_status
  ON couple_spaces(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_couple_spaces_activated
  ON couple_spaces(activated_at);

CREATE TABLE IF NOT EXISTS couple_members (
  space_id     TEXT NOT NULL,
  uid          TEXT NOT NULL,
  consent      TEXT NOT NULL DEFAULT 'pending'
               CHECK (consent IN ('pending','accepted','declined')),
  consented_at TEXT,
  last_seen_at TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (space_id, uid),
  FOREIGN KEY (space_id) REFERENCES couple_spaces(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_couple_members_uid
  ON couple_members(uid, space_id);

CREATE TABLE IF NOT EXISTS couple_milestones (
  id             TEXT PRIMARY KEY,
  space_id       TEXT NOT NULL,
  title          TEXT NOT NULL,
  description    TEXT NOT NULL DEFAULT '',
  category       TEXT NOT NULL DEFAULT 'other'
                 CHECK (category IN ('first_meet','first_date','first_trip','anniversary','engagement','moving_in','achievement','other')),
  happened_on    TEXT NOT NULL,
  is_anniversary INTEGER NOT NULL DEFAULT 0 CHECK (is_anniversary IN (0,1)),
  recurrence     TEXT NOT NULL DEFAULT 'none'
                 CHECK (recurrence IN ('none','monthly','yearly')),
  created_by_uid TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  FOREIGN KEY (space_id) REFERENCES couple_spaces(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_couple_milestones_space
  ON couple_milestones(space_id, happened_on DESC);
CREATE INDEX IF NOT EXISTS idx_couple_milestones_anniversary
  ON couple_milestones(space_id, is_anniversary, happened_on);

CREATE TABLE IF NOT EXISTS couple_memories (
  id             TEXT PRIMARY KEY,
  space_id       TEXT NOT NULL,
  title          TEXT NOT NULL,
  body           TEXT NOT NULL DEFAULT '',
  memory_on      TEXT NOT NULL,
  mood           TEXT NOT NULL DEFAULT 'happy'
                 CHECK (mood IN ('happy','grateful','romantic','funny','adventure','cozy','bittersweet','other')),
  place          TEXT NOT NULL DEFAULT '',
  photo_url      TEXT,
  tags_json      TEXT NOT NULL DEFAULT '[]',
  created_by_uid TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  FOREIGN KEY (space_id) REFERENCES couple_spaces(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_couple_memories_space
  ON couple_memories(space_id, memory_on DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS couple_goals (
  id             TEXT PRIMARY KEY,
  space_id       TEXT NOT NULL,
  title          TEXT NOT NULL,
  description    TEXT NOT NULL DEFAULT '',
  category       TEXT NOT NULL DEFAULT 'bucket_list'
                 CHECK (category IN ('bucket_list','travel','date_idea','home','growth','other')),
  status         TEXT NOT NULL DEFAULT 'idea'
                 CHECK (status IN ('idea','planned','in_progress','done','dropped')),
  target_on      TEXT,
  completed_at   TEXT,
  created_by_uid TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  FOREIGN KEY (space_id) REFERENCES couple_spaces(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_couple_goals_space_status
  ON couple_goals(space_id, status, target_on);
CREATE INDEX IF NOT EXISTS idx_couple_goals_target
  ON couple_goals(space_id, target_on)
  WHERE target_on IS NOT NULL;

CREATE TABLE IF NOT EXISTS couple_checkins (
  id               TEXT PRIMARY KEY,
  space_id         TEXT NOT NULL,
  uid              TEXT NOT NULL,
  week_key         TEXT NOT NULL,
  mood             TEXT NOT NULL
                   CHECK (mood IN ('great','good','okay','low','hard')),
  connection_score INTEGER NOT NULL CHECK (connection_score BETWEEN 1 AND 5),
  note             TEXT NOT NULL DEFAULT '',
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  UNIQUE (space_id, uid, week_key),
  FOREIGN KEY (space_id) REFERENCES couple_spaces(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_couple_checkins_space_week
  ON couple_checkins(space_id, week_key, uid);

CREATE TABLE IF NOT EXISTS couple_prompts (
  id         TEXT PRIMARY KEY,
  key        TEXT NOT NULL UNIQUE,
  text       TEXT NOT NULL,
  category   TEXT NOT NULL DEFAULT 'connection',
  is_active  INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS couple_prompt_answers (
  id          TEXT PRIMARY KEY,
  space_id    TEXT NOT NULL,
  prompt_id   TEXT NOT NULL,
  uid         TEXT NOT NULL,
  answer      TEXT NOT NULL,
  answer_date TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  UNIQUE (space_id, prompt_id, uid, answer_date),
  FOREIGN KEY (space_id) REFERENCES couple_spaces(id) ON DELETE CASCADE,
  FOREIGN KEY (prompt_id) REFERENCES couple_prompts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_couple_answers_space_date
  ON couple_prompt_answers(space_id, answer_date, uid);

CREATE TABLE IF NOT EXISTS couple_reminders (
  id          TEXT PRIMARY KEY,
  space_id    TEXT NOT NULL,
  uid         TEXT NOT NULL,
  kind        TEXT NOT NULL
              CHECK (kind IN ('weekly_checkin','milestone','anniversary','goal_target','daily_prompt')),
  entity_type TEXT NOT NULL DEFAULT 'space',
  entity_id   TEXT NOT NULL DEFAULT '',
  due_at      TEXT NOT NULL,
  sent_at     TEXT,
  created_at  TEXT NOT NULL,
  UNIQUE (space_id, uid, kind, entity_id, due_at),
  FOREIGN KEY (space_id) REFERENCES couple_spaces(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_couple_reminders_due
  ON couple_reminders(due_at)
  WHERE sent_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_couple_reminders_space
  ON couple_reminders(space_id, due_at);

CREATE TABLE IF NOT EXISTS couple_calendar_tokens (
  uid          TEXT PRIMARY KEY,
  token_hash   TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at   TEXT
);

CREATE INDEX IF NOT EXISTS idx_couple_calendar_hash
  ON couple_calendar_tokens(token_hash);

CREATE TABLE IF NOT EXISTS couple_activity (
  id          TEXT PRIMARY KEY,
  space_id    TEXT NOT NULL,
  actor_uid   TEXT,
  action      TEXT NOT NULL,
  entity_type TEXT NOT NULL DEFAULT 'space',
  entity_id   TEXT NOT NULL DEFAULT '',
  summary     TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  FOREIGN KEY (space_id) REFERENCES couple_spaces(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_couple_activity_space
  ON couple_activity(space_id, created_at DESC);

-- Daily prompts. The client translates `key`; `text` is the English fallback
-- for API consumers and older clients.
INSERT OR IGNORE INTO couple_prompts (id, key, text, category, is_active, created_at) VALUES
  ('couple_prompt_gratitude', 'gratitude', 'What is one small thing your partner did this week that you appreciated?', 'gratitude', 1, '2026-11-26T00:00:00.000Z'),
  ('couple_prompt_memory', 'memory', 'What is a memory of us that still makes you smile?', 'memories', 1, '2026-11-26T00:00:00.000Z'),
  ('couple_prompt_dream_trip', 'dream_trip', 'Where would you take us if distance and money did not matter?', 'future', 1, '2026-11-26T00:00:00.000Z'),
  ('couple_prompt_small_joy', 'small_joy', 'What tiny ritual should we protect as a couple?', 'connection', 1, '2026-11-26T00:00:00.000Z'),
  ('couple_prompt_proud', 'proud', 'What are you proud of that you have not told me about yet?', 'growth', 1, '2026-11-26T00:00:00.000Z'),
  ('couple_prompt_ideal_day', 'ideal_day', 'Describe our perfect ordinary day together.', 'connection', 1, '2026-11-26T00:00:00.000Z'),
  ('couple_prompt_challenge', 'challenge', 'What is one thing we could get better at together?', 'growth', 1, '2026-11-26T00:00:00.000Z'),
  ('couple_prompt_future', 'future', 'What does home feel like when you imagine it with me?', 'future', 1, '2026-11-26T00:00:00.000Z');

-- Couple achievements. They are awarded by the Couple Space module through the
-- shared grantAchievementByKey helper, so they appear in the normal rewards hub.
INSERT OR IGNORE INTO achievements (
  id, key, name, description, category, tier, icon, criteria_json, reward_json,
  xp_reward, coin_reward, is_hidden, is_seasonal,
  prerequisite_achievement_ids_json, created_at, updated_at
) VALUES
  ('achievement_couple_first_memory', 'couple_first_memory', 'Us, Remembered', 'Save your first memory in a couple space.', 'social', 'bronze', 'heart', '{"action":"couple_memory","count":1}', '{"xp":80,"coins":15}', 80, 15, 0, 0, '[]', '2026-11-26T00:00:00.000Z', '2026-11-26T00:00:00.000Z'),
  ('achievement_couple_ten_memories', 'couple_ten_memories', 'Memory Keepers', 'Save ten memories in a couple space.', 'social', 'silver', 'camera', '{"action":"couple_memory","count":10}', '{"xp":250,"coins":60}', 250, 60, 0, 0, '[]', '2026-11-26T00:00:00.000Z', '2026-11-26T00:00:00.000Z'),
  ('achievement_couple_first_goal', 'couple_first_goal', 'Better Together', 'Complete your first shared goal.', 'social', 'bronze', 'target', '{"action":"couple_goal_done","count":1}', '{"xp":100,"coins":20}', 100, 20, 0, 0, '[]', '2026-11-26T00:00:00.000Z', '2026-11-26T00:00:00.000Z'),
  ('achievement_couple_checkin_four', 'couple_checkin_four', 'Four Weeks Strong', 'Complete four weekly check-ins together.', 'social', 'silver', 'calendar', '{"action":"couple_checkin","count":4}', '{"xp":200,"coins":50}', 200, 50, 0, 0, '[]', '2026-11-26T00:00:00.000Z', '2026-11-26T00:00:00.000Z'),
  ('achievement_couple_anniversary', 'couple_anniversary', 'Another Year of Us', 'Add an anniversary to your couple space.', 'social', 'gold', 'sparkles', '{"action":"couple_anniversary","count":1}', '{"xp":300,"coins":80}', 300, 80, 0, 0, '[]', '2026-11-26T00:00:00.000Z', '2026-11-26T00:00:00.000Z');
