import { WebSocket, WebSocketServer } from "ws";
import { createHash, randomUUID } from "node:crypto";
import { getDB } from "./env.js";
import { resolveRealtimeMatchAccess, visibleRealtimePartners, realtimeVisibility } from "./realtimeAccess.js";
import { config } from "../config.js";
import { verifyGoogleIdToken } from "../firebase/firebaseAdmin.js";
import { verifyAccessToken } from "./jwt.js";
import { accountAllowsSession, accountRestricted, isProfileSetupComplete, readSessionAccount } from "./accountAccess.js";
import { nowIso } from "../shared/common.js";
import { recordGamificationActivity } from "./gamification.js";
import { emitWebhookEvent } from "./webhookDeliveries.js";
import { recordAccountActivity } from "./activityLog.js";
import { enqueuePushNotification } from "./pushDispatch.js";

// ---------------------------------------------------------------------------
// Chat server - ports the Durable Objects logic to Node.js
// ---------------------------------------------------------------------------

const SOCKET_LIMIT_CONFIG = Number(process.env.CHAT_MAX_SOCKETS);
const MAX_SOCKETS = Number.isSafeInteger(SOCKET_LIMIT_CONFIG) && SOCKET_LIMIT_CONFIG >= 100 && SOCKET_LIMIT_CONFIG <= 450
  ? SOCKET_LIMIT_CONFIG
  : 400;
const MAX_SOCKETS_PER_UID = 5;
const MAX_PENDING_WS_MESSAGES = 8;
const MAX_WS_FRAMES_PER_MIN = 600;
const HEARTBEAT_INTERVAL_MS = 25_000;
const HEARTBEAT_TIMEOUT_MS = 60_000;
const AUTH_DEADLINE_MS = 10_000;
const MAX_AUTH_ATTEMPTS = 3;
const AUTH_ATTEMPT_WINDOW_MS = 60_000;
const MAX_SEND_PER_MIN = 40;
const MATCH_ACCESS_CACHE_MS = 30_000;
const NOTIFY_COOLDOWN_MS = 30_000;
const NOTIFY_DAILY_CAP = 100;
const PLAN_CACHE_TTL_MS = 5 * 60 * 1000;
// Match the default shown in the Privacy Control Center. Free users must not
// lose chat history after a day just because they have not changed settings.
const FREE_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const PREMIUM_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const MAX_MESSAGES_PER_MATCH = 1000;
const MAX_MESSAGE_CONTENT = 20_000;
const MAX_LEGACY_MIGRATION_BATCH = 100;
const MESSAGE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

const ALLOWED_WS_ORIGINS = new Set([
  "https://meetzo.online",
  "https://www.meetzo.online",
  "http://localhost:3000",
  "http://localhost:3001",
  "http://localhost",
  "https://localhost",
  "capacitor://localhost",
  "ionic://localhost",
]);

function isAllowedWsOrigin(origin: string | null): boolean {
  if (!origin) return true;
  if (ALLOWED_WS_ORIGINS.has(origin)) return true;
  try {
    const host = new URL(origin).hostname;
    if (host.endsWith(".meetzo.online")) return true;
  } catch {}
  return false;
}

/**
 * Low-confidence scam indicators only create a human-review signal. Content is
 * never copied into the moderation database, messages are still delivered, and
 * this path cannot suspend or ban an account.
 */
async function recordMessageTrustSignals(uid: string, matchId: string, content: string): Promise<void> {
  const normalized = content.normalize("NFKC").toLowerCase();
  if (normalized.startsWith("{\"type\":\"audio\"") || normalized.startsWith("{\"type\":\"image\"")) return;
  const asks = /\b(send|share|give|tell|pay|transfer|deposit|invest|buy)\b/i.test(normalized);
  const findings: Array<{ code: string; severity: number }> = [];
  if (asks && /\b(otp|one[- ]time password|verification code|password|bank details|upi pin|card number)\b/i.test(normalized)) findings.push({ code: "credential_request", severity: 5 });
  if (asks && /\b(crypto|bitcoin|gift card|investment|trading profit|loan|wire transfer|upi id)\b/i.test(normalized)) findings.push({ code: "financial_request", severity: 4 });
  if (/\b(whatsapp|telegram|signal app)\b/i.test(normalized) && /\b(move|switch|continue|contact|message|chat|add me)\b/i.test(normalized)) findings.push({ code: "off_platform_contact", severity: 2 });
  if (!findings.length) return;

  const db = getDB();
  for (const finding of findings) {
    try {
      const day = new Date().toISOString().slice(0, 10);
      const digest = createHash("sha256").update(`${uid}:${matchId}:${finding.code}:${day}`).digest("hex");
      const prior = await db.prepare("SELECT id FROM moderation_signals WHERE uid=? AND source='message' AND signal_code=? AND evidence_hash=? AND status='open' LIMIT 1")
        .bind(uid, finding.code, digest).first<{ id: string }>();
      if (prior) continue;
      const count = await db.prepare("SELECT COUNT(*) AS count FROM moderation_signals WHERE uid=? AND source='message' AND datetime(created_at) >= datetime('now','-30 days')")
        .bind(uid).first<{ count: number }>();
      const severity = Math.min(5, finding.severity + (Number(count?.count || 0) >= 4 ? 1 : 0));
      await db.prepare(`INSERT INTO moderation_signals(id,uid,source,signal_code,severity,evidence_hash,context_id,status,created_at)
        VALUES(?,?,'message',?,?,?,?, 'open',?)`)
        .bind(randomUUID(), uid, finding.code, severity, digest, matchId, nowIso()).run();
    } catch (error) {
      console.warn("message trust signal could not be recorded:", error instanceof Error ? error.name : "unknown");
    }
  }
}

// In-memory stores (in production, could use Redis for multi-instance)
type ChatSocket = WebSocket & { attachment?: SocketAttachment };
const sockets = new Map<string, ChatSocket>();
const wsById = new Map<string, ChatSocket>();
const planCache = new Map<string, { tier: string; at: number; stale: boolean }>();
const sendLimits = new Map<string, number[]>();
const authAttempts = new Map<string, { count: number; firstAttempt: number }>();
/** Lifetime counter per socket: an authenticated socket re-authing forever is a
 *  JWKS-fetch oracle, so only a handful of verifications are allowed per connection. */
const authLifetimeCounts = new Map<string, number>();
const MAX_AUTH_LIFETIME = 5;
const notifyLog = new Map<string, number>();
const notifyDaily = new Map<string, { day: string; count: number }>();
const matchAccessCache = new Map<string, { users: string[]; at: number }>();

interface SocketAttachment {
  socketId: string;
  uid: string | null;
  lastSeen: number;
  authDeadline: number;
  version?: number;
  sid?: string;
}

interface ChatMessage {
  id: string;
  senderUid: string;
  content: string;
  replyTo: string | null;
  timestamp: string;
  expiresAt: string | null;
  reactions: Record<string, string>;
  read: boolean;
  readBy: string[];
  edited: boolean;
  deletedBy: string[];
}

const conversations = new Map<string, ChatMessage[]>();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function logEvent(level: string, event: string, fields: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ level, event, ...fields, ts: new Date().toISOString() }));
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function internalApiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, { ...init, signal: init.signal || AbortSignal.timeout(10_000) });
}

function evictOldest(map: Map<string, unknown>): void {
  const oldest = map.keys().next().value;
  if (oldest !== undefined) map.delete(oldest);
}

function checkLimit(uid: string, bucket: string, max: number, windowMs: number): boolean {
  const key = `${uid}:${bucket}`;
  const now = Date.now();
  let arr = sendLimits.get(key) || [];
  arr = arr.filter((t) => now - t < windowMs);
  if (arr.length >= max) {
    sendLimits.set(key, arr);
    return false;
  }
  arr.push(now);
  sendLimits.set(key, arr);
  if (sendLimits.size > 5000) evictOldest(sendLimits);
  return true;
}

// ---------------------------------------------------------------------------
// Authorization oracles
// ---------------------------------------------------------------------------

function socketSessionIsActive(ws: ChatSocket): boolean {
  const attachment = ws.attachment;
  if (!attachment?.uid) return true;
  try {
    const account = readSessionAccount(attachment.uid, attachment.sid);
    if (accountAllowsSession(account, attachment.version ?? 0, attachment.sid)) return true;
    const restricted = accountRestricted(account);
    closeWs(ws, restricted ? 4003 : 4001, restricted ? "account_suspended" : "session_revoked");
  } catch {
    closeWs(ws, 1011, "account_check_failed");
  }
  return false;
}

