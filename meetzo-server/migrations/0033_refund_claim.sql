-- Refund in-flight claim.
--
-- The admin/member refund path calls Razorpay to move money, then writes the
-- ledger, then claws the purchase back. Without a claim, two concurrent
-- refunds (or an admin refund racing the refund.processed webhook) both pass
-- the "how much remains" check and both hit the gateway for up to the full
-- remaining balance. This column is an expiring claim: it is taken with a
-- conditional UPDATE before the gateway call and cleared afterwards, and a
-- stale claim (older than 10 minutes, e.g. the process died mid-refund) never
-- blocks a legitimate retry forever.

ALTER TABLE payments ADD COLUMN refund_claim_at TEXT;
