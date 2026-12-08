-- Group Chat & Community Messaging (Expansion Group Chats)
-- Migration 0102

-- Expansion Group Chats (separate from existing group_chats)
CREATE TABLE IF NOT EXISTS expansion_group_chats (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('circle','event','custom','support','announcement')),
  parent_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  avatar_url TEXT,
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_message_at TEXT,
  message_count INTEGER DEFAULT 0,
  member_count INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_expansion_group_chats_parent ON expansion_group_chats(parent_id, type);
CREATE INDEX IF NOT EXISTS idx_expansion_group_chats_updated ON expansion_group_chats(last_message_at DESC);

-- Expansion Group Chat Members
CREATE TABLE IF NOT EXISTS expansion_group_chat_members (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','moderator','member','muted','banned','left')),
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_read_at TEXT,
  last_message_at TEXT,
  notification_level TEXT DEFAULT 'all' CHECK (notification_level IN ('all','mentions','none')),
  is_pinned INTEGER DEFAULT 0,
  unread_count INTEGER DEFAULT 0,
  settings_json TEXT DEFAULT '{}',
  UNIQUE(chat_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_expansion_group_members_uid ON expansion_group_chat_members(uid, role);
CREATE INDEX IF NOT EXISTS idx_expansion_group_members_chat ON expansion_group_chat_members(chat_id, role);

-- Expansion Group Messages
CREATE TABLE IF NOT EXISTS expansion_group_messages (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('text','image','video','audio','file','location','poll','system','reply','forward')),
  content TEXT NOT NULL,
  media_json TEXT DEFAULT '[]',
  reply_to TEXT,
  thread_id TEXT,
  mentions_json TEXT DEFAULT '[]',
  reactions_json TEXT DEFAULT '[]',
  metadata_json TEXT DEFAULT '{}',
  status TEXT DEFAULT 'sent' CHECK (status IN ('sent','delivered','read','failed','deleted','edited')),
  edited_at TEXT,
  deleted_at TEXT,
  deleted_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expansion_group_msgs_chat ON expansion_group_messages(chat_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_expansion_group_msgs_sender ON expansion_group_messages(sender_uid);
CREATE INDEX IF NOT EXISTS idx_expansion_group_msgs_thread ON expansion_group_messages(thread_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_expansion_group_msgs_reply ON expansion_group_messages(reply_to);

-- Expansion Group Threads
CREATE TABLE IF NOT EXISTS expansion_group_threads (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  parent_message_id TEXT NOT NULL,
  title TEXT,
  participant_count INTEGER DEFAULT 0,
  message_count INTEGER DEFAULT 0,
  last_message_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expansion_group_threads_chat ON expansion_group_threads(chat_id);
CREATE INDEX IF NOT EXISTS idx_expansion_group_threads_parent ON expansion_group_threads(parent_message_id);

-- Expansion Group Polls
CREATE TABLE IF NOT EXISTS expansion_group_polls (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  message_id TEXT,
  question TEXT NOT NULL,
  options_json TEXT NOT NULL DEFAULT '[]',
  allow_multiple INTEGER DEFAULT 0,
  allow_add_options INTEGER DEFAULT 0,
  ends_at TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expansion_group_polls_chat ON expansion_group_polls(chat_id);
CREATE INDEX IF NOT EXISTS idx_expansion_group_polls_message ON expansion_group_polls(message_id);

-- Expansion Group Poll Votes
CREATE TABLE IF NOT EXISTS expansion_group_poll_votes (
  id TEXT PRIMARY KEY,
  poll_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  option_ids_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(poll_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_expansion_group_poll_votes_poll ON expansion_group_poll_votes(poll_id);

-- Expansion Message Reads (for read receipts)
CREATE TABLE IF NOT EXISTS expansion_group_message_reads (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  read_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(message_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_expansion_group_reads_uid ON expansion_group_message_reads(uid, read_at DESC);
