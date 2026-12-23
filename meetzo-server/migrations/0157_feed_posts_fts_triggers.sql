-- Keep feed_posts_fts synchronized with feed_posts and backfill existing rows.
-- Previously 0098_social_feed.sql created the FTS5 virtual table without any
-- triggers, so GET /api/feed/search?type=posts always returned zero results.

CREATE TRIGGER IF NOT EXISTS feed_posts_fts_ai AFTER INSERT ON feed_posts BEGIN
  INSERT INTO feed_posts_fts(rowid, post_id, author_uid, content, hashtags, mentions, topics)
  VALUES (
    new.rowid,
    new.id,
    new.author_uid,
    COALESCE(new.content, ''),
    COALESCE(new.hashtags_json, '[]'),
    COALESCE(new.mentions_json, '[]'),
    COALESCE(new.topics_json, '[]')
  );
END;

CREATE TRIGGER IF NOT EXISTS feed_posts_fts_ad AFTER DELETE ON feed_posts BEGIN
  DELETE FROM feed_posts_fts WHERE rowid = old.rowid;
END;

CREATE TRIGGER IF NOT EXISTS feed_posts_fts_au AFTER UPDATE OF author_uid, content, hashtags_json, mentions_json, topics_json ON feed_posts BEGIN
  DELETE FROM feed_posts_fts WHERE rowid = old.rowid;
  INSERT INTO feed_posts_fts(rowid, post_id, author_uid, content, hashtags, mentions, topics)
  VALUES (
    new.rowid,
    new.id,
    new.author_uid,
    COALESCE(new.content, ''),
    COALESCE(new.hashtags_json, '[]'),
    COALESCE(new.mentions_json, '[]'),
    COALESCE(new.topics_json, '[]')
  );
END;

INSERT INTO feed_posts_fts(rowid, post_id, author_uid, content, hashtags, mentions, topics)
SELECT
  fp.rowid,
  fp.id,
  fp.author_uid,
  COALESCE(fp.content, ''),
  COALESCE(fp.hashtags_json, '[]'),
  COALESCE(fp.mentions_json, '[]'),
  COALESCE(fp.topics_json, '[]')
FROM feed_posts fp
WHERE NOT EXISTS (SELECT 1 FROM feed_posts_fts fts WHERE fts.rowid = fp.rowid);
