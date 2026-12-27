import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "meetzo-push-owner-"));
process.env.DB_PATH = join(dir, "test.sqlite");
const { getDB, closeDB } = await import("../src/server/env.js");
try {
  const db = getDB().raw;
  db.exec(`CREATE TABLE profiles(uid TEXT PRIMARY KEY, fcm_token TEXT, push_subscription TEXT);
    CREATE TABLE push_devices(id TEXT PRIMARY KEY,uid TEXT,kind TEXT,platform TEXT,token_hash TEXT,
      token TEXT,created_at TEXT,updated_at TEXT,last_seen_at TEXT, UNIQUE(uid,kind,token_hash));
    INSERT INTO profiles VALUES('a','legacy-duplicate',NULL),('b','legacy-duplicate',NULL);
    INSERT INTO push_devices VALUES('old','a','fcm','android','old','shared-token','1','1','1'),
      ('new','b','fcm','android','new','shared-token','2','2','2');`);
  db.exec(readFileSync(new URL("../migrations/0169_push_device_ownership.sql", import.meta.url), "utf8"));
  assert.equal((db.prepare("SELECT count(*) n FROM push_devices").get() as { n: number }).n, 1);
  assert.equal((db.prepare("SELECT count(*) n FROM profiles WHERE fcm_token IS NOT NULL").get() as { n: number }).n, 0);
  const { registerOwnedPushDevice, registerLegacyPushToken, isPushTargetOwned } = await import("../src/server/pushDeviceOwnership.js");
  await registerOwnedPushDevice({ uid: "a", id: "a".repeat(64), kind: "fcm", platform: "android",
    token: "shared-token", identity: "shared-token", stamp: "3" });
  assert.equal(await isPushTargetOwned("b", "fcm", "new", "shared-token"), false);
  assert.equal(await isPushTargetOwned("a", "fcm", "a".repeat(64), "shared-token"), true);
  const endpoint = "https://fcm.googleapis.com/fcm/send/example";
  const first = JSON.stringify({ endpoint, keys: { auth: "a", p256dh: "b" } });
  const second = JSON.stringify({ keys: { auth: "c", p256dh: "d" }, endpoint });
  await registerOwnedPushDevice({ uid: "a", id: "b".repeat(64), kind: "web", platform: "web",
    token: first, identity: endpoint, stamp: "4" });
  await registerLegacyPushToken("b", "web", second, endpoint);
  assert.equal(await isPushTargetOwned("a", "web", "b".repeat(64), first), false);
  assert.equal(await isPushTargetOwned("b", "web", null, second), true);
  await registerOwnedPushDevice({ uid: "a", id: "c".repeat(64), kind: "web", platform: "web",
    token: first, identity: endpoint, stamp: "5" });
  assert.equal(await isPushTargetOwned("b", "web", null, second), false);
  assert.equal(await isPushTargetOwned("a", "fcm", "a".repeat(64), "shared-token"), true);
  console.log("push ownership transfer passed");
} finally {
  closeDB();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
