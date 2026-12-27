import crypto from "node:crypto";
import https from "node:https";
import { isIP } from "node:net";
import { lookup as dnsLookup } from "node:dns/promises";
import { getDB } from "./env.js";
import { nowIso } from "../shared/common.js";

const DELIVERY_BATCH_SIZE = 25;
const DELIVERY_CONCURRENCY = 5;
const DELIVERY_LEASE_MS = 5 * 60_000;
const DELIVERY_RETENTION_DAYS = 90;

type RetryPolicy = { max_retries: number; backoff_multiplier: number; initial_delay_ms: number };
type DeliveryRow = {
  id: string;
  subscription_id: string;
  webhook_id: string | null;
  event_type: string;
  payload_json: string;
  attempt: number;
  claimed_at: string | null;
  url: string | null;
  secret: string | null;
  previous_secret: string | null;
  previous_secret_expires_at: string | null;
  retry_policy_json: string | null;
  is_active: number | null;
};

export function parseWebhookUrl(raw: unknown): URL | null {
  if (typeof raw !== "string") return null;
  try {
    const url = new URL(raw);
    const hostname = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")
      || isIP(hostname) !== 0 || hostname.startsWith("[") || !hostname.includes(".")
      || hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local")
      || hostname.endsWith(".internal") || hostname.endsWith(".lan") || hostname.endsWith(".home")) return null;
    return url;
  } catch {
    return null;
  }
}

function isPublicIpv4(address: string): boolean {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && (b === 0 || b === 168 || (b === 88 && c === 99)))
    || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100)))
    || (a === 203 && b === 0 && c === 113)) return false;
  return true;
}

export async function postWebhook(url: URL, payload: string, headers: Record<string, string>): Promise<{ status: number; body: string }> {
  if (!parseWebhookUrl(url.href)) throw new Error("Invalid webhook destination");
  // DNS lookup cannot be cancelled on every platform. Bound the wait even if
  // the operating system resolver is stalled.
  let dnsTimer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    dnsTimer = setTimeout(() => reject(new Error("Webhook DNS lookup timed out")), 5_000);
  });
  const records = await Promise.race([
    dnsLookup(url.hostname, { family: 4, all: true, verbatim: true }), deadline,
  ]).finally(() => clearTimeout(dnsTimer));
  if (records.length === 0 || records.some((record) => !isPublicIpv4(record.address))) {
    throw new Error("Webhook host resolves to a non-public address");
  }
  // Pin the validated address for this request so a DNS change cannot redirect
  // the connection between validation and socket establishment.
  const address = records[0].address;
  return await new Promise((resolve, reject) => {
    const request = https.request({
      hostname: address,
      servername: url.hostname,
      port: 443,
      path: `${url.pathname}${url.search}`,
      method: "POST",
      headers: { ...headers, Host: url.host },
      agent: false,
      // An inactivity timeout alone permits a peer to keep the worker occupied
      // indefinitely by sending a slow stream of bytes.
      signal: AbortSignal.timeout(10_000),
      timeout: 10_000,
    }, (response) => {
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > 64 * 1024) {
          request.destroy(new Error("Webhook response exceeded 64 KB"));
          return;
        }
        chunks.push(chunk);
      });
      response.once("aborted", () => reject(new Error("Webhook response was interrupted")));
      response.once("error", reject);
      response.once("end", () => resolve({ status: response.statusCode || 0, body: Buffer.concat(chunks).toString("utf8") }));
    });
    request.once("timeout", () => request.destroy(new Error("Webhook request timed out")));
    request.once("error", reject);
    request.end(payload);
  });
}

function normalizeRetryPolicy(value: unknown): RetryPolicy | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const max_retries = Number(input.max_retries);
  const backoff_multiplier = Number(input.backoff_multiplier);
  const initial_delay_ms = Number(input.initial_delay_ms);
  if (!Number.isInteger(max_retries) || max_retries < 1 || max_retries > 5
    || !Number.isFinite(backoff_multiplier) || backoff_multiplier < 1 || backoff_multiplier > 2
    || !Number.isInteger(initial_delay_ms) || initial_delay_ms < 100 || initial_delay_ms > 10_000) return null;
  return { max_retries, backoff_multiplier, initial_delay_ms };
}

