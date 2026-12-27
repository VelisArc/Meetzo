import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import type { AppVariables } from "../src/server/env.js";

const tempDir = mkdtempSync(join(tmpdir(), "meetzo-cross-platform-sync-"));
process.env.DB_PATH = join(tempDir, "test.sqlite");
let closeDatabase: (() => void) | undefined;

try {
  const { closeDB, getDB } = await import("../src/server/env.js");
  closeDatabase = closeDB;
  const { runMigrations } = await import("../src/migrate.js");
  const { registerCrossPlatformSyncRoutes } = await import("../src/server/crossPlatformSync.js");

  runMigrations(process.env.DB_PATH);

  const app = new Hono<{ Variables: AppVariables }>();
  app.use("/api/*", async (c, next) => {
    const uid = c.req.header("x-test-uid");
    if (uid) c.set("user", { uid });
    await next();
  });
  registerCrossPlatformSyncRoutes(app);

  const request = async (uid: string, path: string, method = "GET", body?: unknown) => {
    const headers: Record<string, string> = { "x-test-uid": uid };
    if (body !== undefined) headers["content-type"] = "application/json";
    const response = await app.request(path, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() as Record<string, unknown> };
  };

  const checksum = (payload: Record<string, unknown>) =>
    createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 16);

  const alice = "sync_account_one";
  const other = "sync_accountXone";
  const db = getDB().raw;
  db.prepare("INSERT INTO profiles (uid, bio) VALUES (?, ?), (?, ?)")
    .run(alice, "Alice old bio", other, "Other old bio");

  // A literal SQL LIKE prefix treated the underscore in alice's UID as a
  // wildcard and returned sync operations owned by the neighboring account.
  const timestamp = "2026-01-01T00:00:00.000Z";
  const insertOperation = db.prepare(`
    INSERT INTO sync_operations (id, entity_type, entity_id, operation, payload, vector_clock, client_id, timestamp, checksum, owner_uid)
    VALUES (?, 'profile', ?, 'update', ?, '{}', ?, ?, ?, ?)
  `);
  insertOperation.run("alice-history", alice, JSON.stringify({ bio: "Alice's private change" }), `${alice}:tablet`, timestamp, checksum({ bio: "Alice's private change" }), alice);
  insertOperation.run("other-secret", other, JSON.stringify({ bio: "Other account secret" }), `${other}:tablet`, timestamp, checksum({ bio: "Other account secret" }), other);

  const pulled = await request(alice, "/api/sync?clientId=phone&since=2000-01-01T00%3A00%3A00.000Z");
  assert.equal(pulled.status, 200);
  const operations = pulled.body.operations as Array<{ id: string; entityId: string }>;
  assert.deepEqual(operations.map((operation) => operation.id), ["alice-history"], "sync pulls must be scoped to the exact owner UID");
  assert.equal(operations[0]?.entityId, alice);

  const foreignConflict = await request(alice, "/api/sync/conflict", "POST", {
    conflictId: "other-secret",
    resolution: "server",
  });
  assert.equal(foreignConflict.status, 404, "conflict lookup must not expose a different owner's operation");

  const createSettingsPayload = {
    theme: "dark",
    locale: "hi",
    timezone: "Asia/Kolkata",
    notifications_enabled: false,
    email_notifications: true,
    push_notifications: false,
  };
  const createSettings = await request(alice, "/api/sync", "POST", {
    clientId: "phone",
    vectorClock: { phone: 1 },
    operations: [{
      id: "settings-create",
      entityType: "settings",
      entityId: alice,
      operation: "create",
      payload: createSettingsPayload,
      vectorClock: { phone: 1 },
      timestamp,
      checksum: checksum(createSettingsPayload),
    }],
  });
  assert.equal(createSettings.status, 200);
  assert.deepEqual((createSettings.body.results as Array<{ status: string }>)[0]?.status, "applied");
  const settings = db.prepare("SELECT theme, locale, timezone, notifications_enabled, email_notifications, push_notifications FROM user_settings WHERE uid = ?")
    .get(alice) as Record<string, unknown>;
  assert.deepEqual(settings, {
    theme: "dark",
    locale: "hi",
    timezone: "Asia/Kolkata",
    notifications_enabled: 0,
    email_notifications: 1,
    push_notifications: 0,
  });

  const forbiddenUpdatePayload = { bio: "should stay unchanged" };
  const forbiddenUpdate = await request(alice, "/api/sync", "POST", {
    clientId: "phone",
    operations: [{
      id: "cross-account-write",
      entityType: "profile",
      entityId: other,
      operation: "update",
      payload: forbiddenUpdatePayload,
      vectorClock: { phone: 2 },
      timestamp,
      checksum: checksum(forbiddenUpdatePayload),
    }],
  });
  assert.equal((forbiddenUpdate.body.results as Array<{ status: string }>)[0]?.status, "error");
  assert.equal((db.prepare("SELECT bio FROM profiles WHERE uid = ?").get(other) as { bio: string }).bio, "Other old bio");

  const malformedOperation = await request(alice, "/api/sync", "POST", {
    clientId: "phone",
    operations: [null],
  });
  assert.equal(malformedOperation.status, 200);
  assert.equal((malformedOperation.body.results as Array<{ status: string }>)[0]?.status, "error");

  const malformedClock = await request(alice, "/api/sync", "POST", {
    clientId: "phone",
    vectorClock: "not-a-clock",
    operations: [],
  });
  assert.equal(malformedClock.status, 400, "malformed vector clocks must be rejected before merge");
  assert.equal((await request(alice, "/api/sync", "POST", {
    clientId: "phone", operations: Array(1001).fill(null),
  })).status, 400, "oversized batches must not be silently truncated");
  assert.equal((await request(alice, "/api/sync?clientId=phone&entityTypes=unknown&cursor=0")).status, 400);

  const status = await request(alice, "/api/sync/status?clientId=phone");
  assert.equal(status.status, 200, "the documented sync-status handler is mounted");

  const makeOp = (id: string, uid: string, bio: string, clock: Record<string, number>, stamp = timestamp) => {
    const payload = { bio };
    return { id, entityType: "profile", entityId: uid, operation: "update", payload,
      vectorClock: clock, timestamp: stamp, checksum: checksum(payload) };
  };
  const first = makeOp("shared-id", alice, "first", { phone: 1 });
  const second = makeOp("shared-id", other, "other", { phone: 1 });
  for (const [uid, op] of [[alice, first], [other, second]] as const) {
    const result = await request(uid, "/api/sync", "POST", { clientId: "phone", operations: [op] });
    assert.equal((result.body.results as Array<{ status: string }>)[0]?.status, "applied");
  }
  const replay = await request(alice, "/api/sync", "POST", { clientId: "phone", operations: [first] });
  assert.equal((replay.body.results as Array<{ status: string }>)[0]?.status, "applied");
  const changedReplay = await request(alice, "/api/sync", "POST", {
    clientId: "phone", operations: [makeOp("shared-id", alice, "tampered", { phone: 1 })],
  });
  assert.equal((changedReplay.body.results as Array<{ status: string }>)[0]?.status, "error");
  assert.equal((db.prepare("SELECT bio FROM profiles WHERE uid = ?").get(alice) as { bio: string }).bio, "first");
  assert.equal((db.prepare("SELECT bio FROM profiles WHERE uid = ?").get(other) as { bio: string }).bio, "other");

  // Equal client timestamps and reused IDs must not lose changes between pages.
  const many = Array.from({ length: 501 }, (_, i) =>
    makeOp(`page-${i}`, alice, `bio-${i}`, { phone: i + 2 }));
  const pushed = await request(alice, "/api/sync", "POST", { clientId: "phone", operations: many });
  assert.ok((pushed.body.results as Array<{ status: string }>).every((r) => r.status === "applied"));
  const page1 = await request(alice, "/api/sync?clientId=tablet&cursor=0");
  assert.equal(page1.status, 200);
  assert.equal(page1.body.hasMore, true);
  const page2 = await request(alice, `/api/sync?clientId=tablet&cursor=${page1.body.nextCursor}`);
  assert.equal(page2.body.hasMore, false);
  const allIds = [...page1.body.operations as Array<{ id: string }>, ...page2.body.operations as Array<{ id: string }>]
    .map((op) => op.id);
  assert.equal(new Set(allIds).size, allIds.length);
  assert.ok(allIds.includes("page-500"));
  assert.ok(!(page1.body.operations as Array<{ entityId: string }>).some((op) => op.entityId === other));
  assert.equal((await request(alice, "/api/sync?clientId=tablet&cursor=-1")).status, 400);

  // A feed failure must roll back the domain write as well.
  db.exec(`CREATE TRIGGER fail_sync_insert BEFORE INSERT ON sync_operations
    WHEN NEW.client_operation_id = 'fail-write' BEGIN SELECT RAISE(ABORT, 'injected'); END`);
  const failed = await request(alice, "/api/sync", "POST", {
    clientId: "phone", operations: [makeOp("fail-write", alice, "must rollback", { phone: 9999 })],
  });
  assert.equal((failed.body.results as Array<{ status: string }>)[0]?.status, "error");
  assert.equal((db.prepare("SELECT bio FROM profiles WHERE uid = ?").get(alice) as { bio: string }).bio, "bio-500");
  db.exec("DROP TRIGGER fail_sync_insert");

  const stale = await request(alice, "/api/sync", "POST", {
    clientId: "phone", operations: [makeOp("stale", alice, "stale", { phone: 2 }, new Date(Date.now() + 60_000).toISOString())],
  });
  assert.equal((stale.body.results as Array<{ status: string }>)[0]?.status, "conflict",
    "a causally stale write cannot win by supplying a future timestamp");
  const concurrent = await request(alice, "/api/sync", "POST", {
    clientId: "tablet", operations: [makeOp("concurrent", alice, "concurrent", { tablet: 1 })],
  });
  assert.equal((concurrent.body.results as Array<{ status: string }>)[0]?.status, "conflict");
  const merged = await request(alice, "/api/sync", "POST", {
    clientId: "tablet", operations: [makeOp("merged", alice, "merged", { phone: 502, tablet: 1 })],
  });
  assert.equal((merged.body.results as Array<{ status: string }>)[0]?.status, "applied");

  // Normal API/database writes also enter the feed, while sync writes do not
  // create a duplicate server operation.
  db.prepare("UPDATE profiles SET bio = ? WHERE uid = ?").run("canonical edit", alice);
  const beforeRevision = await request(alice, "/api/sync?clientId=watch&entityTypes=notification&cursor=latest");
  db.prepare(`INSERT INTO notifications(id, uid, category, kind, title, created_at)
    VALUES (?, ?, 'system', 'test', 'Test', ?)`).run("notice-one", alice, timestamp);
  db.prepare("UPDATE notifications SET read_at = ? WHERE id = ?").run(timestamp, "notice-one");
  const afterRevision = await request(alice, "/api/sync?clientId=watch&entityTypes=notification&cursor=latest");
  assert.notEqual(afterRevision.body.nextCursor, beforeRevision.body.nextCursor);
  const canonical = await request(alice, `/api/sync?clientId=watch&cursor=${page2.body.nextCursor}`);
  const canonicalOps = canonical.body.operations as Array<{
    clientId: string; entityType: string; entityId: string; payload: Record<string, unknown>;
    vectorClock: Record<string, number>; checksum: string;
  }>;
  const profileEvent = canonicalOps.find((op) => op.clientId === "server" && op.entityType === "profile");
  assert.equal(profileEvent?.payload.bio, "canonical edit");
  assert.equal(profileEvent?.vectorClock.server, 1);
  assert.equal(profileEvent?.checksum, checksum(profileEvent!.payload));
  assert.ok(canonicalOps.some((op) => op.clientId === "server" && op.entityId === "notice-one" && op.payload.read_at === timestamp));
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM sync_write_context").get() as { n: number }).n, 0);
  const beforeCanonical = await request(alice, "/api/sync", "POST", {
    clientId: "phone", operations: [makeOp("before-canonical", alice, "old", { phone: 502, tablet: 1 })],
  });
  assert.equal((beforeCanonical.body.results as Array<{ status: string }>)[0]?.status, "conflict");
  const forgedClock = await request(alice, "/api/sync", "POST", {
    clientId: "phone", operations: [makeOp("forged", alice, "bad", { phone: 503, tablet: 1, server: 99 })],
  });
  assert.equal((forgedClock.body.results as Array<{ status: string }>)[0]?.status, "error");
  const protectedPayload = { plan_tier: "premium" };
  const protectedWrite = await request(alice, "/api/sync", "POST", {
    clientId: "phone", operations: [{ ...makeOp("protected", alice, "bad", { phone: 503, tablet: 1, server: 1 }),
      payload: protectedPayload, checksum: checksum(protectedPayload) }],
  });
  assert.equal((protectedWrite.body.results as Array<{ status: string }>)[0]?.status, "error");
  db.prepare("DELETE FROM notifications WHERE id = ?").run("notice-one");
  const deletedRevision = await request(alice, "/api/sync?clientId=watch&entityTypes=notification&cursor=latest");
  assert.notEqual(deletedRevision.body.nextCursor, afterRevision.body.nextCursor);

  db.prepare("DELETE FROM profiles WHERE uid = ?").run(other);
  for (const table of ["sync_operations", "sync_operation_feed", "sync_client_state", "sync_entity_versions"]) {
    const count = db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE owner_uid = ?`).get(other) as { n: number };
    assert.equal(count.n, 0, `${table} must be erased with the account`);
  }
  assert.ok((db.prepare("SELECT COUNT(*) AS n FROM sync_operations WHERE owner_uid = ?").get(alice) as { n: number }).n > 0);

  closeDB();
  closeDatabase = undefined;
  console.log("cross-platform sync: owner isolation, create/upsert, malformed input and status routes passed");
} finally {
  closeDatabase?.();
  try {
    rmSync(tempDir, { recursive: true, force: true });
  } catch {
    // Windows can briefly retain SQLite journal handles after close; the test
    // result must report the assertion failure instead of masking it at cleanup.
  }
}
