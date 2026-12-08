-- Travel Mode
-- Location-based match expansion, travel planning, trip safety

CREATE TABLE IF NOT EXISTS travel_profiles (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  home_city TEXT,
  home_country TEXT,
  current_city TEXT,
  current_country TEXT,
  travel_mode INTEGER NOT NULL DEFAULT 0 CHECK(travel_mode IN (0,1)),
  travel_start_date TEXT,
  travel_end_date TEXT,
  destination_cities TEXT NOT NULL DEFAULT '[]',
  privacy_level TEXT NOT NULL DEFAULT 'city' CHECK(privacy_level IN ('city','country','exact','hidden')),
  auto_expand_matches INTEGER NOT NULL DEFAULT 1 CHECK(auto_expand_matches IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_travel_profiles_uid ON travel_profiles(uid);
CREATE INDEX IF NOT EXISTS idx_travel_profiles_mode ON travel_profiles(travel_mode);

CREATE TABLE IF NOT EXISTS travel_trips (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  title TEXT NOT NULL,
  destination_city TEXT NOT NULL,
  destination_country TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'leisure' CHECK(purpose IN ('leisure','business','dating','mixed')),
  status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','ongoing','completed','cancelled')),
  is_public INTEGER NOT NULL DEFAULT 0,
  companion_uids TEXT NOT NULL DEFAULT '[]',
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_travel_trips_uid ON travel_trips(uid, start_date DESC);
CREATE INDEX IF NOT EXISTS idx_travel_trips_destination ON travel_trips(destination_city, start_date);

CREATE TABLE IF NOT EXISTS travel_safety_alerts (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  alert_type TEXT NOT NULL CHECK(alert_type IN ('weather','health','security','natural_disaster','civil_unrest','travel_advisory')),
  severity TEXT NOT NULL DEFAULT 'medium' CHECK(severity IN ('low','medium','high','critical')),
  title TEXT NOT NULL,
  description TEXT,
  source TEXT NOT NULL,
  expires_at TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (trip_id) REFERENCES travel_trips(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_travel_safety_alerts_trip ON travel_safety_alerts(trip_id, is_read);
