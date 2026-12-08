-- Group Chats & Real-time Collaboration
-- Group chats, real-time collab, events, presence

CREATE TABLE IF NOT EXISTS group_chats (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  chat_type TEXT NOT NULL DEFAULT 'group' CHECK(chat_type IN ('group','community','couple','event')),
  owner_uid TEXT NOT NULL,
  is_private INTEGER NOT NULL DEFAULT 1,
  max_members INTEGER NOT NULL DEFAULT 100,
  member_count INTEGER NOT NULL DEFAULT 0,
  avatar_url TEXT,
  settings TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (owner_uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_group_chats_type ON group_chats(chat_type, is_private);

CREATE TABLE IF NOT EXISTS group_chat_members (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('owner','admin','moderator','member')),
  joined_at TEXT NOT NULL,
  last_read_at TEXT,
  is_muted INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (group_id) REFERENCES group_chats(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE,
  UNIQUE(group_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_group_chat_members_uid ON group_chat_members(uid);

CREATE TABLE IF NOT EXISTS realtime_collab_sessions (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  collab_type TEXT NOT NULL CHECK(collab_type IN ('whiteboard','documents','drawing','planning')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','paused')),
  data TEXT NOT NULL DEFAULT '{}',
  started_at TEXT NOT NULL,
  ended_at TEXT,
  FOREIGN KEY (group_id) REFERENCES group_chats(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_realtime_collab_sessions_group ON realtime_collab_sessions(group_id, status);

CREATE TABLE IF NOT EXISTS user_presence (
  uid TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'offline' CHECK(status IN ('online','offline','away','busy','invisible')),
  last_seen TEXT NOT NULL,
  current_activity TEXT,
  current_group_id TEXT,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
