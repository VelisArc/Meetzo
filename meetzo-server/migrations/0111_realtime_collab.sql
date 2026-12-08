-- Real-time Collaboration System
-- Video dates, shared activities, co-watching, virtual date spots, icebreakers, games

CREATE TABLE IF NOT EXISTS video_dates (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL,
  initiator_uid TEXT NOT NULL,
  participant_uids TEXT NOT NULL DEFAULT '[]', -- JSON array
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','waiting','active','ended','canceled','no_show')),
  scheduled_at TEXT NOT NULL,
  started_at TEXT,
  ended_at TEXT,
  duration INTEGER, -- seconds
  settings TEXT NOT NULL DEFAULT '{}', -- JSON
  activities TEXT NOT NULL DEFAULT '[]', -- JSON array
  feedback TEXT NOT NULL DEFAULT '[]', -- JSON array
  recording TEXT, -- JSON
  analytics TEXT NOT NULL DEFAULT '{}', -- JSON
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_video_dates_match ON video_dates(match_id, status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_video_dates_initiator ON video_dates(initiator_uid, status, scheduled_at DESC);
CREATE INDEX IF NOT EXISTS idx_video_dates_participants ON video_dates(participant_uids, status);

CREATE TABLE IF NOT EXISTS video_date_feedback (
  id TEXT PRIMARY KEY,
  date_id TEXT NOT NULL,
  from_uid TEXT NOT NULL,
  to_uid TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  categories TEXT NOT NULL DEFAULT '{}', -- JSON: connection, conversation, fun, comfort, authenticity
  comments TEXT,
  would_meet_again INTEGER NOT NULL DEFAULT 0 CHECK(would_meet_again IN (0,1)),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_video_date_feedback_date ON video_date_feedback(date_id);
CREATE INDEX IF NOT EXISTS idx_video_date_feedback_to ON video_date_feedback(to_uid, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_video_date_feedback ON video_date_feedback(date_id, from_uid, to_uid);

CREATE TABLE IF NOT EXISTS video_date_recordings (
  id TEXT PRIMARY KEY,
  date_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'processing' CHECK(status IN ('processing','ready','failed','expired','deleted')),
  url TEXT,
  thumbnail_url TEXT,
  duration INTEGER NOT NULL DEFAULT 0, -- seconds
  size INTEGER NOT NULL DEFAULT 0, -- bytes
  participants_consented TEXT NOT NULL DEFAULT '[]', -- JSON array
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_video_date_recordings_expires ON video_date_recordings(expires_at);

CREATE TABLE IF NOT EXISTS shared_activities (
  id TEXT PRIMARY KEY,
  date_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('game','quiz','question_deck','co_watch','playlist','drawing','collaborative')),
  state TEXT NOT NULL DEFAULT '{}', -- JSON
  participants TEXT NOT NULL DEFAULT '[]', -- JSON array
  current_turn TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shared_activities_date ON shared_activities(date_id, created_at DESC);

CREATE TABLE IF NOT EXISTS co_watch_sessions (
  id TEXT PRIMARY KEY,
  date_id TEXT NOT NULL,
  media_url TEXT NOT NULL,
  media_type TEXT NOT NULL CHECK(media_type IN ('movie','series','video','music')),
  title TEXT NOT NULL,
  current_time INTEGER NOT NULL DEFAULT 0, -- seconds
  playback_rate REAL NOT NULL DEFAULT 1.0,
  is_playing INTEGER NOT NULL DEFAULT 0 CHECK(is_playing IN (0,1)),
  participants TEXT NOT NULL DEFAULT '[]', -- JSON array
  chat_messages TEXT NOT NULL DEFAULT '[]', -- JSON array
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_co_watch_sessions_date ON co_watch_sessions(date_id, created_at DESC);

CREATE TABLE IF NOT EXISTS virtual_date_spots (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  thumbnail_url TEXT NOT NULL,
  environment_url TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('cafe','park','beach','mountain','city','space','fantasy','cozy','adventure')),
  capacity INTEGER NOT NULL DEFAULT 2,
  features TEXT NOT NULL DEFAULT '[]', -- JSON array
  is_premium INTEGER NOT NULL DEFAULT 0 CHECK(is_premium IN (0,1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_virtual_date_spots_category ON virtual_date_spots(category, is_active);

CREATE TABLE IF NOT EXISTS date_icebreakers (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL CHECK(category IN ('fun','deep','playful','hypothetical','would_you_rather','two_truths','this_or_that')),
  question TEXT NOT NULL,
  follow_ups TEXT NOT NULL DEFAULT '[]', -- JSON array
  difficulty TEXT NOT NULL DEFAULT 'easy' CHECK(difficulty IN ('easy','medium','deep')),
  tags TEXT NOT NULL DEFAULT '[]', -- JSON array
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_date_icebreakers_category ON date_icebreakers(category, is_active);

CREATE TABLE IF NOT EXISTS date_games (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  min_players INTEGER NOT NULL DEFAULT 2,
  max_players INTEGER NOT NULL DEFAULT 4,
  estimated_duration INTEGER NOT NULL DEFAULT 10, -- minutes
  rules TEXT NOT NULL DEFAULT '',
  config TEXT NOT NULL DEFAULT '{}', -- JSON
  thumbnail_url TEXT,
  category TEXT NOT NULL CHECK(category IN ('trivia','word','drawing','guessing','strategy','cooperative')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_date_games_category ON date_games(category, is_active);
