# Webhook delivery

Webhook subscriptions send product events for the subscription owner's own account. Create one with an authenticated `POST /api/integrations/webhooks` request:

```json
{
  "url": "https://example.com/meetzo/events",
  "events": ["profile.updated", "match.created", "chat.message.created"],
  "retryPolicy": {
    "max_retries": 5,
    "backoff_multiplier": 2,
    "initial_delay_ms": 1000
  }
}
```

The returned signing secret is shown once. The endpoint must be HTTPS on port 443 and resolve to public IPv4 addresses. Each account can keep up to 20 subscriptions.

## Delivery contract

Events are written to `webhook_deliveries` before the API request finishes, then sent by the ecosystem worker. The worker leases rows, limits concurrent requests, and retries after restart. Delivery is at least once: a process can stop after the receiver accepted a request but before Meetzo recorded the response. Receivers should deduplicate on `X-Meetzo-Delivery`.

The body is the event payload. `X-Meetzo-Event` contains its event type. `X-Meetzo-Signature` remains the original HMAC-SHA256 signature over the exact UTF-8 body. New receivers can use `X-Meetzo-Signature-V1`, formatted as `t=<unix-seconds>,v1=<hex-hmac>`, where the HMAC input is `<unix-seconds>.<exact-body>`. The timestamp supports a receiver-side replay window. `X-Meetzo-Timestamp` contains the same timestamp.

`max_retries` is the maximum total number of delivery attempts, from 1 to 5. Delays grow by the configured multiplier. A delivery that exhausts its attempts is marked `abandoned`; retry it with `POST /api/integrations/webhooks/deliveries/{deliveryId}/retry`. Delivery history is retained for 90 days. `GET /api/integrations/webhooks/deliveries` accepts `subscription_id`, `status`, `event_type`, `limit` (1 to 100), and the `before` cursor returned as `nextCursor` for stable descending pagination.

Use `POST /api/integrations/webhooks/{subscriptionId}/test` to queue a `webhook.test` event. Rotate a compromised signing key with `POST /api/integrations/webhooks/{subscriptionId}/rotate-secret`; the new secret is returned once, though a request already in flight can finish with the previous key. Disable a subscription to stop new events and abandon queued work; an in-flight request can still finish. Delete a subscription to remove its subscription and delivery history.

For a planned rotation, send `{"graceSeconds":3600}` to the rotation endpoint. The optional overlap can be 1–86400 seconds and defaults to zero. During overlap the existing signature headers use the old key, while `X-Meetzo-Next-Signature` and `X-Meetzo-Next-Signature-V1` carry the new key's signatures in the same formats. Migrate the receiver to accept the new signatures and continue accepting the standard headers after expiry. Check timestamps and deduplicate delivery IDs when verifying. The worker removes expired old keys from the live table. A second overlapping rotation is rejected until the first expires. For a compromised key, rotate without overlap to stop using it immediately for newly prepared deliveries. Requests already in flight may still complete.

Outbound delivery resolves and validates public IPv4 addresses for each attempt, pins the connection to a validated address, and does not follow redirects. DNS waits are limited to five seconds, HTTP requests to ten seconds, and response bodies to 64 KB.

## Public event payloads

| Event | Payload |
| --- | --- |
| `profile.updated` | `{ "uid", "fields": string[], "updatedAt" }`. Contains changed field names, never field values. Presence heartbeats are excluded. |
| `match.created` | `{ "matchId", "userIds": [string, string], "createdAt" }`. Delivered only to subscriptions owned by either participant. |
| `chat.message.created` | `{ "id", "matchId", "senderUid", "timestamp" }`. Message text and media are never included. Delivered only to subscriptions owned by the participants. |
| `webhook.test` | `{ "id", "type": "webhook.test", "createdAt", "data": { "subscriptionId" } }`. Sent only to the requested active subscription. |

List available public types and their JSON Schemas with `GET /api/integrations/events`.

## Developer webhooks

The developer-platform webhook endpoints also use the durable delivery worker
for failed requests. Retries retain the original delivery ID and support the
legacy `X-Webhook-Signature`, `X-Webhook-Event`, and `X-Webhook-Delivery`
headers alongside the Meetzo signature headers. The worker makes up to five
total attempts and recovers pending work after a process restart.
