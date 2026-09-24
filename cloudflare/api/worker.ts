// Meetzo Cloudflare Worker — single API backend for D1 + R2
// Run locally: npx wrangler dev cloudflare/api/worker.ts
// Deploy:      npx wrangler deploy cloudflare/api/worker.ts

export interface Env {
  FIREBASE_PROJECT_ID: string;
  INTERNAL_SECRET: string;
  R2_PUBLIC_URL: string;
  ADMIN_UIDS: string;
  DB: D1Database;
  PHOTOS: R2Bucket;
  // Web Push (VAPID). PUBLIC_KEY = base64url uncompressed point (65 bytes),
  // PRIVATE_KEY = base64url raw d (32 bytes) — the node web-push format.
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_KEY: string;
  // Optional Telegram Bot API token. When present, matches made on web/app
  // also notify the user's Telegram chat. Keep it as a Worker secret.
  TELEGRAM_BOT_TOKEN?: string;
}

// ---------------------------------------------------------------------------
// CORS
// ---------------------------------------------------------------------------

const ALLOWED_ORIGINS = [
  "https://meetzo.online",
  "https://www.meetzo.online",
  "http://localhost:3000",
  "http://localhost",
  "https://localhost",
  "capacitor://localhost"
];

// Free tier gets 3 matches per calendar month; premium is unlimited.
const FREE_MATCHES_PER_MONTH = 3;
// Free tier gets 10 likes per 24h rolling window; premium is unlimited.
const FREE_DAILY_LIKES = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

function monthStartIso(): string {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

// Resets a free user's daily like quota when the 24h rolling window lapses.
// Persisted so the counter is authoritative even across devices.
async function resetDailyLikesIfDue(db: D1Database, uid: string): Promise<void> {
  const row = await db.prepare("SELECT daily_likes_reset FROM profiles WHERE uid = ?").bind(uid).first<{ daily_likes_reset: string | null }>();
  const today = new Date().toISOString().slice(0, 10);
  const resetDate = row?.daily_likes_reset ? row.daily_likes_reset.slice(0, 10) : "";
  if (today !== resetDate) {
    await db.prepare("UPDATE profiles SET likes_remaining = ?, daily_likes_reset = ? WHERE uid = ?")
      .bind(FREE_DAILY_LIKES, new Date().toISOString(), uid).run();
  }
}

async function consumeDailyLike(db: D1Database, uid: string): Promise<number> {
  await db.prepare("UPDATE profiles SET likes_remaining = likes_remaining - 1 WHERE uid = ? AND likes_remaining > 0").bind(uid).run();
  const row = await db.prepare("SELECT likes_remaining FROM profiles WHERE uid = ?").bind(uid).first<{ likes_remaining: number | null }>();
  return Math.max(0, row?.likes_remaining ?? 0);
}

function corsHeaders(origin: string | null): Record<string, string> {
  // Echo the request origin. The API exclusively uses Bearer token auth (not
  // cookies), so strict origin checking adds no security — it only blocks
  // legitimate Capacitor/WebView clients that send unexpected origins.
  const allowed = origin || "*";
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, x-internal-secret",
    "Access-Control-Allow-Credentials": "true",
    "Vary": "Origin",
  };
}

function json(data: unknown, status = 200, origin: string | null = null): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(origin) },
  });
}

function err(message: string, status = 400, origin: string | null = null): Response {
  return json({ error: message }, status, origin);
}

// ---------------------------------------------------------------------------
// Firebase ID token verification — local RS256 verify using Google JWKS,
// with Google tokeninfo fallback. No external dependency for normal operation.
// ---------------------------------------------------------------------------

let googleJwks: { keys: Map<string, CryptoKey>; ts: number } | null = null;
const JWKS_TTL = 3600_000;

async function getJwkKey(kid: string): Promise<CryptoKey | null> {
  if (googleJwks && Date.now() - googleJwks.ts < JWKS_TTL) {
    const k = googleJwks.keys.get(kid);
    if (k) return k;
  }
  try {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeout = controller ? setTimeout(() => controller.abort(), 4000) : null;
    const res = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com", {
      signal: controller?.signal,
    });
    if (timeout) clearTimeout(timeout);
    if (!res.ok) return null;
    const data = (await res.json()) as { keys: Array<{ kid: string; kty: string; n: string; e: string; alg: string }> };
    const keys = new Map<string, CryptoKey>();
    for (const jwk of data.keys) {
      try {
        const key = await crypto.subtle.importKey(
          "jwk",
          { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", use: "sig" },
          { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
          true,
          ["verify"]
        );
        keys.set(jwk.kid, key);
      } catch { /* skip bad key */ }
    }
    googleJwks = { keys, ts: Date.now() };
    return keys.get(kid) ?? null;
  } catch {
    return null;
  }
}

function b64UrlDecode(b64url: string): Uint8Array {
  let b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4) b64 += "=";
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

interface VerifiedToken {
  uid: string;
  email?: string;
}

async function verifyFirebaseToken(token: string, projectId: string): Promise<VerifiedToken | null> {
  // Primary: local RS256 signature verification (no external call per request)
  try {
    const [h, p, s] = token.split(".");
    if (!h || !p || !s) return null;
    const header = JSON.parse(new TextDecoder().decode(b64UrlDecode(h))) as { kid?: string; alg?: string };
    if (header.alg !== "RS256" || !header.kid) return null;
    const key = await getJwkKey(header.kid);
    if (!key) return null;
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5", key, b64UrlDecode(s), new TextEncoder().encode(`${h}.${p}`)
    );
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64UrlDecode(p))) as { aud?: string; sub?: string; exp?: number; iat?: number; email?: string };
    if (payload.aud !== projectId || !payload.sub) return null;
    if (payload.exp && payload.exp * 1000 < Date.now()) return null;
    if (payload.iat && payload.iat * 1000 > Date.now() + 60000) return null; // reject future-issued tokens
    return { uid: payload.sub, email: payload.email };
  } catch {
    // Fallback: Google tokeninfo
    try {
      const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timeout = controller ? setTimeout(() => controller.abort(), 4000) : null;
      const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${token}`, {
        signal: controller?.signal,
      });
      if (timeout) clearTimeout(timeout);
      if (!res.ok) return null;
      const data = (await res.json()) as { aud?: string; sub?: string; email?: string };
      if (data.aud !== projectId || !data.sub) return null;
      return { uid: data.sub, email: data.email };
    } catch {
      return null;
    }
  }
}

async function requireAuth(request: Request, env: Env): Promise<{ uid: string; origin: string; email?: string } | Response> {
  const origin = request.headers.get("origin") || "*";
  const authHeader = request.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!token) {
    console.error("No auth token provided");
    return err("Unauthorized — no token", 401, origin);
  }
  const verified = await verifyFirebaseToken(token, env.FIREBASE_PROJECT_ID);
  if (!verified) {
    console.error("Token verification failed");
    return err("Invalid token", 401, origin);
  }
  return { uid: verified.uid, email: verified.email, origin };
}

async function requireAdmin(request: Request, env: Env): Promise<{ uid: string; origin: string } | Response> {
  const secret = request.headers.get("x-internal-secret");
  const origin = request.headers.get("origin") || "*";
  if (secret && env.INTERNAL_SECRET && secret === env.INTERNAL_SECRET) {
    return { uid: "admin-internal", origin };
  }
  const auth = await requireAuth(request, env);
  if (auth instanceof Response) return auth;
  const admins = (env.ADMIN_UIDS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!admins.includes(auth.uid)) return err("Forbidden — not an admin", 403, auth.origin);
  return auth;
}

// ---------------------------------------------------------------------------
// Web Push (VAPID JWT + aes128gcm payload encryption, WebCrypto only)
// ---------------------------------------------------------------------------

function b64urlEncode(input: string | Uint8Array): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecodeRaw(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function requireInternal(request: Request, env: Env): boolean {
  const secret = request.headers.get("x-internal-secret");
  return Boolean(secret && env.INTERNAL_SECRET && secret === env.INTERNAL_SECRET);
}

async function notifyTelegramMatch(env: Env, uidA: string, uidB: string, isSuperLike = false): Promise<void> {
  const token = env.TELEGRAM_BOT_TOKEN;
  if (!token) return;

  try {
    const profiles = await env.DB.prepare(
      "SELECT uid, full_name, telegram_username, telegram_visible FROM profiles WHERE uid IN (?, ?)"
    ).bind(uidA, uidB).all<{ uid: string; full_name: string | null; telegram_username: string | null; telegram_visible: number | null }>();
    const byUid = new Map(rows(profiles).map((p) => [p.uid, p]));
    const chatByUid = new Map<string, number>();
    // Resolve the two owners explicitly so malformed state never blocks the match.
    const links = await env.DB.prepare(
      "SELECT p.uid, s.state FROM profiles p JOIN telegram_state s ON s.telegram_id = p.telegram_id WHERE p.uid IN (?, ?)"
    ).bind(uidA, uidB).all<{ uid: string; state: string }>();
    for (const link of rows(links)) {
      try {
        const state = JSON.parse(link.state) as { chatId?: number };
        if (typeof state.chatId === "number") chatByUid.set(link.uid, state.chatId);
      } catch { /* ignore malformed state */ }
    }

    const send = async (chatId: number, recipientUid: string, senderUid: string) => {
      const recipient = byUid.get(recipientUid);
      const sender = byUid.get(senderUid);
      const senderName = sender?.full_name || "Someone";
      const recipientLink = sender?.telegram_visible !== 0 && sender?.telegram_username
        ? `https://t.me/${sender.telegram_username}`
        : "They have not enabled direct Telegram contact.";
      const text = `${isSuperLike ? "⭐ " : ""}It's a match!\n\n${senderName} liked you back.\n\nDirect contact: ${recipientLink}\n\nYou can also open your Meetzo web/app chat.`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2500);
      try {
        await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }
    };

    const chatA = chatByUid.get(uidA);
    const chatB = chatByUid.get(uidB);
    if (chatA) await send(chatA, uidA, uidB);
    if (chatB) await send(chatB, uidB, uidA);
  } catch (error) {
    // Match creation must never fail because Telegram is unavailable.
    console.error("Telegram match notification failed", error);
  }
}


async function hkdf(ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8);
  return new Uint8Array(bits);
}

interface VapidKeys { publicKey: string; privateKey: CryptoKey }

async function importVapidKeys(env: Env): Promise<VapidKeys | null> {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null;
  try {
    const pub = b64urlDecodeRaw(env.VAPID_PUBLIC_KEY);
    if (pub.length !== 65 || pub[0] !== 4) return null;
    const x = b64urlEncode(pub.slice(1, 33));
    const y = b64urlEncode(pub.slice(33, 65));
    const privateKey = await crypto.subtle.importKey(
      "jwk", { kty: "EC", crv: "P-256", x, y, d: env.VAPID_PRIVATE_KEY },
      { name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]
    );
    return { publicKey: env.VAPID_PUBLIC_KEY, privateKey };
  } catch {
    return null;
  }
}

async function signVapidJwt(privateKey: CryptoKey, audience: string): Promise<string> {
  const header = b64urlEncode(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const now = Math.floor(Date.now() / 1000);
  const payload = b64urlEncode(JSON.stringify({ aud: audience, exp: now + 12 * 60 * 60, sub: "mailto:no-reply@meetzo.online" }));
  const input = `${header}.${payload}`;
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, new TextEncoder().encode(input));
  return `${input}.${b64urlEncode(new Uint8Array(sig))}`;
}

async function encryptPushPayload(plaintext: string, p256dh: string, authSecret: string): Promise<Uint8Array> {
  const clientPub = b64urlDecodeRaw(p256dh);
  const auth = b64urlDecodeRaw(authSecret);
  const ecdh = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const clientKey = await crypto.subtle.importKey(
    "jwk",
    { kty: "EC", crv: "P-256", x: b64urlEncode(clientPub.slice(1, 33)), y: b64urlEncode(clientPub.slice(33, 65)) },
    { name: "ECDH", namedCurve: "P-256" }, false, []
  );
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: clientKey }, ecdh.privateKey, 256));

  const ephemeralPub = new Uint8Array(await crypto.subtle.exportKey("raw", ecdh.publicKey));

  const prkInfo = new Uint8Array(13 + 1 + 65 + 65);
  prkInfo.set(new TextEncoder().encode("WebPush: info\0"), 0);
  prkInfo.set(clientPub, 14);
  prkInfo.set(ephemeralPub, 14 + 65);

  const ikm = await hkdf(shared, auth, prkInfo, 32);

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cekInfo = new TextEncoder().encode("Content-Encoding: aes128gcm\0");
  const nonceInfo = new TextEncoder().encode("Content-Encoding: nonce\0");
  
  const cek = await hkdf(ikm, salt, cekInfo, 16);
  const nonce = await hkdf(ikm, salt, nonceInfo, 12);


  const rs = 4096;
  const header = new Uint8Array(16 + 4 + 1 + ephemeralPub.length);
  header.set(salt, 0);
  header.set([(rs >> 24) & 0xff, (rs >> 16) & 0xff, (rs >> 8) & 0xff, rs & 0xff], 16);
  header.set([ephemeralPub.length], 20);
  header.set(ephemeralPub, 21);

  const pt = new TextEncoder().encode(plaintext);
  const pad = (16 - ((pt.length + 1) % 16)) % 16;
  const padded = new Uint8Array(pt.length + 1 + pad);
  padded.set(pt, 0);
  padded[pt.length] = 2;

  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: header, tagLength: 128 }, aesKey, padded));
  const body = new Uint8Array(header.length + ciphertext.length);
  body.set(header, 0);
  body.set(ciphertext, header.length);
  return body;
}

interface PushSubscriptionLike { endpoint: string; keys: { p256dh: string; auth: string } }

// Returns 200 on success, 404/410 when the subscription is dead, 0 on failure.
async function sendWebPush(env: Env, sub: PushSubscriptionLike, title: string, body: string, url: string): Promise<number> {
  try {
    const keys = await importVapidKeys(env);
    if (!keys) return 0;
    const aud = new URL(sub.endpoint).origin;
    const jwt = await signVapidJwt(keys.privateKey, aud);
    const payload = await encryptPushPayload(JSON.stringify({ title, body, data: { url } }), sub.keys.p256dh, sub.keys.auth);
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        Authorization: `vapid t=${jwt}, k=${keys.publicKey}`,
        TTL: "86400",
        "Content-Encoding": "aes128gcm",
      },
      body: payload,
    });
    return res.status;
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------------------
// D1 helpers
// ---------------------------------------------------------------------------

function row<T = Record<string, unknown>>(result: D1Result<T> | null | undefined): T | null {
  return result?.results?.[0] ?? null;
}

function rows<T = Record<string, unknown>>(result: D1Result<T> | null | undefined): T[] {
  return result?.results || [];
}

// ---------------------------------------------------------------------------
// Profile helpers
// ---------------------------------------------------------------------------

interface ProfileRow {
  uid: string; email: string | null; full_name: string | null; age: number | null;
  gender: string | null; looking_for: string | null; age_min: number | null; age_max: number | null;
  bio: string | null; location: string | null; city: string | null;
  latitude: number | null; longitude: number | null; height: number | null;
  occupation: string | null; education: string | null;
  interests: string | null; photos: string | null;
  verified: string | null; verified_photo_url: string | null;
  incognito: number | null; referral_code: string | null; referred_by: string | null;
  fcm_token: string | null; push_subscription: string | null;
  smoking: string | null; drinking: string | null; exercise: string | null;
  diet: string | null; chronotype: string | null; kids: string | null;
  politics: string | null; religion: string | null; ethnicity: string | null;
  languages: string | null; zodiac: string | null; favorites: string | null;
  verified_photo: number | null; plan_tier: string | null;
  premium_status: string | null; premium_expires_at: string | null;
  boost_active: number | null; boost_expires_at: string | null;
  moderation_status: string | null; likes_remaining: number | null;
  daily_likes_reset: string | null;
  super_likes_remaining: number | null; super_likes_reset: string | null;
  compliments_remaining: number | null;
  public_key: string | null; last_seen_at: string | null;
  created_at: string | null; updated_at: string | null;
  locale: string | null; notification_prefs: string | null;
  icebreaker_question: string | null; icebreaker_answer: string | null;
  telegram_id: string | null; telegram_username: string | null;
  telegram_visible: number | null;
}

function parseJsonArray(val: string | null): string[] {
  if (!val) return [];
  try { return JSON.parse(val); } catch { return []; }
}

// Whitelist of columns that exist in the D1 `profiles` table. Any other key
// (distance_km, derived fields, unknown keys) is dropped on write.
const PROFILE_COLUMNS = new Set([
  "uid", "email", "full_name", "age", "gender", "looking_for", "age_min",
  "age_max", "bio", "location", "city", "latitude", "longitude", "height",
  "occupation", "education", "interests", "photos", "verified",
  "verified_photo_url", "incognito", "referral_code", "referred_by",
  "fcm_token", "push_subscription", "smoking", "drinking", "exercise",
  "diet", "chronotype", "kids", "politics", "religion", "ethnicity",
  "languages", "zodiac", "favorites", "verified_photo", "plan_tier",
  "premium_status", "premium_expires_at", "boost_active", "boost_expires_at",
  "moderation_status", "likes_remaining", "daily_likes_reset",
  "super_likes_remaining", "super_likes_reset", "compliments_remaining", "public_key",
  "last_seen_at", "created_at", "updated_at", "locale", "notification_prefs",
  "icebreaker_question", "icebreaker_answer",
  "telegram_id", "telegram_username", "telegram_visible",
]);

