-- Keep previously published stories eligible for the same retention window.
UPDATE stories
SET expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+48 hours')
WHERE strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+48 hours') IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_stories_expiry ON stories(expires_at, id);