async function hasMatchAccess(matchId: string, uid: string, targetUid = "", scope: "chat" | "call" = "chat"): Promise<boolean> {
  try {
    const users = await resolveRealtimeMatchAccess(matchId, uid, targetUid, scope);
    if (!users) { matchAccessCache.delete(matchId); return false; }
    matchAccessCache.set(matchId, { users, at: Date.now() });
    return true;
  } catch { matchAccessCache.delete(matchId); return false; }
}

async function getPartners(uid: string): Promise<Set<string>> {
  return visibleRealtimePartners(uid);
}

async function sendPresenceToPartners(uid: string, online: boolean): Promise<void> {
  try {
    const visibility = await realtimeVisibility(uid);
    const lastSeenAt = nowIso();
    try {
      await getDB().prepare("UPDATE profiles SET last_seen_at = ? WHERE uid = ?").bind(lastSeenAt, uid).run();
    } catch { /* non-fatal */ }
    if (!visibility.online) return;
    const partners = await getPartners(uid);
    for (const p of partners) sendToUid(p, "presence_update", { uid, online, lastSeenAt: visibility.lastSeen ? lastSeenAt : null });
  } catch {}
}

/** Clear previously visible presence immediately when a privacy setting changes. */
export async function notifyPresencePolicyChanged(uid: string): Promise<void> {
  try {
    const policy = await realtimeVisibility(uid);
    const partners = await getPartners(uid);
    const row = await getDB().prepare("SELECT last_seen_at FROM profiles WHERE uid=?").bind(uid)
      .first<{ last_seen_at: string | null }>();
    const online = policy.online && countSocketsForUid(uid) > 0;
    for (const partner of partners) sendToUid(partner, "presence_update", {
      uid, online, lastSeenAt: policy.lastSeen ? row?.last_seen_at ?? null : null,
    });
  } catch (error) { console.warn("presence policy notification failed:", error instanceof Error ? error.name : "unknown"); }
}

async function resolveTier(uid: string): Promise<string> {
  if (!config.internalApiUrl) return "free";
  const cached = planCache.get(uid);
  if (cached && Date.now() - cached.at < (cached.stale ? 5_000 : PLAN_CACHE_TTL_MS)) {
    return cached.tier || "free";
  }
  try {
    const res = await internalApiFetch(`${config.internalApiUrl}/api/internal/plan-tier/${encodeURIComponent(uid)}`, {
      headers: { "x-internal-secret": config.internalSecret },
    });
    if (!res.ok) throw new Error("plan tier fetch failed");
    const data = await res.json() as { tier?: string };
    const tier = data?.tier || "free";
    planCache.set(uid, { tier, at: Date.now(), stale: false });
    return tier;
  } catch {
    planCache.set(uid, { tier: "free", at: Date.now(), stale: true });
    return "free";
  }
}

async function resolveTtlMs(uid: string): Promise<number | null> {
  const tier = await resolveTier(uid);
  const planTtl = tier === "free" ? FREE_TTL_MS : PREMIUM_TTL_MS;
  try {
    const row = await getDB().prepare("SELECT chat_retention_days FROM user_privacy_preferences WHERE uid=?")
      .bind(uid).first<{ chat_retention_days: number }>();
    if (!row) return planTtl;
    const retentionDays = Number(row.chat_retention_days);
    if (retentionDays === 3650) return null;
    return Number.isInteger(retentionDays) && retentionDays >= 30 && retentionDays <= 365
      ? retentionDays * 24 * 60 * 60_000
      : planTtl;
  } catch {
    // A rolling deploy can run a chat worker before the privacy migration.
    return planTtl;
  }
}

/** Durable scheduled sends use the same access, plaintext persistence,
 * idempotency, preview, realtime delivery, and push path as a live composer. */
export async function deliverScheduledMessage(input: {
  matchId: string; senderUid: string; recipientUid: string; messageId: string; content: string; replyTo?: string | null;
}): Promise<"delivered" | "retry" | "rejected"> {
  const { matchId, senderUid, recipientUid, messageId, content } = input;
  const replyTo = input.replyTo ?? null;
  if (!MESSAGE_ID_RE.test(messageId) || !content || content.length > MAX_MESSAGE_CONTENT) return "rejected";
  if (!(await hasMatchAccess(matchId, senderUid, recipientUid))) return "rejected";
  try {
    const blocked = await getDB().prepare("SELECT 1 FROM blocks WHERE (blocker_uid=? AND blocked_uid=?) OR (blocker_uid=? AND blocked_uid=?) LIMIT 1")
      .bind(senderUid, recipientUid, recipientUid, senderUid).first();
    if (blocked) return "rejected";
    const timestamp = nowIso();
    const ttlMs = await resolveTtlMs(senderUid);
    const message: ChatMessage = {
      id: messageId, senderUid, content, replyTo, timestamp,
      expiresAt: ttlMs === null ? null : new Date(Date.now() + ttlMs).toISOString(),
      reactions: {}, read: false, readBy: [], edited: false, deletedBy: [],
    };
    const persisted = await persistNewMessage(matchId, message);
    if (persisted === "failed") return "retry";
    if (persisted === "conflict") return "rejected";
    const eventTimestamp = persisted === "inserted"
      ? timestamp
      : (await getDB().prepare("SELECT timestamp FROM messages WHERE id = ?").bind(messageId).first<{ timestamp: string }>())?.timestamp || timestamp;
    await emitWebhookEvent("chat.message.created", { id: messageId, matchId, senderUid, timestamp: eventTimestamp },
      [senderUid, recipientUid], `chat.message.created:${messageId}`)
      .catch((error) => console.warn("chat webhook could not be queued:", error instanceof Error ? error.name : "unknown"));
    if (persisted === "inserted") {
      const messages = await loadConversation(matchId);
      if (!messages.some((row) => row.id === messageId)) messages.push(message);
      await touchMatch(matchId, recipientUid, formatChatPreview(content));
      const wire = { id: messageId, matchId, senderUid, content, replyTo, timestamp, read: false };
      const sent = sendToUid(recipientUid, "new_message", wire);
      sendToUid(senderUid, "new_message", wire);
      if (sent === 0) await pushForUid(recipientUid, matchId, senderUid, messageId);
    }
    return "delivered";
  } catch {
    return "retry";
  }
}

function canNotify(key: string): boolean {
  const now = Date.now();
  const last = notifyLog.get(key) || 0;
  if (now - last < NOTIFY_COOLDOWN_MS) return false;
  notifyLog.set(key, now);
  if (notifyLog.size > 2000) evictOldest(notifyLog);
  return true;
}

function canNotifyToday(uid: string): boolean {
  const day = new Date().toISOString().slice(0, 10);
  const entry = notifyDaily.get(uid);
  if (!entry || entry.day !== day) {
    notifyDaily.set(uid, { day, count: 1 });
    return true;
  }
  entry.count++;
  return entry.count <= NOTIFY_DAILY_CAP;
}

async function notifyTelegramChat(uid: string, senderUid: string, matchId: string, preview: string, messageId: string): Promise<void> {
  try {
    if (!config.internalApiUrl) return;
    if (!canNotify(`cooldown:${uid}:${matchId}`)) return;
    if (!canNotifyToday(uid)) return;

    const res = await internalApiFetch(`${config.internalApiUrl}/api/internal/notify-chat?uid=${encodeURIComponent(uid)}&sender=${encodeURIComponent(senderUid)}`, {
      headers: { "x-internal-secret": config.internalSecret },
    });
    if (!res.ok) return;
    const data = await res.json() as { chatId?: number };
    if (typeof data?.chatId !== "number") return;

    const who = "Someone";
    let body = "sent you a message";
    if (preview.startsWith('{"type":"image"')) body = "sent you a photo";
    else if (preview.startsWith('{"type":"audio"')) body = "sent you a voice note";

    await internalApiFetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: data.chatId, text: `💬 *${who}:*\n${body}` }),
    });
  } catch {}
}

