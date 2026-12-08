/**
 * Database-backed regression coverage for Couple Pulse privacy and workflow.
 *
 * The checks exercise the real routes against a migrated SQLite schema and
 * pin the rules that are easiest to regress:
 *   1. private_note is stored but never serialized;
 *   2. partner projections require the partner's explicit share;
 *   3. joint score/gaps/starters/actions require both current-week shares;
 *   4. action completion survives deterministic regeneration;
 *   5. notifications occur only for an explicit share;
 *   6. membership/status guards and Couple Space cascade cleanup hold.
 */
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";

const tempDir = mkdtempSync(join(tmpdir(), "meetzo-couple-pulse-"));
const migrationsDir = join(tempDir, "migrations");
mkdirSync(migrationsDir, { recursive: true });

const sourceMigrations = join(import.meta.dirname, "..", "migrations");
for (const file of [
  "0001_init.sql",
  "0020_schema_alignment.sql",
  "0047_gamification.sql",
  "0064_notification_center.sql",
  "0066_couple_space.sql",
  "0131_couple_pulse_intelligence.sql",
]) {
  copyFileSync(join(sourceMigrations, file), join(migrationsDir, file));
}

const previousDbPath = process.env.DB_PATH;
const previousMigrationsDir = process.env.MIGRATIONS_DIR;
process.env.DB_PATH = join(tempDir, "test.sqlite");
process.env.MIGRATIONS_DIR = migrationsDir;

const { closeDB, getDB } = await import("../src/server/env.js");
const { runMigrations } = await import("../src/migrate.js");
const { registerCouplePulseRoutes, isoWeekKey } = await import("../src/server/couplePulse.js");

runMigrations(process.env.DB_PATH);
const db = getDB();
const now = new Date().toISOString();

db.raw.prepare(`INSERT INTO profiles (uid,email,full_name,created_at,updated_at)
  VALUES ('alice','alice@example.com','Alice',?,?),
         ('bob','bob@example.com','Bob',?,?),
         ('outsider','outsider@example.com','Outsider',?,?)`)
  .run(now, now, now, now, now, now);
db.raw.prepare("INSERT INTO matches (id,users,created_at) VALUES ('match-1','[\"alice\",\"bob\"]',?)").run(now);
db.raw.prepare(`INSERT INTO couple_spaces
  (id,match_id,status,title,theme,timezone,requested_by,activated_at,created_at,updated_at)
  VALUES ('space-1','match-1','active','Our Space','rose','UTC','alice',?,?,?)`).run(now, now, now);
db.raw.prepare(`INSERT INTO couple_members (space_id,uid,consent,consented_at,created_at,updated_at)
  VALUES ('space-1','alice','accepted',?,?,?),
         ('space-1','bob','accepted',?,?,?)`).run(now, now, now, now, now, now);
db.raw.prepare("INSERT INTO messages (id,match_id,sender_uid,encrypted_content,timestamp) VALUES ('message-1','match-1','alice','SECRET_CHAT_CONTENT',?)").run(now);

const base = new Hono();
base.use("*", async (c, next) => {
  const uid = c.req.header("x-test-uid");
  if (uid) (c as unknown as { set: (key: "user", value: { uid: string }) => void }).set("user", { uid });
  await next();
});
registerCouplePulseRoutes(base);

