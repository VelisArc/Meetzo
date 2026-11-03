// Meetzo chat edge — realtime 1:1 chat over native WebSockets + Durable
// Objects, plus a Telegram bridge for offline users.
//
// Architecture:
//   Entry worker  — announces the WebSocket endpoint, enforces an origin
//                   allowlist, optionally verifies the Firebase ID token from
//                   ?token= before the upgrade, and hands the socket to the
//                   global registry DO.
//   ChatHub       — connection registry + realtime routing. Presence is
//                   match-partner-scoped only. Delivery is verified: a
//                   "delivered" tick is only sent after a successful write to
//                   the recipient's socket.
//   MessageHub    — one durable object per conversation: authoritative message
//                   storage with TTL + size caps enforced by alarms.
//
// Security/honesty notes:
//   - Identity is a Firebase ID token (RS256 verified against Google JWKS)
//     presented either at connect (?token=) or on the "authenticate" event.
//     No socket can send or receive anything before a verified uid.
//   - Messages are stored server-side (the service needs them for history,
//     moderation and the Telegram bridge). This is transport + at-rest
//     confidentiality between clients, NOT true end-to-end encryption.

const CERTS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const CERTS_TTL_MS = 60 * 60 * 1000;
const FREE_TTL_MS = 24 * 60 * 60 * 1000;
const PREMIUM_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const MAX_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const PLAN_CACHE_TTL_MS = 5 * 60 * 1000;
const HEARTBEAT_INTERVAL_MS = 25_000;
const HEARTBEAT_TIMEOUT_MS = 60_000;
const MAX_AUTH_ATTEMPTS = 5;
const AUTH_ATTEMPT_WINDOW_MS = 60_000;
const AUTH_DEADLINE_MS = 10_000;
const MATCH_ACCESS_CACHE_MS = 30_000;
const NOTIFY_COOLDOWN_MS = 30_000;
const NOTIFY_DAILY_CAP = 100;
const MAX_SEND_PER_MIN = 40;
const MAX_SOCKETS = 20_000;
const MESSAGE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

// Browsers always send an Origin; native WebViews may not. Missing origins are
// accepted only because every action still requires a verified token — the
// allowlist exists to stop random web pages holding sockets open.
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

function isAllowedWsOrigin(origin) {
  if (!origin) return true; // non-browser client; auth is still mandatory
  if (ALLOWED_WS_ORIGINS.has(origin)) return true;
  try {
    const host = new URL(origin).hostname;
    // Meetzo preview deployments only; require the project label to start
    // with "meetzo" instead of matching any host that merely contains it.
    if (/^meetzo(?:-[a-z0-9-]+)?\.vercel\.app$/.test(host)) return true;
  } catch { /* not a URL */ }
  return false;
}

function json(data, init) {
  return new Response(JSON.stringify(data, null, 2), {
    ...init,
    headers: { "content-type": "application/json; charset=utf-8", ...(init?.headers || {}) },
  });
}

function logEvent(level, event, fields = {}) {
  try {
    console.log(JSON.stringify({
      level, event, service: "meetzo-chat-edge", ts: new Date().toISOString(), ...fields,
    }));
  } catch { /* logging must never throw */ }
}

// Constant-time string comparison for shared secrets. Returning early on a
// length mismatch is unavoidable (length itself is not secret), but equal
// lengths are always compared in full.
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ---------------------------------------------------------------------------
// Firebase ID token verification (RS256 against Google's public keys)
// ---------------------------------------------------------------------------

let certsCache = null; // { keys: Map<kid, CryptoKey>, fetchedAt }

