/**
 * Admin Access Control Module
 * 
 * Provides role-based access control for admin endpoints in the Meetzo ecosystem.
 */

import type { Context } from "hono";
import { getDB } from "./env.js";
import type { AppVariables } from "./env.js";
import { getAdminApiKeyContextForUid } from "./adminKeyContext.js";

type AppContext = Context<{ Variables: AppVariables }>;

type AdminRole = "owner" | "admin" | "manager" | "moderator" | "viewer";

interface AdminSession {
  uid: string;
  role: AdminRole;
  permissions: string[];
  expiresAt?: string;
}

const ROLE_HIERARCHY: Record<AdminRole, number> = {
  owner: 5,
  admin: 4,
  manager: 3,
  moderator: 2,
  viewer: 1,
};

const ROLE_PERMISSIONS: Record<AdminRole, string[]> = {
  owner: [
    "privacy.read", "safety.read", "economy.read",
    "users.read",
    "users.write",
    "users.delete",
    "matches.read",
    "matches.write",
    "messages.read",
    "messages.delete",
    "billing.read",
    "billing.write",
    "billing.refund",
    "analytics.read",
    "analytics.write",
    "settings.read",
    "settings.write",
    "audit.read",
    "audit.write",
    "moderation.ban",
    "moderation.suspend",
    "moderation.warn",
  ],
  admin: [
    "privacy.read", "safety.read", "economy.read",
    "users.read",
    "users.write",
    "matches.read",
    "matches.write",
    "messages.read",
    "messages.delete",
    "billing.read",
    "billing.write",
    "billing.refund",
    "analytics.read",
    "analytics.write",
    "settings.read",
    "settings.write",
    "audit.read",
    "moderation.ban",
    "moderation.suspend",
    "moderation.warn",
  ],
  manager: [
    "safety.read",
    "users.read",
    "users.write",
    "matches.read",
    "messages.read",
    "analytics.read",
    "audit.read",
    "moderation.warn",
  ],
  moderator: [
    "safety.read",
    "users.read",
    "matches.read",
    "messages.read",
    "audit.read",
    "moderation.warn",
  ],
  viewer: [
    "users.read",
    "matches.read",
    "messages.read",
    "analytics.read",
    "audit.read",
  ],
};

/**
 * Uids configured through ADMIN_UIDS (or the public mirror) are console owners.
 * Read on each call so tests and rotated deployments do not pin stale env.
 */
