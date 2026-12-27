import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";

const dir = mkdtempSync(join(tmpdir(), "meetzo-realtime-"));
process.env.DB_PATH = join(dir, "test.sqlite");
const { getDB, closeDB } = await import("../src/server/env.js");
try {
  const db = getDB().raw;
  db.exec(`
    CREATE TABLE matches(id TEXT PRIMARY KEY, users TEXT);
    CREATE TABLE match_participants(match_id TEXT, uid TEXT);
    CREATE TABLE blocks(blocker_uid TEXT, blocked_uid TEXT);
    CREATE TABLE presence_config(uid TEXT, show_online_status INTEGER, show_last_seen INTEGER, show_typing_indicator INTEGER, invisible_mode INTEGER);
    CREATE TABLE user_presence(uid TEXT, show_online INTEGER, status TEXT, last_active TEXT, platform TEXT,
      device_id TEXT, app_version TEXT, custom_status TEXT, updated_at TEXT);
    CREATE TABLE user_safety_settings(uid TEXT, show_online_status INTEGER, show_last_seen INTEGER, show_typing_indicator INTEGER, show_read_receipts INTEGER);
    INSERT INTO matches VALUES('match','["a","b"]');
    INSERT INTO match_participants VALUES('match','a'),('match','b');
  `);
  const { resolveRealtimeMatchAccess, visibleRealtimePartners, realtimeVisibility } = await import("../src/server/realtimeAccess.js");
  assert.deepEqual(await resolveRealtimeMatchAccess("match", "a", "b"), ["a", "b"]);
  assert.deepEqual([...await visibleRealtimePartners("a")], ["b"]);
  db.prepare("INSERT INTO blocks VALUES('b','a')").run();
  assert.equal(await resolveRealtimeMatchAccess("match", "a", "b", "call"), null);
  assert.equal(await resolveRealtimeMatchAccess("match", "a"), null);
  assert.equal((await visibleRealtimePartners("a")).size, 0);
  db.prepare("DELETE FROM blocks").run();
  db.prepare("DELETE FROM matches").run();
  assert.equal(await resolveRealtimeMatchAccess("match", "a", "b"), null);
  assert.equal((await visibleRealtimePartners("a")).size, 0);
  assert.deepEqual(await realtimeVisibility("a"), { online: true, lastSeen: true, typing: true, readReceipts: true });
  db.prepare("INSERT INTO user_safety_settings VALUES('a',0,0,0,0)").run();
  assert.deepEqual(await realtimeVisibility("a"), { online: false, lastSeen: false, typing: false, readReceipts: false });
  db.prepare("INSERT INTO presence_config VALUES('b',1,1,1,1)").run();
  assert.equal((await realtimeVisibility("b")).online, false);
  db.exec(`INSERT INTO matches VALUES('match','["a","b"]');
    INSERT INTO user_presence VALUES('b',1,'online','secret-time','android','secret-device','secret-version','hello','secret-time');
    INSERT INTO user_presence VALUES('stranger',1,'online','time','web','device','version',NULL,'time');`);
  const { registerPresenceRoutes } = await import("../src/server/presence.js");
  const app = new Hono<{ Variables: import("../src/server/env.js").AppVariables }>();
  app.use("*", async (c, next) => { c.set("user", { uid: "a" }); await next(); });
  registerPresenceRoutes(app as any);
  assert.equal((await app.request("/api/presence/stranger")).status, 404);
  const response = await app.request("/api/presence/b");
  const presence = (await response.json() as { presence: Record<string, unknown> }).presence;
  assert.equal(presence.status, "offline");
  assert.equal(presence.lastActive, "");
  assert.equal(presence.deviceId, undefined);
  const bulk = await app.request("/api/presence/bulk", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ uids: ["b", "stranger"] }) });
  const result = await bulk.json() as { presences: Record<string, unknown> };
  assert.ok(result.presences.b);
  assert.equal(result.presences.stranger, undefined);
  console.log("realtime privacy passed");
} finally {
  closeDB();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
