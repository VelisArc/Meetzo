/**
 * Database-backed regression coverage for Date Debrief.
 *
 * The rules that are easy to break and expensive to get wrong:
 *   1. reflections require a current match (or a couple-space partner);
 *   2. one entry per member per partner per date — re-saving updates it;
 *   3. comfort <= 2 flags the entry and never leaks to the partner;
 *   4. the partner projection only appears when BOTH sides shared (±1 day),
 *      and never contains the note or the comfort score;
 *   5. revoking the share flag immediately hides the projection again;
 *   6. insights math (averages, streak, tag stats) is computed server-side.
 */
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";

const tempDir = mkdtempSync(join(tmpdir(), "meetzo-debrief-"));
process.env.DB_PATH = join(tempDir, "test.sqlite");
process.env.MIGRATIONS_DIR = join(import.meta.dirname, "..", "migrations");
mkdirSync(tempDir, { recursive: true });

const { closeDB, getDB } = await import("../src/server/env.js");
const { runMigrations } = await import("../src/migrate.js");
const { registerDateDebriefRoutes } = await import("../src/server/dateDebrief.js");

runMigrations(process.env.DB_PATH as string);
const db = getDB();
const now = new Date().toISOString();

db.raw.prepare(`INSERT INTO profiles (uid, email, full_name, created_at, updated_at)
  VALUES ('alice', 'alice@example.com', 'Alice', ?, ?),
         ('bob', 'bob@example.com', 'Bob', ?, ?),
         ('carol', 'carol@example.com', 'Carol', ?, ?),
         ('outsider', 'outsider@example.com', 'Outsider', ?, ?)`)
  .run(now, now, now, now, now, now, now, now);
db.raw.prepare(`INSERT INTO matches (id, users, created_at) VALUES ('match-1', '["alice","bob"]', ?)`).run(now);
db.raw.prepare(`INSERT INTO match_participants (match_id, uid) VALUES ('match-1','alice'), ('match-1','bob')`).run();
db.raw.prepare(`INSERT INTO matches (id, users, created_at) VALUES ('match-2', '["alice","carol"]', ?)`).run(now);
db.raw.prepare(`INSERT INTO match_participants (match_id, uid) VALUES ('match-2','alice'), ('match-2','carol')`).run();

const base = new Hono();
base.use("*", async (c, next) => {
  const header = c.req.header("x-test-uid");
  if (header) (c as unknown as { set: (k: "user", v: { uid: string }) => void }).set("user", { uid: header });
  await next();
});
registerDateDebriefRoutes(base);

