-- Meetzo Comprehensive Calls System
-- Complete 1:1 and group call management with WebRTC signaling, recording, screen sharing

-- Calls (1:1 voice/video calls)
CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL,
  caller_uid TEXT NOT NULL,
  callee_uid TEXT NOT NULL,
  call_type TEXT NOT NULL DEFAULT 'voice' CHECK(call_type IN ('voice', 'video')),
  status TEXT NOT NULL DEFAULT 'ringing' CHECK(status IN ('ringing', 'connecting', 'active', 'rejected', 'missed', 'ended', 'busy', 'failed')),
  ice_servers_json TEXT NOT NULL DEFAULT '[]',
  settings_json TEXT NOT NULL DEFAULT '{}', -- {recordingConsentRequired: true, recordingConsentGiven: false, maxDuration: 3600, allowScreenShare: true}
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  answered_at TEXT,
  ended_at TEXT,
  end_reason TEXT, -- rejected, ended_by_user, timeout, network_error, busy
  duration_seconds INTEGER,
  recording_status TEXT NOT NULL DEFAULT 'none' CHECK(recording_status IN ('none', 'recording', 'processing', 'ready', 'failed')),
  recording_url TEXT,
  recording_started_at TEXT,
  recording_stopped_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_calls_caller ON calls(caller_uid, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_calls_callee ON calls(callee_uid, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_calls_match ON calls(match_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_calls_status ON calls(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_calls_active ON calls(status) WHERE status IN ('ringing', 'connecting', 'active');

-- Call Signals (WebRTC signaling messages)
CREATE TABLE IF NOT EXISTS call_signals (
  id TEXT PRIMARY KEY,
  call_id TEXT NOT NULL,
  from_uid TEXT NOT NULL,
  to_uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('offer', 'answer', 'ice-candidate', 'renegotiate', 'mute', 'video-toggle', 'screen-share', 'quality-change', 'hangup')),
  data_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_call_signals_call ON call_signals(call_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_call_signals_to ON call_signals(to_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_call_signals_pending ON call_signals(to_uid, call_id, type) WHERE type IN ('offer', 'answer', 'ice-candidate');

-- Call Recordings Metadata
CREATE TABLE IF NOT EXISTS call_recordings (
  id TEXT PRIMARY KEY,
  call_id TEXT NOT NULL UNIQUE,
  match_id TEXT NOT NULL,
  initiator_uid TEXT NOT NULL,
  participant_uids_json TEXT NOT NULL, -- [uid1, uid2]
  call_type TEXT NOT NULL CHECK(call_type IN ('voice', 'video')),
  status TEXT NOT NULL DEFAULT 'processing' CHECK(status IN ('processing', 'ready', 'failed', 'expired')),
  file_url TEXT,
  file_size_bytes INTEGER,
  duration_seconds INTEGER,
  format TEXT NOT NULL DEFAULT 'mp4' CHECK(format IN ('mp4', 'webm', 'ogg')),
  resolution TEXT, -- e.g., "1280x720"
  bitrate_kbps INTEGER,
  consent_given_json TEXT NOT NULL DEFAULT '[]', -- [uid1, uid2] who consented
  expires_at TEXT, -- auto-delete after retention period
  processing_started_at TEXT NOT NULL DEFAULT (datetime('now')),
  processing_completed_at TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_call_recordings_call ON call_recordings(call_id);
CREATE INDEX IF NOT EXISTS idx_call_recordings_match ON call_recordings(match_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_call_recordings_initiator ON call_recordings(initiator_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_call_recordings_status ON call_recordings(status, expires_at);

-- Call Quality Metrics (for monitoring and debugging)
CREATE TABLE IF NOT EXISTS call_quality_metrics (
  id TEXT PRIMARY KEY,
  call_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  timestamp TEXT NOT NULL DEFAULT (datetime('now')),
  -- Network metrics
  rtt_ms REAL,
  jitter_ms REAL,
  packet_loss_percent REAL,
  available_bitrate_kbps REAL,
  -- Media metrics
  frames_per_second REAL,
  resolution_width INTEGER,
  resolution_height INTEGER,
  bitrate_kbps REAL,
  codec TEXT,
  -- Connection state
  connection_state TEXT CHECK(connection_state IN ('new', 'connecting', 'connected', 'disconnected', 'failed', 'closed')),
  ice_connection_state TEXT CHECK(ice_connection_state IN ('new', 'checking', 'connected', 'completed', 'failed', 'disconnected', 'closed')),
  -- Device info
  cpu_usage_percent REAL,
  memory_usage_mb REAL,
  battery_level REAL,
  network_type TEXT CHECK(network_type IN ('wifi', 'cellular', 'ethernet', 'unknown')),
  -- Raw stats for debugging
  raw_stats_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_call_quality_call ON call_quality_metrics(call_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_call_quality_uid ON call_quality_metrics(uid, timestamp DESC);

-- Group Calls (already in group_chats migration, but adding here for reference)
-- See group_chats migration for: group_chat_calls, group_chat_call_participants

-- Call Invites (for scheduled calls)
CREATE TABLE IF NOT EXISTS call_invites (
  id TEXT PRIMARY KEY,
  call_id TEXT,
  inviter_uid TEXT NOT NULL,
  invitee_uid TEXT,
  invitee_email TEXT,
  invitee_phone TEXT,
  invite_code TEXT NOT NULL UNIQUE,
  call_type TEXT NOT NULL DEFAULT 'voice' CHECK(call_type IN ('voice', 'video')),
  title TEXT,
  scheduled_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'declined', 'expired', 'cancelled')),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  responded_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_call_invites_inviter ON call_invites(inviter_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_call_invites_invitee ON call_invites(invitee_uid, status);
CREATE INDEX IF NOT EXISTS idx_call_invites_code ON call_invites(invite_code);

-- Call Blocks/Preferences (user call settings)
CREATE TABLE IF NOT EXISTS call_preferences (
  uid TEXT PRIMARY KEY,
  acceptCallsFrom TEXT NOT NULL DEFAULT 'matches' CHECK(acceptCallsFrom IN ('everyone', 'matches', 'contacts', 'none')),
  allowVideoCalls INTEGER NOT NULL DEFAULT 1 CHECK(allowVideoCalls IN (0,1)),
  allowVoiceCalls INTEGER NOT NULL DEFAULT 1 CHECK(allowVoiceCalls IN (0,1)),
  allowScreenShare INTEGER NOT NULL DEFAULT 1 CHECK(allowScreenShare IN (0,1)),
  allowRecording INTEGER NOT NULL DEFAULT 0 CHECK(allowRecording IN (0,1)),
  requireRecordingConsent INTEGER NOT NULL DEFAULT 1 CHECK(requireRecordingConsent IN (0,1)),
  autoAnswer INTEGER NOT NULL DEFAULT 0 CHECK(autoAnswer IN (0,1)),
  muteOnJoin INTEGER NOT NULL DEFAULT 1 CHECK(muteOnJoin IN (0,1)),
  videoOnJoin INTEGER NOT NULL DEFAULT 0 CHECK(videoOnJoin IN (0,1)),
  preferredQuality TEXT NOT NULL DEFAULT 'auto' CHECK(preferredQuality IN ('low', 'medium', 'high', 'auto')),
  maxCallDurationMinutes INTEGER NOT NULL DEFAULT 60 CHECK(maxCallDurationMinutes BETWEEN 5 AND 480),
  blockedUidsJson TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_call_prefs_uid ON call_preferences(uid);

-- Call History Summary (for quick stats)
CREATE TABLE IF NOT EXISTS call_history_summary (
  uid TEXT PRIMARY KEY,
  total_calls INTEGER NOT NULL DEFAULT 0,
  total_duration_seconds INTEGER NOT NULL DEFAULT 0,
  incoming_calls INTEGER NOT NULL DEFAULT 0,
  outgoing_calls INTEGER NOT NULL DEFAULT 0,
  missed_calls INTEGER NOT NULL DEFAULT 0,
  rejected_calls INTEGER NOT NULL DEFAULT 0,
  video_calls INTEGER NOT NULL DEFAULT 0,
  voice_calls INTEGER NOT NULL DEFAULT 0,
  group_calls INTEGER NOT NULL DEFAULT 0,
  last_call_at TEXT,
  last_call_type TEXT,
  last_call_with_uid TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Triggers to update call history summary
CREATE TRIGGER IF NOT EXISTS call_history_update_after_insert AFTER INSERT ON calls BEGIN
  INSERT OR IGNORE INTO call_history_summary (uid, updated_at) VALUES (NEW.caller_uid, NEW.created_at);
  INSERT OR IGNORE INTO call_history_summary (uid, updated_at) VALUES (NEW.callee_uid, NEW.created_at);

  UPDATE call_history_summary SET
    total_calls = total_calls + 1,
    outgoing_calls = outgoing_calls + 1,
    last_call_at = NEW.created_at,
    last_call_type = NEW.call_type,
    last_call_with_uid = NEW.callee_uid,
    updated_at = NEW.created_at
  WHERE uid = NEW.caller_uid;

  UPDATE call_history_summary SET
    total_calls = total_calls + 1,
    incoming_calls = incoming_calls + 1,
    last_call_at = NEW.created_at,
    last_call_type = NEW.call_type,
    last_call_with_uid = NEW.caller_uid,
    updated_at = NEW.created_at
  WHERE uid = NEW.callee_uid;
END;

CREATE TRIGGER IF NOT EXISTS call_history_update_after_status_change AFTER UPDATE OF status ON calls
WHEN NEW.status IN ('ended', 'missed', 'rejected') AND OLD.status NOT IN ('ended', 'missed', 'rejected') BEGIN
  UPDATE call_history_summary SET
    total_duration_seconds = total_duration_seconds + COALESCE(NEW.duration_seconds, 0),
    video_calls = video_calls + CASE WHEN NEW.call_type = 'video' THEN 1 ELSE 0 END,
    voice_calls = voice_calls + CASE WHEN NEW.call_type = 'voice' THEN 1 ELSE 0 END,
    missed_calls = missed_calls + CASE WHEN NEW.status = 'missed' THEN 1 ELSE 0 END,
    rejected_calls = rejected_calls + CASE WHEN NEW.status = 'rejected' THEN 1 ELSE 0 END,
    updated_at = datetime('now')
  WHERE uid = NEW.caller_uid OR uid = NEW.callee_uid;
END;

-- Call Settings Migration Helper
INSERT OR IGNORE INTO call_preferences (uid, acceptCallsFrom, allowVideoCalls, allowVoiceCalls, updated_at)
SELECT uid, 'matches', 1, 1, datetime('now') FROM profiles;
