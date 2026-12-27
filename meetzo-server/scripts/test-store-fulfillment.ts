import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { Hono } from "hono";

const directory = mkdtempSync(join(tmpdir(), "meetzo-store-"));
process.env.DB_PATH = join(directory, "test.sqlite");
process.env.DATA_DIR = directory;
process.env.REVENUECAT_WEBHOOK_SECRET = "test-store-secret";
process.env.REVENUECAT_PLANS = JSON.stringify({ test_pack: "pack_superlikes_5", test_monthly: "premium_monthly" });
try {
  const { runMigrations } = await import("../src/migrate.js");
  runMigrations(process.env.DB_PATH);
  const db = new Database(process.env.DB_PATH);
  db.prepare("INSERT INTO profiles(uid,super_likes_remaining) VALUES('member',0)").run();
  const { handleRevenueCatWebhook } = await import("../src/server/billing.js");
  const { closeDB } = await import("../src/server/env.js");
  const app = new Hono();
  app.post("/store", handleRevenueCatWebhook);
  const send = (id: string, product: string, type = "INITIAL_PURCHASE") => app.request("/store", {
    method: "POST", headers: { authorization: "Bearer test-store-secret", "content-type": "application/json" },
    body: JSON.stringify({ event: { id, type, app_user_id: "member", product_identifier: product } }),
  });
  const profile = () => db.prepare("SELECT super_likes_remaining,plan_tier,premium_expires_at FROM profiles WHERE uid='member'")
    .get() as { super_likes_remaining: number; plan_tier: string; premium_expires_at: string | null };
  try {
    assert.equal((await send("pack", "test_pack")).status, 200);
    assert.equal(profile().super_likes_remaining, 5);
    assert.equal((await send("pack", "test_pack")).status, 200);
    assert.equal(profile().super_likes_remaining, 5);
    assert.equal((await send("sub", "test_monthly")).status, 200);
    const expiry = profile().premium_expires_at;
    assert.equal((await send("sub", "test_monthly")).status, 200);
    assert.equal(profile().premium_expires_at, expiry);
    const queued = db.prepare("SELECT COUNT(*) AS n FROM durable_jobs WHERE kind='billing_notification' AND status='queued'").get() as { n: number };
    assert.equal(queued.n, 2);
    const { runSingleEcosystemWorker } = await import("../src/server/ecosystemWorkers.js");
    assert.equal((await runSingleEcosystemWorker("billing_notification")).processed, 2);
    assert.equal((await send("cancel", "test_monthly", "CANCELLATION")).status, 200);
    assert.equal(profile().premium_expires_at, expiry);
    assert.equal((await send("refund", "test_monthly", "REFUND")).status, 200);
    assert.equal((await send("refund", "test_monthly", "REFUND")).status, 200);
    assert.equal(profile().premium_expires_at, null);
    console.log("store fulfillment: grants, replay, cancellation and refund verified");
  } finally { closeDB(); db.close(); }
} finally { rmSync(directory, { recursive: true, force: true }); }
