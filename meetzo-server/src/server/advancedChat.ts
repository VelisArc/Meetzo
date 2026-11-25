// Meetzo Advanced Chat Features Module
// Message reactions, replies/threading, disappearing messages, message editing, read receipts, chat folders, pinned messages

import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { deliverScheduledMessage } from "./chat.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;

// ---------------------------------------------------------------------------
// Message Reactions
// ---------------------------------------------------------------------------

export async function handleAddReaction(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const rl = await checkRateLimit(getDB(), `chat:reaction:${auth.uid}`, 100, 60_000);
  if (!rl.allowed) return err("Too many reactions. Slow down.", 429);

  const body = await c.req.json().catch(() => ({})) as { messageId: string; emoji: string };
  const { messageId, emoji } = body;

  if (!messageId || !emoji) return err("messageId and emoji required", 400);
  if (emoji.length > 8) return err("Emoji too long", 400);

  // Verify message exists and user has access to the match
  const message = await getDB().prepare("SELECT match_id FROM messages WHERE id = ?").bind(messageId).first<{ match_id: string }>();
  if (!message) return err("Message not found", 404);

  const match = await getDB().prepare("SELECT users FROM matches WHERE id = ?").bind(message.match_id).first<{ users: string }>();
  if (!match) return err("Match not found", 404);

  const users = JSON.parse(match.users) as string[];
  if (!users.includes(auth.uid)) return err("Not your match", 403);

  const id = crypto.randomUUID();
  const createdAt = nowIso();

  try {
    await getDB().prepare(`
      INSERT INTO message_reactions (id, message_id, uid, emoji, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).bind(id, messageId, auth.uid, emoji, createdAt).run();
  } catch (e: any) {
    if (e.message?.includes('UNIQUE')) {
      return err("Reaction already exists", 409);
    }
    throw e;
  }

  return json({ reaction: { id, messageId, uid: auth.uid, emoji, createdAt } });
}

export async function handleRemoveReaction(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const messageId = c.req.query("message_id");
  const emoji = c.req.query("emoji");
  if (!messageId || !emoji) return err("message_id and emoji required", 400);

  const message = await getDB().prepare("SELECT match_id FROM messages WHERE id = ?").bind(messageId).first<{ match_id: string }>();
  if (!message) return err("Message not found", 404);
  const membership = await getDB().prepare("SELECT 1 AS member FROM match_participants WHERE match_id = ? AND uid = ?")
    .bind(message.match_id, auth.uid).first<{ member: number }>();
  if (!membership) return err("Not your match", 403);

  const result = await getDB().prepare("DELETE FROM message_reactions WHERE message_id = ? AND uid = ? AND emoji = ?")
    .bind(messageId, auth.uid, emoji).run();

  if (Number(result.meta?.changes ?? 0) === 0) return err("Reaction not found", 404);

  return json({ ok: true });
}

export async function handleGetReactions(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const messageId = c.req.query("message_id");
  if (!messageId) return err("message_id required", 400);

  const message = await getDB().prepare("SELECT match_id FROM messages WHERE id = ?").bind(messageId).first<{ match_id: string }>();
  if (!message) return err("Message not found", 404);
  const membership = await getDB().prepare("SELECT 1 AS member FROM match_participants WHERE match_id = ? AND uid = ?")
    .bind(message.match_id, auth.uid).first<{ member: number }>();
  if (!membership) return err("Not your match", 403);

  const reactions = await getDB().prepare(`
    SELECT mr.*, p.full_name as user_name
    FROM message_reactions mr
    JOIN profiles p ON p.uid = mr.uid
    WHERE mr.message_id = ?
    ORDER BY mr.created_at
  `).bind(messageId).all<{ id: string; message_id: string; uid: string; emoji: string; created_at: string; user_name: string }>();

  // Group by emoji
  const grouped: Record<string, { emoji: string; count: number; users: Array<{ uid: string; name: string; createdAt: string }> }> = {};
  for (const r of reactions.results || []) {
    if (!grouped[r.emoji]) {
      grouped[r.emoji] = { emoji: r.emoji, count: 0, users: [] };
    }
    grouped[r.emoji].count++;
    grouped[r.emoji].users.push({ uid: r.uid, name: r.user_name, createdAt: r.created_at });
  }

  return json({ reactions: Object.values(grouped) });
}

// ---------------------------------------------------------------------------
// Message Replies / Threading
// ---------------------------------------------------------------------------

export async function handleReplyToMessage(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const rl = await checkRateLimit(getDB(), `chat:reply:${auth.uid}`, 30, 60_000);
  if (!rl.allowed) return err("Too many replies. Slow down.", 429);

  const body = await c.req.json().catch(() => ({})) as { parentMessageId?: string; content?: string; matchId?: string };
  const { parentMessageId, content, matchId } = body;

  if (typeof parentMessageId !== "string" || !parentMessageId || typeof content !== "string" || !content.trim() || content.length > 20_000 || typeof matchId !== "string" || !matchId) return err("parentMessageId, content, and matchId are required", 400);

  // Verify parent message exists and is in the same match
  const parentMsg = await getDB().prepare("SELECT match_id, sender_uid FROM messages WHERE id = ?").bind(parentMessageId).first<{ match_id: string; sender_uid: string }>();
  if (!parentMsg) return err("Parent message not found", 404);
  if (parentMsg.match_id !== matchId) return err("Parent message not in this match", 400);

  // Verify user is in the match
  const match = await getDB().prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
  if (!match) return err("Match not found", 404);
  let users: string[];
  try {
    const parsed: unknown = JSON.parse(match.users);
    if (!Array.isArray(parsed) || parsed.some((uid) => typeof uid !== "string")) return err("Match participants are invalid", 500);
    users = parsed;
  } catch {
    return err("Match participants are invalid", 500);
  }
  if (!users.includes(auth.uid)) return err("Not your match", 403);
  const recipientUid = users.find((uid) => uid !== auth.uid);
  if (!recipientUid) return err("Invalid match participants", 400);

  const messageId = crypto.randomUUID();
  const delivery = await deliverScheduledMessage({ matchId, senderUid: auth.uid, recipientUid, messageId, content, replyTo: parentMessageId });
  if (delivery === "retry") return err("Reply could not be delivered. Please retry.", 503);
  if (delivery === "rejected") return err("Reply is not allowed for this conversation", 403);
  const sentMessage = await getDB().prepare("SELECT timestamp FROM messages WHERE id = ? AND match_id = ? AND sender_uid = ?").bind(messageId, matchId, auth.uid).first<{ timestamp: string }>();
  if (!sentMessage) return err("Reply was delivered but could not be confirmed", 503);
  const timestamp = sentMessage.timestamp;

  // Create reply link
  const replyId = crypto.randomUUID();
  try {
    await getDB().prepare(`
    INSERT INTO message_replies (id, message_id, parent_message_id, match_id, sender_uid, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
    `).bind(replyId, messageId, parentMessageId, matchId, auth.uid, timestamp).run();
  } catch (error) {
    // The canonical reply_to field is already persisted with the message; this
    // secondary index must not cause clients to retry and send another reply.
    console.warn("reply thread index insert failed:", error instanceof Error ? error.message : String(error));
  }

  return json({ message: { id: messageId, matchId, senderUid: auth.uid, content, timestamp, replyTo: parentMessageId } });
}

export async function handleGetReplies(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const parentMessageId = c.req.query("parent_message_id");
  const matchId = c.req.query("match_id");
  if (!parentMessageId || !matchId) return err("parent_message_id and match_id required", 400);

  // Verify access
  const match = await getDB().prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
  if (!match) return err("Match not found", 404);
  const users = JSON.parse(match.users) as string[];
  if (!users.includes(auth.uid)) return err("Not your match", 403);

  const replies = await getDB().prepare(`
    SELECT mr.*, COALESCE(m.content, m.encrypted_content, '') as content, m.timestamp, m.sender_uid, p.full_name as sender_name
    FROM message_replies mr
    JOIN messages m ON m.id = mr.message_id
    JOIN profiles p ON p.uid = m.sender_uid
    WHERE mr.parent_message_id = ? AND mr.match_id = ?
    ORDER BY mr.created_at
  `).bind(parentMessageId, matchId).all<{ id: string; message_id: string; parent_message_id: string; match_id: string; sender_uid: string; created_at: string; content: string; timestamp: string; sender_name: string }>();

  return json({ replies: replies.results || [] });
}

// ---------------------------------------------------------------------------
// Disappearing Messages
// ---------------------------------------------------------------------------

export async function handleSetDisappearingMessages(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as { matchId: string; enabled: boolean; durationSeconds?: number };
  const { matchId, enabled, durationSeconds = 86400 } = body; // default 24 hours

  if (!matchId) return err("matchId required", 400);
  if (![60, 3600, 86400, 604800].includes(durationSeconds)) {
    return err("Invalid duration. Allowed: 60 (1min), 3600 (1hr), 86400 (24hr), 604800 (7days)", 400);
  }

  // Verify user is in the match
  const match = await getDB().prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
  if (!match) return err("Match not found", 404);
  const users = JSON.parse(match.users) as string[];
  if (!users.includes(auth.uid)) return err("Not your match", 403);

  const updatedAt = nowIso();

  if (enabled) {
    await getDB().prepare(`
      INSERT INTO disappearing_messages_config (match_id, enabled, duration_seconds, enabled_by_uid, enabled_at, updated_at)
      VALUES (?, 1, ?, ?, ?, ?)
      ON CONFLICT(match_id) DO UPDATE SET
        enabled = 1,
        duration_seconds = excluded.duration_seconds,
        enabled_by_uid = excluded.enabled_by_uid,
        updated_at = excluded.updated_at
    `).bind(matchId, durationSeconds, auth.uid, updatedAt, updatedAt).run();
  } else {
    await getDB().prepare("UPDATE disappearing_messages_config SET enabled = 0, updated_at = ? WHERE match_id = ?")
      .bind(updatedAt, matchId).run();
  }

  return json({ ok: true, enabled, durationSeconds });
}

export async function handleGetDisappearingConfig(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const matchId = c.req.query("match_id");
  if (!matchId) return err("match_id required", 400);

  const match = await getDB().prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
  if (!match) return err("Match not found", 404);
  const users = JSON.parse(match.users) as string[];
  if (!users.includes(auth.uid)) return err("Not your match", 403);

  const config = await getDB().prepare("SELECT * FROM disappearing_messages_config WHERE match_id = ?").bind(matchId).first<Record<string, unknown>>();

  return json({
    config: config || { match_id: matchId, enabled: 0, duration_seconds: 86400 }
  });
}

// ---------------------------------------------------------------------------
// Message Editing
// ---------------------------------------------------------------------------

export async function handleEditMessage(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const rl = await checkRateLimit(getDB(), `chat:edit:${auth.uid}`, 20, 60_000);
  if (!rl.allowed) return err("Too many edits. Slow down.", 429);

  const body = await c.req.json().catch(() => ({})) as { messageId: string; newContent: string; editReason?: string };
  const { messageId, newContent, editReason } = body;

  if (!messageId || !newContent) return err("messageId and newContent required", 400);
  if (newContent.length > 20000) return err("Message too long", 400);

  // Verify ownership
  const message = await getDB().prepare("SELECT sender_uid, match_id, COALESCE(content, encrypted_content, '') AS content FROM messages WHERE id = ?")
    .bind(messageId).first<{ sender_uid: string; match_id: string; content: string }>();
  if (!message) return err("Message not found", 404);
  if (message.sender_uid !== auth.uid) return err("Not your message", 403);

  // Store edit history
  const editId = crypto.randomUUID();
  const editedAt = nowIso();

  await getDB().prepare(`
    INSERT INTO message_edits (id, message_id, previous_content, edited_by_uid, edited_at, edit_reason)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(editId, messageId, message.content, auth.uid, editedAt, editReason || '').run();

  // Update message
  await getDB().prepare("UPDATE messages SET content = ?, encrypted_content = ?, edited = 1 WHERE id = ?")
    .bind(newContent, newContent, messageId).run();

  // Update match last_message if this was the last message
  await getDB().prepare("UPDATE matches SET last_message = ? WHERE id = ? AND last_message_at = (SELECT timestamp FROM messages WHERE id = ?)")
    .bind(newContent.slice(0, 200), message.match_id, messageId).run();

  return json({ ok: true, messageId, editedAt });
}

export async function handleGetMessageEdits(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const messageId = c.req.query("message_id");
  if (!messageId) return err("message_id required", 400);

  // Verify access
  const message = await getDB().prepare("SELECT match_id FROM messages WHERE id = ?").bind(messageId).first<{ match_id: string }>();
  if (!message) return err("Message not found", 404);

  const match = await getDB().prepare("SELECT users FROM matches WHERE id = ?").bind(message.match_id).first<{ users: string }>();
  if (!match) return err("Match not found", 404);
  const users = JSON.parse(match.users) as string[];
  if (!users.includes(auth.uid)) return err("Not your match", 403);

  const edits = await getDB().prepare(`
    SELECT me.*, p.full_name as editor_name
    FROM message_edits me
    JOIN profiles p ON p.uid = me.edited_by_uid
    WHERE me.message_id = ?
    ORDER BY me.edited_at DESC
  `).bind(messageId).all<{ id: string; message_id: string; previous_content: string; edited_by_uid: string; edited_at: string; edit_reason: string; editor_name: string }>();

  return json({ edits: edits.results || [] });
}

// ---------------------------------------------------------------------------
// Read Receipts
// ---------------------------------------------------------------------------

export async function handleMarkMessagesRead(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as { matchId: string; messageIds?: string[]; readUpToMessageId?: string };
  const { matchId, messageIds, readUpToMessageId } = body;

  if (!matchId) return err("matchId required", 400);

  // Verify access
  const match = await getDB().prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
  if (!match) return err("Match not found", 404);
  const users = JSON.parse(match.users) as string[];
  if (!users.includes(auth.uid)) return err("Not your match", 403);

  const readAt = nowIso();
  let count = 0;

  if (messageIds !== undefined) {
    if (!Array.isArray(messageIds) || messageIds.length > 100 || messageIds.some((id) => typeof id !== "string" || !id || id.length > 200)) {
      return err("messageIds must contain at most 100 valid IDs", 400);
    }
    const uniqueIds = [...new Set(messageIds)];
    if (uniqueIds.length > 0) {
      const result = await getDB().prepare(`
        INSERT OR IGNORE INTO message_read_receipts (message_id, uid, read_at)
        SELECT id, ?, ? FROM messages
        WHERE match_id = ? AND sender_uid <> ? AND id IN (${uniqueIds.map(() => "?").join(",")})
      `).bind(auth.uid, readAt, matchId, auth.uid, ...uniqueIds).run();
      count = Number(result.meta?.changes ?? 0);
    }
  } else if (readUpToMessageId) {
    const boundary = await getDB().prepare("SELECT timestamp FROM messages WHERE id = ? AND match_id = ?")
      .bind(readUpToMessageId, matchId).first<{ timestamp: string }>();
    if (!boundary) return err("Message not found in this match", 404);
    const result = await getDB().prepare(`
      INSERT OR IGNORE INTO message_read_receipts (message_id, uid, read_at)
      SELECT id, ?, ? FROM messages
      WHERE match_id = ? AND timestamp <= ? AND sender_uid <> ?
    `).bind(auth.uid, readAt, matchId, boundary.timestamp, auth.uid).run();
    count = Number(result.meta?.changes ?? 0);
  } else {
    return err("messageIds or readUpToMessageId required", 400);
  }

  // Remove only this member from the unread list while preserving every other
  // member, regardless of its position in the JSON array.
  await getDB().prepare(`
    UPDATE matches
    SET unread_by = (
      SELECT json_group_array(value)
      FROM json_each(CASE WHEN json_valid(matches.unread_by) THEN matches.unread_by ELSE '[]' END)
      WHERE value <> ?
    )
    WHERE id = ?
  `).bind(auth.uid, matchId).run();

  return json({ ok: true, markedCount: count });
}

export async function handleGetReadReceipts(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const messageId = c.req.query("message_id");
  if (!messageId) return err("message_id required", 400);

  // Verify access
  const message = await getDB().prepare("SELECT match_id, sender_uid FROM messages WHERE id = ?").bind(messageId).first<{ match_id: string; sender_uid: string }>();
  if (!message) return err("Message not found", 404);

  // Only sender can see read receipts for their messages
  if (message.sender_uid !== auth.uid) return err("Not your message", 403);

  const receipts = await getDB().prepare(`
    SELECT mrr.*, p.full_name as reader_name
    FROM message_read_receipts mrr
    JOIN profiles p ON p.uid = mrr.uid
    WHERE mrr.message_id = ?
    ORDER BY mrr.read_at DESC
  `).bind(messageId).all<{ message_id: string; uid: string; read_at: string; reader_name: string }>();

  return json({ receipts: receipts.results || [] });
}

// ---------------------------------------------------------------------------
// Chat Folders
// ---------------------------------------------------------------------------

export async function handleCreateChatFolder(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as { name: string; color?: string; icon?: string };
  const { name, color = '#6366f1', icon = 'folder' } = body;

  if (!name || name.length > 50) return err("Invalid folder name", 400);

  const maxOrder = await getDB().prepare("SELECT COALESCE(MAX(sort_order), -1) + 1 as next_order FROM chat_folders WHERE uid = ?").bind(auth.uid).first<{ next_order: number }>();

  const id = crypto.randomUUID();
  const createdAt = nowIso();

  await getDB().prepare(`
    INSERT INTO chat_folders (id, uid, name, color, icon, sort_order, is_system, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
  `).bind(id, auth.uid, name, color, icon, maxOrder?.next_order || 0, createdAt, createdAt).run();

  return json({ folder: { id, name, color, icon, sortOrder: maxOrder?.next_order || 0, isSystem: false, createdAt } });
}

export async function handleGetChatFolders(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const folders = await getDB().prepare(`
    SELECT cf.*, COUNT(cfm.match_id) as match_count
    FROM chat_folders cf
    LEFT JOIN chat_folder_members cfm ON cfm.folder_id = cf.id
    WHERE cf.uid = ?
    GROUP BY cf.id
    ORDER BY cf.sort_order, cf.name
  `).bind(auth.uid).all<{ id: string; uid: string; name: string; color: string; icon: string; sort_order: number; is_system: number; created_at: string; updated_at: string; match_count: number }>();

  return json({ folders: folders.results || [] });
}

export async function handleUpdateChatFolder(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const folderId = c.req.param("folderId");
  const body = await c.req.json().catch(() => ({})) as { name?: string; color?: string; icon?: string; sortOrder?: number };

  const updates: string[] = [];
  const params: unknown[] = [];

  if (body.name !== undefined) { updates.push("name = ?"); params.push(body.name); }
  if (body.color !== undefined) { updates.push("color = ?"); params.push(body.color); }
  if (body.icon !== undefined) { updates.push("icon = ?"); params.push(body.icon); }
  if (body.sortOrder !== undefined) { updates.push("sort_order = ?"); params.push(body.sortOrder); }

  if (updates.length === 0) return err("No updates provided", 400);

  updates.push("updated_at = ?");
  params.push(nowIso());
  params.push(folderId);
  params.push(auth.uid);

  const result = await getDB().prepare(`UPDATE chat_folders SET ${updates.join(", ")} WHERE id = ? AND uid = ?`).bind(...params).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Folder not found", 404);

  return json({ ok: true });
}

export async function handleDeleteChatFolder(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const folderId = c.req.param("folderId");

  const result = await getDB().prepare("DELETE FROM chat_folders WHERE id = ? AND uid = ? AND is_system = 0").bind(folderId, auth.uid).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Folder not found or is system folder", 404);

  // Also delete folder members
  await getDB().prepare("DELETE FROM chat_folder_members WHERE folder_id = ?").bind(folderId).run();

  return json({ ok: true });
}

export async function handleAddMatchToFolder(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const folderId = c.req.param("folderId");
  const body = await c.req.json().catch(() => ({})) as { matchId: string };
  const { matchId } = body;

  if (!matchId) return err("matchId required", 400);

  // Verify folder ownership
  const folder = await getDB().prepare("SELECT uid FROM chat_folders WHERE id = ?").bind(folderId).first<{ uid: string }>();
  if (!folder || folder.uid !== auth.uid) return err("Folder not found", 404);

  // Verify match access
  const match = await getDB().prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
  if (!match) return err("Match not found", 404);
  const users = JSON.parse(match.users) as string[];
  if (!users.includes(auth.uid)) return err("Not your match", 403);

  try {
    await getDB().prepare("INSERT INTO chat_folder_members (folder_id, match_id, added_at) VALUES (?, ?, ?)")
      .bind(folderId, matchId, nowIso()).run();
  } catch (e: any) {
    if (e.message?.includes('UNIQUE')) {
      return err("Match already in folder", 409);
    }
    throw e;
  }

  return json({ ok: true });
}

export async function handleRemoveMatchFromFolder(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const folderId = c.req.param("folderId");
  const matchId = c.req.query("match_id");
  if (!matchId) return err("match_id required", 400);

  // Verify folder ownership
  const folder = await getDB().prepare("SELECT uid FROM chat_folders WHERE id = ?").bind(folderId).first<{ uid: string }>();
  if (!folder || folder.uid !== auth.uid) return err("Folder not found", 404);

  await getDB().prepare("DELETE FROM chat_folder_members WHERE folder_id = ? AND match_id = ?").bind(folderId, matchId).run();

  return json({ ok: true });
}

// ---------------------------------------------------------------------------
// Pinned Messages
// ---------------------------------------------------------------------------

export async function handlePinMessage(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as { matchId: string; messageId: string; expiresAt?: string };
  const { matchId, messageId, expiresAt } = body;

  if (!matchId || !messageId) return err("matchId and messageId required", 400);

  // Verify access
  const match = await getDB().prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
  if (!match) return err("Match not found", 404);
  const users = JSON.parse(match.users) as string[];
  if (!users.includes(auth.uid)) return err("Not your match", 403);

  // Verify message exists in match
  const message = await getDB().prepare("SELECT id FROM messages WHERE id = ? AND match_id = ?").bind(messageId, matchId).first<{ id: string }>();
  if (!message) return err("Message not found in this match", 404);

  const id = crypto.randomUUID();
  const pinnedAt = nowIso();

  try {
    await getDB().prepare(`
      INSERT INTO pinned_messages (id, match_id, message_id, pinned_by_uid, pinned_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(id, matchId, messageId, auth.uid, pinnedAt, expiresAt || null).run();
  } catch (e: any) {
    if (e.message?.includes('UNIQUE')) {
      return err("Message already pinned", 409);
    }
    throw e;
  }

  return json({ pinned: { id, matchId, messageId, pinnedBy: auth.uid, pinnedAt, expiresAt } });
}

export async function handleUnpinMessage(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const matchId = c.req.query("match_id");
  const messageId = c.req.query("message_id");
  if (!matchId || !messageId) return err("match_id and message_id required", 400);

  // Verify access
  const match = await getDB().prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
  if (!match) return err("Match not found", 404);
  const users = JSON.parse(match.users) as string[];
  if (!users.includes(auth.uid)) return err("Not your match", 403);

  await getDB().prepare("DELETE FROM pinned_messages WHERE match_id = ? AND message_id = ?").bind(matchId, messageId).run();

  return json({ ok: true });
}

export async function handleGetPinnedMessages(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const matchId = c.req.query("match_id");
  if (!matchId) return err("match_id required", 400);

  // Verify access
  const match = await getDB().prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
  if (!match) return err("Match not found", 404);
  const users = JSON.parse(match.users) as string[];
  if (!users.includes(auth.uid)) return err("Not your match", 403);

  const pinned = await getDB().prepare(`
    SELECT pm.*, COALESCE(m.content, m.encrypted_content, '') as content, m.timestamp, m.sender_uid, p.full_name as sender_name, p2.full_name as pinned_by_name
    FROM pinned_messages pm
    JOIN messages m ON m.id = pm.message_id
    JOIN profiles p ON p.uid = m.sender_uid
    JOIN profiles p2 ON p2.uid = pm.pinned_by_uid
    WHERE pm.match_id = ? AND (pm.expires_at IS NULL OR pm.expires_at > ?)
    ORDER BY pm.pinned_at DESC
  `).bind(matchId, nowIso()).all<{ id: string; match_id: string; message_id: string; pinned_by_uid: string; pinned_at: string; expires_at: string; content: string; timestamp: string; sender_uid: string; sender_name: string; pinned_by_name: string }>();

  return json({ pinned: pinned.results || [] });
}

// ---------------------------------------------------------------------------
// Chat Themes
// ---------------------------------------------------------------------------

export async function handleSetChatTheme(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as {
    matchId?: string;
    themeName: string;
    backgroundType: 'solid' | 'gradient' | 'image' | 'pattern';
    backgroundValue: string;
    bubbleColors?: { sent: string; received: string };
    fontFamily?: string;
    fontSize?: number;
    isDefault?: boolean;
  };

  const { matchId, themeName, backgroundType, backgroundValue, bubbleColors, fontFamily, fontSize, isDefault = false } = body;

  if (!themeName) return err("themeName required", 400);

  const id = crypto.randomUUID();
  const createdAt = nowIso();

  // If setting as default, unset other defaults
  if (isDefault) {
    await getDB().prepare("UPDATE chat_themes SET is_default = 0 WHERE uid = ? AND (match_id = ? OR match_id IS NULL)").bind(auth.uid, matchId || null).run();
  }

  await getDB().prepare(`
    INSERT INTO chat_themes (id, uid, match_id, theme_name, background_type, background_value, bubble_colors_json, font_family, font_size, is_default, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid, IFNULL(match_id, ''), theme_name) DO UPDATE SET
      background_type = excluded.background_type,
      background_value = excluded.background_value,
      bubble_colors_json = excluded.bubble_colors_json,
      font_family = excluded.font_family,
      font_size = excluded.font_size,
      is_default = excluded.is_default,
      updated_at = excluded.updated_at
  `).bind(id, auth.uid, matchId || null, themeName, backgroundType, backgroundValue, JSON.stringify(bubbleColors || {}), fontFamily || null, fontSize || 16, isDefault ? 1 : 0, createdAt, createdAt).run();

  return json({ theme: { id, matchId, themeName, backgroundType, backgroundValue, bubbleColors, fontFamily, fontSize, isDefault, createdAt } });
}

export async function handleGetChatThemes(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const matchId = c.req.query("match_id");

  const themes = await getDB().prepare(`
    SELECT * FROM chat_themes
    WHERE uid = ? AND (match_id = ? OR match_id IS NULL)
    ORDER BY is_default DESC, created_at DESC
  `).bind(auth.uid, matchId || null).all<Record<string, unknown>>();

  return json({ themes: themes.results || [] });
}

export async function handleDeleteChatTheme(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const themeId = c.req.param("themeId");

  const result = await getDB().prepare("DELETE FROM chat_themes WHERE id = ? AND uid = ?").bind(themeId, auth.uid).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Theme not found", 404);

  return json({ ok: true });
}

// ---------------------------------------------------------------------------
// Voice Message Metadata
// ---------------------------------------------------------------------------

export async function handleUpdateVoiceMetadata(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as {
    messageId: string;
    durationSeconds: number;
    waveformData?: number[];
    transcription?: string;
    transcriptionLanguage?: string;
    translation?: Record<string, string>;
    transcriptionStatus?: 'pending' | 'processing' | 'completed' | 'failed';
  };

  const { messageId, durationSeconds, waveformData, transcription, transcriptionLanguage, translation, transcriptionStatus = 'completed' } = body;

  if (!messageId || !durationSeconds) return err("messageId and durationSeconds required", 400);

  // Verify ownership
  const message = await getDB().prepare("SELECT sender_uid FROM messages WHERE id = ?").bind(messageId).first<{ sender_uid: string }>();
  if (!message) return err("Message not found", 404);
  if (message.sender_uid !== auth.uid) return err("Not your message", 403);

  const modelVersion = "whisper-v1.0";
  const processedAt = transcriptionStatus === 'completed' ? nowIso() : null;

  await getDB().prepare(`
    INSERT INTO voice_message_metadata (message_id, duration_seconds, waveform_data_json, transcription, transcription_language, translation_json, transcription_status, processed_at, model_version)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(message_id) DO UPDATE SET
      duration_seconds = excluded.duration_seconds,
      waveform_data_json = excluded.waveform_data_json,
      transcription = excluded.transcription,
      transcription_language = excluded.transcription_language,
      translation_json = excluded.translation_json,
      transcription_status = excluded.transcription_status,
      processed_at = excluded.processed_at,
      model_version = excluded.model_version
  `).bind(
    messageId, durationSeconds,
    waveformData ? JSON.stringify(waveformData) : null,
    transcription || null,
    transcriptionLanguage || null,
    translation ? JSON.stringify(translation) : null,
    transcriptionStatus,
    processedAt,
    modelVersion
  ).run();

  return json({ ok: true });
}

export async function handleGetVoiceMetadata(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const messageId = c.req.query("message_id");
  if (!messageId) return err("message_id required", 400);

  // Verify access
  const message = await getDB().prepare("SELECT match_id FROM messages WHERE id = ?").bind(messageId).first<{ match_id: string }>();
  if (!message) return err("Message not found", 404);

  const match = await getDB().prepare("SELECT users FROM matches WHERE id = ?").bind(message.match_id).first<{ users: string }>();
  if (!match) return err("Match not found", 404);
  const users = JSON.parse(match.users) as string[];
  if (!users.includes(auth.uid)) return err("Not your match", 403);

  const metadata = await getDB().prepare("SELECT * FROM voice_message_metadata WHERE message_id = ?").bind(messageId).first<Record<string, unknown>>();

  return json({ metadata: metadata || null });
}

// ---------------------------------------------------------------------------
// Chat Export
// ---------------------------------------------------------------------------

export async function handleRequestChatExport(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  return err("Chat export is unavailable until its background export worker is configured", 503);
}

export async function handleGetChatExportStatus(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const exportId = c.req.param("exportId");

  const exportRecord = await getDB().prepare("SELECT * FROM chat_exports WHERE id = ? AND uid = ?").bind(exportId, auth.uid).first<Record<string, unknown>>();
  if (!exportRecord) return err("Export not found", 404);

  return json({ export: exportRecord });
}

// ---------------------------------------------------------------------------
// Message Search (FTS)
// ---------------------------------------------------------------------------

export async function handleSearchMessages(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const query = c.req.query("q")?.trim();
  const matchId = c.req.query("match_id");
  const requestedLimit = Number.parseInt(c.req.query("limit") || "20", 10);
  const requestedOffset = Number.parseInt(c.req.query("offset") || "0", 10);
  const limit = Number.isFinite(requestedLimit) ? Math.max(1, Math.min(100, requestedLimit)) : 20;
  const offset = Number.isFinite(requestedOffset) ? Math.max(0, requestedOffset) : 0;

  if (!query || query.length < 2 || query.length > 100) return err("Query must be between 2 and 100 characters", 400);
  const searchExpression = `"${query.replaceAll('"', '""')}"`;
  let matchIds: string[];

  let sql = `
    SELECT mfts.message_id, mfts.match_id, mfts.sender_uid, mfts.content, mfts.rank,
           m.timestamp, m.sender_uid as msg_sender_uid
    FROM messages_fts mfts
    JOIN messages m ON m.id = mfts.message_id
    WHERE mfts.content MATCH ?
  `;
  const params: unknown[] = [searchExpression];

  if (matchId) {
    const membership = await getDB().prepare("SELECT 1 AS member FROM match_participants WHERE match_id = ? AND uid = ?")
      .bind(matchId, auth.uid).first<{ member: number }>();
    if (!membership) return err("Match not found or not yours", 404);
    matchIds = [matchId];

    sql += " AND mfts.match_id = ?";
    params.push(matchId);
  } else {
    // Query the participant relation instead of substring matching serialized
    // UIDs, which could accidentally include another member's conversation.
    const userMatches = await getDB().prepare("SELECT match_id FROM match_participants WHERE uid = ?")
      .bind(auth.uid).all<{ match_id: string }>();
    matchIds = userMatches.results?.map((m) => m.match_id) || [];
    if (matchIds.length === 0) return json({ results: [], total: 0 });

    sql += ` AND mfts.match_id IN (${matchIds.map(() => '?').join(',')})`;
    params.push(...matchIds);
  }

  sql += " ORDER BY mfts.rank LIMIT ? OFFSET ?";
  params.push(limit, offset);

  const results = await getDB().prepare(sql).bind(...params).all<{ message_id: string; match_id: string; sender_uid: string; content: string; rank: number; timestamp: string; msg_sender_uid: string }>();

  // Get total count
  let countSql = `SELECT COUNT(*) as total FROM messages_fts WHERE content MATCH ?`;
  const countParams: unknown[] = [searchExpression];
  if (matchId) {
    countSql += " AND match_id = ?";
    countParams.push(matchId);
  } else {
    if (matchIds.length > 0) {
      countSql += ` AND match_id IN (${matchIds.map(() => '?').join(',')})`;
      countParams.push(...matchIds);
    }
  }
  const countResult = await getDB().prepare(countSql).bind(...countParams).first<{ total: number }>();

  return json({
    results: results.results || [],
    total: countResult?.total || 0,
    limit,
    offset
  });
}

// ---------------------------------------------------------------------------
// Register Routes
// ---------------------------------------------------------------------------

export function registerAdvancedChatRoutes(app: any): void {
  // Reactions
  app.post("/api/chat/reactions", handleAddReaction);
  app.delete("/api/chat/reactions", handleRemoveReaction);
  app.get("/api/chat/reactions", handleGetReactions);

  // Replies/Threading
  app.post("/api/chat/replies", handleReplyToMessage);
  app.get("/api/chat/replies", handleGetReplies);

  // Disappearing Messages
  app.put("/api/chat/disappearing", handleSetDisappearingMessages);
  app.get("/api/chat/disappearing", handleGetDisappearingConfig);

  // Message Editing
  app.put("/api/chat/messages/:messageId/edit", handleEditMessage);
  app.get("/api/chat/messages/:messageId/edits", handleGetMessageEdits);

  // Read Receipts
  app.post("/api/chat/read-receipts", handleMarkMessagesRead);
  app.get("/api/chat/read-receipts", handleGetReadReceipts);

  // Chat Folders
  app.post("/api/chat/folders", handleCreateChatFolder);
  app.get("/api/chat/folders", handleGetChatFolders);
  app.put("/api/chat/folders/:folderId", handleUpdateChatFolder);
  app.delete("/api/chat/folders/:folderId", handleDeleteChatFolder);
  app.post("/api/chat/folders/:folderId/matches", handleAddMatchToFolder);
  app.delete("/api/chat/folders/:folderId/matches", handleRemoveMatchFromFolder);

  // Pinned Messages
  app.post("/api/chat/pinned", handlePinMessage);
  app.delete("/api/chat/pinned", handleUnpinMessage);
  app.get("/api/chat/pinned", handleGetPinnedMessages);

  // Chat Themes
  app.post("/api/chat/themes", handleSetChatTheme);
  app.get("/api/chat/themes", handleGetChatThemes);
  app.delete("/api/chat/themes/:themeId", handleDeleteChatTheme);

  // Voice Messages
  app.put("/api/chat/voice-metadata", handleUpdateVoiceMetadata);
  app.get("/api/chat/voice-metadata", handleGetVoiceMetadata);

  // Chat Export
  app.post("/api/chat/exports", handleRequestChatExport);
  app.get("/api/chat/exports/:exportId", handleGetChatExportStatus);

  // Message Search
  app.get("/api/chat/search", handleSearchMessages);
}
