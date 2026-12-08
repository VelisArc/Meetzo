-- Video Calling & WebRTC Signaling
-- 1-on-1 video calls, group calls, call history, quality metrics

CREATE TABLE IF NOT EXISTS video_calls (
  id TEXT PRIMARY KEY,
  caller_uid TEXT NOT NULL,
  callee_uid TEXT,
  call_type TEXT NOT NULL CHECK(call_type IN ('video','voice','group')),
  status TEXT NOT NULL DEFAULT 'initiated' CHECK(status IN ('initiated','ringing','active','completed','missed','declined','failed')),
  room_id TEXT NOT NULL UNIQUE,
  started_at TEXT,
  ended_at TEXT,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  quality_score REAL CHECK(quality_score BETWEEN 0 AND 100),
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  FOREIGN KEY (caller_uid) REFERENCES users(uid) ON DELETE CASCADE,
  FOREIGN KEY (callee_uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_video_calls_caller ON video_calls(caller_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_video_calls_callee ON video_calls(callee_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_video_calls_room ON video_calls(room_id);

CREATE TABLE IF NOT EXISTS video_call_participants (
  id TEXT PRIMARY KEY,
  call_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  joined_at TEXT,
  left_at TEXT,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  is_muted INTEGER NOT NULL DEFAULT 0,
  is_video_off INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (call_id) REFERENCES video_calls(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE,
  UNIQUE(call_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_video_call_participants_call ON video_call_participants(call_id);

CREATE TABLE IF NOT EXISTS turn_credentials (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  username TEXT NOT NULL,
  credential TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_turn_credentials_uid ON turn_credentials(uid, expires_at);

CREATE TABLE IF NOT EXISTS call_quality_metrics (
  id TEXT PRIMARY KEY,
  call_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  bitrate_kbps REAL,
  packet_loss REAL,
  jitter_ms REAL,
  rtt_ms REAL,
  mos_score REAL CHECK(mos_score BETWEEN 1 AND 5),
  FOREIGN KEY (call_id) REFERENCES video_calls(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_call_quality_metrics_call ON call_quality_metrics(call_id, timestamp DESC);
