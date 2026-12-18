/**
 * Request-scoped context for authenticated admin API keys (`mz_adm_...`).
 *
 * `requireUser` authenticates the key, binds it to the owner's identity and
 * runs the rest of the middleware chain inside `runWithAdminApiKey`. Guards
 * that only receive a UID (legacy RBAC in `adminAccess.ts`, `isAdminUser`
 * callers across feature modules) consult this store so they see the key's
 * EFFECTIVE role (min of the owner's live admin role and the key's declared
 * role) instead of the owner's raw role.
 *
 * Kept dependency-free so every guard module can import it without cycles.
 */

import { AsyncLocalStorage } from "node:async_hooks";

export type AdminApiKeyRole = "owner" | "admin" | "manager" | "viewer";

export interface AdminApiKeyContext {
  /** `admin_api_keys.id` */
  id: string;
  /** Admin identity this key acts as. */
  ownerUid: string;
  /** Best-effort owner email for `c.get("user")`. */
  ownerEmail?: string;
  /** Key display name. */
  name: string;
  /** Short non-secret prefix (e.g. `mz_adm_1a2b3c4d5`). */
  prefix: string;
  /** Role cap stored on the key. */
  declaredRole: AdminApiKeyRole;
  /** Effective role computed against the owner's live admin role for this request. */
  effectiveRole: AdminApiKeyRole;
  /** Owner-level complete-access key; only valid while its owner is a live owner. */
  fullAccess: boolean;
  rateLimitPerMinute: number;
  rateLimitPerDay: number;
}

interface AdminApiKeyStore {
  key: AdminApiKeyContext;
}

const storage = new AsyncLocalStorage<AdminApiKeyStore>();

/** Run a callback with the admin-key context visible to all async descendants. */
export function runWithAdminApiKey<T>(key: AdminApiKeyContext, fn: () => T): T {
  return storage.run({ key }, fn);
}

/** The admin key authenticating the current async call chain, if any. */
export function getAdminApiKeyContext(): AdminApiKeyContext | null {
  return storage.getStore()?.key ?? null;
}

/** The admin key context only when it acts for `uid`. */
export function getAdminApiKeyContextForUid(uid: string): AdminApiKeyContext | null {
  const key = storage.getStore()?.key ?? null;
  return key && key.ownerUid === uid ? key : null;
}

export const ADMIN_KEY_ROLE_RANK: Record<AdminApiKeyRole, number> = {
  owner: 4,
  admin: 3,
  manager: 2,
  viewer: 1,
};

/**
 * Normalize a raw admin role for API-key authorization. Unknown values are
 * rejected; legacy `moderator` is mapped conservatively to `viewer` so a key
 * never receives more than a read-only staff member would.
 */
export function normalizeAdminKeyRole(raw: string | null | undefined): AdminApiKeyRole | null {
  if (raw === "owner" || raw === "admin" || raw === "manager" || raw === "viewer") return raw;
  if (raw === "moderator") return "viewer";
  return null;
}

/** Return the lower of two canonical admin roles. */
export function lowerAdminKeyRole(a: AdminApiKeyRole, b: AdminApiKeyRole): AdminApiKeyRole {
  return ADMIN_KEY_ROLE_RANK[a] <= ADMIN_KEY_ROLE_RANK[b] ? a : b;
}
