/**
 * Admin console API keys (`mz_adm_...`).
 *
 * Distinct from member developer keys (`api_keys` / `mz_live_...`, handled by
 * `apiIntegrations.ts`). An admin key acts as the admin identity it is bound
 * to (`owner_uid`) with an effective role equal to the lower of the owner's
 * LIVE admin role and the key's declared role. The effective role is
 * recomputed on every request and propagated to all admin guards through the
 * AsyncLocalStorage context in `adminKeyContext.ts`.
 *
 * Raw keys are returned exactly once (create / rotate); only the SHA-256 hash
 * and a short non-secret prefix are persisted.
 *
 * Routes (registered by `registerAdminApiKeysRoutes`):
 *   - GET    /api/admin/api-keys                  (apiKeys.view)
 *   - POST   /api/admin/api-keys                  (apiKeys.manage, + apiKeys.fullAccess for owner keys)
 *   - GET    /api/admin/api-keys/:id              (apiKeys.view)
 *   - PATCH  /api/admin/api-keys/:id              (apiKeys.manage, ownership-scoped)
 *   - DELETE /api/admin/api-keys/:id              (apiKeys.manage, ownership-scoped)
 *   - POST   /api/admin/api-keys/:id/rotate       (apiKeys.manage, ownership-scoped)
 *   - GET    /api/admin/api-keys/:id/usage?days=7 (apiKeys.view)
 */

import crypto from "node:crypto";
import { Hono } from "hono";
import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { getLiveAdminRole, requireAdminAccess } from "./adminAccess.js";
import { accountPendingDeletion, accountRestricted, readSessionAccount } from "./accountAccess.js";
import { hasPermission, recordAudit } from "./adminEcosystem.js";
import {
  ADMIN_KEY_ROLE_RANK,
  getAdminApiKeyContextForUid,
  lowerAdminKeyRole,
  normalizeAdminKeyRole,
  type AdminApiKeyContext,
  type AdminApiKeyRole,
} from "./adminKeyContext.js";
import { nowIso } from "../shared/common.js";

type AppContext = Context<{ Variables: AppVariables }>;

const ADMIN_KEY_PREFIX = "mz_adm_";
// "mz_adm_" (7) + 8 lowercase hex characters. Stored for listings only.
const ADMIN_KEY_PREFIX_LENGTH = 15;
const ADMIN_KEY_RE = /^mz_adm_[0-9a-f]{64}$/;
const MAX_EXPIRY_DAYS = 3650;
const DEFAULT_RATE_LIMIT_PER_MINUTE = 120;
const DEFAULT_RATE_LIMIT_PER_DAY = 10_000;
const ADMIN_KEY_ROLES = new Set<AdminApiKeyRole>(["owner", "admin", "manager", "viewer"]);
const USAGE_DAYS_OPTIONS = new Set([7, 30, 90]);

interface AdminApiKeyRow {
  id: string;
  name: string;
  key_prefix: string;
  role: string;
  full_access: number;
  owner_uid: string;
  created_by: string;
  is_active: number;
  revoked_at: string | null;
  revoked_by: string | null;
  expires_at: string | null;
  last_used_at: string | null;
  rate_limit_per_minute: number;
  rate_limit_per_day: number;
  created_at: string;
  updated_at: string;
}

const KEY_COLUMNS = [
  "id", "name", "key_prefix", "role", "full_access", "owner_uid", "created_by",
  "is_active", "revoked_at", "revoked_by", "expires_at", "last_used_at",
  "rate_limit_per_minute", "rate_limit_per_day", "created_at", "updated_at",
].join(", ");

function fail(c: AppContext, message: string, status = 400): Response {
  return err(message, status, c.req.header("origin"));
}

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function generateAdminKey(): { rawKey: string; keyHash: string; keyPrefix: string } {
  const rawKey = ADMIN_KEY_PREFIX + crypto.randomBytes(32).toString("hex");
  return { rawKey, keyHash: sha256Hex(rawKey), keyPrefix: rawKey.slice(0, ADMIN_KEY_PREFIX_LENGTH) };
}

/**
 * Collapse variable path segments so daily usage rows stay bounded:
 * UUIDs, long opaque ids and long numeric ids become `:id`.
 */
