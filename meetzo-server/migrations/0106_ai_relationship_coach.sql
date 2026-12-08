-- AI Relationship Coach Tables
CREATE TABLE IF NOT EXISTS ai_coach_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    messages TEXT NOT NULL DEFAULT '[]',
    context TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_coach_sessions_user ON ai_coach_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_ai_coach_sessions_status ON ai_coach_sessions(status);

CREATE TABLE IF NOT EXISTS ai_coach_preferences (
    user_id TEXT PRIMARY KEY,
    coaching_style TEXT NOT NULL DEFAULT 'supportive' CHECK (coaching_style IN ('supportive', 'direct', 'playful', 'analytical')),
    focus_areas TEXT NOT NULL DEFAULT '["messaging", "dates", "confidence"]',
    language TEXT NOT NULL DEFAULT 'en',
    notification_enabled INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
);
