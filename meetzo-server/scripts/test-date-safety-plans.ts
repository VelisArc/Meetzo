/** Regression coverage for the web and Android Date Safety Planner contract. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";

const previousDbPath = process.env.DB_PATH;
const previousMigrationsDir = process.env.MIGRATIONS_DIR;
const tempDir = mkdtempSync(join(tmpdir(), "meetzo-date-safety-"));
process.env.DB_PATH = join(tempDir, "test.sqlite");
process.env.MIGRATIONS_DIR = join(import.meta.dirname, "..", "migrations");

let closeDB: (() => void) | undefined;

try {
  const [{ runMigrations }, database, api, safety] = await Promise.all([
    import("../src/migrate.js"),
    import("../src/server/env.js"),
    import("../src/server/api.js"),
    import("../src/server/safetyEnhancements.js"),
  ]);
  closeDB = database.closeDB;
  runMigrations(process.env.DB_PATH as string);
  const db = database.getDB();
  const now = new Date().toISOString();
  db.raw.prepare(`INSERT INTO profiles (uid, email, full_name, created_at, updated_at)
    VALUES ('alice', 'alice@example.test', 'Alice', ?, ?),
           ('bob', 'bob@example.test', 'Bob', ?, ?),
           ('carol', 'carol@example.test', 'Carol', ?, ?)`)
    .run(now, now, now, now, now, now);
  db.raw.prepare("INSERT INTO matches (id, users, created_at) VALUES (?, ?, ?), (?, ?, ?)")
    .run("match-alice-bob", '["alice","bob"]', now, "match-alice-carol", '["alice","carol"]', now);

  const app = new Hono();
  app.use("*", async (c, next) => {
    const uid = c.req.header("x-test-uid");
    if (uid) c.set("user" as never, { uid, email: `${uid}@example.test`, provider: "email" } as never);
    await next();
  });
  app.get("/api/safety/date-plans", (c) => api.handleDateSafetyPlans(c as never));
  app.post("/api/safety/date-plans", (c) => api.handleDateSafetyPlans(c as never));
  app.post("/api/safety/date-plans/:id/:action", (c) => api.handleDateSafetyPlanAction(c as never));
  app.get("/api/safety/date-checkins", (c) => safety.handleGetDateCheckins(c as never));
  app.post("/api/safety/date-checkin", (c) => safety.handleCreateDateCheckin(c as never));
  app.post("/api/safety/date-checkin/:checkinId/respond", (c) => safety.handleRespondToDateCheckin(c as never));

  async function call(uid: string, method: string, path: string, body?: unknown): Promise<Response> {
    return app.request(path, {
      method,
      headers: {
        ...(uid ? { "x-test-uid": uid } : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  const unauthorized = await call("", "GET", "/api/safety/date-plans");
  assert.equal(unauthorized.status, 401, "date plans require an authenticated owner");

  const scheduledAt = new Date(Date.now() + 60 * 60_000).toISOString();
  const create = await call("alice", "POST", "/api/safety/date-plans", {
    matchId: "match-alice-bob",
    scheduledAt,
    venueLabel: "Coffee shop",
  });
  assert.equal(create.status, 201, "a matched user can create a date plan");
  const createPayload = await create.json() as { plan: Record<string, unknown> };
  const plan = createPayload.plan;
  assert.equal(plan.matchId, "match-alice-bob");
  assert.equal(plan.venueLabel, "Coffee shop");
  assert.equal(plan.status, "planned");
  assert.ok(typeof plan.id === "string" && plan.id.length > 0);
  const planId = String(plan.id);

  const allPlans = await call("alice", "GET", "/api/safety/date-plans");
  assert.equal(allPlans.status, 200, "Android can load all plans without a match filter");
  const allPlanPayload = await allPlans.json() as Array<Record<string, unknown>>;
  assert.ok(Array.isArray(allPlanPayload), "the plan list remains a direct array for Retrofit and web");
  assert.equal(allPlanPayload.length, 1);

  const byMatch = await call("alice", "GET", "/api/safety/date-plans?matchId=match-alice-bob");
  const byMatchPayload = await byMatch.json() as Array<Record<string, unknown>>;
  assert.equal(byMatchPayload.length, 1, "the web match-filtered list remains available");

  const invalidMatch = await call("alice", "GET", "/api/safety/date-plans?matchId=bad%2Fmatch");
  assert.equal(invalidMatch.status, 400, "malformed match filters are rejected");

  const otherOwnerPlans = await call("bob", "GET", "/api/safety/date-plans");
  assert.deepEqual(await otherOwnerPlans.json(), [], "plan listings stay scoped to the authenticated owner");

  const createCheckin = await call("alice", "POST", "/api/safety/date-checkin", {
    dateSafetyPlanId: planId,
    checkinType: "arrival",
    scheduledAt,
  });
  assert.equal(createCheckin.status, 201, "the plan owner can schedule an arrival check-in");
  const checkinPayload = await createCheckin.json() as { checkin: Record<string, unknown> };
  const checkinId = String(checkinPayload.checkin.id);
  assert.equal(checkinPayload.checkin.dateSafetyPlanId, planId);
  assert.equal(checkinPayload.checkin.status, "pending");

  const otherOwnerCheckins = await call("bob", "GET", "/api/safety/date-checkins?matchId=match-alice-bob");
  assert.deepEqual((await otherOwnerCheckins.json() as { checkins: unknown[] }).checkins, [], "check-ins are private to their owner");

  const respond = await call("alice", "POST", `/api/safety/date-checkin/${checkinId}/respond`, { status: "safe" });
  assert.equal(respond.status, 200, "the owner can submit a safe check-in");
  const listCheckins = await call("alice", "GET", `/api/safety/date-checkins?planId=${encodeURIComponent(planId)}`);
  const checkinListPayload = await listCheckins.json() as { checkins: Array<Record<string, unknown>> };
  assert.equal(checkinListPayload.checkins[0]?.status, "responded_safe");

  const staleAction = await call("alice", "POST", `/api/safety/date-plans/${planId}/checkin`);
  assert.equal(staleAction.status, 400, "the old Android action name is rejected");
  const checkInPlan = await call("alice", "POST", `/api/safety/date-plans/${planId}/check-in`);
  assert.equal(checkInPlan.status, 200, "the supported check-in action suppresses plan escalation");

  const finalPlans = await call("alice", "GET", "/api/safety/date-plans");
  const finalPlanPayload = await finalPlans.json() as Array<Record<string, unknown>>;
  assert.equal(finalPlanPayload[0]?.status, "checked_in");

  console.log("date-safety-plans: owner scope, wire shapes, check-in lifecycle and supported actions passed");
} finally {
  closeDB?.();
  if (previousDbPath === undefined) delete process.env.DB_PATH;
  else process.env.DB_PATH = previousDbPath;
  if (previousMigrationsDir === undefined) delete process.env.MIGRATIONS_DIR;
  else process.env.MIGRATIONS_DIR = previousMigrationsDir;
  rmSync(tempDir, { recursive: true, force: true });
}
