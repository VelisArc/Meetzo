// Meetzo chat edge — industry-grade realtime chat backend.
//
// Architecture:
//   ChatHub (single global Durable Object)
//     • WebSocket connections, authenticated with Firebase ID tokens
//     • Presence (online/offline broadcast + presence_ping queries)
//     • Public-key exchange for E2EE, typing, read receipts
//     • Instant message delivery — persists every message into the
//       conversation's MessageHub before acking the sender
//   MessageHub (one Durable Object PER match id)
//     • Authoritative encrypted-message storage (SQLite-backed)
//     • Edit / unsend / delete-for-me / read state
//     • Per-message TTL: free-tier conversations expire after 24 h,
//       premium keeps 365 days (plan verified against API Worker when
//       API_URL is configured)
//
// Messages never touch the primary database — history travels over the
// socket (request_history), so sending and loading are instant.

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return json({ ok: true, service: "meetzo-chat-edge" });
    }

    if (url.pathname !== "/chat" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json({
        ok: true,
        service: "meetzo-encrypted-chat",
        websocketPath: "/chat",
        healthPath: "/health",
      });
    }

    const id = env.CHAT_HUB.idFromName("global");
    const stub = env.CHAT_HUB.get(id);
    return stub.fetch(request);
  },
};

// ---------------------------------------------------------------------------
// Firebase ID token verification (RS256 against Google's public keys)
// ---------------------------------------------------------------------------

const CERTS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const CERTS_TTL_MS = 60 * 60 * 1000;
let certsCache = null;

function b64urlToBytes(s) {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function getGoogleKeys() {
  if (certsCache && Date.now() - certsCache.fetchedAt < CERTS_TTL_MS) return certsCache.keys;
  const res = await fetch(CERTS_URL, { cf: { cacheTtl: 3600 } });
  const data = await res.json();
  const keys = {};
  for (const jwk of Array.isArray(data?.keys) ? data.keys : []) {
    if (jwk?.kid && jwk?.n && jwk?.e) keys[jwk.kid] = { kty: jwk.kty, n: jwk.n, e: jwk.e };
  }
  certsCache = { keys, fetchedAt: Date.now() };
  return keys;
}

async function verifyFirebaseToken(idToken, projectId) {
  const parts = String(idToken).split(".");
  if (parts.length !== 3) return null;
  let header, payload;
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])));
  } catch {
    return null;
  }
  if (header.alg !== "RS256" || !payload.sub) return null;
  const now = Math.floor(Date.now() / 1000);
  if ((payload.exp || 0) < now) return null;
  if (payload.iat && payload.iat > now + 60) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (payload.aud !== projectId) return null;

  const keys = await getGoogleKeys();
  const jwk = keys[header.kid];
  if (!jwk) return null;
  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", use: "sig" },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const ok = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    b64urlToBytes(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
  );
  return ok ? payload : null;
}

// ---------------------------------------------------------------------------
// ChatHub — global connection registry + realtime routing
// ---------------------------------------------------------------------------

const FREE_TTL_MS = 24 * 60 * 60 * 1000;
const PREMIUM_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const MAX_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const PLAN_CACHE_TTL_MS = 5 * 60 * 1000;
const HEARTBEAT_INTERVAL_MS = 25_000;
const HEARTBEAT_TIMEOUT_MS = 60_000;
const MAX_AUTH_ATTEMPTS = 5;
const AUTH_ATTEMPT_WINDOW_MS = 60_000;

export class ChatHub {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.connections = new Map();
    this.uidToSockets = new Map(); // uid -> Set<socketId>
    this.planCache = new Map(); // uid -> { tier, at }
    this.partnerCache = new Map(); // uid -> { partners: Set, at }
    this.sendLimits = new Map(); // uid -> number[] (sliding-window send timestamps)
    this.heartbeatTimer = null;
    this.authAttempts = new Map(); // socketId -> { count, firstAttempt }