export function normalizeAdminApiUsagePath(pathname: string): string {
  const normalized = pathname
    .split("/")
    .map((segment) => {
      if (!segment) return segment;
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment)) return ":id";
      if (segment.length >= 24 && /^[A-Za-z0-9_-]+$/.test(segment)) return ":id";
      if (/^\d{8,}$/.test(segment)) return ":id";
      return segment;
    })
    .join("/");
  return normalized.slice(0, 200);
}

async function writeAdminKeyUsage(keyId: string, method: string, path: string, statusCode: number): Promise<void> {
  try {
    const db = getDB();
    const stamp = nowIso();
    const usageDate = stamp.slice(0, 10);
    const safeStatus = Number.isInteger(statusCode) && statusCode >= 100 && statusCode <= 599 ? statusCode : 200;
    await db.prepare(
      `INSERT INTO admin_api_key_usage_daily
         (key_id, usage_date, method, path, status_code, request_count, last_request_at)
       VALUES (?, ?, ?, ?, ?, 1, ?)
       ON CONFLICT(key_id, usage_date, method, path, status_code)
       DO UPDATE SET request_count = request_count + 1, last_request_at = excluded.last_request_at`,
    ).bind(keyId, usageDate, method, path, safeStatus, stamp).run();
    await db.prepare("UPDATE admin_api_keys SET last_used_at = ? WHERE id = ?").bind(stamp, keyId).run();
  } catch {
    // Usage telemetry must never break an API request.
  }
}

/** Record the finished request against the authenticating admin key. */
export async function recordAdminApiKeyRequest(c: AppContext, context: AdminApiKeyContext): Promise<void> {
  try {
    const status = c.res?.status ?? 200;
    await writeAdminKeyUsage(context.id, c.req.method.toUpperCase(), normalizeAdminApiUsagePath(c.req.path), status);
  } catch {
    // Never throw from requireUser's finally block.
  }
}

/**
 * Resolve an admin API key attempt for `requireUser`.
 *
 * Returns:
 *   - `null` when the request carries no admin key (session auth may proceed),
 *   - an `{ context, email }` object when the key authenticates,
 *   - a ready-to-send `Response` when a key attempt is malformed, unknown,
 *     revoked, expired, orphaned, or over its rate limit.
 */
