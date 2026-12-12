UPDATE rewards_catalog
SET cost_xp = COALESCE(cost_xp, 0) * 10,
    cost_coins = COALESCE(cost_coins, 0) * 10,
    cost_gems = COALESCE(cost_gems, 0) * 10,
    updated_at = datetime('now');

UPDATE rewards_catalog
SET description = 'Exchange experience for 200 Meetzo Coins in your wallet.'
WHERE id = 'reward_starter_coins' AND description = 'Exchange 100 XP for 200 Meetzo Coins in your wallet.';

ALTER TABLE user_claimed_rewards ADD COLUMN claim_count INTEGER NOT NULL DEFAULT 1 CHECK (claim_count > 0);
CREATE INDEX IF NOT EXISTS idx_claimed_rewards_catalog ON user_claimed_rewards(reward_id);

UPDATE virtual_gifts SET coin_price = coin_price * 5;

UPDATE virtual_currencies SET is_active = 0, convertible = 0, transferable = 0, updated_at = datetime('now')
WHERE id = 'curr_gems' OR UPPER(code) IN ('GEM', 'GEMS');

ALTER TABLE gift_transactions ADD COLUMN request_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_gift_trans_request
ON gift_transactions(sender_uid, request_id) WHERE request_id IS NOT NULL;
