import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import type { AppVariables } from "../src/server/env.js";

const root = process.cwd();
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "meetzo-admin-api-keys-"));
const dbPath = path.join(tempDir, "test.db");
process.env.DB_PATH = dbPath;
process.env.DATA_DIR = tempDir;
process.env.PHOTOS_DIR = path.join(tempDir, "photos");
process.env.MIGRATIONS_DIR = path.join(root, "migrations");
process.env.ADMIN_UIDS = "owner-uid";
delete process.env.NEXT_PUBLIC_ADMIN_UIDS;

const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");

let closeDB = () => {};
try {
  const { runMigrations } = await import("../src/migrate.js");
  runMigrations(dbPath);
  // Applying again must be a no-op (idempotent CREATE TABLE/INDEX statements).
  runMigrations(dbPath);

  const env = await import("../src/server/env.js");
  closeDB = env.closeDB;
  const { requireUser } = await import("../src/server/auth.js");
  const { getAdminRole, getLiveAdminRole, requireAdminAccess } = await import("../src/server/adminAccess.js");
  const { hasPermission } = await import("../src/server/adminEcosystem.js");
  const { registerAdminApiKeysRoutes } = await import("../src/server/adminApiKeys.js");
  const { authenticateDeveloperApiKey } = await import("../src/server/apiIntegrations.js");
  const { requirePermission } = await import("../src/server/api.js");

  const db = env.getDB();

  // --- Seed identities and admin roles -------------------------------------
  for (const [uid, email] of [
    ["owner-uid", "owner@example.test"],
    ["admin-uid", "admin@example.test"],
    ["manager-uid", "manager@example.test"],
    ["viewer-uid", "viewer@example.test"],
    ["owner2-uid", "owner2@example.test"],
  ] as const) {
    await db.prepare("INSERT INTO profiles (uid, email, full_name) VALUES (?, ?, ?)")
      .bind(uid, email, uid).run();
  }
  await db.prepare("INSERT INTO admin_roles (uid, role, email, granted_by, granted_at, updated_at) VALUES (?, 'admin', ?, 'owner-uid', ?, ?)")
    .bind("admin-uid", "admin@example.test", new Date().toISOString(), new Date().toISOString()).run();
  await db.prepare("INSERT INTO admin_roles (uid, role, email, granted_by, granted_at, updated_at) VALUES (?, 'manager', ?, 'owner-uid', ?, ?)")
    .bind("manager-uid", "manager@example.test", new Date().toISOString(), new Date().toISOString()).run();
  await db.prepare("INSERT INTO admin_roles (uid, role, email, granted_by, granted_at, updated_at) VALUES (?, 'viewer', ?, 'owner-uid', ?, ?)")
    .bind("viewer-uid", "viewer@example.test", new Date().toISOString(), new Date().toISOString()).run();

  // --- Test app wired like production index.ts -----------------------------
  const app = new Hono<{ Variables: AppVariables }>();
  app.use("/api/*", async (c, next) => {
    // Like index.ts, the versioned developer API has its own key gate and is
    // never authenticated by requireUser (sessions or admin keys).
    if (c.req.path.startsWith("/api/v1/")) return next();
    // Simulated member/admin session for management-side tests. Real admin
    // key requests (Authorization: Bearer / X-API-Key) always go through the
    // real requireUser middleware below.
    const sessionUid = c.req.header("x-test-session");
    const hasKeyHeader = Boolean(c.req.header("x-api-key"));
    const authz = c.req.header("authorization") || "";
    if (sessionUid && !hasKeyHeader && !authz) {
      c.set("user", { uid: sessionUid, provider: "email" });
      return next();
    }
    return requireUser(c, next);
  });
  app.get("/api/test/profile", (c) => c.json({ uid: c.get("user")?.uid, email: c.get("user")?.email }));
  app.get("/api/test/admin-only", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return c.json({ error: "Admin access required" }, 403);
    return c.json({ uid: admin.uid, role: admin.role });
  });
  app.get("/api/test/moderate", async (c) => {
    const admin = await requireAdminAccess(c);
    if (!admin) return c.json({ error: "Admin access required" }, 403);
    return c.json({ uid: admin.uid, role: admin.role });
  });
  app.get("/api/test/settings", async (c) => {
    const admin = await requireAdminAccess(c);
    if (!admin) return c.json({ error: "Admin access required" }, 403);
    const allowed = await hasPermission(env.getDB(), admin.role, "settings.manage");
    if (!allowed) return c.json({ error: "Insufficient permissions" }, 403);
    return c.json({ ok: true, role: admin.role });
  });
  app.get("/api/test/owner-only", async (c) => {
    const admin = await requireAdminAccess(c);
    if (!admin || admin.role !== "owner") return c.json({ error: "Owner only" }, 403);
    return c.json({ ok: true, role: admin.role });
  });
  app.get("/api/test/full-access-perm", async (c) => {
    const admin = await requireAdminAccess(c);
    if (!admin) return c.json({ error: "Admin access required" }, 403);
    const allowed = await hasPermission(env.getDB(), admin.role, "apiKeys.fullAccess");
    if (!allowed) return c.json({ error: "Insufficient permissions" }, 403);
    return c.json({ ok: true, role: admin.role });
  });
  app.get("/api/test/nested", requireUser, (c) => {
    return c.json({ uid: c.get("user")?.uid, provider: c.get("user")?.provider });
  });
  app.get("/api/test/role", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "Unauthorized" }, 401);
    return c.json({ uid: user.uid, provider: user.provider, role: await getAdminRole(user.uid) });
  });
  // Production api.ts permission gate (`requireAdmin` + `hasPermission`).
  app.get("/api/test/permission/:permission", async (c) => {
    const guard = await requirePermission(c, c.req.param("permission") as never);
    if (guard instanceof Response) return guard;
    return c.json({ uid: guard.uid, role: guard.role });
  });
  // The versioned developer API gate, wired the same way as index.ts.
  app.use("/api/v1/*", authenticateDeveloperApiKey);
  app.get("/api/v1/me", (c) => c.json({ ok: true }));
  registerAdminApiKeysRoutes(app);

  interface ApiKeyView {
    id: string;
    name: string;
    prefix: string;
    role: string;
    fullAccess: boolean;
    ownerUid: string;
    createdBy: string;
    isActive: boolean;
    revokedAt: string | null;
    revokedBy: string | null;
    expiresAt: string | null;
    lastUsedAt: string | null;
    rateLimitPerMinute: number;
    rateLimitPerDay: number;
    status: string;
    isExpired: boolean;
    key_hash?: string;
    keyHash?: string;
    rawKey?: string;
  }

  const session = (uid: string) => ({ "x-test-session": uid });
  const bearer = (rawKey: string) => ({ authorization: `Bearer ${rawKey}` });
  const apiKeyHeader = (rawKey: string) => ({ "x-api-key": rawKey });

  async function req(pathname: string, init: { method?: string; headers?: Record<string, string>; body?: unknown } = {}): Promise<Response> {
    const headers: Record<string, string> = { ...(init.headers || {}) };
    let body: string | undefined;
    if (init.body !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(init.body);
    }
    return app.request(pathname, { method: init.method || "GET", headers, body });
  }

  async function createKey(uid: string, payload: Record<string, unknown>): Promise<{ status: number; body: any; rawKey?: string }> {
    const res = await req("/api/admin/api-keys", { method: "POST", headers: session(uid), body: payload });
    const body = await res.json() as any;
    return { status: res.status, body, rawKey: body.rawKey };
  }

  async function auditRows(): Promise<Array<{ actor_uid: string; actor_role: string; action: string; target_type: string; target_id: string; detail: string }>> {
    const res = await db.prepare("SELECT actor_uid, actor_role, action, target_type, target_id, detail FROM admin_audit_log ORDER BY id ASC").all<{
      actor_uid: string; actor_role: string; action: string; target_type: string; target_id: string; detail: string;
    }>();
    return res.results || [];
  }

  // --- 1. Owner mints complete-access and scoped keys ----------------------
  const ownerFull = await createKey("owner-uid", { name: "Owner Full Access", fullAccess: true });
  assert.equal(ownerFull.status, 201);
  assert.match(ownerFull.rawKey || "", /^mz_adm_[a-f0-9]{64}$/);
  assert.equal(ownerFull.body.key.role, "owner");
  assert.equal(ownerFull.body.key.fullAccess, true);
  assert.equal(ownerFull.body.key.ownerUid, "owner-uid");
  assert.equal(ownerFull.body.key.prefix, (ownerFull.rawKey || "").slice(0, 15));
  assert.equal(ownerFull.body.key.expiresAt, null);
  assert.equal(ownerFull.body.key.status, "active");
  assert.equal(ownerFull.body.key.lastUsedAt, null);
  assert.equal(ownerFull.body.key.rateLimitPerMinute, 120);
  assert.equal(ownerFull.body.key.rateLimitPerDay, 10000);
  assert.equal("key_hash" in ownerFull.body.key, false);
  assert.equal("keyHash" in ownerFull.body.key, false);
  assert.equal("rawKey" in ownerFull.body.key, false);
  assert.ok(!JSON.stringify(ownerFull.body.key).includes(ownerFull.rawKey!));

  const storedFull = await db.prepare("SELECT key_hash, key_prefix, role, full_access, is_active FROM admin_api_keys WHERE id = ?")
    .bind(ownerFull.body.key.id).first<{ key_hash: string; key_prefix: string; role: string; full_access: number; is_active: number }>();
  assert.ok(storedFull);
  assert.equal(storedFull!.key_hash, sha256(ownerFull.rawKey!));
  assert.notEqual(storedFull!.key_hash, ownerFull.rawKey!);
  assert.equal(storedFull!.key_prefix, ownerFull.rawKey!.slice(0, 15));
  assert.equal(storedFull!.full_access, 1);
  assert.equal(storedFull!.is_active, 1);

  // fullAccess forces the stored role to owner even if another role was supplied.
  const ownerForced = await createKey("owner-uid", { name: "Owner Forced Role", role: "admin", fullAccess: true });
  assert.equal(ownerForced.status, 201);
  assert.equal(ownerForced.body.key.role, "owner");
  assert.equal(ownerForced.body.key.fullAccess, true);

  const ownerExpiring = await createKey("owner-uid", { name: "Owner Expiring", role: "admin", expiresInDays: 30 });
  assert.equal(ownerExpiring.status, 201);
  assert.equal(ownerExpiring.body.key.role, "admin");
  assert.equal(ownerExpiring.body.key.fullAccess, false);
  const expiresMs = Date.parse(ownerExpiring.body.key.expiresAt);
  assert.ok(expiresMs > Date.now() + 29 * 86_400_000 && expiresMs < Date.now() + 31 * 86_400_000);

  // Owner role without fullAccess is rejected.
  const ownerRoleNoFull = await createKey("owner-uid", { name: "Bad Owner Role", role: "owner" });
  assert.equal(ownerRoleNoFull.status, 400);

  // Input validation.
  assert.equal((await createKey("owner-uid", { name: "ab" })).status, 400);
  assert.equal((await createKey("owner-uid", { name: "x".repeat(101) })).status, 400);
  assert.equal((await createKey("owner-uid", { name: "Valid", expiresInDays: 0 })).status, 400);
  assert.equal((await createKey("owner-uid", { name: "Valid", expiresInDays: 3651 })).status, 400);
  assert.equal((await createKey("owner-uid", { name: "Valid", expiresInDays: 1.5 })).status, 400);
  assert.equal((await createKey("owner-uid", { name: "Valid", fullAccess: "yes" })).status, 400);
  assert.equal((await createKey("owner-uid", { name: "Valid", role: "moderator" })).status, 400);
  assert.equal((await createKey("owner-uid", { name: "Valid", rateLimitPerMinute: 0 })).status, 400);
  assert.equal((await createKey("owner-uid", { name: "Valid", rateLimitPerDay: 0 })).status, 400);

  // Admin (effective role admin) can mint scoped keys up to admin, never owner/full access.
  const adminCreatedAdmin = await createKey("admin-uid", { name: "Admin Scoped", role: "admin" });
  assert.equal(adminCreatedAdmin.status, 201);
  assert.equal(adminCreatedAdmin.body.key.role, "admin");
  assert.equal(adminCreatedAdmin.body.key.ownerUid, "admin-uid");

  const adminCreateFull = await createKey("admin-uid", { name: "Admin Full Attempt", fullAccess: true });
  assert.equal(adminCreateFull.status, 403);

  const adminCreateOwnerRole = await createKey("admin-uid", { name: "Admin Owner Role", role: "owner" });
  assert.equal(adminCreateOwnerRole.status, 400);

  const adminViewer = await createKey("admin-uid", { name: "Admin Viewer Key", role: "viewer" });
  assert.equal(adminViewer.status, 201);
  assert.equal(adminViewer.body.key.role, "viewer");

  // Manager/viewer have no apiKeys.* permissions by default.
  const managerCreate = await createKey("manager-uid", { name: "Manager Key", role: "viewer" });
  assert.equal(managerCreate.status, 403);
  const viewerList = await req("/api/admin/api-keys", { headers: session("viewer-uid") });
  assert.equal(viewerList.status, 403);
  const managerList = await req("/api/admin/api-keys", { headers: session("manager-uid") });
  assert.equal(managerList.status, 403);

  // --- 2. Authentication with admin keys (Bearer + X-API-Key) --------------
  const ownerKey = ownerFull.rawKey!;
  const viaBearer = await req("/api/test/profile", { headers: bearer(ownerKey) });
  assert.equal(viaBearer.status, 200);
  assert.deepEqual(await viaBearer.json(), { uid: "owner-uid", email: "owner@example.test" });

  const viaHeader = await req("/api/test/profile", { headers: apiKeyHeader(ownerKey) });
  assert.equal(viaHeader.status, 200);
  assert.deepEqual(await viaHeader.json(), { uid: "owner-uid", email: "owner@example.test" });

  const viaRole = await req("/api/test/role", { headers: bearer(ownerKey) });
  assert.equal(viaRole.status, 200);
  assert.deepEqual(await viaRole.json(), { uid: "owner-uid", provider: "admin_api_key", role: "owner" });

  // Complete access: owner-only and every admin surface.
  assert.equal((await req("/api/test/admin-only", { headers: bearer(ownerKey) })).status, 200);
  assert.equal((await req("/api/test/moderate", { headers: bearer(ownerKey) })).status, 200);
  assert.equal((await req("/api/test/settings", { headers: bearer(ownerKey) })).status, 200);
  assert.equal((await req("/api/test/owner-only", { headers: bearer(ownerKey) })).status, 200);
  assert.equal((await req("/api/test/full-access-perm", { headers: bearer(ownerKey) })).status, 200);

  // Nested requireUser passes through and records usage exactly once.
  const usageForNestedBefore = await db.prepare(
    "SELECT COALESCE(SUM(request_count), 0) AS n FROM admin_api_key_usage_daily WHERE key_id = ? AND path = '/api/test/nested' AND status_code = 200",
  ).bind(ownerFull.body.key.id).first<{ n: number }>();
  assert.equal(Number(usageForNestedBefore?.n ?? 0), 0);
  const nested = await req("/api/test/nested", { headers: bearer(ownerKey) });
  assert.equal(nested.status, 200);
  const nestedBody = await nested.json() as { uid: string; provider: string };
  assert.equal(nestedBody.uid, "owner-uid");
  assert.equal(nestedBody.provider, "admin_api_key");
  const usageForNestedAfter = await db.prepare(
    "SELECT COALESCE(SUM(request_count), 0) AS n FROM admin_api_key_usage_daily WHERE key_id = ? AND path = '/api/test/nested' AND status_code = 200",
  ).bind(ownerFull.body.key.id).first<{ n: number }>();
  assert.equal(Number(usageForNestedAfter?.n ?? 0), 1);

  // Malformed / unknown / member-style keys are rejected.
  assert.equal((await req("/api/test/profile", { headers: { authorization: "Bearer mz_adm_short" } })).status, 401);
  assert.equal((await req("/api/test/profile", { headers: { authorization: `Bearer ${ownerKey.toUpperCase()}` } })).status, 401);
  assert.equal((await req("/api/test/profile", { headers: apiKeyHeader("not-a-key") })).status, 401);
  assert.equal((await req("/api/test/profile", { headers: apiKeyHeader(`mz_adm_${"0".repeat(64)}`) })).status, 401);
  // X-API-Key takes precedence over a session and malformed values never fall back.
  const precedence = await req("/api/test/profile", { headers: { ...session("owner-uid"), "x-api-key": "garbage" } });
  assert.equal(precedence.status, 401);
  // Existing member developer keys (`mz_live_...`) must not authenticate ordinary routes.
  const memberKey = `mz_live_${"a".repeat(64)}`;
  assert.equal((await req("/api/test/profile", { headers: bearer(memberKey) })).status, 401);
  assert.equal((await req("/api/test/profile", { headers: apiKeyHeader(memberKey) })).status, 401);
  // Admin keys are not member developer keys: the /api/v1 developer surface
  // only accepts `mz_live_...`, and admin-key headers never fall through to it.
  assert.equal((await req("/api/v1/me", { headers: bearer(ownerKey) })).status, 401);
  assert.equal((await req("/api/v1/me", { headers: apiKeyHeader(ownerKey) })).status, 401);
  // A valid admin key wins over a session header even when both are present.
  const keyWinsOverSession = await req("/api/test/profile", {
    headers: { ...session("viewer-uid"), "x-api-key": ownerKey },
  });
  assert.equal(keyWinsOverSession.status, 200);
  assert.equal((await keyWinsOverSession.json() as { uid: string }).uid, "owner-uid");

  // --- 3. Effective role scoping -------------------------------------------
  // Admin-scoped key owned by the env owner: live owner capped to admin.
  const ownerAdminKey = ownerExpiring.rawKey!;
  const adminRoleRes = await req("/api/test/role", { headers: bearer(ownerAdminKey) });
  assert.deepEqual(await adminRoleRes.json(), { uid: "owner-uid", provider: "admin_api_key", role: "admin" });
  assert.equal((await req("/api/test/admin-only", { headers: bearer(ownerAdminKey) })).status, 200);
  assert.equal((await req("/api/test/settings", { headers: bearer(ownerAdminKey) })).status, 200);
  assert.equal((await req("/api/test/owner-only", { headers: bearer(ownerAdminKey) })).status, 403);
  assert.equal((await req("/api/test/full-access-perm", { headers: bearer(ownerAdminKey) })).status, 403);

  // Admin-created admin key mints only up to admin, and only within own ownership.
  const adminKeySelf = adminCreatedAdmin.rawKey!;
  assert.equal((await req("/api/test/admin-only", { headers: bearer(adminKeySelf) })).status, 200);
  assert.equal((await req("/api/test/owner-only", { headers: bearer(adminKeySelf) })).status, 403);
  const adminKeyList = await req("/api/admin/api-keys", { headers: bearer(adminKeySelf) });
  assert.equal(adminKeyList.status, 200);
  const adminKeyCreate = await req("/api/admin/api-keys", {
    method: "POST",
    headers: bearer(adminKeySelf),
    body: { name: "Created Via Admin Key", role: "viewer" },
  });
  assert.equal(adminKeyCreate.status, 201);
  const viaKeyCreated = await adminKeyCreate.json() as { key: ApiKeyView };
  assert.equal(viaKeyCreated.key.ownerUid, "admin-uid");
  assert.equal(viaKeyCreated.key.createdBy, "admin-uid");
  const adminKeyCreateFull = await req("/api/admin/api-keys", {
    method: "POST",
    headers: bearer(adminKeySelf),
    body: { name: "Via Key Full Attempt", fullAccess: true },
  });
  assert.equal(adminKeyCreateFull.status, 403);
  const adminKeyCreateAdminRole = await req("/api/admin/api-keys", {
    method: "POST",
    headers: bearer(adminKeySelf),
    body: { name: "Via Key Admin Role", role: "admin" },
  });
  assert.equal(adminKeyCreateAdminRole.status, 201);

  // Viewer-scoped key owned by the env owner: live owner capped to viewer.
  const viewerScoped = await createKey("owner-uid", { name: "Owner Viewer Scoped", role: "viewer" });
  assert.equal(viewerScoped.status, 201);
  const viewerRoleRes = await req("/api/test/role", { headers: bearer(viewerScoped.rawKey!) });
  assert.deepEqual(await viewerRoleRes.json(), { uid: "owner-uid", provider: "admin_api_key", role: "viewer" });
  assert.equal((await req("/api/test/moderate", { headers: bearer(viewerScoped.rawKey!) })).status, 200);
  assert.equal((await req("/api/test/admin-only", { headers: bearer(viewerScoped.rawKey!) })).status, 403);
  assert.equal((await req("/api/test/settings", { headers: bearer(viewerScoped.rawKey!) })).status, 403);
  assert.equal((await req("/api/test/owner-only", { headers: bearer(viewerScoped.rawKey!) })).status, 403);
  // Viewer lacks apiKeys.view by default.
  assert.equal((await req("/api/admin/api-keys", { headers: bearer(viewerScoped.rawKey!) })).status, 403);

  // Production api.ts permission gate (`requireAdmin` + permission matrix)
  // uses the same effective role as the key-aware guards.
  const permGate = async (rawKey: string, permission: string) => {
    const res = await req(`/api/test/permission/${permission}`, { headers: bearer(rawKey) });
    return { status: res.status, body: await res.json() as { uid?: string; role?: string; permission?: string } };
  };
  assert.deepEqual(await permGate(ownerKey, "settings.manage"), { status: 200, body: { uid: "owner-uid", role: "owner" } });
  assert.deepEqual(await permGate(ownerKey, "apiKeys.fullAccess"), { status: 200, body: { uid: "owner-uid", role: "owner" } });
  assert.deepEqual(await permGate(ownerAdminKey, "settings.manage"), { status: 200, body: { uid: "owner-uid", role: "admin" } });
  assert.equal((await permGate(ownerAdminKey, "apiKeys.fullAccess")).status, 403);
  assert.deepEqual(await permGate(adminKeySelf, "apiKeys.manage"), { status: 200, body: { uid: "admin-uid", role: "admin" } });
  assert.equal((await permGate(adminKeySelf, "apiKeys.fullAccess")).status, 403);
  assert.deepEqual(await permGate(viewerScoped.rawKey!, "settings.view"), { status: 200, body: { uid: "owner-uid", role: "viewer" } });
  assert.equal((await permGate(viewerScoped.rawKey!, "settings.manage")).status, 403);
  assert.equal((await permGate(viewerScoped.rawKey!, "apiKeys.view")).status, 403);
  // Denied admin requests through a key are still recorded in usage as 403.
  const deniedUsage = await db.prepare(
    "SELECT COALESCE(SUM(request_count), 0) AS n FROM admin_api_key_usage_daily WHERE key_id = ? AND status_code = 403",
  ).bind(ownerExpiring.body.key.id).first<{ n: number }>();
  assert.ok(Number(deniedUsage?.n ?? 0) >= 2);

  // Manager-scoped key: effective manager, default matrix denies API key admin.
  const managerScoped = await createKey("owner-uid", { name: "Owner Manager Scoped", role: "manager" });
  assert.equal(managerScoped.status, 201);
  const managerRoleRes = await req("/api/test/role", { headers: bearer(managerScoped.rawKey!) });
  assert.deepEqual(await managerRoleRes.json(), { uid: "owner-uid", provider: "admin_api_key", role: "manager" });
  assert.equal((await req("/api/test/moderate", { headers: bearer(managerScoped.rawKey!) })).status, 200);
  assert.equal((await req("/api/test/settings", { headers: bearer(managerScoped.rawKey!) })).status, 403);
  assert.equal((await req("/api/admin/api-keys", { headers: bearer(managerScoped.rawKey!) })).status, 403);
  assert.deepEqual(await permGate(managerScoped.rawKey!, "settings.view"), { status: 200, body: { uid: "owner-uid", role: "manager" } });
  assert.equal((await permGate(managerScoped.rawKey!, "settings.manage")).status, 403);

  // Admin-owned viewer key is further capped by the admin own live role (still viewer).
  const adminViewerKey = adminViewer.rawKey!;
  const adminViewerRole = await req("/api/test/role", { headers: bearer(adminViewerKey) });
  assert.deepEqual(await adminViewerRole.json(), { uid: "admin-uid", provider: "admin_api_key", role: "viewer" });

  // --- 4. Live role changes take effect immediately ------------------------
  // Admin-uid owns adminKeySelf (declared admin). Demote live role to viewer:
  // the key now acts as viewer instead of admin.
  await db.prepare("UPDATE admin_roles SET role = 'viewer', updated_at = ? WHERE uid = 'admin-uid'")
    .bind(new Date().toISOString()).run();
  assert.equal((await req("/api/test/settings", { headers: bearer(adminKeySelf) })).status, 403);
  const afterDemoteRole = await req("/api/test/role", { headers: bearer(adminKeySelf) });
  assert.deepEqual(await afterDemoteRole.json(), { uid: "admin-uid", provider: "admin_api_key", role: "viewer" });
  // Viewer role also denies apiKeys.view/delete now.
  assert.equal((await req("/api/admin/api-keys", { headers: bearer(adminKeySelf) })).status, 403);

  // Removing the grant rejects the key outright.
  await db.prepare("DELETE FROM admin_roles WHERE uid = 'admin-uid'").run();
  const removedRes = await req("/api/test/moderate", { headers: bearer(adminKeySelf) });
  assert.equal(removedRes.status, 401);
  // Restore admin-uid for the remaining tests.
  await db.prepare("INSERT INTO admin_roles (uid, role, email, granted_by, granted_at, updated_at) VALUES (?, 'admin', ?, 'owner-uid', ?, ?)")
    .bind("admin-uid", "admin@example.test", new Date().toISOString(), new Date().toISOString()).run();
  assert.equal((await req("/api/test/settings", { headers: bearer(adminKeySelf) })).status, 200);

  // Full-access key stops working the moment its owner is no longer a live owner.
  process.env.ADMIN_UIDS = "owner-uid,owner2-uid";
  const owner2Full = await createKey("owner2-uid", { name: "Owner Two Full", fullAccess: true });
  assert.equal(owner2Full.status, 201);
  assert.equal((await req("/api/test/owner-only", { headers: bearer(owner2Full.rawKey!) })).status, 200);

  process.env.ADMIN_UIDS = "owner-uid";
  await db.prepare("INSERT INTO admin_roles (uid, role, email, granted_by, granted_at, updated_at) VALUES (?, 'admin', ?, 'owner-uid', ?, ?)")
    .bind("owner2-uid", "owner2@example.test", new Date().toISOString(), new Date().toISOString()).run();
  const demotedOwnerFull = await req("/api/test/owner-only", { headers: bearer(owner2Full.rawKey!) });
  assert.equal(demotedOwnerFull.status, 401);
  // The demoted owner is now a live admin: it can still mint scoped keys, but
  // never complete-access ones, and its keys operate at most as admin.
  const owner2Scoped = await createKey("owner2-uid", { name: "Owner Two Admin Scoped", role: "admin" });
  assert.equal(owner2Scoped.status, 201);
  assert.equal(owner2Scoped.body.key.role, "admin");
  assert.equal((await req("/api/test/owner-only", { headers: bearer(owner2Scoped.rawKey!) })).status, 403);
  assert.equal((await req("/api/test/settings", { headers: bearer(owner2Scoped.rawKey!) })).status, 200);
  const owner2FullAttempt = await createKey("owner2-uid", { name: "Owner Two Full Attempt", fullAccess: true });
  assert.equal(owner2FullAttempt.status, 403);

  // --- 5. Rate limiting -----------------------------------------------------
  const limited = await createKey("owner-uid", { name: "Rate Limited Key", role: "viewer", rateLimitPerMinute: 2 });
  assert.equal(limited.status, 201);
  const lk = limited.rawKey!;
  assert.equal((await req("/api/test/profile", { headers: bearer(lk) })).status, 200);
  assert.equal((await req("/api/test/profile", { headers: bearer(lk) })).status, 200);
  const limitedThird = await req("/api/test/profile", { headers: bearer(lk) });
  assert.equal(limitedThird.status, 429);
  assert.ok(Number(limitedThird.headers.get("retry-after")) >= 1);
  const limitedUsage = await db.prepare(
    "SELECT COALESCE(SUM(request_count), 0) AS n FROM admin_api_key_usage_daily WHERE key_id = ? AND status_code = 429",
  ).bind(limited.body.key.id).first<{ n: number }>();
  assert.ok(Number(limitedUsage?.n ?? 0) >= 1);
  // Key ids must never leak into the member rate-limit usage mirror.
  const leakedRateUsage = await db.prepare("SELECT COUNT(*) AS n FROM rate_limit_usage WHERE uid = ?").bind(limited.body.key.id).first<{ n: number }>();
  assert.equal(Number(leakedRateUsage?.n ?? 0), 0);

  // --- 6. Management: read, ownership, update, rotate, revoke, usage ------
  // Owner sees every key; list never leaks hashes or raw keys.
  const listRes = await req("/api/admin/api-keys", { headers: session("owner-uid") });
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json() as { keys: ApiKeyView[] };
  assert.ok(listBody.keys.length >= 8);
  const listText = JSON.stringify(listBody);
  for (const k of listBody.keys) {
    assert.equal("key_hash" in k, false);
    assert.equal("keyHash" in k, false);
    assert.equal("rawKey" in k, false);
  }
  assert.ok(!listText.includes(ownerKey));
  assert.ok(!listText.includes(storedFull!.key_hash));
  assert.ok(!listText.includes(sha256(ownerKey)));

  const getOne = await req(`/api/admin/api-keys/${ownerFull.body.key.id}`, { headers: session("owner-uid") });
  assert.equal(getOne.status, 200);
  assert.equal((await getOne.json() as { key: ApiKeyView }).key.id, ownerFull.body.key.id);
  assert.equal((await req("/api/admin/api-keys/missing-id", { headers: session("owner-uid") })).status, 404);

  // Admin can read all keys but mutate only own keys; owner can manage all.
  assert.equal((await req(`/api/admin/api-keys/${ownerFull.body.key.id}`, { headers: session("admin-uid") })).status, 200);
  const adminPatchOwnerKey = await req(`/api/admin/api-keys/${ownerFull.body.key.id}`, {
    method: "PATCH", headers: session("admin-uid"), body: { name: "Hijacked" },
  });
  assert.equal(adminPatchOwnerKey.status, 403);
  const adminDeleteOwnerKey = await req(`/api/admin/api-keys/${ownerFull.body.key.id}`, {
    method: "DELETE", headers: session("admin-uid"),
  });
  assert.equal(adminDeleteOwnerKey.status, 403);
  const adminRotateOwnerKey = await req(`/api/admin/api-keys/${ownerFull.body.key.id}/rotate`, {
    method: "POST", headers: session("admin-uid"),
  });
  assert.equal(adminRotateOwnerKey.status, 403);

  // Owner may mutate a key owned by admin-uid.
  const ownerPatchAdminKey = await req(`/api/admin/api-keys/${adminViewer.body.key.id}`, {
    method: "PATCH", headers: session("owner-uid"), body: { name: "Admin Viewer Renamed" },
  });
  assert.equal(ownerPatchAdminKey.status, 200);
  assert.equal((await ownerPatchAdminKey.json() as { key: ApiKeyView }).key.name, "Admin Viewer Renamed");

  // Admin can update own key's name and expiry, including clearing expiry.
  const patchName = await req(`/api/admin/api-keys/${adminCreatedAdmin.body.key.id}`, {
    method: "PATCH", headers: session("admin-uid"), body: { name: "Admin Scoped Renamed", expiresInDays: 30 },
  });
  assert.equal(patchName.status, 200);
  const patched = (await patchName.json() as { key: ApiKeyView }).key;
  assert.equal(patched.name, "Admin Scoped Renamed");
  assert.ok(patched.expiresAt);
  const patchClear = await req(`/api/admin/api-keys/${adminCreatedAdmin.body.key.id}`, {
    method: "PATCH", headers: session("admin-uid"), body: { expiresInDays: null },
  });
  assert.equal(patchClear.status, 200);
  assert.equal((await patchClear.json() as { key: ApiKeyView }).key.expiresAt, null);
  // Invalid patch values.
  assert.equal((await req(`/api/admin/api-keys/${adminCreatedAdmin.body.key.id}`, {
    method: "PATCH", headers: session("admin-uid"), body: { expiresInDays: 0 },
  })).status, 400);
  assert.equal((await req(`/api/admin/api-keys/${adminCreatedAdmin.body.key.id}`, {
    method: "PATCH", headers: session("admin-uid"), body: { name: "x" },
  })).status, 400);
  assert.equal((await req(`/api/admin/api-keys/${adminCreatedAdmin.body.key.id}`, {
    method: "PATCH", headers: session("admin-uid"), body: { role: "owner" },
  })).status, 400);
  assert.equal((await req(`/api/admin/api-keys/${adminCreatedAdmin.body.key.id}`, {
    method: "PATCH", headers: session("admin-uid"), body: { fullAccess: true },
  })).status, 403);
  assert.equal((await req(`/api/admin/api-keys/${adminCreatedAdmin.body.key.id}`, {
    method: "PATCH", headers: session("admin-uid"), body: { role: "viewer" },
  })).status, 200);
  // Updating a full-access key requires owner + apiKeys.fullAccess (owner passes).
  assert.equal((await req(`/api/admin/api-keys/${ownerFull.body.key.id}`, {
    method: "PATCH", headers: session("owner-uid"), body: { name: "Owner Full Renamed" },
  })).status, 200);

  // Downgrading a complete-access key requires an explicit non-owner role:
  // clearing fullAccess alone is rejected, and the downgraded key loses owner power.
  assert.equal((await req(`/api/admin/api-keys/${ownerForced.body.key.id}`, {
    method: "PATCH", headers: session("owner-uid"), body: { fullAccess: false },
  })).status, 400);
  const downgradeRes = await req(`/api/admin/api-keys/${ownerForced.body.key.id}`, {
    method: "PATCH", headers: session("owner-uid"), body: { role: "admin", fullAccess: false },
  });
  assert.equal(downgradeRes.status, 200);
  const downgraded = (await downgradeRes.json() as { key: ApiKeyView }).key;
  assert.equal(downgraded.role, "admin");
  assert.equal(downgraded.fullAccess, false);
  assert.equal((await req("/api/test/settings", { headers: bearer(ownerForced.rawKey!) })).status, 200);
  assert.equal((await req("/api/test/owner-only", { headers: bearer(ownerForced.rawKey!) })).status, 403);

  // Rotation invalidates the old secret and returns the new raw key once.
  const rotateRes = await req(`/api/admin/api-keys/${adminCreatedAdmin.body.key.id}/rotate`, {
    method: "POST", headers: session("admin-uid"),
  });
  assert.equal(rotateRes.status, 200);
  const rotated = await rotateRes.json() as { key: ApiKeyView; rawKey: string };
  assert.match(rotated.rawKey, /^mz_adm_[a-f0-9]{64}$/);
  assert.notEqual(rotated.rawKey, adminCreatedAdmin.rawKey!);
  assert.equal(rotated.key.prefix, rotated.rawKey.slice(0, 15));
  assert.equal(rotated.key.id, adminCreatedAdmin.body.key.id);
  assert.equal("rawKey" in rotated.key, false);
  // Key was changed to viewer role above, so it can moderate but not administer.
  assert.equal((await req("/api/test/moderate", { headers: bearer(rotated.rawKey) })).status, 200);
  assert.equal((await req("/api/test/role", { headers: bearer(rotated.rawKey) })).status, 200);
  assert.equal((await req("/api/test/moderate", { headers: bearer(adminCreatedAdmin.rawKey!) })).status, 401);

  // Revocation is immediate; repeat delete is idempotent.
  const revokeRes = await req(`/api/admin/api-keys/${adminCreatedAdmin.body.key.id}`, {
    method: "DELETE", headers: session("admin-uid"),
  });
  assert.equal(revokeRes.status, 200);
  const revokedKey = (await revokeRes.json() as { key: ApiKeyView }).key;
  assert.equal(revokedKey.isActive, false);
  assert.equal(revokedKey.status, "revoked");
  assert.ok(revokedKey.revokedAt);
  assert.equal(revokedKey.revokedBy, "admin-uid");
  assert.equal((await req("/api/test/moderate", { headers: bearer(rotated.rawKey) })).status, 401);
  assert.equal((await req(`/api/admin/api-keys/${adminCreatedAdmin.body.key.id}`, {
    method: "PATCH", headers: session("admin-uid"), body: { name: "Cannot Edit" },
  })).status, 409);
  assert.equal((await req(`/api/admin/api-keys/${adminCreatedAdmin.body.key.id}/rotate`, {
    method: "POST", headers: session("admin-uid"),
  })).status, 409);
  const revokeAgain = await req(`/api/admin/api-keys/${adminCreatedAdmin.body.key.id}`, {
    method: "DELETE", headers: session("admin-uid"),
  });
  assert.equal(revokeAgain.status, 200);
  assert.equal((await revokeAgain.json() as { key: ApiKeyView }).key.revokedAt, revokedKey.revokedAt);

  // Expired keys are rejected with 401.
  const expiredKey = await createKey("owner-uid", { name: "Expired Soon", role: "viewer" });
  assert.equal(expiredKey.status, 201);
  await db.prepare("UPDATE admin_api_keys SET expires_at = ? WHERE id = ?")
    .bind(new Date(Date.now() - 60_000).toISOString(), expiredKey.body.key.id).run();
  const expiredRes = await req("/api/test/moderate", { headers: bearer(expiredKey.rawKey!) });
  assert.equal(expiredRes.status, 401);
  assert.match(await expiredRes.text(), /expired/i);
  const expiredView = await req(`/api/admin/api-keys/${expiredKey.body.key.id}`, { headers: session("owner-uid") });
  const expiredViewBody = await expiredView.json() as { key: ApiKeyView };
  assert.equal(expiredViewBody.key.status, "expired");
  assert.equal(expiredViewBody.key.isExpired, true);

  // Usage endpoint: totals, normalized path, days validation, ownership-free read.
  const usageRes = await req(`/api/admin/api-keys/${ownerFull.body.key.id}/usage?days=7`, { headers: session("owner-uid") });
  assert.equal(usageRes.status, 200);
  const usageBody = await usageRes.json() as {
    keyId: string; days: number; fromDate: string; toDate: string;
    totals: { requests: number; errors: number };
    usage: Array<{ date: string; method: string; path: string; statusCode: number; requestCount: number; lastRequestAt: string }>;
  };
  assert.equal(usageBody.keyId, ownerFull.body.key.id);
  assert.equal(usageBody.days, 7);
  assert.ok(usageBody.totals.requests >= 10);
  assert.ok(usageBody.usage.some((u) => u.path === "/api/test/nested" && u.method === "GET" && u.statusCode === 200 && u.requestCount === 1));
  assert.ok(usageBody.usage.every((u) => u.date >= usageBody.fromDate && u.date <= usageBody.toDate));
  // A request authenticated by the key to its own usage endpoint is recorded
  // under the normalized path template (UUID segment collapsed to `:id`).
  const selfUsage = await req(`/api/admin/api-keys/${ownerFull.body.key.id}/usage?days=7`, { headers: bearer(ownerKey) });
  assert.equal(selfUsage.status, 200);
  const usageAfterRes = await req(`/api/admin/api-keys/${ownerFull.body.key.id}/usage?days=7`, { headers: session("owner-uid") });
  const usageAfterBody = await usageAfterRes.json() as typeof usageBody;
  assert.ok(usageAfterBody.usage.some((u) => u.path === "/api/admin/api-keys/:id/usage" && u.method === "GET" && u.statusCode === 200 && u.requestCount >= 1));
  assert.ok(usageAfterBody.usage.every((u) => !u.path.includes(ownerFull.body.key.id)));
  assert.equal((await req(`/api/admin/api-keys/${ownerFull.body.key.id}/usage?days=30`, { headers: session("admin-uid") })).status, 200);
  assert.equal((await req(`/api/admin/api-keys/${ownerFull.body.key.id}/usage?days=90`, { headers: session("owner-uid") })).status, 200);
  assert.equal((await req(`/api/admin/api-keys/${ownerFull.body.key.id}/usage?days=10`, { headers: session("owner-uid") })).status, 400);
  assert.equal((await req("/api/admin/api-keys/missing-id/usage", { headers: session("owner-uid") })).status, 404);
  // The key's last_used_at was touched by authenticated requests.
  const lastUsed = await db.prepare("SELECT last_used_at FROM admin_api_keys WHERE id = ?").bind(ownerFull.body.key.id)
    .first<{ last_used_at: string | null }>();
  assert.ok(lastUsed?.last_used_at);

  // Custom permission matrix: granting viewer apiKeys.view allows reads but not mutations.
  await db.prepare(
    "INSERT INTO admin_permissions (role, permission, allowed, updated_by, updated_at) VALUES ('viewer', 'apiKeys.view', 1, 'owner-uid', ?)",
  ).bind(new Date().toISOString()).run();
  const viewerRead = await req("/api/admin/api-keys", { headers: session("viewer-uid") });
  assert.equal(viewerRead.status, 200);
  const viewerReadOne = await req(`/api/admin/api-keys/${ownerFull.body.key.id}`, { headers: session("viewer-uid") });
  assert.equal(viewerReadOne.status, 200);
  const viewerUsage = await req(`/api/admin/api-keys/${ownerFull.body.key.id}/usage`, { headers: session("viewer-uid") });
  assert.equal(viewerUsage.status, 200);
  const viewerCreate = await createKey("viewer-uid", { name: "Viewer Attempt", role: "viewer" });
  assert.equal(viewerCreate.status, 403);
  const viewerPatch = await req(`/api/admin/api-keys/${ownerFull.body.key.id}`, {
    method: "PATCH", headers: session("viewer-uid"), body: { name: "Viewer Rename" },
  });
  assert.equal(viewerPatch.status, 403);

  // Granting manager apiKeys.manage lets them manage only their own keys.
  await db.prepare(
    "INSERT INTO admin_permissions (role, permission, allowed, updated_by, updated_at) VALUES ('manager', 'apiKeys.manage', 1, 'owner-uid', ?)",
  ).bind(new Date().toISOString()).run();
  const managerOwn = await createKey("manager-uid", { name: "Manager Own Key", role: "manager" });
  assert.equal(managerOwn.status, 201);
  assert.equal(managerOwn.body.key.role, "manager");
  const managerCreateAdmin = await createKey("manager-uid", { name: "Manager Escalate", role: "admin" });
  assert.equal(managerCreateAdmin.status, 403);
  const managerPatchOwn = await req(`/api/admin/api-keys/${managerOwn.body.key.id}`, {
    method: "PATCH", headers: session("manager-uid"), body: { name: "Manager Own Renamed" },
  });
  assert.equal(managerPatchOwn.status, 200);
  const managerPatchOther = await req(`/api/admin/api-keys/${ownerFull.body.key.id}`, {
    method: "PATCH", headers: session("manager-uid"), body: { name: "Manager Hijack" },
  });
  assert.equal(managerPatchOther.status, 403);
  // A manager cannot PATCH their own key above their effective role either
  // (declared role stays capped by the caller's live role).
  const managerEscalate = await req(`/api/admin/api-keys/${managerOwn.body.key.id}`, {
    method: "PATCH", headers: session("manager-uid"), body: { role: "admin" },
  });
  assert.equal(managerEscalate.status, 403);
  const managerFullEscalate = await req(`/api/admin/api-keys/${managerOwn.body.key.id}`, {
    method: "PATCH", headers: session("manager-uid"), body: { fullAccess: true },
  });
  assert.equal(managerFullEscalate.status, 403);
  const managerDownScope = await req(`/api/admin/api-keys/${managerOwn.body.key.id}`, {
    method: "PATCH", headers: session("manager-uid"), body: { role: "viewer" },
  });
  assert.equal(managerDownScope.status, 200);
  assert.equal((await managerDownScope.json() as { key: ApiKeyView }).key.role, "viewer");

  // --- 7. Audit trail -------------------------------------------------------
  const audits = await auditRows();
  const actions = new Set(audits.map((row) => row.action));
  for (const expected of ["api_key.create", "api_key.update", "api_key.rotate", "api_key.revoke"]) {
    assert.ok(actions.has(expected), `missing audit action ${expected}`);
  }
  const keyAudits = audits.filter((row) => row.target_type === "admin_api_key");
  assert.ok(keyAudits.length > 0);
  for (const row of keyAudits) {
    assert.ok(row.detail.includes("name"));
    assert.ok(row.detail.includes("role"));
    assert.ok(row.detail.includes("fullAccess"));
  }
  // Creating via an admin key marks the audit entry with the calling key prefix.
  const viaKeyAudit = audits.find((row) => row.target_id === viaKeyCreated.key.id && row.action === "api_key.create");
  assert.ok(viaKeyAudit);
  assert.ok(viaKeyAudit!.detail.includes(`via key ${adminCreatedAdmin.body.key.prefix}`));
  assert.equal(viaKeyAudit!.actor_uid, "admin-uid");
  assert.equal(viaKeyAudit!.actor_role, "admin");
  // No audit row ever contains a raw key or stored hash.
  const auditText = JSON.stringify(audits);
  const allRaw = [
    ownerKey,
    ownerForced.rawKey!,
    ownerAdminKey,
    adminKeySelf,
    adminViewerKey,
    adminCreatedAdmin.rawKey!,
    owner2Full.rawKey!,
    owner2Scoped.rawKey!,
    lk,
    rotated.rawKey,
    expiredKey.rawKey!,
    viewerScoped.rawKey!,
    managerScoped.rawKey!,
    managerOwn.rawKey!,
  ];
  for (const raw of allRaw) {
    // Prefixes are non-secret and may appear as `via key`, but full secrets must not.
    if (raw.length > 20) assert.ok(!auditText.includes(raw), "audit leaked a raw key");
  }
  assert.ok(!auditText.includes(sha256(ownerKey)));
  assert.ok(!auditText.includes(sha256(adminKeySelf)));

  console.log("Admin API keys platform tests passed");
} finally {
  try { closeDB(); } catch { /* ignore */ }
  try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { /* ignore */ }
}
