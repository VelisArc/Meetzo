import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "meetzo-recommendations-"));
process.env.DB_PATH = join(dir, "test.sqlite");
const { getDB, closeDB } = await import("../src/server/env.js");
try {
  const { runMigrations } = await import("../src/migrate.js");
  const { getRecommendations } = await import("../src/server/recommendationEngine.js");
  runMigrations(process.env.DB_PATH);
  const db = getDB().raw;
  const insert = db.prepare(`INSERT INTO profiles(uid,full_name,age,gender,location,city,photos,moderation_status,incognito,created_at,updated_at)
    VALUES(?, ?, 25, 'woman', 'India', 'Mumbai', '["photo"]', 'clear', 0, datetime('now'),datetime('now'))`);
  for (const uid of ["viewer", "visible", "blocked", "hidden", "paused", "private"]) insert.run(uid, uid);
  db.prepare("INSERT INTO blocks(blocker_uid,blocked_uid,created_at) VALUES('blocked','viewer',datetime('now'))").run();
  db.prepare("INSERT INTO user_privacy_preferences(uid,discoverable,location_visibility,updated_at) VALUES('hidden',1,'hidden',datetime('now')),('private',0,'city',datetime('now'))").run();
  db.prepare("INSERT INTO dating_pauses(id,uid,status,duration_days,starts_at,ends_at,created_at,updated_at) VALUES('pause','paused','active',7,datetime('now'),'2099-01-01T00:00:00.000Z',datetime('now'),datetime('now'))").run();
  const context = { userId: "viewer", surface: "discover" as const, timeOfDay: 12, dayOfWeek: 1,
    deviceType: "mobile" as const, sessionLength: 0, recentActions: [], limit: 50, offset: 0 };
  const first = await getRecommendations(context);
  assert.deepEqual(first.map(r => r.id).sort(), ["hidden", "visible"]);
  assert.equal((first.find(r => r.id === "hidden")?.metadata.profile as { city: unknown }).city, null);
  db.prepare("UPDATE user_privacy_preferences SET discoverable=0 WHERE uid='hidden'").run();
  assert.deepEqual((await getRecommendations(context)).map(r => r.id), ["visible"]);
  console.log("Recommendation visibility and live privacy changes passed");
} finally { closeDB(); rmSync(dir, { recursive: true, force: true }); }
