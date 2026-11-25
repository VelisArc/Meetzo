import type { Context } from "hono";
import { getDB, type AppVariables } from "./env.js";

export type AdminRole = "owner" | "admin" | "manager" | "viewer";
type AdminContext = Context<{ Variables: AppVariables }>;

const ROLE_RANK: Record<AdminRole, number> = {
  viewer: 1,
  manager: 2,
  admin: 3,
  owner: 4,
};

/** Resolve console access centrally so feature modules cannot silently treat viewers as writers. */
export async function requireAdminAccess(
  c: AdminContext,
  minimumRole?: Exclude<AdminRole, "owner">,
): Promise<{ uid: string; role: AdminRole } | null> {
  const auth = c.get("user");
  if (!auth) return null;

  const ownerUids = new Set(
    (process.env.ADMIN_UIDS || "")
      .split(",")
      .map((uid) => uid.trim())
      .filter(Boolean),
  );
  let role: AdminRole | null = ownerUids.has(auth.uid) ? "owner" : null;

  if (!role) {
    const row = await getDB()
      .prepare("SELECT role FROM admin_roles WHERE uid = ?")
      .bind(auth.uid)
      .first<{ role: string }>();
    if (row?.role === "admin" || row?.role === "manager" || row?.role === "viewer") {
      role = row.role;
    }
  }

  if (!role) return null;

  const methodIsReadOnly = c.req.method === "GET" || c.req.method === "HEAD";
  const required: AdminRole = role === "owner"
    ? "owner"
    : minimumRole ?? (methodIsReadOnly ? "viewer" : "admin");
  if (ROLE_RANK[role] < ROLE_RANK[required]) return null;

  return { uid: auth.uid, role };
}
