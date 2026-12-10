-- Reconcile virtual_currencies columns from 0107/0115 and seed ecosystem catalogs
-- idempotently so Virtual Shop, Gamification Shop, Badges, Rewards, and
-- Weekly/Monthly Leaderboards never render empty in production.

ALTER TABLE virtual_currencies ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE virtual_currencies ADD COLUMN convertible INTEGER NOT NULL DEFAULT 1;
ALTER TABLE virtual_currencies ADD COLUMN transferable INTEGER NOT NULL DEFAULT 1;
ALTER TABLE virtual_currencies ADD COLUMN max_balance INTEGER;
ALTER TABLE virtual_currencies ADD COLUMN daily_earn_limit INTEGER;
ALTER TABLE virtual_currencies ADD COLUMN icon_url TEXT;
ALTER TABLE virtual_currencies ADD COLUMN color TEXT;
ALTER TABLE virtual_currencies ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE virtual_currencies ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';

INSERT OR IGNORE INTO virtual_currencies (
  id, name, symbol, type, source, created_at, code, decimals, display_order,
  description, convertible, transferable, daily_earn_limit, color, is_active, updated_at
) VALUES
  ('curr_coins', 'Meetzo Coins', '🪙', 'earned', 'streaks_and_quests', datetime('now'), 'COINS', '0', '1', 'Earned through daily streaks, quests, and community activity.', 1, 1, 2500, '#F59E0B', 1, datetime('now')),
  ('curr_gems', 'Royal Gems', '💎', 'purchased', 'in_app_purchase', datetime('now'), 'GEMS', '0', '2', 'Premium currency for rare gifts, boosts, and VIP experiences.', 1, 1, NULL, '#38BDF8', 1, datetime('now')),
  ('curr_tokens', 'Spark Tokens', '✨', 'gift', 'events_and_gifts', datetime('now'), 'TOKENS', '0', '3', 'Event and social tokens earned in challenges and live mixers.', 0, 1, 1000, '#A855F7', 1, datetime('now'));

INSERT OR IGNORE INTO shop_items (
  id, key, name, description, category, icon, coin_price, gem_price, real_money_price_cents,
  duration_days, effect_json, max_per_user, is_active, is_premium_only, sort_order, created_at, updated_at
) VALUES
  ('shop_boost_2h', 'boost_2h', '2-Hour Spotlight Boost', 'Multiply discovery visibility across nearby matches for 2 hours.', 'boosts', '⚡', 100, NULL, NULL, 1, '{"type":"profile_boost","duration_hours":2}', NULL, 1, 0, 1, datetime('now'), datetime('now')),
  ('shop_boost_6h', 'boost_6h', '6-Hour Prime Boost', 'Stay featured in top discovery feeds during peak evening hours.', 'boosts', '🚀', 250, NULL, NULL, 1, '{"type":"profile_boost","duration_hours":6}', NULL, 1, 0, 2, datetime('now'), datetime('now')),
  ('shop_super_likes_3', 'super_likes_3', 'Super Like Pack (3x)', 'Send 3 standout Super Likes that notify members immediately.', 'super_likes', '⭐', 180, NULL, NULL, NULL, '{"type":"super_likes","count":3}', NULL, 1, 0, 3, datetime('now'), datetime('now')),
  ('shop_super_likes_10', 'super_likes_10', 'Super Like Bundle (10x)', 'Stand out in 10 conversations with priority Super Likes.', 'super_likes', '🌟', 500, 45, NULL, NULL, '{"type":"super_likes","count":10}', NULL, 1, 0, 4, datetime('now'), datetime('now')),
  ('shop_vip_pass_7d', 'vip_pass_7d', '7-Day Meetzo Gold Trial', 'Unlock unlimited likes, read receipts, and VIP filters for 7 days.', 'premium_time', '👑', 1200, 90, NULL, 7, '{"type":"premium_time","days":7}', 4, 1, 0, 5, datetime('now'), datetime('now'));

