import { WebSocket, WebSocketServer } from "ws";
import { getDB } from "./env.js";
import { config } from "../config.js";
import { verifyGoogleIdToken } from "../firebase/firebaseAdmin.js";
import { verifyAccessToken } from "./jwt.js";
import { nowIso } from "../shared/common.js";

// ---------------------------------------------------------------------------
// Chat server - ports the Durable Objects logic to Node.js
// ---------------------------------------------------------------------------

const MAX_SOCKETS = 20_000;
const HEARTBEAT_INTERVAL_MS = 25_000;
const HEARTBEAT_TIMEOUT_MS = 60_000;
const AUTH_DEADLINE_MS = 10_000;
const MAX_AUTH_ATTEMPTS = 5;
const AUTH_ATTEMPT_WINDOW_MS = 60_000;
const MAX_SEND_PER_MIN = 40;
const MATCH_ACCESS_CACHE_MS = 30_000;
const NOTIFY_COOLDOWN_MS = 30_000;
const NOTIFY_DAILY_CAP = 100;
const PLAN_CACHE_TTL_MS = 5 * 60 * 1000;
const FREE_TTL_MS = 24 * 60 * 60 * 1000;
const PREMIUM_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const MAX_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const MAX_MESSAGES_PER_MATCH = 1000;
const MAX_MESSAGE_CONTENT = 20_000;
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

// In-memory stores (in production, could use Redis for multi-instance)
type ChatSocket = WebSocket & { attachment?: SocketAttachment };
const sockets = new Map<string, ChatSocket>();
const wsById = new Map<string, ChatSocket>();
const planCache = new Map<string, { tier: string; at: number; stale: boolean }>();
const partnerCache = new Map<string, { partners: Set<string>; at: number }>();
const sendLimits = new Map<string, number[]>();
const authAttempts = new Map<string, { count: number; firstAttempt: number }>();
/** Lifetime counter per socket: an authenticated socket re-authing forever is a
 *  JWKS-fetch oracle, so only a handful of verifications are allowed per connection. */
const authLifetimeCounts = new Map<string, number>();
const MAX_AUTH_LIFETIME = 10;
const notifyLog = new Map<string, number>();
const notifyDaily = new Map<string, { day: string; count: number }>();
const matchAccessCache = new Map<string, { users: string[]; at: number }>();
const banCache = new Map<string, { banned: boolean; at: number }>();

interface SocketAttachment {
  socketId: string;
  uid: string | null;
  lastSeen: number;
  authDeadline: number;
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

async function isBannedUid(uid: string): Promise<boolean> {
  if (!uid) return false;
  const cached = banCache.get(uid);
  if (cached && Date.now() - cached.at < 60_000) return cached.banned;
  const db = getDB();
  try {
    const res = await db.prepare("SELECT moderation_status FROM profiles WHERE uid = ?").bind(uid).first<{ moderation_status: string | null }>();
    const banned = res?.moderation_status === "banned";
    if (banCache.size > 5000) banCache.clear();
    banCache.set(uid, { banned, at: Date.now() });
    return banned;
  } catch (err) {
    // Safety-critical: answering "not banned" on a DB error silently un-bans
    // everyone on the WS path. Fail closed at the (rare) handshake instead.
    console.error("ban check failed; refusing WS auth until the database recovers:", err);
    return true;
  }
}

async function hasMatchAccess(matchId: string, uid: string, targetUid = ""): Promise<boolean> {
  if (!matchId || !uid || !config.internalApiUrl) return false;
  const cached = matchAccessCache.get(matchId);
  if (cached && Date.now() - cached.at < MATCH_ACCESS_CACHE_MS) {
    if (!cached.users.includes(uid)) return false;
    return !targetUid || cached.users.includes(targetUid);
  }
  try {
    const query = new URLSearchParams({ matchId, uid });
    if (targetUid) query.set("targetUid", targetUid);
    const res = await fetch(`${config.internalApiUrl}/api/internal/match-access?${query}`, {
      headers: { "x-internal-secret": config.internalSecret },
    });
    if (!res.ok) return false;
    const data = await res.json();
    const allowed = data?.allowed === true;
    if (allowed && Array.isArray(data.users)) {
      matchAccessCache.set(matchId, { users: data.users, at: Date.now() });
    }
    return allowed;
  } catch {
    return false;
  }
}

async function getPartners(uid: string): Promise<Set<string>> {
  const cached = partnerCache.get(uid);
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) return cached.partners;
  const partners = new Set<string>();
  try {
    if (config.internalApiUrl) {
      const res = await fetch(`${config.internalApiUrl}/api/internal/match-partners?uid=${encodeURIComponent(uid)}`, {
        headers: { "x-internal-secret": config.internalSecret },
      });
      if (res.ok) {
        const data = await res.json();
        for (const p of data?.partners || []) if (typeof p === "string" && p) partners.add(p);
      }
    }
  } catch {}
  if (partnerCache.size > 2000) evictOldest(partnerCache);
  partnerCache.set(uid, { partners, at: Date.now() });
  return partners;
}

