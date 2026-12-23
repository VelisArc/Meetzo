// Group Chats System
// Complete group chat implementation with messages, members, admin controls, media, calls, polls

import crypto from "node:crypto";
import type { Context } from "hono";
import type { Hono } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { createNotification } from "./notifications.js";
import { emitWebhookEvent } from "./webhookDeliveries.js";
import { recordGamificationActivity } from "./gamification.js";
import { dispatchOrQueuePushNotification } from "./pushDispatch.js";
import { config } from "../config.js";

type AppContext = Context<{ Variables: AppVariables }>;
const user = (c: AppContext) => c.get("user") || null;
/** Local response helper: the shared `json` takes (data, status), not the context. */
const reply = <T>(_c: AppContext, data: T, status = 200): Response => json(data, status);

function internalApiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, { ...init, signal: init.signal || AbortSignal.timeout(10_000) });
}

const ID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const cleanText = (value: unknown, max: number) => typeof value === "string" ? value.normalize("NFC").trim().slice(0, max) : "";
const parseJson = <T>(value: unknown, fallback: T): T => {
  try { return typeof value === "string" ? JSON.parse(value) as T : fallback; } catch { return fallback; }
};

function validateGroupChatId(c: AppContext): string | null {
  const id = c.req.param("id");
  return ID_RE.test(id) ? id : null;
}

async function getGroupChat(db: ReturnType<typeof getDB>, id: string) {
  return await db.prepare("SELECT * FROM group_chats WHERE id = ? AND status != 'deleted'").bind(id).first<Record<string, unknown>>();
}

async function getMember(db: ReturnType<typeof getDB>, groupChatId: string, uid: string) {
  return await db.prepare("SELECT * FROM group_chat_members WHERE group_chat_id = ? AND uid = ?").bind(groupChatId, uid).first<Record<string, unknown>>();
}

/**
 * Recompute the denormalised member counter from the membership table. Every
 * join/leave/kick/ban path used to adjust the column by hand (or forget to),
 * so the number shown in the UI drifted from reality.
 */
async function recountMembers(db: ReturnType<typeof getDB>, groupChatId: string): Promise<number> {
  const row = await db.prepare(
    "SELECT COUNT(*) AS count FROM group_chat_members WHERE group_chat_id = ? AND status = 'active'",
  ).bind(groupChatId).first<{ count: number }>();
  const count = Number(row?.count || 0);
  await db.prepare("UPDATE group_chats SET member_count = ?, updated_at = ? WHERE id = ?")
    .bind(count, nowIso(), groupChatId).run();
  return count;
}

async function requireGroupChatAccess(c: AppContext, groupChatId: string, requireActive = true): Promise<{ chat: Record<string, unknown>; member: Record<string, unknown> } | null> {
  const auth = user(c);
  if (!auth) return null;
  const db = getDB();
  const chat = await getGroupChat(db, groupChatId);
  if (!chat) return null;
  if (requireActive && chat.status !== 'active') return null;
  const member = await getMember(db, groupChatId, auth.uid);
  if (!member || (requireActive && member.status !== 'active')) return null;
  return { chat, member };
}

async function requireGroupChatAdmin(c: AppContext, groupChatId: string, allowedRoles = ['owner', 'admin', 'moderator']): Promise<{ chat: Record<string, unknown>; member: Record<string, unknown> } | null> {
  const access = await requireGroupChatAccess(c, groupChatId);
  if (!access) return null;
  if (!allowedRoles.includes(access.member.role as string)) return null;
  return access;
}

function mapGroupChat(row: Record<string, unknown>, member?: Record<string, unknown>) {
  const settings = parseJson<Record<string, unknown>>(row.settings_json, {});
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    avatarUrl: row.avatar_url,
    bannerUrl: row.banner_url,
    type: row.type,
    creatorUid: row.creator_uid,
    circleId: row.circle_id,
    eventId: row.event_id,
    visibility: row.visibility,
    status: row.status,
    maxMembers: row.max_members,
    memberCount: row.member_count,
    messageCount: row.message_count,
    lastMessageAt: row.last_message_at,
    lastMessagePreview: row.last_message_preview,
    unreadCount: Number(row.unread_count || 0),
    settings,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    myRole: member?.role,
    myStatus: member?.status,
    myNotificationLevel: member?.notification_level,
    myMutedUntil: member?.muted_until,
    myCustomNickname: member?.custom_nickname,
    isPinned: Boolean(member?.is_pinned),
  };
}

function mapGroupChatMember(row: Record<string, unknown>) {
  return {
    id: row.id,
    groupChatId: row.group_chat_id,
    uid: row.uid,
    role: row.role,
    status: row.status,
    joinedAt: row.joined_at,
    leftAt: row.left_at,
    invitedByUid: row.invited_by_uid,
    lastReadAt: row.last_read_at,
    lastSeenAt: row.last_seen_at,
    mutedUntil: row.muted_until,
    notificationLevel: row.notification_level,
    customNickname: row.custom_nickname,
    isPinned: Boolean(row.is_pinned),
  };
}

function mapGroupChatMessage(row: Record<string, unknown>) {
  return {
    id: row.id,
    groupChatId: row.group_chat_id,
    senderUid: row.sender_uid,
    content: row.content,
    contentType: row.content_type,
    mediaUrl: row.media_url,
    mediaThumbnailUrl: row.media_thumbnail_url,
    mediaMetadata: parseJson<Record<string, unknown>>(row.media_metadata_json, {}),
    replyToMessageId: row.reply_to_message_id,
    forwardFromMessageId: row.forward_from_message_id,
    isEdited: Boolean(row.is_edited),
    isDeleted: Boolean(row.is_deleted),
    deletedByUid: row.deleted_by_uid,
    deletedAt: row.deleted_at,
    isPinned: Boolean(row.is_pinned),
    pinnedByUid: row.pinned_by_uid,
    pinnedAt: row.pinned_at,
    expiresAt: row.expires_at,
    mentions: parseJson<string[]>(row.mentions_json, []),
    reactions: parseJson<Record<string, string[]>>(row.reactions_json, {}),
    readBy: parseJson<string[]>(row.read_by_json, []),
    deliveredTo: parseJson<string[]>(row.delivered_to_json, []),
    metadata: parseJson<Record<string, unknown>>(row.metadata_json, {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    senderName: row.sender_name ?? null,
    senderAvatarUrl: row.sender_avatar ?? null,
  };
}

async function sendGroupChatMessageNotification(
  db: ReturnType<typeof getDB>,
  groupChatId: string,
  senderUid: string,
  messageId: string,
  content: string,
  contentType: string,
  excludeUids: string[] = []
): Promise<void> {
  try {
    const members = await db.prepare(`
      SELECT uid, notification_level FROM group_chat_members
      WHERE group_chat_id = ? AND status = 'active' AND uid != ?
    `).bind(groupChatId, senderUid).all<{ uid: string; notification_level: string }>();

    const sender = await db.prepare("SELECT full_name FROM profiles WHERE uid = ?").bind(senderUid).first<{ full_name: string | null }>();
    const senderName = sender?.full_name || "Someone";

    const chat = await db.prepare("SELECT name FROM group_chats WHERE id = ?").bind(groupChatId).first<{ name: string | null }>();
    const chatName = chat?.name || "Group";

    for (const member of members.results || []) {
      if (excludeUids.includes(member.uid)) continue;
      if (member.notification_level === 'none') continue;
      if (member.notification_level === 'mentions' && !content.includes(`@${member.uid}`)) continue;

      const preview = contentType === 'text' ? content.slice(0, 100) : contentType === 'image' ? '📷 Photo' : contentType === 'video' ? '🎥 Video' : '📎 File';

      await createNotification({
        uid: member.uid,
        category: 'social',
        kind: 'group_message',
        title: `${senderName} in ${chatName}`,
        body: preview,
        url: `/group-chats?id=${groupChatId}`,
        actorUid: senderUid,
        entityType: 'group_chat_message',
        entityId: messageId,
        dedupeKey: `gcm:${groupChatId}:${member.uid}`,
        push: member.notification_level === 'all',
      }).catch(() => {});

      await dispatchOrQueuePushNotification({
        toUid: member.uid,
        fromUid: senderUid,
        kind: 'group_message',
        title: `${senderName} in ${chatName}`,
        body: preview,
        url: `/chat?group=${encodeURIComponent(groupChatId)}`,
      }).catch(() => {});
    }
  } catch (error) {
    console.warn("Group chat notification failed:", error);
  }
}

async function handleGroupChatList(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const db = getDB();

  const rawLimit = Number(c.req.query("limit") || 20);
  const rawOffset = Number(c.req.query("offset") || 0);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, Math.trunc(rawLimit))) : 20;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.min(1_000_000, Math.trunc(rawOffset))) : 0;
  const type = c.req.query("type") || "";
  const includeArchived = c.req.query("archived") === "true";

  let sql = `
    SELECT gc.*, gcm.role AS member_role, gcm.status AS member_status, gcm.last_read_at,
      gcm.notification_level, gcm.muted_until, gcm.custom_nickname, gcm.is_pinned,
      (SELECT COUNT(*) FROM group_chat_messages m
         WHERE m.group_chat_id = gc.id AND m.is_deleted = 0
           AND (gcm.last_read_at IS NULL OR m.created_at > gcm.last_read_at)) AS unread_count
    FROM group_chats gc
    JOIN group_chat_members gcm ON gcm.group_chat_id = gc.id AND gcm.uid = ?
    WHERE gc.status != 'deleted' AND gcm.status = 'active'
  `;
  const params: unknown[] = [auth.uid];

  if (!includeArchived) {
    sql += " AND gc.status = 'active'";
  }
  if (type) {
    sql += " AND gc.type = ?";
    params.push(type);
  }

  sql += " ORDER BY gcm.is_pinned DESC, gc.last_message_at DESC NULLS LAST LIMIT ? OFFSET ?";
  params.push(limit + 1, offset);

  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  const found = rows.results || [];
  return reply(c, {
    groupChats: found.slice(0, limit).map((row) => mapGroupChat(row, {
      role: row.member_role,
      status: row.member_status,
      last_read_at: row.last_read_at,
      notification_level: row.notification_level,
      muted_until: row.muted_until,
      custom_nickname: row.custom_nickname,
      is_pinned: row.is_pinned,
    })),
    hasMore: found.length > limit,
  });
}

