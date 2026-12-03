-- Relationship depth & discovery economics.
--
-- Matching, chat, calls, events, live rooms and the concierge already cover the
-- *transactional* half of dating. What the platform could not express is what
-- makes a person worth matching with: what they think, how they open a
-- conversation, and the parts of a profile a member only trusts with one chosen
-- match. Three capabilities, one migration:
--
--   1. Prompt answers  — a curated Q&A bank a member answers, so a profile
--      carries substance instead of a one-line bio, and so the ranker has a
--      second, semantic signal to score on.
--   2. Private albums  — photo sets that stay locked until the owner approves a
--      specific match, with an audit trail of every unlock decision.
--   3. Spotlight       — a paid, time-boxed lift in the discovery deck whose
--      effect is measurable (impressions and taps per session) instead of a
--      flag nobody reads back.
--
-- Every table is additive: no existing column is reinterpreted, and no default
-- can pretend a member answered something they never saw (see shared/common.ts
-- PROFILE_UNSET_CHOICE_COLUMNS for that rule).

-- ---------------------------------------------------------------------------
-- 1. Prompt bank + answers
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS profile_prompts (
  id            TEXT PRIMARY KEY,
  category      TEXT NOT NULL
                CHECK (category IN ('values','lifestyle','fun','ambition','love','story')),
  prompt_text   TEXT NOT NULL,
  hint          TEXT NOT NULL DEFAULT '',
  weight        INTEGER NOT NULL DEFAULT 5 CHECK (weight BETWEEN 1 AND 10),
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_profile_prompts_active
  ON profile_prompts(active, category);

-- One answer per prompt per member. UNIQUE is the whole rule: re-answering a
-- prompt updates the row rather than accumulating a second opinion nobody can
-- see.
CREATE TABLE IF NOT EXISTS profile_prompt_answers (
  id            TEXT PRIMARY KEY,
  uid           TEXT NOT NULL,
  prompt_id     TEXT NOT NULL,
  answer_text   TEXT NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'published'
                CHECK (status IN ('published','hidden','flagged')),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  UNIQUE (uid, prompt_id),
  FOREIGN KEY (prompt_id) REFERENCES profile_prompts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_prompt_answers_uid
  ON profile_prompt_answers(uid, display_order, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_prompt_answers_prompt
  ON profile_prompt_answers(prompt_id, status);
CREATE INDEX IF NOT EXISTS idx_prompt_answers_recent
  ON profile_prompt_answers(updated_at DESC);

-- A flag on an answer keeps moderation inside the same table shape the rest of
-- the moderation surface uses (status + reviewer), so an admin can moderate a
-- prompt exactly like a report appeal.
CREATE TABLE IF NOT EXISTS prompt_answer_flags (
  id          TEXT PRIMARY KEY,
  answer_id   TEXT NOT NULL,
  reporter_uid TEXT,
  reason      TEXT NOT NULL,
  detail      TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','upheld','dismissed')),
  reviewed_by TEXT,
  reviewed_at TEXT,
  created_at  TEXT NOT NULL,
  FOREIGN KEY (answer_id) REFERENCES profile_prompt_answers(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_prompt_flags_open
  ON prompt_answer_flags(status, created_at);

-- ---------------------------------------------------------------------------
-- 2. Icebreaker library
-- ---------------------------------------------------------------------------

-- Server-owned openers. Localisation is not stored here: the row carries a
-- stable id plus an English template, and clients render their own localized
-- copy keyed by it, exactly like every other label in the app. `needs_context`
-- marks the openers that only make sense once a match's interests are known.
CREATE TABLE IF NOT EXISTS icebreakers (
  id             TEXT PRIMARY KEY,
  category       TEXT NOT NULL
                 CHECK (category IN ('shared','curious','light','direct','deep')),
  vibe           TEXT NOT NULL DEFAULT 'warm'
                 CHECK (vibe IN ('warm','playful','bold','thoughtful')),
  template_text  TEXT NOT NULL,
  needs_context  INTEGER NOT NULL DEFAULT 0,
  min_intimacy   INTEGER NOT NULL DEFAULT 0 CHECK (min_intimacy BETWEEN 0 AND 3),
  weight         INTEGER NOT NULL DEFAULT 5 CHECK (weight BETWEEN 1 AND 10),
  active         INTEGER NOT NULL DEFAULT 1,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_icebreakers_active
  ON icebreakers(active, category, vibe);

-- Usage log. Kept bounded by the retention sweep so the "what actually works"
-- rollup stays cheap.
CREATE TABLE IF NOT EXISTS icebreaker_uses (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  uid            TEXT NOT NULL,
  icebreaker_id  TEXT NOT NULL,
  match_id       TEXT,
  got_reply      INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL,
  FOREIGN KEY (icebreaker_id) REFERENCES icebreakers(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_icebreaker_uses_uid
  ON icebreaker_uses(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_icebreaker_uses_id
  ON icebreaker_uses(icebreaker_id, created_at DESC);

-- Explicit thumbs up/down. This is the signal that actually improves the bank,
-- because "used" says nothing about whether the opener was any good.
CREATE TABLE IF NOT EXISTS icebreaker_feedback (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  uid            TEXT NOT NULL,
  icebreaker_id  TEXT NOT NULL,
  verdict        TEXT NOT NULL CHECK (verdict IN ('good','bad')),
  created_at     TEXT NOT NULL,
  FOREIGN KEY (icebreaker_id) REFERENCES icebreakers(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_icebreaker_feedback_unique
  ON icebreaker_feedback(uid, icebreaker_id, verdict);

-- ---------------------------------------------------------------------------
-- 3. Private albums
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS photo_albums (
  id             TEXT PRIMARY KEY,
  uid            TEXT NOT NULL,
  title          TEXT NOT NULL,
  description    TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'open'
                 CHECK (status IN ('open','archived')),
  grant_expiry_hours INTEGER NOT NULL DEFAULT 168,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  archived_at    TEXT
);

CREATE INDEX IF NOT EXISTS idx_photo_albums_uid
  ON photo_albums(uid, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS photo_album_items (
  id             TEXT PRIMARY KEY,
  album_id       TEXT NOT NULL,
  uid            TEXT NOT NULL,
  storage_key    TEXT NOT NULL,
  caption        TEXT NOT NULL DEFAULT '',
  position       INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL,
  FOREIGN KEY (album_id) REFERENCES photo_albums(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_album_items_album
  ON photo_album_items(album_id, position);

-- Consent is the product. A grant starts as `requested` (the owner asked the
-- match, or the match asked the owner), and only the *owner of the album* can
-- approve it. Revoking is unconditional and immediate.
CREATE TABLE IF NOT EXISTS photo_album_grants (
  id             TEXT PRIMARY KEY,
  album_id       TEXT NOT NULL,
  owner_uid      TEXT NOT NULL,
  grantee_uid    TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'requested'
                 CHECK (status IN ('requested','approved','declined','revoked','expired')),
  requested_by   TEXT NOT NULL,
  decided_at     TEXT,
  expires_at     TEXT,
  view_count     INTEGER NOT NULL DEFAULT 0,
  last_viewed_at TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  UNIQUE (album_id, grantee_uid),
  FOREIGN KEY (album_id) REFERENCES photo_albums(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_album_grants_owner
  ON photo_album_grants(owner_uid, status);
CREATE INDEX IF NOT EXISTS idx_album_grants_grantee
  ON photo_album_grants(grantee_uid, status);
CREATE INDEX IF NOT EXISTS idx_album_grants_expiry
  ON photo_album_grants(status, expires_at);

-- Immutable-by-convention access log: who viewed what and when. The privacy
-- control center shows the member their own rows; nothing here is ever
-- rewritten.
CREATE TABLE IF NOT EXISTS photo_album_access_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  album_id    TEXT NOT NULL,
  actor_uid   TEXT NOT NULL,
  action      TEXT NOT NULL
              CHECK (action IN ('view','request','grant','revoke','expire','add','remove')),
  granted_id  TEXT,
  created_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_album_access_album
  ON photo_album_access_log(album_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_album_access_actor
  ON photo_album_access_log(actor_uid, created_at DESC);

-- ---------------------------------------------------------------------------
-- 4. Spotlight sessions
-- ---------------------------------------------------------------------------

-- A spotlight is a *window*, not a flag. `profiles.boost_active` already models
-- a paid 1.8x boost; a spotlight is a separate, stronger, measurable product:
-- reserved slots at the top of the deck for a fixed duration, with the outcome
-- reported back so a member can see what they bought.
CREATE TABLE IF NOT EXISTS spotlight_sessions (
  id            TEXT PRIMARY KEY,
  uid           TEXT NOT NULL,
  source        TEXT NOT NULL DEFAULT 'coins'
                CHECK (source IN ('coins','plan','admin')),
  status        TEXT NOT NULL DEFAULT 'active'
                CHECK (status IN ('active','spent','cancelled','refunded')),
  duration_min  INTEGER NOT NULL CHECK (duration_min BETWEEN 30 AND 1440),
  coins_spent   INTEGER NOT NULL DEFAULT 0,
  impressions   INTEGER NOT NULL DEFAULT 0,
  taps          INTEGER NOT NULL DEFAULT 0,
  started_at    TEXT NOT NULL,
  ends_at       TEXT NOT NULL,
  ended_at      TEXT,
  created_at    TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_spotlight_active
  ON spotlight_sessions(status, ends_at);
CREATE INDEX IF NOT EXISTS idx_spotlight_uid
  ON spotlight_sessions(uid, created_at DESC);

-- A member can have only one live, unexpired session. The checkout handler
-- also serializes wallet changes in a transaction; this index is the final
-- database-level guard against concurrent starts.
CREATE UNIQUE INDEX IF NOT EXISTS idx_spotlight_one_active_per_uid
  ON spotlight_sessions(uid) WHERE status = 'active';

-- Daily rollup so the analytics tab does not have to scan sessions forever.
CREATE TABLE IF NOT EXISTS spotlight_daily (
  utc_day       TEXT NOT NULL,
  uid           TEXT NOT NULL,
  impressions   INTEGER NOT NULL DEFAULT 0,
  taps          INTEGER NOT NULL DEFAULT 0,
  sessions      INTEGER NOT NULL DEFAULT 0,
  coins_spent   INTEGER NOT NULL DEFAULT 0,
  updated_at    TEXT NOT NULL,
  PRIMARY KEY (utc_day, uid)
);

CREATE INDEX IF NOT EXISTS idx_spotlight_daily_day
  ON spotlight_daily(utc_day DESC);

-- Count at most one exposure and one profile open per viewer/session. A deck
-- refresh or repeated profile open therefore cannot inflate session totals.
CREATE TABLE IF NOT EXISTS spotlight_exposures (
  session_id TEXT NOT NULL,
  viewer_uid TEXT NOT NULL,
  utc_day    TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(session_id, viewer_uid),
  FOREIGN KEY(session_id) REFERENCES spotlight_sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS spotlight_taps (
  session_id TEXT NOT NULL,
  viewer_uid TEXT NOT NULL,
  utc_day    TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(session_id, viewer_uid),
  FOREIGN KEY(session_id) REFERENCES spotlight_sessions(id) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------
-- Seed data
-- ---------------------------------------------------------------------------

INSERT OR IGNORE INTO profile_prompts (id, category, prompt_text, hint, weight, created_at, updated_at)
VALUES
  ('values_01', 'values', 'The way to win me over is…', 'Start with something small and specific.', 9, datetime('now'), datetime('now')),
  ('values_02', 'values', 'I am looking for…', 'Say the honest version, not the polite one.', 8, datetime('now'), datetime('now')),
  ('values_03', 'values', 'My simple joys…', 'Everyday things count.', 7, datetime('now'), datetime('now')),
  ('values_04', 'values', 'I get annoyed when…', 'A real one. Everyone has one.', 6, datetime('now'), datetime('now')),
  ('values_05', 'values', 'A boundary I respect…', 'It says a lot about a person.', 5, datetime('now'), datetime('now')),
  ('lifestyle_01', 'lifestyle', 'A typical weekend for me…', 'Paint the picture.', 8, datetime('now'), datetime('now')),
  ('lifestyle_02', 'lifestyle', 'I spend too much money on…', 'Own it.', 6, datetime('now'), datetime('now')),
  ('lifestyle_03', 'lifestyle', 'My most controversial opinion…', 'Keep it legal.', 7, datetime('now'), datetime('now')),
  ('lifestyle_04', 'lifestyle', 'The one thing I cannot live without…', 'One thing only.', 5, datetime('now'), datetime('now')),
  ('fun_01', 'fun', 'I will fall for you if…', 'Make it specific to you.', 8, datetime('now'), datetime('now')),
  ('fun_02', 'fun', 'My useless talent…', 'The weirder the better.', 8, datetime('now'), datetime('now')),
  ('fun_03', 'fun', 'My most irrational fear…', 'We all have one.', 6, datetime('now'), datetime('now')),
  ('fun_04', 'fun', 'I am weirdly attracted to…', 'Bold answers welcome.', 7, datetime('now'), datetime('now')),
  ('ambition_01', 'ambition', 'This year I really want to…', 'Something you can actually do this year.', 9, datetime('now'), datetime('now')),
  ('ambition_02', 'ambition', 'The skill I am building right now…', 'Show the process, not just the result.', 6, datetime('now'), datetime('now')),
  ('ambition_03', 'ambition', 'Something I changed my mind about…', 'Growth is attractive.', 7, datetime('now'), datetime('now')),
  ('love_01', 'love', 'I feel most supported when…', 'Very actionable.', 9, datetime('now'), datetime('now')),
  ('love_02', 'love', 'A green flag I look for…', 'Say what you actually look for.', 8, datetime('now'), datetime('now')),
  ('love_03', 'love', 'The quality I most admire…', 'One word is fine, but say why.', 5, datetime('now'), datetime('now')),
  ('story_01', 'story', 'Something from my childhood…', 'A small true thing.', 7, datetime('now'), datetime('now')),
  ('story_02', 'story', 'The best trip I have taken…', 'Say what it did to you.', 8, datetime('now'), datetime('now')),
  ('story_03', 'story', 'Something I learned the hard way…', 'Everyone has one.', 6, datetime('now'), datetime('now')),
  ('story_04', 'story', 'The person who shaped me most…', 'Keep it kind.', 7, datetime('now'), datetime('now'));

INSERT OR IGNORE INTO icebreakers (id, category, vibe, template_text, needs_context, min_intimacy, weight, created_at, updated_at)
VALUES
  ('ib_shared_01', 'shared', 'warm', 'Two truths and a lie — you go first.', 0, 0, 8, datetime('now'), datetime('now')),
  ('ib_shared_02', 'shared', 'warm', 'What were you doing right before you opened this?', 0, 0, 7, datetime('now'), datetime('now')),
  ('ib_shared_03', 'shared', 'playful', 'Best meal you have had this year and why.', 0, 0, 7, datetime('now'), datetime('now')),
  ('ib_shared_04', 'shared', 'thoughtful', 'If you had a free Saturday and no plans, where would you go first?', 0, 0, 6, datetime('now'), datetime('now')),
  ('ib_curious_01', 'curious', 'warm', 'What is a hill you are willing to die on?', 0, 1, 7, datetime('now'), datetime('now')),
  ('ib_curious_02', 'curious', 'thoughtful', 'What is the last thing that genuinely surprised you?', 0, 0, 7, datetime('now'), datetime('now')),
  ('ib_curious_03', 'curious', 'playful', 'What is the most useless thing you are good at?', 0, 1, 6, datetime('now'), datetime('now')),
  ('ib_curious_04', 'curious', 'warm', 'What do you do when you need to reset?', 0, 1, 8, datetime('now'), datetime('now')),
  ('ib_context_01', 'shared', 'warm', 'Your interests caught my eye — what got you into it?', 1, 0, 9, datetime('now'), datetime('now')),
  ('ib_context_02', 'shared', 'thoughtful', 'If we both did one thing on our lists together, which should it be?', 1, 1, 8, datetime('now'), datetime('now')),
  ('ib_context_03', 'shared', 'playful', 'I need a recommendation: what should I start with first?', 1, 1, 7, datetime('now'), datetime('now')),
  ('ib_context_04', 'shared', 'bold', 'Your answers already told me a lot — now I want the full version.', 1, 2, 8, datetime('now'), datetime('now')),
  ('ib_light_01', 'light', 'playful', 'We have thirty seconds. Go.', 0, 0, 6, datetime('now'), datetime('now')),
  ('ib_light_02', 'light', 'warm', 'Good morning — what is the plan today?', 0, 0, 5, datetime('now'), datetime('now')),
  ('ib_light_03', 'light', 'playful', 'Rate your week so far out of ten. No explanation needed.', 0, 0, 5, datetime('now'), datetime('now')),
  ('ib_deep_01', 'deep', 'thoughtful', 'What does a good life look like to you?', 0, 3, 9, datetime('now'), datetime('now')),
  ('ib_deep_02', 'deep', 'thoughtful', 'What did you stop waiting for?', 0, 3, 8, datetime('now'), datetime('now')),
  ('ib_direct_01', 'direct', 'bold', 'You seem like someone worth talking to properly. Later today?', 0, 2, 7, datetime('now'), datetime('now'));
