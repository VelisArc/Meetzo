-- Idempotency ledger for payment fulfilment.
--
-- Razorpay can deliver the same captured payment through BOTH the client
-- verify route and the payment webhook. Without a ledger each call extended
-- the subscription again (double/quadruple premium duration). A row is
-- inserted (INSERT OR IGNORE) before fulfilment and removed again if the
-- fulfilment itself fails, so retries stay safe.
CREATE TABLE IF NOT EXISTS payment_fulfillments (
  payment_id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  plan_id TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payment_fulfillments_uid
  ON payment_fulfillments (uid);
