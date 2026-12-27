import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import type { AppVariables } from "../src/server/env.js";

const directory = mkdtempSync(join(tmpdir(), "meetzo-activity-"));
process.env.DB_PATH = join(directory, "test.sqlite");
const { closeDB, getDB } = await import("../src/server/env.js");
try {
  const { runMigrations } = await import("../src/migrate.js");
  const { recordAccountActivity, registerActivityLogRoutes } = await import("../src/server/activityLog.js");
  const { registerMobileEcosystemRoutes } = await import("../src/server/mobileEcosystem.js");
  runMigrations(process.env.DB_PATH);
  const db = getDB();
  for (const uid of ["alice", "bob"]) {
    await db.prepare("INSERT INTO profiles(uid,full_name,created_at,updated_at) VALUES(?,?,datetime('now'),datetime('now'))")
      .bind(uid, uid).run();
  }
  await recordAccountActivity("alice", "login");
  await recordAccountActivity("alice", "message", "message-1");
  await recordAccountActivity("alice", "message", "message-1");
  await recordAccountActivity("bob", "swipe");
  const app = new Hono<{ Variables: AppVariables }>();
  app.use("/api/*", async (c, next) => {
    const uid = c.req.header("x-test-uid");
    if (uid) c.set("user", { uid });
    await next();
  });
  registerMobileEcosystemRoutes(app);
  registerActivityLogRoutes(app);
  const request = (path: string, uid?: string) => app.request(path, { headers: uid ? { "x-test-uid": uid } : {} });
  assert.equal((await request("/api/me/activity-log")).status, 401);
  const stats = await (await request("/api/me/activity-stats", "alice")).json() as { total: number; actionCounts: Record<string, number> };
  assert.equal(stats.total, 2);
  assert.deepEqual(stats.actionCounts, { login: 1, message: 1 });
  const page = await (await request("/api/me/activity-log?limit=1", "alice")).json() as {
    activities: Array<{ id: string }>; hasMore: boolean; nextCursor: string;
  };
  assert.equal(page.activities.length, 1);
  assert.equal(page.hasMore, true);
  const filtered = await (await request("/api/me/activity-log?action=swipe", "alice")).json() as { activities: unknown[] };
  assert.deepEqual(filtered.activities, []);
  await db.prepare("INSERT INTO account_activity(id,uid,type,timestamp,created_at) VALUES('new-entry','alice','login',?,?)")
    .bind("2099-01-01T00:00:00.000Z", "2099-01-01T00:00:00.000Z").run();
  const next = await (await request(`/api/me/activity-log?limit=1&cursor=${encodeURIComponent(page.nextCursor)}`, "alice"))
    .json() as { activities: Array<{ id: string }>; hasMore: boolean };
  assert.equal(next.activities.length, 1);
  assert.notEqual(next.activities[0].id, page.activities[0].id);
  assert.equal(next.hasMore, false);
  assert.equal((await request("/api/me/activity-log?cursor=invalid", "alice")).status, 400);
  const exportResponse = await app.request("/api/me/data-export", {
    method: "POST", headers: { "x-test-uid": "alice", "content-type": "application/json" }, body: '{"format":"json"}',
  });
  assert.equal(exportResponse.status, 201);
  const { exportId } = await exportResponse.json() as { exportId: string };
  assert.equal((await request(`/api/me/data-export/${exportId}/download`, "bob")).status, 404);
  await db.prepare("UPDATE data_export_requests SET expires_at=NULL,created_at='2000-01-01T00:00:00.000Z' WHERE id=?")
    .bind(exportId).run();
  const manifest = await request("/api/me/data-export", "alice");
  assert.equal(manifest.headers.get("cache-control"), "private, no-store");
  assert.equal(((await manifest.json()) as { exports: Array<{ id: string; status: string }> }).exports[0].status, "expired");
  assert.equal((await request(`/api/me/data-export/${exportId}/download`, "alice")).status, 404);
  const { processExportExpiry } = await import("../src/server/dataExportLifecycle.js");
  assert.equal((await processExportExpiry(Date.now())).count, 1);
  assert.equal((await processExportExpiry(Date.now())).count, 0);
  console.log("Activity history isolation, filtering and pagination passed");
} finally {
  closeDB();
  rmSync(directory, { recursive: true, force: true });
}