/** Queue one event only for subscriptions owned by the affected members. */
export async function emitWebhookEvent(
  eventType: string,
  payload: Record<string, unknown>,
  recipientUids: string[],
  sourceEventId: string,
): Promise<void> {
  const recipients = [...new Set(recipientUids.filter((uid) => typeof uid === "string" && uid.length > 0))];
  if (!recipients.length || !sourceEventId) return;
  const db = getDB();
  const subscriptions = await db.prepare(`
    SELECT id, uid, events_json FROM webhook_subscriptions
    WHERE is_active = 1 AND uid IN (${recipients.map(() => "?").join(",")})
  `).bind(...recipients).all<{ id: string; uid: string; events_json: string }>();
  const createdAt = nowIso();
  const serialized = JSON.stringify(payload);
  for (const subscription of subscriptions.results || []) {
    let events: unknown;
    try { events = JSON.parse(subscription.events_json); } catch { continue; }
    if (!Array.isArray(events) || !events.includes(eventType)) continue;
    await db.prepare(`
      INSERT OR IGNORE INTO webhook_deliveries
        (id, subscription_id, event_type, payload_json, attempt, status, next_retry_at, created_at, source_event_id)
      VALUES (?, ?, ?, ?, 0, 'pending', ?, ?, ?)
    `).bind(crypto.randomUUID(), subscription.id, eventType, serialized, createdAt, createdAt, sourceEventId).run();
  }
}