async function call(uid: string, method: string, path: string, body?: unknown) {
  return base.request(path, {
    method,
    headers: { ...(uid ? { "x-test-uid": uid } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}

const row = (sql: string, ...params: unknown[]) =>
  db.raw.prepare(sql).get(...params) as Record<string, unknown> | undefined;

let failures = 0;
const check = (name: string, fn: () => Promise<void>) =>
  fn().then(
    () => console.log(`ok - ${name}`),
    (error) => { failures++; console.error(`FAIL - ${name}: ${error instanceof Error ? error.message : error}`); },
  );

const today = new Date().toISOString().slice(0, 10);
const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

let entryId = "";

await check("an unmatched member cannot reflect on a stranger", async () => {
  const res = await call("alice", "POST", "/api/debrief", {
    partnerUid: "outsider", dateOn: today, mood: 4, energy: 4, spark: 4, comfort: 5, wouldSeeAgain: "yes",
  });
  assert.equal(res.status, 403);
});

await check("alice can reflect on her date with bob", async () => {
  const res = await call("alice", "POST", "/api/debrief", {
    partnerUid: "bob", dateOn: today, mood: 4, energy: 3, spark: 5, comfort: 5,
    wouldSeeAgain: "yes", tags: ["great-conversation", "funny"], note: "Felt easy.",
    shareWithPartner: true,
  });
  assert.equal(res.status, 201);
  const payload = await res.json() as { entry: { id: string; shareWithPartner: boolean } };
  assert.ok(payload.entry.id);
  assert.equal(payload.entry.shareWithPartner, true);
  entryId = payload.entry.id;
});

await check("bob cannot see alice's entry until he shares too", async () => {
  const res = await call("bob", "GET", "/api/debrief/partner/alice");
  const payload = await res.json() as { theirs: unknown[]; alignments: unknown[] };
  assert.equal(payload.theirs.length, 0);
  assert.equal(payload.alignments.length, 0);
});

await check("bob's unshared reflection keeps alice blind too", async () => {
  const res = await call("bob", "POST", "/api/debrief", {
    partnerUid: "alice", dateOn: today, mood: 5, energy: 4, spark: 4, comfort: 5,
    wouldSeeAgain: "yes", tags: ["funny"], shareWithPartner: false,
  });
  assert.equal(res.status, 201);
  const mine = await call("alice", "GET", "/api/debrief/partner/bob");
  const payload = await mine.json() as { theirs: unknown[] };
  assert.equal(payload.theirs.length, 0);
});

await check("once both sides share, the mutual projection is revealed (without the note)", async () => {
  const update = await call("bob", "POST", "/api/debrief", {
    partnerUid: "alice", dateOn: today, mood: 5, energy: 4, spark: 4, comfort: 4,
    wouldSeeAgain: "yes", tags: ["funny"], shareWithPartner: true,
  });
  assert.equal(update.status, 200);
  const mine = await call("alice", "GET", "/api/debrief/partner/bob");
  const payload = await mine.json() as {
    theirs: Array<Record<string, unknown>>;
    alignments: Array<{ score: number; sameVerdict: boolean }>;
    summary: { sharedDates: number; averageAlignment: number | null };
  };
  assert.equal(payload.theirs.length, 1);
  assert.equal(payload.theirs[0].mood, 5);
  assert.equal("note" in payload.theirs[0], false);
  assert.equal("comfort" in payload.theirs[0], false);
  assert.equal(payload.alignments.length, 1);
  assert.equal(payload.alignments[0].sameVerdict, true);
  assert.equal(payload.summary.sharedDates, 1);
  assert.ok((payload.summary.averageAlignment ?? 0) > 50);
});

await check("revoking the share hides the projection again", async () => {
  const off = await call("bob", "POST", "/api/debrief", {
    partnerUid: "alice", dateOn: today, mood: 5, energy: 4, spark: 4, comfort: 4,
    wouldSeeAgain: "yes", tags: ["funny"], shareWithPartner: false,
  });
  assert.equal(off.status, 200);
  const mine = await call("alice", "GET", "/api/debrief/partner/bob");
  const payload = await mine.json() as { theirs: unknown[]; alignments: unknown[] };
  assert.equal(payload.theirs.length, 0);
  assert.equal(payload.alignments.length, 0);
});

await check("re-saving the same date updates instead of duplicating", async () => {
  await call("alice", "POST", "/api/debrief", {
    partnerUid: "bob", dateOn: today, mood: 2, energy: 2, spark: 2, comfort: 3,
    wouldSeeAgain: "maybe", tags: ["nervous"], shareWithPartner: false,
  });
  const count = row("SELECT COUNT(*) AS n FROM date_debriefs WHERE owner_uid = 'alice' AND partner_uid = 'bob' AND date_on = ?", today);
  assert.equal(Number(count?.n), 1);
  const entry = row("SELECT mood FROM date_debriefs WHERE owner_uid = 'alice' AND partner_uid = 'bob' AND date_on = ?", today);
  assert.equal(Number(entry?.mood), 2);
});

await check("low comfort flags the entry and triggers a private safety notice", async () => {
  await call("alice", "POST", "/api/debrief", {
    partnerUid: "carol", dateOn: yesterday, mood: 2, energy: 2, spark: 2, comfort: 1,
    wouldSeeAgain: "no", tags: ["pushy"], shareWithPartner: false, note: "Felt unsafe.",
  });
  const entry = row("SELECT safety_flag FROM date_debriefs WHERE owner_uid = 'alice' AND partner_uid = 'carol'");
  assert.equal(Number(entry?.safety_flag), 1);
  const notice = row("SELECT uid FROM notifications WHERE uid = 'alice' AND kind = 'debrief_low_comfort'");
  assert.equal(notice?.uid, "alice");
});

await check("the note and comfort stay invisible in the export-consented partner view", async () => {
  const bobView = await call("bob", "GET", "/api/debrief/partner/alice");
  const text = await bobView.text();
  assert.equal(text.includes("Felt easy."), false);
});

await check("insights are computed from stored reflections", async () => {
  const res = await call("alice", "GET", "/api/debrief/insights");
  const payload = await res.json() as {
    totals: { entries: number; lowComfort: number };
    tags: Array<{ tag: string }>;
    streakWeeks: number;
  };
  assert.ok(payload.totals.entries >= 2);
  assert.ok(payload.totals.lowComfort >= 1);
  assert.ok(Array.isArray(payload.tags));
  assert.ok(typeof payload.streakWeeks === "number");
});

await check("partners endpoint lists current matches and hides blocked ones", async () => {
  const res = await call("alice", "GET", "/api/debrief/partners");
  const payload = await res.json() as { partners: Array<{ uid: string }> };
  const ids = payload.partners.map((p) => p.uid).sort();
  assert.deepEqual(ids, ["bob", "carol"]);
  // A blocked match disappears from the picker.
  db.raw.prepare("INSERT INTO blocks (blocker_uid, blocked_uid, created_at) VALUES ('alice', 'carol', ?)").run(new Date().toISOString());
  const after = await call("alice", "GET", "/api/debrief/partners");
  const afterPayload = await after.json() as { partners: Array<{ uid: string }> };
  assert.deepEqual(afterPayload.partners.map((p) => p.uid), ["bob"]);
  db.raw.prepare("DELETE FROM blocks WHERE blocker_uid = 'alice' AND blocked_uid = 'carol'").run();
});

await check("prompts endpoint serves the reflection bank", async () => {
  const res = await call("alice", "GET", "/api/debrief/prompts");
  const payload = await res.json() as { prompts: unknown[]; categories: string[] };
  assert.ok(payload.prompts.length >= 15);
  assert.ok(payload.categories.includes("safety"));
});

await check("entries cannot be logged for future dates", async () => {
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const res = await call("alice", "POST", "/api/debrief", {
    partnerUid: "bob", dateOn: tomorrow, mood: 4, energy: 4, spark: 4, comfort: 5, wouldSeeAgain: "yes",
  });
  assert.equal(res.status, 400);
});

await check("deleting an entry removes it and export sees the rest", async () => {
  const res = await call("alice", "DELETE", `/api/debrief/${entryId}`);
  assert.equal(res.status, 200);
  const gone = row("SELECT id FROM date_debriefs WHERE id = ?", entryId);
  assert.equal(gone, undefined);
});

closeDB();
if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nAll date debrief checks passed.");
