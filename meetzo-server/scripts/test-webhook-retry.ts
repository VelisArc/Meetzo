import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";

const directory = mkdtempSync(join(tmpdir(), "meetzo-webhooks-"));
process.env.DB_PATH = join(directory, "test.sqlite");
process.env.DATA_DIR = directory;

try {
  const { runMigrations } = await import("../src/migrate.js");
  runMigrations(process.env.DB_PATH);
  const db = new Database(process.env.DB_PATH);
  const now = Date.now();
  const stamp = new Date(now - 1000).toISOString();
  try {
    db.prepare("INSERT INTO profiles (uid) VALUES (?)").run("owner");
    db.prepare(`INSERT INTO webhooks (id, uid, url, events, secret, is_active, retry_count, created_at, updated_at)
      VALUES ('legacy', 'owner', 'https://example.com/hook', '["webhook.test"]', 'secret', 1, 0, ?, ?)`).run(stamp, stamp);
    db.prepare(`INSERT INTO webhook_deliveries
      (id, subscription_id, webhook_id, event_type, payload_json, attempt, status, next_retry_at, created_at)
      VALUES ('delivery', 'legacy', 'legacy', 'webhook.test', '{"test":true}', 1, 'retrying', ?, ?)`).run(stamp, stamp);
    db.prepare(`INSERT INTO webhook_subscriptions
      (id, uid, url, secret, events_json, created_at, updated_at)
      VALUES ('modern', 'owner', 'https://example.com/modern', 'secret', '["webhook.test"]', ?, ?)`).run(stamp, stamp);
    db.prepare(`INSERT INTO webhook_deliveries
      (id, subscription_id, event_type, payload_json, attempt, status, created_at)
      VALUES ('modern-delivery', 'modern', 'webhook.test', '{"test":true}', 0, 'pending', ?)`).run(stamp);
  } finally {
    db.close();
  }
  const { processWebhookDeliveries } = await import("../src/server/webhookDeliveries.js");
  const { getDB, closeDB } = await import("../src/server/env.js");
  const ids: string[] = [];
  try {
    const send = async (_url: URL, _payload: string, headers: Record<string, string>) => {
      if (headers["X-Meetzo-Delivery"] === "modern-delivery") {
        assert.equal(headers["X-Webhook-Delivery"], undefined);
        return { status: 200, body: "" };
      }
      ids.push(headers["X-Webhook-Delivery"]);
      assert.equal(headers["X-Meetzo-Delivery"], "delivery");
      assert.ok(headers["X-Webhook-Signature"].startsWith("sha256="));
      return { status: ids.length === 1 ? 503 : 200, body: "" };
    };
    assert.equal((await processWebhookDeliveries(now, send)).degraded, true);
    const retry = await getDB().prepare("SELECT status, attempt FROM webhook_deliveries WHERE id = 'delivery'")
      .first<{ status: string; attempt: number }>();
    assert.equal(retry?.status, "retrying");
    assert.equal(retry?.attempt, 2);
    assert.equal((await processWebhookDeliveries(now + 10_000, send)).count, 1);
    assert.deepEqual(ids, ["delivery", "delivery"]);
    const delivered = await getDB().prepare("SELECT status, attempt FROM webhook_deliveries WHERE id = 'delivery'")
      .first<{ status: string; attempt: number }>();
    assert.equal(delivered?.status, "delivered");
    assert.equal(delivered?.attempt, 3);
    const { handleRotateWebhookSecret } = await import("../src/server/apiIntegrations.js");
    const rotate = () => handleRotateWebhookSecret({
      get: () => ({ uid: "owner" }),
      req: { param: () => "modern", text: async () => '{"graceSeconds":3600}' },
    } as unknown as Parameters<typeof handleRotateWebhookSecret>[0]);
    const rotation = await rotate();
    assert.equal(rotation.status, 200);
    const { secret } = await rotation.json() as { secret: string };
    assert.equal((await rotate()).status, 409);
    const queue = async (id: string) => getDB().prepare(`INSERT INTO webhook_deliveries
      (id, subscription_id, event_type, payload_json, attempt, status, created_at)
      VALUES (?, 'modern', 'webhook.test', '{}', 0, 'pending', ?)`)
      .bind(id, stamp).run();
    await queue("overlap");
    const sign = (key: string, value: string) => createHmac("sha256", key).update(value).digest("hex");
    const overlap = await processWebhookDeliveries(now, async (_url, payload, headers) => {
      assert.equal(headers["X-Meetzo-Signature"], sign("secret", payload));
      const timestamp = headers["X-Meetzo-Timestamp"];
      assert.equal(headers["X-Meetzo-Next-Signature-V1"], `t=${timestamp},v1=${sign(secret, `${timestamp}.${payload}`)}`);
      return { status: 200, body: "" };
    });
    assert.equal(overlap.count, 1);
    await queue("after-overlap");
    const expired = await processWebhookDeliveries(Date.now() + 3_601_000, async (_url, payload, headers) => {
      assert.equal(headers["X-Meetzo-Signature"], sign(secret, payload));
      assert.equal(headers["X-Meetzo-Next-Signature-V1"], undefined);
      return { status: 200, body: "" };
    });
    assert.equal(expired.count, 1);
    const keyState = await getDB().prepare("SELECT previous_secret FROM webhook_subscriptions WHERE id='modern'")
      .first<{ previous_secret: string | null }>();
    assert.equal(keyState?.previous_secret, null);
    console.log("webhook retry: durable retry and signing key overlap verified");
  } finally {
    closeDB();
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
