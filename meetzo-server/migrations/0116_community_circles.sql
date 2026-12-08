-- Community Circles & Social Graph System
-- Circles, memberships, posts, events, social connections

-- Circles (Communities/Groups)
CREATE TABLE IF NOT EXISTS circles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,              -- URL-friendly identifier
  description TEXT NOT NULL,
  category TEXT NOT NULL,                 -- hobbies, lifestyle, dating, support, learning, local
  subcategory TEXT,
  tags TEXT NOT NULL DEFAULT '[]',        -- JSON array
  icon_url TEXT,
  cover_url TEXT,
  color TEXT NOT NULL DEFAULT '#6366F1',  -- Theme color
  
  -- Membership
  member_count INTEGER NOT NULL DEFAULT 0,
  max_members INTEGER,
  membership_type TEXT NOT NULL DEFAULT 'open' CHECK(membership_type IN ('open','approval','invite','private')),
  requires_verification INTEGER NOT NULL DEFAULT 0 CHECK(requires_verification IN (0,1)),
  
  -- Settings
  is_public INTEGER NOT NULL DEFAULT 1 CHECK(is_public IN (0,1)),
  is_searchable INTEGER NOT NULL DEFAULT 1 CHECK(is_searchable IN (0,1)),
  allow_member_posts INTEGER NOT NULL DEFAULT 1 CHECK(allow_member_posts IN (0,1)),
  allow_member_events INTEGER NOT NULL DEFAULT 1 CHECK(allow_member_events IN (0,1)),
  allow_member_invites INTEGER NOT NULL DEFAULT 1 CHECK(allow_member_invites IN (0,1)),
  content_moderation TEXT NOT NULL DEFAULT 'auto' CHECK(content_moderation IN ('none','auto','manual','hybrid')),
  
  -- Stats
  post_count INTEGER NOT NULL DEFAULT 0,
  event_count INTEGER NOT NULL DEFAULT 0,
  activity_score REAL NOT NULL DEFAULT 0,  -- 0-100
  engagement_rate REAL NOT NULL DEFAULT 0, -- 0-1
  
  -- Ownership
  owner_uid TEXT NOT NULL,
  admin_uids TEXT NOT NULL DEFAULT '[]',    -- JSON array
  moderator_uids TEXT NOT NULL DEFAULT '[]', -- JSON array
  
  -- Location (for local circles)
  location TEXT,                            -- JSON
  
  -- Timestamps
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_circles_slug ON circles(slug);
CREATE INDEX IF NOT EXISTS idx_circles_owner ON circles(owner_uid);
CREATE INDEX IF NOT EXISTS idx_circles_location ON circles(json_extract(location, '$.country'), json_extract(location, '$.city'));