async function processOneDelivery(
  row: DeliveryRow,
  now: number,
  send: typeof postWebhook,
): Promise<"processed" | "degraded" | "skipped"> {
  const db = getDB();
  const staleBefore = new Date(now - DELIVERY_LEASE_MS).toISOString();
  const claimAt = new Date(now).toISOString();
  const claimToken = crypto.randomUUID();
  let policy: RetryPolicy | null = null;
  try { policy = row.retry_policy_json ? normalizeRetryPolicy(JSON.parse(row.retry_policy_json)) : null; } catch {}
  const maxAttempts = policy?.max_retries || 0;
  const claim = await db.prepare(`
    UPDATE webhook_deliveries
    SET claimed_at = ?, claim_token = ?,
      attempt = CASE WHEN claimed_at IS NOT NULL AND claimed_at <= ? AND attempt >= ? THEN attempt ELSE attempt + 1 END,
      next_retry_at = NULL
    WHERE id = ? AND (
      (status IN ('pending','retrying') AND claimed_at IS NULL AND COALESCE(next_retry_at, created_at) <= ?)
      OR (status IN ('pending','retrying') AND claimed_at IS NOT NULL AND claimed_at <= ?)
    )
  `).bind(claimAt, claimToken, staleBefore, maxAttempts, row.id, new Date(now).toISOString(), staleBefore).run();
  if (Number(claim.meta?.changes ?? 0) !== 1) return "skipped";

  const claimed = await db.prepare("SELECT attempt FROM webhook_deliveries WHERE id = ? AND claim_token = ?")
    .bind(row.id, claimToken).first<{ attempt: number }>();
  const attempt = Number(claimed?.attempt || 1);
  const recordFailure = async () => {
    try {
      if (row.webhook_id) {
        await db.prepare("UPDATE webhooks SET last_triggered_at = ?, updated_at = ? WHERE id = ?")
          .bind(nowIso(), nowIso(), row.webhook_id).run();
      } else {
        await db.prepare("UPDATE webhook_subscriptions SET failure_count = failure_count + 1, last_failure_at = ? WHERE id = ?")
          .bind(nowIso(), row.subscription_id).run();
      }
    } catch {
      console.error("Failed to update webhook failure statistics");
    }
  };
  const finish = async (status: "delivered" | "retrying" | "abandoned", fields: {
    responseStatus?: number | null; responseBody?: string; lastError?: string | null; nextRetryAt?: string | null; deliveredAt?: string | null;
  }) => {
    await db.prepare(`
      UPDATE webhook_deliveries SET status = ?, response_status = ?, response_body = ?, last_error = ?,
        next_retry_at = ?, delivered_at = ?, claimed_at = NULL, claim_token = NULL
      WHERE id = ? AND claim_token = ?
    `).bind(status, fields.responseStatus ?? null, fields.responseBody?.slice(0, 4096) ?? null,
      fields.lastError ?? null, fields.nextRetryAt ?? null, fields.deliveredAt ?? null, row.id, claimToken).run();
  };

  if (!row.url || !row.secret || Number(row.is_active) !== 1) {
    await finish("abandoned", { lastError: "Subscription is missing or inactive" });
    return "skipped";
  }
  const target = parseWebhookUrl(row.url);
  if (!target || !policy) {
    await finish("abandoned", { lastError: "Invalid webhook endpoint or retry policy" });
    await recordFailure();
    return "degraded";
  }
  if (attempt > policy.max_retries || (row.claimed_at && row.attempt >= policy.max_retries)) {
    await finish("abandoned", { lastError: "Delivery lease expired after the final attempt" });
    await recordFailure();
    return "degraded";
  }

  let payload: string;
  try {
    const decoded: unknown = JSON.parse(row.payload_json);
    if (decoded === null || typeof decoded !== "object" || Array.isArray(decoded)) throw new Error("invalid payload");
    payload = JSON.stringify(decoded);
  } catch {
    await finish("abandoned", { lastError: "Invalid stored event payload" });
    return "degraded";
  }

  try {
    const timestamp = Math.floor(now / 1000).toString();
    const previousSecret = row.previous_secret_expires_at && Date.parse(row.previous_secret_expires_at) > Math.max(now, Date.now())
      ? row.previous_secret : null;
    const primarySecret = previousSecret || row.secret;
    const signature = crypto.createHmac("sha256", primarySecret).update(payload).digest("hex");
    const signedV1 = crypto.createHmac("sha256", primarySecret).update(`${timestamp}.${payload}`).digest("hex");
    const nextSignature = previousSecret
      ? crypto.createHmac("sha256", row.secret).update(payload).digest("hex") : null;
    const nextSignedV1 = previousSecret
      ? crypto.createHmac("sha256", row.secret).update(`${timestamp}.${payload}`).digest("hex") : null;
    const response = await send(target, payload, {
      "Content-Type": "application/json",
      "X-Meetzo-Signature": signature,
      "X-Meetzo-Signature-V1": `t=${timestamp},v1=${signedV1}`,
      "X-Meetzo-Timestamp": timestamp,
      ...(nextSignature && nextSignedV1 ? {
        "X-Meetzo-Next-Signature": nextSignature,
        "X-Meetzo-Next-Signature-V1": `t=${timestamp},v1=${nextSignedV1}`,
      } : {}),
      "X-Meetzo-Delivery": row.id,
      "X-Meetzo-Event": row.event_type,
      ...(row.webhook_id ? {
        "X-Webhook-Signature": `sha256=${signature}`,
        "X-Webhook-Event": row.event_type,
        "X-Webhook-Delivery": row.id,
      } : {}),
      "User-Agent": "Meetzo-Webhook/2.0",
    });
    if (response.status >= 200 && response.status < 300) {
      const deliveredAt = nowIso();
      await finish("delivered", { responseStatus: response.status, responseBody: response.body, lastError: "", deliveredAt });
      try {
        if (row.webhook_id) {
          await db.prepare("UPDATE webhooks SET last_triggered_at = ?, last_status = ?, updated_at = ? WHERE id = ?")
            .bind(deliveredAt, response.status, deliveredAt, row.webhook_id).run();
        } else {
          await db.prepare(`UPDATE webhook_subscriptions SET last_success_at = ?, failure_count = 0 WHERE id = ?`)
            .bind(deliveredAt, row.subscription_id).run();
        }
      } catch {
        console.error("Failed to update webhook success statistics");
      }
      return "processed";
    }
    const message = `HTTP ${response.status}: ${response.body}`.slice(0, 1000);
    if (attempt >= policy.max_retries) {
      await finish("abandoned", { responseStatus: response.status, responseBody: message, lastError: message });
      await recordFailure();
      return "degraded";
    }
    const delay = Math.min(60 * 60_000, policy.initial_delay_ms * Math.pow(policy.backoff_multiplier, attempt - 1));
    await finish("retrying", { responseStatus: response.status, responseBody: message, lastError: message, nextRetryAt: new Date(now + delay).toISOString() });
    return "degraded";
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 1000);
    if (attempt >= policy.max_retries) {
      await finish("abandoned", { responseBody: message, lastError: message });
      await recordFailure();
      return "degraded";
    }
    const delay = Math.min(60 * 60_000, policy.initial_delay_ms * Math.pow(policy.backoff_multiplier, attempt - 1));
    await finish("retrying", { responseBody: message, lastError: message, nextRetryAt: new Date(now + delay).toISOString() });
    return "degraded";
  }
}

