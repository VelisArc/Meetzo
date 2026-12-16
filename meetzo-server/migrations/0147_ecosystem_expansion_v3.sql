-- Migration 0147: Ecosystem Expansion v3
-- Travel trip safety check-ins, conversation momentum snapshots, and supporting indexes.

CREATE TABLE IF NOT EXISTS travel_trip_checkins (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'safe' CHECK(status IN ('safe', 'checking_in', 'delayed', 'need_help')),
  location_label TEXT,
  note TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (trip_id) REFERENCES travel_trips(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_travel_trip_checkins_trip
  ON travel_trip_checkins(trip_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_travel_trip_checkins_uid
  ON travel_trip_checkins(uid, created_at DESC);

CREATE TABLE IF NOT EXISTS connection_conversation_checkins (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  match_id TEXT NOT NULL,
  partner_uid TEXT NOT NULL,
  momentum_score INTEGER NOT NULL CHECK(momentum_score BETWEEN 0 AND 100),
  balance_ratio INTEGER NOT NULL CHECK(balance_ratio BETWEEN 0 AND 100),
  note TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_connection_conv_checkins_uid
  ON connection_conversation_checkins(uid, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_travel_trips_uid_status
  ON travel_trips(uid, status, start_date DESC);

INSERT OR IGNORE INTO _cf_migrations (name, applied_at)
VALUES ('0147_ecosystem_expansion_v3.sql', datetime('now'));
