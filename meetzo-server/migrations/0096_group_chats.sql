-- Meetzo Group Chats System
-- Complete group chat implementation with messages, members, admin controls, and media

-- Group Chats (communities/circles can have associated group chats, or standalone)
CREATE TABLE IF NOT EXISTS group_chats (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
  description TEXT DEFAULT '',
  avatar_url TEXT,
  banner_url TEXT,
  type TEXT NOT NULL DEFAULT 'general' CHECK(type IN ('general', 'circle', 'event', 'interest', 'support', 'private', 'announcement')),
  creator_uid TEXT NOT NULL,
  circle_id TEXT, -- optional link to community circle
  event_id TEXT, -- optional link to event
  visibility TEXT NOT NULL DEFAULT 'private' CHECK(visibility IN ('public', 'private', 'hidden', 'invite_only')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'archived', 'deleted', 'frozen')),
  max_members INTEGER NOT NULL DEFAULT 500 CHECK(max_members BETWEEN 2 AND 5000),
  member_count INTEGER NOT NULL DEFAULT 0,
  message_count INTEGER NOT NULL DEFAULT 0,
  last_message_at TEXT,
  last_message_preview TEXT,
  settings_json TEXT NOT NULL DEFAULT '{}', -- {allowInvites: true, allowMedia: true, allowPolls: true, allowVoice: true, muteNotifications: false, requireApproval: false, ephemeralMessages: false, ephemeralDuration: 86400}
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_group_chats_creator ON group_chats(creator_uid, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_chats_circle ON group_chats(circle_id, status);
CREATE INDEX IF NOT EXISTS idx_group_chats_event ON group_chats(event_id, status);
CREATE INDEX IF NOT EXISTS idx_group_chats_visibility ON group_chats(visibility, status, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_chats_type ON group_chats(type, status, last_message_at DESC);

-- Group Chat Members
CREATE TABLE IF NOT EXISTS group_chat_members (
  id TEXT PRIMARY KEY,
  group_chat_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('owner', 'admin', 'moderator', 'member', 'muted', 'banned')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'pending', 'invited', 'left', 'removed', 'banned')),
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  left_at TEXT,
  invited_by_uid TEXT,
  last_read_at TEXT,
  last_seen_at TEXT,
  muted_until TEXT,
  notification_level TEXT NOT NULL DEFAULT 'all' CHECK(notification_level IN ('all', 'mentions', 'none')),
  custom_nickname TEXT,
  is_pinned INTEGER NOT NULL DEFAULT 0 CHECK(is_pinned IN (0,1)),
  UNIQUE(group_chat_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_group_chat_members_chat ON group_chat_members(group_chat_id, role, status, joined_at);
CREATE INDEX IF NOT EXISTS idx_group_chat_members_uid ON group_chat_members(uid, status, last_read_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_chat_members_role ON group_chat_members(group_chat_id, role, status);

-- Group Chat Messages
CREATE TABLE IF NOT EXISTS group_chat_messages (
  id TEXT PRIMARY KEY,
  group_chat_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  content_type TEXT NOT NULL DEFAULT 'text' CHECK(content_type IN ('text', 'image', 'video', 'audio', 'voice', 'file', 'sticker', 'gif', 'location', 'contact', 'poll', 'system', 'call_log', 'gift')),
  media_url TEXT,
  media_thumbnail_url TEXT,
  media_metadata_json TEXT, -- {width, height, duration, size, mime, filename, waveform}
  reply_to_message_id TEXT,
  forward_from_message_id TEXT,
  is_edited INTEGER NOT NULL DEFAULT 0 CHECK(is_edited IN (0,1)),
  is_deleted INTEGER NOT NULL DEFAULT 0 CHECK(is_deleted IN (0,1)),
  deleted_by_uid TEXT,
  deleted_at TEXT,
  is_pinned INTEGER NOT NULL DEFAULT 0 CHECK(is_pinned IN (0,1)),
  pinned_by_uid TEXT,
  pinned_at TEXT,
  expires_at TEXT, -- for ephemeral messages
  mentions_json TEXT DEFAULT '[]', -- array of mentioned uids
  reactions_json TEXT DEFAULT '{}', -- {emoji: [uid1, uid2]}
  read_by_json TEXT DEFAULT '[]', -- array of uids who read
  delivered_to_json TEXT DEFAULT '[]', -- array of uids delivered to
  metadata_json TEXT DEFAULT '{}', -- extensible: {pollId, callId, giftId, locationData, etc}
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_group_chat_messages_chat ON group_chat_messages(group_chat_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_chat_messages_sender ON group_chat_messages(sender_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_chat_messages_reply ON group_chat_messages(reply_to_message_id);
CREATE INDEX IF NOT EXISTS idx_group_chat_messages_type ON group_chat_messages(group_chat_id, content_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_chat_messages_pinned ON group_chat_messages(group_chat_id, is_pinned, pinned_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_chat_messages_expires ON group_chat_messages(expires_at) WHERE expires_at IS NOT NULL;

-- Group Chat Message Reactions (separate table for scalability)
CREATE TABLE IF NOT EXISTS group_chat_message_reactions (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  emoji TEXT NOT NULL CHECK(length(emoji) BETWEEN 1 AND 8),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(message_id, uid, emoji)
);
CREATE INDEX IF NOT EXISTS idx_gcm_reactions_message ON group_chat_message_reactions(message_id, created_at);
CREATE INDEX IF NOT EXISTS idx_gcm_reactions_uid ON group_chat_message_reactions(uid, created_at DESC);

-- Group Chat Message Replies/Threading
CREATE TABLE IF NOT EXISTS group_chat_message_replies (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL, -- the reply message
  parent_message_id TEXT NOT NULL, -- the message being replied to
  group_chat_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_gcm_replies_parent ON group_chat_message_replies(parent_message_id, created_at);
CREATE INDEX IF NOT EXISTS idx_gcm_replies_chat ON group_chat_message_replies(group_chat_id, created_at DESC);

-- Group Chat Polls
CREATE TABLE IF NOT EXISTS group_chat_polls (
  id TEXT PRIMARY KEY,
  group_chat_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  creator_uid TEXT NOT NULL,
  question TEXT NOT NULL CHECK(length(question) BETWEEN 1 AND 300),
  options_json TEXT NOT NULL, -- [{id, text, vote_count}]
  settings_json TEXT NOT NULL DEFAULT '{}', -- {allowMultiple: false, allowAddOptions: false, anonymous: true, showResults: 'always'}
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'closed', 'expired')),
  expires_at TEXT,
  total_votes INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_gcm_polls_chat ON group_chat_polls(group_chat_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gcm_polls_message ON group_chat_polls(message_id);

-- Group Chat Poll Votes
CREATE TABLE IF NOT EXISTS group_chat_poll_votes (
  id TEXT PRIMARY KEY,
  poll_id TEXT NOT NULL,
  option_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(poll_id, uid, option_id)
);
CREATE INDEX IF NOT EXISTS idx_gcm_poll_votes_poll ON group_chat_poll_votes(poll_id, option_id);
CREATE INDEX IF NOT EXISTS idx_gcm_poll_votes_uid ON group_chat_poll_votes(uid, created_at DESC);

-- Group Chat Invites
CREATE TABLE IF NOT EXISTS group_chat_invites (
  id TEXT PRIMARY KEY,
  group_chat_id TEXT NOT NULL,
  inviter_uid TEXT NOT NULL,
  invitee_uid TEXT,
  invitee_email TEXT,
  invitee_phone TEXT,
  invite_code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'declined', 'expired', 'revoked')),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  accepted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_gcm_invites_chat ON group_chat_invites(group_chat_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gcm_invites_invitee ON group_chat_invites(invitee_uid, status);
CREATE INDEX IF NOT EXISTS idx_gcm_invites_code ON group_chat_invites(invite_code);

-- Group Chat Bans/Moderation
CREATE TABLE IF NOT EXISTS group_chat_bans (
  id TEXT PRIMARY KEY,
  group_chat_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  banned_by_uid TEXT NOT NULL,
  reason TEXT,
  expires_at TEXT, -- null = permanent
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(group_chat_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_gcm_bans_chat ON group_chat_bans(group_chat_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gcm_bans_uid ON group_chat_bans(uid, expires_at);

-- Group Chat Reports
CREATE TABLE IF NOT EXISTS group_chat_reports (
  id TEXT PRIMARY KEY,
  group_chat_id TEXT NOT NULL,
  reported_uid TEXT NOT NULL,
  reporter_uid TEXT NOT NULL,
  message_id TEXT,
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 1 AND 500),
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'under_review', 'resolved', 'dismissed')),
  resolved_by_uid TEXT,
  resolved_at TEXT,
  action_taken TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_gcm_reports_chat ON group_chat_reports(group_chat_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gcm_reports_reporter ON group_chat_reports(reporter_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gcm_reports_reported ON group_chat_reports(reported_uid, status);

-- Group Chat Calls (voice/video calls within group)
CREATE TABLE IF NOT EXISTS group_chat_calls (
  id TEXT PRIMARY KEY,
  group_chat_id TEXT NOT NULL,
  host_uid TEXT NOT NULL,
  call_type TEXT NOT NULL DEFAULT 'voice' CHECK(call_type IN ('voice', 'video')),
  title TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled', 'live', 'ended', 'cancelled')),
  max_participants INTEGER NOT NULL DEFAULT 50 CHECK(max_participants BETWEEN 2 AND 100),
  participant_count INTEGER NOT NULL DEFAULT 0,
  scheduled_at TEXT,
  started_at TEXT,
  ended_at TEXT,
  recording_url TEXT,
  recording_status TEXT DEFAULT 'none' CHECK(recording_status IN ('none', 'recording', 'processing', 'ready', 'failed')),
  settings_json TEXT NOT NULL DEFAULT '{}', -- {allowScreenShare: true, allowRecording: false, muteOnEntry: true}
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_gcm_calls_chat ON group_chat_calls(group_chat_id, status, scheduled_at DESC);
CREATE INDEX IF NOT EXISTS idx_gcm_calls_host ON group_chat_calls(host_uid, status, scheduled_at DESC);

-- Group Chat Call Participants
CREATE TABLE IF NOT EXISTS group_chat_call_participants (
  id TEXT PRIMARY KEY,
  call_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'participant' CHECK(role IN ('host', 'co_host', 'participant', 'speaker', 'listener')),
  status TEXT NOT NULL DEFAULT 'invited' CHECK(status IN ('invited', 'joined', 'left', 'removed')),
  joined_at TEXT,
  left_at TEXT,
  is_muted INTEGER NOT NULL DEFAULT 1 CHECK(is_muted IN (0,1)),
  is_video_enabled INTEGER NOT NULL DEFAULT 0 CHECK(is_video_enabled IN (0,1)),
  is_screen_sharing INTEGER NOT NULL DEFAULT 0 CHECK(is_screen_sharing IN (0,1)),
  UNIQUE(call_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_gcm_call_participants_call ON group_chat_call_participants(call_id, status, joined_at);
CREATE INDEX IF NOT EXISTS idx_gcm_call_participants_uid ON group_chat_call_participants(uid, status);

-- Group Chat Media Index (for gallery view)
CREATE TABLE IF NOT EXISTS group_chat_media (
  id TEXT PRIMARY KEY,
  group_chat_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  media_type TEXT NOT NULL CHECK(media_type IN ('image', 'video', 'audio', 'file')),
  media_url TEXT NOT NULL,
  media_thumbnail_url TEXT,
  media_metadata_json TEXT, -- {width, height, duration, size, mime, filename}
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_gcm_media_chat ON group_chat_media(group_chat_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gcm_media_type ON group_chat_media(group_chat_id, media_type, created_at DESC);

-- Group Chat Links/Shared Content Index
CREATE TABLE IF NOT EXISTS group_chat_links (
  id TEXT PRIMARY KEY,
  group_chat_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT,
  description TEXT,
  thumbnail_url TEXT,
  domain TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_gcm_links_chat ON group_chat_links(group_chat_id, created_at DESC);

-- Group Chat Search Index (FTS5 for full-text search)
CREATE VIRTUAL TABLE IF NOT EXISTS group_chat_messages_fts USING fts5(
  message_id UNINDEXED,
  group_chat_id UNINDEXED,
  sender_uid UNINDEXED,
  content,
  tokenize='porter unicode61'
);

-- Triggers to keep FTS in sync
CREATE TRIGGER IF NOT EXISTS gcm_fts_ai AFTER INSERT ON group_chat_messages BEGIN
  INSERT INTO group_chat_messages_fts(rowid, message_id, group_chat_id, sender_uid, content)
  VALUES (new.rowid, new.id, new.group_chat_id, new.sender_uid, new.content);
END;

CREATE TRIGGER IF NOT EXISTS gcm_fts_ad AFTER DELETE ON group_chat_messages BEGIN
  DELETE FROM group_chat_messages_fts WHERE rowid = old.rowid;
END;

CREATE TRIGGER IF NOT EXISTS gcm_fts_au AFTER UPDATE ON group_chat_messages BEGIN
  DELETE FROM group_chat_messages_fts WHERE rowid = old.rowid;
  INSERT INTO group_chat_messages_fts(rowid, message_id, group_chat_id, sender_uid, content)
  VALUES (new.rowid, new.id, new.group_chat_id, new.sender_uid, new.content);
END;

-- Trigger to update group_chat member_count and last_message
CREATE TRIGGER IF NOT EXISTS gcm_update_chat_stats_after_insert AFTER INSERT ON group_chat_messages BEGIN
  UPDATE group_chats SET
    message_count = message_count + 1,
    last_message_at = NEW.created_at,
    last_message_preview = CASE
      WHEN NEW.content_type = 'text' THEN substr(NEW.content, 1, 100)
      WHEN NEW.content_type = 'image' THEN '📷 Photo'
      WHEN NEW.content_type = 'video' THEN '🎥 Video'
      WHEN NEW.content_type = 'audio' OR NEW.content_type = 'voice' THEN '🎵 Audio'
      WHEN NEW.content_type = 'file' THEN '📎 File'
      WHEN NEW.content_type = 'sticker' THEN '🎨 Sticker'
      WHEN NEW.content_type = 'gif' THEN '🎞️ GIF'
      WHEN NEW.content_type = 'location' THEN '📍 Location'
      WHEN NEW.content_type = 'poll' THEN '📊 Poll'
      ELSE 'New message'
    END,
    updated_at = NEW.created_at
  WHERE id = NEW.group_chat_id;
END;

CREATE TRIGGER IF NOT EXISTS gcm_update_member_count_after_insert AFTER INSERT ON group_chat_members BEGIN
  UPDATE group_chats SET
    member_count = (
      SELECT COUNT(*) FROM group_chat_members
      WHERE group_chat_id = NEW.group_chat_id AND status = 'active'
    ),
    updated_at = datetime('now')
  WHERE id = NEW.group_chat_id;
END;

CREATE TRIGGER IF NOT EXISTS gcm_update_member_count_after_update AFTER UPDATE OF status ON group_chat_members BEGIN
  UPDATE group_chats SET
    member_count = (
      SELECT COUNT(*) FROM group_chat_members
      WHERE group_chat_id = NEW.group_chat_id AND status = 'active'
    ),
    updated_at = datetime('now')
  WHERE id = NEW.group_chat_id;
END;