export async function authenticateAdminApiKeyRequest(
  c: AppContext,
): Promise<{ context: AdminApiKeyContext; email?: string } | Response | null> {
  const authorization = c.req.header("authorization") || "";
  const bearer = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  const apiKeyHeader = c.req.header("x-api-key");

  let rawKey: string | null = null;
  if (bearer.startsWith(ADMIN_KEY_PREFIX)) {
    rawKey = bearer;
  } else if (apiKeyHeader !== undefined) {
    const trimmed = apiKeyHeader.trim();
    rawKey = trimmed.startsWith("Bearer ") ? trimmed.slice(7).trim() : trimmed;
  }
  if (rawKey === null) return null;
  if (!ADMIN_KEY_RE.test(rawKey)) return fail(c, "Invalid admin API key", 401);

  const db = getDB();
  const row = await db.prepare(
    `SELECT id, name, key_prefix, role, full_access, owner_uid, is_active, revoked_at, expires_at,
            rate_limit_per_minute, rate_limit_per_day
       FROM admin_api_keys WHERE key_hash = ?`,
  ).bind(sha256Hex(rawKey)).first<{
    id: string;
    name: string;
    key_prefix: string;
    role: string;
    full_access: number;
    owner_uid: string;
    is_active: number;
    revoked_at: string | null;
    expires_at: string | null;
    rate_limit_per_minute: number;
    rate_limit_per_day: number;
  }>();

  if (!row || Number(row.is_active) !== 1 || row.revoked_at) {
    return fail(c, "Invalid admin API key", 401);
  }
  if (row.expires_at) {
    const expiresMs = Date.parse(row.expires_at);
    if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
      return fail(c, "Admin API key has expired", 401);
    }
  }

  // The key only ever acts as its owner while that owner's account is active
  // (not suspended/banned/pending deletion) and still holds a live admin role.
  const ownerAccount = readSessionAccount(row.owner_uid);
  if (!ownerAccount || accountRestricted(ownerAccount) || accountPendingDeletion(ownerAccount)) {
    return fail(c, "Admin API key is no longer valid", 401);
  }
  const liveRoleRaw = await getLiveAdminRole(row.owner_uid);
  const liveRole = normalizeAdminKeyRole(liveRoleRaw);
  if (!liveRoleRaw || !liveRole) return fail(c, "Admin API key is no longer valid", 401);

  const fullAccess = Number(row.full_access) === 1;
  let declaredRole: AdminApiKeyRole;
  let effectiveRole: AdminApiKeyRole;
  if (fullAccess) {
    // Complete-access keys are only valid while their owner is a live owner.
    if (liveRole !== "owner") return fail(c, "Admin API key is no longer valid", 401);
    declaredRole = "owner";
    effectiveRole = "owner";
  } else {
    const storedRole = normalizeAdminKeyRole(row.role);
    if (!storedRole || storedRole === "owner") return fail(c, "Invalid admin API key", 401);
    declaredRole = storedRole;
    effectiveRole = lowerAdminKeyRole(liveRole, declaredRole);
  }

  const minuteLimit = Math.max(1, Number(row.rate_limit_per_minute) || DEFAULT_RATE_LIMIT_PER_MINUTE);
  const dayLimit = Math.max(1, Number(row.rate_limit_per_day) || DEFAULT_RATE_LIMIT_PER_DAY);
  // The trailing `:bucket` segment is deliberate: it keeps `checkRateLimit`'s
  // account usage mirror (`recordUserRateLimitUsage`) from treating the key id
  // as a member UID while still hashing the storage key.
  const minute = await checkRateLimit(db, `admin-key:min:${row.id}:bucket`, minuteLimit, 60_000, true);
  const day = await checkRateLimit(db, `admin-key:day:${row.id}:bucket`, dayLimit, 86_400_000, true);
  if (!minute.allowed || !day.allowed) {
    const blocked = !minute.allowed ? minute : day;
    const retryAfter = Math.max(1, Math.ceil((blocked.resetAt - Date.now()) / 1000));
    const res = json(c, { error: "Rate limit exceeded", retryAfter }, 429);
    res.headers.set("Retry-After", String(retryAfter));
    await writeAdminKeyUsage(row.id, c.req.method.toUpperCase(), normalizeAdminApiUsagePath(c.req.path), 429);
    return res;
  }

  let ownerEmail: string | undefined;
  try {
    const profile = await db.prepare("SELECT email FROM profiles WHERE uid = ?")
      .bind(row.owner_uid).first<{ email: string | null }>();
    ownerEmail = profile?.email || undefined;
  } catch {
    ownerEmail = undefined;
  }

  const context: AdminApiKeyContext = {
    id: row.id,
    ownerUid: row.owner_uid,
    ownerEmail,
    name: row.name,
    prefix: row.key_prefix,
    declaredRole,
    effectiveRole,
    fullAccess,
    rateLimitPerMinute: minuteLimit,
    rateLimitPerDay: dayLimit,
  };
  return { context, email: ownerEmail };
}

// ---------------------------------------------------------------------------
// Key management helpers
// ---------------------------------------------------------------------------

interface AdminCaller {
  uid: string;
  role: AdminApiKeyRole;
  isKeyCaller: boolean;
  keyPrefix?: string;
}

async function resolveCallerRole(uid: string): Promise<AdminApiKeyRole | null> {
  const keyContext = getAdminApiKeyContextForUid(uid);
  if (keyContext) return keyContext.effectiveRole;
  return normalizeAdminKeyRole(await getLiveAdminRole(uid));
}

async function requireAdminApiKeyPermission(
  c: AppContext,
  permission: "apiKeys.view" | "apiKeys.manage",
): Promise<AdminCaller | Response> {
  const admin = await requireAdminAccess(c);
  if (!admin) return fail(c, "Admin access required", 403);
  const allowed = await hasPermission(getDB(), admin.role, permission);
  if (!allowed) return fail(c, "Insufficient permissions", 403);
  const keyContext = getAdminApiKeyContextForUid(admin.uid);
  const role = await resolveCallerRole(admin.uid);
  if (!role) return fail(c, "Admin access required", 403);
  return {
    uid: admin.uid,
    role,
    isKeyCaller: Boolean(keyContext),
    keyPrefix: keyContext?.prefix,
  };
}

function canManageTarget(caller: AdminCaller, row: AdminApiKeyRow): boolean {
  return caller.role === "owner" || row.owner_uid === caller.uid;
}

