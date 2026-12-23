/** Database-backed regression coverage for mutual couple consent and legacy rows. */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";

const tempDir = mkdtempSync(join(tmpdir(), "meetzo-couple-consent-"));
const previousDbPath = process.env.DB_PATH;
const previousMigrationsDir = process.env.MIGRATIONS_DIR;
let closeDatabase = () => {};
process.env.DB_PATH = join(tempDir, "test.sqlite");
process.env.MIGRATIONS_DIR = join(import.meta.dirname, "..", "migrations");

try {
  const { closeDB, getDB } = await import("../src/server/env.js");
  closeDatabase = closeDB;
  const { runMigrations } = await import("../src/migrate.js");
  const { registerRelationshipHealthRoutes } = await import("../src/server/relationshipHealth.js");
  runMigrations(process.env.DB_PATH);
  const db = getDB();

  const now = new Date().toISOString();
  for (const [uid, name] of [["owner", "Owner"], ["partner", "Partner"], ["other", "Other"]]) {
    db.raw.prepare("INSERT INTO profiles (uid, email, full_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
      .run(uid, `${uid}@example.com`, name, now, now);
  }
  db.raw.prepare("INSERT INTO matches (id, users, created_at) VALUES (?, ?, ?), (?, ?, ?)")
    .run("match-owner-partner", '["owner","partner"]', now, "match-owner-other", '["owner","other"]', now);

  // Simulate a relationship created by the old schema before uid_a/uid_b existed.
  db.raw.prepare(`INSERT INTO couples (id, user_a, user_b, status, started_at, metadata_json)
    VALUES ('legacy-couple', 'owner', 'partner', 'ended', ?, '{}')`).run(now);
  const migration = readFileSync(join(import.meta.dirname, "..", "migrations", "0155_relationship_couple_consent.sql"), "utf8");
  db.raw.exec(migration);
  const backfilled = db.raw.prepare("SELECT uid_a, uid_b FROM couples WHERE id = 'legacy-couple'").get() as { uid_a: string; uid_b: string };
  assert.deepEqual(backfilled, { uid_a: "owner", uid_b: "partner" }, "legacy member IDs are available to the consent routes");

  const app = new Hono();
  app.use("*", async (c, next) => {
    const uid = c.req.header("x-test-uid");
    if (uid) (c as unknown as { set: (key: "user", value: { uid: string }) => void }).set("user", { uid });
    await next();
  });
  registerRelationshipHealthRoutes(app);
  const call = (uid: string, method: "GET" | "POST" | "PATCH", path: string, body?: unknown) => app.request(path, {
    method,
    headers: { "x-test-uid": uid, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const firstInviteResponse = await call("owner", "POST", "/api/relationship/couple", { uid_b: "partner" });
  assert.equal(firstInviteResponse.status, 201, "a current match can receive a consent invitation");
  const firstInvite = await firstInviteResponse.json() as { id: string };
  const couplesBeforeConsent = await call("owner", "GET", "/api/relationship/couples");
  assert.equal(couplesBeforeConsent.status, 200);
  const beforeRows = await couplesBeforeConsent.json() as Array<{ status: string }>;
  assert.ok(beforeRows.every((couple) => couple.status !== "active"), "sending an invitation does not activate a couple");
  assert.equal((await call("owner", "POST", `/api/relationship/couple-invitations/${firstInvite.id}/respond`, { response: "accept" })).status, 404,
    "the requester cannot accept on the recipient's behalf");
  const outgoing = await call("owner", "GET", "/api/relationship/couple-invitations");
  assert.equal(((await outgoing.json()) as { invitations: Array<{ direction: string }> }).invitations[0].direction, "outgoing");
  const incoming = await call("partner", "GET", "/api/relationship/couple-invitations");
  assert.equal(((await incoming.json()) as { invitations: Array<{ direction: string }> }).invitations[0].direction, "incoming");
  assert.equal((await call("owner", "POST", `/api/relationship/couple-invitations/${firstInvite.id}/cancel`, {})).status, 200,
    "the requester can cancel a pending invitation");

  const secondInviteResponse = await call("partner", "POST", "/api/relationship/couple", { uid_b: "owner" });
  assert.equal(secondInviteResponse.status, 201, "either matched member can initiate consent");
  const secondInvite = await secondInviteResponse.json() as { id: string };
  const acceptedResponse = await call("owner", "POST", `/api/relationship/couple-invitations/${secondInvite.id}/respond`, { response: "accept" });
  assert.equal(acceptedResponse.status, 200, "the invited member can accept");
  const accepted = await acceptedResponse.json() as { couple: { id: string; status: string; uid_a: string; uid_b: string } };
  assert.equal(accepted.couple.id, "legacy-couple", "acceptance reactivates the legacy pair row");
  assert.equal(accepted.couple.status, "active");
  assert.deepEqual([accepted.couple.uid_a, accepted.couple.uid_b], ["owner", "partner"]);
  const repeatedAccept = await call("owner", "POST", `/api/relationship/couple-invitations/${secondInvite.id}/respond`, { response: "accept" });
  assert.equal(repeatedAccept.status, 200, "repeated acceptance is idempotent");
  const assessmentPayload = {
    couple_id: accepted.couple.id,
    communication_score: 82,
    trust_score: 78,
    intimacy_score: 75,
    conflict_resolution_score: 80,
    shared_values_score: 88,
    support_score: 91,
    fun_score: 84,
    growth_score: 86,
    notes: "We made time to listen this week.",
  };
  assert.equal((await call("owner", "POST", "/api/relationship/health-assessment", assessmentPayload)).status, 201,
    "couple health scores persist using the runtime schema");
  const ownerHistory = await call("owner", "GET", `/api/relationship/couple/${accepted.couple.id}/health`);
  assert.equal(((await ownerHistory.json()) as unknown[]).length, 1, "assessment history returns the caller's record");
  const partnerHistory = await call("partner", "GET", `/api/relationship/couple/${accepted.couple.id}/health`);
  assert.equal(((await partnerHistory.json()) as unknown[]).length, 0, "one member cannot read the other's private assessment");

  const goalResponse = await call("owner", "POST", "/api/relationship/goals", {
    couple_id: accepted.couple.id,
    category: "conflict_resolution",
    title: "Pause before hard conversations",
    description: "Take a short break and agree when to continue.",
    target_date: "2027-01-15",
  });
  assert.equal(goalResponse.status, 201, "shared relationship goals accept the live category and column contract");
  const goal = await goalResponse.json() as { id: string };
  const sharedGoals = await call("partner", "GET", `/api/relationship/couple/${accepted.couple.id}/goals`);
  assert.equal(((await sharedGoals.json()) as unknown[]).length, 1, "both active members can read shared goals");
  assert.equal((await call("other", "PATCH", `/api/relationship/goals/${goal.id}`, { progress: 25 })).status, 404,
    "a non-member cannot change a couple goal");
  const completeGoal = await call("partner", "PATCH", `/api/relationship/goals/${goal.id}`, { progress: 100 });
  assert.equal(completeGoal.status, 200, "either active member can update goal progress");
  assert.deepEqual(await completeGoal.json(), {
    id: goal.id,
    couple_id: accepted.couple.id,
    progress: 100,
    status: "completed",
    milestone: null,
    updated_at: (await db.raw.prepare("SELECT updated_at FROM relationship_couple_goals WHERE id = ?").get(goal.id) as { updated_at: string }).updated_at,
  }, "100 percent progress completes a shared goal and returns its saved state");
  assert.equal((await call("owner", "PATCH", `/api/relationship/goals/${goal.id}`, { progress: 40 })).status, 200,
    "a completed goal can reopen if its progress is lowered");
  assert.equal((await call("owner", "PATCH", `/api/relationship/goals/${goal.id}`, { progress: 101 })).status, 400,
    "goal progress is bounded to the 0–100 range");
  assert.equal((await call("owner", "POST", "/api/relationship/conflict", {
    couple_id: accepted.couple.id,
    trigger: "Plans changed at short notice",
    intensity: 10,
    resolution_style: "collaborative",
    outcome: "resolved",
    repair_attempt: "We reset expectations together.",
  })).status, 201, "conflict events accept the supported intensity scale");
  assert.equal((await call("owner", "POST", "/api/relationship/intimacy-checkin", {
    couple_id: accepted.couple.id,
    intimacy_type: "emotional",
    satisfaction: 10,
    frequency: "weekly",
  })).status, 201, "intimacy check-ins accept the supported satisfaction scale");
  assert.equal((await call("owner", "POST", "/api/relationship/checkin", {
    couple_id: accepted.couple.id,
    frequency: "weekly",
    questions: ["What felt supportive this week?"],
    ratings: { communication: 8 },
    action_items: ["Plan a quiet evening"],
  })).status, 201, "relationship check-ins persist against their own schema");
  assert.equal((await call("owner", "POST", "/api/relationship/insights", {
    couple_id: accepted.couple.id,
    insight_type: "milestone",
    title: "A good repair",
    content: "You both returned to the conversation calmly.",
    strength: "high",
    action_suggested: "Keep using clear pause times.",
  })).status, 201, "relationship insights persist without legacy schema constraints");

  assert.equal((await call("owner", "POST", "/api/relationship/couple", { uid_b: "partner" })).status, 409,
    "an active couple cannot receive another invitation");

  const declinedInviteResponse = await call("owner", "POST", "/api/relationship/couple", { uid_b: "other" });
  assert.equal(declinedInviteResponse.status, 201);
  const declinedInvite = await declinedInviteResponse.json() as { id: string };
  const decline = await call("other", "POST", `/api/relationship/couple-invitations/${declinedInvite.id}/respond`, { response: "decline" });
  assert.equal(decline.status, 200, "the invited member can decline");
  assert.equal((await call("owner", "POST", `/api/relationship/couple-invitations/${declinedInvite.id}/respond`, { response: "accept" })).status, 404,
    "a declined invitation cannot later be accepted by its requester");

  console.log("relationship couple consent ok: mutual acceptance, cancellation, decline, and legacy backfill");
} finally {
  closeDatabase();
  if (previousDbPath === undefined) delete process.env.DB_PATH;
  else process.env.DB_PATH = previousDbPath;
  if (previousMigrationsDir === undefined) delete process.env.MIGRATIONS_DIR;
  else process.env.MIGRATIONS_DIR = previousMigrationsDir;
  rmSync(tempDir, { recursive: true, force: true });
}