    // FIX 3: Evict stale planCache entries every 5 minutes
    this.planCacheCleanup = setInterval(() => {
      const now = Date.now();
      for (const [uid, entry] of this.planCache) {
        if (now - entry.at > PLAN_CACHE_TTL_MS * 2) {
          this.planCache.delete(uid);
        }
      }
    }, 5 * 60 * 1000);
  }

  messageHub(matchId) {
    if (typeof matchId !== "string" || !matchId || matchId.length > 128) return null;
    const id = this.env.MESSAGE_HUB.idFromName(matchId);
    return this.env.MESSAGE_HUB.get(id);
  }

  async hubCall(matchId, path, body) {
    const stub = this.messageHub(matchId);
    if (!stub) return null;
    const res = await stub.fetch(`https://message-hub/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return res.ok ? await res.json() : null;
  }

  // Durable Object ids are not an authorization boundary. Every operation
  // that touches a conversation is checked against the authoritative match
  // row before it reaches MessageHub.
  async hasMatchAccess(matchId, uid, targetUid = "") {
    const env = this.env;
    if (typeof matchId !== "string" || !matchId || matchId.length > 128 ||
        typeof uid !== "string" || !uid || uid.length > 128 ||
        (targetUid && (typeof targetUid !== "string" || targetUid.length > 128)) ||
        !env.API_URL || !env.INTERNAL_SECRET) return false;
    try {
      const query = new URLSearchParams({ matchId, uid });
      if (targetUid) query.set("targetUid", targetUid);
      const res = await fetch(`${env.API_URL}/api/internal/match-access?${query}`, {
        headers: { "X-Internal-Secret": env.INTERNAL_SECRET },
      });
      if (!res.ok) return false;
      const data = await res.json();
      return data?.allowed === true;
    } catch {
      return false;
    }
  }

  // Match partners of a uid (cached 5 min) — presence is only ever
  // shared with actual match partners, never the whole network.
  async getPartners(uid) {
    const cached = this.partnerCache.get(uid);
    if (cached && Date.now() - cached.at < 5 * 60 * 1000) return cached.partners;
    const partners = new Set();
    try {
      if (this.env.API_URL && this.env.INTERNAL_SECRET) {
        const res = await fetch(`${this.env.API_URL}/api/internal/match-partners?uid=${encodeURIComponent(uid)}`, {
          headers: { "X-Internal-Secret": this.env.INTERNAL_SECRET },
        });
        if (res.ok) {
          const data = await res.json();
          for (const p of data?.partners || []) {
            if (typeof p === "string" && p) partners.add(p);
          }
        }
      }
    } catch { /* fail closed: no presence sharing */ }
    if (this.partnerCache.size > 2000) this.partnerCache.clear();
    this.partnerCache.set(uid, { partners, at: Date.now() });
    return partners;
  }

  async sendPresenceToPartners(uid, online) {
    try {
      const partners = await this.getPartners(uid);
      for (const p of partners) {
        this.sendToUid(p, "presence_update", { uid, online });
      }
    } catch { /* presence is best-effort */ }
  }

  // Sliding-window send limiter: 40 messages/min per uid (spam/DoS guard).
  checkSendLimit(uid) {
    const now = Date.now();
    const WIN_MS = 60_000;
    const MAX_SENDS = 40;
    let arr = this.sendLimits.get(uid) || [];
    arr = arr.filter((t) => now - t < WIN_MS);
    if (arr.length >= MAX_SENDS) {
      this.sendLimits.set(uid, arr);
      return false;
    }
    arr.push(now);
    this.sendLimits.set(uid, arr);
    if (this.sendLimits.size > 5000) this.sendLimits.clear();
    return true;
  }

  // Sender's plan decides the message TTL. Falls back to the free-tier TTL
  // when the API Worker is not reachable.
  async resolveTier(uid) {
    const env = this.env;
    if (!env.API_URL || !env.INTERNAL_SECRET) return "free";
    const cached = this.planCache.get(uid);
    if (cached && Date.now() - cached.at < PLAN_CACHE_TTL_MS) {
      return cached.tier || "free";
    }
    try {
      const url = `${env.API_URL}/api/internal/plan-tier/${encodeURIComponent(uid)}`;
      const res = await fetch(url, {
        headers: { "X-Internal-Secret": env.INTERNAL_SECRET },
      });
      if (!res.ok) return "free";
      const data = await res.json();
      const tier = data?.tier || "free";
      this.planCache.set(uid, { tier, at: Date.now() });
      return tier;
    } catch {
      return "free";
    }
  }

  async resolveTtlMs(uid) {
    const tier = await this.resolveTier(uid);
    return tier === "free" ? FREE_TTL_MS : PREMIUM_TTL_MS;
  }

  // Telegram notification when the partner is offline: full message content
  // included, so the user never has to open the chat just to see what
  // arrived. Every message notifies (parity with web push); only the SAME
  // retried message is de-duplicated. Never throws into the send path.
  async notifyTelegramChat(uid, senderUid, matchId, preview, messageId) {
    try {
      const env = this.env;
      if (!env.TELEGRAM_BOT_TOKEN || !env.API_URL || !env.INTERNAL_SECRET) return;
      if (!this.telegramNotifiedIds) this.telegramNotifiedIds = new Map();
      const now = Date.now();
      if (messageId) {
        const last = this.telegramNotifiedIds.get(messageId) || 0;
        if (now - last < 5 * 60 * 1000) return;
        this.telegramNotifiedIds.set(messageId, now);
        if (this.telegramNotifiedIds.size > 500) {
          for (const [k, v] of this.telegramNotifiedIds) {
            if (now - v > 5 * 60 * 1000) this.telegramNotifiedIds.delete(k);
            if (this.telegramNotifiedIds.size <= 500) break;
          }
        }
      }
      const q = new URLSearchParams({ uid, sender: senderUid || "" });
      const res = await fetch(`${env.API_URL}/api/internal/notify-chat?${q}`, {
        headers: { "X-Internal-Secret": env.INTERNAL_SECRET },
      });
      if (!res.ok) return;
      const data = await res.json();
      if (typeof data?.chatId !== "number") return;
      const who = typeof data?.senderName === "string" && data.senderName ? data.senderName : "Someone";
      // Generic text only: message content never leaves the chat surface
      // (no plaintext previews in Telegram notifications).
      let body = "sent you a message";
      if (typeof preview === "string") {
        if (preview.startsWith("📷")) body = "sent you a photo";
        else if (preview.startsWith("🎤")) body = "sent you a voice note";
      }
      await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: data.chatId,
          text: `💬 *${who}:*\n${body}`,
        }),
      });
    } catch { /* notifications must never break messaging */ }
  }

  // Web push when the partner is offline (content stays encrypted, so the
  // notification is generic). Best-effort.
  async pushForUid(uid, matchId) {
    const env = this.env;
    if (!env.INTERNAL_SECRET) return;
    try {
      // Direct request to www.meetzo.online bypasses 308 redirect which would otherwise strip X-Internal-Secret
      await fetch("https://www.meetzo.online/api/push", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Internal-Secret": env.INTERNAL_SECRET,
        },
        body: JSON.stringify({
          toUid: uid,
          kind: "chat",
          name: "Someone",
          matchId,
        }),
      });
    } catch { /* best effort */ }
  }

  // Best-effort conversation-list ordering and last message preview in the
  // primary database. Skipped silently when not configured.
  async touchMatch(matchId, targetUid, lastMessage = "") {
    const env = this.env;
    if (!env.API_URL || !env.INTERNAL_SECRET) return;
    try {
      await fetch(`${env.API_URL}/api/internal/touch-match`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Internal-Secret": env.INTERNAL_SECRET,
        },
        body: JSON.stringify({ matchId, targetUid, lastMessage }),
      });
    } catch { /* ordering is best-effort */ }
  }

  async fetch(request) {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json({ error: "Expected websocket" }, { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const socketId = crypto.randomUUID();

    this.state.acceptWebSocket(server);
    server.serializeAttachment({ socketId, uid: null, publicKey: null, lastSeen: Date.now() });
    this.connections.set(socketId, server);
    this.ensureHeartbeat();

    // FIX 7: Close connections that don't authenticate within 10 seconds
    const authTimeout = setTimeout(() => {
      const attach = server.deserializeAttachment();
      if (!attach?.uid) {
        try { server.close(4001, "Authentication timeout"); } catch { /* socket already gone */ }
      }
    }, 10000);
    server._authTimeout = authTimeout;

    return new Response(null, { status: 101, webSocket: client });
  }

  // Industry-standard heartbeat: probes every connection with a JSON ping.
  // Sockets that stop responding (stale proxies, sleeping tabs) get closed so
  // the client's reconnect logic kicks in instead of silently going dark.
  ensureHeartbeat() {
    if (this.heartbeatTimer) return;
    this.heartbeatTimer = setInterval(() => {
      const now = Date.now();
      for (const [socketId, ws] of [...this.connections]) {
        const attach = ws.deserializeAttachment();
        if (attach && now - (attach.lastSeen || now) > HEARTBEAT_TIMEOUT_MS) {
          try { ws.close(4000, "heartbeat timeout"); } catch { /* already closed */ }
          this.connections.delete(socketId);
          // FIX 1: Remove from uidToSockets reverse index
          const uid = attach.uid;
          if (uid) {
            const sockets = this.uidToSockets.get(uid);
            if (sockets) {
              sockets.delete(socketId);
              if (sockets.size === 0) this.uidToSockets.delete(uid);
            }
          }
          continue;
        }
        this.send(socketId, "ping", { t: now });
      }
      if (this.connections.size === 0 && this.heartbeatTimer) {
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }
    }, HEARTBEAT_INTERVAL_MS);
  }

  async webSocketMessage(ws, rawMessage) {
    const attachment = ws.deserializeAttachment();
    const socketId = attachment?.socketId;
    if (!socketId) return;

    if (attachment) {
      attachment.lastSeen = Date.now();
      ws.serializeAttachment(attachment);
    }

    let parsed;
    try {
      parsed = JSON.parse(typeof rawMessage === "string" ? rawMessage : "");
    } catch {
      return;
    }

    const event = typeof parsed?.event === "string" ? parsed.event : "";
    const payload = parsed?.payload;

    // Everything except the handshake requires a verified uid.
    if (event !== "authenticate" && !attachment?.uid) return;

    // FIX 6: Wrap the entire event dispatch in try-catch
    try {
      if (event === "authenticate") {
        const { idToken } = payload || {};
        if (!idToken) return;
        const now = Date.now();
        const previousAttempts = this.authAttempts.get(socketId);
        const attempts = !previousAttempts || now - previousAttempts.firstAttempt > AUTH_ATTEMPT_WINDOW_MS
          ? { count: 1, firstAttempt: now }
          : { count: previousAttempts.count + 1, firstAttempt: previousAttempts.firstAttempt };
        this.authAttempts.set(socketId, attempts);
        if (attempts.count > MAX_AUTH_ATTEMPTS) {
          this.send(socketId, "auth_error", { message: "too many authentication attempts" });
          try { ws.close(4003, "Too many authentication attempts"); } catch { /* socket already gone */ }
          return;
        }
        try {
          const decoded = await verifyFirebaseToken(idToken, this.env.FIREBASE_PROJECT_ID);
          if (!decoded || !decoded.sub) throw new Error("invalid");
          const attachment = ws.deserializeAttachment() || {};
          if (attachment.uid && attachment.uid !== decoded.sub) {
            const previousSockets = this.uidToSockets.get(attachment.uid);
            previousSockets?.delete(socketId);
            if (previousSockets?.size === 0) this.uidToSockets.delete(attachment.uid);
          }
          // FIX 7: Clear the auth timeout on successful auth
          if (ws._authTimeout) {
            clearTimeout(ws._authTimeout);
            ws._authTimeout = null;
          }
          ws.serializeAttachment({ ...attachment, uid: decoded.sub });
          this.authAttempts.delete(socketId);
          this.send(socketId, "authenticated", { uid: decoded.sub });
          // Maintain reverse index for O(1) socket lookup by uid
          let set = this.uidToSockets.get(decoded.sub);
          if (!set) { set = new Set(); this.uidToSockets.set(decoded.sub, set); }
          set.add(socketId);
          if (this.countSocketsForUid(decoded.sub) === 1) {
            void this.sendPresenceToPartners(decoded.sub, true);
          }
        } catch (e) {
          this.send(socketId, "auth_error", { message: "authentication failed" });
        }
        return;
      }


      if (event === "presence_ping") {
        const requestId = typeof payload?.request_id === "string" ? payload.request_id : "";
        const uids = Array.isArray(payload?.uids)
          ? payload.uids.filter((u) => typeof u === "string" && u).slice(0, 50)
          : [];
        // Oracle guard: only answer for actual match partners.
        const partners = attachment?.uid ? await this.getPartners(attachment.uid) : new Set();
        const online = {};
        const onlineSet = this.getOnlineUids();
        for (const uid of uids) {
          if (partners.has(uid)) online[uid] = onlineSet.has(uid);
        }
        this.send(socketId, "presence_status", { request_id: requestId, online });
        return;
      }

      if (event === "send_message") {
        const { matchId, targetUid, content, messageId, replyTo } = payload || {};
        if (typeof matchId !== "string" || typeof targetUid !== "string" ||
            typeof content !== "string" || !content || !attachment?.uid || content.length > 20000) return;

        if (!(await this.hasMatchAccess(matchId, attachment.uid, targetUid))) {
          this.send(socketId, "message_error", { messageId, matchId, error: "forbidden" });
          return;
        }

        if (!this.checkSendLimit(attachment.uid)) {
          this.send(socketId, "message_error", { messageId, matchId, error: "rate_limited" });
          return;
        }

        // Blocked pairs cannot message each other.
        const env = this.env;
        if (env.API_URL && env.INTERNAL_SECRET) {
          try {
            const q = new URLSearchParams({ a: attachment?.uid || "", b: targetUid });
            const res = await fetch(`${env.API_URL}/api/internal/block-check?${q}`, {
              headers: { "X-Internal-Secret": env.INTERNAL_SECRET },
            });
            const data = await res.json();
            if (data?.blocked) {
              this.send(socketId, "message_error", { messageId, matchId, error: "blocked" });
              return;
            }
          } catch { /* availability must not block chatting */ }
        }

        const id = typeof messageId === "string" && messageId
          ? messageId
          : `msg_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
        const timestamp = new Date().toISOString();

        // Persist FIRST (authoritative store), then deliver instantly.
        const ttlMs = await this.resolveTtlMs(attachment?.uid);
        const stored = await this.hubCall(matchId, "append", {
          id,
          senderUid: attachment?.uid,
          content,
          replyTo: typeof replyTo === "string" && replyTo ? replyTo : null,
          timestamp,
          expiresAt: new Date(Date.now() + ttlMs).toISOString(),
        });
        if (!stored?.ok) {
          this.send(socketId, "message_error", { messageId: id, matchId });
          return;
        }

        // Conversation-list preview: structured payloads (photos, voice
        // notes, call records) become friendly labels. Raw JSON must never
        // be persisted into matches.last_message — it leaks into the UI.
        let preview = content.slice(0, 250);
        try {
          const parsed = JSON.parse(content);
          if (parsed && typeof parsed === "object" && typeof parsed.type === "string") {
            if (parsed.type === "image") {
              const caption = typeof parsed.caption === "string" ? parsed.caption.trim() : "";
              preview = caption ? `📷 ${caption}` : "📷 Photo";
            } else if (parsed.type === "audio") {
              const secs = Math.max(0, Math.round(Number(parsed.duration) || 0));
              const mm = Math.floor(secs / 60);
              const ss = String(secs % 60).padStart(2, "0");
              preview = `🎤 Voice message · ${mm}:${ss}`;
            } else if (parsed.type === "call_record") {
              const kind = parsed.callType === "video" ? "Video call" : "Voice call";
              const secs = Math.max(0, Math.round(Number(parsed.duration) || 0));
              const dur = secs > 0 ? ` · ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}` : "";
              if (parsed.status === "missed") preview = `📵 Missed ${kind.toLowerCase()}`;
              else if (parsed.status === "declined") preview = `📵 Declined ${kind.toLowerCase()}`;
              else preview = `📞 ${kind}${dur}`;
            }
          }
        } catch { /* plain text message — keep truncated content */ }

        void this.touchMatch(matchId, targetUid, preview);

        const sentCount = this.sendToUid(targetUid, "new_message", {
          id,
          matchId,
          senderUid: attachment?.uid,
          content,
          replyTo: typeof replyTo === "string" && replyTo ? replyTo : null,
          timestamp,
          read: false,
        });

        if (sentCount > 0) {
          // Recipient is online and received the message: emit delivered status to sender
          this.send(socketId, "message_delivered", { messageId: id, matchId });
        } else {
          void this.pushForUid(targetUid, matchId);
          void this.notifyTelegramChat(targetUid, attachment?.uid, matchId, preview, id);
        }
        
        // Also sync to sender's OTHER devices if they are logged in on multiple devices
        this.sendToUid(attachment?.uid, "new_message", {
          id,
          matchId,
          senderUid: attachment?.uid,
          content,
          replyTo: typeof replyTo === "string" && replyTo ? replyTo : null,
          timestamp,
          read: false,
        }, socketId); // Exclude the sending socket

        this.send(socketId, "message_sent", { messageId: id, matchId });
        return;
      }

      if (event === "request_history") {
        const requestId = typeof payload?.request_id === "string" ? payload.request_id : "";
        const matchId = typeof payload?.matchId === "string" ? payload.matchId : "";
        const limit = Math.min(Math.max(Number(payload?.limit) || 100, 1), 500);
        if (!matchId || !attachment?.uid) {
          this.send(socketId, "history", { request_id: requestId, matchId, messages: [] });
          return;
        }
        if (!(await this.hasMatchAccess(matchId, attachment.uid))) {
          this.send(socketId, "history", { request_id: requestId, matchId, messages: [] });
          return;
        }
        const result = await this.hubCall(matchId, "list", { uid: attachment.uid, limit });
        this.send(socketId, "history", {
          request_id: requestId,
          matchId,
          messages: result?.messages || [],
        });
        return;
      }

      if (event === "typing") {
        const { matchId, targetUid } = payload || {};
        if (typeof matchId !== "string" || typeof targetUid !== "string" || !(await this.hasMatchAccess(matchId, attachment.uid, targetUid))) return;
        this.sendToUid(targetUid, "partner_typing", { matchId, fromUid: attachment?.uid });
        return;
      }

      if (event === "stop_typing") {
        const { matchId, targetUid } = payload || {};
        if (typeof matchId !== "string" || typeof targetUid !== "string" || !(await this.hasMatchAccess(matchId, attachment.uid, targetUid))) return;
        this.sendToUid(targetUid, "partner_stop_typing", { matchId, fromUid: attachment?.uid });
        return;
      }

      if (event === "message_read") {
        const { matchId, targetUid, messageIds } = payload || {};
        if (typeof matchId !== "string" || !(await this.hasMatchAccess(matchId, attachment.uid, typeof targetUid === "string" ? targetUid : ""))) return;
        void this.hubCall(matchId, "markRead", { messageIds: Array.isArray(messageIds) ? messageIds : [] });
        if (!targetUid) return;
        this.sendToUid(targetUid, "messages_read", { matchId, byUid: attachment?.uid, messageIds: messageIds || [] });
        this.sendToUid(attachment?.uid, "messages_read", { matchId, byUid: attachment?.uid, messageIds: messageIds || [] }, socketId);
        return;
      }

      if (event === "react_message") {
        const { matchId, targetUid, messageId, emoji } = payload || {};
        if (typeof matchId !== "string" || typeof targetUid !== "string" || typeof messageId !== "string" || !messageId || !(await this.hasMatchAccess(matchId, attachment.uid, targetUid))) return;
        const result = await this.hubCall(matchId, "react", {
          messageId,
          uid: attachment?.uid,
          emoji: typeof emoji === "string" ? emoji.slice(0, 8) : "",
        });
        if (!result?.ok) return;
        this.sendToUid(targetUid, "message_reaction", {
          matchId,
          byUid: attachment?.uid,
          messageId,
          emoji: result.emoji || null,
        });
        this.sendToUid(attachment?.uid, "message_reaction", {
          matchId,
          byUid: attachment?.uid,
          messageId,
          emoji: result.emoji || null,
        }, socketId);
        return;
      }

      if (event === "edit_message") {
        const { matchId, targetUid, messageId, content } = payload || {};
        if (typeof matchId !== "string" || typeof targetUid !== "string" || typeof messageId !== "string" || typeof content !== "string" || !messageId || !content || content.length > 20000 || !(await this.hasMatchAccess(matchId, attachment.uid, targetUid))) return;
        const result = await this.hubCall(matchId, "edit", {
          messageId,
          senderUid: attachment?.uid,
          content,
        });
        if (!result?.ok) return;
        this.sendToUid(targetUid, "message_updated", {
          matchId,
          byUid: attachment?.uid,
          messageId,
          content,
        });
        this.sendToUid(attachment?.uid, "message_updated", {
          matchId,
          byUid: attachment?.uid,
          messageId,
          content,
        }, socketId);
        return;
      }

      if (event === "delete_message") {
        const { matchId, targetUid, messageId } = payload || {};
        if (typeof matchId !== "string" || typeof targetUid !== "string" || typeof messageId !== "string" || !messageId || !(await this.hasMatchAccess(matchId, attachment.uid, targetUid))) return;
        const result = await this.hubCall(matchId, "delete", { messageId, senderUid: attachment?.uid });
        if (!result?.ok) return;
        this.sendToUid(targetUid, "message_deleted", { matchId, byUid: attachment?.uid, messageId });
        this.sendToUid(attachment?.uid, "message_deleted", { matchId, byUid: attachment?.uid, messageId }, socketId);
        return;
      }

      if (event === "delete_for_me") {
        const { matchId, messageId } = payload || {};
        if (typeof matchId !== "string" || typeof messageId !== "string" || !messageId || !(await this.hasMatchAccess(matchId, attachment.uid))) return;
        await this.hubCall(matchId, "deleteForMe", { messageId, uid: attachment?.uid });
        return;
      }

      if (event === "clear_chat") {
        const { matchId } = payload || {};
        if (typeof matchId !== "string" || !(await this.hasMatchAccess(matchId, attachment.uid))) return;
        await this.hubCall(matchId, "clearChat", { uid: attachment?.uid });
        return;
      }

      // FIX 5: WebRTC signals validated against match participation
      if (event === "webrtc_signal") {
        const { matchId, targetUid, type, data } = payload || {};
        if (typeof matchId !== "string" || typeof targetUid !== "string" || typeof type !== "string" || !type || type.length > 40 || !(await this.hasMatchAccess(matchId, attachment.uid, targetUid))) {
          this.send(socketId, "error", { message: "Not authorized" });
          return;
        }
        // Only known call-signalling types, max 4KB payload (blob-relay guard).
        const WEBRTC_TYPES = new Set(["offer", "answer", "ice_candidate", "call_request", "call_accepted", "call_declined", "end_call"]);
        let dataSize = 0;
        try {
          dataSize = JSON.stringify(data ?? null).length;
        } catch {
          this.send(socketId, "error", { message: "Invalid signal data" });
          return;
        }
        if (!WEBRTC_TYPES.has(type) || dataSize > 4096) {
          this.send(socketId, "error", { message: "Invalid signal" });
          return;
        }
        this.sendToUid(targetUid, "webrtc_signal", {
          matchId,
          fromUid: attachment?.uid,
          type,
          data
        });
        return;
      }
    } catch (err) {
      console.error("Error handling message:", err);
      this.send(socketId, "error", { message: "Internal server error" });
    }
  }

  webSocketClose(ws) {
    const attachment = ws.deserializeAttachment();
    const socketId = attachment?.socketId;
    if (socketId) {
      this.connections.delete(socketId);
      this.authAttempts.delete(socketId);
    }
    // FIX 7: Clear auth timeout on close
    if (ws._authTimeout) {
      clearTimeout(ws._authTimeout);
      ws._authTimeout = null;
    }
    const uid = attachment?.uid;
    if (uid) {
      const set = this.uidToSockets.get(uid);
      if (set) {
        set.delete(socketId);
        if (set.size === 0) this.uidToSockets.delete(uid);
      }
      if (this.countSocketsForUid(uid) === 0) {
        void this.sendPresenceToPartners(uid, false);
      }
    }
    if (this.connections.size === 0 && this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  webSocketError(ws, error) {
    this.webSocketClose(ws);
  }

  getSocketIdForUid(uid) {
    if (!uid) return null;
    const set = this.uidToSockets.get(uid);
    if (!set || set.size === 0) return null;
    return set.values().next().value;
  }

  sendToUid(uid, event, payload, excludeSocketId = null) {
    if (!uid) return 0;
    const set = this.uidToSockets.get(uid);
    if (!set || set.size === 0) return 0;
    let count = 0;
    for (const sid of set) {
      if (sid !== excludeSocketId) {
        this.send(sid, event, payload);
        count++;
      }
    }
    return count;
  }

  countSocketsForUid(uid) {
    if (!uid) return 0;
    const set = this.uidToSockets.get(uid);
    return set ? set.size : 0;
  }

  getOnlineUids() {
    return new Set(this.uidToSockets.keys());
  }

  broadcast(event, payload) {
    for (const socketId of this.connections.keys()) {
      this.send(socketId, event, payload);
    }
  }

  // FIX 2: Memory leak - uidToSockets not cleaned on send failure
  send(socketId, event, payload) {
    const ws = this.connections.get(socketId);
    if (!ws) return;
    try {
      ws.send(JSON.stringify({ event, payload }));
    } catch {
      this.connections.delete(socketId);
      // CLEANUP: Remove from uidToSockets
      const attach = ws.deserializeAttachment();
      const uid = attach?.uid;
      if (uid) {
        const sockets = this.uidToSockets.get(uid);
        if (sockets) {
          sockets.delete(socketId);
          if (sockets.size === 0) this.uidToSockets.delete(uid);
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// MessageHub — one Durable Object per conversation, authoritative storage
// ---------------------------------------------------------------------------

const MAX_MESSAGES_PER_MATCH = 1000;
const MAX_MESSAGE_CONTENT = 20000;

export class MessageHub {
  constructor(state) {
    this.state = state;
  }

  msgKey(timestamp, id) {
    return `m:${String(timestamp).padStart(30, "0")}:${id}`;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\//, "").replace(/\/$/, "");
    let body = {};
    try {
      body = await request.json();
    } catch { /* empty body */ }

    switch (path) {
      case "append":
        return await this.append(body);
      case "list":
        return await this.list(body);
      case "edit":
        return await this.edit(body);
      case "delete":
        return await this.del(body);
      case "deleteForMe":
        return await this.deleteForMe(body);
      case "clearChat":
        return await this.clearChat(body);
      case "markRead":
        return await this.markRead(body);
      case "react":
        return await this.react(body);
      default:
        return json({ error: "Unknown action" }, { status: 404 });
    }
  }

  async append(body) {
    const { id, senderUid, content, timestamp, expiresAt, replyTo } = body || {};
    if (typeof id !== "string" || !id || id.length > 256 || typeof content !== "string" || !content || content.length > MAX_MESSAGE_CONTENT || typeof senderUid !== "string" || !senderUid || senderUid.length > 128) {
      return json({ ok: false, error: "invalid" }, { status: 400 });
    }
    const existingKey = await this.state.storage.get(`i:${id}`);
    if (typeof existingKey === "string") {
      const existing = await this.state.storage.get(existingKey);
      if (existing) return json({ ok: true, message: existing });
    }
    const ts = typeof timestamp === "string" ? timestamp : new Date().toISOString();
    const message = {
      id,
      senderUid,
      content,
      replyTo: typeof replyTo === "string" && replyTo ? replyTo : null,
      reactions: {},
      timestamp: ts,
      read: false,
      edited: false,
      deletedBy: [],
      expiresAt: typeof expiresAt === "string" ? expiresAt : null,
    };
    await this.state.storage.put(this.msgKey(ts, id), message);
    await this.state.storage.put(`i:${id}`, this.msgKey(ts, id));
    void this.enforceLimits();
    return json({ ok: true, message });
  }

  async clearChat(body) {
    const { uid } = body || {};
    if (typeof uid !== "string" || !uid) return json({ ok: false, error: "invalid" }, { status: 400 });
    const clearedAt = new Date().toISOString();
    await this.state.storage.put(`clearedAt:${uid}`, clearedAt);
    return json({ ok: true });
  }

  async list(body) {
    const { uid, limit } = body || {};
    const max = Math.min(Math.max(Number(limit) || 100, 1), 500);
    const now = Date.now();
    const expiredKeys = [];

    const clearedAt = typeof uid === "string" ? (await this.state.storage.get(`clearedAt:${uid}`)) : null;

    const entries = await this.state.storage.list({ prefix: "m:" });
    const messages = [];
    for (const [key, msg] of entries) {
      const msgAgeMs = now - new Date(msg.timestamp || now).getTime();
      if ((msg.expiresAt && new Date(msg.expiresAt).getTime() < now) || msgAgeMs > MAX_TTL_MS) {
        expiredKeys.push(key);
        continue;
      }
      if (clearedAt && msg.timestamp <= clearedAt) continue;
      if (Array.isArray(msg.deletedBy) && typeof uid === "string" && msg.deletedBy.includes(uid)) continue;
      messages.push(toWire(msg));
    }
    if (expiredKeys.length) {
      void this.state.storage.delete(expiredKeys);
    }

    messages.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    return json({ ok: true, messages: messages.slice(-max) });
  }

  async findByIndex(messageId) {
    const key = await this.state.storage.get(`i:${messageId}`);
    if (typeof key !== "string") return null;
    const msg = await this.state.storage.get(key);
    return msg ? { key, msg } : null;
  }

  async edit(body) {
    const { messageId, senderUid, content } = body || {};
    if (typeof messageId !== "string" || !messageId || typeof senderUid !== "string" || !senderUid || typeof content !== "string" || !content || content.length > MAX_MESSAGE_CONTENT) {
      return json({ ok: false, error: "invalid" }, { status: 400 });
    }
    const found = await this.findByIndex(messageId);
    if (!found || found.msg.senderUid !== senderUid) return json({ ok: false, error: "not found" }, { status: 404 });
    found.msg.content = content;
    found.msg.edited = true;
    await this.state.storage.put(found.key, found.msg);
    return json({ ok: true });
  }

  async del(body) {
    const { messageId, senderUid } = body || {};
    const found = await this.findByIndex(messageId);
    if (!found || found.msg.senderUid !== senderUid) return json({ ok: false, error: "not found" }, { status: 404 });
    await this.state.storage.delete([found.key, `i:${messageId}`]);
    return json({ ok: true });
  }

  async deleteForMe(body) {
    const { messageId, uid } = body || {};
    if (typeof uid !== "string" || !uid) return json({ ok: false, error: "invalid" }, { status: 400 });
    const found = await this.findByIndex(messageId);
    if (!found) return json({ ok: true }); // already gone — nothing to hide
    found.msg.deletedBy = Array.isArray(found.msg.deletedBy) ? found.msg.deletedBy : [];
    if (!found.msg.deletedBy.includes(uid)) found.msg.deletedBy.push(uid);
    await this.state.storage.put(found.key, found.msg);
    return json({ ok: true });
  }

  async markRead(body) {
    const ids = Array.isArray(body?.messageIds) ? body.messageIds.filter((x) => typeof x === "string").slice(0, 500) : [];
    for (const id of ids) {
      const found = await this.findByIndex(id);
      if (found && !found.msg.read) {
        found.msg.read = true;
        await this.state.storage.put(found.key, found.msg);
      }
    }
    return json({ ok: true });
  }

  async react(body) {
    const { messageId, uid, emoji } = body || {};
    if (typeof uid !== "string" || !uid) return json({ ok: false, error: "invalid" }, { status: 400 });
    const found = await this.findByIndex(messageId);
    if (!found) return json({ ok: false, error: "not found" }, { status: 404 });
    // Emoji-only reactions: reject markup/script payloads (stored-XSS guard).
    const clean = typeof emoji === "string" ? Array.from(emoji).slice(0, 2).join("") : "";
    const safeEmoji = clean && /\p{Extended_Pictographic}/u.test(clean) ? clean : "";
    const reactions = found.msg.reactions && typeof found.msg.reactions === "object" ? found.msg.reactions : {};
    if (safeEmoji && safeEmoji !== "none") reactions[uid] = safeEmoji;
    else delete reactions[uid];
    found.msg.reactions = reactions;
    await this.state.storage.put(found.key, found.msg);
    return json({ ok: true, emoji: reactions[uid] || null });
  }

  // Keeps the conversation log bounded (oldest messages beyond the cap go).
  async enforceLimits() {
    try {
      const entries = await this.state.storage.list({ prefix: "m:" });
      const keys = [...entries.keys()];
      if (keys.length > MAX_MESSAGES_PER_MATCH) {
        const excess = keys.length - MAX_MESSAGES_PER_MATCH;
        const staleIdx = [];
        for (const key of keys.slice(0, excess)) {
          const id = key.split(":").pop();
          if (id) staleIdx.push(`i:${id}`);
        }
        await this.state.storage.delete([...keys.slice(0, excess), ...staleIdx]);
      }
    } catch { /* cleanup is best-effort */ }
  }
}

function toWire(msg) {
  return {
    id: msg.id,
    senderUid: msg.senderUid,
    content: msg.content,
    replyTo: msg.replyTo || null,
    reactions: msg.reactions && typeof msg.reactions === "object" ? msg.reactions : {},
    timestamp: msg.timestamp,
    read: msg.read === true,
    edited: msg.edited === true,
    deletedBy: Array.isArray(msg.deletedBy) ? msg.deletedBy : [],
  };
}

function json(data, init) {
  return new Response(JSON.stringify(data, null, 2), {
    ...init,
    headers: { "content-type": "application/json; charset=utf-8", ...(init?.headers || {}) },
  });
}