// Protected fields that can ONLY be written by backend billing, admin, or internal operations
const FORBIDDEN_PROFILE_WRITE_COLUMNS = new Set([
  "plan_tier",
  "premium_status",
  "premium_expires_at",
  "boost_active",
  "boost_expires_at",
  "moderation_status",
  "likes_remaining",
  "daily_likes_reset",
  "super_likes_remaining",
  "super_likes_reset",
  "compliments_remaining",
  "verified",
]);

function mapProfile(r: ProfileRow, isOwnerOrAdmin = true) {
  return {
    uid: r.uid,
    email: isOwnerOrAdmin ? r.email : null,
    fullName: r.full_name ?? "",
    age: r.age,
    gender: r.gender,
    lookingFor: r.looking_for ?? "everyone",
    ageMin: r.age_min ?? 18,
    ageMax: r.age_max ?? 60,
    bio: r.bio ?? "",
    location: r.location ?? "",
    city: r.city ?? "",
    latitude: r.latitude,
    longitude: r.longitude,
    height: r.height,
    occupation: r.occupation ?? "",
    education: r.education ?? "",
    interests: parseJsonArray(r.interests),
    photos: parseJsonArray(r.photos),
    verified: r.verified ?? "unverified",
    verifiedPhotoUrl: isOwnerOrAdmin ? r.verified_photo_url : null,
    incognito: isOwnerOrAdmin ? Boolean(r.incognito) : false,
    referralCode: isOwnerOrAdmin ? r.referral_code : null,
    referredBy: isOwnerOrAdmin ? r.referred_by : null,
    fcmToken: isOwnerOrAdmin ? r.fcm_token : null,
    pushSubscription: isOwnerOrAdmin ? r.push_subscription : null,
    smoking: r.smoking ?? "prefer_not_to_say",
    drinking: r.drinking ?? "prefer_not_to_say",
    exercise: r.exercise ?? "sometimes",
    diet: r.diet ?? "omnivore",
    chronotype: r.chronotype ?? "unsure",
    kids: r.kids ?? "not_sure",
    politics: r.politics ?? "not_political",
    religion: r.religion ?? "prefer_not_to_say",
    ethnicity: r.ethnicity ?? "prefer_not_to_say",
    languages: parseJsonArray(r.languages),
    zodiac: r.zodiac ?? "aries",
    favorites: parseJsonArray(r.favorites),
    verifiedPhoto: Boolean(r.verified_photo),
    planTier: r.plan_tier ?? "free",
    premiumStatus: r.premium_status ?? "inactive",
    premiumExpiresAt: isOwnerOrAdmin ? r.premium_expires_at : null,
    boostActive: Boolean(r.boost_active),
    boostExpiresAt: isOwnerOrAdmin ? r.boost_expires_at : null,
    moderationStatus: isOwnerOrAdmin ? (r.moderation_status ?? "clear") : "clear",
    likesRemaining: isOwnerOrAdmin ? (r.likes_remaining ?? 10) : null,
    dailyLikesReset: isOwnerOrAdmin ? r.daily_likes_reset : null,
    superLikesRemaining: isOwnerOrAdmin ? (r.super_likes_remaining ?? (r.plan_tier && r.plan_tier !== "free" ? 5 : 1)) : null,
    superLikesReset: isOwnerOrAdmin ? r.super_likes_reset : null,
    complimentsRemaining: isOwnerOrAdmin ? (r.compliments_remaining ?? 0) : null,
    distanceKm: null as number | null,
    publicKey: r.public_key,
    lastSeenAt: r.last_seen_at,
    createdAt: r.created_at ?? new Date().toISOString(),
    updatedAt: r.updated_at ?? new Date().toISOString(),
    locale: isOwnerOrAdmin ? r.locale : null,
    notificationPrefs: isOwnerOrAdmin && r.notification_prefs ? (() => { try { return JSON.parse(r.notification_prefs); } catch { return null; } })() : null,
    icebreakerQuestion: r.icebreaker_question,
    icebreakerAnswer: r.icebreaker_answer,
    // Telegram link is private: only the owner sees it. Strangers never get
    // it from discover/profile reads — matches receive it through the bot
    // after mutual like (via /api/internal/telegram-contact).
    telegramId: isOwnerOrAdmin ? r.telegram_id : null,
    telegramUsername: isOwnerOrAdmin ? r.telegram_username : null,
    telegramVisible: isOwnerOrAdmin ? Boolean(r.telegram_visible ?? 1) : false,
  };
}

