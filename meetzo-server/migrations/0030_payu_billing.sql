-- PayU hosted-checkout order state and provider-aware payment ledger.
ALTER TABLE payments ADD COLUMN provider TEXT NOT NULL DEFAULT 'razorpay';
UPDATE payments SET provider = 'revenuecat' WHERE order_id LIKE 'rc:%';

CREATE TABLE IF NOT EXISTS payu_orders (
  txnid TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  discount_percent INTEGER NOT NULL DEFAULT 0,
  coupon_code TEXT NOT NULL DEFAULT '',
  locale TEXT NOT NULL DEFAULT 'en',
  status TEXT NOT NULL DEFAULT 'pending',
  mihpayid TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payu_orders_uid_created
  ON payu_orders(uid, created_at DESC);
