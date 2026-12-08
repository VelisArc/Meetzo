-- Enhanced Social Features
-- Stories, Reels, Social Graph, Feed, Recommendations, Highlights

CREATE TABLE IF NOT EXISTS stories (
  id TEXT PRIMARY KEY,
  author_uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('photo','video','text','music','poll','question','link')),
  media_url TEXT,
  thumbnail_url TEXT,
  text_content TEXT,
  background_color TEXT,
  font_style TEXT,
  music_track TEXT, -- JSON
  poll_options TEXT, -- JSON array
  question_prompt TEXT,
  link_url TEXT,
  link_preview TEXT, -- JSON
  visibility TEXT NOT NULL DEFAULT 'followers' CHECK(visibility IN ('public','followers','close_friends','custom')),
  custom_viewers TEXT NOT NULL DEFAULT '[]', -- JSON array
  close_friends_only INTEGER NOT NULL DEFAULT 0 CHECK(close_friends_only IN (0,1)),
  mentions TEXT NOT NULL DEFAULT '[]', -- JSON array
  location TEXT, -- JSON
  hashtags TEXT NOT NULL DEFAULT '[]', -- JSON array
  stickers TEXT NOT NULL DEFAULT '[]', -- JSON array
  replies_enabled INTEGER NOT NULL DEFAULT 1 CHECK(replies_enabled IN (0,1)),
  reactions_enabled INTEGER NOT NULL DEFAULT 1 CHECK(reactions_enabled IN (0,1)),
  expires_at TEXT NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
  highlight_ids TEXT NOT NULL DEFAULT '[]', -- JSON array
  stats TEXT NOT NULL DEFAULT '{"views":0,"uniqueViewers":0,"replies":0,"reactions":{},"shares":0,"exits":0,"completionRate":0}',
  moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK(moderation_status IN ('pending','approved','rejected')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stories_visibility ON stories(visibility, expires_at, moderation_status);

CREATE TABLE IF NOT EXISTS story_views (
  id TEXT PRIMARY KEY,
  story_id TEXT NOT NULL,
  viewer_uid TEXT NOT NULL,
  viewed_at TEXT NOT NULL,
  view_duration INTEGER NOT NULL DEFAULT 0,
  reacted TEXT,
  replied TEXT,
  UNIQUE(story_id, viewer_uid)
);
CREATE INDEX IF NOT EXISTS idx_story_views_story ON story_views(story_id, viewed_at DESC);
CREATE INDEX IF NOT EXISTS idx_story_views_viewer ON story_views(viewer_uid, viewed_at DESC);

CREATE TABLE IF NOT EXISTS story_replies (
  id TEXT PRIMARY KEY,
  story_id TEXT NOT NULL,
  author_uid TEXT NOT NULL,
  content TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'text' CHECK(type IN ('text','photo','voice','reaction')),
  media_url TEXT,
  parent_id TEXT,
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_story_replies_story ON story_replies(story_id, created_at DESC);

CREATE TABLE IF NOT EXISTS reels (
  id TEXT PRIMARY KEY,
  author_uid TEXT NOT NULL,
  video_url TEXT NOT NULL,
  thumbnail_url TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  hashtags TEXT NOT NULL DEFAULT '[]',
  mentions TEXT NOT NULL DEFAULT '[]',
  music_track TEXT, -- JSON
  effects TEXT NOT NULL DEFAULT '[]',
  filters TEXT NOT NULL DEFAULT '[]',
  duration INTEGER NOT NULL DEFAULT 15,
  aspect_ratio TEXT NOT NULL DEFAULT '9:16' CHECK(aspect_ratio IN ('9:16','16:9','1:1','4:5')),
  visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('public','followers','close_friends')),
  allow_remix INTEGER NOT NULL DEFAULT 1 CHECK(allow_remix IN (0,1)),
  allow_duet INTEGER NOT NULL DEFAULT 1 CHECK(allow_duet IN (0,1)),
  allow_download INTEGER NOT NULL DEFAULT 1 CHECK(allow_download IN (0,1)),
  location TEXT, -- JSON
  stats TEXT NOT NULL DEFAULT '{"views":0,"likes":0,"comments":0,"shares":0,"saves":0,"remixes":0,"duets":0,"avgWatchTime":0,"completionRate":0,"viralityScore":0}',
  moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK(moderation_status IN ('pending','approved','rejected','flagged')),
  remix_parent_id TEXT,
  duet_parent_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reels_author ON reels(author_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reels_feed ON reels(moderation_status, visibility, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reels_hashtags ON reels(hashtags, created_at DESC);

CREATE TABLE IF NOT EXISTS reel_views (
  id TEXT PRIMARY KEY,
  reel_id TEXT NOT NULL,
  viewer_uid TEXT NOT NULL,
  watched_at TEXT NOT NULL,
  watch_duration INTEGER NOT NULL DEFAULT 0,
  completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN (0,1)),
  liked INTEGER NOT NULL DEFAULT 0 CHECK(liked IN (0,1)),
  UNIQUE(reel_id, viewer_uid)
);
CREATE INDEX IF NOT EXISTS idx_reel_views_reel ON reel_views(reel_id, watched_at DESC);

CREATE TABLE IF NOT EXISTS reel_likes (
  id TEXT PRIMARY KEY,
  reel_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(reel_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_reel_likes_reel ON reel_likes(reel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reel_likes_user ON reel_likes(uid, created_at DESC);

CREATE TABLE IF NOT EXISTS reel_comments (
  id TEXT PRIMARY KEY,
  reel_id TEXT NOT NULL,
  author_uid TEXT NOT NULL,
  content TEXT NOT NULL,
  parent_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_reel_comments_reel ON reel_comments(reel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reel_comments_parent ON reel_comments(parent_id, created_at DESC);

CREATE TABLE IF NOT EXISTS social_connections (
  id TEXT PRIMARY KEY,
  follower_uid TEXT NOT NULL,
  following_uid TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','blocked','muted')),
  is_close_friend INTEGER NOT NULL DEFAULT 0 CHECK(is_close_friend IN (0,1)),
  notifications_enabled INTEGER NOT NULL DEFAULT 1 CHECK(notifications_enabled IN (0,1)),
  created_at TEXT NOT NULL,
  accepted_at TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE(follower_uid, following_uid)
);
CREATE INDEX IF NOT EXISTS idx_social_connections_follower ON social_connections(follower_uid, status, accepted_at DESC);
CREATE INDEX IF NOT EXISTS idx_social_connections_following ON social_connections(following_uid, status, accepted_at DESC);
CREATE INDEX IF NOT EXISTS idx_social_connections_close_friends ON social_connections(follower_uid, is_close_friend, status);

CREATE TABLE IF NOT EXISTS feed_items (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL, -- recipient
  source_uid TEXT NOT NULL, -- actor
  type TEXT NOT NULL CHECK(type IN ('story','reel','post','match','achievement','event','creator_content','shared_content')),
  entity_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  action TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}',
  score INTEGER NOT NULL DEFAULT 0,
  inserted_at TEXT NOT NULL,
  expires_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_feed_items_uid ON feed_items(uid, inserted_at DESC, score DESC);
CREATE INDEX IF NOT EXISTS idx_feed_items_expires ON feed_items(expires_at) WHERE expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS social_recommendations (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  recommended_uid TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('mutual_friends','shared_interests','same_location','similar_activity','creator','contact_sync','engagement')),
  score INTEGER NOT NULL DEFAULT 0,
  reasons TEXT NOT NULL DEFAULT '[]',
  mutual_connections INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  dismissed_at TEXT,
  UNIQUE(uid, recommended_uid)
);
CREATE INDEX IF NOT EXISTS idx_social_recommendations_uid ON social_recommendations(uid, score DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS story_highlights (
  id TEXT PRIMARY KEY,
  author_uid TEXT NOT NULL,
  name TEXT NOT NULL,
  cover_story_id TEXT NOT NULL,
  story_ids TEXT NOT NULL DEFAULT '[]', -- JSON array
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_feed (
  id TEXT PRIMARY KEY,
  actor_uid TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK(target_type IN ('user','story','reel','post','match','event','creator')),
  target_id TEXT NOT NULL,
  target_uid TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('public','followers','private')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_feed_actor ON activity_feed(actor_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_feed_target ON activity_feed(target_type, target_id, created_at DESC);