// ---------------------------------------------------------------------------
// Haversine distance
// ---------------------------------------------------------------------------

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request.headers.get("origin")) });

    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    const origin = request.headers.get("origin");

    try {
      // ── Health check ──────────────────────────────────────────────────
      if (method === "GET" && (path === "/health" || path === "/")) {
        return json({ ok: true, service: "meetzo-api", version: "2026.1" }, 200, origin);
      }

      // ── Profiles ──────────────────────────────────────────────────────
      if (method === "GET" && path === "/api/profile") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        // ?uid= fetches another user's profile (activity likes/views,
        // matches partners, chat); without it, own profile.
        const targetUid = url.searchParams.get("uid") || auth.uid;
        const isOwner = targetUid === auth.uid;
        if (isOwner) {
          // Only reset likes for non-premium users
          const profile = await env.DB.prepare("SELECT plan_tier, premium_status FROM profiles WHERE uid = ?").bind(auth.uid).first<{ plan_tier: string; premium_status: string }>();
          if (!(profile?.plan_tier !== "free" && profile?.premium_status === "active")) {
            await resetDailyLikesIfDue(env.DB, auth.uid);
          }
        }
        let r = await env.DB.prepare("SELECT * FROM profiles WHERE uid = ?").bind(targetUid).first<ProfileRow>();
        if (!r && isOwner && auth.email && auth.email.trim() !== "") {
          const byEmail = await env.DB.prepare("SELECT * FROM profiles WHERE LOWER(email) = LOWER(?) AND age IS NOT NULL").bind(auth.email).first<ProfileRow>();
          if (byEmail) {
            const oldUid = byEmail.uid;
            try {
              await env.DB.batch([
                env.DB.prepare("UPDATE profiles SET uid = ? WHERE uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE swipes SET swiper_uid = ? WHERE swiper_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE swipes SET target_uid = ? WHERE target_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE likes SET from_uid = ? WHERE from_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE likes SET to_uid = ? WHERE to_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE messages SET sender_uid = ? WHERE sender_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE profile_views SET viewer_uid = ? WHERE viewer_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE profile_views SET target_uid = ? WHERE target_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE compliments SET from_uid = ? WHERE from_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE compliments SET to_uid = ? WHERE to_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE blocks SET blocker_uid = ? WHERE blocker_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE blocks SET blocked_uid = ? WHERE blocked_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE payments SET uid = ? WHERE uid = ?").bind(auth.uid, oldUid),
              ]);
            } catch {
              await env.DB.prepare("UPDATE profiles SET uid = ? WHERE uid = ?").bind(auth.uid, oldUid).run().catch(() => {});
            }
            r = await env.DB.prepare("SELECT * FROM profiles WHERE uid = ?").bind(auth.uid).first<ProfileRow>();
          }
        }
        return r ? json(mapProfile(r, isOwner), 200, origin) : err("Profile not found", 404, origin);
      }

      if (method === "POST" && path === "/api/profile") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        // Fast reject for oversized bodies — D1 rows are limited to 2MB and
        // huge payloads stall slow connections. Max 10MB payload to accommodate multiple photos.
        const contentLength = Number(request.headers.get("content-length") || 0);
        if (contentLength > 10_000_000) return err("Payload too large", 413, origin);
        const body = (await request.json()) as Record<string, unknown>;
        const snake: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(body)) {
          if (v === undefined || v === null) continue;
          const sk = k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
          // Disallow write to protected columns or unknown keys
          if (!PROFILE_COLUMNS.has(sk) || FORBIDDEN_PROFILE_WRITE_COLUMNS.has(sk)) continue;
          if (sk === "verified" && v === "verified") continue; // Users cannot self-verify

          if (sk === "photos" && Array.isArray(v)) {
            const finalPhotos: string[] = [];
            for (const p of v as string[]) {
              if (typeof p !== "string") continue;
              if (p.startsWith("http")) {
                finalPhotos.push(p);
              } else if (p.startsWith("data:")) {
                try {
                  const parts = p.split(",");
                  const mime = parts[0]?.match(/:(.*?);/)?.[1] || "image/jpeg";
                  const b64 = parts[1];
                  if (b64 && b64.length < 2_000_000) {
                    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
                    const ext = mime.split("/")[1] || "jpg";
                    const key = `${auth.uid}/${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${ext}`;
                    await env.PHOTOS.put(key, bin, {
                      httpMetadata: { contentType: mime },
                      customMetadata: { uid: auth.uid, uploadedAt: new Date().toISOString() },
                    });
                    const baseUrl = (env.R2_PUBLIC_URL || "https://pub-7bb9da87a52a46ff9b058c9269ee2d6b.r2.dev").replace(/\/+$/, "");
                    finalPhotos.push(`${baseUrl}/${key}`);
                  }
                } catch (b64Err) {
                  console.error("Worker base64 photo auto-upload error:", b64Err);
                }
              }
            }
            snake[sk] = JSON.stringify(finalPhotos);
          } else if (sk === "verified_photo_url" && typeof v === "string" && (v.startsWith("data:") || v.startsWith("blob:"))) {
            continue;
          } else if (["interests", "languages", "favorites"].includes(sk) && Array.isArray(v)) {
            snake[sk] = JSON.stringify(v);
          } else if (sk === "notification_prefs" && typeof v === "object" && v !== null) {
            snake[sk] = JSON.stringify(v);
          } else if (typeof v === "boolean") {
            snake[sk] = v ? 1 : 0;
          } else if (typeof v === "string") {
            snake[sk] = v.substring(0, 1000); // Cap string fields at 1000 characters for safety
          } else {
            snake[sk] = v;
          }
        }
        snake.uid = auth.uid;
        if (!snake.email && auth.email) snake.email = auth.email;
        snake.updated_at = new Date().toISOString();
        if (!snake.created_at) snake.created_at = snake.updated_at;

        // One Telegram identity may be linked to only one Meetzo account.
        if (typeof snake.telegram_id === "string" && snake.telegram_id.trim()) {
          const linked = await env.DB.prepare(
            "SELECT uid FROM profiles WHERE telegram_id = ? AND uid != ? LIMIT 1"
          ).bind(snake.telegram_id.trim(), auth.uid).first<{ uid: string }>();
          if (linked) return err("Telegram account is already linked to another Meetzo account", 409, origin);
        }

        // Incognito is a premium-only feature: silently force it off for
        // non-premium accounts instead of leaking the setting.
        if (snake.incognito) {
          const tier = await env.DB.prepare("SELECT plan_tier, premium_status FROM profiles WHERE uid = ?").bind(auth.uid).first<{ plan_tier: string | null; premium_status: string | null }>();
          const premium = tier && tier.plan_tier !== "free" && tier.premium_status === "active";
          if (!premium) snake.incognito = 0;
        }

        let existing = await env.DB.prepare("SELECT uid, email FROM profiles WHERE uid = ?").bind(auth.uid).first<{ uid: string; email: string | null }>();
        if (!existing && snake.email && typeof snake.email === "string" && snake.email.trim() !== "") {
          const byEmail = await env.DB.prepare("SELECT uid, email FROM profiles WHERE LOWER(email) = LOWER(?) AND age IS NOT NULL").bind(snake.email).first<{ uid: string; email: string | null }>();
          if (byEmail && byEmail.uid !== auth.uid) {
            const oldUid = byEmail.uid;
            try {
              await env.DB.batch([
                env.DB.prepare("UPDATE profiles SET uid = ? WHERE uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE swipes SET swiper_uid = ? WHERE swiper_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE swipes SET target_uid = ? WHERE target_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE likes SET from_uid = ? WHERE from_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE likes SET to_uid = ? WHERE to_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE messages SET sender_uid = ? WHERE sender_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE profile_views SET viewer_uid = ? WHERE viewer_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE profile_views SET target_uid = ? WHERE target_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE compliments SET from_uid = ? WHERE from_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE compliments SET to_uid = ? WHERE to_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE blocks SET blocker_uid = ? WHERE blocker_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE blocks SET blocked_uid = ? WHERE blocked_uid = ?").bind(auth.uid, oldUid),
                env.DB.prepare("UPDATE payments SET uid = ? WHERE uid = ?").bind(auth.uid, oldUid),
              ]);
            } catch (mergeErr) {
              console.warn("Account data migration notice:", mergeErr);
              await env.DB.prepare("UPDATE profiles SET uid = ? WHERE uid = ?").bind(auth.uid, oldUid).run().catch(() => {});
            }
            existing = { uid: auth.uid, email: byEmail.email };
          }
        }

        // Clean up any stale incomplete row with the same email under a different UID to avoid UNIQUE constraint violation!
        if (snake.email) {
          await env.DB.prepare("DELETE FROM profiles WHERE LOWER(email) = LOWER(?) AND uid != ? AND (age IS NULL OR photos IS NULL OR photos = '[]')").bind(snake.email, auth.uid).run().catch(() => {});
        }

        if (existing) {
          const keys = Object.keys(snake).filter((k) => k !== "uid");
          const sets = keys.map((k) => `${k} = ?`);
          const vals = keys.map((k) => snake[k]);
          try {
            await env.DB.prepare(`UPDATE profiles SET ${sets.join(", ")} WHERE uid = ?`).bind(...vals, auth.uid).run();
          } catch (updateErr: unknown) {
            console.error("Profile update error, retrying without email:", updateErr);
            const nonEmailKeys = keys.filter((k) => k !== "email");
            const nonEmailSets = nonEmailKeys.map((k) => `${k} = ?`);
            const nonEmailVals = nonEmailKeys.map((k) => snake[k]);
            await env.DB.prepare(`UPDATE profiles SET ${nonEmailSets.join(", ")} WHERE uid = ?`).bind(...nonEmailVals, auth.uid).run();
          }
        } else {
          const cols = Object.keys(snake).join(", ");
          const placeholders = Object.keys(snake).map(() => "?").join(", ");
          try {
            await env.DB.prepare(`INSERT INTO profiles (${cols}) VALUES (${placeholders})`).bind(...Object.values(snake)).run();
          } catch (insertErr: unknown) {
            console.error("Profile insert error, retrying with fallback:", insertErr);
            if (snake.email) {
              await env.DB.prepare("DELETE FROM profiles WHERE LOWER(email) = LOWER(?)").bind(snake.email).run().catch(() => {});
              await env.DB.prepare(`INSERT INTO profiles (${cols}) VALUES (${placeholders})`).bind(...Object.values(snake)).run();
            }
          }
        }
        const updated = await env.DB.prepare("SELECT * FROM profiles WHERE uid = ?").bind(auth.uid).first<ProfileRow>();
        return json(mapProfile(updated!, true), 200, origin);
      }

      // ── Photo Upload to R2 ───────────────────────────────────────────
      if (method === "POST" && path === "/api/photo") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;

        const ext = (url.searchParams.get("ext") || "jpg").replace(/[^a-z0-9]/gi, "").toLowerCase();
        const contentType = request.headers.get("content-type") || "image/jpeg";
        const body = await request.arrayBuffer();

        if (body.byteLength === 0) return err("Empty file", 400, origin);
        if (body.byteLength > 15_000_000) return err("File exceeds 15MB limit", 413, origin);

        const ALLOWED_CONTENT_TYPES = [
          "image/jpeg",
          "image/png",
          "image/webp",
          "image/gif",
          "image/jpg",
          "application/octet-stream",
        ];
        if (!ALLOWED_CONTENT_TYPES.includes(contentType)) {
          return err("Invalid file type", 400, origin);
        }

        const key = `${auth.uid}/${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${ext}`;
        await env.PHOTOS.put(key, body, {
          httpMetadata: { contentType },
          customMetadata: { uid: auth.uid, uploadedAt: new Date().toISOString() },
        });

        const baseUrl = (env.R2_PUBLIC_URL || "https://pub-7bb9da87a52a46ff9b058c9269ee2d6b.r2.dev").replace(/\/+$/, "");
        const photoUrl = `${baseUrl}/${key}`;

        return json({ ok: true, url: photoUrl, key }, 200, origin);
      }

      // Stream photos through the authenticated API for reliable downloads.
      // Public R2/CDN responses can omit or rewrite content metadata in mobile
      // WebViews, which makes an otherwise valid image download as a corrupt
      // file. The object remains stored in R2; this endpoint only normalizes
      // the response headers and never exposes directory listings.
      if (method === "GET" && path === "/api/photo") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;

        let key = url.searchParams.get("key") || "";
        if (key.startsWith("http")) {
          key = decodeURIComponent(new URL(key).pathname).replace(/^\//, "");
        }
        if (!key || key.includes("..") || !/^[^/]+\/[^/]+$/.test(key)) {
          return err("Invalid photo key", 400, origin);
        }

        const object = await env.PHOTOS.get(key);
        if (!object) return err("Photo not found", 404, origin);
        const contentType = object.httpMetadata?.contentType?.startsWith("image/")
          ? object.httpMetadata.contentType
          : "image/jpeg";
        const filename = key.split("/").pop() || "meetzo-photo.jpg";
        return new Response(object.body, {
          headers: {
            ...corsHeaders(origin),
            "Content-Type": contentType,
            "Content-Length": String(object.size),
            "Content-Disposition": `attachment; filename="${filename.replace(/[^a-z0-9._-]/gi, "_")}"`,
            "Cache-Control": "private, no-store",
          },
        });
      }

      // ── Discovery ─────────────────────────────────────────────────────
      if (method === "GET" && path === "/api/discover") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const limit = Math.min(parseInt(url.searchParams.get("limit") || "20"), 50);

        const swiped = rows<{ target_uid: string }>(await env.DB.prepare("SELECT target_uid FROM swipes WHERE swiper_uid = ?").bind(auth.uid).all());
        const swipedIds = new Set(swiped.map((s) => s.target_uid));
        swipedIds.add(auth.uid);

        // Blocked users are invisible in both directions.
        const [blockedByMe, blockedMe] = await Promise.all([
          env.DB.prepare("SELECT blocked_uid FROM blocks WHERE blocker_uid = ?").bind(auth.uid).all<{ blocked_uid: string }>(),
          env.DB.prepare("SELECT blocker_uid FROM blocks WHERE blocked_uid = ?").bind(auth.uid).all<{ blocker_uid: string }>(),
        ]);
        const blockedIds = new Set<string>([
          ...rows(blockedByMe).map((r) => r.blocked_uid),
          ...rows(blockedMe).map((r) => r.blocker_uid),
        ]);

        const me = await env.DB.prepare("SELECT latitude, longitude FROM profiles WHERE uid = ?").bind(auth.uid).first<{ latitude: number | null; longitude: number | null }>();
        const myLat = me?.latitude, myLon = me?.longitude;

        let query = "SELECT * FROM profiles WHERE moderation_status = 'clear' AND incognito = 0 AND age IS NOT NULL";
        const params: unknown[] = [];

        const gender = url.searchParams.get("gender");
        if (gender && gender !== "everyone") { query += " AND gender = ?"; params.push(gender); }
        const country = url.searchParams.get("country");
        if (country) { query += " AND location LIKE ?"; params.push(`%${country}%`); }
        const countries = url.searchParams.get("countries");
        if (countries) {
          const list = countries.split(",").map((c) => c.trim()).filter(Boolean).slice(0, 20);
          if (list.length > 0) {
            query += ` AND (${list.map(() => "location LIKE ?").join(" OR ")})`;
            for (const c of list) params.push(`%${c}%`);
          }
        }
        const minAge = url.searchParams.get("minAge");
        if (minAge) { query += " AND age >= ?"; params.push(parseInt(minAge)); }
        const maxAge = url.searchParams.get("maxAge");
        if (maxAge) { query += " AND age <= ?"; params.push(parseInt(maxAge)); }
        const verifiedOnly = url.searchParams.get("verifiedOnly");
        if (verifiedOnly === "true") { query += " AND verified = 'verified'"; }
        const education = url.searchParams.get("education");
        if (education) { query += " AND education LIKE ?"; params.push(`%${education}%`); }

        const preferences = url.searchParams.get("preferences");
        if (preferences) {
          // preferences is a comma-separated list like "kids:dont_want_kids,smoking:no"
          const prefs = preferences.split(",").map((p) => p.trim()).filter(Boolean);
          const prefsByCategory = new Map<string, string[]>();
          
          for (const p of prefs) {
            const [category, value] = p.split(":");
            if (category && value) {
              // Ensure we only query valid columns to prevent SQL injection or bad queries
              const validColumns = ["smoking", "drinking", "exercise", "kids", "education", "religion", "politics"];
              if (validColumns.includes(category)) {
                if (!prefsByCategory.has(category)) prefsByCategory.set(category, []);
                prefsByCategory.get(category)!.push(value);
              }
            }
          }

          for (const [category, values] of Array.from(prefsByCategory.entries())) {
            if (values.length > 0) {
              query += ` AND ${category} IN (${values.map(() => "?").join(", ")})`;
              params.push(...values);
            }
          }
        }

        query += " LIMIT ?";
        params.push(limit * 3);

        const result = rows<ProfileRow>(await env.DB.prepare(query).bind(...params).all());
        const PLACEHOLDER = new Set(["new user", "user", "unknown", "anonymous", "test", "test user", "demo", "demo user"]);

        let profiles = result
          .filter((p) => !swipedIds.has(p.uid) && !blockedIds.has(p.uid) && (p.photos ? parseJsonArray(p.photos).length > 0 : false))
          .filter((p) => {
            const name = (p.full_name || "").trim();
            if (!name || PLACEHOLDER.has(name.toLowerCase())) return false;
            if (!p.location || !p.location.trim()) return false;
            if (p.age == null || p.age < 18 || p.age > 100) return false;
            return true;
          })
          .map((p) => {
            const mapped = mapProfile(p);
            if (myLat != null && myLon != null && p.latitude != null && p.longitude != null) {
              mapped.distanceKm = haversineKm(myLat, myLon, p.latitude, p.longitude);
            }
            return mapped;
          });

        const maxDist = url.searchParams.get("maxDistanceKm");
        if (maxDist) {
          profiles = profiles.filter((p) => p.distanceKm == null || p.distanceKm <= parseInt(maxDist));
        }
        profiles.sort((a, b) => {
          const boost = (b.boostActive ? 1 : 0) - (a.boostActive ? 1 : 0);
          if (boost !== 0) return boost;
          if (a.distanceKm != null && b.distanceKm != null) return a.distanceKm - b.distanceKm;
          return 0;
        });

        // Deduplicate cards by email/identity so no duplicates appear
        const seenEmails = new Set<string>();
        const seenIdentities = new Set<string>();
        const uniqueProfiles: typeof profiles = [];
        for (const p of profiles) {
          if (p.email && seenEmails.has(p.email.toLowerCase())) continue;
          if (p.email) seenEmails.add(p.email.toLowerCase());
          const ident = `${p.fullName?.toLowerCase()}_${p.age}_${p.location?.toLowerCase()}`;
          if (seenIdentities.has(ident)) continue;
          seenIdentities.add(ident);
          uniqueProfiles.push(p);
        }

        return json(uniqueProfiles.slice(0, limit), 200, origin);
      }

      // ── Daily picks (algorithm): scored, seeded by uid+date ───────────
      if (method === "GET" && path === "/api/discover/daily-picks") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const date = new Date().toISOString().slice(0, 10);
        const seed = `${auth.uid}|${date}`;
        const [swiped, blocks] = await Promise.all([
          env.DB.prepare("SELECT target_uid FROM swipes WHERE swiper_uid = ?").bind(auth.uid).all<{ target_uid: string }>(),
          env.DB.prepare("SELECT blocked_uid FROM blocks WHERE blocker_uid = ?").bind(auth.uid).all<{ blocked_uid: string }>(),
        ]);
        const excluded = new Set([...rows(swiped).map((s) => s.target_uid), auth.uid, ...rows(blocks).map((b) => b.blocked_uid)]);
        const candidates = rows<ProfileRow>(await env.DB.prepare(
          "SELECT * FROM profiles WHERE moderation_status = 'clear' AND incognito = 0 AND age IS NOT NULL ORDER BY last_seen_at DESC LIMIT 400"
        ).all());

        const now = Date.now();
        const scored = candidates
          .filter((p) => !excluded.has(p.uid) && p.photos && parseJsonArray(p.photos).length > 0)
          .map((p) => {
            let score = 0;
            if (p.boost_active) score += 100;
            if (p.verified === "verified") score += 20;
            const seen = p.last_seen_at ? now - new Date(p.last_seen_at).getTime() : Infinity;
            if (seen <= 6 * 3600_000) score += 30;
            else if (seen <= 24 * 3600_000) score += 20;
            else if (seen <= 7 * 24 * 3600_000) score += 10;
            const photos = p.photos ? parseJsonArray(p.photos).length : 0;
            score += Math.min(photos, 6) * 2;
            const completeness = [p.full_name, p.bio, p.occupation, p.education, p.looking_for].filter((v) => v && v.trim()).length * 4;
            score += completeness;
            // Deterministic jitter so picks rotate daily, not by request.
            let h = 0;
            const key = seed + p.uid;
            for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
            score += (h % 21) - 10;
            return { p, score };
          })
          .sort((a, b) => b.score - a.score)
          .slice(0, 10)
          .map(({ p }) => mapProfile(p));
        return json({ date, picks: scored }, 200, origin);
      }

      // ── Swipe ─────────────────────────────────────────────────────────
      if (method === "POST" && path === "/api/swipe") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const body = (await request.json()) as { targetUid?: string; action?: string };
        if (!body.targetUid || !body.action) return err("targetUid and action required", 400, origin);

        if (!["like", "super_like", "pass"].includes(body.action)) {
          return err("Invalid action", 400, origin);
        }

        // Blocked users can't be swiped in either direction.
        const blocked = await env.DB.prepare(
          "SELECT 1 AS x FROM blocks WHERE (blocker_uid = ? AND blocked_uid = ?) OR (blocker_uid = ? AND blocked_uid = ?) LIMIT 1"
        ).bind(auth.uid, body.targetUid, body.targetUid, auth.uid).first();
        if (blocked) return err("Cannot interact with this user", 403, origin);

        if (body.action === "super_like") {
          const tier = await env.DB.prepare("SELECT plan_tier, premium_status, super_likes_remaining FROM profiles WHERE uid = ?").bind(auth.uid).first<{ plan_tier: string | null; premium_status: string | null; super_likes_remaining: number | null }>();
          const premium = tier && tier.plan_tier !== "free" && tier.premium_status === "active";
          
          if ((tier?.super_likes_remaining ?? 0) > 0) {
            await env.DB.prepare("UPDATE profiles SET super_likes_remaining = super_likes_remaining - 1 WHERE uid = ?").bind(auth.uid).run();
          } else {
            if (!premium) {
              const today = new Date().toISOString().slice(0, 10);
              const used = await env.DB.prepare("SELECT COUNT(*) AS c FROM swipes WHERE swiper_uid = ? AND action = 'super_like' AND created_at >= ?").bind(auth.uid, today).first<{ c: number }>();
              if ((used?.c || 0) >= 1) return err("Free tier limit: 1 Super Like per day. Buy a pack or wait until tomorrow.", 403, origin);
            } else {
              const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
              const usedWeekly = await env.DB.prepare("SELECT COUNT(*) AS c FROM swipes WHERE swiper_uid = ? AND action = 'super_like' AND created_at >= ?").bind(auth.uid, weekAgo).first<{ c: number }>();
              if ((usedWeekly?.c || 0) >= 5) return err("Weekly limit reached: 5 Super Likes per week. Buy a refill pack.", 403, origin);
            }
          }
        }

        // Free users have a finite daily like quota; premium is unlimited.
        let isPremium = false;
        if (body.action === "like" || body.action === "super_like") {
          const tier = await env.DB.prepare("SELECT plan_tier, premium_status FROM profiles WHERE uid = ?").bind(auth.uid).first<{ plan_tier: string | null; premium_status: string | null }>();
          isPremium = !!(tier && tier.plan_tier !== "free" && tier.premium_status === "active");
          if (!isPremium) {
            await resetDailyLikesIfDue(env.DB, auth.uid);
            const quota = await env.DB.prepare("SELECT likes_remaining FROM profiles WHERE uid = ?").bind(auth.uid).first<{ likes_remaining: number | null }>();
            if ((quota?.likes_remaining ?? 0) <= 0) {
              return err("You're out of daily likes. Come back tomorrow or upgrade for unlimited likes.", 403, origin);
            }
          }
          // Monthly free match cap: free users get 3 matches per calendar
          // month. Checked only when the swipe would actually create a match.
          const reciprocal = await env.DB.prepare("SELECT id FROM likes WHERE from_uid = ? AND to_uid = ? LIMIT 1").bind(body.targetUid, auth.uid).first();
          if (reciprocal && !isPremium) {
            const used = await env.DB.prepare("SELECT COUNT(*) AS c FROM matches WHERE EXISTS (SELECT 1 FROM json_each(users) WHERE value = ?) AND created_at >= ?").bind(auth.uid, monthStartIso()).first<{ c: number }>();
            if ((used?.c || 0) >= FREE_MATCHES_PER_MONTH) {
              return err("Monthly free match limit reached. Upgrade for unlimited matches", 403, origin);
            }
          }
        }

        await env.DB.prepare("INSERT OR IGNORE INTO swipes (swiper_uid, target_uid, action, created_at) VALUES (?, ?, ?, ?)").bind(auth.uid, body.targetUid, body.action, new Date().toISOString()).run();

        let matched = false;
        let likesRemaining: number | null = null;
        if (body.action === "like" || body.action === "super_like") {
          await env.DB.prepare("INSERT OR IGNORE INTO likes (from_uid, to_uid, is_super_like, created_at) VALUES (?, ?, ?, ?)").bind(auth.uid, body.targetUid, body.action === "super_like" ? 1 : 0, new Date().toISOString()).run();

          const reciprocal = await env.DB.prepare("SELECT id FROM likes WHERE from_uid = ? AND to_uid = ? LIMIT 1").bind(body.targetUid, auth.uid).first();
          if (reciprocal) {
            const [u1, u2] = [auth.uid, body.targetUid].sort();
            const matchId = `${u1}_${u2}`;
            await env.DB.prepare("INSERT OR IGNORE INTO matches (id, users, created_at, unread_by) VALUES (?, ?, ?, ?)").bind(matchId, JSON.stringify([u1, u2]), new Date().toISOString(), JSON.stringify([u1, u2])).run();
            // Consume both like rows — the matched user must leave the
            // "who liked you" list (no stale accept buttons) and the like
            // state flips to "matched".
            await env.DB.prepare("DELETE FROM likes WHERE (from_uid = ? AND to_uid = ?) OR (from_uid = ? AND to_uid = ?)").bind(auth.uid, body.targetUid, body.targetUid, auth.uid).run();
            matched = true;
            await notifyTelegramMatch(env, auth.uid, body.targetUid, body.action === "super_like");
          }
          if (!isPremium) {
            likesRemaining = await consumeDailyLike(env.DB, auth.uid);
          }
        }
        return json({ matched, ...(likesRemaining !== null ? { likesRemaining } : {}) }, 200, origin);
      }

      // ── Rewind (undo last swipe, premium) ─────────────────────────────
      if (method === "POST" && path === "/api/swipe/rewind") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const tier = await env.DB.prepare("SELECT plan_tier, premium_status FROM profiles WHERE uid = ?").bind(auth.uid).first<{ plan_tier: string | null; premium_status: string | null }>();
        const premium = tier && tier.plan_tier !== "free" && tier.premium_status === "active";
        if (!premium) return err("Rewind is a premium feature", 403, origin);

        const last = await env.DB.prepare("SELECT target_uid, action, created_at FROM swipes WHERE swiper_uid = ? ORDER BY created_at DESC LIMIT 1").bind(auth.uid).first<{ target_uid: string; action: string; created_at: string }>();
        if (!last) return json({ ok: true, rewound: false }, 200, origin);

        await env.DB.prepare("DELETE FROM swipes WHERE swiper_uid = ? AND target_uid = ? AND created_at = ?").bind(auth.uid, last.target_uid, last.created_at).run();
        if (last.action === "like" || last.action === "super_like") {
          await env.DB.prepare("DELETE FROM likes WHERE from_uid = ? AND to_uid = ?").bind(auth.uid, last.target_uid).run();
          const [u1, u2] = [auth.uid, last.target_uid].sort();
          await env.DB.prepare("DELETE FROM matches WHERE id = ?").bind(`${u1}_${u2}`).run();
        }
        return json({ ok: true, rewound: true }, 200, origin);
      }

      // ── Compliments (super like + free-text note) ─────────────────────
      if (method === "POST" && path === "/api/compliment") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const body = (await request.json()) as { targetUid?: string; text?: string };
        if (!body.targetUid || body.targetUid === auth.uid) return err("targetUid required", 400, origin);
        const text = (body.text || "").trim().slice(0, 160);
        if (!text) return err("Compliment text required", 400, origin);

        const blocked = await env.DB.prepare(
          "SELECT 1 AS x FROM blocks WHERE (blocker_uid = ? AND blocked_uid = ?) OR (blocker_uid = ? AND blocked_uid = ?) LIMIT 1"
        ).bind(auth.uid, body.targetUid, body.targetUid, auth.uid).first();
        if (blocked) return err("Cannot interact with this user", 403, origin);

        const tier = await env.DB.prepare("SELECT plan_tier, premium_status, compliments_remaining FROM profiles WHERE uid = ?").bind(auth.uid).first<{ plan_tier: string | null; premium_status: string | null; compliments_remaining: number | null }>();
        const premium = tier && tier.plan_tier !== "free" && tier.premium_status === "active";
        
        if ((tier?.compliments_remaining ?? 0) > 0) {
          await env.DB.prepare("UPDATE profiles SET compliments_remaining = compliments_remaining - 1 WHERE uid = ?").bind(auth.uid).run();
        } else {
          if (!premium) {
            const today = new Date().toISOString().slice(0, 10);
            const used = await env.DB.prepare("SELECT COUNT(*) AS c FROM swipes WHERE swiper_uid = ? AND action = 'super_like' AND created_at >= ?").bind(auth.uid, today).first<{ c: number }>();
            if ((used?.c || 0) >= 1) return err("Upgrade to premium for unlimited super likes", 403, origin);

            // A compliment consumes one daily like (same quota as swiping).
            await resetDailyLikesIfDue(env.DB, auth.uid);
            const quota = await env.DB.prepare("SELECT likes_remaining FROM profiles WHERE uid = ?").bind(auth.uid).first<{ likes_remaining: number | null }>();
            if ((quota?.likes_remaining ?? 0) <= 0) {
              return err("You're out of daily likes. Come back tomorrow or upgrade for unlimited likes.", 403, origin);
            }

            // Monthly free match cap (same rule as swiping): blocks when this
            // compliment would create a match beyond the free allowance.
            const reciprocal = await env.DB.prepare("SELECT id FROM likes WHERE from_uid = ? AND to_uid = ? LIMIT 1").bind(body.targetUid, auth.uid).first();
            if (reciprocal) {
              const usedMatches = await env.DB.prepare("SELECT COUNT(*) AS c FROM matches WHERE EXISTS (SELECT 1 FROM json_each(users) WHERE value = ?) AND created_at >= ?").bind(auth.uid, monthStartIso()).first<{ c: number }>();
              if ((usedMatches?.c || 0) >= FREE_MATCHES_PER_MONTH) {
                return err("Monthly free match limit reached. Upgrade for unlimited matches", 403, origin);
              }
            }
          }
        }

        const nowIso = new Date().toISOString();
        const id = `c_${auth.uid.slice(0, 6)}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        await env.DB.prepare("INSERT INTO compliments (id, from_uid, to_uid, text, created_at) VALUES (?, ?, ?, ?, ?)").bind(id, auth.uid, body.targetUid, text, nowIso).run();
        await env.DB.prepare("INSERT OR IGNORE INTO swipes (swiper_uid, target_uid, action, created_at) VALUES (?, ?, 'super_like', ?)").bind(auth.uid, body.targetUid, nowIso).run();
        await env.DB.prepare("INSERT OR IGNORE INTO likes (from_uid, to_uid, is_super_like, created_at) VALUES (?, ?, 1, ?)").bind(auth.uid, body.targetUid, nowIso).run();

        let matched = false;
        const reciprocal = await env.DB.prepare("SELECT id FROM likes WHERE from_uid = ? AND to_uid = ? LIMIT 1").bind(body.targetUid, auth.uid).first();
        if (reciprocal) {
          const [u1, u2] = [auth.uid, body.targetUid].sort();
          const matchId = `${u1}_${u2}`;
          await env.DB.prepare("INSERT OR IGNORE INTO matches (id, users, created_at, unread_by) VALUES (?, ?, ?, ?)").bind(matchId, JSON.stringify([u1, u2]), nowIso, JSON.stringify([u1, u2])).run();
          // Same as swipe: consume both like rows so no stale accept stays.
          await env.DB.prepare("DELETE FROM likes WHERE (from_uid = ? AND to_uid = ?) OR (from_uid = ? AND to_uid = ?)").bind(auth.uid, body.targetUid, body.targetUid, auth.uid).run();
          matched = true;
          await notifyTelegramMatch(env, auth.uid, body.targetUid, true);
        }
        let likesRemaining: number | null = null;
        if (!premium) {
          likesRemaining = await consumeDailyLike(env.DB, auth.uid);
        }
        return json({ matched, id, ...(likesRemaining !== null ? { likesRemaining } : {}) }, 200, origin);
      }

      if (method === "GET" && path === "/api/compliments") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const result = rows(await env.DB.prepare(
          "SELECT * FROM compliments WHERE from_uid = ? OR to_uid = ? ORDER BY created_at DESC LIMIT 100"
        ).bind(auth.uid, auth.uid).all());
        return json(result.map((r: Record<string, unknown>) => ({
          id: r.id, fromUid: r.from_uid, toUid: r.to_uid,
          text: r.text, createdAt: r.created_at,
          sent: r.from_uid === auth.uid,
        })), 200, origin);
      }

      // ── Matches ───────────────────────────────────────────────────────
      if (method === "GET" && path === "/api/matches") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const blocked = rows(await env.DB.prepare("SELECT blocked_uid FROM blocks WHERE blocker_uid = ?").bind(auth.uid).all());
        const blockedIds = new Set(blocked.map((b) => String(b.blocked_uid)));
        const result = rows(await env.DB.prepare("SELECT * FROM matches WHERE EXISTS (SELECT 1 FROM json_each(users) WHERE value = ?) ORDER BY last_message_at DESC NULLS LAST").bind(auth.uid).all());
        const mapped = result
          .map((r: Record<string, unknown>) => {
            const users = JSON.parse(r.users as string) as string[];
            return {
              id: r.id, users, createdAt: r.created_at,
              lastMessageAt: r.last_message_at, lastMessage: r.last_message,
              unreadBy: parseJsonArray(r.unread_by as string), hiddenBy: parseJsonArray(r.hidden_by as string),
              partner: users.find((u) => u !== auth.uid) ?? null,
            };
          })
          .filter((m) => m.partner && !blockedIds.has(m.partner) && !(m.hiddenBy as string[]).includes(auth.uid));
        return json(mapped, 200, origin);
      }

      if (method === "POST" && path.startsWith("/api/match/") && path.endsWith("/unmatch")) {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const matchId = path.replace(/^\/api\/match\//, "").replace(/\/unmatch$/, "");
        if (!matchId) return err("matchId required", 400, origin);
        const match = await env.DB.prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
        if (match) {
          // Hard-delete the match and BOTH directions of likes so both sides
          // can like each other again after unmatching (one like per user at
          // a time is enforced by the likes rows — the activity lists and
          // the accept/like buttons follow them).
          await env.DB.prepare("DELETE FROM matches WHERE id = ?").bind(matchId).run();
          const users = parseJsonArray(match.users);
          if (users.length === 2) {
            await env.DB.prepare("DELETE FROM likes WHERE (from_uid = ? AND to_uid = ?) OR (from_uid = ? AND to_uid = ?)").bind(users[0], users[1], users[1], users[0]).run();
          }
        }
        return json({ ok: true }, 200, origin);
      }

      if (method === "POST" && path.startsWith("/api/match/") && path.endsWith("/read")) {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const matchId = path.replace(/^\/api\/match\//, "").replace(/\/read$/, "");
        if (!matchId) return err("matchId required", 400, origin);
        const match = await env.DB.prepare("SELECT unread_by FROM matches WHERE id = ?").bind(matchId).first<{ unread_by: string | null }>();
        if (match) {
          const unread = parseJsonArray(match.unread_by).filter((u) => u !== auth.uid);
          await env.DB.prepare("UPDATE matches SET unread_by = ? WHERE id = ?").bind(JSON.stringify(unread), matchId).run();
        }
        return json({ ok: true }, 200, origin);
      }

      // ── Blocks ────────────────────────────────────────────────────────
      if (method === "POST" && path === "/api/block") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const body = (await request.json()) as { targetUid?: string };
        if (!body.targetUid || body.targetUid === auth.uid) return err("Invalid target", 400, origin);
        await env.DB.prepare("INSERT OR IGNORE INTO blocks (blocker_uid, blocked_uid, created_at) VALUES (?, ?, ?)").bind(auth.uid, body.targetUid, new Date().toISOString()).run();
        const [u1, u2] = [auth.uid, body.targetUid].sort();
        await env.DB.prepare("DELETE FROM matches WHERE id = ?").bind(`${u1}_${u2}`).run();
        await env.DB.prepare("DELETE FROM likes WHERE (from_uid = ? AND to_uid = ?) OR (from_uid = ? AND to_uid = ?)").bind(auth.uid, body.targetUid, body.targetUid, auth.uid).run();
        return json({ ok: true }, 200, origin);
      }

      if (method === "DELETE" && path === "/api/block") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const targetUid = url.searchParams.get("targetUid");
        if (!targetUid) return err("targetUid required", 400, origin);
        await env.DB.prepare("DELETE FROM blocks WHERE blocker_uid = ? AND blocked_uid = ?").bind(auth.uid, targetUid).run();
        return json({ ok: true }, 200, origin);
      }

      if (method === "GET" && path === "/api/blocked") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const result = rows(await env.DB.prepare("SELECT b.blocked_uid AS uid, p.full_name AS fullName, p.photos AS photos, b.created_at FROM blocks b LEFT JOIN profiles p ON p.uid = b.blocked_uid WHERE b.blocker_uid = ? ORDER BY b.created_at DESC").bind(auth.uid).all());
        return json(result.map((r: Record<string, unknown>) => ({
          uid: r.uid, fullName: r.fullName ?? "Deleted user", photo: parseJsonArray(String(r.photos ?? "[]"))[0] ?? null, blockedAt: r.created_at,
        })), 200, origin);
      }

      // ── Referrals ─────────────────────────────────────────────────────
      if (method === "POST" && path === "/api/referral/apply") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const body = (await request.json()) as { code?: string };
        const code = (body.code || "").trim().toUpperCase();
        if (!code) return err("Referral code required", 400, origin);

        const me = await env.DB.prepare("SELECT referral_code, referred_by FROM profiles WHERE uid = ?").bind(auth.uid).first<{ referral_code: string | null; referred_by: string | null }>();
        if (me?.referred_by) {
          return err("You have already used a referral code", 400, origin);
        }
        if (me?.referral_code === code) {
          return err("You cannot use your own referral code", 400, origin);
        }

        const referrer = await env.DB.prepare("SELECT uid FROM profiles WHERE referral_code = ?").bind(code).first<{ uid: string }>();
        if (!referrer || referrer.uid === auth.uid) {
          return err("Invalid referral code", 404, origin);
        }

        await env.DB.batch([
          env.DB.prepare("UPDATE profiles SET referred_by = ?, likes_remaining = COALESCE(likes_remaining, 10) + 5, updated_at = ? WHERE uid = ?").bind(referrer.uid, new Date().toISOString(), auth.uid),
          env.DB.prepare("UPDATE profiles SET likes_remaining = COALESCE(likes_remaining, 10) + 5, updated_at = ? WHERE uid = ?").bind(new Date().toISOString(), referrer.uid),
        ]);

        return json({ ok: true, bonusLikes: 5 }, 200, origin);
      }

      if (method === "GET" && path === "/api/referral/stats") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const r = await env.DB.prepare("SELECT COUNT(*) AS c FROM profiles WHERE referred_by = ?").bind(auth.uid).first<{ c: number }>();
        const count = r?.c || 0;
        return json({ referralsCount: count, likesEarned: count * 5 }, 200, origin);
      }

      // ── Likes (who liked me) ──────────────────────────────────────────
      if (method === "GET" && path === "/api/likes") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        // One row per from_uid (latest wins) so the same profile can never
        // appear twice in "who liked you" — legacy duplicates included.
        const result = rows(await env.DB.prepare(
          "SELECT * FROM likes WHERE id IN (SELECT MAX(id) FROM likes WHERE to_uid = ? AND from_uid != ? GROUP BY from_uid) ORDER BY created_at DESC"
        ).bind(auth.uid, auth.uid).all());
        return json(result.map((r: Record<string, unknown>) => ({
          id: r.id, fromUid: r.from_uid, toUid: r.to_uid,
          createdAt: r.created_at, isSuperLike: Boolean(r.is_super_like),
        })), 200, origin);
      }

      // ── Like state for a single target (drives accept/like buttons) ──
      if (method === "GET" && path === "/api/like-state") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const targetUid = url.searchParams.get("targetUid") || "";
        if (!targetUid || targetUid === auth.uid) return json({ iLiked: false, likedMe: false }, 200, origin);
        const [mine, theirs] = await Promise.all([
          env.DB.prepare("SELECT 1 AS x FROM likes WHERE from_uid = ? AND to_uid = ? LIMIT 1").bind(auth.uid, targetUid).first(),
          env.DB.prepare("SELECT 1 AS x FROM likes WHERE from_uid = ? AND to_uid = ? LIMIT 1").bind(targetUid, auth.uid).first(),
        ]);
        return json({ iLiked: Boolean(mine), likedMe: Boolean(theirs) }, 200, origin);
      }

      // ── Profile views ─────────────────────────────────────────────────
      if (method === "POST" && path === "/api/profile-view") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const body = (await request.json()) as { targetUid?: string };
        if (!body.targetUid || body.targetUid === auth.uid) return json({ ok: true }, 200, origin);

        const viewer = await env.DB.prepare("SELECT incognito FROM profiles WHERE uid = ?").bind(auth.uid).first<{ incognito: number | null }>();
        if (viewer?.incognito) return json({ ok: true }, 200, origin);

        await env.DB.prepare("INSERT OR REPLACE INTO profile_views (viewer_uid, target_uid, viewed_at) VALUES (?, ?, ?)").bind(auth.uid, body.targetUid, new Date().toISOString()).run();
        return json({ ok: true }, 200, origin);
      }

      if (method === "GET" && path === "/api/profile-views") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const result = rows(await env.DB.prepare("SELECT viewer_uid, viewed_at FROM profile_views WHERE target_uid = ? AND viewer_uid != ? ORDER BY viewed_at DESC LIMIT 50").bind(auth.uid, auth.uid).all());
        return json(result.map((r: Record<string, unknown>) => ({ viewerUid: r.viewer_uid, viewedAt: r.viewed_at })), 200, origin);
      }

      if (method === "DELETE" && path === "/api/profile-views") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        await env.DB.prepare("DELETE FROM profile_views WHERE target_uid = ?").bind(auth.uid).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Reports ───────────────────────────────────────────────────────
      if (method === "POST" && path === "/api/report") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const body = (await request.json()) as { reportedUid?: string; reason?: string; details?: string };
        const reportedUid = (body.reportedUid || "").trim();
        const reason = (body.reason || "").trim();
        const details = (body.details || "").trim();
        if (!reportedUid || !reason) return err("reportedUid and reason required", 400, origin);
        if (reportedUid === auth.uid) return err("You cannot report yourself", 400, origin);
        if (reason.length > 120 || details.length > 2000) return err("Report text is too long", 400, origin);
        const target = await env.DB.prepare("SELECT uid FROM profiles WHERE uid = ?").bind(reportedUid).first();
        if (!target) return err("Profile not found", 404, origin);
        const duplicate = await env.DB.prepare("SELECT id FROM reports WHERE reporter_uid = ? AND reported_uid = ? AND status IN ('open', 'reviewing') LIMIT 1").bind(auth.uid, reportedUid).first();
        if (duplicate) return err("You already have an open report for this profile", 409, origin);
        await env.DB.prepare("INSERT INTO reports (reporter_uid, reported_uid, reason, details) VALUES (?, ?, ?, ?)").bind(auth.uid, reportedUid, reason, details).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Account deletion ──────────────────────────────────────────────
      if (method === "DELETE" && path === "/api/account") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const uid = auth.uid;

        const matchResult = rows<{ id: string }>(await env.DB.prepare("SELECT id FROM matches WHERE EXISTS (SELECT 1 FROM json_each(users) WHERE value = ?)").bind(uid).all());
        const matchIds = matchResult.map((m) => m.id);

        await env.DB.prepare("DELETE FROM likes WHERE from_uid = ? OR to_uid = ?").bind(uid, uid).run();
        await env.DB.prepare("DELETE FROM swipes WHERE swiper_uid = ? OR target_uid = ?").bind(uid, uid).run();
        await env.DB.prepare("DELETE FROM reports WHERE reporter_uid = ? OR reported_uid = ?").bind(uid, uid).run();
        await env.DB.prepare("DELETE FROM matches WHERE EXISTS (SELECT 1 FROM json_each(users) WHERE value = ?)").bind(uid).run();
        for (const mid of matchIds) {
          await env.DB.prepare("DELETE FROM messages WHERE match_id = ?").bind(mid).run();
        }
        await env.DB.prepare("DELETE FROM messages WHERE sender_uid = ?").bind(uid).run();
        await env.DB.prepare("DELETE FROM profile_views WHERE viewer_uid = ? OR target_uid = ?").bind(uid, uid).run();
        await env.DB.prepare("DELETE FROM compliments WHERE from_uid = ? OR to_uid = ?").bind(uid, uid).run();
        await env.DB.prepare("DELETE FROM profiles WHERE uid = ?").bind(uid).run();

        // Clean R2 photos
        const listed = await env.PHOTOS.list({ prefix: `${uid}/` });
        if (listed.objects.length) {
          await env.PHOTOS.delete(listed.objects.map((o) => o.key));
        }

        return json({ ok: true }, 200, origin);
      }

      // ── Photo delete ──────────────────────────────────────────────────
      if (method === "DELETE" && path === "/api/photo") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        let key = url.searchParams.get("key") || "";
        // Accept both a full R2 public URL and a bare key
        if (key.startsWith("http")) {
          key = decodeURIComponent(new URL(key).pathname).replace(/^\//, "");
        }
        if (!key || !key.startsWith(`${auth.uid}/`)) return err("Invalid key", 400, origin);
        await env.PHOTOS.delete(key);
        return json({ ok: true }, 200, origin);
      }

      // ── Internal: plan tier (for chat worker, no auth needed) ─────────
      if (method === "GET" && path.startsWith("/api/internal/plan-tier/")) {
        const secret = request.headers.get("x-internal-secret");
        if (!secret || secret !== env.INTERNAL_SECRET) return err("Forbidden", 403, origin);
        const uid = path.split("/").pop();
        if (!uid) return err("uid required", 400, origin);
        const r = await env.DB.prepare("SELECT plan_tier FROM profiles WHERE uid = ?").bind(uid).first<{ plan_tier: string | null }>();
        return json({ tier: r?.plan_tier || "free" }, 200, origin);
      }

      // ── Internal: touch match (for chat worker, no auth needed) ───────
      if (method === "POST" && path === "/api/internal/touch-match") {
        const secret = request.headers.get("x-internal-secret");
        if (!secret || secret !== env.INTERNAL_SECRET) return err("Forbidden", 403, origin);
        const body = (await request.json()) as { matchId?: string; targetUid?: string; lastMessage?: string };
        if (!body.matchId) return err("matchId required", 400, origin);

        const now = new Date().toISOString();
        const lastMsg = typeof body.lastMessage === "string" ? body.lastMessage.slice(0, 250) : null;

        if (body.targetUid) {
          const matchRow = await env.DB.prepare("SELECT unread_by FROM matches WHERE id = ?").bind(body.matchId).first<{ unread_by: string | null }>();
          let unreadSet = new Set<string>();
          try {
            if (matchRow?.unread_by) {
              const parsed = JSON.parse(matchRow.unread_by);
              if (Array.isArray(parsed)) unreadSet = new Set(parsed);
            }
          } catch {}
          unreadSet.add(body.targetUid);

          if (lastMsg) {
            await env.DB.prepare("UPDATE matches SET last_message_at = ?, last_message = ?, unread_by = ? WHERE id = ?")
              .bind(now, lastMsg, JSON.stringify(Array.from(unreadSet)), body.matchId).run();
          } else {
            await env.DB.prepare("UPDATE matches SET last_message_at = ?, unread_by = ? WHERE id = ?")
              .bind(now, JSON.stringify(Array.from(unreadSet)), body.matchId).run();
          }
        } else {
          if (lastMsg) {
            await env.DB.prepare("UPDATE matches SET last_message_at = ?, last_message = ? WHERE id = ?")
              .bind(now, lastMsg, body.matchId).run();
          } else {
            await env.DB.prepare("UPDATE matches SET last_message_at = ? WHERE id = ?").bind(now, body.matchId).run();
          }
        }
        return json({ ok: true }, 200, origin);
      }

      // ── Internal: push subscription lookup (for web push sender) ───────
      if (method === "GET" && path.startsWith("/api/internal/push-subscription/")) {
        const secret = request.headers.get("x-internal-secret");
        if (!secret || secret !== env.INTERNAL_SECRET) return err("Forbidden", 403, origin);
        const uid = path.split("/").pop();
        if (!uid) return err("uid required", 400, origin);
        const r = await env.DB.prepare("SELECT push_subscription, fcm_token FROM profiles WHERE uid = ?").bind(uid).first<{ push_subscription: string | null; fcm_token: string | null }>();
        return json({ pushSubscription: r?.push_subscription || null, fcmToken: r?.fcm_token || null }, 200, origin);
      }

      if (method === "DELETE" && path.startsWith("/api/internal/push-subscription/")) {
        const secret = request.headers.get("x-internal-secret");
        if (!secret || secret !== env.INTERNAL_SECRET) return err("Forbidden", 403, origin);
        const uid = path.split("/").pop();
        if (!uid) return err("uid required", 400, origin);
        await env.DB.prepare("UPDATE profiles SET push_subscription = NULL WHERE uid = ?").bind(uid).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Internal: email OTP storage (for Vercel API routes) ──────────
      if (method === "POST" && path === "/api/internal/otp") {
        const secret = request.headers.get("x-internal-secret");
        if (!secret || secret !== env.INTERNAL_SECRET) return err("Forbidden", 403, origin);
        const body = (await request.json()) as { email?: string; codeHash?: string; expiresAt?: string };
        const email = (body.email || "").trim().toLowerCase();
        if (!email || !body.codeHash || !body.expiresAt) return err("email, codeHash and expiresAt required", 400, origin);
        await env.DB.prepare(
          "INSERT INTO otps (email, code_hash, purpose, expires_at, attempts) VALUES (?, ?, 'delete', ?, 0) " +
          "ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, purpose = excluded.purpose, expires_at = excluded.expires_at, attempts = 0"
        ).bind(email, body.codeHash, body.expiresAt).run();
        return json({ ok: true }, 200, origin);
      }

      if (method === "GET" && path === "/api/internal/otp") {
        const secret = request.headers.get("x-internal-secret");
        if (!secret || secret !== env.INTERNAL_SECRET) return err("Forbidden", 403, origin);
        const email = (url.searchParams.get("email") || "").trim().toLowerCase();
        if (!email) return err("email required", 400, origin);
        const r = await env.DB.prepare("SELECT code_hash, expires_at, attempts FROM otps WHERE email = ?").bind(email).first<{ code_hash: string; expires_at: string; attempts: number }>();
        if (!r) return json({ found: false }, 200, origin);
        return json({ found: true, codeHash: r.code_hash, expiresAt: r.expires_at, attempts: r.attempts }, 200, origin);
      }

      if (method === "POST" && path === "/api/internal/otp/attempts") {
        const secret = request.headers.get("x-internal-secret");
        if (!secret || secret !== env.INTERNAL_SECRET) return err("Forbidden", 403, origin);
        const email = (url.searchParams.get("email") || "").trim().toLowerCase();
        if (!email) return err("email required", 400, origin);
        await env.DB.prepare("UPDATE otps SET attempts = attempts + 1 WHERE email = ?").bind(email).run();
        return json({ ok: true }, 200, origin);
      }

      if (method === "DELETE" && path === "/api/internal/otp") {
        const secret = request.headers.get("x-internal-secret");
        if (!secret || secret !== env.INTERNAL_SECRET) return err("Forbidden", 403, origin);
        const email = (url.searchParams.get("email") || "").trim().toLowerCase();
        if (!email) return err("email required", 400, origin);
        await env.DB.prepare("DELETE FROM otps WHERE email = ?").bind(email).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Internal: Telegram chat-bot state + identity ───────────────────
      // All of these require the shared INTERNAL_SECRET. The Next.js bot
      // route is the only caller.

      // Resolve a Meetzo profile from a Telegram user id (owner view, so the
      // bot can read/write the user's own account with their ID token).
      if (method === "GET" && path === "/api/internal/telegram-profile") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const telegramId = (url.searchParams.get("telegramId") || "").trim();
        if (!telegramId) return err("telegramId required", 400, origin);
        const r = await env.DB.prepare("SELECT * FROM profiles WHERE telegram_id = ?").bind(telegramId).first<ProfileRow>();
        if (!r) return json({ found: false }, 200, origin);
        return json({ found: true, profile: mapProfile(r, true) }, 200, origin);
      }

      // Reveal a match partner's Telegram contact. The bot calls this ONLY
      // after confirming a mutual match exists, and only when the partner
      // opted in (telegram_visible = 1).
      if (method === "GET" && path === "/api/internal/telegram-contact") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const uid = (url.searchParams.get("uid") || "").trim();
        if (!uid) return err("uid required", 400, origin);
        const r = await env.DB.prepare("SELECT telegram_id, telegram_username, telegram_visible, full_name FROM profiles WHERE uid = ?").bind(uid).first<{ telegram_id: string | null; telegram_username: string | null; telegram_visible: number | null; full_name: string | null }>();
        if (!r?.telegram_id) return json({ found: false }, 200, origin);
        return json({
          found: true,
          telegramId: r.telegram_id,
          telegramUsername: r.telegram_username,
          visible: Boolean(r.telegram_visible ?? 1),
          displayName: r.full_name ?? "",
        }, 200, origin);
      }

      // Clear a stale Telegram link from every account except one. Used
      // when the owner of a Telegram id proves email ownership (OTP) of
      // another account and moves the link — one Telegram id, one account.
      if (method === "POST" && path === "/api/internal/telegram-unlink") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await request.json()) as { telegramId?: string; exceptUid?: string };
        const telegramId = (body.telegramId || "").trim();
        const exceptUid = (body.exceptUid || "").trim();
        if (!telegramId || !exceptUid) return err("telegramId and exceptUid required", 400, origin);
        await env.DB.prepare("UPDATE profiles SET telegram_id = NULL, telegram_username = NULL, telegram_visible = 1 WHERE telegram_id = ? AND uid != ?").bind(telegramId, exceptUid).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Internal: offline in-bot chat queue ─────────────────────────
      // A match partner who never opened the bot still gets every message:
      // the bot stores them here and flushes on their next bot open.
      if (method === "POST" && path === "/api/internal/telegram-queue") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await request.json()) as {
          matchId?: string; senderUid?: string; senderName?: string; recipientUid?: string;
          senderChatId?: number; messageId?: number; text?: string; hasPhoto?: boolean;
        };
        const matchId = (body.matchId || "").trim();
        const senderUid = (body.senderUid || "").trim();
        const recipientUid = (body.recipientUid || "").trim();
        if (!matchId || !senderUid || !recipientUid) return err("matchId, senderUid and recipientUid required", 400, origin);
        const pending = await env.DB.prepare(
          "SELECT COUNT(*) AS c FROM telegram_messages WHERE match_id = ? AND delivered = 0"
        ).bind(matchId).first<{ c: number }>();
        if ((pending?.c || 0) >= 50) return err("Inbox full — they need to open the bot to receive more", 429, origin);
        const r = await env.DB.prepare(
          "INSERT INTO telegram_messages (match_id, sender_uid, sender_name, recipient_uid, sender_chat_id, message_id, text, has_photo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        ).bind(
          matchId, senderUid, (body.senderName || "").slice(0, 60), recipientUid,
          body.senderChatId ?? null, body.messageId ?? null,
          (body.text || "").slice(0, 2000), body.hasPhoto ? 1 : 0,
        ).run();
        return json({ ok: true, id: r.meta.last_row_id }, 200, origin);
      }

      if (method === "GET" && path === "/api/internal/telegram-pending") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const uid = (url.searchParams.get("uid") || "").trim();
        if (!uid) return err("uid required", 400, origin);
        const result = rows(await env.DB.prepare(
          "SELECT id, match_id, sender_uid, sender_name, sender_chat_id, message_id, text, has_photo, created_at FROM telegram_messages WHERE recipient_uid = ? AND delivered = 0 ORDER BY id ASC LIMIT 50"
        ).bind(uid).all());
        return json(result.map((m: Record<string, unknown>) => ({
          id: m.id, matchId: m.match_id, senderUid: m.sender_uid, senderName: m.sender_name,
          senderChatId: m.sender_chat_id, messageId: m.message_id, text: m.text,
          hasPhoto: Boolean(m.has_photo), createdAt: m.created_at,
        })), 200, origin);
      }

      if (method === "POST" && path === "/api/internal/telegram-pending/delivered") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await request.json()) as { ids?: number[] };
        const ids = Array.isArray(body.ids) ? body.ids.filter((n) => Number.isSafeInteger(n)).slice(0, 50) : [];
        if (!ids.length) return json({ ok: true, cleared: 0 }, 200, origin);
        const placeholders = ids.map(() => "?").join(", ");
        const r = await env.DB.prepare(`UPDATE telegram_messages SET delivered = 1 WHERE id IN (${placeholders})`).bind(...ids).run();
        return json({ ok: true, cleared: r.meta.changes || 0 }, 200, origin);
      }

      // Resolve a Telegram chat target for cross-surface notifications.
      // Returns the bot chat id (if the user opened the bot) plus an
      // optional display name for the actor. Never exposes message content.
      if (method === "GET" && path === "/api/internal/notify-chat") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const uid = (url.searchParams.get("uid") || "").trim();
        const sender = (url.searchParams.get("sender") || "").trim();
        if (!uid) return err("uid required", 400, origin);
        const prof = await env.DB.prepare("SELECT telegram_id FROM profiles WHERE uid = ?").bind(uid).first<{ telegram_id: string | null }>();
        let chatId: number | null = null;
        if (prof?.telegram_id) {
          const st = await env.DB.prepare("SELECT state FROM telegram_state WHERE telegram_id = ?").bind(prof.telegram_id).first<{ state: string }>();
          if (st) {
            try {
              const parsed = JSON.parse(st.state) as { chatId?: number };
              if (typeof parsed.chatId === "number") chatId = parsed.chatId;
            } catch { /* ignore malformed state */ }
          }
        }
        let senderName = "Someone";
        if (sender) {
          const sp = await env.DB.prepare("SELECT full_name FROM profiles WHERE uid = ?").bind(sender).first<{ full_name: string | null }>();
          if (sp?.full_name) senderName = sp.full_name;
        }
        return json({ chatId, senderName }, 200, origin);
      }

      // ── Internal: Telegram group manager (any group, dating-independent)
      if (method === "GET" && path === "/api/internal/telegram-group") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const chatId = (url.searchParams.get("chatId") || "").trim();
        if (!chatId) return err("chatId required", 400, origin);
        const r = await env.DB.prepare("SELECT title, settings, owner_id, gtype, member_count FROM telegram_groups WHERE chat_id = ?").bind(chatId).first<{ title: string; settings: string; owner_id: string | null; gtype: string | null; member_count: number | null }>();
        if (!r) return json({ found: false }, 200, origin);
        let settings: Record<string, unknown> = {};
        try { settings = JSON.parse(r.settings) as Record<string, unknown>; } catch { /* corrupted -> defaults */ }
        return json({ found: true, title: r.title, ownerId: r.owner_id || "", gtype: r.gtype || "", memberCount: r.member_count || 0, settings }, 200, origin);
      }

      if (method === "POST" && path === "/api/internal/telegram-group") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await request.json()) as { chatId?: string; title?: string; patch?: Record<string, unknown>; replace?: boolean; ownerId?: string; gtype?: string; memberCount?: number };
        const chatId = (body.chatId || "").trim();
        if (!chatId) return err("chatId required", 400, origin);
        let settings: Record<string, unknown> = {};
        if (!body.replace) {
          const existing = await env.DB.prepare("SELECT settings FROM telegram_groups WHERE chat_id = ?").bind(chatId).first<{ settings: string }>();
          if (existing) {
            try { settings = JSON.parse(existing.settings) as Record<string, unknown>; } catch { /* reset */ }
          }
        }
        if (body.patch && typeof body.patch === "object") settings = { ...settings, ...body.patch };
        // Night mode is scheduled via an indexed epoch column so cron never
        // has to full-scan groups. Recompute it on every settings write.
        const flip = nightFlipEpoch(String(settings.nightStart || ""), String(settings.nightEnd || ""), new Date());
        await env.DB.prepare(
          "INSERT INTO telegram_groups (chat_id, title, settings, owner_id, gtype, member_count, night_next_flip, settings_version, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?) " +
          "ON CONFLICT(chat_id) DO UPDATE SET title = excluded.title, settings = excluded.settings, " +
          "owner_id = CASE WHEN excluded.owner_id <> '' THEN excluded.owner_id ELSE owner_id END, " +
          "gtype = CASE WHEN excluded.gtype <> '' THEN excluded.gtype ELSE gtype END, " +
          "member_count = CASE WHEN excluded.member_count > 0 THEN excluded.member_count ELSE member_count END, " +
          "night_next_flip = excluded.night_next_flip, updated_at = excluded.updated_at"
        ).bind(chatId, (body.title || "").slice(0, 120), JSON.stringify(settings).slice(0, 20000), (body.ownerId || "").slice(0, 32), (body.gtype || "").slice(0, 20), Number(body.memberCount) || 0, flip || null, new Date().toISOString()).run();
        return json({ ok: true, settings }, 200, origin);
      }

      if (method === "GET" && path === "/api/internal/telegram-warns") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const chatId = (url.searchParams.get("chatId") || "").trim();
        const userId = (url.searchParams.get("userId") || "").trim();
        if (!chatId || !userId) return err("chatId and userId required", 400, origin);
        const result = rows(await env.DB.prepare(
          "SELECT id, reason, by_uid, created_at FROM telegram_warns WHERE chat_id = ? AND user_id = ? ORDER BY id DESC LIMIT 20"
        ).bind(chatId, userId).all());
        return json({ warns: result, count: result.length }, 200, origin);
      }

      if (method === "POST" && path === "/api/internal/telegram-warns") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await request.json()) as { chatId?: string; userId?: string; reason?: string; byUid?: string };
        if (!body.chatId || !body.userId) return err("chatId and userId required", 400, origin);
        const r = await env.DB.prepare(
          "INSERT INTO telegram_warns (chat_id, user_id, reason, by_uid) VALUES (?, ?, ?, ?)"
        ).bind(body.chatId, body.userId, (body.reason || "").slice(0, 200), (body.byUid || "").slice(0, 64)).run();
        const count = await env.DB.prepare("SELECT COUNT(*) AS c FROM telegram_warns WHERE chat_id = ? AND user_id = ?").bind(body.chatId, body.userId).first<{ c: number }>();
        return json({ ok: true, id: r.meta.last_row_id, count: count?.c || 0 }, 200, origin);
      }

      if (method === "DELETE" && path === "/api/internal/telegram-warns") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const chatId = (url.searchParams.get("chatId") || "").trim();
        const userId = (url.searchParams.get("userId") || "").trim();
        if (!chatId || !userId) return err("chatId and userId required", 400, origin);
        await env.DB.prepare("DELETE FROM telegram_warns WHERE chat_id = ? AND user_id = ?").bind(chatId, userId).run();
        return json({ ok: true }, 200, origin);
      }

      if (method === "GET" && path === "/api/internal/telegram-flood") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const chatId = (url.searchParams.get("chatId") || "").trim();
        const userId = (url.searchParams.get("userId") || "").trim();
        if (!chatId || !userId) return err("chatId and userId required", 400, origin);
        const r = await env.DB.prepare("SELECT hits FROM telegram_flood WHERE chat_id = ? AND user_id = ?").bind(chatId, userId).first<{ hits: string }>();
        let hits: number[] = [];
        try { const p = JSON.parse(r?.hits || "[]") as unknown; if (Array.isArray(p)) hits = p.filter((n) => typeof n === "number"); } catch { /* fresh */ }
        return json({ hits }, 200, origin);
      }

      if (method === "POST" && path === "/api/internal/telegram-flood") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await request.json()) as { chatId?: string; userId?: string; hits?: number[] };
        if (!body.chatId || !body.userId || !Array.isArray(body.hits)) return err("chatId, userId and hits required", 400, origin);
        const clean = body.hits.filter((n) => typeof n === "number").slice(-20);
        await env.DB.prepare(
          "INSERT INTO telegram_flood (chat_id, user_id, hits) VALUES (?, ?, ?) " +
          "ON CONFLICT(chat_id, user_id) DO UPDATE SET hits = excluded.hits"
        ).bind(body.chatId, body.userId, JSON.stringify(clean)).run();
        return json({ ok: true }, 200, origin);
      }

      if (method === "POST" && path === "/api/internal/telegram-captcha") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await request.json()) as { chatId?: string; userId?: string; msgId?: number; expiresAt?: string };
        if (!body.chatId || !body.userId || !body.expiresAt) return err("chatId, userId and expiresAt required", 400, origin);
        await env.DB.prepare(
          "INSERT INTO telegram_captcha (chat_id, user_id, msg_id, expires_at) VALUES (?, ?, ?, ?) " +
          "ON CONFLICT(chat_id, user_id) DO UPDATE SET msg_id = excluded.msg_id, expires_at = excluded.expires_at"
        ).bind(body.chatId, body.userId, body.msgId ?? null, body.expiresAt).run();
        return json({ ok: true }, 200, origin);
      }

      if (method === "DELETE" && path === "/api/internal/telegram-captcha") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const chatId = (url.searchParams.get("chatId") || "").trim();
        const userId = (url.searchParams.get("userId") || "").trim();
        if (!chatId || !userId) return err("chatId and userId required", 400, origin);
        await env.DB.prepare("DELETE FROM telegram_captcha WHERE chat_id = ? AND user_id = ?").bind(chatId, userId).run();
        return json({ ok: true }, 200, origin);
      }

      if (method === "POST" && path === "/api/internal/telegram-modlog") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await request.json()) as { chatId?: string; action?: string; targetUid?: string; byUid?: string; detail?: string };
        if (!body.chatId || !body.action) return err("chatId and action required", 400, origin);
        await env.DB.prepare(
          "INSERT INTO telegram_modlog (chat_id, action, target_uid, by_uid, detail) VALUES (?, ?, ?, ?, ?)"
        ).bind(body.chatId, body.action.slice(0, 40), (body.targetUid || "").slice(0, 64), (body.byUid || "").slice(0, 64), (body.detail || "").slice(0, 300)).run();
        return json({ ok: true }, 200, origin);
      }

      if (method === "GET" && path === "/api/internal/telegram-modlog") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const chatId = (url.searchParams.get("chatId") || "").trim();
        const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 10, 1), 30);
        if (!chatId) return err("chatId required", 400, origin);
        const result = rows(await env.DB.prepare(
          "SELECT action, target_uid, by_uid, detail, created_at FROM telegram_modlog WHERE chat_id = ? ORDER BY id DESC LIMIT ?"
        ).bind(chatId, limit).all());
        return json(result, 200, origin);
      }

      // ── Internal: Group Manager 3.0 — multi-group / multi-account ────────

      // Groups where the given Telegram user is owner or a listed admin.
      // DB-only (no Telegram API calls), keyset pagination by chat_id.
      if (method === "GET" && path === "/api/internal/telegram-group/list") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const userId = (url.searchParams.get("userId") || "").trim();
        if (!userId) return err("userId required", 400, origin);
        const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 8, 1), 25);
        const cursor = (url.searchParams.get("cursor") || "").trim();
        const base =
          "SELECT g.chat_id, g.title, g.gtype, g.member_count, g.settings, " +
          "(SELECT a.status FROM telegram_group_admins a WHERE a.chat_id = g.chat_id AND a.user_id = ?1) AS role " +
          "FROM telegram_groups g " +
          "WHERE (g.owner_id = ?1 OR EXISTS (SELECT 1 FROM telegram_group_admins a2 WHERE a2.chat_id = g.chat_id AND a2.user_id = ?1))";
        const stmt = cursor
          ? env.DB.prepare(`${base} AND g.chat_id < ?2 ORDER BY g.chat_id DESC LIMIT ?3`).bind(userId, cursor, limit)
          : env.DB.prepare(`${base} ORDER BY g.chat_id DESC LIMIT ?2`).bind(userId, limit);
        const result = rows(await stmt.all());
        const groups = result.map((r) => {
          const rec = r as { chat_id: string; title: string; gtype: string | null; member_count: number | null; settings: string; role: string | null };
          let enabled = true;
          try { enabled = (JSON.parse(rec.settings) as { enabled?: boolean }).enabled !== false; } catch { /* defaults */ }
          return { chatId: rec.chat_id, title: rec.title || "", type: rec.gtype || "", memberCount: rec.member_count || 0, enabled, role: rec.role || "" };
        });
        const nextCursor = groups.length === limit && groups.length ? groups[groups.length - 1].chatId : "";
        return json({ groups, nextCursor }, 200, origin);
      }

      // Sync the admin roster for one chat. mode=replace deletes first (full
      // getChatAdministrators snapshot); mode=merge (default) only upserts —
      // a transient failure can never leave the roster empty.
      if (method === "POST" && path === "/api/internal/telegram-group/admins") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await request.json()) as { chatId?: string; admins?: { id: number; status?: string; firstName?: string; username?: string }[]; mode?: string };
        const chatId = (body.chatId || "").trim();
        if (!chatId || !Array.isArray(body.admins)) return err("chatId and admins required", 400, origin);
        const replace = body.mode === "replace";
        const syncedAt = Math.floor(Date.now() / 1000);
        const stmts: Parameters<Env["DB"]["batch"]>[0] = replace
          ? [env.DB.prepare("DELETE FROM telegram_group_admins WHERE chat_id = ?").bind(chatId)]
          : [];
        let count = 0;
        for (const a of body.admins.slice(0, 200)) {
          if (!a || typeof a.id !== "number") continue;
          const status = a.status === "creator" ? "creator" : a.status === "administrator" ? "administrator" : "member";
          stmts.push(env.DB.prepare(
            "INSERT INTO telegram_group_admins (chat_id, user_id, status, first_name, username, synced_at) VALUES (?, ?, ?, ?, ?, ?) " +
            "ON CONFLICT(chat_id, user_id) DO UPDATE SET status = excluded.status, first_name = excluded.first_name, username = excluded.username, synced_at = excluded.synced_at"
          ).bind(chatId, String(a.id), status, (a.firstName || "").slice(0, 80), (a.username || "").slice(0, 60), syncedAt));
          count++;
        }
        if (stmts.length) await env.DB.batch(stmts);
        return json({ ok: true, count, syncedAt }, 200, origin);
      }

      // Remove one admin from the cached roster (instant demote/leave/kick).
      if (method === "DELETE" && path === "/api/internal/telegram-group/admins") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const chatId = (url.searchParams.get("chatId") || "").trim();
        const userId = (url.searchParams.get("userId") || "").trim();
        if (!chatId || !userId) return err("chatId and userId required", 400, origin);
        await env.DB.prepare("DELETE FROM telegram_group_admins WHERE chat_id = ? AND user_id = ?").bind(chatId, userId).run();
        return json({ ok: true }, 200, origin);
      }

      // Read the cached roster for one chat (with freshness timestamp).
      if (method === "GET" && path === "/api/internal/telegram-group/admins") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const chatId = (url.searchParams.get("chatId") || "").trim();
        if (!chatId) return err("chatId required", 400, origin);
        const result = rows(await env.DB.prepare(
          "SELECT user_id, status, first_name, username, synced_at FROM telegram_group_admins WHERE chat_id = ? " +
          "ORDER BY CASE WHEN status = 'creator' THEN 0 ELSE 1 END, user_id LIMIT 200"
        ).bind(chatId).all());
        const admins = result.map((r) => {
          const rec = r as { user_id: string; status: string; first_name: string; username: string; synced_at: number };
          return { id: Number(rec.user_id), status: rec.status, firstName: rec.first_name, username: rec.username };
        });
        const first = result[0] as { synced_at?: number } | undefined;
        return json({ admins, syncedAt: first?.synced_at || 0 }, 200, origin);
      }

      // Fast admin check from the cached roster (no Telegram API call).
      if (method === "GET" && path === "/api/internal/telegram-admin-check") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const chatId = (url.searchParams.get("chatId") || "").trim();
        const userId = (url.searchParams.get("userId") || "").trim();
        if (!chatId || !userId) return err("chatId and userId required", 400, origin);
        const r = await env.DB.prepare("SELECT status, synced_at FROM telegram_group_admins WHERE chat_id = ? AND user_id = ?").bind(chatId, userId).first<{ status: string; synced_at: number }>();
        const admin = r?.status === "creator" || r?.status === "administrator";
        return json({ admin, status: r?.status || "", syncedAt: r?.synced_at || 0 }, 200, origin);
      }

      // Atomic stats counters — one write per processed update, never a
      // write per message. Missing keys default to 0.
      if (method === "POST" && path === "/api/internal/telegram-stats") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await request.json()) as { chatId?: string; inc?: Record<string, number> };
        const chatId = (body.chatId || "").trim();
        if (!chatId || typeof body.inc !== "object" || body.inc === null) return err("chatId and inc required", 400, origin);
        const keys = ["joins", "leaves", "messages", "commands", "spam_blocked", "flood_mutes", "captchas_passed", "captchas_kicked", "warns", "bans"];
        const values = keys.map((k) => Math.max(0, Math.min(100000, Math.floor(Number(body.inc?.[k]) || 0))));
        if (values.some((v) => v > 0)) {
          const cols = ["chat_id", ...keys, "updated_at"].join(", ");
          const params = ["?1", ...keys.map((_, i) => `?${i + 2}`), `?${keys.length + 2}`].join(", ");
          const updates = keys.map((k) => `${k} = ${k} + excluded.${k}`).join(", ");
          await env.DB.prepare(
            `INSERT INTO telegram_group_stats (${cols}) VALUES (${params}) ON CONFLICT(chat_id) DO UPDATE SET ${updates}, updated_at = excluded.updated_at`
          ).bind(chatId, ...values, Math.floor(Date.now() / 1000)).run();
        }
        return json({ ok: true }, 200, origin);
      }

      // Read stats for one chat.
      if (method === "GET" && path === "/api/internal/telegram-stats") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const chatId = (url.searchParams.get("chatId") || "").trim();
        if (!chatId) return err("chatId required", 400, origin);
        const r = await env.DB.prepare("SELECT * FROM telegram_group_stats WHERE chat_id = ?").bind(chatId).first();
        return json({ found: Boolean(r), stats: r || null }, 200, origin);
      }

      // Webhook update dedupe: Telegram retries updates until acked, so a
      // slow webhook can double-process joins/warns. INSERT OR IGNORE is
      // atomic — changes === 0 means we already saw this update id.
      if (method === "POST" && path === "/api/internal/telegram-dedupe") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await request.json()) as { updateId?: number; chatId?: string };
        if (!Number.isFinite(Number(body.updateId))) return err("updateId required", 400, origin);
        const res = await env.DB.prepare("INSERT OR IGNORE INTO telegram_update_dedupe (update_id, chat_id) VALUES (?, ?)")
          .bind(Math.floor(Number(body.updateId)), (body.chatId || "").slice(0, 32)).run();
        return json({ duplicate: (res.meta?.changes || 0) === 0 }, 200, origin);
      }

      // Record joins (batch) and return the rolling-window count for anti-raid.
      if (method === "POST" && path === "/api/internal/telegram-group/join") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await request.json()) as { chatId?: string; userIds?: string[]; windowSecs?: number };
        const chatId = (body.chatId || "").trim();
        if (!chatId || !Array.isArray(body.userIds)) return err("chatId and userIds required", 400, origin);
        const now = Math.floor(Date.now() / 1000);
        const windowSecs = Math.min(Math.max(Number(body.windowSecs) || 60, 10), 3600);
        const stmts: Parameters<Env["DB"]["batch"]>[0] = body.userIds.slice(0, 50).map((id) =>
          env.DB.prepare(
            "INSERT INTO telegram_group_joins (chat_id, user_id, joined_at) VALUES (?, ?, ?) " +
            "ON CONFLICT(chat_id, user_id) DO UPDATE SET joined_at = excluded.joined_at"
          ).bind(chatId, String(id).slice(0, 32), now)
        );
        if (stmts.length) await env.DB.batch(stmts);
        const c = await env.DB.prepare("SELECT COUNT(*) AS c FROM telegram_group_joins WHERE chat_id = ? AND joined_at >= ?")
          .bind(chatId, now - windowSecs).first<{ c: number }>();
        return json({ recent: c?.c || 0, windowSecs }, 200, origin);
      }

      // ── Local bans (per group) ───────────────────────────────────────────
      if (method === "POST" && path === "/api/internal/telegram-bans") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await request.json()) as { chatId?: string; userId?: string; reason?: string; byUid?: string; until?: number | null };
        if (!body.chatId || !body.userId) return err("chatId and userId required", 400, origin);
        await env.DB.prepare(
          "INSERT INTO telegram_group_bans (chat_id, user_id, reason, by_uid, until) VALUES (?, ?, ?, ?, ?) " +
          "ON CONFLICT(chat_id, user_id) DO UPDATE SET reason = excluded.reason, by_uid = excluded.by_uid, until = excluded.until"
        ).bind(body.chatId, body.userId, (body.reason || "").slice(0, 200), (body.byUid || "").slice(0, 64), body.until ?? null).run();
        return json({ ok: true }, 200, origin);
      }

      if (method === "GET" && path === "/api/internal/telegram-bans") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const chatId = (url.searchParams.get("chatId") || "").trim();
        const userId = (url.searchParams.get("userId") || "").trim();
        if (!chatId || !userId) return err("chatId and userId required", 400, origin);
        const r = await env.DB.prepare("SELECT reason, until, created_at FROM telegram_group_bans WHERE chat_id = ? AND user_id = ?")
          .bind(chatId, userId).first<{ reason: string; until: number | null; created_at: number }>();
        return json({ banned: Boolean(r), reason: r?.reason || "", until: r?.until ?? null }, 200, origin);
      }

      if (method === "GET" && path === "/api/internal/telegram-bans/list") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const chatId = (url.searchParams.get("chatId") || "").trim();
        if (!chatId) return err("chatId required", 400, origin);
        const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 10, 1), 50);
        const result = rows(await env.DB.prepare(
          "SELECT user_id, reason, by_uid, until, created_at FROM telegram_group_bans WHERE chat_id = ? ORDER BY created_at DESC LIMIT ?"
        ).bind(chatId, limit).all());
        return json(result, 200, origin);
      }

      if (method === "DELETE" && path === "/api/internal/telegram-bans") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const chatId = (url.searchParams.get("chatId") || "").trim();
        const userId = (url.searchParams.get("userId") || "").trim();
        if (!chatId || !userId) return err("chatId and userId required", 400, origin);
        await env.DB.prepare("DELETE FROM telegram_group_bans WHERE chat_id = ? AND user_id = ?").bind(chatId, userId).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Global bans (federation-lite, creator-managed) ───────────────────
      if (method === "POST" && path === "/api/internal/telegram-gban") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await request.json()) as { userId?: string; reason?: string; byUid?: string };
        if (!body.userId) return err("userId required", 400, origin);
        await env.DB.prepare(
          "INSERT INTO telegram_global_bans (user_id, reason, by_uid) VALUES (?, ?, ?) " +
          "ON CONFLICT(user_id) DO UPDATE SET reason = excluded.reason, by_uid = excluded.by_uid"
        ).bind(String(body.userId).slice(0, 32), (body.reason || "").slice(0, 200), (body.byUid || "").slice(0, 64)).run();
        return json({ ok: true }, 200, origin);
      }

      if (method === "GET" && path === "/api/internal/telegram-gban") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const userId = (url.searchParams.get("userId") || "").trim();
        if (!userId) return err("userId required", 400, origin);
        const r = await env.DB.prepare("SELECT reason, by_uid, created_at FROM telegram_global_bans WHERE user_id = ?")
          .bind(userId).first<{ reason: string; by_uid: string; created_at: number }>();
        return json({ banned: Boolean(r), reason: r?.reason || "", byUid: r?.by_uid || "" }, 200, origin);
      }

      if (method === "GET" && path === "/api/internal/telegram-gban/list") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 20, 1), 100);
        const result = rows(await env.DB.prepare(
          "SELECT user_id, reason, by_uid, created_at FROM telegram_global_bans ORDER BY created_at DESC LIMIT ?"
        ).bind(limit).all());
        return json(result, 200, origin);
      }

      if (method === "DELETE" && path === "/api/internal/telegram-gban") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const userId = (url.searchParams.get("userId") || "").trim();
        if (!userId) return err("userId required", 400, origin);
        await env.DB.prepare("DELETE FROM telegram_global_bans WHERE user_id = ?").bind(userId).run();
        return json({ ok: true }, 200, origin);
      }

      // Durable per-user conversation state for the chat bot.
      if (method === "GET" && path === "/api/internal/telegram-state") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const telegramId = (url.searchParams.get("telegramId") || "").trim();
        if (!telegramId) return err("telegramId required", 400, origin);
        const r = await env.DB.prepare("SELECT state FROM telegram_state WHERE telegram_id = ?").bind(telegramId).first<{ state: string }>();
        if (!r) return json({ found: false }, 200, origin);
        let state: Record<string, unknown> = {};
        try { state = JSON.parse(r.state) as Record<string, unknown>; } catch { /* corrupted -> fresh */ }
        return json({ found: true, state }, 200, origin);
      }

      if (method === "POST" && path === "/api/internal/telegram-state") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await request.json()) as { telegramId?: string; state?: unknown };
        const telegramId = (body.telegramId || "").trim();
        if (!telegramId || typeof body.state !== "object" || body.state === null) return err("telegramId and state required", 400, origin);
        const serialized = JSON.stringify(body.state).slice(0, 20000);
        await env.DB.prepare(
          "INSERT INTO telegram_state (telegram_id, state, updated_at) VALUES (?, ?, ?) " +
          "ON CONFLICT(telegram_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at"
        ).bind(telegramId, serialized, new Date().toISOString()).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Internal: sliding-window rate limit (for Vercel API routes) ────
      if (method === "POST" && path === "/api/internal/rate-limit") {
        const secret = request.headers.get("x-internal-secret");
        if (!secret || secret !== env.INTERNAL_SECRET) return err("Forbidden", 403, origin);
        const body = (await request.json()) as { key?: string; max?: number; windowSeconds?: number };
        const key = (body.key || "").toString().slice(0, 200);
        const max = Math.max(1, Number(body.max) || 1);
        const windowSeconds = Math.max(1, Number(body.windowSeconds) || 60);
        if (!key) return err("key required", 400, origin);
        const now = Date.now();
        const r = await env.DB.prepare("SELECT count, window_start FROM rate_limits WHERE key = ?").bind(key).first<{ count: number; window_start: string }>();
        if (!r) {
          await env.DB.prepare("INSERT INTO rate_limits (key, count, window_start) VALUES (?, 1, ?)").bind(key, new Date(now).toISOString()).run();
          return json({ allowed: true, remaining: max - 1, resetAt: now + windowSeconds * 1000 }, 200, origin);
        }
        const start = new Date(r.window_start.includes("T") ? r.window_start : r.window_start.replace(" ", "T") + "Z").getTime();
        if (now - start >= windowSeconds * 1000) {
          await env.DB.prepare("UPDATE rate_limits SET count = 1, window_start = ? WHERE key = ?").bind(new Date(now).toISOString(), key).run();
          return json({ allowed: true, remaining: max - 1, resetAt: now + windowSeconds * 1000 }, 200, origin);
        }
        if (r.count >= max) {
          return json({ allowed: false, remaining: 0, resetAt: start + windowSeconds * 1000 }, 200, origin);
        }
        await env.DB.prepare("UPDATE rate_limits SET count = count + 1 WHERE key = ?").bind(key).run();
        return json({ allowed: true, remaining: max - r.count - 1, resetAt: start + windowSeconds * 1000 }, 200, origin);
      }

      // ── Internal: send a web push (for chat worker / Vercel routes) ────
      if (method === "POST" && path === "/api/internal/push-send") {
        if (!requireInternal(request, env)) return err("Unauthorized internal request", 401, origin);
        const body = (await request.json()) as { uid?: string; title?: string; body?: string; url?: string; type?: string };
        if (!body.uid) return err("uid required", 400, origin);
        const prof = await env.DB.prepare("SELECT push_subscription, notification_prefs FROM profiles WHERE uid = ?").bind(body.uid).first<{ push_subscription: string | null; notification_prefs: string | null }>();
        if (!prof?.push_subscription) return json({ ok: true, skipped: "no-subscription" }, 200, origin);
        const prefs = prof.notification_prefs ? (() => { try { return JSON.parse(prof.notification_prefs) as Record<string, boolean>; } catch { return {} as Record<string, boolean>; } })() : {};
        const type = body.type || "general";
        if (prefs[type] === false) return json({ ok: true, skipped: "prefs" }, 200, origin);
        const status = await sendWebPush(env, JSON.parse(prof.push_subscription) as PushSubscriptionLike, body.title || "Meetzo", body.body || "", body.url || "/");
        if (status === 404 || status === 410) {
          await env.DB.prepare("UPDATE profiles SET push_subscription = NULL WHERE uid = ?").bind(body.uid).run();
        }
        return json({ ok: true, status }, 200, origin);
      }

      // ── Internal: blocked check (for chat worker) ──────────────────────
      if (method === "GET" && path === "/api/internal/block-check") {
        const secret = request.headers.get("x-internal-secret");
        if (!secret || secret !== env.INTERNAL_SECRET) return err("Forbidden", 403, origin);
        const a = url.searchParams.get("a");
        const b = url.searchParams.get("b");
        if (!a || !b) return err("a and b required", 400, origin);
        const r = await env.DB.prepare("SELECT 1 AS x FROM blocks WHERE (blocker_uid = ? AND blocked_uid = ?) OR (blocker_uid = ? AND blocked_uid = ?) LIMIT 1").bind(a, b, b, a).first();
        return json({ blocked: Boolean(r) }, 200, origin);
      }

      // ── Appeal (banned users / support requests) ──────────────────────
      if (method === "POST" && path === "/api/appeal") {
        const body = (await request.json()) as { email?: string; reason?: string; details?: string };
        const authResult = await requireAuth(request, env).catch(() => null);
        const authUser = authResult && !(authResult instanceof Response) ? authResult : null;
        const profile = authUser ? await env.DB.prepare("SELECT email FROM profiles WHERE uid = ?").bind(authUser.uid).first<{ email: string | null }>() : null;
        const email = (body.email || profile?.email || "").trim().toLowerCase();
        const reason = (body.reason || "").toString().trim();
        const details = (body.details || "").toString().trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err("A valid email is required", 400, origin);
        if (reason.length < 10 || reason.length > 2000 || details.length > 4000) return err("Appeal text is outside the allowed length", 400, origin);
        await env.DB.prepare("INSERT INTO appeals (id, uid, email, reason, details, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'open', ?, ?)")
          .bind(crypto.randomUUID(), authUser?.uid || null, email, reason, details, new Date().toISOString(), new Date().toISOString()).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Data export (GDPR-style; messages excluded — E2E encrypted) ───
      if (method === "GET" && path === "/api/export") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const [profile, matches, likes, views, reports] = await Promise.all([
          env.DB.prepare("SELECT * FROM profiles WHERE uid = ?").bind(auth.uid).first<ProfileRow>(),
          env.DB.prepare("SELECT * FROM matches WHERE users LIKE ?").bind(`%"${auth.uid}"%`).all(),
          env.DB.prepare("SELECT * FROM likes WHERE from_uid = ? OR to_uid = ?").bind(auth.uid, auth.uid).all(),
          env.DB.prepare("SELECT * FROM profile_views WHERE viewer_uid = ? OR target_uid = ?").bind(auth.uid, auth.uid).all(),
          env.DB.prepare("SELECT * FROM reports WHERE reporter_uid = ? OR reported_uid = ?").bind(auth.uid, auth.uid).all(),
        ]);
        return json({
          exportedAt: new Date().toISOString(),
          profile: profile ? mapProfile(profile) : null,
          matches: rows(matches),
          likes: rows(likes),
          profileViews: rows(views),
          reports: rows(reports),
          note: "Chat messages are end-to-end encrypted and cannot be exported.",
        }, 200, origin);
      }

      // ── Analytics events (optional auth) ──────────────────────────────
      if (method === "POST" && path === "/api/events") {
        const body = (await request.json()) as { name?: string; page?: string; locale?: string; data?: Record<string, unknown> };
        const name = (body.name || "").toString().slice(0, 100);
        if (!name) return err("name required", 400, origin);
        let uid: string | null = null;
        const authResult = await requireAuth(request, env).catch(() => null);
        if (authResult && !(authResult instanceof Response)) uid = authResult.uid;
        await env.DB.prepare("INSERT INTO events (name, uid, page, locale, data, created_at) VALUES (?, ?, ?, ?, ?, ?)")
          .bind(name, uid, body.page?.slice(0, 100) || null, body.locale?.slice(0, 10) || null, body.data ? JSON.stringify(body.data).slice(0, 2000) : null, new Date().toISOString()).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Login activity log ────────────────────────────────────────────
      if (method === "POST" && path === "/api/login-log") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const body = (await request.json()) as { device?: string; ip?: string; country?: string };
        await env.DB.prepare("INSERT INTO login_logs (uid, device, ip, country, created_at) VALUES (?, ?, ?, ?, ?)")
          .bind(auth.uid, body.device?.slice(0, 200) || null, body.ip?.slice(0, 64) || null, body.country?.slice(0, 64) || null, new Date().toISOString()).run();
        const [recent, prof] = await Promise.all([
          env.DB.prepare("SELECT device, ip, country, created_at FROM login_logs WHERE uid = ? ORDER BY created_at DESC LIMIT 10").bind(auth.uid).all(),
          env.DB.prepare("SELECT locale, email FROM profiles WHERE uid = ?").bind(auth.uid).first<{ locale: string | null; email: string | null }>(),
        ]);
        return json({ ok: true, locale: prof?.locale || null, email: prof?.email || null, recent: rows(recent) }, 200, origin);
      }

      // ── Feedback (user-facing) ────────────────────────────────────────
      if (method === "POST" && path === "/api/feedback") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const body = (await request.json()) as { subject?: string; message?: string; imageUrl?: string };
        const subject = (body.subject || "").toString().trim().slice(0, 200);
        const message = (body.message || "").toString().trim().slice(0, 5000);
        if (!message) return err("message required", 400, origin);
        const prof = await env.DB.prepare("SELECT email, full_name FROM profiles WHERE uid = ?").bind(auth.uid).first<{ email: string | null; full_name: string | null }>();
        const id = crypto.randomUUID();
        await env.DB.prepare(
          "INSERT INTO feedback (id, uid, email, subject, message, image_url, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'open', ?)"
        ).bind(id, auth.uid, prof?.email || null, subject, message, body.imageUrl?.startsWith("http") ? body.imageUrl : null, new Date().toISOString()).run();
        return json({ ok: true, id }, 200, origin);
      }



      // ── Admin: full user report card (details + history) ─────────────
      if (method === "GET" && path === "/api/admin/user-detail") {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;
        const uid = url.searchParams.get("uid") || "";
        if (!uid) return err("uid required", 400, origin);

        const safeAll = async (p: D1PreparedStatement) => {
          try {
            return await p.all();
          } catch {
            return { results: [], success: true, meta: {} } as unknown as D1Result<unknown>;
          }
        };

        const [prof, swipes, likes, views, matches, compliments, reports, feedback, payments, appeals, messages, logins] = await Promise.all([
          env.DB.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first<ProfileRow>().catch(() => null),
          safeAll(env.DB.prepare("SELECT action, target_uid, created_at FROM swipes WHERE swiper_uid = ? ORDER BY created_at DESC LIMIT 20").bind(uid)),
          safeAll(env.DB.prepare("SELECT from_uid, is_super_like, created_at FROM likes WHERE to_uid = ? ORDER BY created_at DESC LIMIT 20").bind(uid)),
          safeAll(env.DB.prepare("SELECT viewer_uid, viewed_at FROM profile_views WHERE target_uid = ? ORDER BY viewed_at DESC LIMIT 20").bind(uid)),
          safeAll(env.DB.prepare("SELECT users, created_at FROM matches WHERE users LIKE ? ORDER BY created_at DESC LIMIT 20").bind(`%"${uid}"%`)),
          safeAll(env.DB.prepare("SELECT from_uid, to_uid, text, created_at FROM compliments WHERE from_uid = ? OR to_uid = ? ORDER BY created_at DESC LIMIT 20").bind(uid, uid)),
          safeAll(env.DB.prepare("SELECT reporter_uid, reason, details, status, created_at FROM reports WHERE reported_uid = ? ORDER BY created_at DESC LIMIT 20").bind(uid)),
          safeAll(env.DB.prepare("SELECT subject, message, status, created_at FROM feedback WHERE uid = ? ORDER BY created_at DESC LIMIT 20").bind(uid)),
          safeAll(env.DB.prepare("SELECT plan_id, plan_name, amount, status, created_at, paid_at FROM payments WHERE uid = ? ORDER BY created_at DESC LIMIT 20").bind(uid)),
          safeAll(env.DB.prepare("SELECT reason, details, status, admin_reply, action, created_at FROM appeals WHERE uid = ? ORDER BY created_at DESC LIMIT 20").bind(uid)),
          safeAll(env.DB.prepare("SELECT sender_uid, timestamp FROM messages WHERE sender_uid = ? ORDER BY timestamp DESC LIMIT 20").bind(uid)),
          env.DB.prepare("SELECT COUNT(*) AS c FROM login_logs WHERE uid = ?").bind(uid).first<{ c: number }>().catch(() => null),
        ]);

        const count = (r: D1Result<unknown> | null | undefined) => rows(r).length;
        return json({
          profile: prof ? mapProfile(prof) : null,
          stats: {
            swipesGiven: count(swipes),
            likesReceived: count(likes),
            viewsReceived: count(views),
            matches: count(matches),
            compliments: count(compliments),
            reportsAgainst: count(reports),
            feedbackCount: count(feedback),
            paymentsCount: count(payments),
            appealsCount: count(appeals),
            messagesSent: count(messages),
            logins: logins?.c || 0,
          },
          recent: {
            swipes: rows(swipes),
            likes: rows(likes),
            views: rows(views),
            matches: rows(matches),
            compliments: rows(compliments),
            reports: rows(reports),
            feedback: rows(feedback),
            payments: rows(payments),
            appeals: rows(appeals),
            messages: rows(messages),
          },
        }, 200, origin);
      }

      // ── Admin: check (lightweight runtime gate for the admin UI) ──────
      if (method === "GET" && path === "/api/admin/check") {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;
        return json({ admin: true }, 200, origin);
      }

      // ── Admin: stats ──────────────────────────────────────────────────
      if (method === "GET" && path === "/api/admin/stats") {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;
        const today = new Date().toISOString().slice(0, 10);
        const [users, newToday, matches, messages, openReports, openFeedback, feedback, openAppeals, revenue] = await Promise.all([
          env.DB.prepare("SELECT COUNT(*) AS c FROM profiles").first<{ c: number }>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM profiles WHERE created_at >= ?").bind(today).first<{ c: number }>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM matches").first<{ c: number }>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM messages").first<{ c: number }>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM reports WHERE status = 'open'").first<{ c: number }>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM feedback WHERE status = 'open'").first<{ c: number }>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM feedback").first<{ c: number }>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM appeals WHERE status = 'open'").first<{ c: number }>(),
          env.DB.prepare("SELECT COALESCE(SUM(amount), 0) AS s FROM payments WHERE status IN ('captured', 'authorized')").first<{ s: number }>(),
        ]);
        return json({
          users: users?.c || 0,
          newToday: newToday?.c || 0,
          matches: matches?.c || 0,
          messages: messages?.c || 0,
          openReports: openReports?.c || 0,
          openFeedback: openFeedback?.c || 0,
          totalFeedback: feedback?.c || 0,
          openAppeals: openAppeals?.c || 0,
          totalRevenue: revenue?.s || 0,
        }, 200, origin);
      }

      // ── Admin: reports ────────────────────────────────────────────────
      if (method === "GET" && path === "/api/admin/reports") {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;
        const status = url.searchParams.get("status");
        const where = status && status !== "all" ? "WHERE status = ?" : "";
        const r = await env.DB.prepare(`SELECT * FROM reports ${where} ORDER BY created_at DESC LIMIT 200`).bind(...(status && status !== "all" ? [status] : [])).all();
        return json(rows(r), 200, origin);
      }

      if (method === "PATCH" && path.startsWith("/api/admin/report/")) {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;
        const id = path.split("/").pop();
        const body = (await request.json()) as { status?: string; adminUid?: string };
        const s = body.status;
        if (!id || !s || !["open", "reviewing", "resolved", "dismissed"].includes(s)) return err("invalid status", 400, origin);
        await env.DB.prepare("UPDATE reports SET status = ?, resolved_at = ?, resolved_by = ? WHERE id = ?")
          .bind(s, s === "open" ? null : new Date().toISOString(), body.adminUid || null, id).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Admin: profiles / user moderation ─────────────────────────────
      if (method === "GET" && path === "/api/admin/profiles") {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;
        const limit = Math.min(Number(url.searchParams.get("limit") || 100), 1000);
        const search = (url.searchParams.get("search") || "").trim();
        let query = "SELECT * FROM profiles";
        const vals: unknown[] = [];
        if (search) {
          query += " WHERE full_name LIKE ? OR email LIKE ? OR uid LIKE ?";
          vals.push(`%${search}%`, `%${search}%`, `%${search}%`);
        }
        query += " ORDER BY created_at DESC LIMIT ?";
        vals.push(limit);
        const r = await env.DB.prepare(query).bind(...vals).all<ProfileRow>();
        return json(rows(r).map(mapProfile), 200, origin);
      }

      // ── Admin: payments (revenue overview) ────────────────────────────
      if (method === "GET" && path === "/api/admin/payments") {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;
        const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
        const [total, month, recent] = await Promise.all([
          env.DB.prepare("SELECT COALESCE(SUM(amount), 0) AS s, COUNT(*) AS c FROM payments WHERE status IN ('captured', 'authorized')").first<{ s: number; c: number }>(),
          env.DB.prepare("SELECT COALESCE(SUM(amount), 0) AS s, COUNT(*) AS c FROM payments WHERE status IN ('captured', 'authorized') AND paid_at >= ?").bind(monthStart).first<{ s: number; c: number }>(),
          env.DB.prepare("SELECT * FROM payments ORDER BY created_at DESC LIMIT 50").all<Record<string, unknown>>(),
        ]);
        return json({
          totalRevenue: total?.s || 0,
          totalPayments: total?.c || 0,
          monthRevenue: month?.s || 0,
          monthPayments: month?.c || 0,
          recent: rows(recent),
        }, 200, origin);
      }

      // ── Admin: appeals ────────────────────────────────────────────────
      if (method === "GET" && path === "/api/admin/appeals") {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;
        const status = url.searchParams.get("status");
        const where = status && status !== "all" ? "WHERE status = ?" : "";
        const r = await env.DB.prepare(`SELECT * FROM appeals ${where} ORDER BY created_at DESC LIMIT 200`).bind(...(status && status !== "all" ? [status] : [])).all();
        return json(rows(r), 200, origin);
      }

      if (method === "PATCH" && path.startsWith("/api/admin/appeal/")) {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;
        const id = path.split("/").pop();
        const body = (await request.json()) as { status?: string; adminReply?: string; action?: string };
        if (!id || !body.status || !["open", "resolved", "dismissed"].includes(body.status)) return err("invalid status", 400, origin);
        await env.DB.prepare("UPDATE appeals SET status = ?, admin_reply = ?, action = ?, resolved_at = ?, updated_at = ? WHERE id = ?")
          .bind(body.status, body.adminReply || null, body.action || null, new Date().toISOString(), new Date().toISOString(), id).run();
        if (body.action === "unban") {
          await env.DB.prepare("UPDATE profiles SET moderation_status = 'clear', updated_at = ? WHERE uid = (SELECT uid FROM appeals WHERE id = ?)").bind(new Date().toISOString(), id).run();
        }
        return json({ ok: true }, 200, origin);
      }

      if (method === "PATCH" && path.startsWith("/api/admin/user/")) {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;
        const uid = path.split("/").pop();
        const body = (await request.json()) as { moderationStatus?: string; verified?: string };
        const updates: string[] = [];
        const vals: unknown[] = [];
        if (body.moderationStatus && ["clear", "warned", "banned"].includes(body.moderationStatus)) {
          updates.push("moderation_status = ?"); vals.push(body.moderationStatus);
        }
        if (body.verified && ["unverified", "pending", "verified", "rejected"].includes(body.verified)) {
          updates.push("verified = ?"); vals.push(body.verified);
        }
        if (!uid || updates.length === 0) return err("no valid updates", 400, origin);
        updates.push("updated_at = ?"); vals.push(new Date().toISOString());
        await env.DB.prepare(`UPDATE profiles SET ${updates.join(", ")} WHERE uid = ?`).bind(...vals, uid).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Admin: feedback ───────────────────────────────────────────────
      if (method === "GET" && path === "/api/admin/feedback") {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;
        const status = url.searchParams.get("status");
        const where = status && status !== "all" ? "WHERE status = ?" : "";
        const r = await env.DB.prepare(`SELECT * FROM feedback ${where} ORDER BY created_at DESC LIMIT 200`).bind(...(status && status !== "all" ? [status] : [])).all();
        return json(rows(r), 200, origin);
      }

      if (method === "PATCH" && path.startsWith("/api/admin/feedback/")) {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;
        const id = path.split("/").pop();
        const body = (await request.json()) as { status?: string; adminReply?: string };
        if (!id || !body.status || !["open", "replied", "dismissed"].includes(body.status)) return err("invalid status", 400, origin);
        await env.DB.prepare("UPDATE feedback SET status = ?, admin_reply = ?, updated_at = ? WHERE id = ?")
          .bind(body.status, body.adminReply || null, new Date().toISOString(), id).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Internal: fulfill premium activation ─────────────────────────
      if (method === "POST" && path === "/api/internal/user/premium") {
        if (!requireInternal(request, env)) return err("Unauthorized internal request", 401, origin);
        const body = (await request.json()) as {
          uid?: string;
          planTier?: string;
          expiresAt?: string;
          likesRemaining?: number;
          superLikesRemaining?: number;
          addSuperLikes?: number;
          addCompliments?: number;
          superLikesReset?: string;
          boostActive?: boolean;
          boostExpiresAt?: string;
        };
        if (!body.uid) return err("uid required", 400, origin);

        // Defaults for backward compatibility with billing webhook
        const now = new Date();
        if (body.planTier && body.expiresAt === undefined) {
          const d = new Date(now);
          d.setDate(d.getDate() + 30);
          body.expiresAt = d.toISOString();
        }
        if (body.planTier && body.likesRemaining === undefined) {
          body.likesRemaining = 99999;
        }

        const updates: string[] = ["updated_at = ?"];
        const vals: unknown[] = [now.toISOString()];

        if (body.planTier) { updates.push("plan_tier = ?"); vals.push(body.planTier); }
        if (body.expiresAt !== undefined) {
          updates.push("premium_expires_at = ?"); vals.push(body.expiresAt);
          updates.push("premium_status = ?"); vals.push(body.expiresAt ? "active" : "inactive");
        }
        if (body.likesRemaining !== undefined) { updates.push("likes_remaining = ?"); vals.push(body.likesRemaining); }
        if (body.superLikesRemaining !== undefined) { updates.push("super_likes_remaining = ?"); vals.push(body.superLikesRemaining); }
        if (body.addSuperLikes !== undefined) { updates.push("super_likes_remaining = COALESCE(super_likes_remaining, 0) + ?"); vals.push(body.addSuperLikes); }
        if (body.addCompliments !== undefined) { updates.push("compliments_remaining = COALESCE(compliments_remaining, 0) + ?"); vals.push(body.addCompliments); }
        if (body.superLikesReset !== undefined) { updates.push("super_likes_reset = ?"); vals.push(body.superLikesReset); }
        if (body.boostActive !== undefined) { updates.push("boost_active = ?"); vals.push(body.boostActive ? 1 : 0); }
        if (body.boostExpiresAt !== undefined) { updates.push("boost_expires_at = ?"); vals.push(body.boostExpiresAt); }

        vals.push(body.uid);
        await env.DB.prepare(`UPDATE profiles SET ${updates.join(", ")} WHERE uid = ?`).bind(...vals).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Internal: record payment order for admin dashboard ───────────
      if (method === "POST" && path === "/api/internal/payment") {
        if (!requireInternal(request, env)) return err("Unauthorized internal request", 401, origin);
        const body = (await request.json()) as {
          id?: string;
          uid?: string;
          orderId?: string;
          rzpPaymentId?: string;
          amount?: number;
          currency?: string;
          planId?: string;
          planName?: string;
          status?: string;
        };
        if (!body.uid || !body.amount) return err("uid and amount required", 400, origin);
        const paymentId = body.id || `${body.orderId || "ord"}_${Date.now()}`;
        const now = new Date().toISOString();
        await env.DB.prepare(
`INSERT INTO payments (id, uid, order_id, rzp_payment_id, amount, currency, plan_id, plan_name, status, created_at, paid_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              rzp_payment_id = excluded.rzp_payment_id, amount = excluded.amount, currency = excluded.currency,
              status = excluded.status, paid_at = excluded.paid_at`
        ).bind(
          paymentId,
          body.uid,
          body.orderId || null,
          body.rzpPaymentId || null,
          body.amount,
          body.currency || "INR",
          body.planId || null,
          body.planName || null,
          body.status || "captured",
          now,
          body.status === "captured" ? now : null
        ).run();
        return json({ ok: true }, 200, origin);
      }


      // ── Internal: match-access (used by chat worker) ─────────────────
      // Checks whether a given uid is a participant of matchId.
      if (method === "GET" && path === "/api/internal/match-access") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const matchId = url.searchParams.get("matchId") || "";
        const uid = url.searchParams.get("uid") || "";
        if (!matchId || !uid) return json({ allowed: false }, 200, origin);
        try {
          const row = await env.DB.prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
          if (!row) return json({ allowed: false }, 200, origin);
          const users: string[] = JSON.parse(row.users || "[]");
          const allowed = users.includes(uid);
          return json({ allowed }, 200, origin);
        } catch {
          return json({ allowed: false }, 200, origin);
        }
      }

      // ── Internal: plan-tier (used by chat worker) ────────────────────
      // Returns the subscription tier for a uid.
      if (method === "GET" && path.startsWith("/api/internal/plan-tier/")) {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const uid = decodeURIComponent(path.replace("/api/internal/plan-tier/", ""));
        if (!uid) return json({ tier: "free" }, 200, origin);
        try {
          const row = await env.DB.prepare("SELECT plan_tier, premium_status FROM profiles WHERE uid = ?").bind(uid).first<{ plan_tier: string | null; premium_status: string | null }>();
          const tier = (row?.premium_status === "active" && row?.plan_tier && row.plan_tier !== "free") ? row.plan_tier : "free";
          return json({ tier }, 200, origin);
        } catch {
          return json({ tier: "free" }, 200, origin);
        }
      }

      // ── Internal: touch-match (used by chat worker) ──────────────────
      // Updates last_message_at + marks unread for the target user.
      if (method === "POST" && path === "/api/internal/touch-match") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        try {
          const body = await request.json() as { matchId?: string; targetUid?: string };
          const matchId = body.matchId || "";
          const targetUid = body.targetUid || "";
          if (!matchId) return json({ ok: false }, 200, origin);
          const now = new Date().toISOString();
          await env.DB.prepare("UPDATE matches SET last_message_at = ? WHERE id = ?").bind(now, matchId).run();
          if (targetUid) {
            // Add targetUid to unread_by if not already present
            const row = await env.DB.prepare("SELECT unread_by FROM matches WHERE id = ?").bind(matchId).first<{ unread_by: string | null }>();
            const unreadBy: string[] = JSON.parse(row?.unread_by || "[]");
            if (!unreadBy.includes(targetUid)) {
              unreadBy.push(targetUid);
              await env.DB.prepare("UPDATE matches SET unread_by = ? WHERE id = ?").bind(JSON.stringify(unreadBy), matchId).run();
            }
          }
          return json({ ok: true }, 200, origin);
        } catch {
          return json({ ok: false }, 200, origin);
        }
      }

      // ── Health ────────────────────────────────────────────────────────
      if (method === "GET" && path === "/api/health") {
        return json({ ok: true, timestamp: new Date().toISOString() }, 200, origin);
      }

      return err("Not found", 404, origin);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const stack = e instanceof Error ? (e.stack || "") : "";
      console.error(`[worker error] ${method} ${path} - ${msg}\n${stack}`);
      return err("Internal error", 500, origin);
    }
  },

  // Cron every 2 minutes (see wrangler.toml [triggers]): kick expired captcha
  // holds, enforce night-mode locks via an indexed epoch scan, and prune
  // high-volume telemetry. Batched + indexed so it stays O(log n) at
  // millions of groups. Each sweep is isolated — one failure never blocks
  // the others.
  async scheduled(event: ScheduledEvent, env: Env): Promise<void> {
    const results = await Promise.allSettled([
      sweepExpiredCaptchas(env),
      enforceNightLocks(env),
      pruneTelemetry(env),
    ]);
    for (const r of results) {
      if (r.status === "rejected") console.error("[cron] sweep failed:", r.reason);
    }
  },
};

// ── Telegram API for cron (honors 429 retry_after) ─────────────────────────
async function botApiCall(env: Env, method: string, payload: Record<string, unknown>, attempts = 2): Promise<boolean> {
  if (!env.TELEGRAM_BOT_TOKEN) return false;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) return true;
      const body = (await res.json().catch(() => null)) as { parameters?: { retry_after?: number } } | null;
      const wait = Number(body?.parameters?.retry_after || 0);
      if (res.status === 429 && wait > 0 && i < attempts - 1) {
        // Bounded wait — cron runs every 2 min and retries leftovers.
        await new Promise((r) => setTimeout(r, Math.min(wait, 10) * 1000));
        continue;
      }
      return false;
    } catch {
      if (i >= attempts - 1) return false;
    }
  }
  return false;
}

// Atomic per-group counter increment (single UPSERT, no read-modify-write).
async function bumpGroupStats(env: Env, chatId: string, inc: Record<string, number>): Promise<void> {
  const keys = ["joins", "leaves", "messages", "commands", "spam_blocked", "flood_mutes", "captchas_passed", "captchas_kicked", "warns", "bans"];
  const values = keys.map((k) => Math.max(0, Math.min(100000, Math.floor(Number(inc[k]) || 0))));
  if (!values.some((v) => v > 0)) return;
  const cols = ["chat_id", ...keys, "updated_at"].join(", ");
  const params = ["?1", ...keys.map((_, i) => `?${i + 2}`), `?${keys.length + 2}`].join(", ");
  const updates = keys.map((k) => `${k} = ${k} + excluded.${k}`).join(", ");
  await env.DB.prepare(
    `INSERT INTO telegram_group_stats (${cols}) VALUES (${params}) ON CONFLICT(chat_id) DO UPDATE SET ${updates}, updated_at = excluded.updated_at`
  ).bind(chatId, ...values, Math.floor(Date.now() / 1000)).run();
}

// ── Night-mode schedule math (UTC minutes-of-day) ──────────────────────────
function parseHhmm(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((s || "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}

function nightInWindow(start: string, end: string, nowMin: number): boolean {
  const s = parseHhmm(start);
  const e = parseHhmm(end);
  if (s === null || e === null || s === e) return false;
  return s < e ? nowMin >= s && nowMin < e : nowMin >= s || nowMin < e;
}

// Unix epoch of the next lock/unlock boundary; 0 when night mode is off.
function nightFlipEpoch(start: string, end: string, now: Date): number {
  const s = parseHhmm(start);
  const e = parseHhmm(end);
  if (s === null || e === null || s === e) return 0;
  const nowMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  const flipMin = nightInWindow(start, end, nowMin) ? e : s;
  const at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), Math.floor(flipMin / 60), flipMin % 60, 0));
  if (at.getTime() <= now.getTime()) at.setUTCDate(at.getUTCDate() + 1);
  return Math.floor(at.getTime() / 1000);
}

// Captcha sweep: keyset batches until quota or no rows left. Rows are
// deleted in one DB batch first, then Telegram kicks run with bounded
// concurrency and 429-aware retries. Stats + modlog are written in batches.
async function sweepExpiredCaptchas(env: Env): Promise<void> {
  const BATCH = 50;
  const MAX_ROWS = 400; // per run — keeps cron CPU well under limits
  let processed = 0;
  while (processed < MAX_ROWS) {
    const expired = rows(await env.DB.prepare(
      "SELECT chat_id, user_id, msg_id FROM telegram_captcha WHERE expires_at <= datetime('now') ORDER BY expires_at LIMIT ?"
    ).bind(BATCH).all<{ chat_id: string; user_id: string; msg_id: number | null }>());
    if (!expired.length) break;
    await env.DB.batch(expired.map((r) =>
      env.DB.prepare("DELETE FROM telegram_captcha WHERE chat_id = ? AND user_id = ?").bind(r.chat_id, r.user_id)
    ));
    const perGroup = new Map<string, number>();
    await Promise.all(expired.map(async (row) => {
      // Kick (ban + instant unban) so they can rejoin and try again.
      await botApiCall(env, "banChatMember", { chat_id: row.chat_id, user_id: Number(row.user_id) });
      await botApiCall(env, "unbanChatMember", { chat_id: row.chat_id, user_id: Number(row.user_id), only_if_banned: true });
      if (row.msg_id) await botApiCall(env, "deleteMessage", { chat_id: row.chat_id, message_id: row.msg_id });
      perGroup.set(row.chat_id, (perGroup.get(row.chat_id) || 0) + 1);
    }));
    await env.DB.batch(expired.map((r) =>
      env.DB.prepare("INSERT INTO telegram_modlog (chat_id, action, target_uid, detail) VALUES (?, 'captcha_kick', ?, 'verification timeout')")
        .bind(r.chat_id, r.user_id)
    ));
    for (const [chatId, count] of perGroup) {
      await bumpGroupStats(env, chatId, { captchas_kicked: count }).catch(() => {});
    }
    processed += expired.length;
    if (expired.length < BATCH) break;
  }
}

// Night mode: every row carries the epoch of its next flip, so cron only
// scans groups that are actually due (partial index, O(log n)). Each row
// applies the lock/unlock and recomputes its next flip. NOTE: the engine
// stores nightStart/nightEnd at the top level of settings — the old sweep
// read settings.night.start/end and therefore never fired (fixed here).
async function enforceNightLocks(env: Env): Promise<void> {
  const now = new Date();
  const nowEpoch = Math.floor(now.getTime() / 1000);
  const nowMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  const due = rows(await env.DB.prepare(
    "SELECT chat_id, settings FROM telegram_groups WHERE night_next_flip IS NOT NULL AND night_next_flip <= ? ORDER BY night_next_flip LIMIT 100"
  ).bind(nowEpoch).all<{ chat_id: string; settings: string }>());
  if (!due.length) return;
  const stmts: Parameters<Env["DB"]["batch"]>[0] = [];
  for (const g of due) {
    let settings: Record<string, unknown> = {};
    try { settings = JSON.parse(g.settings) as Record<string, unknown>; } catch { /* treat as empty */ }
    const start = String(settings.nightStart || "");
    const end = String(settings.nightEnd || "");
    const nextFlip = nightFlipEpoch(start, end, now);
    if (!nextFlip) {
      stmts.push(env.DB.prepare("UPDATE telegram_groups SET night_next_flip = NULL WHERE chat_id = ?").bind(g.chat_id));
      continue;
    }
    const inWindow = nightInWindow(start, end, nowMin);
    const locked = Boolean((settings.night as { locked?: boolean } | undefined)?.locked);
    if (inWindow !== locked) {
      await botApiCall(env, "setChatPermissions", {
        chat_id: g.chat_id,
        permissions: inWindow
          ? { can_send_messages: false, can_send_media_messages: false, can_send_other_messages: false, can_add_web_page_previews: false }
          : { can_send_messages: true, can_send_media_messages: true, can_send_other_messages: true, can_add_web_page_previews: true },
      });
      // The state flips even if Telegram rejected the call — a chat without
      // bot rights would otherwise stay "due" and re-run every 2 minutes.
      stmts.push(env.DB.prepare("INSERT INTO telegram_modlog (chat_id, action, detail) VALUES (?, ?, 'auto')")
        .bind(g.chat_id, inWindow ? "night_lock" : "night_unlock"));
    }
    const merged = { ...settings, night: { ...((settings.night as Record<string, unknown>) || {}), start, end, locked: inWindow } };
    stmts.push(env.DB.prepare("UPDATE telegram_groups SET settings = ?, night_next_flip = ?, updated_at = ? WHERE chat_id = ?")
      .bind(JSON.stringify(merged).slice(0, 20000), nextFlip, now.toISOString(), g.chat_id));
  }
  if (stmts.length) await env.DB.batch(stmts);
}

// Prune unbounded telemetry so storage + indexed scans stay flat at scale.
async function pruneTelemetry(env: Env): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM telegram_update_dedupe WHERE created_at < ?").bind(now - 2 * 86400),
    env.DB.prepare("DELETE FROM telegram_group_joins WHERE joined_at < ?").bind(now - 7 * 86400),
    env.DB.prepare("DELETE FROM telegram_modlog WHERE id IN (SELECT id FROM telegram_modlog WHERE created_at < datetime('now', '-90 days') LIMIT 500)"),
    env.DB.prepare("DELETE FROM telegram_flood WHERE hits = '[]'"),
  ]);
}