async function pushForUid(uid: string, matchId: string, fromUid: string, messageId: string): Promise<void> {
  try {
    if (!canNotify(`push:${uid}:${matchId}`)) return;
    if (!canNotifyToday(uid)) return;
    const jobId = `chat-push:${createHash("sha256").update(JSON.stringify([uid, matchId, messageId])).digest("hex")}`;
    await enqueuePushNotification({ toUid: uid, kind: "chat", fromUid, matchId }, jobId);
  } catch (error) {
    console.warn("[chat_push_enqueue_failed]", { uid, code: error instanceof Error ? error.name : "unknown" });
  }
}

async function touchMatch(matchId: string, targetUid: string, lastMessage = ""): Promise<void> {
  try {
    await internalApiFetch(`${config.internalApiUrl}/api/internal/touch-match`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-internal-secret": config.internalSecret },
      body: JSON.stringify({ matchId, targetUid, lastMessage }),
    });
  } catch {}
}

async function updateLegacyMatchPreview(matchId: string, messageId: string, messageAt: string, lastMessage: string): Promise<void> {
  try {
    await internalApiFetch(`${config.internalApiUrl}/api/internal/migrate-chat-preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-internal-secret": config.internalSecret },
      body: JSON.stringify({ matchId, messageId, messageAt, lastMessage }),
    });
  } catch {}
}

function isLegacyEncryptedEnvelope(content: string): boolean {
  if (!content || content.charCodeAt(0) !== 123) return false;
  try {
    const value = JSON.parse(content);
    return value?.e2ee === 1 && typeof value.c === "string" && typeof value.iv === "string"
      && (typeof value.k === "string" || Array.isArray(value.k) || (value.k && typeof value.k === "object"));
  } catch {
    return false;
  }
}

function formatChatPreview(content: string): string {
  if (isLegacyEncryptedEnvelope(content)) return "Earlier message";
  let preview = content.slice(0, 250);
  try {
    const parsed = JSON.parse(content);
    if (parsed && typeof parsed === "object" && typeof parsed.type === "string") {
      if (parsed.type === "image") {
        const caption = typeof parsed.caption === "string" ? parsed.caption.trim() : "";
        preview = caption ? `🖼️ ${caption}` : "🖼️ Photo";
      } else if (parsed.type === "audio") {
        const secs = Math.max(0, Math.round(Number(parsed.duration) || 0));
        preview = `🎵 Voice message • ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
      } else if (parsed.type === "call_record") {
        const kind = parsed.callType === "video" ? "Video call" : "Voice call";
        const secs = Math.max(0, Math.round(Number(parsed.duration) || 0));
        const duration = secs > 0 ? ` • ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}` : "";
        preview = parsed.status === "missed" ? `📞 Missed ${kind.toLowerCase()}`
          : parsed.status === "declined" ? `📞 Declined ${kind.toLowerCase()}` : `📞 ${kind}${duration}`;
      }
    }
  } catch {}
  return preview;
}

function toWire(msg: ChatMessage) {
  return {
    id: msg.id,
    senderUid: msg.senderUid,
    content: msg.content,
    replyTo: msg.replyTo,
    reactions: msg.reactions,
    timestamp: msg.timestamp,
    expiresAt: msg.expiresAt,
    read: msg.read,
    readBy: msg.readBy,
    edited: msg.edited,
    deletedBy: msg.deletedBy,
  };
}

function getConversation(matchId: string): ChatMessage[] {
  if (!conversations.has(matchId)) conversations.set(matchId, []);
  return conversations.get(matchId)!;
}

/** In-flight database loads, so one conversation is read at most once. */
const conversationLoads = new Map<string, Promise<ChatMessage[]>>();

/**
 * Loads a conversation from the database on first access. The in-memory Map is
 * a write-through cache: messages are persisted to the `messages` table so
 * history survives a restart instead of vanishing with the process.
 *
 * Both participants connecting at the same moment (or a history request racing
 * a first message) used to read the table twice and each call `set()` — the
 * second array replaced the first, and any message already appended to the
 * orphaned one disappeared from the live thread until the next restart.
 */
async function loadConversation(matchId: string): Promise<ChatMessage[]> {
  const cached = conversations.get(matchId);
  if (cached) return cached;
  const pending = conversationLoads.get(matchId);
  if (pending) return pending;
  const load = loadConversationFromDb(matchId).finally(() => conversationLoads.delete(matchId));
  conversationLoads.set(matchId, load);
  return load;
}

async function loadConversationFromDb(matchId: string): Promise<ChatMessage[]> {
  const db = getDB();
  try {
    // `content` is canonical. encrypted_content remains a plaintext mirror for
    // rollback compatibility with older clients until the rollout is complete.
    const rows = await db.prepare(
      `SELECT id, sender_uid, COALESCE(content, encrypted_content, '') AS content, timestamp, expires_at, reply_to,
              reactions, read, read_by, edited, deleted_by
       FROM messages WHERE match_id = ? ORDER BY timestamp DESC LIMIT ?`
    ).bind(matchId, MAX_MESSAGES_PER_MATCH).all<{
      id: string; sender_uid: string; content: string;
      timestamp: string; expires_at: string | null; reply_to: string | null;
      reactions: string | null; read: number; read_by: string | null;
      edited: number; deleted_by: string | null;
    }>();
    const loaded: ChatMessage[] = (rows.results || []).map((r) => {
      let deletedBy: string[] = [];
      let readBy: string[] = [];
      let reactions: Record<string, string> = {};
      try { deletedBy = r.deleted_by ? JSON.parse(r.deleted_by) : []; } catch {}
      try { readBy = r.read_by ? JSON.parse(r.read_by) : []; } catch {}
      try { reactions = r.reactions ? JSON.parse(r.reactions) : {}; } catch {}
      return {
        id: r.id,
        senderUid: r.sender_uid,
        content: r.content ?? "",
        replyTo: r.reply_to,
        timestamp: r.timestamp,
        expiresAt: r.expires_at,
        reactions: reactions && typeof reactions === "object" ? reactions : {},
        read: Boolean(r.read),
        readBy: Array.isArray(readBy) ? readBy.filter((u) => typeof u === "string") : [],
        edited: Boolean(r.edited),
        deletedBy: Array.isArray(deletedBy) ? deletedBy.filter((u) => typeof u === "string") : [],
      };
    }).reverse();
    conversations.set(matchId, loaded);
    return loaded;
  } catch (err) {
    console.error("chat history load failed:", err);
    // Do not cache an empty buffer: a transient DB error must not permanently
    // erase the thread for the lifetime of the process.
    return [];
  }
}

