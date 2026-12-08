/**
 * Offline-sync ownership and behaviour coverage.
 *
 * The rules that matter and are easy to break:
 *   1. a device is owned by exactly one account; another account cannot use it;
 *   2. delta sync only returns the caller's entities (the old query filtered by
 *      entity type alone, which leaked every account's rows);
 *   3. batch create/update/patch/delete round-trip through delta sync;
 *   4. a newer local version reports a conflict instead of silently overwriting;
 *   5. analytics events are filed under the authenticated account, never the
 *      user id in the payload;
 *   6. search-index rows are namespaced per account.
 *
 * It mounts the real routes through `registerOfflineSyncRoutes` against a
 * migrated throwaway database, so a missing registration fails the suite.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import type { AppVariables } from "../src/server/env.js";

const tempDir = mkdtempSync(join(tmpdir(), "meetzo-offline-sync-"));
process.env.DB_PATH = join(tempDir, "test.sqlite");

try {
  const { closeDB, getDB } = await import("../src/server/env.js");
  const { runMigrations } = await import("../src/migrate.js");
  const { registerOfflineSyncRoutes } = await import("../src/server/offlineSync.js");

  runMigrations(process.env.DB_PATH);

  const app = new Hono<{ Variables: AppVariables }>();
  // The production app applies `requireUser` to /api/*; this stands in for it
  // so the handlers see the same `user` variable.
  app.use("/api/sync/offline/*", async (c, next) => {
    const uid = c.req.header("x-test-uid");
    if (uid) c.set("user", { uid });
    await next();
  });
  registerOfflineSyncRoutes(app);

  const call = async (uid: string | null, path: string, body: unknown) => {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (uid) headers["x-test-uid"] = uid;
    const response = await app.request(`/api/sync/offline${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() as any };
  };

  const alice = "user_alice_00000000000000000000";
  const bob = "user_bob_0000000000000000000000";
  const aliceDevice = "device-alice-1";
  const bobDevice = "device-bob-1";

  // --- unauthenticated ------------------------------------------------------
  assert.equal((await call(null, "/device", { deviceId: aliceDevice })).status, 401, "no session must be rejected");

  // --- device registration and ownership ------------------------------------
  assert.equal((await call(alice, "/device", { deviceId: aliceDevice, deviceName: "Pixel", platform: "android", appVersion: "2.35.0", osVersion: "15", capabilities: ["delta"] })).status, 200);
  assert.equal((await call(bob, "/device", { deviceId: bobDevice, deviceName: "iPhone", platform: "ios", appVersion: "2.35.0", osVersion: "18", capabilities: [] })).status, 200);

  const bobUsingAliceDevice = await call(bob, "/delta", { deviceId: aliceDevice, entityTypes: ["profile"], cursors: [] });
  assert.equal(bobUsingAliceDevice.status, 403, "another account must not use a registered device");
  assert.equal((await call(bob, "/device", { deviceId: aliceDevice })).status, 409, "a device cannot be re-registered by another account");
  assert.equal((await call(alice, "/device", { deviceId: aliceDevice })).status, 200, "the owner may refresh its own device");

  const unregistered = await call(bob, "/delta", { deviceId: "never-registered", entityTypes: ["profile"], cursors: [] });
  assert.equal(unregistered.status, 403, "an unknown device is not owned by the caller");

  // --- batch write + isolated delta -----------------------------------------
  const created = await call(alice, "/batch", {
    deviceId: aliceDevice,
    operations: [{ id: "op-1", entityType: "profile", entityId: "alice-profile", operation: "create", data: { bio: "hello" }, version: 1, timestamp: Date.now() }],
  });
  assert.equal(created.status, 200);
  assert.equal(created.body.results[0].success, true, JSON.stringify(created.body));

  const bobDelta = await call(bob, "/delta", { deviceId: bobDevice, entityTypes: ["profile"], cursors: [] });
  assert.equal(bobDelta.status, 200);
  assert.equal(bobDelta.body.entities.length, 0, "bob must not see alice's entities");

  const aliceDelta = await call(alice, "/delta", { deviceId: aliceDevice, entityTypes: ["profile"], cursors: [] });
  assert.equal(aliceDelta.status, 200);
  assert.equal(aliceDelta.body.entities.length, 1);
  assert.equal(aliceDelta.body.entities[0].id, "alice-profile");
  assert.deepEqual(aliceDelta.body.entities[0].data, { bio: "hello" });

  // --- patch merges ---------------------------------------------------------
  const patched = await call(alice, "/batch", {
    deviceId: aliceDevice,
    operations: [{ id: "op-2", entityType: "profile", entityId: "alice-profile", operation: "patch", data: { city: "Pune" }, version: 2, timestamp: Date.now() }],
  });
  assert.equal(patched.body.results[0].success, true);
  const afterPatch = await call(alice, "/delta", { deviceId: aliceDevice, entityTypes: ["profile"], cursors: [] });
  assert.deepEqual(afterPatch.body.entities[0].data, { bio: "hello", city: "Pune" });

  // --- conflict: local version is newer than the incoming operation ---------
  const conflicted = await call(alice, "/batch", {
    deviceId: aliceDevice,
    operations: [{ id: "op-3", entityType: "profile", entityId: "alice-profile", operation: "update", data: { bio: "stale" }, version: 1, timestamp: 1 }],
  });
  assert.equal(conflicted.body.results[0].success, false);
  assert.equal(conflicted.body.results[0].conflict.conflictType, "concurrent_update");
  assert.equal(conflicted.body.conflicts.length, 1);

  // --- explicit conflict resolution -----------------------------------------
  const resolved = await call(alice, "/conflict", {
    deviceId: aliceDevice,
    entityType: "profile",
    entityId: "alice-profile",
    resolution: "merge",
    mergedData: { bio: "resolved", city: "Pune" },
  });
  assert.equal(resolved.status, 200);
  assert.deepEqual(resolved.body.data, { bio: "resolved", city: "Pune" });

  // --- search index is per account ------------------------------------------
  assert.equal((await call(alice, "/search-index", {
    deviceId: aliceDevice,
    updates: [{ entityType: "profile", entityId: "alice-profile", searchableText: "alice secret", tags: ["x"], metadata: {}, operation: "index" }],
  })).status, 200);
  const indexRows = getDB().raw.prepare("SELECT uid, entity_id FROM search_index").all() as Array<{ uid: string; entity_id: string }>;
  assert.equal(indexRows.length, 1);
  assert.equal(indexRows[0].uid, alice, "index rows are stamped with the account");
  assert.equal((await call(alice, "/search-index", {
    deviceId: aliceDevice,
    updates: [{ entityType: "profile", entityId: "alice-profile", searchableText: "", tags: [], metadata: {}, operation: "remove" }],
  })).status, 200);
  assert.equal((getDB().raw.prepare("SELECT COUNT(*) AS n FROM search_index").get() as { n: number }).n, 0);

  // --- analytics: the payload cannot choose the account ---------------------
  const flushed = await call(alice, "/analytics", {
    deviceId: aliceDevice,
    sessionId: "session-1",
    events: [{ eventName: "screen_view", eventData: { screen: "home" }, timestamp: Date.now(), userId: bob }],
  });
  assert.equal(flushed.status, 200);
  assert.equal(flushed.body.accepted, 1);
  const analyticsRows = getDB().raw.prepare("SELECT user_id FROM analytics_buffer").all() as Array<{ user_id: string }>;
  assert.equal(analyticsRows.length, 1);
  assert.equal(analyticsRows[0].user_id, alice, "analytics must be filed under the caller, not the payload");

  // --- patch on a missing entity is an upsert, not a silent no-op -----------
  const patchedMissing = await call(alice, "/batch", {
    deviceId: aliceDevice,
    operations: [{ id: "op-patch-new", entityType: "profile", entityId: "brand-new", operation: "patch", data: { a: 1 }, version: 1, timestamp: Date.now() }],
  });
  assert.equal(patchedMissing.body.results[0].success, true);
  const afterUpsert = await call(alice, "/delta", { deviceId: aliceDevice, entityTypes: ["profile"], cursors: [] });
  assert.ok(afterUpsert.body.entities.some((entity: any) => entity.id === "brand-new" && entity.data.a === 1), "patch must not lose data for a missing entity");

  // --- delete hides the entity from delta sync ------------------------------
  assert.equal((await call(alice, "/batch", {
    deviceId: aliceDevice,
    operations: [{ id: "op-4", entityType: "profile", entityId: "alice-profile", operation: "delete", version: 3, timestamp: Date.now() }],
  })).body.results[0].success, true);
  const afterDelete = await call(alice, "/delta", { deviceId: aliceDevice, entityTypes: ["profile"], cursors: [] });
  assert.equal(afterDelete.body.entities.filter((entity: any) => entity.id === "alice-profile").length, 0, "deleted entities are not returned");

  closeDB();
  console.log("offline sync ok: ownership, isolation, batch CRUD, conflict, index, analytics");
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
