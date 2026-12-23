-- Synchronize profiles into the legacy `users` compatibility table.
-- Eighteen migrations (0114-0147) declare 79 FOREIGN KEY references to
-- users(uid), while D1/SQLite runs with foreign_keys = ON and profiles is the
-- authoritative member table. Without this backfill and trigger pair, inserts
-- into video_calls, video_call_participants, turn_credentials, call_invites,
-- travel_mode, smart_date_planner, date_debrief, marketplace, wellness,
-- social_proof, ai_dating_coach, and related tables fail with
-- SQLITE_CONSTRAINT_FOREIGNKEY.

INSERT OR IGNORE INTO users (uid, id)
SELECT uid, uid FROM profiles
WHERE uid IS NOT NULL AND TRIM(uid) <> '';

CREATE TRIGGER IF NOT EXISTS profiles_sync_users_ai
AFTER INSERT ON profiles
WHEN new.uid IS NOT NULL AND TRIM(new.uid) <> ''
BEGIN
  INSERT OR IGNORE INTO users (uid, id) VALUES (new.uid, new.uid);
END;

CREATE TRIGGER IF NOT EXISTS profiles_sync_users_au
AFTER UPDATE OF uid ON profiles
WHEN new.uid IS NOT NULL AND TRIM(new.uid) <> '' AND new.uid <> old.uid
BEGIN
  INSERT OR IGNORE INTO users (uid, id) VALUES (new.uid, new.uid);
END;

CREATE TRIGGER IF NOT EXISTS profiles_sync_users_ad
AFTER DELETE ON profiles
BEGIN
  DELETE FROM users WHERE uid = old.uid;
END;
