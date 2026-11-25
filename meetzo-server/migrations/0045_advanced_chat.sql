-- Meetzo Advanced Chat Features Expansion
-- Message reactions, replies/threading, disappearing messages, message editing, read receipts, chat folders, voice messages enhancement

-- Message Reactions (emoji reactions on messages)
CREATE TABLE IF NOT EXISTS message_reactions (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  emoji TEXT NOT NULL CHECK(length(emoji) BETWEEN 1 AND 8),
  created_at TEXT NOT NULL,
  UNIQUE(message_id, uid, emoji)
);
CREATE INDEX IF NOT EXISTS idx_message_reactions_message ON message_reactions(message_id, created_at);
CREATE INDEX IF NOT EXISTS idx_message_reactions_uid ON message_reactions(uid, created_at DESC);

-- Message Replies/Threading
CREATE TABLE IF NOT EXISTS message_replies (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL, -- the reply message
  parent_message_id TEXT NOT NULL, -- the message being replied to
  match_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY(message_id) REFERENCES messages(id),
  FOREIGN KEY(parent_message_id) REFERENCES messages(id)
);
CREATE INDEX IF NOT EXISTS idx_message_replies_parent ON message_replies(parent_message_id, created_at);
CREATE INDEX IF NOT EXISTS idx_message_replies_match ON message_replies(match_id, created_at);

-- Disappearing Messages Configuration
CREATE TABLE IF NOT EXISTS disappearing_messages_config (
  match_id TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  duration_seconds INTEGER NOT NULL DEFAULT 86400 CHECK(duration_seconds IN (60, 3600, 86400, 604800)), -- 1min, 1hr, 24hr, 7days
  enabled_by_uid TEXT NOT NULL,
  enabled_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Message Edit History
CREATE TABLE IF NOT EXISTS message_edits (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL,
  previous_content TEXT NOT NULL,
  edited_by_uid TEXT NOT NULL,
  edited_at TEXT NOT NULL,
  edit_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_message_edits_message ON message_edits(message_id, edited_at DESC);

-- Read Receipts (granular per-message read status)
CREATE TABLE IF NOT EXISTS message_read_receipts (
  message_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  read_at TEXT NOT NULL,
  PRIMARY KEY(message_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_read_receipts_uid ON message_read_receipts(uid, read_at DESC);

-- Chat Folders/Organization (user-defined categories for matches)
CREATE TABLE IF NOT EXISTS chat_folders (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 50),
  color TEXT NOT NULL DEFAULT '#6366f1', -- hex color
  icon TEXT NOT NULL DEFAULT 'folder',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_system INTEGER NOT NULL DEFAULT 0 CHECK(is_system IN (0,1)), -- system folders: unread, favorites, archived
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_folders_uid ON chat_folders(uid, sort_order, name);

CREATE TABLE IF NOT EXISTS chat_folder_members (
  folder_id TEXT NOT NULL,
  match_id TEXT NOT NULL,
  added_at TEXT NOT NULL,
  PRIMARY KEY(folder_id, match_id)
);
CREATE INDEX IF NOT EXISTS idx_chat_folder_members_match ON chat_folder_members(match_id);

-- Pinned Messages in Chat
CREATE TABLE IF NOT EXISTS pinned_messages (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  pinned_by_uid TEXT NOT NULL,
  pinned_at TEXT NOT NULL,
  expires_at TEXT, -- optional expiry
  UNIQUE(match_id, message_id)
);
CREATE INDEX IF NOT EXISTS idx_pinned_messages_match ON pinned_messages(match_id, pinned_at DESC);

-- Message Mentions (@mentions in group chats/future)
CREATE TABLE IF NOT EXISTS message_mentions (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL,
  mentioned_uid TEXT NOT NULL,
  mentioned_by_uid TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_message_mentions_uid ON message_mentions(mentioned_uid, created_at DESC);

-- Chat Themes/Customization
CREATE TABLE IF NOT EXISTS chat_themes (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  match_id TEXT, -- null = global theme for all chats
  theme_name TEXT NOT NULL,
  background_type TEXT NOT NULL DEFAULT 'solid' CHECK(background_type IN ('solid', 'gradient', 'image', 'pattern')),
  background_value TEXT NOT NULL, -- hex color, gradient CSS, image URL, pattern name
  bubble_colors_json TEXT NOT NULL DEFAULT '{}', -- {sent: "#...", received: "#..."}
  font_family TEXT,
  font_size INTEGER DEFAULT 16,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK(is_default IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_themes_uid ON chat_themes(uid, match_id);

-- Voice Message Enhancements (transcription, translation, playback speed)
CREATE TABLE IF NOT EXISTS voice_message_metadata (
  message_id TEXT PRIMARY KEY,
  duration_seconds REAL NOT NULL,
  waveform_data_json TEXT, -- compressed waveform for visualization
  transcription TEXT,
  transcription_language TEXT,
  translation_json TEXT, -- {target_lang: translated_text}
  transcription_status TEXT NOT NULL DEFAULT 'pending' CHECK(transcription_status IN ('pending', 'processing', 'completed', 'failed')),
  processed_at TEXT,
  model_version TEXT
);

-- Chat Export Requests
CREATE TABLE IF NOT EXISTS chat_exports (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  match_id TEXT, -- null = all matches
  format TEXT NOT NULL DEFAULT 'json' CHECK(format IN ('json', 'txt', 'pdf', 'html')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'processing', 'ready', 'failed', 'expired')),
  file_url TEXT,
  expires_at TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_chat_exports_uid ON chat_exports(uid, requested_at DESC);

-- Message Search Index (for full-text search)
CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
  message_id UNINDEXED,
  match_id UNINDEXED,
  sender_uid UNINDEXED,
  content,
  content_rowid=message_id,
  tokenize='porter unicode61'
);

-- Trigger to keep FTS in sync
CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
  INSERT INTO messages_fts(message_id, match_id, sender_uid, content)
  VALUES (new.id, new.match_id, new.sender_uid, new.encrypted_content);
END;

CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
  INSERT INTO messages_fts(messages_fts, message_id, match_id, sender_uid, content)
  VALUES ('delete', old.id, old.match_id, old.sender_uid, old.encrypted_content);
END;

CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE ON messages BEGIN
  INSERT INTO messages_fts(messages_fts, message_id, match_id, sender_uid, content)
  VALUES ('delete', old.id, old.match_id, old.sender_uid, old.encrypted_content);
  INSERT INTO messages_fts(message_id, match_id, sender_uid, content)
  VALUES (new.id, new.match_id, new.sender_uid, new.encrypted_content);
END;