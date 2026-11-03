-- Performance indexes for high-traffic queries
-- These indexes significantly improve query performance as user count grows.

-- Likes: queried frequently for "who liked me" and "did I like this person"
CREATE INDEX IF NOT EXISTS idx_likes_to_uid ON likes(to_uid);
CREATE INDEX IF NOT EXISTS idx_likes_from_uid ON likes(from_uid);
CREATE INDEX IF NOT EXISTS idx_likes_created ON likes(created_at);

-- Swipes: queried to exclude already-swiped profiles from discovery
CREATE INDEX IF NOT EXISTS idx_swipes_swiper ON swipes(swiper_uid);
CREATE INDEX IF NOT EXISTS idx_swipes_target ON swipes(target_uid);
CREATE INDEX IF NOT EXISTS idx_swipes_pair ON swipes(swiper_uid, target_uid);

-- Messages: queried by match_id for chat history, sorted by timestamp
CREATE INDEX IF NOT EXISTS idx_messages_match ON messages(match_id);
CREATE INDEX IF NOT EXISTS idx_messages_match_ts ON messages(match_id, timestamp);

-- Profiles: queried for discovery (gender/age/location filtering).
-- NOTE: there is no `country` column (country filters match `location`
-- text), so no index is created for it.
CREATE INDEX IF NOT EXISTS idx_profiles_gender ON profiles(gender);
CREATE INDEX IF NOT EXISTS idx_profiles_age ON profiles(age);
CREATE INDEX IF NOT EXISTS idx_profiles_location ON profiles(location);
CREATE INDEX IF NOT EXISTS idx_profiles_plan ON profiles(plan_tier);
CREATE INDEX IF NOT EXISTS idx_profiles_moderation ON profiles(moderation_status);
CREATE INDEX IF NOT EXISTS idx_profiles_created ON profiles(created_at);
CREATE INDEX IF NOT EXISTS idx_profiles_last_seen ON profiles(last_seen_at);

-- Matches: queried by user UIDs stored in JSON `users` column
CREATE INDEX IF NOT EXISTS idx_matches_created ON matches(created_at);

-- Reports: queried by status for admin dashboard
CREATE INDEX IF NOT EXISTS idx_reports_status_created ON reports(status, created_at);
CREATE INDEX IF NOT EXISTS idx_reports_reported ON reports(reported_uid);

-- Profile views: queried by target for "who viewed me"
CREATE INDEX IF NOT EXISTS idx_profile_views_target ON profile_views(target_uid);

-- Compliments: queried by recipient
CREATE INDEX IF NOT EXISTS idx_compliments_to ON compliments(to_uid);
CREATE INDEX IF NOT EXISTS idx_compliments_from ON compliments(from_uid);

-- Appeals: queried by status for admin
CREATE INDEX IF NOT EXISTS idx_appeals_status ON appeals(status);
CREATE INDEX IF NOT EXISTS idx_appeals_uid ON appeals(uid);

-- Payments: queried by uid for user history, status for admin
CREATE INDEX IF NOT EXISTS idx_payments_created ON payments(created_at);
