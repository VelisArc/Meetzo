-- Refund ecosystem.
--
-- Every refund is a ledger row with a negative amount. Until now those rows
-- were anonymous: nothing said which payment they reversed, money left and
-- the goods stayed delivered. This migration links a refund row to its
-- parent payment and records whether the purchase's entitlements were
-- clawed back, on BOTH the webhook path and the admin-initiated refund path.
-- All columns are additive; existing rows keep working.

ALTER TABLE payments ADD COLUMN refund_of TEXT;
ALTER TABLE payments ADD COLUMN refund_reason TEXT;
ALTER TABLE payments ADD COLUMN entitlement_revoked INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_payments_refund_of ON payments(refund_of);
