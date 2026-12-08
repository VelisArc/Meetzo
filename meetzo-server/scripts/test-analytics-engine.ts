/**
 * Database-backed regression coverage for the analytics engine.
 *
 * The engine was written against a different database interface and a
 * different event schema than this project actually has, so these checks pin
 * the contract that makes it usable:
 *   1. an event written through the API lands in the canonical
 *      analytics_events table with a valid category;
 *   2. the original client category survives a round trip;
 *   3. funnels, cohorts, real-time metrics and A/B analysis read real rows;
 *   4. unauthenticated callers are refused.
 */
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";

const tempDir = mkdtempSync(join(tmpdir(), "meetzo-analytics-"));
process.env.DB_PATH = join(tempDir, "test.sqlite");
process.env.MIGRATIONS_DIR = join(import.meta.dirname, "..", "migrations");
mkdirSync(tempDir, { recursive: true });

const { closeDB, getDB } = await import("../src/server/env.js");
const { runMigrations } = await import("../src/migrate.js");
const {
  handleTrackEvent,
  handleTrackBatch,
  handleQueryEvents,
  handleGetFunnel,
  handleGetCohortRetention,
  handleAnalyzeABTest,
  handleGetRealTimeMetrics,
  handleGetEventSchemas,
  handleExportEvents,
  flushEventBuffer,
} = await import("../src/server/analyticsEngine.js");

runMigrations(process.env.DB_PATH);
const db = getDB();
const now = new Date().toISOString();

db.raw.prepare(`INSERT INTO profiles (uid, email, full_name, created_at, updated_at)
  VALUES ('u1', 'u1@example.com', 'U1', ?, ?),
         ('u2', 'u2@example.com', 'U2', ?, ?),
         ('u3', 'u3@example.com', 'U3', ?, ?),
         ('u4', 'u4@example.com', 'U4', ?, ?),
         ('u5', 'u5@example.com', 'U5', ?, ?)`)
  .run(now, now, now, now, now, now, now, now, now, now);

const base = new Hono();
base.use("*", async (c, next) => {
  const header = c.req.header("x-test-uid");
  if (header) (c as unknown as { set: (k: "user", v: { uid: string }) => void }).set("user", { uid: header });
  await next();
});
base.post("/api/analytics/track", handleTrackEvent);
base.post("/api/analytics/track/batch", handleTrackBatch);
base.get("/api/analytics/events", handleQueryEvents);
base.get("/api/analytics/funnel", handleGetFunnel);
base.get("/api/analytics/cohort", handleGetCohortRetention);
base.get("/api/analytics/ab-test", handleAnalyzeABTest);
base.get("/api/analytics/realtime", handleGetRealTimeMetrics);
base.get("/api/analytics/schemas", handleGetEventSchemas);
base.get("/api/analytics/export", handleExportEvents);