async function sendPresenceToPartners(uid: string, online: boolean): Promise<void> {
  try {
    const partners = await getPartners(uid);
    for (const p of partners) sendToUid(p, "presence_update", { uid, online });
  } catch {}
}

async function resolveTier(uid: string): Promise<string> {
  if (!config.internalApiUrl) return "free";
  const cached = planCache.get(uid);
  if (cached && Date.now() - cached.at < (cached.stale ? 5_000 : PLAN_CACHE_TTL_MS)) {
    return cached.tier || "free";
  }
  try {
    const res = await fetch(`${config.internalApiUrl}/api/internal/plan-tier/${encodeURIComponent(uid)}`, {
      headers: { "x-internal-secret": config.internalSecret },
    });
    if (!res.ok) throw new Error("plan tier fetch failed");
    const data = await res.json();
    const tier = data?.tier || "free";
    planCache.set(uid, { tier, at: Date.now(), stale: false });
    return tier;
  } catch {
    planCache.set(uid, { tier: "free", at: Date.now(), stale: true });
    return "free";
  }
}

async function resolveTtlMs(uid: string): Promise<number> {
  const tier = await resolveTier(uid);
  return tier === "free" ? FREE_TTL_MS : PREMIUM_TTL_MS;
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

    const res = await fetch(`${config.internalApiUrl}/api/internal/notify-chat?uid=${encodeURIComponent(uid)}&sender=${encodeURIComponent(senderUid)}`, {
      headers: { "x-internal-secret": config.internalSecret },
    });
    if (!res.ok) return;
    const data = await res.json();
    if (typeof data?.chatId !== "number") return;

    const who = "Someone";
    let body = "sent you a message";
    if (preview.startsWith('{"type":"image"')) body = "sent you a photo";
    else if (preview.startsWith('{"type":"audio"')) body = "sent you a voice note";

    await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: data.chatId, text: `💬 *${who}:*\n${body}` }),
    });
  } catch {}
}

async function pushForUid(uid: string, matchId: string, fromUid: string): Promise<void> {
  try {
    if (!canNotify(`push:${uid}:${matchId}`)) return;
    if (!canNotifyToday(uid)) return;
    // Use the in-process internal endpoint. The previous public /api/push call
    // only existed on the Next.js host, which is now a static Pages export.
    await fetch(`${config.internalApiUrl}/api/internal/push-send`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-internal-secret": config.internalSecret },
      body: JSON.stringify({ toUid: uid, kind: "chat", fromUid, matchId }),
    });
  } catch {}
}

