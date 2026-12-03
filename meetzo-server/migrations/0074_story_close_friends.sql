-- Explicit, member-managed story audience. Membership is private to its owner;
-- eligibility is still checked against the current match and block state when
-- each story is listed or opened.
CREATE TABLE IF NOT EXISTS story_close_friends (
  owner_uid  TEXT NOT NULL,
  friend_uid TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_uid, friend_uid),
  CHECK (owner_uid <> friend_uid)
);

CREATE INDEX IF NOT EXISTS idx_story_close_friends_friend
  ON story_close_friends(friend_uid, owner_uid);
