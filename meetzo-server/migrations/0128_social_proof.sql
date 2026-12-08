-- Social Proof & Spotlight Analytics
-- Profile views, spotlight features, social proof signals

CREATE TABLE IF NOT EXISTS profile_views (
  id TEXT PRIMARY KEY,
  profile_uid TEXT NOT NULL,
  viewer_uid TEXT,
  view_type TEXT NOT NULL DEFAULT 'public' CHECK(view_type IN ('public','private','anonymous')),
  source TEXT NOT NULL DEFAULT 'browse' CHECK(source IN ('browse','search','recommendation','match','spotlight')),
  created_at TEXT NOT NULL,
  FOREIGN KEY (profile_uid) REFERENCES users(uid) ON DELETE CASCADE,
  FOREIGN KEY (viewer_uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS spotlight_features (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  feature_type TEXT NOT NULL CHECK(feature_type IN ('profile','photo','story','video','moment')),
  position INTEGER NOT NULL DEFAULT 0,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  impressions INTEGER NOT NULL DEFAULT 0,
  taps INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_spotlight_features_uid ON spotlight_features(uid, is_active);
CREATE INDEX IF NOT EXISTS idx_spotlight_features_active ON spotlight_features(is_active, start_date, end_date);

CREATE TABLE IF NOT EXISTS social_proof_signals (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  signal_type TEXT NOT NULL CHECK(signal_type IN ('verified','popular','trending','featured','staff_pick','success_story')),
  score REAL NOT NULL DEFAULT 0,
  expires_at TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_social_proof_signals_uid ON social_proof_signals(uid, signal_type);
CREATE INDEX IF NOT EXISTS idx_social_proof_signals_active ON social_proof_signals(signal_type, is_active, score DESC);

CREATE TABLE IF NOT EXISTS spotlight_analytics (
  id TEXT PRIMARY KEY,
  feature_id TEXT NOT NULL,
  date TEXT NOT NULL,
  impressions INTEGER NOT NULL DEFAULT 0,
  taps INTEGER NOT NULL DEFAULT 0,
  unique_viewers INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE(feature_id, date),
  FOREIGN KEY (feature_id) REFERENCES spotlight_features(id) ON DELETE CASCADE
);
