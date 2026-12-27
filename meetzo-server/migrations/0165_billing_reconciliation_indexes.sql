CREATE INDEX IF NOT EXISTS idx_payments_reconciliation
  ON payments(provider, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_gateway_id
  ON payments(rzp_payment_id);