async function auditKeyAction(
  caller: AdminCaller,
  action: string,
  targetId: string,
  extra: Record<string, unknown>,
): Promise<void> {
  const json = JSON.stringify(extra);
  const detail = (caller.isKeyCaller && caller.keyPrefix ? `${json} via key ${caller.keyPrefix}` : json).slice(0, 2000);
  await recordAudit(getDB(), {
    actorUid: caller.uid,
    actorRole: caller.role,
    action,
    targetType: "admin_api_key",
    targetId,
    detail,
  });
}

function serializeKey(row: AdminApiKeyRow) {
  const revoked = Number(row.is_active) !== 1 || Boolean(row.revoked_at);
  const expiresMs = row.expires_at ? Date.parse(row.expires_at) : NaN;
  const isExpired = Boolean(row.expires_at) && (!Number.isFinite(expiresMs) || expiresMs <= Date.now());
  return {
    id: row.id,
    name: row.name,
    prefix: row.key_prefix,
    role: row.role,
    fullAccess: Number(row.full_access) === 1,
    ownerUid: row.owner_uid,
    createdBy: row.created_by,
    isActive: !revoked && !isExpired,
    revokedAt: row.revoked_at,
    revokedBy: row.revoked_by,
    expiresAt: row.expires_at,
    lastUsedAt: row.last_used_at,
    rateLimitPerMinute: Number(row.rate_limit_per_minute),
    rateLimitPerDay: Number(row.rate_limit_per_day),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    status: revoked ? "revoked" : isExpired ? "expired" : "active",
    isExpired,
  };
}

async function fetchKeyRow(id: string): Promise<AdminApiKeyRow | null> {
  if (!id) return null;
  return getDB().prepare(`SELECT ${KEY_COLUMNS} FROM admin_api_keys WHERE id = ?`)
    .bind(id).first<AdminApiKeyRow>();
}

function parseName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name.length >= 3 && name.length <= 100 ? name : null;
}

function parseExpiresAt(value: unknown): { ok: true; value: string | null } | { ok: false } {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > MAX_EXPIRY_DAYS) {
    return { ok: false };
  }
  return { ok: true, value: new Date(Date.now() + value * 86_400_000).toISOString() };
}

function parseLimit(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 1_000_000) return null;
  return value;
}

function resolveKeyCapability(
  roleInput: unknown,
  fullAccessInput: unknown,
  current?: { role: string; fullAccess: boolean },
): { ok: true; role: AdminApiKeyRole; fullAccess: boolean } | { ok: false; error: string } {
  let fullAccess = current?.fullAccess ?? false;
  if (fullAccessInput !== undefined) {
    if (typeof fullAccessInput !== "boolean") {
      return { ok: false, error: "fullAccess must be a boolean" };
    }
    fullAccess = fullAccessInput;
  }
  let role: AdminApiKeyRole;
  if (roleInput !== undefined) {
    if (typeof roleInput !== "string" || !ADMIN_KEY_ROLES.has(roleInput as AdminApiKeyRole)) {
      return { ok: false, error: "role must be one of owner, admin, manager, viewer" };
    }
    role = roleInput as AdminApiKeyRole;
  } else if (current) {
    const stored = current.role as AdminApiKeyRole;
    role = ADMIN_KEY_ROLES.has(stored) ? stored : "viewer";
  } else {
    role = fullAccess ? "owner" : "viewer";
  }
  if (fullAccess) return { ok: true, role: "owner", fullAccess: true };
  if (role === "owner") return { ok: false, error: "role owner requires fullAccess=true" };
  return { ok: true, role, fullAccess: false };
}

