-- 0020 — align the live schema with the columns the API and chat server use.
--
-- The 0001 squash predates several features whose code shipped without a
-- matching migration. SQLite threw "no such column" at runtime and the
-- surrounding try/catch silently degraded behaviour:
--   * rate_limits.window_seconds  → distributed rate limiting fell back to a
--     per-process map on every request.
--   * profiles.provider           → internal Google user creation failed.
--   * messages.expires_at/reply_to/reactions/read_by → chat history always
--     loaded as an empty conversation.
--
-- ALTER TABLE is used (rather than editing 0001) because production databases
-- already applied 0001. Fresh databases run 0001 then this file.

ALTER TABLE rate_limits ADD COLUMN window_seconds INTEGER DEFAULT 60;

ALTER TABLE profiles ADD COLUMN provider TEXT DEFAULT 'email';

ALTER TABLE messages ADD COLUMN expires_at TEXT;
ALTER TABLE messages ADD COLUMN reply_to TEXT;
ALTER TABLE messages ADD COLUMN reactions TEXT DEFAULT '{}';
ALTER TABLE messages ADD COLUMN read_by TEXT DEFAULT '[]';

CREATE INDEX IF NOT EXISTS idx_messages_match_timestamp ON messages (match_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_messages_expires_at ON messages (expires_at);