async function call(uid: string, method: "GET" | "POST" | "PATCH", path: string, body?: unknown) {
  return base.request(path, {
    method,
    headers: {
      ...(uid ? { "x-test-uid": uid } : {}),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

const row = (sql: string, ...params: unknown[]) =>
  db.raw.prepare(sql).get(...params) as Record<string, unknown> | undefined;
const rows = (sql: string, ...params: unknown[]) =>
  db.raw.prepare(sql).all(...params) as Array<Record<string, unknown>>;

let failures = 0;
const check = (name: string, fn: () => Promise<void>) =>
  fn().then(
    () => console.log(`ok - ${name}`),
    (error) => {
      failures++;
      console.error(`FAIL - ${name}: ${error instanceof Error ? error.message : String(error)}`);
    },
  );

const payload = (shareWithPartner: boolean, connection = 4) => ({
  connection,
  communication: 4,
  trust: 4,
  support: 4,
  fun: 4,
  growth: 2,
  gratitude: "I appreciated the quiet time together.",
  concern: "",
  privateNote: "SECRET_PRIVATE_NOTE",
  shareWithPartner,
});

await check("ISO week keys use the ISO week-year", async () => {
  assert.equal(isoWeekKey(new Date("2021-01-01T12:00:00.000Z")), "2020-W53");
  assert.equal(isoWeekKey(new Date("2023-01-01T12:00:00.000Z")), "2022-W52");
  assert.equal(isoWeekKey(new Date("2024-12-30T12:00:00.000Z")), "2025-W01");
});

await check("a private note is stored but never returned", async () => {
  const response = await call("alice", "POST", "/api/couple/spaces/space-1/pulse", payload(false));
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.equal(text.includes("SECRET_PRIVATE_NOTE"), false);
  assert.equal(text.includes("privateNote"), false);
  assert.equal(text.includes("SECRET_CHAT_CONTENT"), false);
  const parsed = JSON.parse(text) as {
    entry: { id: string; gratitude: string };
    pulse: { status: string; score: number | null; actions: unknown[]; history: unknown[] };
  };
  assert.equal(parsed.entry.gratitude, "I appreciated the quiet time together.");
  assert.equal(parsed.pulse.status, "needs_input");
  assert.equal(parsed.pulse.score, null);
  assert.deepEqual(parsed.pulse.actions, []);
  assert.deepEqual(parsed.pulse.history, []);
  assert.equal(row("SELECT private_note FROM couple_pulse_checkins WHERE uid='alice'")?.private_note, "SECRET_PRIVATE_NOTE");
  assert.equal(Number(row("SELECT COUNT(*) AS n FROM notifications WHERE uid='bob' AND kind='couple_pulse_shared'")?.n), 0);
});

await check("a partner entry and reflections stay hidden until the partner shares", async () => {
  const before = await call("bob", "GET", "/api/couple/spaces/space-1/pulse");
  const beforePayload = await before.json() as {
    partner: unknown;
    reflections: { partner: unknown };
    dimensions: { connection: { partner: number | null; average: number | null; gap: number | null } };
  };
  assert.equal(beforePayload.partner, null);
  assert.equal(beforePayload.reflections.partner, null);
  assert.equal(beforePayload.dimensions.connection.partner, null);
  assert.equal(beforePayload.dimensions.connection.average, null);
  assert.equal(beforePayload.dimensions.connection.gap, null);

  const shared = await call("alice", "POST", "/api/couple/spaces/space-1/pulse", payload(true));
  assert.equal(shared.status, 200);
  const bobView = await call("bob", "GET", "/api/couple/spaces/space-1/pulse");
  const bobPayload = await bobView.json() as {
    partner: { gratitude: string } | null;
    reflections: { partner: { gratitude: string } | null };
    score: number | null;
    history: unknown[];
  };
  assert.equal(bobPayload.partner?.gratitude, "I appreciated the quiet time together.");
  assert.equal(bobPayload.reflections.partner?.gratitude, "I appreciated the quiet time together.");
  assert.equal(bobPayload.score, null);
  assert.deepEqual(bobPayload.history, []);
  assert.equal(Number(row("SELECT COUNT(*) AS n FROM notifications WHERE uid='bob' AND kind='couple_pulse_shared'")?.n), 1);
});

await check("joint intelligence appears only after both current-week entries share", async () => {
  const bobUnshared = await call("bob", "POST", "/api/couple/spaces/space-1/pulse", payload(false));
  assert.equal(bobUnshared.status, 200);
  const aliceView = await call("alice", "GET", "/api/couple/spaces/space-1/pulse");
  const alicePayload = await aliceView.json() as {
    partner: unknown;
    score: number | null;
    conversationStarters: unknown[];
    actions: unknown[];
  };
  assert.equal(alicePayload.partner, null);
  assert.equal(alicePayload.score, null);
  assert.deepEqual(alicePayload.conversationStarters, []);
  assert.deepEqual(alicePayload.actions, []);

  const bobShared = await call("bob", "POST", "/api/couple/spaces/space-1/pulse", payload(true));
  assert.equal(bobShared.status, 200);
  const ready = await bobShared.json() as {
    pulse: {
      status: string;
      score: number;
      dimensions: { growth: { mine: number; partner: number; average: number; gap: number } };
      conversationStarters: Array<{ id: string; priority: string }>;
      actions: Array<{ id: string; status: string; completedAt: string | null }>;
      history: Array<{ period: string; score: number; participantCount: number }>;
    };
  };
  assert.equal(ready.pulse.status, "ready");
  assert.ok(ready.pulse.score >= 0 && ready.pulse.score <= 100);
  assert.equal(ready.pulse.dimensions.growth.average, 2);
  assert.equal(ready.pulse.dimensions.growth.gap, 0);
  assert.ok(ready.pulse.conversationStarters.length > 0);
  assert.ok(ready.pulse.actions.length > 0);
  assert.equal(ready.pulse.history.length, 1);
  assert.equal(ready.pulse.history[0].participantCount, 2);
});

await check("action completion is preserved when deterministic actions regenerate", async () => {
  const ready = await call("alice", "GET", "/api/couple/spaces/space-1/pulse");
  const readyPayload = await ready.json() as { actions: Array<{ id: string; status: string; completedAt: string | null }> };
  const action = readyPayload.actions[0];
  assert.ok(action);

  const patched = await call("alice", "PATCH", `/api/couple/pulse/actions/${action.id}`, { status: "completed" });
  assert.equal(patched.status, 200);
  const patchedText = await patched.text();
  assert.equal(patchedText.includes("completedBy"), false);
  const patchedPayload = JSON.parse(patchedText) as { action: { status: string; completedAt: string | null } };
  assert.equal(patchedPayload.action.status, "completed");
  assert.ok(patchedPayload.action.completedAt);

  await call("alice", "POST", "/api/couple/spaces/space-1/pulse", payload(true, 3));
  const regenerated = await call("alice", "GET", "/api/couple/spaces/space-1/pulse");
  const regeneratedPayload = await regenerated.json() as { actions: Array<{ id: string; status: string }> };
  const preserved = regeneratedPayload.actions.find((item) => item.id === action.id);
  assert.equal(preserved?.status, "completed");
});

await check("invalid input and non-members are rejected with stable codes", async () => {
  const invalid = await call("alice", "POST", "/api/couple/spaces/space-1/pulse", {
    ...payload(true),
    connection: 6,
  });
  assert.equal(invalid.status, 400);
  const invalidPayload = await invalid.json() as { code: string };
  assert.equal(invalidPayload.code, "PULSE_INVALID_INPUT");

  const outsider = await call("outsider", "GET", "/api/couple/spaces/space-1/pulse");
  assert.equal(outsider.status, 404);
  const outsiderPayload = await outsider.json() as { code: string };
  assert.equal(outsiderPayload.code, "COUPLE_SPACE_NOT_FOUND");
});

await check("a missing pulse table fails closed without a raw database error", async () => {
  db.raw.exec("ALTER TABLE couple_pulse_actions RENAME TO couple_pulse_actions_missing");
  try {
    const response = await call("alice", "GET", "/api/couple/spaces/space-1/pulse");
    assert.equal(response.status, 503);
    const payload = await response.json() as { code: string };
    assert.equal(payload.code, "PULSE_SCHEMA_UNAVAILABLE");
  } finally {
    db.raw.exec("ALTER TABLE couple_pulse_actions_missing RENAME TO couple_pulse_actions");
  }
});

await check("writes stop in a non-active space and Couple Space deletion cascades", async () => {
  db.raw.prepare("UPDATE couple_spaces SET status='paused' WHERE id='space-1'").run();
  const paused = await call("alice", "POST", "/api/couple/spaces/space-1/pulse", payload(true));
  assert.equal(paused.status, 409);
  const pausedPayload = await paused.json() as { code: string };
  assert.equal(pausedPayload.code, "COUPLE_SPACE_NOT_ACTIVE");

  db.raw.prepare("UPDATE couple_spaces SET status='active' WHERE id='space-1'").run();
  db.raw.prepare("DELETE FROM couple_spaces WHERE id='space-1'").run();
  assert.equal(Number(row("SELECT COUNT(*) AS n FROM couple_pulse_checkins WHERE space_id='space-1'")?.n), 0);
  assert.equal(Number(row("SELECT COUNT(*) AS n FROM couple_pulse_actions WHERE space_id='space-1'")?.n), 0);
});

closeDB();
if (previousDbPath === undefined) delete process.env.DB_PATH;
else process.env.DB_PATH = previousDbPath;
if (previousMigrationsDir === undefined) delete process.env.MIGRATIONS_DIR;
else process.env.MIGRATIONS_DIR = previousMigrationsDir;
rmSync(tempDir, { recursive: true, force: true });

if (failures > 0) {
  console.error(`\n${failures} Couple Pulse check(s) failed`);
  process.exit(1);
}
console.log("\nAll Couple Pulse checks passed.");