async function handleGroupChatDiscover(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const rawLimit = Number(c.req.query("limit") || 20);
  const rawOffset = Number(c.req.query("offset") || 0);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, Math.trunc(rawLimit))) : 20;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.min(1_000_000, Math.trunc(rawOffset))) : 0;
  const q = cleanText(c.req.query("q") || "", 80).toLowerCase();
  const type = c.req.query("type") || "";

  // Only public, active groups are discoverable, and the caller must not
  // already be an active member. Every other visibility needs an invite.
  let sql = `
    SELECT gc.* FROM group_chats gc
    WHERE gc.status = 'active' AND gc.visibility = 'public'
      AND NOT EXISTS (
        SELECT 1 FROM group_chat_members m
        WHERE m.group_chat_id = gc.id AND m.uid = ? AND m.status = 'active'
      )
  `;
  const params: unknown[] = [auth.uid];

  if (q) {
    sql += " AND (LOWER(gc.name) LIKE ? OR LOWER(gc.description) LIKE ?)";
    params.push(`%${q}%`, `%${q}%`);
  }
  if (type && ["general", "circle", "event", "interest", "support", "private", "announcement"].includes(type)) {
    sql += " AND gc.type = ?";
    params.push(type);
  }

  sql += " ORDER BY gc.member_count DESC, gc.updated_at DESC LIMIT ? OFFSET ?";
  params.push(limit + 1, offset);

  const rows = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();
  const found = rows.results || [];

  return reply(c, {
    groupChats: found.slice(0, limit).map((row) => mapGroupChat(row)),
    hasMore: found.length > limit,
  });
}

async function handleGroupChatJoin(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const db = getDB();
  const chat = await getGroupChat(db, id);
  if (!chat) return err("Group chat not found.", 404);
  if (chat.status !== 'active') return err("This group chat is not open for joining.", 400);
  if (chat.visibility !== 'public') return err("This group chat requires an invite.", 403);

  const existing = await getMember(db, id, auth.uid);
  if (existing?.status === 'active') {
    const member = await getMember(db, id, auth.uid);
    return reply(c, mapGroupChat(chat, member));
  }

  if (existing?.status === 'banned') {
    const ban = await db.prepare(
      "SELECT 1 AS ok FROM group_chat_bans WHERE group_chat_id = ? AND uid = ? AND (expires_at IS NULL OR expires_at = '' OR expires_at > ?) LIMIT 1",
    ).bind(id, auth.uid, nowIso()).first<{ ok: number }>();
    if (ban?.ok) return err("You are banned from this group chat.", 403);
    await db.prepare("DELETE FROM group_chat_bans WHERE group_chat_id = ? AND uid = ?").bind(id, auth.uid).run();
  }

  const countRow = await db.prepare(
    "SELECT COUNT(*) AS count FROM group_chat_members WHERE group_chat_id = ? AND status = 'active'",
  ).bind(id).first<{ count: number }>();
  if (Number(countRow?.count || 0) >= Number(chat.max_members || 500)) {
    return err("Group chat is full.", 409);
  }

  const stamp = nowIso();
  await db.prepare(`
    INSERT INTO group_chat_members (id, group_chat_id, uid, role, status, joined_at, notification_level, is_pinned)
    VALUES (?, ?, ?, 'member', 'active', ?, 'all', 0)
    ON CONFLICT(group_chat_id, uid) DO UPDATE SET
      status = 'active',
      role = 'member',
      left_at = NULL,
      joined_at = excluded.joined_at
  `).bind(crypto.randomUUID(), id, auth.uid, stamp).run();

  await recountMembers(db, id);
  await sendGroupChatMessageNotification(db, id, auth.uid, crypto.randomUUID(), "joined the group", 'system', [])
    .catch(() => {});

  const member = await getMember(db, id, auth.uid);
  return reply(c, mapGroupChat(chat, member));
}

