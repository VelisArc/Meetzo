import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import type { AppVariables } from "../src/server/env.js";

const root = process.cwd();
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "meetzo-api-keys-"));
const dbPath = path.join(tempDir, "test.db");
process.env.DB_PATH = dbPath;
process.env.DATA_DIR = tempDir;
process.env.PHOTOS_DIR = path.join(tempDir, "photos");
process.env.MIGRATIONS_DIR = path.join(root, "migrations");

let closeDB = () => {};
try {
  const { runMigrations } = await import("../src/migrate.js");
  runMigrations(dbPath);
  const env = await import("../src/server/env.js");
  closeDB = env.closeDB;
  const { authenticateDeveloperApiKey, handleCreateApiKey, handleGetApiKeys, handleRevokeApiKey, handleDeveloperApiMe, handleDeveloperApiActivity, handleDeveloperApiOpenApi } =
    await import("../src/server/apiIntegrations.js");
  const { requireUser } = await import("../src/server/auth.js");

  const app = new Hono<{ Variables: AppVariables }>();
  app.use("*", async (c, next) => {
    if (c.req.header("x-test-account") === "owner") c.set("user", { uid: "owner" });
    await next();
  });
  app.use("/api/v1/*", authenticateDeveloperApiKey);
  app.use("/api/*", async (c, next) => {
    if (c.req.path.startsWith("/api/v1/") && c.get("apiKey")) return next();
    if (c.req.header("x-test-account") === "owner") return next();
    return requireUser(c, next);
  });
  app.post("/api/integrations/api-keys", handleCreateApiKey);
  app.get("/api/integrations/api-keys", handleGetApiKeys);
  app.delete("/api/integrations/api-keys/:keyId", handleRevokeApiKey);
  app.get("/api/v1/openapi.json", handleDeveloperApiOpenApi);
  app.get("/api/v1/me", handleDeveloperApiMe);
  app.get("/api/v1/me/activity", handleDeveloperApiActivity);
  app.post("/api/profile", (c) => c.json({ ok: true }));

  const db = env.getDB();
  const seededProfile = await db.prepare(`INSERT INTO profiles (uid, full_name, bio, city, location, interests, photos)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind("owner", "Meetzo Member", "A short profile", "Mumbai", "India", '["music"]', '["https://cdn.example/photo.jpg"]')
    .run();
  assert.equal(seededProfile.meta?.changes, 1);
  assert.ok(await db.prepare("SELECT uid FROM profiles WHERE uid = ?").bind("owner").first());
  await db.prepare("INSERT INTO user_activity_log (id, uid, action, entity_type, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind("activity-1", "owner", "profile.updated", "profile", new Date().toISOString()).run();

  async function request(pathname: string, init: RequestInit = {}): Promise<Response> {
    return app.request(pathname, init);
  }

  const create = await request("/api/integrations/api-keys", {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-account": "owner" },
    body: JSON.stringify({ name: "Example client", scopes: ["profile:read", "activity:read"] }),
  });
  assert.equal(create.status, 201);
  const created = await create.json() as { key: { id: string; prefix: string; scopes: string[] }; rawKey: string };
  assert.match(created.rawKey, /^mz_live_[a-f0-9]{64}$/);
  assert.equal(created.key.prefix, created.rawKey.slice(0, 16));
  assert.deepEqual(created.key.scopes, ["profile:read", "activity:read"]);

  const listed = await request("/api/integrations/api-keys", { headers: { "x-test-account": "owner" } });
  assert.equal(listed.status, 200);
  const list = await listed.json() as { keys: Array<Record<string, unknown>> };
  assert.equal(list.keys.length, 1);
  assert.equal(list.keys[0].prefix, created.key.prefix);
  assert.equal("rawKey" in list.keys[0], false);
  assert.equal("key_hash" in list.keys[0], false);

  const auth = { headers: { authorization: `Bearer ${created.rawKey}` } };
  const storedKey = await db.prepare("SELECT id, key_prefix FROM api_keys WHERE key_hash = ?")
    .bind(crypto.createHash("sha256").update(created.rawKey).digest("hex"))
    .first<{ id: string; key_prefix: string }>();
  assert.deepEqual(storedKey, { id: created.key.id, key_prefix: created.key.prefix });
  const authenticatedRow = await db.prepare(`
    SELECT k.id, k.uid FROM api_keys k JOIN profiles p ON p.uid = k.uid
    WHERE k.key_hash = ? AND k.key_prefix = ? AND k.is_active = 1
      AND (k.expires_at IS NULL OR k.expires_at > ?)
  `).bind(crypto.createHash("sha256").update(created.rawKey).digest("hex"), created.key.prefix, new Date().toISOString())
    .first<{ id: string; uid: string }>();
  assert.deepEqual(authenticatedRow, { id: created.key.id, uid: "owner" });
  const profileResponse = await request("/api/v1/me", auth);
  assert.equal(profileResponse.status, 200, await profileResponse.clone().text());
  assert.equal(profileResponse.headers.get("X-RateLimit-Limit"), "60");
  assert.equal(profileResponse.headers.get("X-RateLimit-Daily-Limit"), "10000");
  const result = await profileResponse.json() as { user: { uid: string }; profile: Record<string, unknown> };
  assert.equal(result.user.uid, "owner");
  assert.equal(result.profile.city, "Mumbai");
  assert.equal(result.profile.country, "India");
  assert.deepEqual(result.profile.interests, ["music"]);
  assert.equal("email" in result.profile, false);
  assert.equal("latitude" in result.profile, false);

  const activityResponse = await request("/api/v1/me/activity?limit=10&action=profile.updated", auth);
  assert.equal(activityResponse.status, 200, await activityResponse.clone().text());
  const activity = await activityResponse.json() as { activities: Array<{ action: string; entityType: string | null }>; nextCursor: string | null };
  assert.equal(activity.activities.length, 1);
  assert.equal(activity.activities[0].action, "profile.updated");
  assert.equal(activity.activities[0].entityType, "profile");
  assert.equal(activity.nextCursor, null);

  const openApiResponse = await request("/api/v1/openapi.json", auth);
  assert.equal(openApiResponse.status, 200);
  const openApi = await openApiResponse.json() as { paths: Record<string, unknown> };
  assert.ok("/api/v1/me/activity" in openApi.paths);

  const ordinaryApi = await request("/api/profile", { method: "POST", ...auth });
  assert.equal(ordinaryApi.status, 401, "developer keys must not authenticate ordinary account routes");
  const invalid = await request("/api/v1/me", { headers: { authorization: "Bearer not-a-key" } });
  assert.equal(invalid.status, 401);

  await db.prepare("UPDATE api_keys SET expires_at = ? WHERE id = ?")
    .bind(new Date(Date.now() - 60_000).toISOString(), created.key.id).run();
  const expired = await request("/api/v1/me", auth);
  assert.equal(expired.status, 401);

  const revoked = await request(`/api/integrations/api-keys/${created.key.id}`, {
    method: "DELETE",
    headers: { "x-test-account": "owner" },
  });
  assert.equal(revoked.status, 200);
  console.log("API-key platform: creation, one-time secret, redacted listing, scoped profile/activity reads, OpenAPI, session isolation, expiry and revocation passed");
} finally {
  closeDB();
  fs.rmSync(tempDir, { recursive: true, force: true });
}
