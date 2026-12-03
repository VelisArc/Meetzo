-- Run webhook deliveries as a durable leased queue, with operator initiated
-- replay and event types that are connected to real product activity.
ALTER TABLE webhook_deliveries ADD COLUMN claimed_at TEXT;
ALTER TABLE webhook_deliveries ADD COLUMN claim_token TEXT;
ALTER TABLE webhook_deliveries ADD COLUMN source_event_id TEXT;

-- Older code wrote attempt=1 before making the first request. Normalize queued
-- rows so the worker counts attempts only after it successfully claims them.
UPDATE webhook_deliveries SET attempt = 0 WHERE status = 'pending' AND claimed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_due
  ON webhook_deliveries(status, next_retry_at, claimed_at, created_at);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_retention
  ON webhook_deliveries(status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_webhook_delivery_event_dedupe
  ON webhook_deliveries(subscription_id, event_type, source_event_id)
  WHERE source_event_id IS NOT NULL;

INSERT OR IGNORE INTO event_types
  (key, name, description, category, payload_schema_json, is_public, is_internal, version, deprecated, created_at, updated_at)
VALUES
  ('profile.updated', 'Profile updated', 'A member updated one or more profile fields. Field values and private account data are never included.', 'profile',
   '{"type":"object","required":["uid","fields","updatedAt"],"properties":{"uid":{"type":"string"},"fields":{"type":"array","items":{"type":"string"}},"updatedAt":{"type":"string","format":"date-time"}}}',
   1, 0, '1.0', 0, datetime('now'), datetime('now')),
  ('match.created', 'Match created', 'Two members formed a mutual match.', 'match',
   '{"type":"object","required":["matchId","userIds","createdAt"],"properties":{"matchId":{"type":"string"},"userIds":{"type":"array","minItems":2,"maxItems":2,"items":{"type":"string"}},"createdAt":{"type":"string","format":"date-time"}}}',
   1, 0, '1.0', 0, datetime('now'), datetime('now')),
  ('chat.message.created', 'Chat message sent', 'A chat message was persisted. Message content is deliberately excluded from webhook payloads.', 'chat',
   '{"type":"object","required":["id","matchId","senderUid","timestamp"],"properties":{"id":{"type":"string"},"matchId":{"type":"string"},"senderUid":{"type":"string"},"timestamp":{"type":"string","format":"date-time"}}}',
   1, 0, '1.0', 0, datetime('now'), datetime('now')),
  ('webhook.test', 'Webhook test', 'A delivery test requested by the subscription owner.', 'system',
   '{"type":"object","required":["id","type","createdAt","data"],"properties":{"id":{"type":"string"},"type":{"const":"webhook.test"},"createdAt":{"type":"string","format":"date-time"},"data":{"type":"object"}}}',
   1, 0, '1.0', 0, datetime('now'), datetime('now'));
