-- 0015 — Timestamp normalization + missing indexes + atomic quota columns
--
-- WHY (the important one): rows written by `datetime('now')` default carry the
-- format 'YYYY-MM-DD HH:MM:SS' (space, no zone), while the API Worker
-- compares against ISO-8601 bounds with 'T' and 'Z'. Because a space (0x20)
-- sorts BEFORE 'T' (0x54), same-day rows compare LESS than the same-day
-- bound — so a row stamped "2026-10-09 12:00:00" falls OUTSIDE a range check
-- like "created_at >= 2026-10-09T00:00:00Z". Effect on users: the free-tier
-- daily/weekly super-like quota and the monthly free-match cap silently
-- undercounted usage. This migration normalizes all existing rows; new rows
-- are written by the Worker in full ISO-8601 UTC.
--
-- The LIKE guard ('____-__-__ __:__:__') matches ONLY the 19-char space
-- format, so rows already in ISO or NULL are left untouched (idempotent).

UPDATE profiles SET created_at = replace(created_at, ' ', 'T') || 'Z' WHERE created_at LIKE '____-__-__ __:__:__';
UPDATE profiles SET updated_at = replace(updated_at, ' ', 'T') || 'Z' WHERE updated_at LIKE '____-__-__ __:__:__';
UPDATE profiles SET last_seen_at = replace(last_seen_at, ' ', 'T') || 'Z' WHERE last_seen_at LIKE '____-__-__ __:__:__';
UPDATE profiles SET daily_likes_reset = replace(daily_likes_reset, ' ', 'T') || 'Z' WHERE daily_likes_reset LIKE '____-__-__ __:__:__';
UPDATE profiles SET super_likes_reset = replace(super_likes_reset, ' ', 'T') || 'Z' WHERE super_likes_reset LIKE '____-__-__ __:__:__';
UPDATE profiles SET premium_expires_at = replace(premium_expires_at, ' ', 'T') || 'Z' WHERE premium_expires_at LIKE '____-__-__ __:__:__';
UPDATE profiles SET boost_expires_at = replace(boost_expires_at, ' ', 'T') || 'Z' WHERE boost_expires_at LIKE '____-__-__ __:__:__';
UPDATE matches SET created_at = replace(created_at, ' ', 'T') || 'Z' WHERE created_at LIKE '____-__-__ __:__:__';
UPDATE matches SET last_message_at = replace(last_message_at, ' ', 'T') || 'Z' WHERE last_message_at LIKE '____-__-__ __:__:__';
UPDATE likes SET created_at = replace(created_at, ' ', 'T') || 'Z' WHERE created_at LIKE '____-__-__ __:__:__';
UPDATE swipes SET created_at = replace(created_at, ' ', 'T') || 'Z' WHERE created_at LIKE '____-__-__ __:__:__';
UPDATE reports SET created_at = replace(created_at, ' ', 'T') || 'Z' WHERE created_at LIKE '____-__-__ __:__:__';
UPDATE reports SET resolved_at = replace(resolved_at, ' ', 'T') || 'Z' WHERE resolved_at LIKE '____-__-__ __:__:__';
UPDATE otps SET expires_at = replace(expires_at, ' ', 'T') || 'Z' WHERE expires_at LIKE '____-__-__ __:__:__';
UPDATE profile_views SET viewed_at = replace(viewed_at, ' ', 'T') || 'Z' WHERE viewed_at LIKE '____-__-__ __:__:__';
UPDATE blocks SET created_at = replace(created_at, ' ', 'T') || 'Z' WHERE created_at LIKE '____-__-__ __:__:__';
UPDATE compliments SET created_at = replace(created_at, ' ', 'T') || 'Z' WHERE created_at LIKE '____-__-__ __:__:__';
UPDATE appeals SET created_at = replace(created_at, ' ', 'T') || 'Z' WHERE created_at LIKE '____-__-__ __:__:__';
UPDATE appeals SET updated_at = replace(updated_at, ' ', 'T') || 'Z' WHERE updated_at LIKE '____-__-__ __:__:__';
UPDATE appeals SET resolved_at = replace(resolved_at, ' ', 'T') || 'Z' WHERE resolved_at LIKE '____-__-__ __:__:__';
UPDATE events SET created_at = replace(created_at, ' ', 'T') || 'Z' WHERE created_at LIKE '____-__-__ __:__:__';
UPDATE feedback SET created_at = replace(created_at, ' ', 'T') || 'Z' WHERE created_at LIKE '____-__-__ __:__:__';
UPDATE feedback SET updated_at = replace(updated_at, ' ', 'T') || 'Z' WHERE updated_at LIKE '____-__-__ __:__:__';
UPDATE login_logs SET created_at = replace(created_at, ' ', 'T') || 'Z' WHERE created_at LIKE '____-__-__ __:__:__';
UPDATE payments SET created_at = replace(created_at, ' ', 'T') || 'Z' WHERE created_at LIKE '____-__-__ __:__:__';
UPDATE payments SET paid_at = replace(paid_at, ' ', 'T') || 'Z' WHERE paid_at LIKE '____-__-__ __:__:__';
UPDATE telegram_messages SET created_at = replace(created_at, ' ', 'T') || 'Z' WHERE created_at LIKE '____-__-__ __:__:__';
UPDATE telegram_modlog SET created_at = replace(created_at, ' ', 'T') || 'Z' WHERE created_at LIKE '____-__-__ __:__:__';

-- Atomic free-match quota: the Worker enforces the monthly cap with a single
-- conditional UPDATE, so parallel swipes can no longer overshoot it.
ALTER TABLE profiles ADD COLUMN matches_used_month INTEGER DEFAULT 0;
ALTER TABLE profiles ADD COLUMN matches_reset_at TEXT;

-- Missing indexes for the query patterns the API actually runs.
-- Super-like daily/weekly quota lookups.
CREATE INDEX IF NOT EXISTS idx_swipes_swiper_action_created ON swipes (swiper_uid, action, created_at);
-- Admin feedback triage (mirrors idx_reports_status_created).
CREATE INDEX IF NOT EXISTS idx_feedback_status_created ON feedback (status, created_at);
-- Telegram offline queue by match.
CREATE INDEX IF NOT EXISTS idx_telegram_messages_match ON telegram_messages (match_id, delivered);
-- Supersede the 2-column recipient index with a covering one.
DROP INDEX IF EXISTS idx_telegram_messages_recipient;
CREATE INDEX IF NOT EXISTS idx_telegram_messages_recipient ON telegram_messages (recipient_uid, delivered, id);
-- "Who liked me" grouping + ordering.
CREATE INDEX IF NOT EXISTS idx_likes_to_from_created ON likes (to_uid, from_uid, created_at);
-- "Who viewed me" ordering.
CREATE INDEX IF NOT EXISTS idx_profile_views_target_seen ON profile_views (target_uid, viewed_at);
-- Referral redemption lookup (plain index: codes are server-generated but a
-- UNIQUE index could fail the whole migration if legacy duplicates exist).
CREATE INDEX IF NOT EXISTS idx_profiles_referral_code ON profiles (referral_code) WHERE referral_code IS NOT NULL;
