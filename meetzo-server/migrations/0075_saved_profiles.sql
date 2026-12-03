-- Private member-owned shortlist of profiles to revisit later.
CREATE TABLE IF NOT EXISTS saved_profiles (
  uid TEXT NOT NULL,
  target_uid TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (uid, target_uid),
  CHECK (uid <> target_uid)
);

CREATE INDEX IF NOT EXISTS idx_saved_profiles_uid_created
  ON saved_profiles(uid, created_at DESC, target_uid);
CREATE INDEX IF NOT EXISTS idx_saved_profiles_target
  ON saved_profiles(target_uid, uid);
