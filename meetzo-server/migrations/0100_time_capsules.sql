-- Time Capsules: sealed letters and photos delivered to a match (or to your
-- future self) at a chosen moment. Content is plaintext application data, as
-- with every other message surface; the seal is a product rule enforced by the
-- API, not an encryption boundary.

CREATE TABLE IF NOT EXISTS time_capsules (
  id                TEXT PRIMARY KEY,
  sender_uid        TEXT NOT NULL,
  recipient_uid     TEXT NOT NULL,
  space_id          TEXT,
  title             TEXT NOT NULL,
  message           TEXT NOT NULL,
  media_key         TEXT,
  media_type        TEXT,
  theme             TEXT NOT NULL DEFAULT 'rose',
  unlock_at         TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'sealed'
                    CHECK(status IN ('sealed','delivered','opened','cancelled')),
  delivered_at      TEXT,
  opened_at         TEXT,
  reaction          TEXT,
  reaction_at       TEXT,
  sender_archived   INTEGER NOT NULL DEFAULT 0,
  recipient_archived INTEGER NOT NULL DEFAULT 0,
  cancelled_at      TEXT,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_time_capsules_recipient
  ON time_capsules(recipient_uid, status, unlock_at);
CREATE INDEX IF NOT EXISTS idx_time_capsules_sender
  ON time_capsules(sender_uid, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_time_capsules_due
  ON time_capsules(status, unlock_at);
CREATE INDEX IF NOT EXISTS idx_time_capsules_space
  ON time_capsules(space_id, created_at DESC)
  WHERE space_id IS NOT NULL;

-- Append-only trail for support and for the sender's own audit. It never holds
-- message bodies, only what happened to the capsule and by whom.
CREATE TABLE IF NOT EXISTS time_capsule_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  capsule_id  TEXT NOT NULL,
  actor_uid   TEXT,
  action      TEXT NOT NULL,
  detail      TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_time_capsule_events_capsule
  ON time_capsule_events(capsule_id, created_at);

INSERT OR IGNORE INTO achievements (
  id, key, name, description, category, tier, icon, criteria_json, reward_json,
  xp_reward, coin_reward, is_hidden, is_seasonal,
  prerequisite_achievement_ids_json, created_at, updated_at
) VALUES
  ('achievement_capsule_first_seal', 'capsule_first_seal', 'Sealed With Intention', 'Seal your first time capsule.', 'social', 'bronze', 'mail', '{"action":"capsule_sealed","count":1}', '{"xp":80,"coins":15}', 80, 15, 0, 0, '[]', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z'),
  ('achievement_capsule_first_unlock', 'capsule_first_unlock', 'A Letter From Before', 'Open your first unlocked time capsule.', 'social', 'bronze', 'gift', '{"action":"capsule_opened","count":1}', '{"xp":80,"coins":15}', 80, 15, 0, 0, '[]', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z'),
  ('achievement_capsule_five_seals', 'capsule_five_seals', 'Keeper of Moments', 'Seal five time capsules.', 'social', 'silver', 'archive', '{"action":"capsule_sealed","count":5}', '{"xp":220,"coins":50}', 220, 50, 0, 0, '[]', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z');
