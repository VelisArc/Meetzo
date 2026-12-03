/**
 * Regression coverage for the relationship-depth surface: prompt answers,
 * private-album consent, and spotlight expiry/refund.
 *
 * These are the rules that are easy to break and expensive to get wrong, so
 * they get database-backed coverage against a real migrated schema:
 *   1. three published answers per profile, and the bank is server-owned;
 *   2. an album grant is only approved by its owner, and revoking ends access
 *      immediately;
 *   3. a spotlight that ends while nobody is watching stops counting, and a
 *      prorated refund is the amount actually returned.
 *
 * The app is built through `registerRelationshipDepthRoutes`, so every case goes
 * through the same routing, guard and parameter parsing a real request hits —
 * that is what caught the "handler not mounted" class of bug before.
 */
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";

const tempDir = mkdtempSync(join(tmpdir(), "meetzo-relationship-"));
const previousDbPath = process.env.DB_PATH;
const previousMigrationsDir = process.env.MIGRATIONS_DIR;
process.env.DB_PATH = join(tempDir, "test.sqlite");
process.env.MIGRATIONS_DIR = join(import.meta.dirname, "..", "migrations");
mkdirSync(tempDir, { recursive: true });

const { closeDB, getDB } = await import("../src/server/env.js");
const { runMigrations } = await import("../src/migrate.js");
const { registerRelationshipDepthRoutes, processSpotlightExpiry, processAlbumGrantExpiry } =
  await import("../src/server/relationshipDepth.js");
const { handleProfilePrompts, registerProfilePromptRoutes } = await import("../src/server/profilePromptAnswers.js");

runMigrations(process.env.DB_PATH);
const db = getDB();

// ---------------------------------------------------------------------------
// Seed: three members, one wallet, one match between the two album participants.
// ---------------------------------------------------------------------------
const now = new Date().toISOString();
// Six `?` markers, not seven: each row has its own created_at and updated_at.
db.raw.prepare(`INSERT INTO profiles (uid, email, full_name, created_at, updated_at)
  VALUES ('owner', 'owner@example.com', 'Owner', ?, ?),
         ('partner', 'partner@example.com', 'Partner', ?, ?),
         ('stranger', 'stranger@example.com', 'Stranger', ?, ?)`)
  .run(now, now, now, now, now, now);
db.raw.prepare(`INSERT INTO matches (id, users, created_at) VALUES ('match-1', '["owner","partner"]', ?)`).run(now);
db.raw.prepare(`INSERT INTO match_participants (match_id, uid) VALUES ('match-1', 'owner'), ('match-1', 'partner')`)
  .run();
db.raw.prepare(`INSERT INTO user_wallets (uid, coins_balance, updated_at) VALUES ('owner', 100000, ?)`).run(now);
// Two albums, owned by "owner": one for the consent path, one left empty.
db.raw.prepare(`INSERT INTO photo_albums (id, uid, title, description, status, grant_expiry_hours, created_at, updated_at)
  VALUES ('album-1', 'owner', 'Weekend', '', 'open', 24, ?, ?)`).run(now, now);

const base = new Hono();
base.use("*", async (c, next) => {
  const header = c.req.header("x-test-uid");
  // Hono's Variables typing is app-specific, so the middleware installs the
  // user through the same setters the real server uses, cast to the union of
  // the keys this test's route table understands.
  if (header) (c as unknown as { set: (k: "user", v: { uid: string }) => void }).set("user", { uid: header });
  await next();
});
registerRelationshipDepthRoutes(base);
registerProfilePromptRoutes(base);