async function call(uid: string, method: string, path: string, body?: unknown) {
  return base.request(path, {
    method,
    headers: { ...(uid ? { "x-test-uid": uid } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}

const row = (sql: string, ...params: unknown[]) => db.raw.prepare(sql).get(...params) as Record<string, unknown> | undefined;
const rows = (sql: string, ...params: unknown[]) => db.raw.prepare(sql).all(...params) as Array<Record<string, unknown>>;

function insertEvent(eventName: string, uid: string, timestamp: string, properties: Record<string, unknown> = {}) {
  db.raw.prepare(`INSERT INTO analytics_events
    (id, event_name, category, uid, session_id, properties_json, user_properties_json, platform, timestamp, received_at)
    VALUES (?, ?, 'engagement', ?, 'seed-session', ?, '{}', 'web', ?, ?)`)
    .run(crypto.randomUUID(), eventName, uid, JSON.stringify(properties), timestamp, timestamp);
}

let failures = 0;
const check = (name: string, fn: () => Promise<void>) =>
  fn().then(
    () => console.log(`ok — ${name}`),
    (error) => { failures++; console.error(`FAIL — ${name}: ${error instanceof Error ? error.message : error}`); },
  );

await check("a tracked event is persisted in the canonical schema", async () => {
  const response = await call("u1", "POST", "/api/analytics/track", {
    eventName: "custom_probe",
    eventCategory: "core_product",
    sessionId: "session-1",
    platform: "web",
    appVersion: "2.34.0",
    properties: { foo: "bar" },
    deviceInfo: { deviceType: "mobile", os: "Android", osVersion: "15", screenWidth: 1080, screenHeight: 2400, timezone: "UTC", language: "en", isEmulator: false },
    location: { country: "IN", city: "Pune", isVpn: false, isProxy: false },
  });
  assert.equal(response.status, 200);
  const payload = await response.json() as { eventId: string; success: boolean };
  assert.ok(payload.eventId, "an event id is returned");
  assert.equal(payload.success, true);

  await flushEventBuffer(db);
  const stored = row("SELECT * FROM analytics_events WHERE id = ?", payload.eventId);
  assert.ok(stored, "the row exists");
  assert.equal(stored?.uid, "u1");
  assert.equal(stored?.category, "matching", "the client category is mapped to a canonical one");
  assert.equal(stored?.country, "IN");
  const properties = JSON.parse(String(stored?.properties_json));
  assert.equal(properties.foo, "bar");
  assert.equal(properties.event_category, "core_product", "the original category is preserved");
});

await check("events round-trip through the query API", async () => {
  const response = await call("u1", "GET", "/api/analytics/events?event_name=custom_probe");
  assert.equal(response.status, 200);
  const payload = await response.json() as { total: number; events: Array<{ eventCategory: string; userId: string }> };
  assert.equal(payload.total, 1);
  assert.equal(payload.events[0].eventCategory, "core_product");
  assert.equal(payload.events[0].userId, "u1");
});

await check("batch tracking persists every valid event", async () => {
  const response = await call("u1", "POST", "/api/analytics/track/batch", {
    events: [
      { eventName: "batch_one", eventCategory: "engagement", sessionId: "s2", properties: {} },
      { eventName: "batch_two", eventCategory: "feature", sessionId: "s2", properties: {} },
      { eventName: "", eventCategory: "engagement", sessionId: "s2" },
    ],
  });
  assert.equal(response.status, 200);
  const payload = await response.json() as { count: number };
  assert.equal(payload.count, 2, "the invalid event is skipped");
  await flushEventBuffer(db);
  assert.equal(rows("SELECT id FROM analytics_events WHERE event_name IN ('batch_one','batch_two')").length, 2);
});

await check("a funnel counts only users who completed the steps in order", async () => {
  const t = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  insertEvent("user_signup", "u2", t(50));
  insertEvent("user_onboarding_completed", "u2", t(40));
  insertEvent("swipe_right", "u2", t(30));
  insertEvent("match_formed", "u2", t(20));
  // A user who matched before swiping must not count as a completed funnel.
  insertEvent("user_signup", "u3", t(50));
  insertEvent("user_onboarding_completed", "u3", t(40));
  insertEvent("match_formed", "u3", t(35));
  insertEvent("swipe_right", "u3", t(30));

  const response = await call("u1", "GET", "/api/analytics/funnel?name=signup_to_first_match");
  assert.equal(response.status, 200);
  const payload = await response.json() as { steps: Array<{ count: number; eventName: string }>; overallConversionRate: number; totalUsers: number };
  assert.equal(payload.totalUsers, 2);
  assert.equal(payload.steps[0].count, 2);
  assert.equal(payload.steps[payload.steps.length - 1].count, 1, "only the ordered sequence converts");
});

await check("cohort retention reads acquisition and return events", async () => {
  const day0 = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const day1 = new Date(Date.now() - 86_400_000).toISOString();
  insertEvent("cohort_probe", "u5", day0);
  insertEvent("return_probe", "u5", day1);

  const response = await call("u1", "GET", "/api/analytics/cohort?cohortEvent=cohort_probe&returnEvent=return_probe&period=day&maxPeriods=3");
  assert.equal(response.status, 200);
  const payload = await response.json() as Array<{ cohortSize: number; retention: Array<{ periodIndex: number; retainedCount: number }> }>;
  assert.ok(Array.isArray(payload) && payload.length >= 1);
  assert.equal(payload[0].cohortSize, 1);
  assert.ok(payload[0].retention.some((entry) => entry.retainedCount === 1));
});

await check("real-time metrics summarize the last five minutes", async () => {
  const response = await call("u1", "GET", "/api/analytics/realtime");
  assert.equal(response.status, 200);
  const payload = await response.json() as { activeUsers: number; topEvents: Array<{ eventName: string }>; timestamp: string };
  assert.ok(payload.activeUsers >= 1);
  assert.ok(payload.topEvents.length >= 1);
  assert.ok(payload.timestamp);
});

await check("A/B analysis uses the experiment assignment table", async () => {
  const assignedAt = new Date().toISOString();
  db.raw.prepare(`INSERT INTO ab_experiments
    (id, key, name, hypothesis, status, variants_json, primary_metric_key, created_by, created_at, updated_at)
    VALUES ('exp-1', 'exp-1', 'Checkout copy', 'Shorter copy converts better', 'running',
            '[{"id":"A","name":"Control","weight":50,"is_control":true},{"id":"B","name":"Short","weight":50,"is_control":false}]',
            'purchase_completed', 'admin', ?, ?)`).run(assignedAt, assignedAt);
  db.raw.prepare(`INSERT INTO experiment_assignments (experiment_id, uid, variant_id, assigned_at)
    VALUES ('exp-1', 'u1', 'A', ?), ('exp-1', 'u2', 'A', ?), ('exp-1', 'u3', 'B', ?), ('exp-1', 'u4', 'B', ?)`)
    .run(assignedAt, assignedAt, assignedAt, assignedAt);
  insertEvent("purchase_completed", "u1", new Date().toISOString(), { price_cents: 500 });
  insertEvent("purchase_completed", "u3", new Date().toISOString(), { price_cents: 900 });

  const response = await call("u1", "GET", "/api/analytics/ab-test?experiment_id=exp-1&metric=revenue");
  assert.equal(response.status, 200);
  const payload = await response.json() as { variantA: { sampleSize: number; conversions: number; revenue: number }; variantB: { sampleSize: number; conversions: number } };
  assert.equal(payload.variantA.sampleSize, 2);
  assert.equal(payload.variantA.conversions, 1);
  assert.equal(payload.variantA.revenue, 500);
  assert.equal(payload.variantB.conversions, 1);
});

await check("schemas, export and authentication behave", async () => {
  const schemas = await call("u1", "GET", "/api/analytics/schemas");
  assert.equal(schemas.status, 200);
  const schemaPayload = await schemas.json() as { schemas: Record<string, unknown> };
  assert.ok(Object.keys(schemaPayload.schemas).length > 0);

  const exported = await call("u1", "GET", "/api/analytics/export?format=csv");
  assert.equal(exported.status, 200);
  assert.ok((await exported.text()).startsWith("eventId,userId"));

  const anonymous = await call("", "GET", "/api/analytics/realtime");
  assert.equal(anonymous.status, 401);
});

closeDB();
if (failures) {
  console.error(`\n${failures} analytics check(s) failed`);
  process.exit(1);
}
console.log("\nAll analytics checks passed");
process.exit(0);
