-- Dedicated storage for realtime collaboration rooms.
--
-- The realtime module (src/server/realtimeCollaboration.ts) models live rooms:
-- a name, an owner, participants, a password, public/private visibility and an
-- expiry. `collaboration_sessions` is a different concept (shared documents and
-- voting) whose CHECK constraint only allows document-style types and whose
-- columns are title/owner_id/document_json/settings_json. Writing rooms into it
-- both violated the CHECK for types such as "game" or "watch_party" and lost
-- the room fields that have no column there.
--
-- Keeping the two models in separate tables preserves the document workflow
-- (voting_sessions still references collaboration_sessions) and gives rooms the
-- columns they actually use.

CREATE TABLE IF NOT EXISTS collaboration_rooms (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  owner_uid TEXT NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
  participants TEXT NOT NULL DEFAULT '[]',
  max_participants INTEGER NOT NULL DEFAULT 10,
  is_public INTEGER NOT NULL DEFAULT 0,
  password_hash TEXT,
  state TEXT NOT NULL DEFAULT '{}',
  settings TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_collaboration_rooms_owner ON collaboration_rooms(owner_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_collaboration_rooms_public ON collaboration_rooms(is_public, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_collaboration_rooms_type ON collaboration_rooms(type);
CREATE INDEX IF NOT EXISTS idx_collaboration_rooms_expiry ON collaboration_rooms(expires_at);
