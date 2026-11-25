-- Meetup Concierge.
--
-- `date_safety_plans` answers "how do I stay safe on a date"; it does not help
-- two matched members agree on where and when to meet. This schema adds the
-- planning half: a moderated venue directory, weekly availability, a
-- counter-proposal lifecycle, reminders, post-date feedback and a signed
-- calendar feed.

CREATE TABLE IF NOT EXISTS meetup_venues (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  description    TEXT NOT NULL DEFAULT '',
  category       TEXT NOT NULL DEFAULT 'cafe'
                 CHECK (category IN ('cafe','restaurant','bar','park','museum','gallery','cinema','bookstore','market','walk','activity','other')),
  address        TEXT NOT NULL DEFAULT '',
  city           TEXT NOT NULL DEFAULT '',
  country        TEXT NOT NULL DEFAULT '',
  latitude       REAL,
  longitude      REAL,
  price_level    INTEGER NOT NULL DEFAULT 2 CHECK (price_level BETWEEN 1 AND 4),
  rating         REAL NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5),
  rating_count   INTEGER NOT NULL DEFAULT 0,
  photo_url      TEXT,
  website        TEXT,
  phone          TEXT,
  tags_json      TEXT NOT NULL DEFAULT '[]',
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('published','pending','hidden')),
  source         TEXT NOT NULL DEFAULT 'member' CHECK (source IN ('curated','member','partner')),
  verified       INTEGER NOT NULL DEFAULT 0,
  created_by_uid TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_meetup_venues_city
  ON meetup_venues(status, city, category);
CREATE INDEX IF NOT EXISTS idx_meetup_venues_rating
  ON meetup_venues(status, rating DESC, rating_count DESC);
CREATE INDEX IF NOT EXISTS idx_meetup_venues_creator
  ON meetup_venues(created_by_uid, created_at DESC);

CREATE TABLE IF NOT EXISTS meetup_venue_favorites (
  uid        TEXT NOT NULL,
  venue_id   TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (uid, venue_id),
  FOREIGN KEY (venue_id) REFERENCES meetup_venues(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_meetup_favorites_venue
  ON meetup_venue_favorites(venue_id);

-- Recurring weekly windows in the member's own timezone. The planner compares
-- windows in UTC minutes, so two members in different zones still see a real
-- overlap rather than a naive clock comparison.
CREATE TABLE IF NOT EXISTS meetup_availability (
  id          TEXT PRIMARY KEY,
  uid         TEXT NOT NULL,
  weekday     INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_minute INTEGER NOT NULL CHECK (start_minute BETWEEN 0 AND 1439),
  end_minute   INTEGER NOT NULL CHECK (end_minute BETWEEN 1 AND 1440),
  timezone    TEXT NOT NULL DEFAULT 'UTC',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  CHECK (start_minute < end_minute),
  UNIQUE (uid, weekday, start_minute, end_minute)
);

CREATE INDEX IF NOT EXISTS idx_meetup_availability_uid
  ON meetup_availability(uid, weekday);

CREATE TABLE IF NOT EXISTS meetup_proposals (
  id               TEXT PRIMARY KEY,
  match_id         TEXT NOT NULL,
  proposer_uid     TEXT NOT NULL,
  recipient_uid    TEXT NOT NULL,
  venue_id         TEXT,
  venue_label      TEXT NOT NULL DEFAULT '',
  venue_address    TEXT NOT NULL DEFAULT '',
  venue_url        TEXT,
  venue_latitude   REAL,
  venue_longitude  REAL,
  scheduled_at     TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 90 CHECK (duration_minutes BETWEEN 15 AND 720),
  activity         TEXT NOT NULL DEFAULT 'coffee',
  note             TEXT NOT NULL DEFAULT '',
  status           TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending','accepted','declined','cancelled','completed','no_show','expired')),
  decline_reason   TEXT,
  safety_plan_id   TEXT,
  last_actor_uid   TEXT,
  version          INTEGER NOT NULL DEFAULT 1,
  responded_at     TEXT,
  completed_at     TEXT,
  cancelled_by     TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  CHECK (proposer_uid <> recipient_uid)
);

CREATE INDEX IF NOT EXISTS idx_meetup_proposals_match
  ON meetup_proposals(match_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_meetup_proposals_recipient
  ON meetup_proposals(recipient_uid, status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_meetup_proposals_proposer
  ON meetup_proposals(proposer_uid, status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_meetup_proposals_schedule
  ON meetup_proposals(status, scheduled_at);

-- A match may have one active proposal at a time. Enforcing this in SQLite
-- closes the race between the API's friendly conflict check and two requests
-- arriving concurrently.
CREATE UNIQUE INDEX IF NOT EXISTS idx_meetup_one_pending_proposal_per_match
  ON meetup_proposals(match_id)
  WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS meetup_proposal_revisions (
  id            TEXT PRIMARY KEY,
  proposal_id   TEXT NOT NULL,
  actor_uid     TEXT NOT NULL,
  action        TEXT NOT NULL,
  from_status   TEXT,
  to_status     TEXT,
  scheduled_at  TEXT,
  venue_id      TEXT,
  venue_label   TEXT,
  note          TEXT,
  created_at    TEXT NOT NULL,
  FOREIGN KEY (proposal_id) REFERENCES meetup_proposals(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_meetup_revisions_proposal
  ON meetup_proposal_revisions(proposal_id, created_at);

CREATE TABLE IF NOT EXISTS meetup_feedback (
  id                TEXT PRIMARY KEY,
  proposal_id       TEXT NOT NULL,
  uid               TEXT NOT NULL,
  rating            INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  vibe_rating       INTEGER CHECK (vibe_rating BETWEEN 1 AND 5),
  safety_rating     INTEGER CHECK (safety_rating BETWEEN 1 AND 5),
  would_meet_again  INTEGER NOT NULL DEFAULT 0,
  note              TEXT NOT NULL DEFAULT '',
  created_at        TEXT NOT NULL,
  UNIQUE (proposal_id, uid),
  FOREIGN KEY (proposal_id) REFERENCES meetup_proposals(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_meetup_feedback_uid
  ON meetup_feedback(uid, created_at DESC);

CREATE TABLE IF NOT EXISTS meetup_proposal_reminders (
  id          TEXT PRIMARY KEY,
  proposal_id TEXT NOT NULL,
  uid         TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('t24h','t2h','followup')),
  sent_at     TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  UNIQUE (proposal_id, uid, kind),
  FOREIGN KEY (proposal_id) REFERENCES meetup_proposals(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_meetup_reminders_proposal
  ON meetup_proposal_reminders(proposal_id);

-- The raw token is shown once and only its SHA-256 hash is stored. Rotating a
-- token revokes every previously shared calendar URL for that member.
CREATE TABLE IF NOT EXISTS meetup_calendar_tokens (
  uid          TEXT PRIMARY KEY,
  token_hash   TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at   TEXT
);

CREATE INDEX IF NOT EXISTS idx_meetup_calendar_hash
  ON meetup_calendar_tokens(token_hash);