-- Circle Members
CREATE TABLE IF NOT EXISTS circle_members (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('owner','admin','moderator','member','pending','banned')),
  joined_at TEXT NOT NULL,
  invited_by TEXT,
  last_active_at TEXT,
  post_count INTEGER NOT NULL DEFAULT 0,
  event_count INTEGER NOT NULL DEFAULT 0,
  reputation INTEGER NOT NULL DEFAULT 0,    -- Circle-specific reputation
  notifications TEXT NOT NULL DEFAULT 'all' CHECK(notifications IN ('all','mentions','none')),
  is_favorite INTEGER NOT NULL DEFAULT 0 CHECK(is_favorite IN (0,1)),
  metadata TEXT NOT NULL DEFAULT '{}',      -- JSON
  UNIQUE(circle_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_circle_members_circle ON circle_members(circle_id, role, joined_at);
CREATE INDEX IF NOT EXISTS idx_circle_members_uid ON circle_members(uid, role);

-- Circle Posts
CREATE TABLE IF NOT EXISTS circle_posts (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('text','image','video','link','poll','event','question','announcement')),
  content TEXT NOT NULL,
  media_urls TEXT NOT NULL DEFAULT '[]',    -- JSON array
  metadata TEXT NOT NULL DEFAULT '{}',      -- JSON
  poll_options TEXT,                        -- JSON array
  poll_ends_at TEXT,
  link_preview TEXT,                        -- JSON
  
  -- Engagement
  like_count INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,
  share_count INTEGER NOT NULL DEFAULT 0,
  view_count INTEGER NOT NULL DEFAULT 0,
  
  -- Moderation
  status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('published','pending','hidden','removed','flagged')),
  flagged_count INTEGER NOT NULL DEFAULT 0,
  moderated_at TEXT,
  moderated_by TEXT,
  moderation_reason TEXT,
  
  -- Timestamps
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_circle_posts_circle ON circle_posts(circle_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_circle_posts_popular ON circle_posts(circle_id, (like_count + comment_count * 2) DESC);

-- Circle Post Likes
CREATE TABLE IF NOT EXISTS circle_post_likes (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(post_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_circle_post_likes_post ON circle_post_likes(post_id);
CREATE INDEX IF NOT EXISTS idx_circle_post_likes_uid ON circle_post_likes(uid);

-- Circle Comments
CREATE TABLE IF NOT EXISTS circle_comments (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  circle_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  parent_id TEXT,                           -- For threaded replies
  content TEXT NOT NULL,
  media_urls TEXT NOT NULL DEFAULT '[]',    -- JSON array
  like_count INTEGER NOT NULL DEFAULT 0,
  reply_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('published','hidden','removed','flagged')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_circle_comments_post ON circle_comments(post_id, created_at ASC);

-- Circle Events
CREATE TABLE IF NOT EXISTS circle_events (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL,
  uid TEXT NOT NULL,                        -- Organizer
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('meetup','virtual','workshop','social','support','game','study','other')),
  start_at TEXT NOT NULL,
  end_at TEXT,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  location TEXT,                            -- JSON { type: 'physical'|'virtual', address?, coordinates?, virtual_url?, platform? }
  capacity INTEGER,
  rsvp_count INTEGER NOT NULL DEFAULT 0,
  waitlist_count INTEGER NOT NULL DEFAULT 0,
  is_public INTEGER NOT NULL DEFAULT 1 CHECK(is_public IN (0,1)),
  requires_approval INTEGER NOT NULL DEFAULT 0 CHECK(requires_approval IN (0,1)),
  tags TEXT NOT NULL DEFAULT '[]',          -- JSON array
  cover_url TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','cancelled','completed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Circle Event RSVPs
CREATE TABLE IF NOT EXISTS circle_event_rsvps (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  circle_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('going','interested','not_going','waitlist')),
  responded_at TEXT NOT NULL,
  guests INTEGER NOT NULL DEFAULT 0,
  metadata TEXT NOT NULL DEFAULT '{}',      -- JSON
  UNIQUE(event_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_circle_event_rsvps_event ON circle_event_rsvps(event_id, status);

-- Social Connections (Follow, Friend, Mentor, etc.)
CREATE TABLE IF NOT EXISTS social_connections (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,                        -- Follower/Initiator
  target_uid TEXT NOT NULL,                 -- Followed/Target
  type TEXT NOT NULL CHECK(type IN ('follow','friend','connection','mentor','mentee','crush','favorite')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','blocked')),
  initiated_by TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}',      -- JSON
  created_at TEXT NOT NULL,
  accepted_at TEXT
);

-- Social Graph Analytics (Materialized/Computed)
CREATE TABLE IF NOT EXISTS social_graph_stats (
  uid TEXT PRIMARY KEY,
  followers_count INTEGER NOT NULL DEFAULT 0,
  following_count INTEGER NOT NULL DEFAULT 0,
  friends_count INTEGER NOT NULL DEFAULT 0,
  connections_count INTEGER NOT NULL DEFAULT 0,
  mentor_count INTEGER NOT NULL DEFAULT 0,
  mentee_count INTEGER NOT NULL DEFAULT 0,
  influence_score REAL NOT NULL DEFAULT 0,  -- 0-100
  reach_score REAL NOT NULL DEFAULT 0,
  engagement_score REAL NOT NULL DEFAULT 0,
  top_circles TEXT NOT NULL DEFAULT '[]',   -- JSON
  mutual_connections INTEGER NOT NULL DEFAULT 0,
  calculated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_social_graph_stats_influence ON social_graph_stats(influence_score DESC);

-- Circle Analytics (Periodic Snapshots)
CREATE TABLE IF NOT EXISTS circle_analytics (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL,
  period TEXT NOT NULL CHECK(period IN ('day','week','month','year')),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  member_growth TEXT NOT NULL DEFAULT '[]',  -- JSON array of {date, count}
  posts_per_day REAL NOT NULL DEFAULT 0,
  comments_per_post REAL NOT NULL DEFAULT 0,
  likes_per_post REAL NOT NULL DEFAULT 0,
  active_members INTEGER NOT NULL DEFAULT 0,
  retention_rate REAL NOT NULL DEFAULT 0,
  top_posts TEXT NOT NULL DEFAULT '[]',      -- JSON
  top_members TEXT NOT NULL DEFAULT '[]',    -- JSON
  total_events INTEGER NOT NULL DEFAULT 0,
  avg_attendance REAL NOT NULL DEFAULT 0,
  upcoming_events INTEGER NOT NULL DEFAULT 0,
  content_categories TEXT NOT NULL DEFAULT '{}', -- JSON
  peak_activity_hours TEXT NOT NULL DEFAULT '[]', -- JSON array
  calculated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_circle_analytics_circle ON circle_analytics(circle_id, period, period_start DESC);

-- Insert sample circle categories (as reference data)
-- Categories: hobbies, lifestyle, dating, support, learning, local, professional, wellness, creative, gaming
