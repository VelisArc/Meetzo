/**
 * Database-backed regression coverage for Time Capsules.
 *
 * The rules that are easy to break and expensive to get wrong:
 *   1. a sealed capsule never returns its message to the recipient;
 *   2. only a current match (or yourself) can be addressed;
 *   3. delivery is claimed exactly once, and the recipient can open only after;
 *   4. cancelling before unlock withdraws the content for good;
 *   5. a block at delivery time cancels instead of notifying.
 */
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";

const tempDir = mkdtempSync(join(tmpdir(), "meetzo-capsules-"));
process.env.DB_PATH = join(tempDir, "test.sqlite");
process.env.PHOTOS_DIR = join(tempDir, "photos");
process.env.MIGRATIONS_DIR = join(import.meta.dirname, "..", "migrations");
mkdirSync(tempDir, { recursive: true });

const { closeDB, getDB, getPhotos } = await import("../src/server/env.js");
const { runMigrations } = await import("../src/migrate.js");
const { registerTimeCapsuleRoutes, processDueTimeCapsules } = await import("../src/server/timeCapsules.js");

runMigrations(process.env.DB_PATH);
const db = getDB();
const now = new Date().toISOString();

db.raw.prepare(`INSERT INTO profiles (uid, email, full_name, created_at, updated_at)
  VALUES ('sender', 'sender@example.com', 'Sender', ?, ?),
         ('partner', 'partner@example.com', 'Partner', ?, ?),
         ('stranger', 'stranger@example.com', 'Stranger', ?, ?),
         ('blocker', 'blocker@example.com', 'Blocker', ?, ?)`)
  .run(now, now, now, now, now, now, now, now);
db.raw.prepare(`INSERT INTO matches (id, users, created_at) VALUES ('match-1', '["sender","partner"]', ?)`).run(now);
db.raw.prepare(`INSERT INTO match_participants (match_id, uid) VALUES ('match-1','sender'), ('match-1','partner')`).run();

const base = new Hono();
base.use("*", async (c, next) => {
  const header = c.req.header("x-test-uid");
  if (header) (c as unknown as { set: (k: "user", v: { uid: string }) => void }).set("user", { uid: header });
  await next();
});
registerTimeCapsuleRoutes(base);