export function configuredOwnerUids(): Set<string> {
  return new Set(
    (process.env.ADMIN_UIDS || process.env.NEXT_PUBLIC_ADMIN_UIDS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

/**
 * The account's live admin role: env-configured owners first, then the
 * `admin_roles` grant table. Returns null when the account holds no role.
 */
export async function getLiveAdminRole(uid: string): Promise<AdminRole | null> {
  if (configuredOwnerUids().has(uid)) return "owner";

  const db = getDB();
  const roleRow = await db.prepare("SELECT role FROM admin_roles WHERE uid = ?")
    .bind(uid).first<{ role: string }>();
  if (roleRow && Object.prototype.hasOwnProperty.call(ROLE_HIERARCHY, roleRow.role)) {
    return roleRow.role as AdminRole;
  }
  return null;
}

/**
 * Get the current user's effective admin role for this request.
 *
 * Requests authenticated by an admin API key run inside the key's
 * AsyncLocalStorage context, which caps the role to the key's effective role
 * (min of the owner's live role and the key's declared role). Every other
 * caller resolves the account's live role.
 */
export async function getAdminRole(uid: string): Promise<AdminRole | null> {
  const keyContext = getAdminApiKeyContextForUid(uid);
  if (keyContext) return keyContext.effectiveRole;
  return getLiveAdminRole(uid);
}

/**
 * Boolean convenience wrapper for the admin-role check. Several platform
 * modules used to treat a rate-limit result as "is admin"; this is the real
 * check they should call.
 */
export async function isAdminUser(uid: string): Promise<boolean> {
  return (await getAdminRole(uid)) !== null;
}

/**
 * Check if user has a specific permission
 */
export async function hasPermission(uid: string, permission: string): Promise<boolean> {
  const role = await getAdminRole(uid);
  if (!role) return false;
  
  const permissions = ROLE_PERMISSIONS[role] || [];
  return permissions.includes(permission);
}

/**
 * Check if user has minimum required role
 */
export async function hasRole(uid: string, minRole: AdminRole): Promise<boolean> {
  const role = await getAdminRole(uid);
  if (!role) return false;
  
  return ROLE_HIERARCHY[role] >= ROLE_HIERARCHY[minRole];
}

/**
 * Require admin authentication for an endpoint
 */
export async function requireAdminAccess(c: AppContext, minRole: AdminRole = "viewer"): Promise<{ uid: string; role: AdminRole; permissions: string[] } | null> {
  const user = c.get("user");
  if (!user) return null;
  
  const role = await getAdminRole(user.uid);
  if (!role || ROLE_HIERARCHY[role] < ROLE_HIERARCHY[minRole]) return null;
  
  return {
    uid: user.uid,
    role,
    permissions: ROLE_PERMISSIONS[role] || [],
  };
}

/**
 * Require a specific permission for an endpoint
 */
export async function requirePermission(c: AppContext, permission: string): Promise<{ uid: string; role: AdminRole } | null> {
  const admin = await requireAdminAccess(c);
  if (!admin) return null;
  
  if (!admin.permissions.includes(permission)) return null;
  
  return { uid: admin.uid, role: admin.role };
}

/**
 * Require a minimum role for an endpoint
 */
export async function requireRole(c: AppContext, minRole: AdminRole): Promise<{ uid: string; role: AdminRole } | null> {
  const admin = await requireAdminAccess(c);
  if (!admin) return null;
  
  if (ROLE_HIERARCHY[admin.role] < ROLE_HIERARCHY[minRole]) return null;
  
  return { uid: admin.uid, role: admin.role };
}

/**
 * Assign a role to a user
 */
export async function assignRole(uid: string, role: AdminRole, assignedBy: string): Promise<boolean> {
  const db = getDB();
  const timestamp = new Date().toISOString();
  
  await db.prepare(`
    INSERT INTO admin_roles (uid, role, granted_by, granted_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      role = excluded.role,
      granted_by = excluded.granted_by,
      granted_at = excluded.granted_at,
      updated_at = excluded.updated_at
  `).bind(uid, role, assignedBy, timestamp, timestamp).run();
  
  // Log the assignment
  await db.prepare(`
    INSERT INTO admin_audit_log (actor_uid, actor_role, action, target_type, target_id, detail, created_at)
    VALUES (?, 'owner', 'role_assigned', 'user', ?, ?, ?)
  `).bind(assignedBy, uid, `role=${role}`, timestamp).run();
  
  return true;
}

/**
 * Remove a role from a user
 */
export async function removeRole(uid: string, assignedBy: string): Promise<boolean> {
  const db = getDB();
  const timestamp = new Date().toISOString();
  
  await db.prepare(`
    DELETE FROM admin_roles WHERE uid = ?
  `).bind(uid).run();
  
  // Log the removal
  await db.prepare(`
    INSERT INTO admin_audit_log (actor_uid, actor_role, action, target_type, target_id, detail, created_at)
    VALUES (?, 'owner', 'role_removed', 'user', ?, ?, ?)
  `).bind(assignedBy, uid, "role=removed", timestamp).run();
  
  return true;
}

/**
 * List all admin users with their roles
 */
export async function listAdminUsers(): Promise<Array<{
  uid: string;
  full_name: string | null;
  email: string | null;
  role: AdminRole;
  assigned_at: string;
  updated_at: string;
}>> {
  const db = getDB();
  
  const rows = await db.prepare(`
    SELECT ar.uid, ar.role, ar.granted_at as assigned_at, ar.updated_at,
           p.full_name, p.email
    FROM admin_roles ar
    LEFT JOIN profiles p ON p.uid = ar.uid
    ORDER BY ar.updated_at DESC
  `).all<{
    uid: string;
    full_name: string | null;
    email: string | null;
    role: string;
    assigned_at: string;
    updated_at: string;
  }>();
  
  return (rows.results || []).map((row) => ({
    uid: row.uid,
    full_name: row.full_name,
    email: row.email,
    role: row.role as AdminRole,
    assigned_at: row.assigned_at,
    updated_at: row.updated_at,
  }));
}

// Export type for use in other modules
export type { AdminRole, AdminSession };
