-- Turn gamification from an API-only catalog into a progression loop driven by
-- successful member actions. `attempt_id` lets every downstream counter update
-- prove that this exact activity won the idempotency insert.
CREATE TABLE IF NOT EXISTS gamification_activity_events (
  id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL UNIQUE,
  uid TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('like_sent', 'message_sent', 'match_made', 'event_checkin')),
  source_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  UNIQUE(uid, action, source_id)
);

CREATE INDEX IF NOT EXISTS idx_gamification_activity_uid_action_time
  ON gamification_activity_events(uid, action, occurred_at DESC);

-- Starter achievements and one-time challenges are intentionally based on
-- server-confirmed events. Users can make progress immediately after migration.
INSERT OR IGNORE INTO achievements (
  id, key, name, description, category, tier, icon, criteria_json, reward_json,
  xp_reward, coin_reward, is_hidden, is_seasonal,
  prerequisite_achievement_ids_json, created_at, updated_at
) VALUES
  ('achievement_first_like', 'first_like', 'First Spark', 'Send your first like.', 'matching', 'bronze', 'heart', '{"action":"like_sent","count":1}', '{"xp":50,"coins":10}', 50, 10, 0, 0, '[]', '2026-11-25T00:00:00.000Z', '2026-11-25T00:00:00.000Z'),
  ('achievement_first_message', 'first_message', 'Say Hello', 'Send your first message to a match.', 'chat', 'bronze', 'message', '{"action":"message_sent","count":1}', '{"xp":50,"coins":10}', 50, 10, 0, 0, '[]', '2026-11-25T00:00:00.000Z', '2026-11-25T00:00:00.000Z'),
  ('achievement_first_match', 'first_match', 'Mutual Spark', 'Make your first mutual match.', 'matching', 'silver', 'sparkles', '{"action":"match_made","count":1}', '{"xp":100,"coins":25}', 100, 25, 0, 0, '[]', '2026-11-25T00:00:00.000Z', '2026-11-25T00:00:00.000Z'),
  ('achievement_first_event', 'first_event', 'Showed Up', 'Check in to your first community event.', 'events', 'bronze', 'calendar', '{"action":"event_checkin","count":1}', '{"xp":75,"coins":15}', 75, 15, 0, 0, '[]', '2026-11-25T00:00:00.000Z', '2026-11-25T00:00:00.000Z');

INSERT OR IGNORE INTO challenges (
  id, key, name, description, type, category, criteria_json, reward_json,
  xp_reward, coin_reward, starts_at, ends_at, is_active, is_premium_only,
  max_completions, created_at, updated_at
) VALUES
  ('challenge_like_three', 'like_three', 'Make three introductions', 'Send likes to three people who catch your eye.', 'one_time', 'discovery', '{"action":"like_sent","count":3}', '{"xp":120,"coins":40}', 120, 40, '2026-01-01T00:00:00.000Z', '2099-12-31T23:59:59.999Z', 1, 0, 1, '2026-11-25T00:00:00.000Z', '2026-11-25T00:00:00.000Z'),
  ('challenge_message_three', 'message_three', 'Keep the conversation going', 'Send three messages to your matches.', 'one_time', 'chat', '{"action":"message_sent","count":3}', '{"xp":120,"coins":40}', 120, 40, '2026-01-01T00:00:00.000Z', '2099-12-31T23:59:59.999Z', 1, 0, 1, '2026-11-25T00:00:00.000Z', '2026-11-25T00:00:00.000Z'),
  ('challenge_event_one', 'event_one', 'Meet in person', 'Check in to a Meetzo community event.', 'one_time', 'events', '{"action":"event_checkin","count":1}', '{"xp":100,"coins":35}', 100, 35, '2026-01-01T00:00:00.000Z', '2099-12-31T23:59:59.999Z', 1, 0, 1, '2026-11-25T00:00:00.000Z', '2026-11-25T00:00:00.000Z');

INSERT OR IGNORE INTO leaderboards (
  id, key, name, description, metric, period, category, min_rank_to_show,
  is_active, created_at, updated_at
) VALUES (
  'leaderboard_level_all_time', 'level_all_time', 'Community levels',
  'Member levels earned through Meetzo activity.', 'xp', 'all_time', NULL, 100,
  1, '2026-11-25T00:00:00.000Z', '2026-11-25T00:00:00.000Z'
);

-- Give earned coins a useful, fully supported sink. Both items use the existing
-- profile boost effect, which is consumed by discovery ranking and can safely
-- extend an already active boost.
INSERT OR IGNORE INTO shop_items (
  id, key, name, description, category, icon, coin_price, gem_price,
  real_money_price_cents, duration_days, effect_json, max_per_user,
  is_active, is_premium_only, sort_order, created_at, updated_at
) VALUES
  ('shop_boost_2h', 'boost_2h', 'Two-hour profile boost', 'Move higher in discovery for two hours.', 'boosts', 'sparkles', 100, NULL, NULL, NULL, '{"type":"profile_boost","duration_hours":2}', NULL, 1, 0, 10, '2026-11-25T00:00:00.000Z', '2026-11-25T00:00:00.000Z'),
  ('shop_boost_6h', 'boost_6h', 'Six-hour profile boost', 'Move higher in discovery for six hours.', 'boosts', 'zap', 250, NULL, NULL, NULL, '{"type":"profile_boost","duration_hours":6}', NULL, 1, 0, 20, '2026-11-25T00:00:00.000Z', '2026-11-25T00:00:00.000Z');
