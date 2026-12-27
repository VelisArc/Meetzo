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
let closeDatabase: () => void = () => {};

try {
  const { closeDB, getDB } = await import("../src/server/env.js");
  closeDatabase = closeDB;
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
  const initialOperation = { id: "op-1", entityType: "profile", entityId: "alice-profile", operation: "create", data: { bio: "hello" }, version: 1, timestamp: Date.now() };
  const created = await call(alice, "/batch", {
    deviceId: aliceDevice,
    operations: [initialOperation],
  });
  assert.equal(created.status, 200);
  assert.equal(created.body.results[0].success, true, JSON.stringify(created.body));
  const replayed = await call(alice, "/batch", { deviceId: aliceDevice, operations: [initialOperation] });
  assert.deepEqual(replayed.body.results, created.body.results, "a lost response must be safe to retry");
  const reusedId = await call(alice, "/batch", { deviceId: aliceDevice, operations: [{ ...initialOperation, data: { bio: "different" } }] });
  assert.equal(reusedId.body.results[0].success, false, "an operation id cannot be reused for a different write");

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
  assert.deepEqual(patched.body.results[0].entity, afterPatch.body.entities[0], "write response must match the stored entity");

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

  // --- delete is propagated as a tombstone ---------------------------------
  assert.equal((await call(alice, "/batch", {
    deviceId: aliceDevice,
    operations: [{ id: "op-4", entityType: "profile", entityId: "alice-profile", operation: "delete", version: resolved.body.version, timestamp: Date.now() }],
  })).body.results[0].success, true);
  const afterDelete = await call(alice, "/delta", { deviceId: aliceDevice, entityTypes: ["profile"], cursors: [] });
  assert.equal(afterDelete.body.entities.find((entity: any) => entity.id === "alice-profile")?.isDeleted, true, "deletions must reach other devices");
  const tombstone = afterDelete.body.entities.find((entity: any) => entity.id === "alice-profile");
  const outdatedResolution = await call(alice, "/conflict", {
    deviceId: aliceDevice, entityType: "profile", entityId: "alice-profile",
    resolution: "remote_wins", expectedVersion: tombstone.version - 1,
  });
  assert.equal(outdatedResolution.status, 409, "resolution must not overwrite a newer version");
  const keepDeletion = await call(alice, "/conflict", {
    deviceId: aliceDevice, entityType: "profile", entityId: "alice-profile",
    resolution: "remote_wins", expectedVersion: tombstone.version,
  });
  assert.equal(keepDeletion.status, 200);
  assert.equal(keepDeletion.body.isDeleted, true);
  assert.equal(keepDeletion.body.data, null);

  // A page boundary must preserve every entity even when timestamps tie.
  const pageDevice = "device-alice-2";
  assert.equal((await call(alice, "/device", { deviceId: pageDevice })).status, 200);
  // Simulate equal timestamps and a clock moving backward after writes.
  getDB().raw.prepare("UPDATE offline_entities SET updated_at = ? WHERE uid = ? AND entity_type = ?")
    .run(123, alice, "profile");
  let cursors: unknown[] = [];
  const seen: string[] = [];
  for (let page = 0; page < 10; page++) {
    const delta = await call(alice, "/delta", { deviceId: pageDevice, entityTypes: ["profile"], cursors, maxEntities: 1 });
    assert.equal(delta.status, 200);
    assert.ok(delta.body.entities.length <= 1);
    seen.push(...delta.body.entities.map((entity: any) => entity.id));
    cursors = delta.body.cursors;
    if (!delta.body.hasMore) break;
  }
  assert.deepEqual(seen.sort(), ["alice-profile", "brand-new"]);
  const emptyPage = await call(alice, "/delta", { deviceId: pageDevice, entityTypes: ["profile"], cursors, maxEntities: 1 });
  assert.deepEqual(emptyPage.body.entities, []);
  assert.equal(emptyPage.body.hasMore, false);
  const changedAgain = await call(alice, "/batch", {
    deviceId: aliceDevice,
    operations: [{ id: "op-5", entityType: "profile", entityId: "brand-new", operation: "update", data: { a: 2 }, version: 2, timestamp: Date.now() }],
  });
  assert.equal(changedAgain.body.results[0].success, true);
  const incremental = await call(alice, "/delta", { deviceId: pageDevice, entityTypes: ["profile"], cursors });
  assert.equal(incremental.body.entities[0]?.id, "brand-new");
  assert.deepEqual(incremental.body.entities[0]?.data, { a: 2 });
  const offlineWrite = await call(alice, "/batch", { deviceId: aliceDevice, operations: [{
    id: "offline-write", entityType: "profile", entityId: "brand-new", operation: "patch",
    data: { offline: true }, version: changedAgain.body.results[0].entity.version, timestamp: 1,
  }] });
  assert.equal(offlineWrite.body.results[0].success, true, "a current version may be written after a long offline period");
  const staleOtherDevice = await call(alice, "/batch", { deviceId: pageDevice, operations: [{
    id: "stale-other-device", entityType: "profile", entityId: "brand-new", operation: "update",
    data: { a: 0 }, version: 1, timestamp: Date.now() + 60_000,
  }] });
  assert.equal(staleOtherDevice.body.results[0].conflict?.conflictType, "concurrent_update", "clock skew must not bypass version checks");
  const staleDelete = await call(alice, "/batch", { deviceId: pageDevice, operations: [{
    id: "stale-delete", entityType: "profile", entityId: "brand-new", operation: "delete",
    version: 1, timestamp: Date.now() + 60_000,
  }] });
  assert.equal(staleDelete.body.results[0].conflict?.conflictType, "delete_vs_update");
  assert.equal(staleDelete.body.results[0].success, false, "a stale delete must preserve a newer update");
  const futureVersion = await call(alice, "/batch", { deviceId: pageDevice, operations: [{
    id: "future-version", entityType: "profile", entityId: "brand-new", operation: "update",
    data: { a: 99 }, version: 999999, timestamp: Date.now(),
  }] });
  assert.equal(futureVersion.body.results[0].conflict?.conflictType, "version_mismatch");
  const unknownVersion = await call(alice, "/batch", { deviceId: pageDevice, operations: [{
    id: "unknown-version", entityType: "profile", entityId: "never-created", operation: "create",
    data: {}, version: 999999, timestamp: Date.now(),
  }] });
  assert.equal(unknownVersion.body.results[0].success, false);

  // Conflict choices must use the rejected edit from this device.
  const proposalType = "conflict-test";
  const proposalId = "proposal-1";
  const submitProposal = async (id: string, operation: string, version: number, data?: unknown) =>
    call(alice, "/batch", { deviceId: pageDevice, operations: [{
      id, entityType: proposalType, entityId: proposalId, operation, version, data, timestamp: Date.now(),
    }] });
  const resolveProposal = async (resolution: string, expectedVersion?: number) => call(alice, "/conflict", {
    deviceId: pageDevice, entityType: proposalType, entityId: proposalId, resolution, expectedVersion,
  });
  assert.equal((await submitProposal("proposal-create", "create", 1, { a: 1, b: 1 })).body.results[0].success, true);
  assert.equal((await submitProposal("proposal-patch", "patch", 1, { a: 2 })).body.results[0].success, false);
  const listConflicts = (uid: string, deviceId: string) => app.request(
    `/api/sync/offline/conflicts?deviceId=${deviceId}&limit=1`, { headers: { "x-test-uid": uid } },
  );
  const recoveredResponse = await listConflicts(alice, pageDevice);
  assert.equal(recoveredResponse.status, 200);
  assert.equal(recoveredResponse.headers.get("cache-control"), "no-store");
  const recovered = await recoveredResponse.json() as any;
  assert.equal(recovered.conflicts[0].entityId, proposalId);
  assert.deepEqual(recovered.conflicts[0].proposedData, { a: 2 });
  assert.deepEqual(recovered.conflicts[0].currentData, { a: 1, b: 1 });
  assert.equal((await listConflicts(bob, pageDevice)).status, 403);
  assert.deepEqual((await (await listConflicts(alice, aliceDevice)).json() as any).conflicts, []);
  const localPatch = await resolveProposal("local_wins", 2);
  assert.equal(localPatch.status, 200);
  assert.deepEqual(localPatch.body.data, { a: 2, b: 1 });
  assert.equal((await submitProposal("proposal-delete", "delete", 1)).body.results[0].success, false);
  const newer = await submitProposal("proposal-newer", "update", localPatch.body.version, { a: 3 });
  assert.equal(newer.body.results[0].success, true);
  // A successful write supersedes the old proposal, so submit a fresh delete conflict.
  assert.equal((await submitProposal("proposal-delete-again", "delete", 1)).body.results[0].success, false);
  const localDelete = await resolveProposal("local_wins", newer.body.results[0].entity.version);
  assert.equal(localDelete.status, 200);
  assert.equal(localDelete.body.isDeleted, true);
  assert.equal(localDelete.body.data, null);

  // A failed version write must roll back the entity and its change cursor.
  getDB().raw.exec("CREATE TRIGGER test_reject_local_version BEFORE INSERT ON local_versions WHEN NEW.entity_id = 'rollback-test' BEGIN SELECT RAISE(ABORT, 'test failure'); END");
  const failedWrite = await call(alice, "/batch", {
    deviceId: aliceDevice,
    operations: [{ id: "rollback-op", entityType: "profile", entityId: "rollback-test", operation: "create", data: {}, version: 1, timestamp: Date.now() }],
  });
  assert.equal(failedWrite.body.results[0].success, false);
  getDB().raw.exec("DROP TRIGGER test_reject_local_version");
  assert.equal((getDB().raw.prepare("SELECT COUNT(*) AS n FROM offline_entities WHERE uid = ? AND id = ?")
    .get(alice, `${alice}:profile:rollback-test`) as { n: number }).n, 0);

  const legacyReplay = await call(alice, "/delta", {
    deviceId: pageDevice, entityTypes: ["profile"],
    cursors: [{ entityType: "profile", cursor: Buffer.from(JSON.stringify({ t: Date.now() })).toString("base64"), lastSyncAt: Date.now() }],
  });
  assert.equal(legacyReplay.body.entities.length, 2, "timestamp cursors must replay once on upgrade");
  await call(alice, "/batch", { deviceId: aliceDevice, operations: [
    { id: "settings-op", entityType: "settings", entityId: "settings-1", operation: "create", data: { theme: "dark" }, version: 1, timestamp: Date.now() },
  ] });
  let mixedCursors: unknown[] = [];
  const mixed: string[] = [];
  for (let page = 0; page < 10; page++) {
    const delta = await call(alice, "/delta", { deviceId: pageDevice, entityTypes: ["profile", "settings"], cursors: mixedCursors, maxEntities: 1 });
    assert.ok(delta.body.entities.length <= 1, "the limit applies across entity types");
    mixed.push(...delta.body.entities.map((entity: any) => entity.id));
    mixedCursors = delta.body.cursors;
    if (!delta.body.hasMore) break;
  }
  assert.deepEqual(mixed.sort(), ["alice-profile", "brand-new", "settings-1"]);

  closeDB();
  console.log("offline sync ok: ownership, isolation, batch CRUD, conflict, index, analytics");
} finally {
  closeDatabase();
  rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
