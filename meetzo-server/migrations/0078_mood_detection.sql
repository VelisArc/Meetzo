-- Mood detection and wellness tracking tables

CREATE TABLE IF NOT EXISTS mood_checkins (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    mood TEXT NOT NULL,
    intensity INTEGER NOT NULL CHECK(intensity >= 1 AND intensity <= 10),
    category TEXT NOT NULL,
    note TEXT,
    triggers TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS wellness_insights (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    category TEXT NOT NULL,
    insight_type TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    priority TEXT DEFAULT 'medium',
    actionable INTEGER DEFAULT 1,
    acknowledged INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_mood_checkins_uid ON mood_checkins(uid);
CREATE INDEX IF NOT EXISTS idx_mood_checkins_created_at ON mood_checkins(created_at);
CREATE INDEX IF NOT EXISTS idx_mood_checkins_category ON mood_checkins(category);
CREATE INDEX IF NOT EXISTS idx_wellness_insights_uid ON wellness_insights(uid);
CREATE INDEX IF NOT EXISTS idx_wellness_insights_priority ON wellness_insights(priority);
CREATE INDEX IF NOT EXISTS idx_wellness_insights_acknowledged ON wellness_insights(acknowledged);
