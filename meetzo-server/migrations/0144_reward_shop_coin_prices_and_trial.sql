UPDATE shop_items
SET coin_price = coin_price * 5, updated_at = datetime('now')
WHERE coin_price > 0 AND category IN ('boosts', 'super_likes', 'premium_time');

UPDATE shop_items
SET max_per_user = 1, updated_at = datetime('now')
WHERE key = 'vip_pass_7d';

UPDATE rewards_catalog
SET cost_coins = cost_coins * 5, updated_at = datetime('now')
WHERE cost_coins > 0 AND type IN ('boost', 'super_likes', 'premium_trial');
