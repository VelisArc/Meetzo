-- Member-initiated refund requests.
--
-- A member files a request from "My purchases" (or support) with a reason.
-- It parks in the admin queue until an owner/admin with the payments.refund
-- permission approves (Razorpay refund + entitlement clawback, the same code
-- path as a console-issued refund) or declines it. One open request per
-- purchase, enforced by the partial unique index.
CREATE TABLE IF NOT EXISTS refund_requests (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  payment_id TEXT NOT NULL,
  plan_id TEXT,
  provider TEXT,
  amount INTEGER NOT NULL,
  currency TEXT DEFAULT 'INR',
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  admin_note TEXT,
  decided_by TEXT,
  decided_at TEXT,
  refund_ledger_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_refund_requests_uid ON refund_requests(uid);
CREATE INDEX IF NOT EXISTS idx_refund_requests_status ON refund_requests(status);
CREATE INDEX IF NOT EXISTS idx_refund_requests_payment ON refund_requests(payment_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_refund_requests_one_open
  ON refund_requests(payment_id) WHERE status = 'pending';
