-- Live Streaming Platform
-- Live streams, viewers, gifts, chat, moderation

CREATE TABLE IF NOT EXISTS live_streams (
  id TEXT PRIMARY KEY,
  host_uid TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','live','paused','ended','cancelled')),
  viewer_count INTEGER NOT NULL DEFAULT 0,
  peak_viewer_count INTEGER NOT NULL DEFAULT 0,
  total_likes INTEGER NOT NULL DEFAULT 0,
  total_gifts REAL NOT NULL DEFAULT 0,
  started_at TEXT,
  ended_at TEXT,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  stream_key TEXT,
  is_private INTEGER NOT NULL DEFAULT 0,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (host_uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_live_streams_host ON live_streams(host_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_live_streams_status ON live_streams(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_live_streams_category ON live_streams(category, status);

CREATE TABLE IF NOT EXISTS live_stream_viewers (
  id TEXT PRIMARY KEY,
  stream_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  left_at TEXT,
  watch_duration_seconds INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (stream_id) REFERENCES live_streams(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE,
  UNIQUE(stream_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_live_stream_viewers_stream ON live_stream_viewers(stream_id, joined_at DESC);

CREATE TABLE IF NOT EXISTS live_stream_chat (
  id TEXT PRIMARY KEY,
  stream_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  message TEXT NOT NULL,
  is_moderated INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (stream_id) REFERENCES live_streams(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_live_stream_chat_stream ON live_stream_chat(stream_id, created_at DESC);

CREATE TABLE IF NOT EXISTS live_stream_gifts (
  id TEXT PRIMARY KEY,
  stream_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  gift_type TEXT NOT NULL,
  amount REAL NOT NULL CHECK(amount > 0),
  message TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (stream_id) REFERENCES live_streams(id) ON DELETE CASCADE,
  FOREIGN KEY (sender_uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_live_stream_gifts_stream ON live_stream_gifts(stream_id, created_at DESC);
