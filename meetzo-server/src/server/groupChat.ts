/**
 * Group Chats — collaboration & presence compatibility layer.
 *
 * The full group-chat system (messages, polls, roles, bans, media, reports,
 * calls, invites) lives in `groupChats.ts` and is registered by
 * `registerGroupChatRoutes`. This module used to also own the group-chat CRUD
 * routes, which meant two different implementations raced for the same paths and
 * the richer one never ran. Only the collaboration-session and presence routes
 * that have no equivalent in the full module remain here.
 */

import crypto from "node:crypto";
import { Context } from "hono";
import { getDB, err, json } from "./env.js";
import { nowIso } from "../shared/common.js";

const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function requireAuth(c: Context): string | null {
  const user = (c.get as unknown as (key: string) => { uid?: string } | undefined)("user");
  if (!user?.uid) return null;
  return user.uid;
}

/** A caller may only read or write collaboration state for groups they belong to. */
async function isGroupMember(groupId: string, uid: string): Promise<boolean> {
  if (!UUID_RE.test(groupId)) return false;
  const row = await getDB()
    .prepare(
      `SELECT 1 AS ok FROM group_chat_members
       WHERE group_chat_id = ? AND uid = ? AND status = 'active'
       LIMIT 1`,
    )
    .bind(groupId, uid)
    .first<{ ok: number }>();
  return Boolean(row?.ok);
}

export function registerGroupCollaborationRoutes(app: {
  get: (path: string, handler: (c: Context) => Promise<Response>) => void;
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // Real-time collaboration session started from inside a group chat.
  app.post("/api/group-chats/:id/collab", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    if (!(await isGroupMember(id, uid))) {
      return err("Group chat not found", 404, c.req.header("origin"));
    }

    const body = await c.req.json().catch(() => ({}));
    const collabType = typeof body?.collab_type === "string" ? body.collab_type : "";
    if (!["whiteboard", "documents", "drawing", "planning"].includes(collabType)) {
      return err("A valid collab_type is required", 400, c.req.header("origin"));
    }

    const now = nowIso();
    const sessionId = crypto.randomUUID();
    await getDB()
      .prepare(
        `INSERT INTO realtime_collab_sessions (id, group_id, uid, collab_type, status, data, started_at)
         VALUES (?, ?, ?, ?, 'active', '{}', ?)`,
      )
      .bind(sessionId, id, uid, collabType, now)
      .run();
    return json({ id: sessionId, group_id: id, collab_type: collabType, status: "active", started_at: now }, 201, c.req.header("origin"));
  });

  app.get("/api/group-chats/:id/collab", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    if (!(await isGroupMember(id, uid))) {
      return err("Group chat not found", 404, c.req.header("origin"));
    }
    const rows = await getDB()
      .prepare(`SELECT * FROM realtime_collab_sessions WHERE group_id = ? AND status = 'active' ORDER BY started_at DESC`)
      .bind(id)
      .all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // Presence: the shared directory of members currently online.
  app.get("/api/presence", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB()
      .prepare(`SELECT uid, status, last_seen, current_activity, current_group_id, updated_at FROM user_presence WHERE status != 'offline' ORDER BY last_seen DESC LIMIT 500`)
      .bind()
      .all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.post("/api/presence", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const allowedStatuses = ["online", "away", "busy", "offline"];
    const status = allowedStatuses.includes(body?.status) ? body.status : "online";
    const currentActivity = typeof body?.current_activity === "string" ? body.current_activity.slice(0, 200) : null;
    const currentGroupId = typeof body?.current_group_id === "string" && UUID_RE.test(body.current_group_id)
      ? body.current_group_id
      : null;
    const now = nowIso();
    await getDB()
      .prepare(
        `INSERT INTO user_presence (uid, status, last_seen, current_activity, current_group_id, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(uid) DO UPDATE SET
           status = excluded.status,
           last_seen = excluded.last_seen,
           current_activity = excluded.current_activity,
           current_group_id = excluded.current_group_id,
           updated_at = excluded.updated_at`,
      )
      .bind(uid, status, now, currentActivity, currentGroupId, now)
      .run();
    return json({ uid, status, updated_at: now }, 200, c.req.header("origin"));
  });
}