async function checkCanAssignCapability(
  c: AppContext,
  caller: AdminCaller,
  capability: { role: AdminApiKeyRole; fullAccess: boolean },
): Promise<Response | null> {
  if (ADMIN_KEY_ROLE_RANK[capability.role] > ADMIN_KEY_ROLE_RANK[caller.role]) {
    return fail(c, "Cannot grant a role higher than your own", 403);
  }
  if (capability.fullAccess || capability.role === "owner") {
    if (caller.role !== "owner") {
      return fail(c, "Only an owner can manage complete-access keys", 403);
    }
    const liveRole = normalizeAdminKeyRole(await getLiveAdminRole(caller.uid));
    if (liveRole !== "owner") {
      return fail(c, "Only a live owner can manage complete-access keys", 403);
    }
    const allowed = await hasPermission(getDB(), caller.role, "apiKeys.fullAccess");
    if (!allowed) {
      return fail(c, "Missing apiKeys.fullAccess permission", 403);
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

export async function handleListAdminApiKeys(c: AppContext): Promise<Response> {
  const caller = await requireAdminApiKeyPermission(c, "apiKeys.view");
  if (caller instanceof Response) return caller;
  const { results } = await getDB()
    .prepare(`SELECT ${KEY_COLUMNS} FROM admin_api_keys ORDER BY created_at DESC, id ASC`)
    .all<AdminApiKeyRow>();
  return json(c, { keys: (results || []).map(serializeKey) });
}

export async function handleGetAdminApiKey(c: AppContext): Promise<Response> {
  const caller = await requireAdminApiKeyPermission(c, "apiKeys.view");
  if (caller instanceof Response) return caller;
  const row = await fetchKeyRow(c.req.param("id") || "");
  if (!row) return fail(c, "API key not found", 404);
  return json(c, { key: serializeKey(row) });
}

export async function handleCreateAdminApiKey(c: AppContext): Promise<Response> {
  const caller = await requireAdminApiKeyPermission(c, "apiKeys.manage");
  if (caller instanceof Response) return caller;

  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return fail(c, "Invalid JSON body", 400);
  }
  const name = parseName(body.name);
  if (!name) return fail(c, "name must be between 3 and 100 characters", 400);

  const capability = resolveKeyCapability(body.role, body.fullAccess);
  if (!capability.ok) return fail(c, (capability as { error?: string }).error || "Invalid key capability", 400);
  const denied = await checkCanAssignCapability(c, caller, capability as { role: AdminApiKeyRole; fullAccess: boolean });
  if (denied) return denied;

  const expiry = parseExpiresAt(body.expiresInDays);
  if (!expiry.ok) return fail(c, "expiresInDays must be an integer between 1 and 3650, or null", 400);

  let rateLimitPerMinute = DEFAULT_RATE_LIMIT_PER_MINUTE;
  if (body.rateLimitPerMinute !== undefined) {
    const parsed = parseLimit(body.rateLimitPerMinute);
    if (parsed === null) return fail(c, "rateLimitPerMinute must be an integer between 1 and 1000000", 400);
    rateLimitPerMinute = parsed;
  }
  let rateLimitPerDay = DEFAULT_RATE_LIMIT_PER_DAY;
  if (body.rateLimitPerDay !== undefined) {
    const parsed = parseLimit(body.rateLimitPerDay);
    if (parsed === null) return fail(c, "rateLimitPerDay must be an integer between 1 and 1000000", 400);
    rateLimitPerDay = parsed;
  }

  const db = getDB();
  const id = crypto.randomUUID();
  const { rawKey, keyHash, keyPrefix } = generateAdminKey();
  const stamp = nowIso();
  await db.prepare(
    `INSERT INTO admin_api_keys
       (id, name, key_hash, key_prefix, role, full_access, owner_uid, created_by, is_active,
        expires_at, rate_limit_per_minute, rate_limit_per_day, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
  ).bind(
    id, name, keyHash, keyPrefix, capability.role, capability.fullAccess ? 1 : 0,
    caller.uid, caller.uid, expiry.value, rateLimitPerMinute, rateLimitPerDay, stamp, stamp,
  ).run();

  const row = await fetchKeyRow(id);
  if (!row) return fail(c, "Failed to create API key", 500);
  await auditKeyAction(caller, "api_key.create", id, {
    name,
    role: capability.role,
    fullAccess: capability.fullAccess,
    expiresAt: expiry.value,
  });
  return json(c, { key: serializeKey(row), rawKey }, 201);
}

export async function handleUpdateAdminApiKey(c: AppContext): Promise<Response> {
  const caller = await requireAdminApiKeyPermission(c, "apiKeys.manage");
  if (caller instanceof Response) return caller;

  const id = c.req.param("id") || "";
  const row = await fetchKeyRow(id);
  if (!row) return fail(c, "API key not found", 404);
  if (Number(row.is_active) !== 1 || row.revoked_at) return fail(c, "API key has been revoked", 409);
  if (!canManageTarget(caller, row)) return fail(c, "You can only manage your own API keys", 403);

  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return fail(c, "Invalid JSON body", 400);
  }

  const updates: string[] = [];
  const params: unknown[] = [];
  const changes: Record<string, unknown> = {};

  let nextRole = row.role as AdminApiKeyRole;
  let nextFullAccess = Number(row.full_access) === 1;
  let capabilityChecked = false;
  if (body.role !== undefined || body.fullAccess !== undefined) {
    const capability = resolveKeyCapability(body.role, body.fullAccess, {
      role: row.role,
      fullAccess: nextFullAccess,
    });
    if (!capability.ok) return fail(c, (capability as { error?: string }).error || "Invalid key capability", 400);
    // Every role/fullAccess change goes through the same ceiling as creation:
    // a caller can never assign a declared role above their effective role, and
    // complete access stays live-owner + apiKeys.fullAccess only.
    const deniedAssign = await checkCanAssignCapability(c, caller, capability as { role: AdminApiKeyRole; fullAccess: boolean });
    if (deniedAssign) return deniedAssign;
    capabilityChecked = true;
    nextRole = capability.role;
    nextFullAccess = capability.fullAccess;
  }
  if (!capabilityChecked && (nextFullAccess || nextRole === "owner")) {
    const denied = await checkCanAssignCapability(c, caller, { role: nextRole, fullAccess: nextFullAccess });
    if (denied) return denied;
  }
  if (nextRole !== row.role) {
    updates.push("role = ?");
    params.push(nextRole);
    changes.role = nextRole;
  }
  if (nextFullAccess !== (Number(row.full_access) === 1)) {
    updates.push("full_access = ?");
    params.push(nextFullAccess ? 1 : 0);
    changes.fullAccess = nextFullAccess;
  }

  if (body.name !== undefined) {
    const name = parseName(body.name);
    if (!name) return fail(c, "name must be between 3 and 100 characters", 400);
    if (name !== row.name) {
      updates.push("name = ?");
      params.push(name);
      changes.name = name;
    }
  }

  if ("expiresInDays" in body) {
    const expiry = parseExpiresAt(body.expiresInDays);
    if (!expiry.ok) return fail(c, "expiresInDays must be an integer between 1 and 3650, or null", 400);
    if (expiry.value !== row.expires_at) {
      updates.push("expires_at = ?");
      params.push(expiry.value);
      changes.expiresAt = expiry.value;
    }
  }

  if (body.rateLimitPerMinute !== undefined) {
    const parsed = parseLimit(body.rateLimitPerMinute);
    if (parsed === null) return fail(c, "rateLimitPerMinute must be an integer between 1 and 1000000", 400);
    if (parsed !== Number(row.rate_limit_per_minute)) {
      updates.push("rate_limit_per_minute = ?");
      params.push(parsed);
      changes.rateLimitPerMinute = parsed;
    }
  }
  if (body.rateLimitPerDay !== undefined) {
    const parsed = parseLimit(body.rateLimitPerDay);
    if (parsed === null) return fail(c, "rateLimitPerDay must be an integer between 1 and 1000000", 400);
    if (parsed !== Number(row.rate_limit_per_day)) {
      updates.push("rate_limit_per_day = ?");
      params.push(parsed);
      changes.rateLimitPerDay = parsed;
    }
  }

  if (!updates.length) {
    return json(c, { key: serializeKey(row) });
  }

  const stamp = nowIso();
  updates.push("updated_at = ?");
  params.push(stamp, id);
  await getDB().prepare(`UPDATE admin_api_keys SET ${updates.join(", ")} WHERE id = ?`)
    .bind(...params).run();
  const updated = await fetchKeyRow(id);
  if (!updated) return fail(c, "API key not found", 404);
  await auditKeyAction(caller, "api_key.update", id, {
    name: updated.name,
    role: updated.role,
    fullAccess: Number(updated.full_access) === 1,
    expiresAt: updated.expires_at,
    changes,
  });
  return json(c, { key: serializeKey(updated) });
}

export async function handleDeleteAdminApiKey(c: AppContext): Promise<Response> {
  const caller = await requireAdminApiKeyPermission(c, "apiKeys.manage");
  if (caller instanceof Response) return caller;

  const id = c.req.param("id") || "";
  const row = await fetchKeyRow(id);
  if (!row) return fail(c, "API key not found", 404);
  if (!canManageTarget(caller, row)) return fail(c, "You can only manage your own API keys", 403);
  if (Number(row.is_active) !== 1 || row.revoked_at) {
    return json(c, { key: serializeKey(row) });
  }

  const stamp = nowIso();
  await getDB().prepare(
    "UPDATE admin_api_keys SET is_active = 0, revoked_at = ?, revoked_by = ?, updated_at = ? WHERE id = ?",
  ).bind(stamp, caller.uid, stamp, id).run();
  const updated = await fetchKeyRow(id);
  if (!updated) return fail(c, "API key not found", 404);
  await auditKeyAction(caller, "api_key.revoke", id, {
    name: row.name,
    role: row.role,
    fullAccess: Number(row.full_access) === 1,
    expiresAt: row.expires_at,
  });
  return json(c, { key: serializeKey(updated) });
}

export async function handleRotateAdminApiKey(c: AppContext): Promise<Response> {
  const caller = await requireAdminApiKeyPermission(c, "apiKeys.manage");
  if (caller instanceof Response) return caller;

  const id = c.req.param("id") || "";
  const row = await fetchKeyRow(id);
  if (!row) return fail(c, "API key not found", 404);
  if (Number(row.is_active) !== 1 || row.revoked_at) return fail(c, "Cannot rotate a revoked API key", 409);
  if (!canManageTarget(caller, row)) return fail(c, "You can only manage your own API keys", 403);
  if (Number(row.full_access) === 1) {
    const denied = await checkCanAssignCapability(c, caller, { role: "owner", fullAccess: true });
    if (denied) return denied;
  }

  const { rawKey, keyHash, keyPrefix } = generateAdminKey();
  const stamp = nowIso();
  await getDB().prepare(
    "UPDATE admin_api_keys SET key_hash = ?, key_prefix = ?, updated_at = ? WHERE id = ?",
  ).bind(keyHash, keyPrefix, stamp, id).run();
  const updated = await fetchKeyRow(id);
  if (!updated) return fail(c, "API key not found", 404);
  await auditKeyAction(caller, "api_key.rotate", id, {
    name: row.name,
    role: row.role,
    fullAccess: Number(row.full_access) === 1,
    expiresAt: row.expires_at,
    rotatedFrom: row.key_prefix,
  });
  return json(c, { key: serializeKey(updated), rawKey });
}

export async function handleGetAdminApiKeyUsage(c: AppContext): Promise<Response> {
  const caller = await requireAdminApiKeyPermission(c, "apiKeys.view");
  if (caller instanceof Response) return caller;

  const id = c.req.param("id") || "";
  const row = await fetchKeyRow(id);
  if (!row) return fail(c, "API key not found", 404);

  let days = 7;
  const daysRaw = c.req.query("days");
  if (daysRaw !== undefined && daysRaw !== "") {
    const parsed = Number(daysRaw);
    if (!Number.isInteger(parsed) || !USAGE_DAYS_OPTIONS.has(parsed)) {
      return fail(c, "days must be one of 7, 30, 90", 400);
    }
    days = parsed;
  }
  const toDate = nowIso().slice(0, 10);
  const fromDate = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

  const { results } = await getDB().prepare(
    `SELECT usage_date, method, path, status_code, request_count, last_request_at
       FROM admin_api_key_usage_daily
      WHERE key_id = ? AND usage_date >= ?
      ORDER BY usage_date DESC, request_count DESC
      LIMIT 5000`,
  ).bind(id, fromDate).all<{
    usage_date: string;
    method: string;
    path: string;
    status_code: number;
    request_count: number;
    last_request_at: string;
  }>();

  const usage = (results || []).map((entry) => ({
    date: entry.usage_date,
    method: entry.method,
    path: entry.path,
    statusCode: Number(entry.status_code),
    requestCount: Number(entry.request_count),
    lastRequestAt: entry.last_request_at,
  }));
  const totals = usage.reduce(
    (acc, entry) => {
      acc.requests += entry.requestCount;
      if (entry.statusCode >= 400) acc.errors += entry.requestCount;
      return acc;
    },
    { requests: 0, errors: 0 },
  );

  return json(c, { keyId: id, days, fromDate, toDate, totals, usage });
}

export function registerAdminApiKeysRoutes(app: Hono<{ Variables: AppVariables }>): void {
  app.get("/api/admin/api-keys", handleListAdminApiKeys);
  app.post("/api/admin/api-keys", handleCreateAdminApiKey);
  app.get("/api/admin/api-keys/:id/usage", handleGetAdminApiKeyUsage);
  app.post("/api/admin/api-keys/:id/rotate", handleRotateAdminApiKey);
  app.get("/api/admin/api-keys/:id", handleGetAdminApiKey);
  app.patch("/api/admin/api-keys/:id", handleUpdateAdminApiKey);
  app.delete("/api/admin/api-keys/:id", handleDeleteAdminApiKey);
}
