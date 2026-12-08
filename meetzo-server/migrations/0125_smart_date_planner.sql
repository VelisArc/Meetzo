-- Smart Date Planner
-- AI-powered date planning, venue suggestions, itinerary, reservations

CREATE TABLE IF NOT EXISTS date_plans (
  id TEXT PRIMARY KEY,
  uid_a TEXT NOT NULL,
  uid_b TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  planned_date TEXT NOT NULL,
  planned_time TEXT NOT NULL,
  location TEXT,
  venue_type TEXT,
  budget_range TEXT,
  status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','confirmed','completed','cancelled','declined')),
  planner_uid TEXT NOT NULL,
  invitation_accepted INTEGER NOT NULL DEFAULT 0,
  accepted_at TEXT,
  ai_suggestions TEXT NOT NULL DEFAULT '[]',
  itinerary TEXT NOT NULL DEFAULT '[]',
  reservation_details TEXT NOT NULL DEFAULT '{}',
  weather_forecast TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (uid_a) REFERENCES users(uid) ON DELETE CASCADE,
  FOREIGN KEY (uid_b) REFERENCES users(uid) ON DELETE CASCADE,
  FOREIGN KEY (planner_uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS date_venues (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  venue_type TEXT NOT NULL,
  address TEXT NOT NULL,
  city TEXT NOT NULL,
  country TEXT NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  price_range TEXT NOT NULL DEFAULT '$$' CHECK(price_range IN ('$','$$','$$$','$$$$')),
  rating REAL CHECK(rating BETWEEN 0 AND 5),
  phone TEXT,
  website TEXT,
  hours TEXT NOT NULL DEFAULT '[]',
  amenities TEXT NOT NULL DEFAULT '[]',
  is_date_friendly INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_date_venues_city ON date_venues(city, venue_type);
CREATE INDEX IF NOT EXISTS idx_date_venues_location ON date_venues(latitude, longitude);