/** Durable, leased delivery queue. Network calls happen outside API requests. */
export async function processWebhookDeliveries(
  now = Date.now(),
  send: typeof postWebhook = postWebhook,
): Promise<{ count: number; degraded: boolean }> {
  const db = getDB();
  const current = new Date(now).toISOString();
  const stale = new Date(now - DELIVERY_LEASE_MS).toISOString();
  // Expired signing keys are no longer used or retained in the live table.
  await db.prepare(`UPDATE webhook_subscriptions SET previous_secret = NULL, previous_secret_expires_at = NULL
    WHERE previous_secret_expires_at <= ?`).bind(current).run();
  const due = await db.prepare(`
    SELECT d.id, d.subscription_id, d.webhook_id, d.event_type, d.payload_json, d.attempt, d.claimed_at,
      CASE WHEN d.webhook_id IS NOT NULL THEN w.url ELSE s.url END AS url,
      CASE WHEN d.webhook_id IS NOT NULL THEN w.secret ELSE s.secret END AS secret,
      CASE WHEN d.webhook_id IS NULL AND s.previous_secret_expires_at > ? THEN s.previous_secret END AS previous_secret,
      CASE WHEN d.webhook_id IS NULL THEN s.previous_secret_expires_at END AS previous_secret_expires_at,
      CASE WHEN d.webhook_id IS NOT NULL THEN '{"max_retries":5,"backoff_multiplier":2,"initial_delay_ms":2000}'
        ELSE s.retry_policy_json END AS retry_policy_json,
      CASE WHEN d.webhook_id IS NOT NULL THEN w.is_active ELSE s.is_active END AS is_active
    FROM webhook_deliveries d
    LEFT JOIN webhook_subscriptions s ON s.id = d.subscription_id
    LEFT JOIN webhooks w ON w.id = d.webhook_id
    WHERE d.status IN ('pending','retrying') AND (
      (d.claimed_at IS NULL AND COALESCE(d.next_retry_at, d.created_at) <= ?)
      OR (d.claimed_at IS NOT NULL AND d.claimed_at <= ?)
    )
    ORDER BY COALESCE(d.next_retry_at, d.created_at), d.created_at LIMIT ?
  `).bind(current, current, stale, DELIVERY_BATCH_SIZE).all<DeliveryRow>();

  const rows = due.results || [];
  let cursor = 0;
  let count = 0;
  let degraded = false;
  const run = async () => {
    while (cursor < rows.length) {
      const row = rows[cursor++];
      const outcome = await processOneDelivery(row, now, send).catch((error) => {
        degraded = true;
        console.error("webhook delivery worker failed:", error instanceof Error ? error.name : "unknown");
        return "degraded" as const;
      });
      if (outcome === "processed") count++;
      if (outcome === "degraded") degraded = true;
    }
  };
  await Promise.all(Array.from({ length: Math.min(DELIVERY_CONCURRENCY, rows.length) }, run));
  const retentionCutoff = new Date(now - DELIVERY_RETENTION_DAYS * 24 * 60 * 60_000).toISOString();
  await db.prepare(`
    DELETE FROM webhook_deliveries
    WHERE status IN ('delivered','failed','abandoned') AND created_at < ?
  `).bind(retentionCutoff).run();
  return { count, degraded };
}
