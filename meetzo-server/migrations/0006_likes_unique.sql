-- Clean duplicate likes (same pair twice) and enforce one like per pair,
-- so a profile can never show twice in "who liked you" and re-liking
-- after an unmatch works reliably. INSERT OR IGNORE now actually ignores.
DELETE FROM likes WHERE id NOT IN (SELECT MAX(id) FROM likes GROUP BY from_uid, to_uid);

CREATE UNIQUE INDEX IF NOT EXISTS idx_likes_unique_pair ON likes(from_uid, to_uid);