async function call(uid: string, method: string, path: string, body?: unknown) {
  return base.request(path, {
    method,
    headers: { ...(uid ? { "x-test-uid": uid } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}

const row = (sql: string, ...params: unknown[]) => db.raw.prepare(sql).get(...params) as Record<string, unknown> | undefined;

let failures = 0;
const check = (name: string, fn: () => Promise<void>) =>
  fn().then(
    () => console.log(`ok — ${name}`),
    (error) => { failures++; console.error(`FAIL — ${name}: ${error instanceof Error ? error.message : error}`); },
  );

const unlockAt = new Date(Date.now() + 3_600_000).toISOString();
let capsuleId = "";

await check("replacing and removing capsule photos queues physical cleanup", async () => {
  const created = await call("sender", "POST", "/api/capsules", {
    recipientUid: "partner", title: "Photo", message: "Remember", unlockAt,
  });
  const id = (await created.json() as { capsule: { id: string } }).capsule.id;
  const upload = async () => {
    const form = new FormData();
    form.append("file", new Blob([Buffer.from([137,80,78,71,13,10,26,10, ...Array(32).fill(0)])], { type: "image/png" }), "photo.png");
    return base.request(`/api/capsules/${id}/media`, { method: "POST", headers: { "x-test-uid": "sender" }, body: form });
  };
  assert.equal((await upload()).status, 200);
  const firstKey = String(row("SELECT media_key FROM time_capsules WHERE id=?", id)?.media_key);
  assert.equal((await upload()).status, 200);
  const secondKey = String(row("SELECT media_key FROM time_capsules WHERE id=?", id)?.media_key);
  assert.notEqual(firstKey, secondKey);
  assert.equal((await call("sender", "DELETE", `/api/capsules/${id}/media`)).status, 200);
  assert.equal((await upload()).status, 200);
  const cancelledKey = String(row("SELECT media_key FROM time_capsules WHERE id=?", id)?.media_key);
  assert.equal((await call("sender", "DELETE", `/api/capsules/${id}`)).status, 200);
  const { runSingleEcosystemWorker } = await import("../src/server/ecosystemWorkers.js");
  const result = await runSingleEcosystemWorker("media_delete");
  assert.equal(result.status, "ok");
  assert.equal(await getPhotos().head(firstKey), null);
  assert.equal(await getPhotos().head(secondKey), null);
  assert.equal(await getPhotos().head(cancelledKey), null);
});

await check("a match can seal a capsule and only the sender sees it before unlock", async () => {
  const created = await call("sender", "POST", "/api/capsules", {
    recipientUid: "partner", title: "For your birthday", message: "Open this when you miss me.", unlockAt, theme: "ocean",
  });
  assert.equal(created.status, 201, "creation succeeds");
  const payload = await created.json() as { capsule: { id: string; locked: boolean; message?: string } };
  capsuleId = payload.capsule.id;
  assert.ok(capsuleId, "an id is returned");

  const inbox = await call("partner", "GET", "/api/capsules");
  const inboxPayload = await inbox.json() as { items: Array<{ id: string; locked: boolean; message?: string }> };
  const item = inboxPayload.items.find((entry) => entry.id === capsuleId);
  assert.ok(item, "the recipient sees the capsule in their inbox");
  assert.equal(item.locked, true, "it is locked before the unlock moment");
  assert.equal(item.message, undefined, "the message body is not leaked while sealed");

  const detail = await call("partner", "GET", `/api/capsules/${capsuleId}`);
  const detailPayload = await detail.json() as { capsule: { locked: boolean; message?: string } };
  assert.equal(detailPayload.capsule.locked, true);
  assert.equal(detailPayload.capsule.message, undefined);

  const senderView = await call("sender", "GET", `/api/capsules/${capsuleId}`);
  const senderPayload = await senderView.json() as { capsule: { message?: string } };
  assert.equal(senderPayload.capsule.message, "Open this when you miss me.", "the sender can review their own words");
});

await check("a stranger can neither receive nor read the capsule", async () => {
  const created = await call("sender", "POST", "/api/capsules", {
    recipientUid: "stranger", title: "Nope", message: "Should not exist.", unlockAt,
  });
  assert.equal(created.status, 403, "a non-match is rejected");

  const read = await call("stranger", "GET", `/api/capsules/${capsuleId}`);
  assert.equal(read.status, 404, "an unrelated member gets no metadata");
});

await check("the recipient cannot open a sealed capsule", async () => {
  const opened = await call("partner", "POST", `/api/capsules/${capsuleId}/open`);
  assert.equal(opened.status, 409, "opening early is refused");
  const edited = await call("partner", "PATCH", `/api/capsules/${capsuleId}`, { title: "Mine now" });
  assert.equal(edited.status, 403, "only the sender can edit");
});

await check("delivery is claimed once, then the capsule can be opened and reacted to", async () => {
  db.raw.prepare("UPDATE time_capsules SET unlock_at = ? WHERE id = ?")
    .run(new Date(Date.now() - 1_000).toISOString(), capsuleId);
  const first = await processDueTimeCapsules();
  const second = await processDueTimeCapsules();
  assert.equal(first, 1, "the due capsule is delivered once");
  assert.equal(second, 0, "a second sweep has nothing left to claim");
  assert.equal(row("SELECT status FROM time_capsules WHERE id = ?", capsuleId)?.status, "delivered");
  assert.ok(row("SELECT id FROM notifications WHERE uid = ? AND kind = 'capsule_unlocked'", "partner"), "the recipient is notified");

  const detail = await call("partner", "GET", `/api/capsules/${capsuleId}`);
  const payload = await detail.json() as { capsule: { message?: string; canOpen: boolean } };
  assert.equal(payload.capsule.message, "Open this when you miss me.", "the message is visible after delivery");
  assert.equal(payload.capsule.canOpen, true);

  const opened = await call("partner", "POST", `/api/capsules/${capsuleId}/open`);
  assert.equal(opened.status, 200);
  assert.equal(row("SELECT status FROM time_capsules WHERE id = ?", capsuleId)?.status, "opened");

  const reaction = await call("partner", "POST", `/api/capsules/${capsuleId}/reaction`, { reaction: "heart" });
  assert.equal(reaction.status, 200);
  const duplicate = await call("partner", "POST", `/api/capsules/${capsuleId}/reaction`, { reaction: "laugh" });
  assert.equal(duplicate.status, 409, "a second reaction is refused");
});

await check("cancelling a sealed capsule withdraws it and hides the content", async () => {
  const created = await call("sender", "POST", "/api/capsules", {
    recipientUid: "partner", title: "Never mind", message: "Retracted words.", unlockAt,
  });
  const id = (await created.json() as { capsule: { id: string } }).capsule.id;
  const cancelled = await call("sender", "DELETE", `/api/capsules/${id}`);
  assert.equal(cancelled.status, 200);
  assert.equal(row("SELECT status FROM time_capsules WHERE id = ?", id)?.status, "cancelled");

  db.raw.prepare("UPDATE time_capsules SET unlock_at = ? WHERE id = ?").run(new Date(Date.now() - 1_000).toISOString(), id);
  await processDueTimeCapsules();
  const recipientView = await call("partner", "GET", `/api/capsules/${id}`);
  const payload = await recipientView.json() as { capsule: { locked: boolean; message?: string; status: string } };
  assert.equal(payload.capsule.status, "cancelled");
  assert.equal(payload.capsule.locked, true, "a withdrawn capsule never reveals its message");
  assert.equal(payload.capsule.message, undefined);
});

await check("a block at delivery time cancels instead of notifying", async () => {
  const created = await call("sender", "POST", "/api/capsules", {
    recipientUid: "blocker", title: "Hello", message: "Blocked later.", unlockAt,
  });
  // The blocker is not a match, so seed a match directly to isolate the block rule.
  assert.equal(created.status, 403, "not a match yet");
  db.raw.prepare(`INSERT INTO matches (id, users, created_at) VALUES ('match-2', '["sender","blocker"]', ?)`).run(now);
  db.raw.prepare(`INSERT INTO match_participants (match_id, uid) VALUES ('match-2','sender'), ('match-2','blocker')`).run();
  const retry = await call("sender", "POST", "/api/capsules", {
    recipientUid: "blocker", title: "Hello", message: "Blocked later.", unlockAt,
  });
  assert.equal(retry.status, 201);
  const id = (await retry.json() as { capsule: { id: string } }).capsule.id;
  db.raw.prepare("INSERT INTO blocks (blocker_uid, blocked_uid, created_at) VALUES ('blocker','sender',?)").run(now);
  db.raw.prepare("UPDATE time_capsules SET unlock_at = ? WHERE id = ?").run(new Date(Date.now() - 1_000).toISOString(), id);
  await processDueTimeCapsules();
  assert.equal(row("SELECT status FROM time_capsules WHERE id = ?", id)?.status, "cancelled");
  assert.equal(row("SELECT id FROM notifications WHERE uid = 'blocker' AND entity_id = ?", id), undefined, "no notification crosses a block");
});

await check("a letter to your future self is allowed and stays private", async () => {
  const created = await call("sender", "POST", "/api/capsules", {
    recipientUid: "sender", title: "Dear me", message: "You got through it.", unlockAt,
  });
  assert.equal(created.status, 201);
  const id = (await created.json() as { capsule: { id: string; isSender: boolean; isRecipient: boolean } }).capsule.id;
  const detail = await call("sender", "GET", `/api/capsules/${id}`);
  const payload = await detail.json() as { capsule: { message?: string } };
  assert.equal(payload.capsule.message, "You got through it.");
});

await check("stats and ideas are available to a signed-in member", async () => {
  const stats = await call("sender", "GET", "/api/capsules/stats");
  assert.equal(stats.status, 200);
  const payload = await stats.json() as { stats: { openedReceived: number }; ideas: Array<{ id: string }> };
  assert.ok(payload.ideas.length >= 10);
  const ideas = await call("sender", "GET", "/api/capsules/ideas?category=future");
  const ideasPayload = await ideas.json() as { ideas: Array<{ category: string }> };
  assert.ok(ideasPayload.ideas.every((idea) => idea.category === "future"));
});

await check("an unauthenticated request is refused", async () => {
  const response = await call("", "GET", "/api/capsules");
  assert.equal(response.status, 401);
});

await check("erasing a recipient removes shared capsule media owned by the sender", async () => {
  const created = await call("sender", "POST", "/api/capsules", {
    recipientUid: "partner", title: "Shared photo", message: "A memory", unlockAt,
  });
  const id = (await created.json() as { capsule: { id: string } }).capsule.id;
  const key = `time-capsules/sender/${id}/photo.png`;
  await getPhotos().put(key, Buffer.alloc(32), { customMetadata: { private: "true" } });
  db.raw.prepare("UPDATE time_capsules SET media_key=? WHERE id=?").run(key, id);
  const { deleteAccountMedia } = await import("../src/server/accountMedia.js");
  await deleteAccountMedia("partner");
  assert.equal(await getPhotos().head(key), null);
});

closeDB();
if (failures) {
  console.error(`\n${failures} time capsule check(s) failed`);
  process.exit(1);
}
console.log("\nAll time capsule checks passed");
