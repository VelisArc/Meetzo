-- Social Graph & Friend Discovery Database Tables
-- Comprehensive social network layer: friends, circles, activities, group events

-- Friend Connections
CREATE TABLE IF NOT EXISTS friend_connections (
  id TEXT PRIMARY KEY,
  requester_uid TEXT NOT NULL,
  addressee_uid TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'declined', 'blocked')),
  connection_type TEXT NOT NULL DEFAULT 'friend' CHECK(connection_type IN ('friend', 'close_friend', 'acquaintance', 'date', 'ex')),
  initiated_at TEXT NOT NULL,
  responded_at TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  UNIQUE(requester_uid, addressee_uid)
);
CREATE INDEX IF NOT EXISTS idx_friend_connections_requester ON friend_connections(requester_uid, status, initiated_at DESC);
CREATE INDEX IF NOT EXISTS idx_friend_connections_addressee ON friend_connections(addressee_uid, status, initiated_at DESC);
CREATE INDEX IF NOT EXISTS idx_friend_connections_mutual ON friend_connections(status, requester_uid, addressee_uid);

-- Social Circles (Groups/Communities)
CREATE TABLE IF NOT EXISTS social_circles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  owner_uid TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'private' CHECK(type IN ('private', 'public', 'invite_only', 'interest_based', 'location_based', 'event_based')),
  category TEXT NOT NULL DEFAULT 'other' CHECK(category IN ('hobby', 'professional', 'dating', 'support', 'activity', 'community', 'other')),
  member_count INTEGER NOT NULL DEFAULT 0,
  max_members INTEGER,
  is_verified INTEGER NOT NULL DEFAULT 0,
  tags_json TEXT NOT NULL DEFAULT '[]',
  location TEXT,
  latitude REAL,
  longitude REAL,
  radius_km REAL,
  cover_image_url TEXT,
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_social_circles_owner ON social_circles(owner_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_social_circles_category ON social_circles(category, member_count DESC);
CREATE INDEX IF NOT EXISTS idx_social_circles_type ON social_circles(type, is_verified DESC, member_count DESC);
CREATE INDEX IF NOT EXISTS idx_social_circles_location ON social_circles(latitude, longitude, radius_km);
CREATE INDEX IF NOT EXISTS idx_social_circles_tags ON social_circles(tags_json);

-- Circle Memberships
CREATE TABLE IF NOT EXISTS circle_memberships (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL,
  user_uid TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('owner', 'admin', 'moderator', 'member')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'pending', 'invited', 'banned', 'left')),
  joined_at TEXT NOT NULL,
  invited_by TEXT,
  notification_level TEXT NOT NULL DEFAULT 'all' CHECK(notification_level IN ('all', 'mentions', 'none')),
  UNIQUE(circle_id, user_uid)
);
CREATE INDEX IF NOT EXISTS idx_circle_memberships_circle ON circle_memberships(circle_id, status, role);
CREATE INDEX IF NOT EXISTS idx_circle_memberships_user ON circle_memberships(user_uid, status, joined_at DESC);

-- Social Activities (Activity Feed)
CREATE TABLE IF NOT EXISTS social_activities (
  id TEXT PRIMARY KEY,
  user_uid TEXT NOT NULL,
  activity_type TEXT NOT NULL CHECK(activity_type IN ('profile_update', 'photo_added', 'match_made', 'event_joined', 'circle_joined', 'friend_added', 'achievement', 'moment_shared', 'review_written', 'gift_sent')),
  title TEXT NOT NULL,
  description TEXT,
  entity_type TEXT,
  entity_id TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('public', 'friends', 'circles', 'private')),
  circle_ids_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_social_activities_user ON social_activities(user_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_social_activities_visibility ON social_activities(visibility, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_social_activities_circles ON social_activities(circle_ids_json);
CREATE INDEX IF NOT EXISTS idx_social_activities_entity ON social_activities(entity_type, entity_id);

-- Group Activities (Events within circles)
CREATE TABLE IF NOT EXISTS group_activities (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL,
  organizer_uid TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  activity_type TEXT NOT NULL CHECK(activity_type IN ('meetup', 'virtual_event', 'game_night', 'study_group', 'workout', 'dinner', 'travel', 'volunteer', 'workshop', 'other')),
  scheduled_at TEXT NOT NULL,
  duration_minutes INTEGER,
  location TEXT,
  latitude REAL,
  longitude REAL,
  is_virtual INTEGER NOT NULL DEFAULT 0,
  virtual_link TEXT,
  max_attendees INTEGER,
  current_attendees INTEGER NOT NULL DEFAULT 0,
  rsvp_deadline TEXT,
  cost REAL,
  currency TEXT NOT NULL DEFAULT 'USD',
  tags_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned', 'active', 'completed', 'cancelled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_group_activities_circle ON group_activities(circle_id, status, scheduled_at ASC);
CREATE INDEX IF NOT EXISTS idx_group_activities_organizer ON group_activities(organizer_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_activities_scheduled ON group_activities(scheduled_at, status);
CREATE INDEX IF NOT EXISTS idx_group_activities_location ON group_activities(latitude, longitude);

-- Activity RSVPs
CREATE TABLE IF NOT EXISTS activity_rsvps (
  id TEXT PRIMARY KEY,
  activity_id TEXT NOT NULL,
  user_uid TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'interested' CHECK(status IN ('going', 'interested', 'not_going', 'waitlist')),
  guests INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  responded_at TEXT NOT NULL,
  UNIQUE(activity_id, user_uid)
);
CREATE INDEX IF NOT EXISTS idx_activity_rsvps_activity ON activity_rsvps(activity_id, status);
CREATE INDEX IF NOT EXISTS idx_activity_rsvps_user ON activity_rsvps(user_uid, responded_at DESC);

-- Friend Recommendations Cache (for performance)
CREATE TABLE IF NOT EXISTS friend_recommendations (
  user_uid TEXT NOT NULL,
  target_uid TEXT NOT NULL,
  reason TEXT NOT NULL CHECK(reason IN ('mutual_friends', 'shared_interests', 'same_circle', 'same_location', 'similar_lifestyle', 'mutual_matches', 'contact_sync', 'alumni', 'workplace')),
  score REAL NOT NULL CHECK(score BETWEEN 0 AND 100),
  mutual_friends_json TEXT NOT NULL DEFAULT '[]',
  shared_interests_json TEXT NOT NULL DEFAULT '[]',
  shared_circles_json TEXT NOT NULL DEFAULT '[]',
  explanation TEXT NOT NULL,
  computed_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY(user_uid, target_uid)
);
CREATE INDEX IF NOT EXISTS idx_friend_recs_user ON friend_recommendations(user_uid, score DESC, computed_at DESC);
CREATE INDEX IF NOT EXISTS idx_friend_recs_expires ON friend_recommendations(expires_at);

-- Social Graph Stats (cached for performance)
CREATE TABLE IF NOT EXISTS social_graph_stats (
  uid TEXT PRIMARY KEY,
  friend_count INTEGER NOT NULL DEFAULT 0,
  pending_requests INTEGER NOT NULL DEFAULT 0,
  sent_requests INTEGER NOT NULL DEFAULT 0,
  circle_count INTEGER NOT NULL DEFAULT 0,
  circle_memberships INTEGER NOT NULL DEFAULT 0,
  mutual_friends_json TEXT NOT NULL DEFAULT '{}',
  influence_score REAL NOT NULL DEFAULT 0,
  last_computed TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_social_stats_influence ON social_graph_stats(influence_score DESC);
