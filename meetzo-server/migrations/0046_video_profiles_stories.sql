-- Meetzo Video Profiles & Stories Expansion
-- Video profiles, stories, live streaming, video dating events

-- Video Profiles (short video clips on profile)
CREATE TABLE IF NOT EXISTS video_profiles (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  video_url TEXT NOT NULL,
  thumbnail_url TEXT NOT NULL,
  duration_seconds REAL NOT NULL CHECK(duration_seconds BETWEEN 3 AND 60),
  display_order INTEGER NOT NULL DEFAULT 0,
  caption TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'processing')),
  moderation_flags_json TEXT NOT NULL DEFAULT '[]',
  views_count INTEGER NOT NULL DEFAULT 0,
  likes_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  approved_at TEXT,
  approved_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_video_profiles_uid ON video_profiles(uid, display_order, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_video_profiles_status ON video_profiles(status, created_at);

-- Video Profile Likes
CREATE TABLE IF NOT EXISTS video_profile_likes (
  video_id TEXT NOT NULL,
  uid TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(video_id, uid)
);
CREATE INDEX IF NOT EXISTS idx_video_profile_likes_uid ON video_profile_likes(uid, created_at DESC);

-- Stories (24-hour ephemeral content)
CREATE TABLE IF NOT EXISTS stories (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  media_url TEXT NOT NULL,
  media_type TEXT NOT NULL CHECK(media_type IN ('image', 'video')),
  thumbnail_url TEXT,
  duration_seconds REAL, -- for videos
  caption TEXT DEFAULT '',
  background_color TEXT,
  text_overlays_json TEXT NOT NULL DEFAULT '[]', -- [{text, x, y, color, font, animation}]
  stickers_json TEXT NOT NULL DEFAULT '[]', -- [{sticker_id, x, y, scale, rotation}]
  music_json TEXT, -- {track_id, title, artist, start_time, duration}
  location_text TEXT,
  location_lat REAL,
  location_lon REAL,
  visibility TEXT NOT NULL DEFAULT 'matches' CHECK(visibility IN ('public', 'matches', 'close_friends', 'custom')),
  custom_viewers_json TEXT NOT NULL DEFAULT '[]', -- array of uids when visibility='custom'
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'expired', 'deleted', 'hidden')),
  view_count INTEGER NOT NULL DEFAULT 0,
  reply_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_stories_uid ON stories(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stories_active ON stories(status, expires_at) WHERE status='active';
CREATE INDEX IF NOT EXISTS idx_stories_visibility ON stories(visibility, created_at DESC);

-- Story Views (who viewed the story)
CREATE TABLE IF NOT EXISTS story_views (
  story_id TEXT NOT NULL,
  viewer_uid TEXT NOT NULL,
  viewed_at TEXT NOT NULL,
  PRIMARY KEY(story_id, viewer_uid)
);
CREATE INDEX IF NOT EXISTS idx_story_views_viewer ON story_views(viewer_uid, viewed_at DESC);

-- Story Replies (replies to stories - creates DM or adds to existing chat)
CREATE TABLE IF NOT EXISTS story_replies (
  id TEXT PRIMARY KEY,
  story_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  message_text TEXT NOT NULL,
  message_type TEXT NOT NULL DEFAULT 'text' CHECK(message_type IN ('text', 'emoji', 'voice', 'photo')),
  media_url TEXT,
  match_id TEXT, -- if a match exists/exists after reply
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_story_replies_story ON story_replies(story_id, created_at);
CREATE INDEX IF NOT EXISTS idx_story_replies_sender ON story_replies(sender_uid, created_at DESC);

-- Story Highlights (saved stories on profile)
CREATE TABLE IF NOT EXISTS story_highlights (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 50),
  cover_media_url TEXT NOT NULL,
  story_ids_json TEXT NOT NULL DEFAULT '[]', -- ordered array of story IDs
  display_order INTEGER NOT NULL DEFAULT 0,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('public', 'matches', 'private')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_story_highlights_uid ON story_highlights(uid, display_order);

-- Live Streaming / Video Dating Events
CREATE TABLE IF NOT EXISTS live_streams (
  id TEXT PRIMARY KEY,
  host_uid TEXT NOT NULL,
  co_host_uids_json TEXT NOT NULL DEFAULT '[]', -- array of uids
  title TEXT NOT NULL CHECK(length(title) BETWEEN 3 AND 100),
  description TEXT DEFAULT '',
  category TEXT NOT NULL CHECK(category IN ('speed_dating', 'q_and_a', 'workshop', 'social', 'game', 'music', 'other')),
  tags_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled', 'live', 'ended', 'cancelled', 'archived')),
  stream_key TEXT NOT NULL UNIQUE, -- for streaming software
  playback_url TEXT, -- HLS/DASH playback URL
  thumbnail_url TEXT,
  scheduled_at TEXT NOT NULL,
  started_at TEXT,
  ended_at TEXT,
  max_viewers INTEGER NOT NULL DEFAULT 100,
  current_viewers INTEGER NOT NULL DEFAULT 0,
  peak_viewers INTEGER NOT NULL DEFAULT 0,
  total_unique_viewers INTEGER NOT NULL DEFAULT 0,
  chat_enabled INTEGER NOT NULL DEFAULT 1,
  recording_enabled INTEGER NOT NULL DEFAULT 1,
  recording_url TEXT,
  is_private INTEGER NOT NULL DEFAULT 0,
  invited_uids_json TEXT NOT NULL DEFAULT '[]',
  ticket_price_cents INTEGER DEFAULT 0, -- for paid events
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_live_streams_status ON live_streams(status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_live_streams_host ON live_streams(host_uid, scheduled_at DESC);
CREATE INDEX IF NOT EXISTS idx_live_streams_category ON live_streams(category, status, scheduled_at);

-- Live Stream Viewers
CREATE TABLE IF NOT EXISTS live_stream_viewers (
  stream_id TEXT NOT NULL,
  viewer_uid TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  left_at TEXT,
  is_host INTEGER NOT NULL DEFAULT 0,
  is_moderator INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(stream_id, viewer_uid)
);
CREATE INDEX IF NOT EXISTS idx_live_stream_viewers_viewer ON live_stream_viewers(viewer_uid, joined_at DESC);

-- Live Stream Chat Messages
CREATE TABLE IF NOT EXISTS live_stream_chat (
  id TEXT PRIMARY KEY,
  stream_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  message TEXT NOT NULL CHECK(length(message) BETWEEN 1 AND 500),
  message_type TEXT NOT NULL DEFAULT 'text' CHECK(message_type IN ('text', 'emoji', 'sticker', 'system', 'donation')),
  metadata_json TEXT NOT NULL DEFAULT '{}',
  is_pinned INTEGER NOT NULL DEFAULT 0,
  is_highlighted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_live_stream_chat_stream ON live_stream_chat(stream_id, created_at);

-- Live Stream Gifts/Donations
CREATE TABLE IF NOT EXISTS live_stream_gifts (
  id TEXT PRIMARY KEY,
  stream_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  recipient_uid TEXT NOT NULL, -- host or co-host
  gift_id TEXT NOT NULL, -- references gift catalog
  gift_name TEXT NOT NULL,
  gift_value_coins INTEGER NOT NULL, -- virtual currency value
  animation_url TEXT,
  message TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_live_stream_gifts_stream ON live_stream_gifts(stream_id, created_at);
CREATE INDEX IF NOT EXISTS idx_live_stream_gifts_sender ON live_stream_gifts(sender_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_live_stream_gifts_recipient ON live_stream_gifts(recipient_uid, created_at DESC);

-- Virtual Gifts Catalog
CREATE TABLE IF NOT EXISTS virtual_gifts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  emoji TEXT NOT NULL,
  animation_url TEXT NOT NULL,
  thumbnail_url TEXT NOT NULL,
  coin_price INTEGER NOT NULL CHECK(coin_price > 0),
  category TEXT NOT NULL CHECK(category IN ('romantic', 'fun', 'support', 'celebration', 'seasonal', 'premium')),
  rarity TEXT NOT NULL DEFAULT 'common' CHECK(rarity IN ('common', 'rare', 'epic', 'legendary')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  is_seasonal INTEGER NOT NULL DEFAULT 0 CHECK(is_seasonal IN (0,1)),
  seasonal_start TEXT,
  seasonal_end TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_virtual_gifts_category ON virtual_gifts(category, is_active, coin_price);

-- Video Call Recordings (with consent)
CREATE TABLE IF NOT EXISTS video_call_recordings (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL,
  call_id TEXT NOT NULL,
  initiator_uid TEXT NOT NULL,
  participant_uids_json TEXT NOT NULL DEFAULT '[]',
  recording_url TEXT NOT NULL,
  duration_seconds INTEGER NOT NULL,
  file_size_bytes INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'processing' CHECK(status IN ('processing', 'ready', 'failed', 'expired', 'deleted')),
  consent_given_json TEXT NOT NULL DEFAULT '[]', -- array of uids who consented
  expires_at TEXT NOT NULL, -- auto-delete after 30 days
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_video_call_recordings_match ON video_call_recordings(match_id, created_at DESC);