async function handleGroupChatCreate(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const rl = await checkRateLimit(getDB(), `group_chat_create:${auth.uid}`, 10, 86_400_000);
  if (!rl.allowed) return err("Group chat creation limit reached. Try again tomorrow.", 429);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const name = cleanText(body.name, 100);
  const description = cleanText(body.description, 500);
  const type = typeof body.type === "string" && ["general", "circle", "event", "interest", "support", "private", "announcement"].includes(body.type) ? body.type : "general";
  const visibility = typeof body.visibility === "string" && ["public", "private", "hidden", "invite_only"].includes(body.visibility) ? body.visibility : "private";
  const circleId = typeof body.circleId === "string" && ID_RE.test(body.circleId) ? body.circleId : null;
  const eventId = typeof body.eventId === "string" && ID_RE.test(body.eventId) ? body.eventId : null;
  const maxMembers = Math.max(2, Math.min(5000, Number.isInteger(body.maxMembers) ? Number(body.maxMembers) : 500));
  const avatarUrl = typeof body.avatarUrl === "string" && body.avatarUrl.startsWith("https://") ? body.avatarUrl.slice(0, 1000) : null;
  const bannerUrl = typeof body.bannerUrl === "string" && body.bannerUrl.startsWith("https://") ? body.bannerUrl.slice(0, 1000) : null;

  if (name.length < 1) return err("Group chat name is required.", 400);

  const settings = {
    allowInvites: body.allowInvites !== false,
    allowMedia: body.allowMedia !== false,
    allowPolls: body.allowPolls !== false,
    allowVoice: body.allowVoice !== false,
    muteNotifications: body.muteNotifications === true,
    requireApproval: body.requireApproval === true,
    ephemeralMessages: body.ephemeralMessages === true,
    ephemeralDuration: Math.max(60, Math.min(604800, Number.isInteger(body.ephemeralDuration) ? Number(body.ephemeralDuration) : 86400)),
  };

  const id = crypto.randomUUID();
  const stamp = nowIso();

  const db = getDB();
  await db.batch([
    db.prepare(`
      INSERT INTO group_chats (id, name, description, type, creator_uid, circle_id, event_id, visibility, max_members, avatar_url, banner_url, settings_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, name, description, type, auth.uid, circleId, eventId, visibility, maxMembers, avatarUrl, bannerUrl, JSON.stringify(settings), stamp, stamp),
    db.prepare(`
      INSERT INTO group_chat_members (id, group_chat_id, uid, role, status, joined_at, notification_level, is_pinned)
      VALUES (?, ?, ?, 'owner', 'active', ?, 'all', 0)
    `).bind(crypto.randomUUID(), id, auth.uid, stamp),
  ]);

  await recountMembers(db, id);
  const chat = await getGroupChat(db, id);
  const member = await getMember(db, id, auth.uid);
  return reply(c, mapGroupChat(chat!, member!), 201);
}

async function handleGroupChatDetail(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const access = await requireGroupChatAccess(c, id, false);
  if (!access) return err("Group chat not found.", 404);

  return reply(c, mapGroupChat(access.chat, access.member));
}

async function handleGroupChatUpdate(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const access = await requireGroupChatAdmin(c, id, ['owner', 'admin']);
  if (!access) return err("Admin access required.", 403);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const db = getDB();
  const stamp = nowIso();

  const updates: string[] = [];
  const params: unknown[] = [];

  if (body.name !== undefined) {
    const name = cleanText(body.name, 100);
    if (name.length < 1) return err("Name cannot be empty.", 400);
    updates.push("name = ?");
    params.push(name);
  }
  if (body.description !== undefined) {
    const description = cleanText(body.description, 500);
    updates.push("description = ?");
    params.push(description);
  }
  if (body.avatarUrl !== undefined) {
    const avatarUrl = typeof body.avatarUrl === "string" && body.avatarUrl.startsWith("https://") ? body.avatarUrl.slice(0, 1000) : null;
    updates.push("avatar_url = ?");
    params.push(avatarUrl);
  }
  if (body.bannerUrl !== undefined) {
    const bannerUrl = typeof body.bannerUrl === "string" && body.bannerUrl.startsWith("https://") ? body.bannerUrl.slice(0, 1000) : null;
    updates.push("banner_url = ?");
    params.push(bannerUrl);
  }
  if (body.visibility !== undefined && ["public", "private", "hidden", "invite_only"].includes(String(body.visibility))) {
    updates.push("visibility = ?");
    params.push(body.visibility);
  }
  if (body.maxMembers !== undefined) {
    const maxMembers = Math.max(2, Math.min(5000, Number.isInteger(body.maxMembers) ? Number(body.maxMembers) : 500));
    updates.push("max_members = ?");
    params.push(maxMembers);
  }
  if (body.settings !== undefined && typeof body.settings === "object") {
    const currentSettings = parseJson<Record<string, unknown>>(access.chat.settings_json, {});
    const newSettings = { ...currentSettings, ...body.settings };
    updates.push("settings_json = ?");
    params.push(JSON.stringify(newSettings));
  }

  if (updates.length === 0) return err("No valid fields to update.", 400);

  updates.push("updated_at = ?");
  params.push(stamp);
  params.push(id);

  await db.prepare(`UPDATE group_chats SET ${updates.join(", ")} WHERE id = ?`).bind(...params).run();

  const chat = await getGroupChat(db, id);
  const member = await getMember(db, id, auth.uid);
  return reply(c, mapGroupChat(chat!, member!));
}

async function handleGroupChatDelete(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const access = await requireGroupChatAdmin(c, id, ['owner']);
  if (!access) return err("Only the owner can delete the group chat.", 403);

  const stamp = nowIso();
  await getDB().prepare("UPDATE group_chats SET status = 'deleted', deleted_at = ?, updated_at = ? WHERE id = ?").bind(stamp, stamp, id).run();

  return reply(c, { ok: true });
}

async function handleGroupChatLeave(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const access = await requireGroupChatAccess(c, id);
  if (!access) return err("You are not a member of this group chat.", 404);

  if (access.member.role === 'owner') {
    return err("Owner cannot leave. Transfer ownership or delete the group chat.", 400);
  }

  const stamp = nowIso();
  await getDB().prepare("UPDATE group_chat_members SET status = 'left', left_at = ? WHERE group_chat_id = ? AND uid = ?").bind(stamp, id, auth.uid).run();
  await recountMembers(getDB(), id);

  return reply(c, { ok: true });
}

async function handleGroupChatMembers(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const access = await requireGroupChatAccess(c, id);
  if (!access) return err("Group chat not found.", 404);

  const rawLimit = Number(c.req.query("limit") || 50);
  const rawOffset = Number(c.req.query("offset") || 0);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(200, Math.trunc(rawLimit))) : 50;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.min(1_000_000, Math.trunc(rawOffset))) : 0;
  const role = c.req.query("role") || "";
  const status = c.req.query("status") || "";
  const search = cleanText(c.req.query("search") || "", 80).toLowerCase();

  let sql = `
    SELECT gcm.*, p.full_name, p.avatar_url as profile_avatar, p.verified
    FROM group_chat_members gcm
    LEFT JOIN profiles p ON p.uid = gcm.uid
    WHERE gcm.group_chat_id = ?
  `;
  const params: unknown[] = [id];

  if (role) {
    sql += " AND gcm.role = ?";
    params.push(role);
  }
  if (status) {
    sql += " AND gcm.status = ?";
    params.push(status);
  }
  if (search) {
    sql += " AND (LOWER(p.full_name) LIKE ? OR LOWER(gcm.custom_nickname) LIKE ?)";
    params.push(`%${search}%`, `%${search}%`);
  }

  sql += " ORDER BY CASE gcm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'moderator' THEN 2 ELSE 3 END, gcm.joined_at ASC LIMIT ? OFFSET ?";
  params.push(limit + 1, offset);

  const rows = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();
  const found = rows.results || [];

  return reply(c, {
    members: found.slice(0, limit).map(row => ({
      ...mapGroupChatMember(row),
      profile: {
        uid: row.uid,
        fullName: row.full_name,
        avatarUrl: row.profile_avatar,
        verified: row.verified,
      }
    })),
    hasMore: found.length > limit,
  });
}

async function handleGroupChatCreateInvite(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const access = await requireGroupChatAccess(c, id);
  if (!access) return err("Group chat not found.", 404);

  const chat = access.chat;
  const settings = parseJson<Record<string, unknown>>(chat.settings_json, {});
  if (!settings.allowInvites && !['owner', 'admin'].includes(access.member.role as string)) {
    return err("Invites are not allowed in this group chat.", 403);
  }

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const inviteeUid = typeof body.inviteeUid === "string" && ID_RE.test(body.inviteeUid) ? body.inviteeUid : null;
  const inviteeEmail = typeof body.inviteeEmail === "string" ? body.inviteeEmail.trim().toLowerCase() : null;
  const inviteePhone = typeof body.inviteePhone === "string" ? body.inviteePhone.trim() : null;

  if (!inviteeUid && !inviteeEmail && !inviteePhone) {
    return err("Provide inviteeUid, inviteeEmail, or inviteePhone.", 400);
  }

  if (inviteeUid === auth.uid) return err("Cannot invite yourself.", 400);

  const db = getDB();
  const stamp = nowIso();

  // Check if already a member
  if (inviteeUid) {
    const existing = await getMember(db, id, inviteeUid);
    if (existing && existing.status === 'active') return err("User is already a member.", 409);
    if (existing && existing.status === 'pending') return err("User already has a pending invite.", 409);
    if (existing && existing.status === 'invited') return err("User already has a pending invite.", 409);
  }

  // Check group capacity
  const memberCount = await db.prepare("SELECT COUNT(*) as count FROM group_chat_members WHERE group_chat_id = ? AND status = 'active'").bind(id).first<{ count: number }>();
  const maxMembers = Number(chat.max_members || 500);
  if ((memberCount?.count || 0) >= maxMembers) return err("Group chat is full.", 409);

  const inviteCode = crypto.randomBytes(16).toString("base64url");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(); // 7 days

  const inviteId = crypto.randomUUID();
  await db.prepare(`
    INSERT INTO group_chat_invites (id, group_chat_id, inviter_uid, invitee_uid, invitee_email, invitee_phone, invite_code, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(inviteId, id, auth.uid, inviteeUid, inviteeEmail, inviteePhone, inviteCode, expiresAt, stamp).run();

  // If inviteeUid provided, create pending member entry
  if (inviteeUid) {
    await db.prepare(`
      INSERT INTO group_chat_members (id, group_chat_id, uid, role, status, joined_at, invited_by_uid, notification_level)
      VALUES (?, ?, ?, 'member', 'invited', ?, ?, 'all')
      ON CONFLICT(group_chat_id, uid) DO UPDATE SET status = 'invited', invited_by_uid = excluded.invited_by_uid, joined_at = excluded.joined_at
    `).bind(crypto.randomUUID(), id, inviteeUid, stamp, auth.uid).run();

    // Notify invitee
    await createNotification({
      uid: inviteeUid,
      category: 'social',
      kind: 'group_invite',
      title: `Invited to ${chat.name}`,
      body: `${auth.uid} invited you to join "${chat.name}"`,
      url: `/group-chats?id=${id}`,
      actorUid: auth.uid,
      entityType: 'group_chat_invite',
      entityId: inviteId,
      push: true,
    }).catch(() => {});
  }

  return reply(c, { id: inviteId, inviteCode, expiresAt }, 201);
}

async function handleGroupChatAcceptInvite(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const inviteCode = c.req.param("code");
  if (!inviteCode || inviteCode.length < 10) return err("Invalid invite code.", 400);

  const db = getDB();
  const invite = await db.prepare(`
    SELECT i.*, gc.name, gc.max_members
    FROM group_chat_invites i
    JOIN group_chats gc ON gc.id = i.group_chat_id
    WHERE i.invite_code = ? AND i.status = 'pending' AND gc.status = 'active'
  `).bind(inviteCode).first<Record<string, unknown>>();

  if (!invite) return err("Invite not found or expired.", 404);
  if (new Date(invite.expires_at as string).getTime() < Date.now()) {
    await db.prepare("UPDATE group_chat_invites SET status = 'expired' WHERE id = ?").bind(invite.id).run();
    return err("Invite has expired.", 410);
  }

  // Check if already member
  const existing = await getMember(db, invite.group_chat_id as string, auth.uid);
  if (existing && existing.status === 'active') return err("Already a member.", 409);

  // Check capacity
  const memberCount = await db.prepare("SELECT COUNT(*) as count FROM group_chat_members WHERE group_chat_id = ? AND status = 'active'").bind(invite.group_chat_id).first<{ count: number }>();
  if ((memberCount?.count || 0) >= Number(invite.max_members)) return err("Group chat is full.", 409);

  const stamp = nowIso();
  await db.batch([
    db.prepare("UPDATE group_chat_invites SET status = 'accepted', accepted_at = ? WHERE id = ?").bind(stamp, invite.id),
    db.prepare(`
      INSERT INTO group_chat_members (id, group_chat_id, uid, role, status, joined_at, invited_by_uid, notification_level)
      VALUES (?, ?, ?, 'member', 'active', ?, ?, 'all')
      ON CONFLICT(group_chat_id, uid) DO UPDATE SET status = 'active', joined_at = excluded.joined_at, role = 'member'
    `).bind(crypto.randomUUID(), invite.group_chat_id, auth.uid, stamp, invite.inviter_uid),
  ]);

  // Notify group
  await sendGroupChatMessageNotification(db, invite.group_chat_id as string, auth.uid, crypto.randomUUID(),
    `${auth.uid} joined the group`, 'system', []);

  return reply(c, { ok: true, groupChatId: invite.group_chat_id });
}

// POST /api/group-chats/:id/members - Directly add a member to group chat (admin only)
async function handleGroupChatAddMember(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const access = await requireGroupChatAdmin(c, id, ['owner', 'admin']);
  if (!access) return err("Admin access required.", 403);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const memberUid = typeof body.member_uid === "string" && ID_RE.test(body.member_uid) ? body.member_uid : null;
  if (!memberUid) return err("member_uid is required.", 400);
  if (memberUid === auth.uid) return err("Cannot add yourself.", 400);

  const requestedRole = typeof body.role === "string" ? body.role : "member";
  const allowedRoles = ['member', 'moderator'];
  if (!allowedRoles.includes(requestedRole)) return err("Invalid role.", 400);

  const db = getDB();
  const target = await db.prepare("SELECT uid, full_name FROM profiles WHERE uid = ? AND deleted_at IS NULL")
    .bind(memberUid).first<Record<string, unknown>>();
  if (!target) return err("User not found.", 404);

  const existing = await getMember(db, id, memberUid);
  if (existing && existing.status === 'active') return err("User is already a member.", 409);
  if (existing && existing.status === 'banned') return err("User is banned from this group.", 409);

  const chat = access.chat;
  const memberCount = await db.prepare("SELECT COUNT(*) as count FROM group_chat_members WHERE group_chat_id = ? AND status = 'active'").bind(id).first<{ count: number }>();
  const maxMembers = Number(chat.max_members || 500);
  if ((memberCount?.count || 0) >= maxMembers) return err("Group chat is full.", 409);

  const stamp = nowIso();
  await db.prepare(`
    INSERT INTO group_chat_members (id, group_chat_id, uid, role, status, joined_at, invited_by_uid, notification_level)
    VALUES (?, ?, ?, ?, 'active', ?, ?, 'all')
    ON CONFLICT(group_chat_id, uid) DO UPDATE SET role = excluded.role, status = 'active', joined_at = excluded.joined_at, invited_by_uid = excluded.invited_by_uid, left_at = NULL
  `).bind(crypto.randomUUID(), id, memberUid, requestedRole, stamp, auth.uid).run();

  await recountMembers(db, id);

  await createNotification({
    uid: memberUid,
    category: 'social',
    kind: 'group_added',
    title: `Added to ${chat.name}`,
    body: `You were added to "${chat.name}"`,
    url: `/group-chats?id=${id}`,
    actorUid: auth.uid,
    entityType: 'group_chat',
    entityId: id,
    push: true,
  }).catch(() => {});

  await sendGroupChatMessageNotification(db, id, auth.uid, crypto.randomUUID(),
    `${target.full_name || memberUid} joined the group`, 'system', []);

  const row = await getMember(db, id, memberUid);
  return reply(c, { member: row ? mapGroupChatMember(row) : null }, 201);
}

async function handleGroupChatKick(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  const targetUid = c.req.param("uid");
  if (!id || !targetUid || !ID_RE.test(targetUid)) return err("Invalid group chat or user.", 404);

  const access = await requireGroupChatAdmin(c, id, ['owner', 'admin']);
  if (!access) return err("Admin access required.", 403);

  if (targetUid === auth.uid) return err("Cannot remove yourself.", 400);

  const db = getDB();
  const targetMember = await getMember(db, id, targetUid);
  if (!targetMember) return err("User is not a member.", 404);
  if (targetMember.role === 'owner') return err("Cannot remove the owner.", 403);
  if (access.member.role === 'admin' && ['owner', 'admin'].includes(targetMember.role as string)) return err("Cannot remove owner or admin.", 403);

  const stamp = nowIso();
  await db.prepare("UPDATE group_chat_members SET status = 'removed', left_at = ? WHERE group_chat_id = ? AND uid = ?").bind(stamp, id, targetUid).run();

  // Notify
  await createNotification({
    uid: targetUid,
    category: 'social',
    kind: 'group_removed',
    title: `Removed from ${access.chat.name}`,
    body: `You were removed from "${access.chat.name}"`,
    url: `/`,
    actorUid: auth.uid,
    entityType: 'group_chat_kick',
    entityId: id,
    push: true,
  }).catch(() => {});

  return reply(c, { ok: true });
}

async function handleGroupChatBan(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  const targetUid = c.req.param("uid");
  if (!id || !targetUid || !ID_RE.test(targetUid)) return err("Invalid group chat or user.", 404);

  const access = await requireGroupChatAdmin(c, id, ['owner', 'admin']);
  if (!access) return err("Admin access required.", 403);

  if (targetUid === auth.uid) return err("Cannot ban yourself.", 400);

  const db = getDB();
  const targetMember = await getMember(db, id, targetUid);
  if (!targetMember) return err("User is not a member.", 404);
  if (targetMember.role === 'owner') return err("Cannot ban the owner.", 403);
  if (access.member.role === 'admin' && ['owner', 'admin'].includes(targetMember.role as string)) return err("Cannot ban owner or admin.", 403);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const reason = cleanText(body.reason, 500);
  const expiresAt = typeof body.expiresAt === "string" ? body.expiresAt : null;

  const banId = crypto.randomUUID();
  await db.batch([
    db.prepare("INSERT INTO group_chat_bans (id, group_chat_id, uid, banned_by_uid, reason, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(banId, id, targetUid, auth.uid, reason, expiresAt, nowIso()),
    db.prepare("UPDATE group_chat_members SET status = 'banned', left_at = ? WHERE group_chat_id = ? AND uid = ?").bind(nowIso(), id, targetUid),
  ]);

  return reply(c, { ok: true, banId });
}

async function handleGroupChatUnban(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  const targetUid = c.req.param("uid");
  if (!id || !targetUid || !ID_RE.test(targetUid)) return err("Invalid group chat or user.", 404);

  const access = await requireGroupChatAdmin(c, id, ['owner', 'admin']);
  if (!access) return err("Admin access required.", 403);

  if (targetUid === auth.uid) return err("Cannot unban yourself.", 400);

  const db = getDB();
  const targetMember = await getMember(db, id, targetUid);
  if (targetMember?.role === 'owner') return err("Cannot unban the owner.", 403);
  if (access.member.role === 'admin' && targetMember && ['owner', 'admin'].includes(targetMember.role as string)) {
    return err("Cannot unban owner or admin.", 403);
  }
  await db.batch([
    db.prepare("DELETE FROM group_chat_bans WHERE group_chat_id = ? AND uid = ?").bind(id, targetUid),
    // Banning sets status='banned' and left_at; unbanning must restore membership
    // or the user stays locked out even though the ban row is gone.
    db.prepare("UPDATE group_chat_members SET status = 'active', left_at = NULL WHERE group_chat_id = ? AND uid = ? AND status = 'banned'").bind(id, targetUid),
  ]);

  return reply(c, { ok: true });
}

async function handleGroupChatBans(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const access = await requireGroupChatAdmin(c, id, ['owner', 'admin', 'moderator']);
  if (!access) return err("Moderator access required.", 403);

  const rows = await getDB().prepare(`
    SELECT gcb.*, p.full_name, p.avatar_url
    FROM group_chat_bans gcb
    LEFT JOIN profiles p ON p.uid = gcb.uid
    WHERE gcb.group_chat_id = ?
    ORDER BY gcb.created_at DESC
  `).bind(id).all<Record<string, unknown>>();

  return reply(c, { bans: rows.results || [] });
}

async function handleGroupChatRole(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  const targetUid = c.req.param("uid");
  if (!id || !targetUid || !ID_RE.test(targetUid)) return err("Invalid group chat or user.", 404);

  const access = await requireGroupChatAdmin(c, id, ['owner']);
  if (!access) return err("Only the owner can change roles.", 403);

  if (targetUid === auth.uid) return err("Cannot change your own role.", 400);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const newRole = typeof body.role === "string" ? body.role : "";
  if (!['admin', 'moderator', 'member'].includes(newRole)) return err("Invalid role.", 400);

  const db = getDB();
  const targetMember = await getMember(db, id, targetUid);
  if (!targetMember || targetMember.status !== 'active') return err("User is not an active member.", 404);
  if (targetMember.role === 'owner') return err("Cannot change owner's role.", 403);

  await db.prepare("UPDATE group_chat_members SET role = ? WHERE group_chat_id = ? AND uid = ?").bind(newRole, id, targetUid).run();

  await createNotification({
    uid: targetUid,
    category: 'social',
    kind: 'group_role_change',
    title: `Role changed in ${access.chat.name}`,
    body: `Your role is now ${newRole}`,
    url: `/group-chats?id=${id}`,
    actorUid: auth.uid,
    entityType: 'group_chat_role',
    entityId: id,
    push: true,
  }).catch(() => {});

  return reply(c, { ok: true });
}

async function handleGroupChatMute(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  const targetUid = c.req.param("uid");
  if (!id || !targetUid || !ID_RE.test(targetUid)) return err("Invalid group chat or user.", 404);

  const access = await requireGroupChatAdmin(c, id, ['owner', 'admin', 'moderator']);
  if (!access) return err("Moderator access required.", 403);

  if (targetUid === auth.uid) return err("Cannot mute yourself.", 400);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const duration = Number.isInteger(body.duration) ? Number(body.duration) : 3600; // default 1 hour
  const mutedUntil = new Date(Date.now() + Math.max(60, Math.min(2592000, duration)) * 1000).toISOString(); // max 30 days

  const db = getDB();
  const targetMember = await getMember(db, id, targetUid);
  if (!targetMember || targetMember.status !== 'active') return err("User is not an active member.", 404);
  if (targetMember.role === 'owner') return err("Cannot mute the owner.", 403);
  if (access.member.role !== 'owner' && ['owner', 'admin'].includes(targetMember.role as string)) return err("Cannot mute admin or owner.", 403);

  // Keep the member's role intact: muting is a timed restriction, not a demotion.
  // Overwriting `role` with 'muted' used to lose admin/moderator status forever.
  await db.prepare("UPDATE group_chat_members SET muted_until = ? WHERE group_chat_id = ? AND uid = ?").bind(mutedUntil, id, targetUid).run();

  return reply(c, { ok: true, mutedUntil });
}

async function handleGroupChatUnmute(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  const targetUid = c.req.param("uid");
  if (!id || !targetUid || !ID_RE.test(targetUid)) return err("Invalid group chat or user.", 404);

  const access = await requireGroupChatAdmin(c, id, ['owner', 'admin', 'moderator']);
  if (!access) return err("Moderator access required.", 403);

  if (targetUid === auth.uid) return err("Cannot unmute yourself.", 400);

  const db = getDB();
  const targetMember = await getMember(db, id, targetUid);
  if (!targetMember) return err("Member not found.", 404);
  if (targetMember.role === 'owner') return err("Cannot unmute the owner.", 403);
  if (access.member.role !== 'owner' && ['owner', 'admin'].includes(targetMember.role as string)) {
    return err("Cannot unmute admin or owner.", 403);
  }
  // Clear the timed mute without touching a real role. Legacy rows that were
  // muted by the old code stored role='muted', so only those fall back to 'member'.
  await db.prepare("UPDATE group_chat_members SET muted_until = NULL, role = CASE WHEN role = 'muted' THEN 'member' ELSE role END WHERE group_chat_id = ? AND uid = ?").bind(id, targetUid).run();

  return reply(c, { ok: true });
}

async function handleGroupChatMessages(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const access = await requireGroupChatAccess(c, id);
  if (!access) return err("Group chat not found.", 404);

  const rawLimit = Number(c.req.query("limit") || 50);
  const rawOffset = Number(c.req.query("offset") || 0);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.trunc(rawLimit))) : 50;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.min(1_000_000, Math.trunc(rawOffset))) : 0;
  const before = c.req.query("before") || "";
  const contentType = c.req.query("type") || "";
  const search = cleanText(c.req.query("search") || "", 200);

  let sql = `
    SELECT gcm.*, p.full_name as sender_name, p.avatar_url as sender_avatar
    FROM group_chat_messages gcm
    LEFT JOIN profiles p ON p.uid = gcm.sender_uid
    WHERE gcm.group_chat_id = ? AND gcm.is_deleted = 0
  `;
  const params: unknown[] = [id];

  if (before) {
    sql += " AND gcm.created_at < ?";
    params.push(before);
  }
  if (contentType) {
    sql += " AND gcm.content_type = ?";
    params.push(contentType);
  }
  if (search) {
    sql += " AND gcm.content LIKE ?";
    params.push(`%${search}%`);
  }

  sql += " ORDER BY gcm.created_at DESC LIMIT ? OFFSET ?";
  params.push(limit + 1, offset);

  const rows = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();
  const found = rows.results || [];

  return reply(c, {
    messages: found.slice(0, limit).reverse().map(mapGroupChatMessage),
    hasMore: found.length > limit,
  });
}

async function handleGroupChatSendMessage(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const access = await requireGroupChatAccess(c, id);
  if (!access) return err("Group chat not found.", 404);

  const mutedUntil = access.member.muted_until ? new Date(access.member.muted_until as string).getTime() : 0;
  if (mutedUntil > Date.now() || (access.member.role === 'muted' && !access.member.muted_until)) {
    return err("You are muted in this group chat.", 403);
  }

  const rl = await checkRateLimit(getDB(), `group_chat_message:${auth.uid}:${id}`, 30, 60_000);
  if (!rl.allowed) return err("Too many messages. Please slow down.", 429);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const content = cleanText(body.content, 10000);
  const contentType = typeof body.contentType === "string" && ['text', 'image', 'video', 'audio', 'voice', 'file', 'sticker', 'gif', 'location', 'contact', 'poll'].includes(body.contentType) ? body.contentType : 'text';
  const mediaUrl = typeof body.mediaUrl === "string" ? body.mediaUrl.slice(0, 1000) : null;
  const mediaThumbnailUrl = typeof body.mediaThumbnailUrl === "string" ? body.mediaThumbnailUrl.slice(0, 1000) : null;
  const mediaMetadata = typeof body.mediaMetadata === "object" ? body.mediaMetadata : {};
  const replyToMessageId = typeof body.replyToMessageId === "string" && ID_RE.test(body.replyToMessageId) ? body.replyToMessageId : null;
  const forwardFromMessageId = typeof body.forwardFromMessageId === "string" && ID_RE.test(body.forwardFromMessageId) ? body.forwardFromMessageId : null;
  const mentions = Array.isArray(body.mentions) ? body.mentions.filter((m): m is string => typeof m === "string" && ID_RE.test(m)).slice(0, 20) : [];
  const metadata = typeof body.metadata === "object" ? body.metadata : {};

  // For non-text messages, content can be empty but media required
  if (contentType !== 'text' && !mediaUrl) return err("Media URL required for non-text messages.", 400);
  if (contentType === 'text' && content.length === 0) return err("Message content cannot be empty.", 400);

  // Check ephemeral settings
  const settings = parseJson<Record<string, unknown>>(access.chat.settings_json, {});
  const expiresAt = settings.ephemeralMessages === true
    ? new Date(Date.now() + (Number(settings.ephemeralDuration) || 86400) * 1000).toISOString()
    : null;

  const messageId = crypto.randomUUID();
  const stamp = nowIso();

  const db = getDB();

  // Index media and shared links as they are posted. The gallery and links tabs
  // read `group_chat_media` / `group_chat_links`, but nothing ever wrote to
  // those tables, so both tabs always rendered empty.
  const galleryType = contentType === "voice" ? "audio" : contentType;
  const mediaRow = mediaUrl && ["image", "video", "audio", "file"].includes(galleryType)
    ? db.prepare(`
        INSERT INTO group_chat_media (id, group_chat_id, message_id, sender_uid, media_type, media_url, media_thumbnail_url, media_metadata_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(crypto.randomUUID(), id, messageId, auth.uid, galleryType, mediaUrl, mediaThumbnailUrl, JSON.stringify(mediaMetadata), stamp)
    : null;
  const linkRows = contentType === "text" && content
    ? [...new Set(content.match(/https?:\/\/[^\s<>"']+/gi) || [])].slice(0, 5).map((url) => {
        let domain: string | null = null;
        try { domain = new URL(url).hostname.slice(0, 200); } catch { /* not a parsable URL */ }
        return db.prepare(`
          INSERT INTO group_chat_links (id, group_chat_id, message_id, sender_uid, url, domain, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).bind(crypto.randomUUID(), id, messageId, auth.uid, url.slice(0, 1000), domain, stamp);
      })
    : [];

  await db.batch([
    db.prepare(`
      INSERT INTO group_chat_messages (id, group_chat_id, sender_uid, content, content_type, media_url, media_thumbnail_url, media_metadata_json, reply_to_message_id, forward_from_message_id, expires_at, mentions_json, metadata_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(messageId, id, auth.uid, content, contentType, mediaUrl, mediaThumbnailUrl, JSON.stringify(mediaMetadata), replyToMessageId, forwardFromMessageId, expiresAt, JSON.stringify(mentions), JSON.stringify(metadata), stamp, stamp),
    // Update reply thread
    replyToMessageId ? db.prepare(`
      INSERT INTO group_chat_message_replies (id, message_id, parent_message_id, group_chat_id, sender_uid, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(crypto.randomUUID(), messageId, replyToMessageId, id, auth.uid, stamp) : null,
    // Update mentions
    ...mentions.map(mentionedUid => db.prepare(`
      INSERT INTO message_mentions (id, message_id, mentioned_uid, mentioned_by_uid, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).bind(crypto.randomUUID(), messageId, mentionedUid, auth.uid, stamp)),
    mediaRow,
    ...linkRows,
  ].filter((stmt): stmt is NonNullable<typeof stmt> => stmt !== null));

  // Notify members
  await sendGroupChatMessageNotification(db, id, auth.uid, messageId, content, contentType, mentions);

  // Webhook
  await emitWebhookEvent("group_chat.message_sent", {
    groupChatId: id,
    messageId,
    senderUid: auth.uid,
    contentType,
    createdAt: stamp,
  }, mentions, `gcm:${id}:${messageId}`).catch(() => {});

  const message = await db.prepare("SELECT * FROM group_chat_messages WHERE id = ?").bind(messageId).first<Record<string, unknown>>();
  return reply(c, mapGroupChatMessage(message!), 201);
}

async function handleGroupChatMessageActions(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  const messageId = c.req.param("messageId");
  if (!id || !messageId || !ID_RE.test(messageId)) return err("Invalid group chat or message.", 404);

  const access = await requireGroupChatAccess(c, id);
  if (!access) return err("Group chat not found.", 404);

  const db = getDB();
  const message = await db.prepare("SELECT * FROM group_chat_messages WHERE id = ? AND group_chat_id = ?").bind(messageId, id).first<Record<string, unknown>>();
  if (!message) return err("Message not found.", 404);

  const action = c.req.param("action");

  if (action === "edit") {
    if (message.sender_uid !== auth.uid && !['owner', 'admin', 'moderator'].includes(access.member.role as string)) return err("Not authorized to edit this message.", 403);
    if (message.is_deleted) return err("Cannot edit deleted message.", 400);

    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const newContent = cleanText(body.content, 10000);
    if (!newContent) return err("Content cannot be empty.", 400);

    const oldContent = message.content;
    await db.batch([
      db.prepare("INSERT INTO message_edits (id, message_id, previous_content, edited_by_uid, edited_at) VALUES (?, ?, ?, ?, ?)")
        .bind(crypto.randomUUID(), messageId, oldContent, auth.uid, nowIso()),
      db.prepare("UPDATE group_chat_messages SET content = ?, is_edited = 1, updated_at = ? WHERE id = ?").bind(newContent, nowIso(), messageId),
    ]);

    return reply(c, { ok: true });
  }

  if (action === "delete") {
    const isOwner = message.sender_uid === auth.uid;
    const isMod = ['owner', 'admin', 'moderator'].includes(access.member.role as string);
    if (!isOwner && !isMod) return err("Not authorized to delete this message.", 403);

    await db.prepare("UPDATE group_chat_messages SET is_deleted = 1, deleted_by_uid = ?, deleted_at = ?, content = '[deleted]', updated_at = ? WHERE id = ?").bind(auth.uid, nowIso(), nowIso(), messageId).run();

    return reply(c, { ok: true });
  }

  if (action === "pin") {
    if (!['owner', 'admin', 'moderator'].includes(access.member.role as string)) return err("Moderator access required.", 403);
    if (message.is_pinned) return err("Message already pinned.", 400);

    await db.prepare("UPDATE group_chat_messages SET is_pinned = 1, pinned_by_uid = ?, pinned_at = ? WHERE id = ?").bind(auth.uid, nowIso(), messageId).run();

    // Unpin oldest if more than 10 pinned
    const pinnedCount = await db.prepare("SELECT COUNT(*) as count FROM group_chat_messages WHERE group_chat_id = ? AND is_pinned = 1").bind(id).first<{ count: number }>();
    if ((pinnedCount?.count || 0) > 10) {
      const oldestPinned = await db.prepare("SELECT id FROM group_chat_messages WHERE group_chat_id = ? AND is_pinned = 1 ORDER BY pinned_at ASC LIMIT 1").bind(id).first<{ id: string }>();
      if (oldestPinned) await db.prepare("UPDATE group_chat_messages SET is_pinned = 0, pinned_by_uid = NULL, pinned_at = NULL WHERE id = ?").bind(oldestPinned.id).run();
    }

    return reply(c, { ok: true });
  }

  if (action === "unpin") {
    if (!['owner', 'admin', 'moderator'].includes(access.member.role as string)) return err("Moderator access required.", 403);
    if (!message.is_pinned) return err("Message not pinned.", 400);

    await db.prepare("UPDATE group_chat_messages SET is_pinned = 0, pinned_by_uid = NULL, pinned_at = NULL WHERE id = ?").bind(messageId).run();
    return reply(c, { ok: true });
  }

  if (action === "react") {
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const emoji = cleanText(body.emoji, 8);
    if (!emoji) return err("Emoji required.", 400);

    await db.prepare(`
      INSERT INTO group_chat_message_reactions (id, message_id, uid, emoji, created_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(message_id, uid, emoji) DO NOTHING
    `).bind(crypto.randomUUID(), messageId, auth.uid, emoji, nowIso()).run();

    // Update reactions_json on message
    const reactions = await db.prepare("SELECT emoji, COUNT(*) as count FROM group_chat_message_reactions WHERE message_id = ? GROUP BY emoji").bind(messageId).all<{ emoji: string; count: number }>();
    const reactionsJson = JSON.stringify(Object.fromEntries(reactions.results?.map(r => [r.emoji, Array(r.count).fill("")]) || []));
    await db.prepare("UPDATE group_chat_messages SET reactions_json = ? WHERE id = ?").bind(reactionsJson, messageId).run();

    return reply(c, { ok: true });
  }

  if (action === "unreact") {
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const emoji = cleanText(body.emoji, 8);
    if (!emoji) return err("Emoji required.", 400);

    await db.prepare("DELETE FROM group_chat_message_reactions WHERE message_id = ? AND uid = ? AND emoji = ?").bind(messageId, auth.uid, emoji).run();

    // Update reactions_json
    const reactions = await db.prepare("SELECT emoji, COUNT(*) as count FROM group_chat_message_reactions WHERE message_id = ? GROUP BY emoji").bind(messageId).all<{ emoji: string; count: number }>();
    const reactionsJson = JSON.stringify(Object.fromEntries(reactions.results?.map(r => [r.emoji, Array(r.count).fill("")]) || []));
    await db.prepare("UPDATE group_chat_messages SET reactions_json = ? WHERE id = ?").bind(reactionsJson, messageId).run();

    return reply(c, { ok: true });
  }

  if (action === "read") {
    // Mark as read
    const readBy = parseJson<string[]>(message.read_by_json, []);
    if (!readBy.includes(auth.uid)) {
      readBy.push(auth.uid);
      await db.prepare("UPDATE group_chat_messages SET read_by_json = ? WHERE id = ?").bind(JSON.stringify(readBy), messageId).run();
    }
    // Update member's last_read_at
    await db.prepare("UPDATE group_chat_members SET last_read_at = ? WHERE group_chat_id = ? AND uid = ?").bind(nowIso(), id, auth.uid).run();
    return reply(c, { ok: true });
  }

  return err("Invalid action.", 400);
}

async function handleGroupChatPolls(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const access = await requireGroupChatAccess(c, id);
  if (!access) return err("Group chat not found.", 404);

  if (c.req.method === "GET") {
    const rows = await getDB().prepare(`
      SELECT gcp.*, p.full_name as creator_name
      FROM group_chat_polls gcp
      LEFT JOIN profiles p ON p.uid = gcp.creator_uid
      WHERE gcp.group_chat_id = ?
      ORDER BY gcp.created_at DESC
    `).bind(id).all<Record<string, unknown>>();

    return reply(c, { polls: rows.results || [] });
  }

  // POST - Create poll
  const rl = await checkRateLimit(getDB(), `group_chat_poll:${auth.uid}:${id}`, 5, 3600_000);
  if (!rl.allowed) return err("Poll creation limit reached.", 429);

  const settings = parseJson<Record<string, unknown>>(access.chat.settings_json, {});
  if (!settings.allowPolls) return err("Polls are not allowed in this group chat.", 403);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const question = cleanText(body.question, 300);
  const options = Array.isArray(body.options) ? body.options.filter((o): o is string => typeof o === "string" && o.trim().length > 0).slice(0, 10) : [];
  if (question.length < 1 || options.length < 2) return err("Poll must have a question and at least 2 options.", 400);

  const pollOptions = options.map((text, index) => ({ id: `opt_${index}`, text: text.slice(0, 100), vote_count: 0 }));
  const pollSettings = {
    allowMultiple: body.allowMultiple === true,
    allowAddOptions: body.allowAddOptions === true,
    anonymous: body.anonymous !== false,
    showResults: body.showResults || 'always',
  };
  const expiresAt = typeof body.expiresAt === "string" ? body.expiresAt : null;

  const pollId = crypto.randomUUID();
  const messageId = crypto.randomUUID();
  const stamp = nowIso();

  const db = getDB();
  await db.batch([
    db.prepare(`
      INSERT INTO group_chat_polls (id, group_chat_id, message_id, creator_uid, question, options_json, settings_json, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(pollId, id, messageId, auth.uid, question, JSON.stringify(pollOptions), JSON.stringify(pollSettings), expiresAt, stamp),
    db.prepare(`
      INSERT INTO group_chat_messages (id, group_chat_id, sender_uid, content, content_type, metadata_json, created_at, updated_at)
      VALUES (?, ?, ?, 'Poll: ' || ?, 'poll', ?, ?, ?)
    `).bind(messageId, id, auth.uid, question, JSON.stringify({ pollId }), stamp, stamp),
  ]);

  return reply(c, { pollId, messageId }, 201);
}

async function handleGroupChatPollVote(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  const pollId = c.req.param("pollId");
  if (!id || !pollId || !ID_RE.test(pollId)) return err("Invalid group chat or poll.", 404);

  const access = await requireGroupChatAccess(c, id);
  if (!access) return err("Group chat not found.", 404);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const optionIds = Array.isArray(body.optionIds) ? body.optionIds.filter((o): o is string => typeof o === "string").slice(0, 10) : [];
  if (optionIds.length === 0) return err("At least one option required.", 400);

  const db = getDB();
  const poll = await db.prepare("SELECT * FROM group_chat_polls WHERE id = ? AND group_chat_id = ? AND status = 'active'").bind(pollId, id).first<Record<string, unknown>>();
  if (!poll) return err("Poll not found or closed.", 404);
  if (poll.expires_at && new Date(poll.expires_at as string).getTime() < Date.now()) {
    await db.prepare("UPDATE group_chat_polls SET status = 'expired', closed_at = ? WHERE id = ?").bind(nowIso(), pollId).run();
    return err("Poll has expired.", 410);
  }

  const settings = parseJson<Record<string, unknown>>(poll.settings_json, {});
  const options = parseJson<Array<{ id: string; text: string; vote_count: number }>>(poll.options_json, []);

  if (!settings.allowMultiple && optionIds.length > 1) return err("Multiple votes not allowed.", 400);

  const validOptionIds = new Set(options.map(o => o.id));
  for (const oid of optionIds) {
    if (!validOptionIds.has(oid)) return err(`Invalid option: ${oid}`, 400);
  }

  const stamp = nowIso();
  const inserts = optionIds.map((oid) => db.prepare(`
      INSERT INTO group_chat_poll_votes (id, poll_id, option_id, uid, created_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(poll_id, uid, option_id) DO NOTHING
    `).bind(crypto.randomUUID(), pollId, oid, auth.uid, stamp));

  if (settings.allowMultiple === true) {
    // Multi-select polls accumulate; an already-cast option is a no-op.
    await db.batch(inserts);
  } else {
    // Single-choice polls replace the previous selection instead of stacking a
    // second vote on top of it.
    await db.batch([
      db.prepare("DELETE FROM group_chat_poll_votes WHERE poll_id = ? AND uid = ?").bind(pollId, auth.uid),
      ...inserts,
    ]);
  }

  // Recompute tallies from the vote table. Incrementing counters on every
  // request let repeated votes inflate the numbers past the number of voters.
  const tallies = await db.prepare(
    "SELECT option_id, COUNT(*) AS count FROM group_chat_poll_votes WHERE poll_id = ? GROUP BY option_id",
  ).bind(pollId).all<{ option_id: string; count: number }>();
  const tally = new Map((tallies.results || []).map((row) => [row.option_id, Number(row.count || 0)]));
  const updatedOptions = options.map((opt) => ({ ...opt, vote_count: tally.get(opt.id) || 0 }));
  const totalVotes = updatedOptions.reduce((sum, opt) => sum + opt.vote_count, 0);

  await db.prepare("UPDATE group_chat_polls SET options_json = ?, total_votes = ? WHERE id = ?")
    .bind(JSON.stringify(updatedOptions), totalVotes, pollId).run();

  return reply(c, { ok: true, options: updatedOptions });
}

async function handleGroupChatClosePoll(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  const pollId = c.req.param("pollId");
  if (!id || !pollId || !ID_RE.test(pollId)) return err("Invalid group chat or poll.", 404);

  const access = await requireGroupChatAccess(c, id);
  if (!access) return err("Group chat not found.", 404);

  const poll = await getDB().prepare("SELECT creator_uid FROM group_chat_polls WHERE id = ? AND group_chat_id = ?").bind(pollId, id).first<{ creator_uid: string }>();
  if (!poll) return err("Poll not found.", 404);
  if (poll.creator_uid !== auth.uid && !['owner', 'admin'].includes(access.member.role as string)) return err("Not authorized to close this poll.", 403);

  await getDB().prepare("UPDATE group_chat_polls SET status = 'closed', closed_at = ? WHERE id = ?").bind(nowIso(), pollId).run();

  return reply(c, { ok: true });
}

async function handleGroupChatMedia(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const access = await requireGroupChatAccess(c, id);
  if (!access) return err("Group chat not found.", 404);

  const rawLimit = Number(c.req.query("limit") || 50);
  const rawOffset = Number(c.req.query("offset") || 0);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(200, Math.trunc(rawLimit))) : 50;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.min(1_000_000, Math.trunc(rawOffset))) : 0;
  const mediaType = c.req.query("type") || "";

  let sql = `
    SELECT gcm.*, p.full_name as sender_name
    FROM group_chat_media gcm
    LEFT JOIN profiles p ON p.uid = gcm.sender_uid
    WHERE gcm.group_chat_id = ?
  `;
  const params: unknown[] = [id];

  if (mediaType) {
    sql += " AND gcm.media_type = ?";
    params.push(mediaType);
  }

  sql += " ORDER BY gcm.created_at DESC LIMIT ? OFFSET ?";
  params.push(limit + 1, offset);

  const rows = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();
  const found = rows.results || [];

  return reply(c, {
    media: found.slice(0, limit).map(row => ({
      id: row.id,
      messageId: row.message_id,
      senderUid: row.sender_uid,
      senderName: row.sender_name,
      mediaType: row.media_type,
      mediaUrl: row.media_url,
      mediaThumbnailUrl: row.media_thumbnail_url,
      mediaMetadata: parseJson<Record<string, unknown>>(row.media_metadata_json, {}),
      createdAt: row.created_at,
    })),
    hasMore: found.length > limit,
  });
}

async function handleGroupChatLinks(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const access = await requireGroupChatAccess(c, id);
  if (!access) return err("Group chat not found.", 404);

  const rawLimit = Number(c.req.query("limit") || 50);
  const rawOffset = Number(c.req.query("offset") || 0);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(200, Math.trunc(rawLimit))) : 50;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.min(1_000_000, Math.trunc(rawOffset))) : 0;

  const rows = await getDB().prepare(`
    SELECT gcl.*, p.full_name as sender_name
    FROM group_chat_links gcl
    LEFT JOIN profiles p ON p.uid = gcl.sender_uid
    WHERE gcl.group_chat_id = ?
    ORDER BY gcl.created_at DESC LIMIT ? OFFSET ?
  `).bind(id, limit + 1, offset).all<Record<string, unknown>>();

  const found = rows.results || [];

  return reply(c, {
    links: found.slice(0, limit).map(row => ({
      id: row.id,
      messageId: row.message_id,
      senderUid: row.sender_uid,
      senderName: row.sender_name,
      url: row.url,
      title: row.title,
      description: row.description,
      thumbnailUrl: row.thumbnail_url,
      domain: row.domain,
      createdAt: row.created_at,
    })),
    hasMore: found.length > limit,
  });
}

async function handleGroupChatSearch(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const access = await requireGroupChatAccess(c, id);
  if (!access) return err("Group chat not found.", 404);

  const query = cleanText(c.req.query("q"), 200);
  if (!query) return err("Search query required.", 400);

  const rawLimit = Number(c.req.query("limit") || 20);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, Math.trunc(rawLimit))) : 20;

  // Quote user input as one FTS5 phrase so punctuation cannot turn the query
  // into FTS syntax or cause a database parse error.
  const ftsQuery = `"${query.replace(/"/g, '""')}"`;
  const rows = await getDB().prepare(`
    SELECT gcm.*, p.full_name as sender_name, p.avatar_url as sender_avatar,
      snippet(group_chat_messages_fts, 3, '<mark>', '</mark>', '...', 40) as snippet
    FROM group_chat_messages_fts
    JOIN group_chat_messages gcm ON gcm.id = group_chat_messages_fts.message_id
    LEFT JOIN profiles p ON p.uid = gcm.sender_uid
    WHERE group_chat_messages_fts.group_chat_id = ? AND group_chat_messages_fts.content MATCH ?
      AND gcm.is_deleted = 0
    ORDER BY gcm.created_at DESC LIMIT ?
  `).bind(id, ftsQuery, limit).all<Record<string, unknown>>();

  return reply(c, {
    results: (rows.results || []).map((row) => ({
      ...mapGroupChatMessage(row),
      snippet: typeof row.snippet === "string" ? row.snippet : null,
    })),
  });
}

async function handleGroupChatCalls(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const access = await requireGroupChatAccess(c, id);
  if (!access) return err("Group chat not found.", 404);

  if (c.req.method === "GET") {
    const rows = await getDB().prepare(`
      SELECT gcc.*, p.full_name as host_name
      FROM group_chat_calls gcc
      LEFT JOIN profiles p ON p.uid = gcc.host_uid
      WHERE gcc.group_chat_id = ?
      ORDER BY gcc.scheduled_at DESC
    `).bind(id).all<Record<string, unknown>>();

    return reply(c, { calls: rows.results || [] });
  }

  // POST - Create/Schedule call
  const rl = await checkRateLimit(getDB(), `group_chat_call:${auth.uid}:${id}`, 10, 3600_000);
  if (!rl.allowed) return err("Call creation limit reached.", 429);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const callType = typeof body.callType === "string" && ['voice', 'video'].includes(body.callType) ? body.callType : 'voice';
  const title = cleanText(body.title, 100);
  const maxParticipants = Math.max(2, Math.min(100, Number.isInteger(body.maxParticipants) ? Number(body.maxParticipants) : 50));
  const scheduledAt = typeof body.scheduledAt === "string" ? body.scheduledAt : null;
  const settings = typeof body.settings === "object" ? body.settings : {};

  const callId = crypto.randomUUID();
  const stamp = nowIso();

  await getDB().prepare(`
    INSERT INTO group_chat_calls (id, group_chat_id, host_uid, call_type, title, max_participants, scheduled_at, settings_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(callId, id, auth.uid, callType, title, maxParticipants, scheduledAt, JSON.stringify(settings), stamp, stamp).run();

  // Notify members
  await sendGroupChatMessageNotification(getDB(), id, auth.uid, callId,
    `${auth.uid} scheduled a ${callType} call: ${title}`, 'system', []);

  return reply(c, { callId }, 201);
}

async function handleGroupChatCallDetail(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  const callId = c.req.param("callId");
  if (!id || !callId || !ID_RE.test(callId)) return err("Invalid group chat or call.", 404);

  const access = await requireGroupChatAccess(c, id);
  if (!access) return err("Group chat not found.", 404);

  const call = await getDB().prepare("SELECT * FROM group_chat_calls WHERE id = ? AND group_chat_id = ?").bind(callId, id).first<Record<string, unknown>>();
  if (!call) return err("Call not found.", 404);

  const participants = await getDB().prepare(`
    SELECT gccp.*, p.full_name, p.avatar_url
    FROM group_chat_call_participants gccp
    LEFT JOIN profiles p ON p.uid = gccp.uid
    WHERE gccp.call_id = ?
  `).bind(callId).all<Record<string, unknown>>();

  return reply(c, {
    call: call,
    participants: participants.results || [],
  });
}

async function handleGroupChatCallJoin(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  const callId = c.req.param("callId");
  if (!id || !callId || !ID_RE.test(callId)) return err("Invalid group chat or call.", 404);

  const access = await requireGroupChatAccess(c, id);
  if (!access) return err("Group chat not found.", 404);

  const call = await getDB().prepare("SELECT * FROM group_chat_calls WHERE id = ? AND group_chat_id = ? AND status IN ('scheduled', 'live')").bind(callId, id).first<Record<string, unknown>>();
  if (!call) return err("Call not found or not available.", 404);

  const db = getDB();
  const existingParticipant = await db
    .prepare("SELECT status FROM group_chat_call_participants WHERE call_id = ? AND uid = ?")
    .bind(callId, auth.uid)
    .first<{ status: string }>();

  await db.prepare(`
    INSERT INTO group_chat_call_participants (id, call_id, uid, role, status, joined_at, is_muted, is_video_enabled)
    VALUES (?, ?, ?, 'participant', 'joined', ?, 1, ?)
    ON CONFLICT(call_id, uid) DO UPDATE SET status = 'joined', joined_at = excluded.joined_at
  `).bind(crypto.randomUUID(), callId, auth.uid, nowIso(), call.call_type === 'video' ? 1 : 0).run();

  // Re-joining a call you are already in must not inflate the participant count.
  if (existingParticipant?.status !== "joined") {
    await db.prepare("UPDATE group_chat_calls SET participant_count = participant_count + 1, status = 'live', started_at = COALESCE(started_at, ?) WHERE id = ?").bind(nowIso(), callId).run();
  }

  // Get ICE servers for WebRTC
  const iceServers = await getICEServers(auth.uid);

  return reply(c, { ok: true, iceServers });
}

async function handleGroupChatCallLeave(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  const callId = c.req.param("callId");
  if (!id || !callId || !ID_RE.test(callId)) return err("Invalid group chat or call.", 404);

  const db = getDB();
  const participant = await db
    .prepare("SELECT status FROM group_chat_call_participants WHERE call_id = ? AND uid = ?")
    .bind(callId, auth.uid)
    .first<{ status: string }>();

  await db.prepare("UPDATE group_chat_call_participants SET status = 'left', left_at = ? WHERE call_id = ? AND uid = ? AND status = 'joined'").bind(nowIso(), callId, auth.uid).run();
  if (participant?.status === "joined") {
    await db.prepare("UPDATE group_chat_calls SET participant_count = MAX(0, participant_count - 1) WHERE id = ?").bind(callId).run();
  }

  return reply(c, { ok: true });
}

async function handleGroupChatCallEnd(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  const callId = c.req.param("callId");
  if (!id || !callId || !ID_RE.test(callId)) return err("Invalid group chat or call.", 404);

  const access = await requireGroupChatAccess(c, id);
  if (!access) return err("Group chat not found.", 404);

  const call = await getDB().prepare("SELECT host_uid FROM group_chat_calls WHERE id = ? AND group_chat_id = ?").bind(callId, id).first<{ host_uid: string }>();
  if (!call) return err("Call not found.", 404);
  if (call.host_uid !== auth.uid && !['owner', 'admin'].includes(access.member.role as string)) return err("Only host or admin can end the call.", 403);

  const db = getDB();
  await db.batch([
    db.prepare("UPDATE group_chat_calls SET status = 'ended', ended_at = ?, updated_at = ? WHERE id = ?").bind(nowIso(), nowIso(), callId),
    db.prepare("UPDATE group_chat_call_participants SET status = 'left', left_at = ? WHERE call_id = ? AND status = 'joined'").bind(nowIso(), callId),
  ]);

  return reply(c, { ok: true });
}

async function getICEServers(uid: string) {
  // Reuse the ICE server logic from calls.ts
  const PUBLIC_STUN_URLS = [
    "stun:stun.l.google.com:19302",
    "stun:stun1.l.google.com:19302",
    "stun:stun2.l.google.com:19302",
    "stun:stun.cloudflare.com:3478",
  ];
  const { config } = await import("../config.js");
  const urls = config.turnServerUrls.split(",").map(v => v.trim()).filter(v => {
    try { const u = new URL(v); return (u.protocol === "turn:" || u.protocol === "turns:") && u.hostname; } catch { return false; }
  });
  const sharedSecret = config.turnSharedSecret;
  let expiresAt: number | null = null;
  const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> =
    PUBLIC_STUN_URLS.map(urls => ({ urls }));
  if (urls.length > 0 && sharedSecret) {
    expiresAt = Math.floor(Date.now() / 1000) + 3600;
    const username = `${expiresAt}:${crypto.randomUUID()}`;
    const credential = crypto.createHmac("sha1", sharedSecret).update(username).digest("base64");
    iceServers.push({ urls, username, credential });
  }
  return { iceServers, relayAvailable: expiresAt !== null, expiresAt };
}

async function handleGroupChatReport(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const access = await requireGroupChatAccess(c, id);
  if (!access) return err("Group chat not found.", 404);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const reportedUid = typeof body.reportedUid === "string" && ID_RE.test(body.reportedUid) ? body.reportedUid : null;
  const messageId = typeof body.messageId === "string" && ID_RE.test(body.messageId) ? body.messageId : null;
  const reason = cleanText(body.reason, 500);
  const details = cleanText(body.details, 2000);

  if (!reportedUid) return err("Reported user required.", 400);
  if (reportedUid === auth.uid) return err("Cannot report yourself.", 400);

  const reportId = crypto.randomUUID();
  await getDB().prepare(`
    INSERT INTO group_chat_reports (id, group_chat_id, reported_uid, reporter_uid, message_id, reason, details, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(reportId, id, reportedUid, auth.uid, messageId, reason, details, nowIso()).run();

  return reply(c, { reportId }, 201);
}

async function handleGroupChatReports(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const access = await requireGroupChatAdmin(c, id, ['owner', 'admin', 'moderator']);
  if (!access) return err("Moderator access required.", 403);

  const rows = await getDB().prepare(`
    SELECT gcr.*, p1.full_name as reporter_name, p2.full_name as reported_name
    FROM group_chat_reports gcr
    LEFT JOIN profiles p1 ON p1.uid = gcr.reporter_uid
    LEFT JOIN profiles p2 ON p2.uid = gcr.reported_uid
    WHERE gcr.group_chat_id = ?
    ORDER BY gcr.created_at DESC
  `).bind(id).all<Record<string, unknown>>();

  return reply(c, { reports: rows.results || [] });
}

async function handleGroupChatReportAction(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  const reportId = c.req.param("reportId");
  if (!id || !reportId || !ID_RE.test(reportId)) return err("Invalid group chat or report.", 404);

  const access = await requireGroupChatAdmin(c, id, ['owner', 'admin']);
  if (!access) return err("Admin access required.", 403);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const action = typeof body.action === "string" ? body.action : "";
  const actionTaken = cleanText(body.actionTaken, 500);

  if (!['resolve', 'dismiss'].includes(action)) return err("Invalid action.", 400);

  const stamp = nowIso();
  const newStatus = action === 'resolve' ? 'resolved' : 'dismissed';

  await getDB().prepare(`
    UPDATE group_chat_reports SET status = ?, resolved_by_uid = ?, resolved_at = ?, action_taken = ? WHERE id = ? AND group_chat_id = ?
  `).bind(newStatus, auth.uid, stamp, actionTaken, reportId, id).run();

  return reply(c, { ok: true });
}

async function handleGroupChatNotifications(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const access = await requireGroupChatAccess(c, id);
  if (!access) return err("Group chat not found.", 404);

  if (c.req.method === "GET") {
    return reply(c, { notificationLevel: access.member.notification_level });
  }

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const level = typeof body.level === "string" ? body.level : "";
  if (!['all', 'mentions', 'none'].includes(level)) return err("Invalid notification level.", 400);

  await getDB().prepare("UPDATE group_chat_members SET notification_level = ? WHERE group_chat_id = ? AND uid = ?").bind(level, id, auth.uid).run();

  return reply(c, { ok: true, notificationLevel: level });
}

async function handleGroupChatPinned(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const access = await requireGroupChatAccess(c, id);
  if (!access) return err("Group chat not found.", 404);

  const rows = await getDB().prepare(`
    SELECT gcm.*, p.full_name as sender_name, p.avatar_url as sender_avatar
    FROM group_chat_messages gcm
    LEFT JOIN profiles p ON p.uid = gcm.sender_uid
    WHERE gcm.group_chat_id = ? AND gcm.is_pinned = 1 AND gcm.is_deleted = 0
    ORDER BY gcm.pinned_at DESC
  `).bind(id).all<Record<string, unknown>>();

  return reply(c, { messages: rows.results?.map(mapGroupChatMessage) || [] });
}

async function handleGroupChatMarkRead(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = validateGroupChatId(c);
  if (!id) return err("Group chat not found.", 404);

  const access = await requireGroupChatAccess(c, id);
  if (!access) return err("Group chat not found.", 404);

  await getDB().prepare("UPDATE group_chat_members SET last_read_at = ? WHERE group_chat_id = ? AND uid = ?").bind(nowIso(), id, auth.uid).run();

  return reply(c, { ok: true });
}

export function registerGroupChatRoutes(app: Hono<{ Variables: AppVariables }>): void {
  // Discovery must be registered before the `/:id` route so "discover" is not
  // captured as a group id.
  app.get("/api/group-chats/discover", handleGroupChatDiscover);

  // Group Chat CRUD
  app.get("/api/group-chats", handleGroupChatList);
  app.post("/api/group-chats", handleGroupChatCreate);
  app.get("/api/group-chats/:id", handleGroupChatDetail);
  app.patch("/api/group-chats/:id", handleGroupChatUpdate);
  app.delete("/api/group-chats/:id", handleGroupChatDelete);
  app.post("/api/group-chats/:id/join", handleGroupChatJoin);
  app.post("/api/group-chats/:id/leave", handleGroupChatLeave);

  // Members
  app.get("/api/group-chats/:id/members", handleGroupChatMembers);
  app.post("/api/group-chats/:id/members", handleGroupChatAddMember);
  app.post("/api/group-chats/:id/invite", handleGroupChatCreateInvite);
  app.post("/api/group-chats/invites/:code/accept", handleGroupChatAcceptInvite);
  app.delete("/api/group-chats/:id/members/:uid", handleGroupChatKick);
  app.post("/api/group-chats/:id/members/:uid/ban", handleGroupChatBan);
  app.delete("/api/group-chats/:id/members/:uid/ban", handleGroupChatUnban);
  app.get("/api/group-chats/:id/bans", handleGroupChatBans);
  app.patch("/api/group-chats/:id/members/:uid/role", handleGroupChatRole);
  app.post("/api/group-chats/:id/members/:uid/mute", handleGroupChatMute);
  app.delete("/api/group-chats/:id/members/:uid/mute", handleGroupChatUnmute);

  // Messages
  app.get("/api/group-chats/:id/messages", handleGroupChatMessages);
  app.post("/api/group-chats/:id/messages", handleGroupChatSendMessage);
  app.post("/api/group-chats/:id/messages/:messageId/:action", handleGroupChatMessageActions); // edit, delete, pin, unpin, react, unreact, read

  // Polls
  app.get("/api/group-chats/:id/polls", handleGroupChatPolls);
  app.post("/api/group-chats/:id/polls", handleGroupChatPolls);
  app.post("/api/group-chats/:id/polls/:pollId/vote", handleGroupChatPollVote);
  app.post("/api/group-chats/:id/polls/:pollId/close", handleGroupChatClosePoll);

  // Media & Links
  app.get("/api/group-chats/:id/media", handleGroupChatMedia);
  app.get("/api/group-chats/:id/links", handleGroupChatLinks);

  // Search
  app.get("/api/group-chats/:id/search", handleGroupChatSearch);

  // Pinned Messages
  app.get("/api/group-chats/:id/pinned", handleGroupChatPinned);

  // Calls
  app.get("/api/group-chats/:id/calls", handleGroupChatCalls);
  app.post("/api/group-chats/:id/calls", handleGroupChatCalls);
  app.get("/api/group-chats/:id/calls/:callId", handleGroupChatCallDetail);
  app.post("/api/group-chats/:id/calls/:callId/join", handleGroupChatCallJoin);
  app.post("/api/group-chats/:id/calls/:callId/leave", handleGroupChatCallLeave);
  app.post("/api/group-chats/:id/calls/:callId/end", handleGroupChatCallEnd);

  // Reports
  app.post("/api/group-chats/:id/report", handleGroupChatReport);
  app.get("/api/group-chats/:id/reports", handleGroupChatReports);
  app.post("/api/group-chats/:id/reports/:reportId/action", handleGroupChatReportAction);

  // Notifications
  app.get("/api/group-chats/:id/notifications", handleGroupChatNotifications);
  app.patch("/api/group-chats/:id/notifications", handleGroupChatNotifications);

  // Mark Read
  app.post("/api/group-chats/:id/read", handleGroupChatMarkRead);
}