async function call(uid: string, method: "GET" | "PUT" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown) {
  return base.request(path, {
    method,
    headers: { ...(uid ? { "x-test-uid": uid } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}

const row = (sql: string, ...params: unknown[]) => db.raw.prepare(sql).get(...params) as Record<string, unknown> | undefined;
const rows = (sql: string, ...params: unknown[]) => db.raw.prepare(sql).all(...params) as Array<Record<string, unknown>>;

let failures = 0;
// Each case runs independently and reports its own outcome, so one failure does
// not hide the rest of the suite.
const check = (name: string, fn: () => Promise<void>) =>
  fn().then(
    () => console.log(`ok — ${name}`),
    (error) => { failures++; console.error(`FAIL — ${name}: ${error instanceof Error ? error.message : error}`); },
  );

// ---------------------------------------------------------------------------
// 1. Prompt answers
// ---------------------------------------------------------------------------
await check("a bank is published and answers up to three prompts per member", async () => {
  const bank = await call("owner", "GET", "/api/profile/prompts");
  assert.equal(bank.status, 200, "the prompt editor reads the bank for a signed-in member");
  const seeded = await bank.json() as { prompts: Array<{ id: string }> };
  assert.ok(seeded.prompts.length >= 20, "the seeded bank is non-trivial");

  const first = await call("owner", "PUT", "/api/profile/prompts", {
    answers: [{ promptId: "values_01", answerText: "A shared silence that feels easy." }],
  });
  assert.equal(first.status, 200, "first answer saves");

  const second = await call("owner", "PUT", "/api/profile/prompts", {
    answers: [
      { promptId: "values_01", answerText: "A shared silence that feels easy." },
      { promptId: "fun_02", answerText: "I can name almost any bird by its call." },
    ],
  });
  assert.equal(second.status, 200, "editing one answer keeps the other");

  const third = await call("owner", "PUT", "/api/profile/prompts", {
    answers: [
      { promptId: "values_01", answerText: "A shared silence that feels easy." },
      { promptId: "fun_02", answerText: "I can name almost any bird by its call." },
      { promptId: "lifestyle_02", answerText: "Second-hand bookshops I do not need." },
    ],
  });
  assert.equal(third.status, 200, "three answers is accepted and is the ceiling");

  const overflow = await call("owner", "PUT", "/api/profile/prompts", {
    answers: [
      { promptId: "values_01", answerText: "One" },
      { promptId: "fun_02", answerText: "Two" },
      { promptId: "lifestyle_02", answerText: "Three" },
      { promptId: "story_02", answerText: "Four" },
    ],
  });
  assert.equal(overflow.status, 400, "a fourth answer is refused, not silently dropped");

  // The refused write must leave the stored set exactly as it was: the handler
  // rejects before it deletes anything, which is what this pins.
  const stored = rows("SELECT prompt_id FROM profile_prompt_answers WHERE uid = 'owner' ORDER BY display_order");
  assert.equal(stored.length, 3, "the three accepted answers survive the refused fourth");
  assert.equal(stored[2].prompt_id, "lifestyle_02", "the third answer keeps its slot");
  assert.equal(rows("SELECT id FROM profile_prompt_answers WHERE uid = 'owner' AND prompt_id = 'story_02'").length, 0,
    "the refused payload's rejected answer is never persisted");
});

await check("a prompt that is not in the bank cannot be answered", async () => {
  const response = await call("stranger", "PUT", "/api/profile/prompts", {
    answers: [{ promptId: "invented_prompt", answerText: "This should not persist." }],
  });
  assert.equal(response.status, 400, "an unknown prompt id is rejected");
  assert.equal(rows("SELECT id FROM profile_prompt_answers WHERE prompt_id = 'invented_prompt'").length, 0,
    "no row is written for an unknown prompt");
});

await check("an answer cannot be written for another member", async () => {
  await call("partner", "PUT", "/api/profile/prompts", {
    answers: [{ promptId: "fun_03", answerText: "Someone else's answer." }],
  });
  assert.equal(rows("SELECT id FROM profile_prompt_answers WHERE uid = 'owner' AND prompt_id = 'fun_03'").length, 0,
    "writing never touches a different member's answer");
  assert.equal(rows("SELECT id FROM profile_prompt_answers WHERE uid = 'partner' AND prompt_id = 'fun_03'").length, 1,
    "each member owns their own answers");
});

// ---------------------------------------------------------------------------
// 2. Private albums and consent
// ---------------------------------------------------------------------------
await check("a stranger cannot read another member's album", async () => {
  const created = await call("owner", "POST", "/api/relationship/albums", { title: "Private set", grantExpiryHours: 24 });
  assert.equal(created.status, 201, "the owner creates an album");
  const album = (await created.json() as { album: { id: string } }).album.id;

  const items = await call("stranger", "GET", `/api/relationship/albums/${album}/items`);
  assert.ok(items.status >= 400, "a stranger is refused at the door");
  assert.ok([403, 404].includes(items.status), "refused, not silently empty");
});

await check("only the owner approves a grant, and revoking ends access", async () => {
  const requested = await call("partner", "POST", "/api/relationship/albums/album-1/request", { matchId: "match-1" });
  assert.equal(requested.status, 201, "a match may request access");

  const grant = row("SELECT id, status FROM photo_album_grants WHERE album_id = 'album-1'");
  assert.ok(grant, "a grant row exists");
  assert.equal(grant?.status, "requested", "the request starts unapproved");
  const grantId = String(grant?.id);

  const wrongDecision = await call("stranger", "PATCH", `/api/relationship/albums/grants/${grantId}`, { decision: "approved" });
  assert.equal(row("SELECT status FROM photo_album_grants WHERE id = ?", grantId)?.status, "requested",
    "a non-owner cannot approve");

  const approve = await call("owner", "PATCH", `/api/relationship/albums/grants/${grantId}`, { decision: "approved" });
  assert.equal(approve.status, 200, "the owner approves");
  assert.equal(row("SELECT status FROM photo_album_grants WHERE id = ?", grantId)?.status, "approved",
    "approval is persisted");

  const revoke = await call("owner", "PATCH", `/api/relationship/albums/grants/${grantId}`, { decision: "approved" });
  // 404 here means "this grant is no longer actionable", not "missing": the
  // decision is guarded by `status = 'requested'`, so a handled request cannot
  // be approved twice.
  assert.equal(revoke.status, 404, "re-deciding a handled request is refused, not silently re-approved");
  assert.equal(row("SELECT status FROM photo_album_grants WHERE id = ?", grantId)?.status, "approved",
    "the standing approval is unchanged by the refused re-decision");

  const asGrantee = await call("partner", "DELETE", `/api/relationship/albums/grants/${grantId}`);
  assert.equal(asGrantee.status, 200, "either side may walk away");
  assert.equal(row("SELECT status FROM photo_album_grants WHERE id = ?", grantId)?.status, "revoked",
    "access ends immediately when the grantee walks away");
});

await check("a member who has no match cannot request an album", async () => {
  const response = await call("stranger", "POST", "/api/relationship/albums/album-1/request", { matchId: "does-not-exist" });
  // 403 is the honest answer here: the album exists and the caller has no
  // match with its owner, so the guard states the requirement rather than
  // hiding the album's existence.
  assert.equal(response.status, 403, "an unmatched stranger is refused with the reason");
});

// ---------------------------------------------------------------------------
// 3. Spotlight: expiry sweep and prorated refund
// ---------------------------------------------------------------------------
const spot = row("SELECT duration_min, coins_spent FROM spotlight_sessions LIMIT 1");
void spot;

await check("starting a spotlight debits the coin wallet and opens one window", async () => {
  const before = Number(row("SELECT coins_balance AS n FROM user_wallets WHERE uid = 'owner'")?.n);
  const response = await call("owner", "POST", "/api/relationship/spotlight", { durationMinutes: 60 });
  assert.equal(response.status, 201, "the first purchase succeeds");

  const after = Number(row("SELECT coins_balance AS n FROM user_wallets WHERE uid = 'owner'")?.n);
  assert.ok(after < before, "the price is debited");

  const second = await call("owner", "POST", "/api/relationship/spotlight", { durationMinutes: 60 });
  assert.equal(second.status, 409, "a second concurrent spotlight is refused, so one is never charged twice");
});

await check("a session whose window closed is swept even while nobody is watching", async () => {
  db.raw.prepare("UPDATE spotlight_sessions SET ends_at = ? WHERE uid = 'owner' AND status = 'active'")
    .run(new Date(Date.now() - 60_000).toISOString());
  const swept = await processSpotlightExpiry(Date.now());
  assert.ok(swept.count >= 1, "the sweep closes at least one session");
  assert.equal(rows("SELECT id FROM spotlight_sessions WHERE uid = 'owner' AND status = 'active'").length, 0,
    "no window stays active past its end");
  assert.equal(swept.degraded, false, "the sweep reports healthy");
});

await check("an approved album grant is closed when its window passes", async () => {
  db.raw.prepare(`INSERT OR REPLACE INTO photo_album_grants
    (id, album_id, owner_uid, grantee_uid, status, requested_by, expires_at, created_at, updated_at)
    VALUES ('grant-expiry', 'album-1', 'owner', 'partner', 'approved', 'owner', ?, ?, ?)`)
    .run(new Date(Date.now() - 60_000).toISOString(), now, now);

  const swept = await processAlbumGrantExpiry(Date.now());
  assert.ok(swept.count >= 1, "the expiry sweep closes at least one grant");
  assert.equal(row("SELECT status FROM photo_album_grants WHERE id = 'grant-expiry'")?.status, "expired",
    "an expired grant no longer grants access");
});

await check("cancelling early refunds only the unspent portion", async () => {
  await call("owner", "POST", "/api/relationship/spotlight", { durationMinutes: 360 })
    .then(async (response) => {
      assert.equal(response.status, 201, "a long spotlight starts");
    });

  const before = Number(row("SELECT coins_balance AS n FROM user_wallets WHERE uid = 'owner'")?.n);

  // Backdate the start so the remaining window is a known fraction of the total.
  db.raw.prepare("UPDATE spotlight_sessions SET started_at = ? WHERE uid = 'owner' AND status = 'active'")
    .run(new Date(Date.now() - 330 * 60_000).toISOString());

  const cancelled = await call("owner", "POST", "/api/relationship/spotlight/cancel", {});
  assert.equal(cancelled.status, 200, "the member can cancel");
  const payload = await cancelled.json() as { refunded: number };
  // The cancelled session is the one just closed, so its recorded price is the
  // total the prorated refund is measured against.
  const price = Number(row("SELECT coins_spent AS n FROM spotlight_sessions WHERE uid = 'owner' AND status = 'cancelled' ORDER BY created_at DESC LIMIT 1")?.n);
  assert.ok(price > 0, "the cancelled session recorded what it charged");
  assert.ok(payload.refunded > 0, "a partial refund is returned");
  assert.ok(payload.refunded < price, "the refund is prorated, not the whole price");

  const after = Number(row("SELECT coins_balance AS n FROM user_wallets WHERE uid = 'owner'")?.n);
  assert.equal(after, before + payload.refunded, "the wallet received exactly the refund shown to the member");
  assert.equal(row("SELECT status FROM spotlight_sessions WHERE uid = 'owner' AND status = 'cancelled' ORDER BY created_at DESC LIMIT 1")?.status,
    "cancelled", "the window is closed, not left active");
});

cleanup();
process.exit(failures ? 1 : 0);

function cleanup() {
  if (previousDbPath === undefined) delete process.env.DB_PATH; else process.env.DB_PATH = previousDbPath;
  if (previousMigrationsDir === undefined) delete process.env.MIGRATIONS_DIR; else process.env.MIGRATIONS_DIR = previousMigrationsDir;
  closeDB();
  rmSync(process.env.DB_PATH || "", { force: true });
  rmSync(tempDir, { recursive: true, force: true });
}