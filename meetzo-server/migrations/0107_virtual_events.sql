-- Virtual Events Platform Tables
CREATE TABLE IF NOT EXISTS virtual_events (
    id TEXT PRIMARY KEY,
    host_uid TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    event_type TEXT NOT NULL CHECK (event_type IN ('speed_dating', 'mixer', 'workshop', 'watch_party', 'game_night', 'discussion', 'custom')),
    category TEXT NOT NULL,
    tags TEXT NOT NULL DEFAULT '[]',
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    timezone TEXT NOT NULL DEFAULT 'UTC',
    max_participants INTEGER NOT NULL DEFAULT 50,
    current_participants INTEGER NOT NULL DEFAULT 0,
    is_public INTEGER NOT NULL DEFAULT 1,
    requires_approval INTEGER NOT NULL DEFAULT 0,
    entry_fee_credits INTEGER NOT NULL DEFAULT 0,
    min_age INTEGER,
    max_age INTEGER,
    gender_preference TEXT NOT NULL DEFAULT 'any' CHECK (gender_preference IN ('any', 'men', 'women', 'non_binary')),
    location TEXT,
    thumbnail_url TEXT,
    status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'live', 'ended', 'cancelled')),
    settings TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_virtual_events_host ON virtual_events(host_uid);
CREATE INDEX IF NOT EXISTS idx_virtual_events_status ON virtual_events(status);

CREATE TABLE IF NOT EXISTS virtual_event_registrations (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'registered' CHECK (status IN ('registered', 'waitlisted', 'pending', 'attended', 'cancelled', 'no_show')),
    registered_at TEXT NOT NULL,
    attended_at TEXT,
    checked_in_at TEXT,
    feedback TEXT,
    FOREIGN KEY (event_id) REFERENCES virtual_events(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_virtual_event_regs_event ON virtual_event_registrations(event_id);
CREATE INDEX IF NOT EXISTS idx_virtual_event_regs_user ON virtual_event_registrations(user_id);
CREATE INDEX IF NOT EXISTS idx_virtual_event_regs_status ON virtual_event_registrations(status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_virtual_event_regs_unique ON virtual_event_registrations(event_id, user_id);

CREATE TABLE IF NOT EXISTS virtual_rooms (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL,
    host_uid TEXT NOT NULL,
    participants TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'live', 'ended')),
    current_activity TEXT,
    started_at TEXT,
    ended_at TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (event_id) REFERENCES virtual_events(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_virtual_rooms_event ON virtual_rooms(event_id);
CREATE INDEX IF NOT EXISTS idx_virtual_rooms_status ON virtual_rooms(status);

CREATE TABLE IF NOT EXISTS speed_dating_rounds (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL,
    round_number INTEGER NOT NULL,
    pairs TEXT NOT NULL DEFAULT '[]',
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'completed')),
    FOREIGN KEY (event_id) REFERENCES virtual_events(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_speed_dating_rounds_event ON speed_dating_rounds(event_id);
CREATE INDEX IF NOT EXISTS idx_speed_dating_rounds_status ON speed_dating_rounds(status);
