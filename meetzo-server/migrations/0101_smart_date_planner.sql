-- Smart Date Planner & Coordination System
-- Migration 0101

-- Smart Date Plans (separate from safety date_plans table)
CREATE TABLE IF NOT EXISTS smart_date_plans (
  id TEXT PRIMARY KEY,
  initiator_uid TEXT NOT NULL,
  recipient_uid TEXT NOT NULL,
  match_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','accepted','declined','rescheduled','cancelled','completed')),
  title TEXT NOT NULL,
  description TEXT,
  venue_json TEXT,
  safety_plan_json TEXT,
  proposed_at TEXT NOT NULL,
  responded_at TEXT,
  scheduled_at TEXT,
  completed_at TEXT,
  reminders_sent INTEGER DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_smart_date_plans_initiator ON smart_date_plans(initiator_uid, status);
CREATE INDEX IF NOT EXISTS idx_smart_date_plans_recipient ON smart_date_plans(recipient_uid, status);
CREATE INDEX IF NOT EXISTS idx_smart_date_plans_match ON smart_date_plans(match_id);
CREATE INDEX IF NOT EXISTS idx_smart_date_plans_proposed ON smart_date_plans(proposed_at);

-- Smart Date Plan Messages
CREATE TABLE IF NOT EXISTS smart_date_plan_messages (
  id TEXT PRIMARY KEY,
  date_plan_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('text','venue_suggestion','time_proposal','confirmation','cancellation','running_late','arrived')),
  content TEXT NOT NULL,
  metadata_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  read_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_smart_date_messages_plan ON smart_date_plan_messages(date_plan_id, created_at);
CREATE INDEX IF NOT EXISTS idx_smart_date_messages_sender ON smart_date_plan_messages(sender_uid);

-- Scheduled Reminders
CREATE TABLE IF NOT EXISTS smart_date_reminders (
  id TEXT PRIMARY KEY,
  date_plan_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('24h','2h')),
  scheduled_for TEXT NOT NULL,
  sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_smart_reminders_due ON smart_date_reminders(scheduled_for, sent_at);

-- Safety Check-ins
CREATE TABLE IF NOT EXISTS smart_date_safety_check_ins (
  id TEXT PRIMARY KEY,
  date_plan_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'checked_in' CHECK (status IN ('checked_in','missed','emergency')),
  location_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_smart_safety_checkins_plan ON smart_date_safety_check_ins(date_plan_id);
CREATE INDEX IF NOT EXISTS idx_smart_safety_checkins_uid ON smart_date_safety_check_ins(uid, created_at);

-- Date Ratings
CREATE TABLE IF NOT EXISTS smart_date_ratings (
  id TEXT PRIMARY KEY,
  date_plan_id TEXT NOT NULL,
  rater_uid TEXT NOT NULL,
  rated_uid TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  feedback TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_smart_date_ratings_plan ON smart_date_ratings(date_plan_id);
CREATE INDEX IF NOT EXISTS idx_smart_date_ratings_rated ON smart_date_ratings(rated_uid, created_at);

-- Venues (populated from Google Places / manual curation)
CREATE TABLE IF NOT EXISTS venues (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  city TEXT,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('cafe','restaurant','bar','park','activity','museum','other')),
  price_range INTEGER CHECK (price_range BETWEEN 1 AND 4),
  rating REAL DEFAULT 0,
  review_count INTEGER DEFAULT 0,
  vibe_tags TEXT DEFAULT '[]',
  images TEXT DEFAULT '[]',
  place_id TEXT,
  opening_hours TEXT DEFAULT '{}',
  status TEXT DEFAULT 'active' CHECK (status IN ('active','inactive','closed')),
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_venues_location ON venues(latitude, longitude);
CREATE INDEX IF NOT EXISTS idx_venues_city_type ON venues(city, type);
CREATE INDEX IF NOT EXISTS idx_venues_status ON venues(status);
