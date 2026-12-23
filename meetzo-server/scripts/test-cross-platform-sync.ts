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
    INSERT INTO sync_operations (id, entity_type, entity_id, operation, payload, vector_clock, client_id, timestamp, checksum)
    VALUES (?, 'profile', ?, 'update', ?, '{}', ?, ?, ?)
  `);
  insertOperation.run("alice-history", alice, JSON.stringify({ bio: "Alice's private change" }), `${alice}:tablet`, timestamp, checksum({ bio: "Alice's private change" }));
  insertOperation.run("other-secret", other, JSON.stringify({ bio: "Other account secret" }), `${other}:tablet`, timestamp, checksum({ bio: "Other account secret" }));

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

  const status = await request(alice, "/api/sync/status?clientId=phone");
  assert.equal(status.status, 200, "the documented sync-status handler is mounted");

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