INSERT OR IGNORE INTO badges (
  id, key, name, description, icon, color, glow_color, category, rarity, display_priority, is_selectable, max_display_count, unlock_criteria_json, created_at
) VALUES
  ('badge_verified_spark', 'verified_spark', 'Verified Spark', 'Completed identity verification for trusted authentic dating.', '🛡️', '#10B981', '#6EE7B7', 'verified', 'rare', 100, 1, 3, '{"type":"verification"}', datetime('now')),
  ('badge_daily_flame', 'daily_flame', '7-Day Streak Keeper', 'Checked in on Meetzo 7 days in a row.', '🔥', '#F59E0B', '#FDE68A', 'achievement', 'uncommon', 90, 1, 3, '{"type":"streak","days":7}', datetime('now')),
  ('badge_safety_guardian', 'safety_guardian', 'Safety First Guardian', 'Configured trusted contacts and shared a Date Safety Plan.', '💛', '#EAB308', '#FEF08A', 'safety', 'rare', 85, 1, 3, '{"type":"safety_plan"}', datetime('now')),
  ('badge_community_host', 'community_host', 'Circle Builder', 'Joined circles and sparked meaningful community conversations.', '🌐', '#6366F1', '#A5B4FC', 'community', 'epic', 80, 1, 3, '{"type":"community_posts"}', datetime('now')),
  ('badge_royal_patron', 'royal_patron', 'Royal Supporter', 'Unlocked VIP perks and supported meaningful connections.', '👑', '#8B5CF6', '#DDD6FE', 'premium', 'legendary', 95, 1, 3, '{"type":"premium"}', datetime('now'));

INSERT OR IGNORE INTO rewards_catalog (
  id, key, name, description, type, cost_xp, cost_coins, cost_gems, reward_data_json, is_active, stock, per_user_limit, created_at, updated_at
) VALUES
  ('reward_starter_coins', 'starter_coin_pack', '200 Bonus Coins', 'Exchange 100 XP for 200 Meetzo Coins in your wallet.', 'coins', 100, 0, 0, '{"amount":200}', 1, NULL, 3, datetime('now'), datetime('now')),
  ('reward_super_like_pair', 'free_super_likes_2', '2 Priority Super Likes', 'Redeem earned coins for 2 priority Super Likes.', 'super_likes', 0, 120, 0, '{"count":2}', 1, NULL, 5, datetime('now'), datetime('now')),
  ('reward_profile_boost_4h', 'profile_boost_4h', '4-Hour Discovery Boost', 'Feature your profile to local matches for 4 hours.', 'boost', 250, 0, 0, '{"hours":4}', 1, NULL, 3, datetime('now'), datetime('now')),
  ('reward_badge_flame', 'badge_daily_flame_reward', 'Streak Keeper Badge', 'Claim the exclusive Streak Keeper badge for your profile.', 'profile_badge', 150, 0, 0, '{"badgeId":"badge_daily_flame"}', 1, NULL, 1, datetime('now'), datetime('now')),
  ('reward_vip_3d', 'vip_trial_3d', '3-Day VIP Trial Pass', 'Unlock Meetzo Gold privileges for 3 full days.', 'premium_trial', 500, 0, 0, '{"days":3}', 1, NULL, 2, datetime('now'), datetime('now'));

INSERT OR IGNORE INTO leaderboards (
  id, key, name, description, metric, period, category, min_rank_to_show, is_active, reset_schedule, season_id, created_at, updated_at
) VALUES
  ('leaderboard_xp_weekly', 'xp_weekly', 'Weekly XP Leaders', 'Top Meetzo members earning XP this week.', 'xp', 'weekly', 'xp', 100, 1, '0 0 * * 1', NULL, datetime('now'), datetime('now')),
  ('leaderboard_xp_monthly', 'xp_monthly', 'Monthly XP Leaders', 'Most active Meetzo members over the last 30 days.', 'xp', 'monthly', 'xp', 100, 1, '0 0 1 * *', NULL, datetime('now'), datetime('now')),
  ('leaderboard_level_all_time', 'level_all_time', 'All-Time Level Legends', 'Top lifetime XP and level achievers on Meetzo.', 'xp', 'all_time', 'xp', 100, 1, NULL, NULL, datetime('now'), datetime('now'));
