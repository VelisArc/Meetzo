-- Social Graph & Friend Discovery
-- Friend connections, social circles, activity feed, group activities

CREATE TABLE IF NOT EXISTS friend_connections (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  friend_uid TEXT NOT NULL,
  connection_type TEXT NOT NULL DEFAULT 'friend' CHECK(connection_type IN ('friend','close_friend','acquaintance','date','ex')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','blocked','removed')),
  initiated_by TEXT NOT NULL,
  introduced_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE,
  FOREIGN KEY (friend_uid) REFERENCES users(uid) ON DELETE CASCADE,
  UNIQUE(uid, friend_uid)
);

CREATE TABLE IF NOT EXISTS social_circles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  circle_type TEXT NOT NULL DEFAULT 'interest_based' CHECK(circle_type IN ('private','public','invite_only','interest_based','location_based','event_based')),
  owner_uid TEXT NOT NULL,
  is_public INTEGER NOT NULL DEFAULT 1 CHECK(is_public IN (0,1)),
  member_count INTEGER NOT NULL DEFAULT 0,
  max_members INTEGER,
  tags TEXT NOT NULL DEFAULT '[]',
  location TEXT,
  category TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (owner_uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_social_circles_owner ON social_circles(owner_uid);
CREATE INDEX IF NOT EXISTS idx_social_circles_type ON social_circles(circle_type, is_public);

CREATE TABLE IF NOT EXISTS circle_memberships (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('owner','admin','moderator','member')),
  joined_at TEXT NOT NULL,
  FOREIGN KEY (circle_id) REFERENCES social_circles(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE,
  UNIQUE(circle_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_circle_memberships_circle ON circle_memberships(circle_id, role);

CREATE TABLE IF NOT EXISTS social_activities (
  id TEXT PRIMARY KEY,
  actor_uid TEXT NOT NULL,
  activity_type TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  title TEXT NOT NULL,
  description TEXT,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('public','friends','circles','private')),
  circle_id TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  FOREIGN KEY (actor_uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_social_activities_visibility ON social_activities(visibility, created_at DESC);

CREATE TABLE IF NOT EXISTS group_activities (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  activity_type TEXT NOT NULL,
  host_uid TEXT NOT NULL,
  location TEXT,
  scheduled_at TEXT NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 10,
  attending_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','in_progress','completed','cancelled')),
  circle_id TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (host_uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_group_activities_scheduled ON group_activities(scheduled_at, status);

CREATE TABLE IF NOT EXISTS activity_rsvps (
  id TEXT PRIMARY KEY,
  activity_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  rsvp_status TEXT NOT NULL DEFAULT 'going' CHECK(rsvp_status IN ('going','maybe','declined','waitlist')),
  responded_at TEXT NOT NULL,
  FOREIGN KEY (activity_id) REFERENCES group_activities(id) ON DELETE CASCADE,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE,
  UNIQUE(activity_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_activity_rsvps_activity ON activity_rsvps(activity_id, rsvp_status);

CREATE TABLE IF NOT EXISTS friend_recommendations (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  recommended_uid TEXT NOT NULL,
  algorithm TEXT NOT NULL,
  score REAL NOT NULL CHECK(score BETWEEN 0 AND 100),
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE,
  FOREIGN KEY (recommended_uid) REFERENCES users(uid) ON DELETE CASCADE,
  UNIQUE(uid, recommended_uid)
);

CREATE TABLE IF NOT EXISTS social_graph_stats (
  uid TEXT PRIMARY KEY,
  friend_count INTEGER NOT NULL DEFAULT 0,
  circle_memberships INTEGER NOT NULL DEFAULT 0,
  influence_score REAL NOT NULL DEFAULT 0,
  mutual_friends_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);
