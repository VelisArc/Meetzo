-- Optional overlap for migrating webhook receivers to a new signing key.
ALTER TABLE webhook_subscriptions ADD COLUMN previous_secret TEXT;
ALTER TABLE webhook_subscriptions ADD COLUMN previous_secret_expires_at TEXT;
CREATE INDEX IF NOT EXISTS idx_webhook_previous_secret_expiry
  ON webhook_subscriptions(previous_secret_expires_at)
  WHERE previous_secret_expires_at IS NOT NULL;