function b64urlToBytes(s) {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function getGoogleKeys() {
  if (certsCache && Date.now() - certsCache.fetchedAt < CERTS_TTL_MS) return certsCache.keys;
  let res;
  try {
    res = await fetch(CERTS_URL, { cf: { cacheTtl: 3600 } });
  } catch (e) {
    // Distinguish "Google unreachable" (transient) from "invalid token" so
    // clients can back off instead of reconnect-storming.
    const err = new Error("certs_unavailable");
    err.cause = e;
    throw err;
  }
  if (!res.ok) {
    const err = new Error("certs_unavailable");
    throw err;
  }
  const data = await res.json();
  const keys = new Map();
  for (const jwk of Array.isArray(data?.keys) ? data.keys : []) {
    if (jwk?.kid && jwk?.n && jwk?.e) {
      try {
        keys.set(jwk.kid, await crypto.subtle.importKey(
          "jwk",
          { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", use: "sig" },
          { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
          false,
          ["verify"],
        ));
      } catch { /* skip unimportable key */ }
    }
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
  const key = keys.get(header.kid);
  if (!key) return null;
  const ok = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    b64urlToBytes(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  return ok ? payload : null;
}

// ---------------------------------------------------------------------------
// Entry worker
// ---------------------------------------------------------------------------

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return json({ ok: true, service: "meetzo-chat-edge", version: "2.18.0" });
    }

    // Internal, server-to-server live stats for the admin console. Guarded by
    // the shared worker secret so socket/online counts are never public.
    if (url.pathname === "/internal/stats") {
      if (!env.INTERNAL_SECRET || !safeEqual(request.headers.get("x-internal-secret") || "", env.INTERNAL_SECRET)) {
        return json({ error: "forbidden" }, { status: 403 });
      }
      try {
        const id = env.CHAT_HUB.idFromName("global");
        const res = await env.CHAT_HUB.get(id).fetch("https://hub/stats");
        const stats = await res.json().catch(() => ({}));
        // A hibernating hub may briefly still run the previous script after a
        // deploy; treat a malformed reply as "stats unavailable" instead of
        // reporting fake zeroes.
        if (!res.ok || typeof stats.sockets !== "number") {
          return json({ ok: false, error: "stats unavailable" });
        }
        return json({ ok: true, service: "meetzo-chat-edge", version: "2.18.0", ...stats });
      } catch {
        return json({ ok: false, error: "unavailable" });
      }
    }

    // Internal: erase per-conversation Durable Object history when an account
    // is deleted. Guarded by the shared secret like /internal/stats.
    if (url.pathname === "/internal/purge") {
      if (!env.INTERNAL_SECRET || !safeEqual(request.headers.get("x-internal-secret") || "", env.INTERNAL_SECRET)) {
        return json({ error: "forbidden" }, { status: 403 });
      }
      if (request.method !== "POST") return json({ error: "method_not_allowed" }, { status: 405 });
      const body = await request.json().catch(() => ({}));
      const ids = Array.isArray(body?.matchIds)
        ? body.matchIds
            .filter((id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id))
            .slice(0, 500)
        : [];
      let purged = 0;
      for (const id of ids) {
        try {
          const stub = env.MESSAGE_HUB.get(env.MESSAGE_HUB.idFromName(id));
          const res = await stub.fetch("https://message/purge", { method: "POST" });
          if (res.ok) purged += 1;
        } catch (e) {
          logEvent("warn", "message_purge_failed", { matchId: id, err: String(e) });
        }
      }
      return json({ ok: true, requested: ids.length, purged });
    }

    if (url.pathname !== "/chat" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json({ error: "not found" }, { status: 404 });
    }

    // Origin gate happens BEFORE the upgrade is accepted: a random web page
    // cannot hold sockets open against the registry, not even for 10s.
    if (!isAllowedWsOrigin(request.headers.get("origin"))) {
      return json({ error: "origin_not_allowed" }, { status: 403 });
    }

    // Preferred handshake: ?token=<Firebase idToken>. Verifying here means the
    // DO only ever binds pre-verified identities (the legacy
    // "authenticate" event stays supported for older clients).
    const token = url.searchParams.get("token");
    if (token) {
      let decoded = null;
      try {
        decoded = await verifyFirebaseToken(token, env.FIREBASE_PROJECT_ID);
      } catch (e) {
        logEvent("warn", "handshake_token_verify_failed", { err: String(e) });
        return json({ error: "auth_unavailable" }, { status: 503 });
      }
      if (!decoded?.sub) return json({ error: "invalid_token" }, { status: 401 });
      // Banned accounts cannot open a socket at all.
      if (env.API_URL && env.INTERNAL_SECRET) {
        try {
          const res = await fetch(
            `${env.API_URL}/api/internal/account-status?uid=${encodeURIComponent(decoded.sub)}`,
            { headers: { "X-Internal-Secret": env.INTERNAL_SECRET } },
          );
          const status = await res.json().catch(() => ({}));
          if (status?.banned) return json({ error: "account_suspended" }, { status: 403 });
        } catch { /* match-access re-checks on every send */ }
      }
    }

    const id = env.CHAT_HUB.idFromName("global");
    const stub = env.CHAT_HUB.get(id);
    return stub.fetch(request);
  },
};

// ---------------------------------------------------------------------------
// ChatHub — connection registry + realtime routing
// ---------------------------------------------------------------------------
//
// Hibernation-safety rule: the ONLY source of truth for which sockets exist
// and who they belong to is the WebSocket attachment, which survives
// hibernation. In-memory maps are caches that are rebuilt on demand. That is
// what makes routing survive DO evictions (a stale in-memory map silently
// reported online users as offline, suppressing delivery and firing spurious
// push/Telegram notifications).

export class ChatHub {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    // caches only — rebuilt from attachments when cold / suspect
    this.wsById = new Map();       // socketId -> ws
    this.planCache = new Map();    // uid -> { tier, at, stale }
    this.partnerCache = new Map(); // uid -> { partners: Set, at }
    this.sendLimits = new Map();   // `${uid}:${bucket}` -> timestamps[]
    this.authAttempts = new Map(); // socketId -> { count, firstAttempt }
    this.notifyLog = new Map();    // `${uid}:${matchId}` -> last notified
    this.notifyDaily = new Map();  // uid -> { day, count }
    this.matchAccessCache = new Map(); // matchId -> { users: string[], at }
    this.banCache = new Map(); // uid -> { banned: boolean, at }
    this.heartbeatTimer = null;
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

  // ── Live sockets (hibernation-safe) ──────────────────────────────────────

  liveSockets() {
    try {
      return this.state.getWebSockets();
    } catch {
      return [];
    }
  }

  getWs(socketId) {
    if (!socketId) return null;
    const cached = this.wsById.get(socketId);
    if (cached) return cached;
    for (const ws of this.liveSockets()) {
      const a = ws.deserializeAttachment();
      if (a?.socketId === socketId) {
        this.wsById.set(socketId, ws);
        return ws;
      }
    }
    return null;
  }

  socketsForUid(uid) {
    if (!uid) return [];
    const out = [];
    for (const ws of this.liveSockets()) {
      const a = ws.deserializeAttachment();
      if (a?.uid === uid) out.push(ws);
    }
    return out;
  }

  getOnlineUids() {
    const set = new Set();
    for (const ws of this.liveSockets()) {
      const a = ws.deserializeAttachment();
      if (a?.uid) set.add(a.uid);
    }
    return set;
  }

  countSocketsForUid(uid, excludeWs = null) {
    let n = 0;
    for (const ws of this.liveSockets()) {
      if (ws === excludeWs) continue;
      if (ws.deserializeAttachment()?.uid === uid) n++;
    }
    return n;
  }

  // Send to one socket. Returns true only when the write succeeded — callers
  // must not report "delivered" for a socket that died mid-flight.
  send(socketId, event, payload) {
    const ws = this.getWs(socketId);
    if (!ws) return false;
    try {
      ws.send(JSON.stringify({ event, payload }));
      return true;
    } catch (e) {
      this.wsById.delete(socketId);
      try { ws.close(4006, "send failed"); } catch { /* already gone */ }
      logEvent("warn", "socket_send_failed", { socketId, err: String(e) });
      return false;
    }
  }

  // Deliver to every live socket of a uid. Counts successes only.
  sendToUid(uid, event, payload, excludeSocketId = null) {
    if (!uid) return 0;
    let count = 0;
    for (const ws of this.socketsForUid(uid)) {
      const a = ws.deserializeAttachment();
      if (a?.socketId === excludeSocketId) continue;
      if (this.send(a?.socketId, event, payload)) count++;
    }
    return count;
  }

  // ── Rate limits ──────────────────────────────────────────────────────────

  // Generic sliding-window limiter (per uid + bucket). Deliberately in-memory:
  // its job is burst shedding, not accounting.
  checkLimit(uid, bucket, max, windowMs) {
    const key = `${uid}:${bucket}`;
    const now = Date.now();
    let arr = this.sendLimits.get(key) || [];
    arr = arr.filter((t) => now - t < windowMs);
    if (arr.length >= max) {
      this.sendLimits.set(key, arr);
      return false;
    }
    arr.push(now);
    this.sendLimits.set(key, arr);
    if (this.sendLimits.size > 5000) this.evictOldest(this.sendLimits);
    return true;
  }

  // Map oldest-entry eviction (insertion-ordered) — never wholesale clear():
  // clearing every user's counters at once opens a burst window.
  evictOldest(map) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }

  // ── Authorization oracles (cached briefly) ───────────────────────────────

  async isBannedUid(uid) {
    if (typeof uid !== "string" || !uid) return false;
    const cached = this.banCache.get(uid);
    if (cached && Date.now() - cached.at < 60_000) return cached.banned;
    let banned = false;
    try {
      const env = this.env;
      if (env.API_URL && env.INTERNAL_SECRET) {
        const res = await fetch(
          `${env.API_URL}/api/internal/account-status?uid=${encodeURIComponent(uid)}`,
          { headers: { "X-Internal-Secret": env.INTERNAL_SECRET } },
        );
        if (res.ok) {
          const data = await res.json();
          banned = data?.banned === true;
        }
      }
    } catch (e) {
      logEvent("warn", "account_status_failed", { err: String(e) });
      return false; // availability; per-send match-access still fails closed
    }
    if (this.banCache.size > 5000) this.banCache.clear();
    this.banCache.set(uid, { banned, at: Date.now() });
    return banned;
  }

  async hasMatchAccess(matchId, uid, targetUid = "") {
    const env = this.env;
    if (typeof matchId !== "string" || !matchId || matchId.length > 128 ||
        typeof uid !== "string" || !uid || uid.length > 128 ||
        (targetUid && (typeof targetUid !== "string" || targetUid.length > 128)) ||
        !env.API_URL || !env.INTERNAL_SECRET) return false;
    const cached = this.matchAccessCache.get(matchId);
    if (cached && Date.now() - cached.at < MATCH_ACCESS_CACHE_MS) {
      if (!cached.users.includes(uid)) return false;
      return !targetUid || cached.users.includes(targetUid);
    }
    try {
      const query = new URLSearchParams({ matchId, uid });
      if (targetUid) query.set("targetUid", targetUid);
      const res = await fetch(`${env.API_URL}/api/internal/match-access?${query}`, {
        headers: { "X-Internal-Secret": env.INTERNAL_SECRET },
      });
      if (!res.ok) return false;
      const data = await res.json();
      const allowed = data?.allowed === true;
      if (allowed && Array.isArray(data.users)) {
        this.matchAccessCache.set(matchId, { users: data.users, at: Date.now() });
      }
      return allowed;
    } catch (e) {
      logEvent("warn", "match_access_failed", { matchId, err: String(e) });
      return false;
    }
  }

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
    if (this.partnerCache.size > 2000) this.evictOldest(this.partnerCache);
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

  // ── Plan / TTL ───────────────────────────────────────────────────────────

  async resolveTier(uid) {
    const env = this.env;
    if (!env.API_URL || !env.INTERNAL_SECRET) return "free";
    const cached = this.planCache.get(uid);
    if (cached && Date.now() - cached.at < (cached.stale ? 5_000 : PLAN_CACHE_TTL_MS)) {
      return cached.tier || "free";
    }
    try {
      const url = `${env.API_URL}/api/internal/plan-tier/${encodeURIComponent(uid)}`;
      const res = await fetch(url, {
        headers: { "X-Internal-Secret": env.INTERNAL_SECRET },
      });
      if (!res.ok) {
        // Negative cache: an API incident must not add a failing round trip
        // to every single message.
        this.planCache.set(uid, { tier: "free", at: Date.now(), stale: true });
        return "free";
      }
      const data = await res.json();
      const tier = data?.tier || "free";
      this.planCache.set(uid, { tier, at: Date.now(), stale: false });
      return tier;
    } catch {
      this.planCache.set(uid, { tier: "free", at: Date.now(), stale: true });
      return "free";
    }
  }

  async resolveTtlMs(uid) {
    const tier = await this.resolveTier(uid);
    return tier === "free" ? FREE_TTL_MS : PREMIUM_TTL_MS;
  }

  // ── Offline notifications (cooldown-guarded) ─────────────────────────────

  canNotify(key) {
    const now = Date.now();
    const last = this.notifyLog.get(key) || 0;
    if (now - last < NOTIFY_COOLDOWN_MS) return false;
    this.notifyLog.set(key, now);
    if (this.notifyLog.size > 2000) this.evictOldest(this.notifyLog);
    return true;
  }

  canNotifyToday(uid) {
    const day = new Date().toISOString().slice(0, 10);
    const entry = this.notifyDaily.get(uid);
    if (!entry || entry.day !== day) {
      this.notifyDaily.set(uid, { day, count: 1 });
      return true;
    }
    entry.count += 1;
    return entry.count <= NOTIFY_DAILY_CAP;
  }

  // Telegram notification when the partner is offline. Generic text only —
  // message content never leaves the chat surface (no plaintext previews).
  async notifyTelegramChat(uid, senderUid, matchId, preview, messageId) {
    try {
      const env = this.env;
      if (!env.TELEGRAM_BOT_TOKEN || !env.API_URL || !env.INTERNAL_SECRET) return;
      if (messageId) {
        const last = this.notifyLog.get(`tg:${messageId}`) || 0;
        if (Date.now() - last < 5 * 60 * 1000) return;
        this.notifyLog.set(`tg:${messageId}`, Date.now());
      }
      // Per (recipient, conversation) cooldown + daily cap: without them one
      // sender could page a partner 40 times a minute.
      if (!this.canNotify(`cooldown:${uid}:${matchId}`)) return;
      if (!this.canNotifyToday(uid)) return;

      const q = new URLSearchParams({ uid, sender: senderUid || "" });
      const res = await fetch(`${env.API_URL}/api/internal/notify-chat?${q}`, {
        headers: { "X-Internal-Secret": env.INTERNAL_SECRET },
      });
      if (!res.ok) {
        logEvent("warn", "telegram_notify_lookup_failed", { status: res.status });
        return;
      }
      const data = await res.json();
      if (typeof data?.chatId !== "number") return;
      const who = typeof data?.senderName === "string" && data.senderName ? data.senderName : "Someone";
      let body = "sent you a message";
      if (typeof preview === "string") {
        if (preview.startsWith("📷")) body = "sent you a photo";
        else if (preview.startsWith("🎤")) body = "sent you a voice note";
      }
      const sent = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: data.chatId,
          text: `💬 *${who}:*\n${body}`,
        }),
      });
      if (!sent.ok) logEvent("warn", "telegram_send_failed", { status: sent.status });
    } catch (e) {
      logEvent("warn", "telegram_notify_failed", { err: String(e) });
    }
  }

  // Web push when the partner is offline (content stays encrypted, so the
  // notification is generic). Best-effort.
  async pushForUid(uid, matchId, fromUid = "") {
    const env = this.env;
    if (!env.INTERNAL_SECRET) return;
    try {
      if (!this.canNotify(`push:${uid}:${matchId}`)) return;
      if (!this.canNotifyToday(uid)) return;
      // Direct request to www.meetzo.online bypasses a 308 redirect that
      // would strip X-Internal-Secret. Overridable via PUSH_URL.
      const pushUrl = env.PUSH_URL || "https://www.meetzo.online/api/push";
      const sent = await fetch(pushUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Internal-Secret": env.INTERNAL_SECRET,
        },
        body: JSON.stringify({
          toUid: uid,
          kind: "chat",
          // The web route resolves the display name from this uid — the
          // notification never trusts a client-supplied name.
          ...(fromUid ? { fromUid } : {}),
          matchId,
        }),
      });
      if (!sent.ok) logEvent("warn", "web_push_failed", { status: sent.status });
    } catch (e) {
      logEvent("warn", "web_push_failed", { err: String(e) });
    }
  }

  // Best-effort conversation-list ordering and last-message preview.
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
    } catch (e) {
      logEvent("warn", "touch_match_failed", { err: String(e) });
    }
  }

  // ── WebSocket lifecycle ──────────────────────────────────────────────────

  async fetch(request) {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      // Internal stats probe (entry worker -> hub), never exposed publicly.
      const url = new URL(request.url);
      if (url.pathname === "/stats") {
        return json({
          ok: true,
          sockets: this.liveSockets().length,
          onlineUsers: this.getOnlineUids().size,
          maxSockets: MAX_SOCKETS,
        });
      }
      return json({ error: "expected websocket" }, { status: 426 });
    }

    const url = new URL(request.url);

    // Capacity guard: the registry is one isolate by design; refuse new
    // sockets rather than degrading everyone.
    if (this.liveSockets().length >= MAX_SOCKETS) {
      return json({ error: "at capacity" }, { status: 503 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const socketId = crypto.randomUUID();

    // Preferred: identity already verified by the entry worker's ?token.
    let uid = "";
    const token = url.searchParams.get("token");
    if (token) {
      try {
        const decoded = await verifyFirebaseToken(token, this.env.FIREBASE_PROJECT_ID);
        if (decoded?.sub) uid = decoded.sub;
      } catch (e) {
        logEvent("warn", "connect_token_verify_failed", { err: String(e) });
        return json({ error: "auth_unavailable" }, { status: 503 });
      }
    }
    if (uid && (await this.isBannedUid(uid))) {
      return json({ error: "account_suspended" }, { status: 403 });
    }

    this.state.acceptWebSocket(server);
    // Attachment is the durable identity record (survives hibernation).
    server.serializeAttachment({
      socketId,
      uid: uid || null,
      lastSeen: Date.now(),
      authDeadline: uid ? 0 : Date.now() + AUTH_DEADLINE_MS,
    });
    this.ensureHeartbeat();

    if (uid) {
      this.send(socketId, "authenticated", { uid });
      void this.sendPresenceToPartners(uid, true);
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  ensureHeartbeat() {
    if (this.heartbeatTimer) return;
    this.heartbeatTimer = setInterval(() => {
      const now = Date.now();
      for (const ws of this.liveSockets()) {
        const attach = ws.deserializeAttachment();
        if (!attach) continue;
        if (now - (attach.lastSeen || now) > HEARTBEAT_TIMEOUT_MS) {
          try { ws.close(4000, "heartbeat timeout"); } catch { /* already closed */ }
          continue;
        }
        // Legacy clients (no ?token) must authenticate within the deadline;
        // after a hibernation wake the JS timer is gone, so the heartbeat is
        // also the enforcement point.
        if (!attach.uid && attach.authDeadline && now > attach.authDeadline) {
          try { ws.close(4001, "Authentication timeout"); } catch { /* already closed */ }
          continue;
        }
        this.send(attach.socketId, "ping", { t: now });
      }
      if (this.liveSockets().length === 0 && this.heartbeatTimer) {
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }
    }, HEARTBEAT_INTERVAL_MS);
  }

  async webSocketMessage(ws, rawMessage) {
    // Restart the heartbeat after a hibernation wake (intervals do not
    // survive; constructor state does not run on wake).
    this.ensureHeartbeat();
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
    if (!event) return;

    // Everything except the handshake requires a verified uid.
    if (event !== "authenticate" && !attachment?.uid) return;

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
          try { ws.close(4003, "Too many authentication attempts"); } catch { /* already gone */ }
          return;
        }
        let decoded = null;
        try {
          decoded = await verifyFirebaseToken(idToken, this.env.FIREBASE_PROJECT_ID);
        } catch (e) {
          // Google unreachable — tell the client to retry, don't loop.
          this.send(socketId, "auth_error", { message: "auth_unavailable" });
          logEvent("warn", "auth_verify_unavailable", { err: String(e) });
          return;
        }
        if (!decoded?.sub) {
          this.send(socketId, "auth_error", { message: "invalid_token" });
          return;
        }
        if (await this.isBannedUid(decoded.sub)) {
          this.send(socketId, "auth_error", { message: "account_suspended" });
          try { ws.close(4003, "Account suspended"); } catch { /* already gone */ }
          return;
        }
        const attach = ws.deserializeAttachment() || {};
        ws.serializeAttachment({ ...attach, uid: decoded.sub, authDeadline: 0 });
        this.authAttempts.delete(socketId);
        this.send(socketId, "authenticated", { uid: decoded.sub });
        if (this.countSocketsForUid(decoded.sub) === 1) {
          void this.sendPresenceToPartners(decoded.sub, true);
        }
        return;
      }

      const uid = attachment.uid;

      if (event === "presence_ping") {
        if (!this.checkLimit(uid, "presence", 20, 60_000)) return;
        const requestId = typeof payload?.request_id === "string" ? payload.request_id : "";
        const uids = Array.isArray(payload?.uids)
          ? payload.uids.filter((u) => typeof u === "string" && u).slice(0, 50)
          : [];
        const partners = await this.getPartners(uid);
        const onlineSet = this.getOnlineUids();
        const online = {};
        for (const u of uids) {
          if (partners.has(u)) online[u] = onlineSet.has(u);
        }
        this.send(socketId, "presence_status", { request_id: requestId, online });
        return;
      }

      if (event === "send_message") {
        const { matchId, targetUid, content, messageId, replyTo } = payload || {};
        if (typeof matchId !== "string" || typeof targetUid !== "string" ||
            typeof content !== "string" || !content || !uid ||
            content.length > MAX_MESSAGE_CONTENT) {
          if (typeof messageId === "string" && messageId) {
            this.send(socketId, "message_error", { messageId, matchId, error: "invalid_content" });
          }
          return;
        }
        if (typeof messageId === "string" && messageId && !MESSAGE_ID_RE.test(messageId)) {
          this.send(socketId, "message_error", { messageId, matchId, error: "invalid_message_id" });
          return;
        }

        if (!(await this.hasMatchAccess(matchId, uid, targetUid))) {
          this.send(socketId, "message_error", { messageId, matchId, error: "forbidden" });
          return;
        }

        if (!this.checkLimit(uid, "send", MAX_SEND_PER_MIN, 60_000)) {
          this.send(socketId, "message_error", { messageId, matchId, error: "rate_limited" });
          return;
        }

        // Blocked pairs cannot message each other. Verification failures
        // (non-2xx, network) must reject — failing open would let a blocker's
        // messages through whenever the API happened to be unreachable.
        const env = this.env;
        if (env.API_URL && env.INTERNAL_SECRET) {
          try {
            const q = new URLSearchParams({ a: uid, b: targetUid });
            const res = await fetch(`${env.API_URL}/api/internal/block-check?${q}`, {
              headers: { "X-Internal-Secret": env.INTERNAL_SECRET },
            });
            if (!res.ok) throw new Error(`block-check ${res.status}`);
            const data = await res.json();
            if (data?.blocked) {
              this.send(socketId, "message_error", { messageId, matchId, error: "blocked" });
              return;
            }
          } catch (e) {
            logEvent("warn", "block_check_failed", { err: String(e) });
            this.send(socketId, "message_error", { messageId, matchId, error: "unavailable" });
            return;
          }
        }

        const id = typeof messageId === "string" && messageId
          ? messageId
          : `msg_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
        const timestamp = new Date().toISOString();

        // Persist FIRST (authoritative store), then deliver instantly.
        const ttlMs = await this.resolveTtlMs(uid);
        const stored = await this.hubCall(matchId, "append", {
          id,
          senderUid: uid,
          content,
          replyTo: typeof replyTo === "string" && replyTo ? replyTo : null,
          timestamp,
          expiresAt: new Date(Date.now() + ttlMs).toISOString(),
        });
        if (!stored?.ok) {
          const reason = stored?.error === "id_conflict" ? "id_conflict" : "persist_failed";
          this.send(socketId, "message_error", { messageId: id, matchId, error: reason });
          return;
        }
        // A retried send (same client message id) already exists and was
        // delivered/pushed the first time. Acknowledge again without
        // re-broadcasting, re-pushing or bumping the conversation preview.
        if (stored.duplicate) {
          this.send(socketId, "message_sent", { messageId: id, matchId });
          return;
        }

        // Conversation-list preview: structured payloads (photos, voice
        // notes, call records) become friendly labels. Raw JSON must never
        // persist into matches.last_message — it leaks into the UI.
        let preview = content.slice(0, 250);
        try {
          const parsed = JSON.parse(content);
          if (parsed && parsed.e2ee === 1 && typeof parsed.c === "string") {
            // Server-side ciphertext: the conversation-list preview must not
            // show the raw envelope.
            preview = "🔒 Encrypted message";
          } else if (parsed && typeof parsed === "object" && typeof parsed.type === "string") {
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

        const wire = { id, matchId, senderUid: uid, content, replyTo: typeof replyTo === "string" && replyTo ? replyTo : null, timestamp, read: false };
        const sentCount = this.sendToUid(targetUid, "new_message", wire);

        if (sentCount > 0) {
          // Recipient is online and the socket write actually succeeded.
          this.send(socketId, "message_delivered", { messageId: id, matchId });
        } else {
          void this.pushForUid(targetUid, matchId, uid);
          void this.notifyTelegramChat(targetUid, uid, matchId, preview, id);
        }

        // Sync to the sender's OTHER devices (exclude the sending socket).
        this.sendToUid(uid, "new_message", wire, socketId);

        this.send(socketId, "message_sent", { messageId: id, matchId });
        return;
      }

      if (event === "request_history") {
        if (!this.checkLimit(uid, "history", 20, 60_000)) return;
        const requestId = typeof payload?.request_id === "string" ? payload.request_id : "";
        const matchId = typeof payload?.matchId === "string" ? payload.matchId : "";
        const limit = Math.min(Math.max(Number(payload?.limit) || 100, 1), 500);
        if (!matchId) {
          this.send(socketId, "history", { request_id: requestId, matchId, messages: [] });
          return;
        }
        if (!(await this.hasMatchAccess(matchId, uid))) {
          this.send(socketId, "history", { request_id: requestId, matchId, messages: [] });
          return;
        }
        const result = await this.hubCall(matchId, "list", { uid, limit });
        this.send(socketId, "history", {
          request_id: requestId,
          matchId,
          messages: result?.messages || [],
        });
        return;
      }

      if (event === "typing") {
        if (!this.checkLimit(uid, "typing", 90, 60_000)) return;
        const { matchId, targetUid } = payload || {};
        if (typeof matchId !== "string" || typeof targetUid !== "string" || !(await this.hasMatchAccess(matchId, uid, targetUid))) return;
        this.sendToUid(targetUid, "partner_typing", { matchId, fromUid: uid });
        return;
      }

      if (event === "stop_typing") {
        if (!this.checkLimit(uid, "typing", 90, 60_000)) return;
        const { matchId, targetUid } = payload || {};
        if (typeof matchId !== "string" || typeof targetUid !== "string" || !(await this.hasMatchAccess(matchId, uid, targetUid))) return;
        this.sendToUid(targetUid, "partner_stop_typing", { matchId, fromUid: uid });
        return;
      }

      if (event === "message_read") {
        if (!this.checkLimit(uid, "read", 60, 60_000)) return;
        const { matchId, targetUid, messageIds } = payload || {};
        if (typeof matchId !== "string" || !(await this.hasMatchAccess(matchId, uid, typeof targetUid === "string" ? targetUid : ""))) return;
        const ids = Array.isArray(messageIds) ? messageIds.filter((x) => typeof x === "string").slice(0, 500) : [];
        // Read state is per reader: pass the uid so receipts can't be forged
        // by the other participant.
        void this.hubCall(matchId, "markRead", { messageIds: ids, uid });
        if (!targetUid) return;
        const receipt = { matchId, byUid: uid, messageIds: ids };
        this.sendToUid(targetUid, "messages_read", receipt);
        this.sendToUid(uid, "messages_read", receipt, socketId);
        return;
      }

      if (event === "react_message") {
        if (!this.checkLimit(uid, "react", 60, 60_000)) return;
        const { matchId, targetUid, messageId, emoji } = payload || {};
        if (typeof matchId !== "string" || typeof targetUid !== "string" || typeof messageId !== "string" || !MESSAGE_ID_RE.test(messageId) || !(await this.hasMatchAccess(matchId, uid, targetUid))) return;
        const result = await this.hubCall(matchId, "react", {
          messageId,
          uid,
          emoji: typeof emoji === "string" ? emoji.slice(0, 8) : "",
        });
        if (!result?.ok) return;
        const reaction = { matchId, byUid: uid, messageId, emoji: result.emoji || null };
        this.sendToUid(targetUid, "message_reaction", reaction);
        this.sendToUid(uid, "message_reaction", reaction, socketId);
        return;
      }

      if (event === "edit_message") {
        if (!this.checkLimit(uid, "edit", 30, 60_000)) return;
        const { matchId, targetUid, messageId, content } = payload || {};
        if (typeof matchId !== "string" || typeof targetUid !== "string" || typeof messageId !== "string" || !MESSAGE_ID_RE.test(messageId) || typeof content !== "string" || !content || content.length > MAX_MESSAGE_CONTENT || !(await this.hasMatchAccess(matchId, uid, targetUid))) return;
        const result = await this.hubCall(matchId, "edit", {
          messageId,
          senderUid: uid,
          content,
        });
        if (!result?.ok) return;
        const updated = { matchId, byUid: uid, messageId, content };
        this.sendToUid(targetUid, "message_updated", updated);
        this.sendToUid(uid, "message_updated", updated, socketId);
        return;
      }

      if (event === "delete_message") {
        if (!this.checkLimit(uid, "edit", 30, 60_000)) return;
        const { matchId, targetUid, messageId } = payload || {};
        if (typeof matchId !== "string" || typeof targetUid !== "string" || typeof messageId !== "string" || !MESSAGE_ID_RE.test(messageId) || !(await this.hasMatchAccess(matchId, uid, targetUid))) return;
        const result = await this.hubCall(matchId, "delete", { messageId, senderUid: uid });
        if (!result?.ok) return;
        const deleted = { matchId, byUid: uid, messageId };
        this.sendToUid(targetUid, "message_deleted", deleted);
        this.sendToUid(uid, "message_deleted", deleted, socketId);
        return;
      }

      if (event === "delete_for_me") {
        const { matchId, messageId } = payload || {};
        if (typeof matchId !== "string" || typeof messageId !== "string" || !MESSAGE_ID_RE.test(messageId) || !(await this.hasMatchAccess(matchId, uid))) return;
        await this.hubCall(matchId, "deleteForMe", { messageId, uid });
        return;
      }

      if (event === "clear_chat") {
        const { matchId } = payload || {};
        if (typeof matchId !== "string" || !(await this.hasMatchAccess(matchId, uid))) return;
        await this.hubCall(matchId, "clearChat", { uid });
        return;
      }

      if (event === "webrtc_signal") {
        if (!this.checkLimit(uid, "webrtc", 120, 60_000)) return;
        const { matchId, targetUid, type, data } = payload || {};
        if (typeof matchId !== "string" || typeof targetUid !== "string" || typeof type !== "string" || !type || type.length > 40 || !(await this.hasMatchAccess(matchId, uid, targetUid))) {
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
        // SDP offers/answers with video routinely exceed 4 KB; 64 KB still caps
        // the relay well below abuse territory.
        if (!WEBRTC_TYPES.has(type) || dataSize > 65536) {
          this.send(socketId, "error", { message: "Invalid signal" });
          return;
        }
        this.sendToUid(targetUid, "webrtc_signal", {
          matchId,
          fromUid: uid,
          type,
          data,
        });
        return;
      }
    } catch (err) {
      logEvent("error", "message_handling_failed", { event, err: String(err) });
      this.send(socketId, "error", { message: "Internal server error" });
    }
  }

  webSocketClose(ws) {
    const attachment = ws.deserializeAttachment();
    const socketId = attachment?.socketId;
    if (socketId) {
      this.wsById.delete(socketId);
      this.authAttempts.delete(socketId);
    }
    const uid = attachment?.uid;
    // Exclude the closing socket explicitly: some runtimes still report it in
    // getWebSockets() during the close event, which would make the count 1
    // and wrongly keep the user "online" after their last socket went away.
    if (uid && this.countSocketsForUid(uid, ws) === 0) {
      void this.sendPresenceToPartners(uid, false);
    }
    if (this.liveSockets().length === 0 && this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  webSocketError(ws) {
    this.webSocketClose(ws);
  }
}

// ---------------------------------------------------------------------------
// MessageHub — one durable object per conversation
// ---------------------------------------------------------------------------

const MAX_MESSAGES_PER_MATCH = 1000;
const MAX_MESSAGE_CONTENT = 20000;

export class MessageHub {
  constructor(state) {
    this.state = state;
    this.appendCount = 0;
  }

  msgKey(timestamp, id) {
    if (typeof timestamp !== "string" || timestamp.length !== 24) {
      throw new Error("timestamp must be ISO-8601");
    }
    return `m:${timestamp}:${id}`;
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
      case "purge":
        return await this.purge();
      default:
        return json({ error: "Unknown action" }, { status: 404 });
    }
  }

  /** Irreversibly deletes every key (messages, indexes, cleared markers). */
  async purge() {
    try {
      const all = await this.state.storage.list();
      const keys = [...all.keys()];
      const BATCH = 128;
      for (let i = 0; i < keys.length; i += BATCH) {
        await this.state.storage.delete(keys.slice(i, i + BATCH));
      }
      await this.state.storage.deleteAlarm();
      return json({ ok: true, deleted: keys.length });
    } catch (e) {
      logEvent("warn", "message_purge_storage_failed", { err: String(e) });
      return json({ ok: false, error: "purge_failed" }, { status: 500 });
    }
  }

  // TTL enforced by an alarm, not only when a human re-opens the chat:
  // otherwise an unread conversation would be retained forever.
  async armTtlAlarm() {
    try {
      const alarm = await this.state.storage.getAlarm();
      if (alarm === null) {
        await this.state.storage.setAlarm(Date.now() + 60 * 60 * 1000);
      }
    } catch (e) {
      logEvent("warn", "ttl_alarm_arm_failed", { err: String(e) });
    }
  }

  async alarm() {
    try {
      const now = Date.now();
      const entries = await this.state.storage.list({ prefix: "m:" });
      const doomedKeys = [];
      for (const [key, msg] of entries) {
        const ageMs = now - new Date(msg.timestamp || now).getTime();
        if ((msg.expiresAt && new Date(msg.expiresAt).getTime() < now) || ageMs > MAX_TTL_MS) {
          doomedKeys.push(key);
          // Orphan the companion i:<id> index row too, otherwise index keys
          // accumulate one per expired message forever.
          if (typeof msg.id === "string") doomedKeys.push(`i:${msg.id}`);
        }
      }
      // Garbage-collect per-reader clearedAt markers past the TTL horizon.
      const cleares = await this.state.storage.list({ prefix: "clearedAt:" });
      for (const [key, value] of cleares) {
        if (typeof value !== "string" || now - new Date(value).getTime() > MAX_TTL_MS) {
          doomedKeys.push(key);
        }
      }
      if (doomedKeys.length) {
        await this.state.storage.delete(doomedKeys);
        logEvent("info", "ttl_sweep", { deleted: doomedKeys.length });
      }
    } catch (e) {
      logEvent("warn", "ttl_sweep_failed", { err: String(e) });
    } finally {
      // Re-arm even after a failed sweep: otherwise one storage error stops
      // TTL retention permanently and messages live for up to a year.
      try {
        await this.state.storage.setAlarm(Date.now() + 60 * 60 * 1000);
      } catch (e) {
        logEvent("warn", "ttl_alarm_rearm_failed", { err: String(e) });
      }
    }
  }

  async append(body) {
    const { id, senderUid, content, timestamp, expiresAt, replyTo } = body || {};
    if (typeof id !== "string" || !MESSAGE_ID_RE.test(id) ||
        typeof content !== "string" || !content || content.length > MAX_MESSAGE_CONTENT ||
        typeof senderUid !== "string" || !senderUid || senderUid.length > 128) {
      return json({ ok: false, error: "invalid" }, { status: 400 });
    }
    const existingKey = await this.state.storage.get(`i:${id}`);
    if (typeof existingKey === "string") {
      const existing = await this.state.storage.get(existingKey);
      // Idempotent only for the ORIGINAL sender: otherwise a client could
      // pre-claim another user's messageId and silently drop their message.
      if (existing) {
        if (existing.senderUid === senderUid) return json({ ok: true, message: existing, duplicate: true });
        return json({ ok: false, error: "id_conflict" }, { status: 409 });
      }
      await this.state.storage.delete([existingKey, `i:${id}`]);
    }
    const ts = typeof timestamp === "string" ? timestamp : new Date().toISOString();
    if (ts.length !== 24) return json({ ok: false, error: "invalid" }, { status: 400 });
    const key = this.msgKey(ts, id);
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
      readBy: [],
      expiresAt: typeof expiresAt === "string" ? expiresAt : null,
    };
    await this.state.storage.put(key, message);
    await this.state.storage.put(`i:${id}`, key);
    // Limits sweep is gated on volume: a storage list per message is
    // O(history) and pointless on small conversations.
    this.appendCount += 1;
    if (this.appendCount % 25 === 0) void this.enforceLimits();
    // Await: a fire-and-forget promise can be evicted with the response before
    // the alarm write lands, leaving messages without any TTL sweep.
    await this.armTtlAlarm();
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
        if (typeof msg.id === "string") expiredKeys.push(`i:${msg.id}`);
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
    if (typeof messageId !== "string" || !messageId) return null;
    const key = await this.state.storage.get(`i:${messageId}`);
    if (typeof key !== "string") return null;
    const msg = await this.state.storage.get(key);
    return msg ? { key, msg } : null;
  }

  async edit(body) {
    const { messageId, senderUid, content } = body || {};
    if (typeof messageId !== "string" || !MESSAGE_ID_RE.test(messageId) || typeof senderUid !== "string" || !senderUid || typeof content !== "string" || !content || content.length > MAX_MESSAGE_CONTENT) {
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
    const uid = typeof body?.uid === "string" ? body.uid : "";
    const ids = Array.isArray(body?.messageIds) ? body.messageIds.filter((x) => typeof x === "string" && MESSAGE_ID_RE.test(x)).slice(0, 500) : [];
    if (!uid || ids.length === 0) return json({ ok: true });
    // Batch the storage reads/writes: a get+put per message would let a peer
    // amplify a single receipt into hundreds of DO writes.
    const indexMap = await this.state.storage.get(ids.map((id) => `i:${id}`));
    const messageKeys = [...new Set([...indexMap.values()].filter((k) => typeof k === "string"))];
    if (messageKeys.length === 0) return json({ ok: true });
    const messages = await this.state.storage.get(messageKeys);
    const updates = {};
    for (const [key, msg] of messages) {
      if (!msg) continue;
      const readBy = Array.isArray(msg.readBy) ? msg.readBy : [];
      if (!readBy.includes(uid)) {
        msg.readBy = [...readBy, uid];
        // Keep the legacy flag for the sender's own view.
        msg.read = true;
        updates[key] = msg;
      }
    }
    if (Object.keys(updates).length) await this.state.storage.put(updates);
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
        const excess = keys.slice(0, keys.length - MAX_MESSAGES_PER_MATCH);
        // Derive index keys from the stored message (msg.id), never by parsing
        // the key string — a ":x:y" suffix would otherwise delete the wrong
        // index row and strand a message.
        const doomed = [];
        for (const key of excess) {
          doomed.push(key);
          const msg = entries.get(key);
          if (typeof msg?.id === "string") doomed.push(`i:${msg.id}`);
        }
        await this.state.storage.delete(doomed);
      }
    } catch (e) {
      logEvent("warn", "enforce_limits_failed", { err: String(e) });
    }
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
    readBy: Array.isArray(msg.readBy) ? msg.readBy : [],
    edited: msg.edited === true,
    deletedBy: Array.isArray(msg.deletedBy) ? msg.deletedBy : [],
  };
}
