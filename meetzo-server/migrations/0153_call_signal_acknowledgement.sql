-- Deliver each WebRTC signal once per recipient instead of replaying the
-- latest 50 rows on every client poll.
ALTER TABLE call_signals ADD COLUMN processed_at TEXT;
CREATE INDEX IF NOT EXISTS idx_call_signals_pending_ack
  ON call_signals(call_id, to_uid, created_at, id)
  WHERE processed_at IS NULL;
