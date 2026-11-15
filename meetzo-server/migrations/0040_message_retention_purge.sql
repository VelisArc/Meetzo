-- Give every legacy chat row at least a year from rollout before the worker can
-- purge it. This protects older conversations from an immediate cleanup during
-- migration; a user's explicit retention choice can still shorten or extend it.
UPDATE messages
SET expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+365 days')
WHERE julianday(timestamp) IS NOT NULL
  AND (expires_at IS NULL OR julianday(expires_at)<julianday('now','+365 days'));

CREATE INDEX IF NOT EXISTS idx_messages_expiration
  ON messages(expires_at) WHERE expires_at IS NOT NULL;

-- Earlier low-confidence message indicators stored a plain SHA-256 hash of
-- the whole message. Redact those hashes: only signal type and match context
-- are retained, and duplicate open indicators collapse to their strongest row.
DROP INDEX IF EXISTS idx_open_message_signal_dedupe;
WITH ranked AS (
  SELECT id, ROW_NUMBER() OVER (
    PARTITION BY uid, signal_code, COALESCE(context_id, '')
    ORDER BY severity DESC, created_at ASC, id ASC
  ) AS position
  FROM moderation_signals
  WHERE source='message' AND status='open'
)
DELETE FROM moderation_signals WHERE id IN (SELECT id FROM ranked WHERE position>1);

UPDATE moderation_signals SET evidence_hash='redacted' WHERE source='message';
CREATE UNIQUE INDEX IF NOT EXISTS idx_open_message_signal_dedupe
  ON moderation_signals(uid,signal_code,COALESCE(context_id,''))
  WHERE source='message' AND status='open';
