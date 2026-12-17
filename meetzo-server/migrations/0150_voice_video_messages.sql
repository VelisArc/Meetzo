-- Voice & Video Messages Migration
-- Complete voice/video messaging system with:
-- - Voice Messages (record, send, playback, transcription)
-- - Video Messages (record, send, playback, thumbnails)
-- - Transcription jobs (ASR processing)
-- - Translation jobs (video captions, subtitles)
-- - Call sessions (WebRTC signaling)
-- - Call quality metrics (analytics)
-- - Message playback analytics
-- - User voice/video settings

-- Voice messages table
CREATE TABLE IF NOT EXISTS voice_messages (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  duration REAL NOT NULL,
  audio_url TEXT NOT NULL,
  waveform_url TEXT,
  transcript TEXT,
  transcript_language TEXT,
  transcript_confidence REAL,
  translations_json TEXT DEFAULT '{}',
  file_size INTEGER NOT NULL,
  mime_type TEXT NOT NULL,
  bitrate INTEGER NOT NULL,
  sample_rate INTEGER NOT NULL,
  channels INTEGER NOT NULL DEFAULT 1,
  encryption_key TEXT,
  iv TEXT,
  is_ephemeral INTEGER NOT NULL DEFAULT 0,
  ephemeral_duration INTEGER,
  viewed_at TEXT,
  viewed_by_json TEXT DEFAULT '[]',
  reactions_json TEXT DEFAULT '[]',
  replies_json TEXT DEFAULT '[]',
  forwarded_from TEXT,
  metadata_json TEXT DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'sending',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
  FOREIGN KEY (sender_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_voice_messages_match ON voice_messages(match_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_voice_messages_sender ON voice_messages(sender_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_voice_messages_status ON voice_messages(status);
CREATE INDEX IF NOT EXISTS idx_voice_messages_ephemeral ON voice_messages(is_ephemeral, ephemeral_duration);

-- Video messages table
CREATE TABLE IF NOT EXISTS video_messages (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  duration REAL NOT NULL,
  video_url TEXT NOT NULL,
  thumbnail_url TEXT NOT NULL,
  preview_url TEXT,
  transcript TEXT,
  transcript_language TEXT,
  transcript_confidence REAL,
  translations_json TEXT DEFAULT '{}',
  captions_json TEXT DEFAULT '[]',
  file_size INTEGER NOT NULL,
  mime_type TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  bitrate INTEGER NOT NULL,
  frame_rate REAL NOT NULL,
  codec TEXT NOT NULL,
  has_audio INTEGER NOT NULL DEFAULT 1,
  encryption_key TEXT,
  iv TEXT,
  is_ephemeral INTEGER NOT NULL DEFAULT 0,
  ephemeral_duration INTEGER,
  viewed_at TEXT,
  viewed_by_json TEXT DEFAULT '[]',
  reactions_json TEXT DEFAULT '[]',
  replies_json TEXT DEFAULT '[]',
  forwarded_from TEXT,
  metadata_json TEXT DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'sending',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
  FOREIGN KEY (sender_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_video_messages_match ON video_messages(match_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_video_messages_sender ON video_messages(sender_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_video_messages_status ON video_messages(status);
CREATE INDEX IF NOT EXISTS idx_video_messages_ephemeral ON video_messages(is_ephemeral, ephemeral_duration);

-- Transcription jobs table
CREATE TABLE IF NOT EXISTS transcription_jobs (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL,
  message_type TEXT NOT NULL CHECK(message_type IN ('voice', 'video')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'processing', 'completed', 'failed')),
  language TEXT,
  result_json TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT,
  FOREIGN KEY (message_id) REFERENCES voice_messages(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_transcription_jobs_message ON transcription_jobs(message_id);
CREATE INDEX IF NOT EXISTS idx_transcription_jobs_status ON transcription_jobs(status);
CREATE INDEX IF NOT EXISTS idx_transcription_jobs_language ON transcription_jobs(language);

-- Translation jobs table
CREATE TABLE IF NOT EXISTS translation_jobs (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL,
  message_type TEXT NOT NULL CHECK(message_type IN ('voice', 'video')),
  source_language TEXT NOT NULL,
  target_language TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'processing', 'completed', 'failed')),
  result TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT,
  FOREIGN KEY (message_id) REFERENCES voice_messages(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_translation_jobs_message ON translation_jobs(message_id);
CREATE INDEX IF NOT EXISTS idx_translation_jobs_status ON translation_jobs(status);
CREATE INDEX IF NOT EXISTS idx_translation_jobs_language_pair ON translation_jobs(source_language, target_language);

-- Call sessions table (WebRTC signaling)
CREATE TABLE IF NOT EXISTS call_sessions (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK(type IN ('voice', 'video')),
  initiator_uid TEXT NOT NULL,
  participants_json TEXT NOT NULL DEFAULT '[]',
  match_id TEXT,
  group_id TEXT,
  status TEXT NOT NULL DEFAULT 'ringing' CHECK(status IN ('ringing', 'connecting', 'active', 'paused', 'ended', 'failed', 'declined', 'missed')),
  signaling_server TEXT NOT NULL,
  ice_servers_json TEXT NOT NULL DEFAULT '[]',
  started_at TEXT,
  connected_at TEXT,
  ended_at TEXT,
  duration INTEGER NOT NULL DEFAULT 0,
  recording_url TEXT,
  recording_consent INTEGER NOT NULL DEFAULT 0,
  avg_bitrate REAL NOT NULL DEFAULT 0,
  avg_latency REAL NOT NULL DEFAULT 0,
  avg_jitter REAL NOT NULL DEFAULT 0,
  packet_loss REAL NOT NULL DEFAULT 0,
  resolution_changes INTEGER NOT NULL DEFAULT 0,
  reconnections INTEGER NOT NULL DEFAULT 0,
  quality_score REAL NOT NULL DEFAULT 0,
  ended_reason TEXT,
  metadata_json TEXT DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
  FOREIGN KEY (initiator_uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_call_sessions_initiator ON call_sessions(initiator_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_call_sessions_match ON call_sessions(match_id);
CREATE INDEX IF NOT EXISTS idx_call_sessions_group ON call_sessions(group_id);
CREATE INDEX IF NOT EXISTS idx_call_sessions_status ON call_sessions(status);

-- Call quality metrics table
CREATE TABLE IF NOT EXISTS call_quality_metrics (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  participant_uid TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  bitrate REAL NOT NULL DEFAULT 0,
  latency REAL NOT NULL DEFAULT 0,
  jitter REAL NOT NULL DEFAULT 0,
  packet_loss REAL NOT NULL DEFAULT 0,
  resolution_width INTEGER,
  resolution_height INTEGER,
  frame_rate REAL,
  cpu_usage REAL,
  memory_usage REAL,
  network_type TEXT,
  FOREIGN KEY (session_id) REFERENCES call_sessions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_call_quality_session ON call_quality_metrics(session_id, timestamp);

-- Message playbacks analytics table
CREATE TABLE IF NOT EXISTS message_playbacks (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL,
  message_type TEXT NOT NULL CHECK(message_type IN ('voice', 'video')),
  user_id TEXT NOT NULL,
  playback_duration REAL NOT NULL DEFAULT 0,
  completion_rate REAL NOT NULL DEFAULT 0 CHECK(completion_rate BETWEEN 0 AND 1),
  started_at TEXT NOT NULL,
  completed_at TEXT,
  FOREIGN KEY (message_id) REFERENCES voice_messages(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_message_playbacks_message ON message_playbacks(message_id, message_type);
CREATE INDEX IF NOT EXISTS idx_message_playbacks_user ON message_playbacks(user_id);

-- User voice/video settings table
CREATE TABLE IF NOT EXISTS voice_video_settings (
  user_id TEXT PRIMARY KEY,
  auto_play_voice INTEGER NOT NULL DEFAULT 1,
  auto_play_video INTEGER NOT NULL DEFAULT 0,
  auto_download_wifi INTEGER NOT NULL DEFAULT 1,
  auto_download_mobile INTEGER NOT NULL DEFAULT 0,
  transcription_enabled INTEGER NOT NULL DEFAULT 1,
  translation_enabled INTEGER NOT NULL DEFAULT 1,
  default_transcription_language TEXT NOT NULL DEFAULT 'en',
  default_translation_language TEXT NOT NULL DEFAULT 'en',
  ephemeral_default_duration INTEGER NOT NULL DEFAULT 0,
  encryption_enabled INTEGER NOT NULL DEFAULT 1,
  quality TEXT NOT NULL DEFAULT 'auto',
  noise_suppression INTEGER NOT NULL DEFAULT 1,
  echo_cancellation INTEGER NOT NULL DEFAULT 1,
  auto_gain_control INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_voice_video_settings_quality ON voice_video_settings(quality);

-- Message replies table (for voice/video replies)
CREATE TABLE IF NOT EXISTS message_replies (
  id TEXT PRIMARY KEY,
  parent_message_id TEXT NOT NULL,
  parent_message_type TEXT NOT NULL CHECK(parent_message_type IN ('voice', 'video')),
  user_id TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_message_replies_parent ON message_replies(parent_message_id, parent_message_type);
CREATE INDEX IF NOT EXISTS idx_message_replies_user ON message_replies(user_id, created_at DESC);