async function touchMatch(matchId: string, targetUid: string, lastMessage = ""): Promise<void> {
  try {
    await fetch(`${config.internalApiUrl}/api/internal/touch-match`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-internal-secret": config.internalSecret },
      body: JSON.stringify({ matchId, targetUid, lastMessage }),
    });
  } catch {}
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
    // Column names mirror migrations/0001_init.sql plus the 0020 additions. The
    // payload is the E2EE ciphertext (`encrypted_content`), so the wire format
    // is preserved. Fetch the newest N rows, then restore chronological order.
    const rows = await db.prepare(
      `SELECT id, sender_uid, encrypted_content, timestamp, expires_at, reply_to,
              reactions, read, read_by, edited, deleted_by
       FROM messages WHERE match_id = ? ORDER BY timestamp DESC LIMIT ?`
    ).bind(matchId, MAX_MESSAGES_PER_MATCH).all<{
      id: string; sender_uid: string; encrypted_content: string | null;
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
        content: r.encrypted_content ?? "",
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

/** Persists a message. Failures are logged but never drop the live delivery. */
async function persistMessage(matchId: string, m: ChatMessage): Promise<void> {
  const db = getDB();
  try {
    await db.prepare(
      `INSERT OR REPLACE INTO messages
         (id, match_id, sender_uid, encrypted_content, timestamp, expires_at, reply_to,
          reactions, read, read_by, edited, deleted_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      m.id,
      matchId,
      m.senderUid,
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
           (id, match_id, sender_uid, encrypted_content, timestamp, expires_at, reply_to,
            reactions, read, read_by, edited, deleted_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        m.id,
        matchId,
        m.senderUid,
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
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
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

function getWs(socketId: string): ChatSocket | undefined {
  return wsById.get(socketId);
}

function liveSockets(): ChatSocket[] {
  return Array.from(sockets.values());
}

async function verifyChatToken(idToken: string): Promise<string | null> {
  if (!idToken) return null;
  // The custom HS256 access token issued by /api/auth/token is what both the
  // web and the mobile app send, and verifying it is local and free — so it is
  // tried first. Firebase ID tokens (a legacy mobile path) then get checked
  // against every configured project; doing it the other way round made every
  // socket handshake pay a network certificate fetch for a token that was
  // never a Firebase one.
  try {
    const payload = await verifyAccessToken(idToken);
    if (payload?.uid) {
      // Same revocation rule as requireUser: a token minted before the last
      // password change/reset must not open a fresh socket either, and a
      // deleted account holds no valid credentials at all.
      const row = await getDB()
        .prepare("SELECT token_version FROM profiles WHERE uid = ?")
        .bind(payload.uid)
        .first<{ token_version: number | null }>();
      if (!row) return null;
      if (Number(row.token_version ?? 0) !== Number(payload.ver ?? 0)) return null;
      return payload.uid;
    }
  } catch {
    // Not a Meetzo access token — fall through to Firebase.
  }
  try {
    const decoded = await verifyGoogleIdToken(idToken, "chat-ws");
    if (decoded?.uid) return decoded.uid;
  } catch {
    // Firebase not configured or token is not a Firebase ID token.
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
 * Hard ceilings for the in-memory stores. `banCache`, `sendLimits` and
 * `notifyLog` were written with a cap; `planCache`, `matchAccessCache`,
 * `partnerCache` and `conversations` grew with every distinct uid/match for the
 * lifetime of the process — a long-running VM with real traffic leaks RAM.
 * Dropping a cache entry only costs a re-read: conversations are write-through
 * persisted, and the other three are derived from the database.
 */
const CACHE_LIMITS = { plan: 5000, matchAccess: 5000, partners: 5000, conversations: 2000 } as const;

function capMap<T>(map: Map<string, T>, max: number): void {
  while (map.size > max) evictOldest(map as Map<string, unknown>);
}

function sweepCaches(now: number): void {
  for (const [uid, entry] of planCache) if (now - entry.at > PLAN_CACHE_TTL_MS) planCache.delete(uid);
  for (const [uid, entry] of partnerCache) if (now - entry.at > PLAN_CACHE_TTL_MS) partnerCache.delete(uid);
  for (const [key, entry] of matchAccessCache) if (now - entry.at > MATCH_ACCESS_CACHE_MS) matchAccessCache.delete(key);
  // notifyDaily had no eviction at all: one permanent entry per uid that ever
  // received a notification. Stale days are dropped and the map is capped.
  const today = new Date().toISOString().slice(0, 10);
  for (const [uid, entry] of notifyDaily) if (entry.day !== today) notifyDaily.delete(uid);
  capMap(notifyDaily, 5000);
  capMap(planCache, CACHE_LIMITS.plan);
  capMap(partnerCache, CACHE_LIMITS.partners);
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

  try {
    if (event === "authenticate") {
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
      const uid = await verifyChatToken(idToken);
      if (!uid) {
        send(socketId, "auth_error", { message: "invalid_token" });
        return;
      }
      if (await isBannedUid(uid)) {
        send(socketId, "auth_error", { message: "account_suspended" });
        try { ws.close(4003, "Account suspended"); } catch {}
        return;
      }
      const attach = { ...attachment!, uid, authDeadline: 0 };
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
      const onlineSet = getOnlineUids();
      const online: Record<string, boolean> = {};
      for (const u of uids) if (partners.has(u)) online[u] = onlineSet.has(u);
      send(socketId, "presence_status", { request_id: requestId, online });
      return;
    }

    if (event === "send_message") {
      const { matchId, targetUid, content, messageId, replyTo } = payload || {};
      if (!matchId || !targetUid || typeof content !== "string" || !content || !uid || content.length > MAX_MESSAGE_CONTENT
          || (replyTo !== undefined && replyTo !== null && typeof replyTo !== "string")) {
        if (messageId) send(socketId, "message_error", { messageId, matchId, error: "invalid_content" });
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
        const res = await fetch(`${config.internalApiUrl}/api/internal/block-check?a=${encodeURIComponent(uid)}&b=${encodeURIComponent(targetUid)}`, {
          headers: { "x-internal-secret": config.internalSecret },
        });
        if (!res.ok) throw new Error("block check failed");
        const data = await res.json();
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
        if (existing.senderUid === uid) {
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
        expiresAt: new Date(Date.now() + ttlMs).toISOString(),
        reactions: {},
        read: false,
        readBy: [],
        edited: false,
        deletedBy: [],
      };
      messages.push(message);
      await persistMessage(matchId, message);

      // Enforce limits
      if (messages.length > MAX_MESSAGES_PER_MATCH) {
        const excess = messages.splice(0, messages.length - MAX_MESSAGES_PER_MATCH);
        await deleteMessages(matchId, excess.map((m) => m.id));
      }

      // Preview
      let preview = content.slice(0, 250);
      try {
        const parsed = JSON.parse(content);
        if (parsed && parsed.e2ee === 1 && typeof parsed.c === "string") {
          preview = "🔒 Encrypted message";
        } else if (parsed && typeof parsed === "object" && typeof parsed.type === "string") {
          if (parsed.type === "image") {
            const caption = typeof parsed.caption === "string" ? parsed.caption.trim() : "";
            preview = caption ? `🖼️ ${caption}` : "🖼️ Photo";
          } else if (parsed.type === "audio") {
            const secs = Math.max(0, Math.round(Number(parsed.duration) || 0));
            const mm = Math.floor(secs / 60);
            const ss = String(secs % 60).padStart(2, "0");
            preview = `🎵 Voice message • ${mm}:${ss}`;
          } else if (parsed.type === "call_record") {
            const kind = parsed.callType === "video" ? "Video call" : "Voice call";
            const secs = Math.max(0, Math.round(Number(parsed.duration) || 0));
            const dur = secs > 0 ? ` • ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}` : "";
            if (parsed.status === "missed") preview = `📞 Missed ${kind.toLowerCase()}`;
            else if (parsed.status === "declined") preview = `📞 Declined ${kind.toLowerCase()}`;
            else preview = `📞 ${kind}${dur}`;
          }
        }
      } catch {}

      await touchMatch(matchId, targetUid, preview);

      const wire = { id, matchId, senderUid: uid, content, replyTo: replyTo || null, timestamp, read: false };
      const sentCount = sendToUid(targetUid, "new_message", wire);

      if (sentCount > 0) {
        send(socketId, "message_delivered", { messageId: id, matchId });
      } else {
        await pushForUid(targetUid, matchId, uid);
        await notifyTelegramChat(targetUid, uid, matchId, preview, id);
      }

      sendToUid(uid, "new_message", wire, socketId);
      send(socketId, "message_sent", { messageId: id, matchId });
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
      if (!checkLimit(uid, "typing", 90, 60_000)) return;
      const { matchId, targetUid } = payload || {};
      if (!matchId || !targetUid || !(await hasMatchAccess(matchId, uid, targetUid))) return;
      sendToUid(targetUid, "partner_typing", { matchId, fromUid: uid });
      return;
    }

    if (event === "stop_typing") {
      if (!checkLimit(uid, "typing", 90, 60_000)) return;
      const { matchId, targetUid } = payload || {};
      if (!matchId || !targetUid || !(await hasMatchAccess(matchId, uid, targetUid))) return;
      sendToUid(targetUid, "partner_stop_typing", { matchId, fromUid: uid });
      return;
    }

    if (event === "message_read") {
      if (!checkLimit(uid, "read", 60, 60_000)) return;
      const { matchId, targetUid, messageIds } = payload || {};
      if (!matchId || !(await hasMatchAccess(matchId, uid, targetUid || ""))) return;
      const ids = Array.isArray(messageIds) ? messageIds.filter((x) => typeof x === "string").slice(0, 500) : [];
      const messages = await loadConversation(matchId);
      for (const msg of messages) {
        if (ids.includes(msg.id) && !msg.readBy.includes(uid)) {
          msg.readBy.push(uid);
          msg.read = true;
          await persistMessage(matchId, msg);
        }
      }
      if (targetUid) {
        const receipt = { matchId, byUid: uid, messageIds: ids };
        sendToUid(targetUid, "messages_read", receipt);
        sendToUid(uid, "messages_read", receipt, socketId);
      }
      return;
    }

    if (event === "react_message") {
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
      if (!checkLimit(uid, "edit", 30, 60_000)) return;
      const { matchId, targetUid, messageId, content } = payload || {};
      const editContent = typeof content === "string" ? content : "";
      if (!matchId || !targetUid || !messageId || !MESSAGE_ID_RE.test(messageId) || !editContent || editContent.length > MAX_MESSAGE_CONTENT || !(await hasMatchAccess(matchId, uid, targetUid))) return;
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
      if (!matchId || !targetUid || !type || type.length > 40 || !(await hasMatchAccess(matchId, uid, targetUid))) {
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
      sendToUid(targetUid, "webrtc_signal", { matchId, fromUid: uid, type, data });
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
      closeWs(ws, 4001, reason);
      closed++;
    }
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
    try { ws.close(1011, "internal_error"); } catch { /* already closing */ }
  };
  ws.removeListener("message", bufferEarly);
  ws.on("message", (data: string | Buffer) => {
    void handleWebSocketMessage(ws, data.toString()).catch(onMessageError);
  });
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
    void handleWebSocketMessage(ws, text).catch((err) => {
      console.error("chat early replay failed:", err);
    });
  }
}

import crypto from "node:crypto";
