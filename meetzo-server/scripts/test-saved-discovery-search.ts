import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import type { AppVariables } from "../src/server/env.js";

const dir = mkdtempSync(join(tmpdir(), "meetzo-saved-search-"));
process.env.DB_PATH = join(dir, "test.sqlite");
const { closeDB, getDB } = await import("../src/server/env.js");
try {
  const { runMigrations } = await import("../src/migrate.js");
  const { registerIntegratedFeaturesRoutes } = await import("../src/server/integratedFeatures.js");
  runMigrations(process.env.DB_PATH);
  for (const uid of ["alice", "bob"]) {
    await getDB().prepare("INSERT INTO profiles(uid,full_name,created_at,updated_at) VALUES(?,?,datetime('now'),datetime('now'))")
      .bind(uid, uid).run();
  }
  const app = new Hono<{ Variables: AppVariables }>();
  app.use("/api/*", async (c, next) => {
    const uid = c.req.header("x-test-uid");
    if (uid) c.set("user", { uid });
    await next();
  });
  registerIntegratedFeaturesRoutes(app);
  const call = (uid: string, method: string, path: string, body?: unknown) => app.request(path, {
    method, headers: { "content-type": "application/json", "x-test-uid": uid },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const save = (name: string, filters: unknown) => call("alice", "POST", "/api/search/filters", { name, filters });
  const first = await (await save("50% nearby", { distance: 25 })).json() as { id: string };
  const second = await (await save("50% nearby", { distance: 50 })).json() as { id: string };
  assert.equal(first.id, second.id, "updating a named search retains its identity");
  assert.equal((await call("bob", "DELETE", `/api/search/filters/${first.id}`)).status, 404);
  const listed = await (await call("alice", "GET", "/api/search/filters")).json() as { filters: Array<{ filters: { distance: number } }> };
  assert.equal(listed.filters[0].filters.distance, 50);
  const attempts = await Promise.all(Array.from({ length: 20 }, (_, i) => save(`Search ${i}`, { verified: true })));
  assert.equal(attempts.filter((r) => r.ok).length, 19, "the account is limited to 20 searches");
  assert.equal((await save("50% nearby", { distance: 10 })).status, 200, "updates remain possible at the limit");
  assert.equal((await call("alice", "DELETE", `/api/search/filters/${first.id}`)).status, 200);
  const db = getDB();
  await db.prepare("UPDATE profiles SET age=25,photos='[\"photo\"]',latitude=0,longitude=CASE uid WHEN 'alice' THEN -179.9 ELSE 179.9 END,location='City, India' WHERE uid IN ('alice','bob')").run();
  await db.prepare("INSERT INTO profiles(uid,full_name,age,photos,latitude,longitude,location,created_at,updated_at) VALUES('hidden','Hidden',25,'[\"photo\"]',0,179.95,'City, India',datetime('now'),datetime('now'))").run();
  await db.prepare("INSERT INTO user_privacy_preferences(uid,location_visibility,updated_at) VALUES('hidden','hidden',datetime('now'))").run();
  const search = await call("alice", "GET", "/api/search/advanced?distance=30&orderBy=closest&limit=1");
  assert.equal(search.status, 200);
  const page = await search.json() as { results: Array<{ uid: string; distance: number | null }>; total: number; hasMore: boolean };
  assert.deepEqual(page.results.map((item) => item.uid), ["bob"]);
  assert.ok(page.results[0].distance !== null && page.results[0].distance < 30, "distance crosses the antimeridian");
  assert.equal(page.total, 1);
  assert.equal(page.hasMore, false);
  const hiddenLocation = await (await call("alice", "GET", "/api/search/advanced?location=India")).json() as { results: Array<{ uid: string }> };
  assert.ok(!hiddenLocation.results.some((item) => item.uid === "hidden"), "hidden locations cannot be searched");
  console.log("Saved search ownership, upsert and capacity passed");
} finally {
  closeDB();
  rmSync(dir, { recursive: true, force: true });
}
