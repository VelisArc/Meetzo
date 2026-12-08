/**
 * Admin Access Control Module
 * 
 * Provides role-based access control for admin endpoints in the Meetzo ecosystem.
 */

import type { Context } from "hono";
import { getDB } from "./env.js";
import type { AppVariables } from "./env.js";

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
    "users.read",
    "users.write",
    "matches.read",
    "messages.read",
    "analytics.read",
    "audit.read",
    "moderation.warn",
  ],
  moderator: [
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
 * Get the current user's admin role from session or database
 */
export async function getAdminRole(uid: string): Promise<AdminRole | null> {
  const db = getDB();
  
  // Check admin_roles table first
  const roleRow = await db.prepare("SELECT role FROM admin_roles WHERE uid = ?")
    .bind(uid).first<{ role: string }>();
  
  if (roleRow) {
    const role = roleRow.role as AdminRole;
    if (Object.keys(ROLE_HIERARCHY).includes(role)) {
      return role;
    }
  }
  
  // Check owner UIDS
  const owners = new Set((process.env.ADMIN_UIDS || "").split(",").map((s) => s.trim()).filter(Boolean));
  if (owners.has(uid)) return "owner";

  return null;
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