/** Best-effort persistence for mutations to a message that was already committed. */
async function persistMessage(matchId: string, m: ChatMessage): Promise<void> {
  const db = getDB();
  try {
    await db.prepare(
      `INSERT OR REPLACE INTO messages
         (id, match_id, sender_uid, content, encrypted_content, timestamp, expires_at, reply_to,
          reactions, read, read_by, edited, deleted_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      m.id,
      matchId,
      m.senderUid,
      m.content,
      m.content,
      m.timestamp,
      m.expiresAt,
      m.replyTo,
      JSON.stringify(m.reactions ?? {}),
      m.read ? 1 : 0,
      JSON.stringify(m.readBy ?? []),
      m.edited ? 1 : 0,
      JSON.stringify(m.deletedBy ?? []),
    ).run();
  } catch (err) {
    console.error("chat message persist failed:", err);
  }
}

/**
 * Creates a message exactly once. A client can safely replay the same durable
 * outbox item after reconnecting: the primary key arbitrates concurrent
 * retries, and a reused id with different content is rejected.
 */
async function persistNewMessage(matchId: string, m: ChatMessage): Promise<"inserted" | "duplicate" | "conflict" | "failed"> {
  const db = getDB();
  try {
    const result = await db.prepare(
      `INSERT OR IGNORE INTO messages
         (id, match_id, sender_uid, content, encrypted_content, timestamp, expires_at, reply_to,
          reactions, read, read_by, edited, deleted_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      m.id,
      matchId,
      m.senderUid,
      m.content,
      m.content,
      m.timestamp,
      m.expiresAt,
      m.replyTo,
      JSON.stringify(m.reactions ?? {}),
      m.read ? 1 : 0,
      JSON.stringify(m.readBy ?? []),
      m.edited ? 1 : 0,
      JSON.stringify(m.deletedBy ?? []),
    ).run();

    if (Number(result.meta?.changes ?? 0) > 0) {
      await recordAccountActivity(m.senderUid, "message", m.id).catch(() => {});
      return "inserted";
    }

    const existing = await db.prepare(
      `SELECT match_id, sender_uid, COALESCE(content, encrypted_content, '') AS content, reply_to
       FROM messages WHERE id = ?`
    ).bind(m.id).first<{ match_id: string; sender_uid: string; content: string; reply_to: string | null }>();
    if (existing?.match_id === matchId && existing.sender_uid === m.senderUid
        && existing.content === m.content && existing.reply_to === m.replyTo) {
      return "duplicate";
    }
    return "conflict";
  } catch (err) {
    console.error("chat message durable insert failed:", err);
    return "failed";
  }
}

/**
 * Batch sibling of `persistMessage`: one transaction for a whole thread, used
 * by `clear_chat` (which touches every message in the match).
 */
async function persistMessages(matchId: string, list: ChatMessage[]): Promise<void> {
  if (list.length === 0) return;
  const db = getDB();
  try {
    await db.batch(list.map((m) =>
      db.prepare(
        `INSERT OR REPLACE INTO messages
           (id, match_id, sender_uid, content, encrypted_content, timestamp, expires_at, reply_to,
            reactions, read, read_by, edited, deleted_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        m.id,
        matchId,
        m.senderUid,
        m.content,
        m.content,
        m.timestamp,
        m.expiresAt,
        m.replyTo,
        JSON.stringify(m.reactions ?? {}),
        m.read ? 1 : 0,
        JSON.stringify(m.readBy ?? []),
        m.edited ? 1 : 0,
        JSON.stringify(m.deletedBy ?? []),
      )
    ));
  } catch (err) {
    console.error("chat message batch persist failed:", err);
  }
}

/** Deletes trimmed/expired rows from the database so memory and disk agree. */
async function deleteMessages(matchId: string, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const db = getDB();
  try {
    for (let i = 0; i < ids.length; i += 400) {
      const chunk = ids.slice(i, i + 400);
      await db.prepare(
        `DELETE FROM messages WHERE match_id = ? AND id IN (${chunk.map(() => "?").join(",")})`
      ).bind(matchId, ...chunk).run();
    }
  } catch (err) {
    console.error("chat message trim failed:", err);
  }
}

// ---------------------------------------------------------------------------
// WebSocket handlers
// ---------------------------------------------------------------------------

function send(socketId: string, event: string, payload: unknown): boolean {
  const ws = getWs(socketId);
  if (!ws || ws.readyState !== WebSocket.OPEN || !socketSessionIsActive(ws)) return false;
  if (ws.bufferedAmount > 1024 * 1024) {
    closeWs(ws, 1013, "slow consumer");
    return false;
  }
  try {
    ws.send(JSON.stringify({ event, payload }));
    return true;
  } catch {
    return false;
  }
}

function sendToUid(uid: string, event: string, payload: unknown, excludeSocketId = ""): number {
  let count = 0;
  for (const [_, ws] of sockets) {
    const a = ws.attachment;
    if (a?.uid === uid && a.socketId !== excludeSocketId) {
      if (send(a.socketId, event, payload)) count++;
    }
  }
  return count;
}

/**
 * Publish a non-chat realtime event to every open socket owned by a member.
 *
 * Feature modules (notification inbox, meetup concierge, safety) use this
 * instead of reaching into the socket registry, so presence/authorisation
 * rules stay in one place. Returns the number of sockets reached; zero means
 * the member is offline and the durable row is the source of truth.
 */
export function publishUserEvent(uid: string, event: string, payload: unknown): number {
  if (!uid || !event) return 0;
  return sendToUid(uid, event, payload);
}

/** Applies retention changes to live conversation caches and asks open clients
 * to refresh from the database, which is authoritative for message expiry. */
export async function notifyMessageRetentionChanged(uid: string): Promise<void> {
  const db = getDB();
  const rows = await db.prepare("SELECT DISTINCT match_id FROM messages WHERE sender_uid=?")
    .bind(uid).all<{ match_id: string }>();
  for (const row of rows.results || []) {
    conversations.delete(row.match_id);
    const match = await db.prepare("SELECT users FROM matches WHERE id=?").bind(row.match_id).first<{ users: string }>();
    let participants: string[] = [uid];
    try { const parsed = JSON.parse(match?.users || "[]"); if (Array.isArray(parsed)) participants = parsed.filter((value): value is string => typeof value === "string"); } catch {}
    for (const participant of new Set(participants)) sendToUid(participant, "message_retention_changed", { matchId: row.match_id });
  }
}

/** Permanently removes expired plaintext rows and evicts the same messages
 * from process-local caches so they cannot reappear after a worker sweep. */
export async function purgeExpiredMessages(now = Date.now()): Promise<{ count: number; degraded: boolean }> {
  const db = getDB();
  const nowIsoValue = new Date(now).toISOString();
  try {
    const rows = await db.prepare(`SELECT m.id,m.match_id,x.users AS match_users
      FROM messages m LEFT JOIN matches x ON x.id=m.match_id
      WHERE m.expires_at IS NOT NULL AND julianday(m.expires_at)<=julianday(?)
      ORDER BY m.expires_at LIMIT 500`).bind(nowIsoValue).all<{ id: string; match_id: string; match_users: string | null }>();
    const expired = rows.results || [];
    if (!expired.length) return { count: 0, degraded: false };
    await db.batch(expired.map((row) => db.prepare("DELETE FROM messages WHERE id=? AND match_id=? AND expires_at IS NOT NULL AND julianday(expires_at)<=julianday(?)")
      .bind(row.id, row.match_id, nowIsoValue)));
    const byMatch = new Map<string, Set<string>>();
    for (const row of expired) {
      const ids = byMatch.get(row.match_id) || new Set<string>(); ids.add(row.id); byMatch.set(row.match_id, ids);
      const cached = conversations.get(row.match_id);
      if (cached) conversations.set(row.match_id, cached.filter((message) => !ids.has(message.id)));
      let participants: string[] = [];
      try { const parsed = JSON.parse(row.match_users || "[]"); if (Array.isArray(parsed)) participants = parsed.filter((value): value is string => typeof value === "string"); } catch {}
      for (const participant of participants) sendToUid(participant, "message_deleted", { matchId: row.match_id, messageId: row.id, expired: true });
    }
    return { count: expired.length, degraded: false };
  } catch (error) {
    console.error("expired chat retention purge failed:", error instanceof Error ? error.name : "unknown");
    return { count: 0, degraded: true };
  }
}

function getWs(socketId: string): ChatSocket | undefined {
  return wsById.get(socketId);
}

function liveSockets(): ChatSocket[] {
  return Array.from(sockets.values());
}

async function verifyChatToken(idToken: unknown): Promise<{ uid: string; ver: number; sid?: string } | null> {
  if (typeof idToken !== "string" || !idToken || idToken.length > 8192) return null;
  const payload = await verifyAccessToken(idToken);
  if (payload) return { uid: payload.uid, ver: payload.ver, sid: payload.sid };
  // Older app builds used Firebase credentials for chat. Those credentials
  // carry no Meetzo token version, so they are valid only at version zero.
  try {
    const decoded = await verifyGoogleIdToken(idToken, "chat-ws");
    if (decoded?.uid) return { uid: decoded.uid, ver: 0 };
  } catch {
    // An invalid credential or an unconfigured legacy provider cannot sign in.
  }
  return null;
}

function socketsForUid(uid: string): ChatSocket[] {
  const out: WebSocket[] = [];
  for (const ws of liveSockets()) {
    if (ws.attachment?.uid === uid) out.push(ws);
  }
  return out;
}

/**
 * Close a socket with a protocol-legal code.
 *
 * `ws` throws synchronously (`TypeError: First argument must be a valid error
 * code number`) for anything outside 1000-1014 / 3000-4999, and that throw
 * escaped the `connection` handler straight through the HTTP server, taking the
 * whole API process down — one request with a foreign `Origin` header was
 * enough. Codes are clamped to the private range and the failure path destroys
 * the underlying socket instead of propagating.
 */
function closeWs(ws: WebSocket, code: number, reason: string): void {
  const valid =
    (code >= 1000 && code <= 1014 && code !== 1004 && code !== 1005 && code !== 1006) ||
    (code >= 3000 && code <= 4999);
  try {
    ws.close(valid ? code : 4000, reason.slice(0, 120));
  } catch {
    try {
      (ws as unknown as { _socket?: { destroy(): void } })._socket?.destroy();
    } catch {
      /* socket already gone */
    }
    return;
  }
  // `close()` only sends the close frame; a peer that never answers the
  // handshake would sit in `sockets` forever while the heartbeats timed out.
  // Give it a grace period, then force-terminate the TCP connection.
  const pending = ws as unknown as { readyState: number; terminate(): void };
  const killTimer = setTimeout(() => {
    try {
      if (pending.readyState !== 3 /* CLOSED */) pending.terminate();
    } catch {
      /* already gone */
    }
  }, 5_000);
  // Don't keep the process alive just for a pending terminate.
  killTimer.unref?.();
}

function countSocketsForUid(uid: string, exclude: ChatSocket | null = null): number {
  let n = 0;
  for (const ws of liveSockets()) {
    if (ws === exclude) continue;
    if (ws.attachment?.uid === uid) n++;
  }
  return n;
}

function getOnlineUids(): Set<string> {
  const set = new Set<string>();
  for (const ws of liveSockets()) if (ws.attachment?.uid) set.add(ws.attachment.uid);
  return set;
}

// Heartbeat
let heartbeatTimer: NodeJS.Timeout | null = null;

/**
 * Hard ceilings for the in-memory stores. `sendLimits` and
 * `notifyLog` were written with a cap; `planCache`, `matchAccessCache`,
 * `partnerCache` and `conversations` grew with every distinct uid/match for the
 * lifetime of the process — a long-running VM with real traffic leaks RAM.
 * Dropping a cache entry only costs a re-read: conversations are write-through
 * persisted, and the other three are derived from the database.
 */
const CACHE_LIMITS = { plan: 5000, matchAccess: 5000, conversations: 2000 } as const;

function capMap<T>(map: Map<string, T>, max: number): void {
  while (map.size > max) evictOldest(map as Map<string, unknown>);
}

function sweepCaches(now: number): void {
  for (const [uid, entry] of planCache) if (now - entry.at > PLAN_CACHE_TTL_MS) planCache.delete(uid);
  for (const [key, entry] of matchAccessCache) if (now - entry.at > MATCH_ACCESS_CACHE_MS) matchAccessCache.delete(key);
  // notifyDaily had no eviction at all: one permanent entry per uid that ever
  // received a notification. Stale days are dropped and the map is capped.
  const today = new Date().toISOString().slice(0, 10);
  for (const [uid, entry] of notifyDaily) if (entry.day !== today) notifyDaily.delete(uid);
  capMap(notifyDaily, 5000);
  capMap(planCache, CACHE_LIMITS.plan);
  capMap(matchAccessCache, CACHE_LIMITS.matchAccess);
  capMap(conversations, CACHE_LIMITS.conversations);
}

function ensureHeartbeat(): void {
  if (heartbeatTimer) return;
  heartbeatTimer = setInterval(() => {
    const now = Date.now();
    for (const ws of liveSockets()) {
      const attach = ws.attachment;
      if (!attach) continue;
      if (now - (attach.lastSeen || now) > HEARTBEAT_TIMEOUT_MS) {
        closeWs(ws, 4000, "heartbeat timeout");
        continue;
      }
      if (!attach.uid && attach.authDeadline && now > attach.authDeadline) {
        closeWs(ws, 4001, "Authentication timeout");
        continue;
      }
      send(attach.socketId, "ping", { t: now });
    }
    try {
      sweepCaches(now);
    } catch (err) {
      console.error("chat cache sweep failed:", err);
    }
    if (liveSockets().length === 0 && heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }, HEARTBEAT_INTERVAL_MS);
}

async function handleWebSocketMessage(ws: ChatSocket, rawMessage: string): Promise<void> {
  ensureHeartbeat();
  const attachment = ws.attachment;
  const socketId = attachment?.socketId;
  if (!socketId) return;

  if (attachment) {
    attachment.lastSeen = Date.now();
  }

  let parsed: any;
  try {
    parsed = JSON.parse(rawMessage);
  } catch { return; }

  const event = parsed?.event;
  const payload = parsed?.payload;
  if (!event) return;

  if (event !== "authenticate" && !attachment?.uid) return;
  if (attachment?.uid && !socketSessionIsActive(ws)) return;

  try {
    if (event === "authenticate") {
      // A connected session is already authenticated. Do not repeat signature
      // and account checks on every duplicate client auth frame.
      if (attachment?.uid) {
        send(socketId, "authenticated", { uid: attachment.uid });
        return;
      }
      const { idToken } = payload || {};
      if (!idToken) return;
      const now = Date.now();
      const previousAttempts = authAttempts.get(socketId);
      const attempts = !previousAttempts || now - previousAttempts.firstAttempt > AUTH_ATTEMPT_WINDOW_MS
        ? { count: 1, firstAttempt: now }
        : { count: previousAttempts.count + 1, firstAttempt: previousAttempts.firstAttempt };
      authAttempts.set(socketId, attempts);
      const lifetime = (authLifetimeCounts.get(socketId) ?? 0) + 1;
      authLifetimeCounts.set(socketId, lifetime);
      if (lifetime > MAX_AUTH_LIFETIME) {
        send(socketId, "auth_error", { message: "too many authentication attempts" });
        closeWs(ws, 4003, "Too many authentication attempts");
        return;
      }
      if (attempts.count > MAX_AUTH_ATTEMPTS) {
        send(socketId, "auth_error", { message: "too many authentication attempts" });
        closeWs(ws, 4003, "Too many authentication attempts");
        return;
      }
      const identity = await verifyChatToken(idToken);
      if (!identity) {
        send(socketId, "auth_error", { message: "invalid_token" });
        return;
      }
      const { uid, ver, sid } = identity;
      const account = readSessionAccount(uid, sid);
      if (accountRestricted(account)) {
        send(socketId, "auth_error", { message: "account_suspended" });
        closeWs(ws, 4003, "account_suspended");
        return;
      }
      if (!accountAllowsSession(account, ver, sid)) {
        send(socketId, "auth_error", { message: "invalid_token" });
        return;
      }
      if (countSocketsForUid(uid) >= MAX_SOCKETS_PER_UID) {
        send(socketId, "auth_error", { message: "connection_limit" });
        closeWs(ws, 4008, "connection limit reached");
        return;
      }
      const attach = { ...attachment!, uid, version: ver, sid, authDeadline: 0 };
      ws.attachment = attach;
      authAttempts.delete(socketId);
      send(socketId, "authenticated", { uid });
      if (countSocketsForUid(uid) === 1) await sendPresenceToPartners(uid, true);
      return;
    }

    const uid = attachment!.uid;

    if (event === "presence_ping") {
      if (!checkLimit(uid, "presence", 20, 60_000)) return;
      const requestId = payload?.request_id;
      const uids = Array.isArray(payload?.uids) ? payload.uids.filter((u: any) => typeof u === "string").slice(0, 50) : [];
      const partners = await getPartners(uid);
      const allowedUids = uids.filter((u: string) => partners.has(u));
      const onlineSet = getOnlineUids();
      const online: Record<string, boolean> = {};
      const lastSeen: Record<string, string | null> = {};
      const visibility = new Map<string, Awaited<ReturnType<typeof realtimeVisibility>>>();
      for (const u of allowedUids) {
        const policy = await realtimeVisibility(u);
        visibility.set(u, policy);
        online[u] = policy.online && onlineSet.has(u);
      }
      if (allowedUids.length > 0) {
        try {
          const rows = await getDB()
            .prepare(`SELECT uid, last_seen_at FROM profiles WHERE uid IN (${allowedUids.map(() => "?").join(",")})`)
            .bind(...allowedUids)
            .all<{ uid: string; last_seen_at: string | null }>();
          for (const r of rows.results || []) lastSeen[r.uid] = visibility.get(r.uid)?.lastSeen ? r.last_seen_at ?? null : null;
        } catch { /* ignore */ }
      }
      send(socketId, "presence_status", { request_id: requestId, online, lastSeen });
      return;
    }

    if (event === "send_message") {
      const { matchId, targetUid, content, messageId, replyTo } = payload || {};
      if (!uid || !(await isProfileSetupComplete(uid))) {
        send(socketId, "message_error", { messageId, matchId, error: "profile_incomplete" });
        return;
      }
      if (!matchId || !targetUid || typeof content !== "string" || !content || !uid || content.length > MAX_MESSAGE_CONTENT
          || (replyTo !== undefined && replyTo !== null && typeof replyTo !== "string")) {
        if (messageId) send(socketId, "message_error", { messageId, matchId, error: "invalid_content" });
        return;
      }
      if (isLegacyEncryptedEnvelope(content)) {
        if (messageId) send(socketId, "message_error", { messageId, matchId, error: "legacy_encryption_retired" });
        return;
      }
      if (messageId && !MESSAGE_ID_RE.test(messageId)) {
        send(socketId, "message_error", { messageId, matchId, error: "invalid_message_id" });
        return;
      }

      if (!(await hasMatchAccess(matchId, uid, targetUid))) {
        send(socketId, "message_error", { messageId, matchId, error: "forbidden" });
        return;
      }

      if (!checkLimit(uid, "send", MAX_SEND_PER_MIN, 60_000)) {
        send(socketId, "message_error", { messageId, matchId, error: "rate_limited" });
        return;
      }

      // Block check
      try {
        const res = await internalApiFetch(`${config.internalApiUrl}/api/internal/block-check?a=${encodeURIComponent(uid)}&b=${encodeURIComponent(targetUid)}`, {
          headers: { "x-internal-secret": config.internalSecret },
        });
        if (!res.ok) throw new Error("block check failed");
        const data = await res.json() as { blocked?: boolean };
        if (data?.blocked) {
          send(socketId, "message_error", { messageId, matchId, error: "blocked" });
          return;
        }
      } catch {
        send(socketId, "message_error", { messageId, matchId, error: "unavailable" });
        return;
      }

      const id = (messageId && MESSAGE_ID_RE.test(messageId)) ? messageId : `msg_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
      const timestamp = nowIso();
      const ttlMs = await resolveTtlMs(uid);

      // Persist to conversation (write-through: DB first, local buffer mirrored)
      const messages = await loadConversation(matchId);
      const existing = messages.find((m) => m.id === id);
      if (existing) {
        if (existing.senderUid === uid && existing.content === content && existing.replyTo === (replyTo || null)) {
          send(socketId, "message_sent", { messageId: id, matchId });
          return;
        }
        send(socketId, "message_error", { messageId: id, matchId, error: "id_conflict" });
        return;
      }

      const message: ChatMessage = {
        id,
        senderUid: uid,
        content,
        replyTo: replyTo || null,
        timestamp,
        expiresAt: ttlMs === null ? null : new Date(Date.now() + ttlMs).toISOString(),
        reactions: {},
        read: false,
        readBy: [],
        edited: false,
        deletedBy: [],
      };
      const persisted = await persistNewMessage(matchId, message);
      if (persisted === "failed") {
        send(socketId, "message_error", { messageId: id, matchId, error: "persistence_failed" });
        return;
      }
      if (persisted === "conflict") {
        send(socketId, "message_error", { messageId: id, matchId, error: "id_conflict" });
        return;
      }
      const eventTimestamp = persisted === "inserted"
        ? timestamp
        : (await getDB().prepare("SELECT timestamp FROM messages WHERE id = ?").bind(id).first<{ timestamp: string }>())?.timestamp || timestamp;
      await emitWebhookEvent("chat.message.created", { id, matchId, senderUid: uid, timestamp: eventTimestamp },
        [uid, targetUid], `chat.message.created:${id}`)
        .catch((error) => console.warn("chat webhook could not be queued:", error instanceof Error ? error.name : "unknown"));
      if (persisted === "duplicate") {
        // The original send may have committed immediately before a socket
        // drop. Acknowledge its retry; history reconciliation supplies the row.
        send(socketId, "message_sent", { messageId: id, matchId });
        return;
      }
      await recordGamificationActivity(uid, "message_sent", id)
        .catch((error) => console.error("gamification chat update failed:", error));
      messages.push(message);
      void recordMessageTrustSignals(uid, matchId, content);

      // Enforce limits
      if (messages.length > MAX_MESSAGES_PER_MATCH) {
        const excess = messages.splice(0, messages.length - MAX_MESSAGES_PER_MATCH);
        await deleteMessages(matchId, excess.map((m) => m.id));
      }

      const preview = formatChatPreview(content);

      await touchMatch(matchId, targetUid, preview);

      const wire = { id, matchId, senderUid: uid, content, replyTo: replyTo || null, timestamp, read: false };
      const sentCount = sendToUid(targetUid, "new_message", wire);

      if (sentCount > 0) {
        send(socketId, "message_delivered", { messageId: id, matchId });
      } else {
        await pushForUid(targetUid, matchId, uid, id);
        await notifyTelegramChat(targetUid, uid, matchId, preview, id);
      }

      sendToUid(uid, "new_message", wire, socketId);
      send(socketId, "message_sent", { messageId: id, matchId });
      return;
    }

    if (event === "migrate_legacy_messages") {
      if (!checkLimit(uid, "legacy_migration", 20, 60_000)) return;
      const matchId = payload?.matchId;
      const candidates = Array.isArray(payload?.messages) ? payload.messages.slice(0, MAX_LEGACY_MIGRATION_BATCH) : [];
      if (typeof matchId !== "string" || !matchId || candidates.length === 0 || !(await hasMatchAccess(matchId, uid))) return;

      const messages = await loadConversation(matchId);
      const db = getDB();
      const migrated: Array<{ id: string; content: string }> = [];
      for (const candidate of candidates) {
        const id = typeof candidate?.id === "string" ? candidate.id : "";
        const content = typeof candidate?.content === "string" ? candidate.content : "";
        if (!MESSAGE_ID_RE.test(id) || !content || content.length > MAX_MESSAGE_CONTENT || isLegacyEncryptedEnvelope(content)) continue;
        const message = messages.find((item) => item.id === id);
        // Only the original sender may replace their old envelope. A partner
        // device can still display recovered text locally, but cannot rewrite
        // another member's message with unverified client-supplied content.
        if (!message || message.senderUid !== uid || !isLegacyEncryptedEnvelope(message.content)) continue;
        try {
          await db.prepare(
            "UPDATE messages SET content = ?, encrypted_content = ? WHERE id = ? AND match_id = ? AND sender_uid = ?"
          ).bind(content, content, id, matchId, uid).run();
          message.content = content;
          migrated.push({ id, content });
        } catch (error) {
          console.error("legacy chat migration failed:", error);
        }
      }

      if (migrated.length === 0) return;
      const participants = matchAccessCache.get(matchId)?.users ?? [uid];
      const batchEvent = { matchId, messages: migrated, hasMore: messages.some((message) => message.senderUid === uid && isLegacyEncryptedEnvelope(message.content)) };
      for (const participantUid of participants) sendToUid(participantUid, "legacy_messages_migrated", batchEvent);

      const newest = messages.reduce<ChatMessage | null>((latest, message) =>
        !latest || message.timestamp > latest.timestamp ? message : latest, null);
      if (newest && migrated.some((message) => message.id === newest.id)) {
        await updateLegacyMatchPreview(matchId, newest.id, newest.timestamp, formatChatPreview(newest.content));
      }
      return;
    }

    if (event === "request_history") {
      if (!checkLimit(uid, "history", 20, 60_000)) return;
      const requestId = payload?.request_id;
      const matchId = payload?.matchId;
      const limit = Math.min(Math.max(Number(payload?.limit) || 100, 1), 500);
      if (!matchId) {
        send(socketId, "history", { request_id: requestId, matchId, messages: [] });
        return;
      }
      if (!(await hasMatchAccess(matchId, uid))) {
        send(socketId, "history", { request_id: requestId, matchId, messages: [] });
        return;
      }
      const messages = await loadConversation(matchId);
      const now = Date.now();
      // Per-user clearedAt tracking is not available in this port; only the
      // message-level expiry and per-user delete list are applied.
      const clearedAt: string | null = null;
      const filtered = messages
        .filter((m) => {
          if (m.expiresAt && new Date(m.expiresAt).getTime() < now) return false;
          if (clearedAt && m.timestamp <= clearedAt) return false;
          if (m.deletedBy.includes(uid)) return false;
          return true;
        })
        .map(toWire)
        .slice(-limit);
      send(socketId, "history", { request_id: requestId, matchId, messages: filtered });
      return;
    }

    if (event === "typing") {
      if (!(await isProfileSetupComplete(uid))) return;
      if (!(await realtimeVisibility(uid)).typing) return;
      if (!checkLimit(uid, "typing", 90, 60_000)) return;
      const { matchId, targetUid } = payload || {};
      if (!matchId || !targetUid || !(await hasMatchAccess(matchId, uid, targetUid))) return;
      sendToUid(targetUid, "partner_typing", { matchId, fromUid: uid });
      return;
    }

    if (event === "stop_typing") {
      if (!(await isProfileSetupComplete(uid))) return;
      if (!checkLimit(uid, "typing", 90, 60_000)) return;
      const { matchId, targetUid } = payload || {};
      if (!matchId || !targetUid || !(await hasMatchAccess(matchId, uid, targetUid))) return;
      sendToUid(targetUid, "partner_stop_typing", { matchId, fromUid: uid });
      return;
    }

    if (event === "message_read") {
      if (!(await isProfileSetupComplete(uid))) return;
      if (!checkLimit(uid, "read", 60, 60_000)) return;
      const { matchId, targetUid, messageIds } = payload || {};
      if (!matchId || !(await hasMatchAccess(matchId, uid, targetUid || ""))) return;
      const resolvedTargetUid = targetUid || matchAccessCache.get(matchId)?.users.find((u) => u !== uid) || "";
      const ids = Array.isArray(messageIds) ? messageIds.filter((x) => typeof x === "string").slice(0, 500) : [];
      if (ids.length === 0) return;
      if (!(await realtimeVisibility(uid)).readReceipts) {
        sendToUid(uid, "messages_read", { matchId, byUid: uid, messageIds: ids }, socketId);
        return;
      }
      const idSet = new Set(ids);
      const messages = await loadConversation(matchId);
      const changed: string[] = [];
      for (const msg of messages) {
        if (idSet.has(msg.id) && msg.senderUid !== uid && !msg.readBy.includes(uid)) {
          msg.readBy.push(uid);
          msg.read = true;
          changed.push(msg.id);
          await persistMessage(matchId, msg);
        }
      }
      if (resolvedTargetUid) {
        const receipt = { matchId, byUid: uid, messageIds: changed.length ? changed : ids };
        if ((await realtimeVisibility(uid)).readReceipts) sendToUid(resolvedTargetUid, "messages_read", receipt);
        sendToUid(uid, "messages_read", receipt, socketId);
      }
      return;
    }

    if (event === "react_message") {
      if (!(await isProfileSetupComplete(uid))) return;
      if (!checkLimit(uid, "react", 60, 60_000)) return;
      const { matchId, targetUid, messageId, emoji } = payload || {};
      if (!matchId || !targetUid || !messageId || !MESSAGE_ID_RE.test(messageId) || !(await hasMatchAccess(matchId, uid, targetUid))) return;
      const messages = await loadConversation(matchId);
      const msg = messages.find((m) => m.id === messageId);
      if (!msg) return;
      const clean = typeof emoji === "string" ? Array.from(emoji).slice(0, 2).join("") : "";
      const safeEmoji = clean && /\p{Extended_Pictographic}/u.test(clean) ? clean : "";
      if (safeEmoji && safeEmoji !== "none") msg.reactions[uid] = safeEmoji;
      else delete msg.reactions[uid];
      await persistMessage(matchId, msg);
      const reaction = { matchId, byUid: uid, messageId, emoji: msg.reactions[uid] || null };
      sendToUid(targetUid, "message_reaction", reaction);
      sendToUid(uid, "message_reaction", reaction, socketId);
      return;
    }

    if (event === "edit_message") {
      if (!(await isProfileSetupComplete(uid))) return;
      if (!checkLimit(uid, "edit", 30, 60_000)) return;
      const { matchId, targetUid, messageId, content } = payload || {};
      const editContent = typeof content === "string" ? content : "";
      if (!matchId || !targetUid || !messageId || !MESSAGE_ID_RE.test(messageId) || !editContent || editContent.length > MAX_MESSAGE_CONTENT || !(await hasMatchAccess(matchId, uid, targetUid))) return;
      if (isLegacyEncryptedEnvelope(editContent)) {
        send(socketId, "message_error", { messageId, matchId, error: "legacy_encryption_retired" });
        return;
      }
      const messages = await loadConversation(matchId);
      const msg = messages.find((m) => m.id === messageId && m.senderUid === uid);
      if (!msg) return;
      msg.content = editContent;
      msg.edited = true;
      await persistMessage(matchId, msg);
      const updated = { matchId, byUid: uid, messageId, content: editContent };
      sendToUid(targetUid, "message_updated", updated);
      sendToUid(uid, "message_updated", updated, socketId);
      return;
    }

    if (event === "delete_message") {
      if (!(await isProfileSetupComplete(uid))) return;
      if (!checkLimit(uid, "edit", 30, 60_000)) return;
      const { matchId, targetUid, messageId } = payload || {};
      if (!matchId || !targetUid || !messageId || !MESSAGE_ID_RE.test(messageId) || !(await hasMatchAccess(matchId, uid, targetUid))) return;
      const messages = await loadConversation(matchId);
      const idx = messages.findIndex((m) => m.id === messageId && m.senderUid === uid);
      if (idx === -1) return;
      messages.splice(idx, 1);
      try {
        const db = getDB();
        await db.prepare("DELETE FROM messages WHERE id = ? AND match_id = ?").bind(messageId, matchId).run();
      } catch (err) {
        console.error("chat message delete failed:", err);
      }
      const deleted = { matchId, byUid: uid, messageId };
      sendToUid(targetUid, "message_deleted", deleted);
      sendToUid(uid, "message_deleted", deleted, socketId);
      return;
    }

    if (event === "delete_for_me") {
      if (!checkLimit(uid, "delete_for_me", 60, 60_000)) return;
      const { matchId, messageId } = payload || {};
      if (!matchId || !messageId || !MESSAGE_ID_RE.test(messageId) || !(await hasMatchAccess(matchId, uid))) return;
      const messages = await loadConversation(matchId);
      const msg = messages.find((m) => m.id === messageId);
      if (msg) {
        msg.deletedBy.push(uid);
        await persistMessage(matchId, msg);
      }
      return;
    }

    if (event === "clear_chat") {
      if (!checkLimit(uid, "clear_chat", 10, 60_000)) return;
      const { matchId } = payload || {};
      if (!matchId || !(await hasMatchAccess(matchId, uid))) return;
      // Mirror the retired edge: "clear chat" hides the whole thread for the
      // requesting user only. The peer's copy is untouched, so mark every
      // message as deleted-by-this-user instead of dropping the rows.
      // One batched write: a 1000-message thread used to be 1000 separate
      // INSERT OR REPLACE round-trips inside a single socket event.
      const messages = await loadConversation(matchId);
      const changed = messages.filter((msg) => !msg.deletedBy.includes(uid));
      for (const msg of changed) msg.deletedBy.push(uid);
      if (changed.length > 0) await persistMessages(matchId, changed);
      return;
    }

    if (event === "webrtc_signal") {
      if (!checkLimit(uid, "webrtc", 120, 60_000)) return;
      const { matchId, targetUid, type, data } = payload || {};
      if (!matchId || !targetUid || !type || type.length > 40 || !(await hasMatchAccess(matchId, uid, targetUid, "call"))) {
        send(socketId, "error", { message: "Not authorized" });
        return;
      }
      const WEBRTC_TYPES = new Set([
        "offer", "answer", "ice_candidate", "call_request", "call_accepted",
        "call_declined", "end_call", "ice_restart_request", "ice_restart_offer", "ice_restart_answer", "ice_restart_candidate",
      ]);
      let dataSize = 0;
      try { dataSize = JSON.stringify(data ?? null).length; } catch { send(socketId, "error", { message: "Invalid signal data" }); return; }
      if (!WEBRTC_TYPES.has(type) || dataSize > 65536) {
        send(socketId, "error", { message: "Invalid signal" });
        return;
      }
      const delivered = sendToUid(targetUid, "webrtc_signal", { matchId, fromUid: uid, type, data });
      if (type === "call_request" && delivered === 0) {
        void internalApiFetch(`${config.internalApiUrl}/api/internal/push-send`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-internal-secret": config.internalSecret },
          body: JSON.stringify({
            toUid: targetUid,
            kind: "call",
            title: "Incoming Meetzo call",
            body: "Tap to answer your incoming call on Meetzo",
            fromUid: uid,
            matchId,
            url: `/chat?match=${encodeURIComponent(matchId)}`,
          }),
        }).catch(() => {});
      }
      return;
    }
  } catch (err) {
    logEvent("error", "message_handling_failed", { event, err: String(err) });
    send(socketId, "error", { message: "Internal server error" });
  }
}

function handleWebSocketClose(ws: ChatSocket): void {
  const attachment = ws.attachment;
  // `error` and `close` both fire for the same socket; run the teardown once.
  if (attachment) {
    if ((attachment as { closed?: boolean }).closed) return;
    (attachment as { closed?: boolean }).closed = true;
  }
  const socketId = attachment?.socketId;
  if (socketId) {
    wsById.delete(socketId);
    authAttempts.delete(socketId);
    authLifetimeCounts.delete(socketId);
  }
  const uid = attachment?.uid;
  if (uid && countSocketsForUid(uid, ws) === 0) {
    sendPresenceToPartners(uid, false).catch((err) => console.warn("presence offline broadcast failed:", err));
  }
  sockets.delete(socketId!);
  if (liveSockets().length === 0 && heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

// ---------------------------------------------------------------------------
// HTTP handlers for internal endpoints
// ---------------------------------------------------------------------------

export async function handleChatInternalStats(): Promise<Response> {
  return json({
    ok: true,
    sockets: liveSockets().length,
    onlineUsers: getOnlineUids().size,
    maxSockets: MAX_SOCKETS,
  });
}

export async function handleChatInternalPurge(body: { matchIds?: string[] }): Promise<Response> {
  const ids = Array.isArray(body?.matchIds)
    ? body.matchIds.filter((id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id)).slice(0, 500)
    : [];
  let purged = 0;
  const db = getDB();
  for (const id of ids) {
    try {
      conversations.delete(id);
      await db.prepare("DELETE FROM messages WHERE match_id = ?").bind(id).run();
      purged++;
    } catch (err) {
      console.error("chat purge failed:", id, err);
    }
  }
  return json({ ok: true, requested: ids.length, purged });
}

/**
 * Close every live chat socket of these accounts.
 *
 * A session revocation bumps `token_version`, which kills the JWT pair — but an
 * already-open WebSocket was authorized once at handshake and never re-checked,
 * so after a password reset, a password change or a deletion the old device
 * kept receiving messages until it happened to reconnect.
 */
export function revokeLiveSessions(uids: Array<string | null | undefined>, reason = "session_revoked"): number {
  const targets = new Set(uids.filter((uid): uid is string => typeof uid === "string" && uid.length > 0));
  if (targets.size === 0) return 0;
  let closed = 0;
  for (const ws of liveSockets()) {
    const uid = ws.attachment?.uid;
    if (uid && targets.has(uid)) {
      closeWs(ws, reason === "account_suspended" ? 4003 : 4001, reason);
      closed++;
    }
  }
  return closed;
}

/** Close only sockets belonging to the revoked device sessions. The database
 * check in send and receive also enforces revocation on other API instances. */
export function revokeLiveDeviceSessions(uid: string, sessionId?: string, exceptSessionId?: string): number {
  if (!uid || (!sessionId && !exceptSessionId)) return 0;
  let closed = 0;
  for (const ws of liveSockets()) {
    const attachment = ws.attachment;
    if (attachment?.uid !== uid || !attachment.sid) continue;
    if (sessionId ? attachment.sid !== sessionId : attachment.sid === exceptSessionId) continue;
    closeWs(ws, 4001, "session_revoked");
    closed++;
  }
  return closed;
}

// ---------------------------------------------------------------------------
// WebSocket server setup
// ---------------------------------------------------------------------------

export function createChatServer(wss: WebSocketServer): void {
  wss.on("connection", async (ws: ChatSocket, req: any) => {
    // Never let a rejection escape: `connection` is emitted from the HTTP
    // upgrade path, so an unhandled rejection terminates the API process.
    try {
      await onSocketConnected(ws, req);
    } catch (err) {
      console.error("chat connection failed:", err instanceof Error ? err.message : err);
      closeWs(ws, 1011, "internal error");
    }
  });
}

async function onSocketConnected(ws: ChatSocket, req: any): Promise<void> {
  // Authentication costs at least one await (JWT verify, sometimes a banned-uid
  // lookup), and a client that fires its first frame the instant the socket
  // opens — which is exactly what the reconnect/queue-replay path does — would
  // otherwise reach a socket that still has no `message` listener. Node drops
  // those events silently, so the message vanished with no reply and no error.
  // Buffer everything that lands early and replay it once the socket is live.
  const early: string[] = [];
  const bufferEarly = (data: string | Buffer) => {
    const text = typeof data === "string" ? data : data.toString();
    if (early.length < 32) early.push(text);
  };
  ws.on("message", bufferEarly);

  try {
    // Parse the URL for malformed requests, but never accept credentials from
    // it: request targets are commonly captured by reverse-proxy access logs.
    new URL(req.url || "/", `http://${req.headers?.host || "localhost"}`);
  } catch {
    ws.removeListener("message", bufferEarly);
    closeWs(ws, 1008, "malformed_request");
    return;
  }

  // Nginx overwrites X-Real-IP from the verified Cloudflare peer before the
  // request reaches Node. Rate-limit upgrades before allocating server state.
  const forwardedIp = req.headers?.["x-real-ip"];
  const peerIp = typeof forwardedIp === "string" && forwardedIp.length <= 64
    ? forwardedIp
    : String(req.socket?.remoteAddress || "unknown").slice(0, 64);
  if (!checkLimit(`network:${peerIp}`, "ws-handshake", 20, 60_000)) {
    ws.removeListener("message", bufferEarly);
    closeWs(ws, 4008, "too many connection attempts");
    return;
  }

  // Capacity guard
  if (liveSockets().length >= MAX_SOCKETS) {
    ws.removeListener("message", bufferEarly);
    closeWs(ws, 1013, "at capacity");
    return;
  }

  // Origin check
  const origin = req.headers.origin;
  if (!isAllowedWsOrigin(origin)) {
    ws.removeListener("message", bufferEarly);
    closeWs(ws, 1008, "origin_not_allowed");
    return;
  }

  // Authentication happens through the authenticated WebSocket message. The
  // short auth deadline below limits anonymous upgraded connections while
  // keeping session credentials out of URLs and proxy logs.
  const uid = "";

  const socketId = crypto.randomUUID();

  ws.attachment = { socketId, uid: uid || null, lastSeen: Date.now(), authDeadline: uid ? 0 : Date.now() + AUTH_DEADLINE_MS };
  sockets.set(socketId, ws);
  wsById.set(socketId, ws);
  ensureHeartbeat();

  // Listeners are attached synchronously, before any further await.
  const onMessageError = (err: unknown) => {
    console.error("chat message handling failed:", err);
    closeWs(ws, 1011, "internal_error");
  };
  let frameWindowStarted = Date.now();
  let frameCount = 0;
  let pendingFrames = 0;
  let messageQueue: Promise<void> = Promise.resolve();
  const queueMessage = (data: string | Buffer) => {
    const now = Date.now();
    if (now - frameWindowStarted >= 60_000) {
      frameWindowStarted = now;
      frameCount = 0;
    }
    if (++frameCount > MAX_WS_FRAMES_PER_MIN || pendingFrames >= MAX_PENDING_WS_MESSAGES) {
      closeWs(ws, 4008, "message rate too high");
      return;
    }
    pendingFrames++;
    const text = data.toString();
    // Process client frames in arrival order. Concurrent async handlers used to
    // let a cheap socket enqueue unbounded DB/network work on this small VM.
    messageQueue = messageQueue
      .then(async () => {
        if (ws.readyState === WebSocket.OPEN) await handleWebSocketMessage(ws, text);
      })
      .catch(onMessageError)
      .finally(() => { pendingFrames = Math.max(0, pendingFrames - 1); });
  };
  ws.removeListener("message", bufferEarly);
  ws.on("message", queueMessage);
  const handleCloseOnce = (() => {
    let handled = false;
    return () => {
      if (handled) return;
      handled = true;
      handleWebSocketClose(ws);
    };
  })();
  ws.on("close", handleCloseOnce);
  ws.on("error", handleCloseOnce);

  if (uid) {
    send(socketId, "authenticated", { uid });
    await sendPresenceToPartners(uid, true);
  }

  // Replay what arrived during authentication, in arrival order, after the
  // handshake reply so a client never sees a response out of order.
  for (const text of early) {
    queueMessage(text);
  }
}

import crypto from "node:crypto";
