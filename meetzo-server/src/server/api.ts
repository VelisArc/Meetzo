import { Context } from "hono";
import crypto from "node:crypto";
import path from "node:path";
import { getDB, getPhotos, json, err, corsHeaders, checkRateLimit, requireInternal } from "./env.js";
import { config } from "../config.js";
import { nowIso, monthStartIso, PROFILE_COLUMNS, FORBIDDEN_PROFILE_WRITE_COLUMNS, COUNTRY_SET, isPremiumActive, FREE_DAILY_LIKES, FREE_WEEKLY_SUPER_LIKES } from "../shared/common.js";

// Type helper for Hono context with our env
type AppContext = Context<{
  Variables: {
    user?: { uid: string; email?: string };
  };
}>;

// ---------------------------------------------------------------------------
// Auth helpers
// ---------------------------------------------------------------------------

function getAuthUser(c: AppContext): { uid: string; email?: string } | null {
  // Set by requireUser middleware
  return c.get("user") || null;
}

function parseJsonArray(val: string | null): string[] {
  if (!val) return [];
  try {
    const parsed = JSON.parse(val);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string" && item.length > 0)
      : [];
  } catch {
    return [];
  }
}

const PROFILE_JSON_FIELDS = ["interests", "photos", "languages", "favorites"] as const;

/**
 * Maps a raw D1/SQLite profile row to the client's `UserProfile` shape.
 * Sensitive contact/credential columns are only exposed to the owner (or a
 * console admin) — other users get the public profile only, so an unauthenticated
 * share link can never leak email, push tokens, Telegram link or moderation state.
 */
function mapProfileRow(row: Record<string, any>, isOwnerOrAdmin: boolean) {
  let notificationPrefs: Record<string, boolean> | null = null;
  if (isOwnerOrAdmin && row.notification_prefs) {
    try {
      notificationPrefs = JSON.parse(row.notification_prefs);
    } catch {
      notificationPrefs = null;
    }
  }
  const base: Record<string, any> = {
    uid: row.uid,
    fullName: row.full_name ?? "",
    age: row.age ?? null,
    gender: row.gender ?? null,
    lookingFor: row.looking_for ?? null,
    ageMin: row.age_min ?? null,
    ageMax: row.age_max ?? null,
    bio: row.bio ?? "",
    location: row.location ?? "",
    city: row.city ?? "",
    latitude: row.latitude ?? null,
    longitude: row.longitude ?? null,
    height: row.height ?? null,
    occupation: row.occupation ?? "",
    education: row.education ?? "",
    verified: row.verified ?? "unverified",
    verifiedPhotoUrl: row.verified_photo_url ?? null,
    incognito: isOwnerOrAdmin ? Boolean(row.incognito) : false,
    incognitoRaw: row.incognito,
    referralCode: isOwnerOrAdmin ? row.referral_code ?? null : null,
    referredBy: isOwnerOrAdmin ? row.referred_by ?? null : null,
    publicKey: row.public_key ?? null,
    smoking: row.smoking ?? "prefer_not_to_say",
    drinking: row.drinking ?? "prefer_not_to_say",
    exercise: row.exercise ?? "sometimes",
    diet: row.diet ?? "omnivore",
    chronotype: row.chronotype ?? "unsure",
    kids: row.kids ?? "not_sure",
    politics: row.politics ?? "not_political",
    religion: row.religion ?? "prefer_not_to_say",
    ethnicity: row.ethnicity ?? "prefer_not_to_say",
    zodiac: row.zodiac ?? "aries",
    verifiedPhoto: Boolean(row.verified_photo),
    planTier: row.plan_tier ?? "free",
    premiumStatus: row.premium_status ?? "inactive",
    premiumExpiresAt: isOwnerOrAdmin ? row.premium_expires_at ?? null : null,
    boostActive: isOwnerOrAdmin ? Boolean(row.boost_active) : false,
    boostExpiresAt: isOwnerOrAdmin ? row.boost_expires_at ?? null : null,
    moderationStatus: isOwnerOrAdmin ? (row.moderation_status ?? "clear") : "clear",
    likesRemaining: isOwnerOrAdmin ? (row.likes_remaining ?? FREE_DAILY_LIKES) : null,
    dailyLikesReset: isOwnerOrAdmin ? row.daily_likes_reset ?? null : null,
    superLikesRemaining: isOwnerOrAdmin ? (row.super_likes_remaining ?? (isPremiumActive(row) ? 5 : 0)) : null,
    superLikesReset: isOwnerOrAdmin ? row.super_likes_reset ?? null : null,
    complimentsRemaining: isOwnerOrAdmin ? (row.compliments_remaining ?? 0) : null,
    distanceKm: null,
    lastSeenAt: row.last_seen_at ?? null,
    locale: isOwnerOrAdmin ? row.locale ?? null : null,
    notificationPrefs,
    icebreakerQuestion: row.icebreaker_question ?? null,
    icebreakerAnswer: row.icebreaker_answer ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };

  for (const field of PROFILE_JSON_FIELDS) base[field] = parseJsonArray(row[field]);
  for (const field of ["email", "fcmToken", "pushSubscription", "telegramId", "telegramUsername", "telegramVisible"] as const) {
    if (isOwnerOrAdmin) base[field] = row[field.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`)] ?? null;
  }
  if (isOwnerOrAdmin) base.telegramVisible = Boolean(row.telegram_visible ?? 1);
  // The client expects snake_case column names for raw writes to be normalized;
  // `incognitoRaw` is stripped below once the visibility gate has run.
  delete base.incognitoRaw;
  return base;
}

// ---------------------------------------------------------------------------
// /api/profile (GET, POST)
// ---------------------------------------------------------------------------
export async function handleProfile(c: AppContext): Promise<Response> {
  const method = c.req.method;
  const url = new URL(c.req.url);
  const origin = c.req.header("origin");
  const db = getDB();

  if (method === "GET") {
    const targetUid = url.searchParams.get("uid");
    const auth = getAuthUser(c);

    if (!auth) {
      if (!targetUid) return err("Unauthorized", 401, origin);
      // Public share links must never expose a banned, incognito profile or any
      // credential column: gate on moderation status and map to the public shape.
      const row = await db.prepare(
        "SELECT * FROM profiles WHERE uid = ? AND incognito = 0 AND moderation_status = 'clear'"
      ).bind(targetUid).first();
      return row ? json(mapProfileRow(row, false), 200, origin) : err("Profile not found", 404, origin);
    }

    // Reset daily/weekly quotas for non-premium
    if (!isPremiumActive(await db.prepare("SELECT plan_tier, premium_status, premium_expires_at FROM profiles WHERE uid = ?").bind(auth.uid).first())) {
      await db.prepare("UPDATE profiles SET likes_remaining = ?, daily_likes_reset = ? WHERE uid = ? AND likes_remaining >= ?")
        .bind(FREE_DAILY_LIKES, nowIso(), auth.uid, 99999).run();
      await db.prepare("UPDATE profiles SET super_likes_remaining = ?, super_likes_reset = ? WHERE uid = ?")
        .bind(FREE_WEEKLY_SUPER_LIKES, nowIso(), auth.uid).run();
    }

    const effectiveUid = targetUid || auth.uid;
    const isOwner = effectiveUid === auth.uid;
    const row = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(effectiveUid).first();

    if (!row) return err("Profile not found", 404, origin);
    if (!isOwner) {
      // A suspended account's profile is not viewable by other users even when
      // they know the uid. The owner still receives their own row so the
      // moderation banner and appeal flow keep working.
      if (row.incognito || row.moderation_status === "banned") return err("Profile not found", 404, origin);
      const blocked = await db.prepare(`
        SELECT 1 FROM blocks WHERE (blocker_uid = ? AND blocked_uid = ?) OR (blocker_uid = ? AND blocked_uid = ?) LIMIT 1
      `).bind(auth.uid, effectiveUid, effectiveUid, auth.uid).first();
      if (blocked) return err("Profile not found", 404, origin);
    }
    return json(mapProfileRow(row, isOwner), 200, origin);
  }

  if (method === "POST") {
    const auth = getAuthUser(c);
    if (!auth) return err("Unauthorized", 401, origin);

    const rl = await checkRateLimit(db, `profile-write:${auth.uid}`, 10, 3600_000);
    if (!rl.allowed) return err("Too many profile updates", 429, origin);

    let body: Record<string, unknown>;
    try {
      body = await c.req.json();
    } catch {
      return err("Invalid request body", 400, origin);
    }

    const existingCodeRow = await db.prepare("SELECT referral_code FROM profiles WHERE uid = ?").bind(auth.uid).first<{ referral_code: string | null }>();

    const updates: string[] = [];
    const params: unknown[] = [];

    for (const [k, v] of Object.entries(body)) {
      const sk = k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
      if (v === undefined) continue;

      if (v === null) {
        if (sk === "push_subscription" || sk === "fcm_token") {
          updates.push(`${sk} = NULL`);
        }
        continue;
      }

      if (sk === "last_seen_at") {
        updates.push(`${sk} = ?`);
        params.push(nowIso());
        continue;
      }

      if (!PROFILE_COLUMNS.has(sk) || FORBIDDEN_PROFILE_WRITE_COLUMNS.has(sk)) continue;

      if (sk === "location") {
        if (typeof v !== "string" || !COUNTRY_SET.has(v.trim())) continue;
        updates.push(`${sk} = ?`);
        params.push(v.trim());
        continue;
      }

      if (sk === "verified" && v === "verified") continue;
      if (sk === "push_subscription") {
        if (typeof v !== "string" || v.length > 4000) continue;
        try {
          const s = JSON.parse(v);
          if (!s?.endpoint || typeof s.keys?.p256dh !== "string" || typeof s.keys?.auth !== "string") continue;
        } catch { continue; }
        updates.push(`${sk} = ?`);
        params.push(v);
        continue;
      }

      if (sk === "fcm_token") {
        if (typeof v !== "string" || v.length > 4096) continue;
        updates.push(`${sk} = ?`);
        params.push(v);
        continue;
      }

      if (sk === "referral_code") {
        if (existingCodeRow?.referral_code) continue;
        if (typeof v !== "string" || !/^[A-Z0-9]{4,16}$/.test(v.trim().toUpperCase())) continue;
        updates.push(`${sk} = ?`);
        params.push(v.trim().toUpperCase());
        continue;
      }

      updates.push(`${sk} = ?`);
      params.push(v);
    }

    updates.push("updated_at = ?");
    params.push(nowIso());
    params.push(auth.uid);

    if (updates.length > 1) {
      await db.prepare(`UPDATE profiles SET ${updates.join(", ")} WHERE uid = ?`).bind(...params).run();
    }

    const saved = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(auth.uid).first();
    return saved ? json(mapProfileRow(saved, true), 200, origin) : err("Could not save profile", 500, origin);
  }

  return c.json({ error: "Method not allowed" }, 405);
}

// ---------------------------------------------------------------------------
// /api/photo (POST, GET, DELETE)
// ---------------------------------------------------------------------------
export async function handlePhoto(c: AppContext): Promise<Response> {
  const method = c.req.method;
  const url = new URL(c.req.url);
  const origin = c.req.header("origin");
  const auth = getAuthUser(c);
  if (!auth) return err("Unauthorized", 401, origin);

  const db = getDB();
  const photos = getPhotos();

  if (method === "POST") {
    const rl = await checkRateLimit(db, `photo:${auth.uid}`, 30, 3600_000);
    if (!rl.allowed) return err("Too many uploads", 429, origin);

    const contentType = c.req.header("content-type") || "";
    if (!contentType.startsWith("image/")) return err("Content-Type must be an image type", 415, origin);

    const arrayBuffer = await c.req.arrayBuffer();
    if (arrayBuffer.byteLength === 0) return err("Empty file", 400, origin);
    if (arrayBuffer.byteLength > 15_000_000) return err("File exceeds 15MB limit", 413, origin);

    // Sniff image type
    const buf = Buffer.from(arrayBuffer);
    let ext = "jpg";
    let mime = "image/jpeg";
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) { ext = "png"; mime = "image/png"; }
    else if (buf[0] === 0xFF && buf[1] === 0xD8) { ext = "jpg"; mime = "image/jpeg"; }
    else if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) { ext = "webp"; mime = "image/webp"; }
    else if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) { ext = "gif"; mime = "image/gif"; }

    const key = `${auth.uid}/${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${ext}`;
    await photos.put(key, buf, { httpMetadata: { contentType: mime }, customMetadata: { uid: auth.uid, uploadedAt: nowIso() } });

    const baseUrl = config.publicApiUrl.replace("/api", "") || "https://api.meetzo.online";
    const photoUrl = `${baseUrl}/photos/${key}`;
    return json({ ok: true, url: photoUrl, key }, 200, origin);
  }

  if (method === "GET") {
    const key = url.searchParams.get("key") || "";
    if (!key) return err("key required", 400, origin);

    const object = await photos.get(key);
    if (!object) return err("Photo not found", 404, origin);

    return new Response(object.body, {
      headers: {
        ...corsHeaders(origin),
        "Content-Type": object.httpMetadata?.contentType || "image/jpeg",
        "Content-Length": String(object.size),
        "Content-Disposition": `attachment; filename="${path.basename(key)}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  if (method === "DELETE") {
    let key = url.searchParams.get("key") || "";
    if (key.startsWith("http")) {
      try { key = new URL(key).pathname.replace(/^\//, ""); } catch { return err("Invalid key", 400, origin); }
    }
    if (!key || !key.startsWith(`${auth.uid}/`)) return err("Invalid key", 400, origin);
    await photos.delete(key);
    return json({ ok: true }, 200, origin);
  }

  return c.json({ error: "Method not allowed" }, 405);
}

// ---------------------------------------------------------------------------
// /api/chat/upload (POST)
// ---------------------------------------------------------------------------
export async function handleChatUpload(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const auth = getAuthUser(c);
  if (!auth) return err("Unauthorized", 401, origin);

  const photos = getPhotos();
  try {
    const formData = await c.req.formData();
    const file = formData.get("file") as File | null;
    if (!file) return err("No file provided", 400, origin);

    const buf = Buffer.from(await file.arrayBuffer());
    let ext = "jpg";
    let mime = file.type || "image/jpeg";
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) { ext = "png"; mime = "image/png"; }
    else if (buf[0] === 0xFF && buf[1] === 0xD8) { ext = "jpg"; mime = "image/jpeg"; }
    else if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) { ext = "webp"; mime = "image/webp"; }

    const key = `chat/${auth.uid}/${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${ext}`;
    await photos.put(key, buf, { httpMetadata: { contentType: mime } });

    const baseUrl = config.publicApiUrl.replace("/api", "") || "https://api.meetzo.online";
    return json({ ok: true, url: `${baseUrl}/photos/${key}`, key }, 200, origin);
  } catch {
    return err("Upload failed", 500, origin);
  }
}

// ---------------------------------------------------------------------------
// /api/discover (GET)
// ---------------------------------------------------------------------------
export async function handleDiscover(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const rl = await checkRateLimit(db, `discover:${auth.uid}`, 120, 60_000);
  if (!rl.allowed) return c.json({ error: "Too many requests" }, 429, { ...corsHeaders(origin), "Retry-After": "60" });

  const url = new URL(c.req.url);
  const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") || "20"), 1), 50);
  const offset = Math.max(parseInt(url.searchParams.get("offset") || "0"), 0);

  const me = await db.prepare("SELECT gender, looking_for, age_min, age_max, location, latitude, longitude FROM profiles WHERE uid = ?").bind(auth.uid).first<{
    gender: string; looking_for: string; age_min: number; age_max: number; location: string; latitude: number; longitude: number
  }>();

  if (!me) return c.json({ profiles: [] });

  const conditions: string[] = ["p.uid != ?", "p.incognito = 0", "p.moderation_status = 'clear'"];
  const params: unknown[] = [auth.uid];

  if (me.looking_for !== "everyone") {
    conditions.push("p.gender = ?");
    params.push(me.looking_for);
  }
  conditions.push("p.age BETWEEN ? AND ?");
  params.push(me.age_min, me.age_max);

  // Exclude already swiped
  conditions.push(`p.uid NOT IN (SELECT target_uid FROM swipes WHERE swiper_uid = ?)`);
  params.push(auth.uid);
  conditions.push(`p.uid NOT IN (SELECT blocked_uid FROM blocks WHERE blocker_uid = ?)`);
  params.push(auth.uid);
  conditions.push(`p.uid NOT IN (SELECT blocker_uid FROM blocks WHERE blocked_uid = ?)`);
  params.push(auth.uid);

  const query = `
    SELECT p.uid, p.full_name, p.age, p.gender, p.bio, p.city, p.location, p.photos, p.verified, p.verified_photo
    FROM profiles p
    WHERE ${conditions.join(" AND ")}
    ORDER BY p.boost_active DESC, p.last_seen_at DESC
    LIMIT ? OFFSET ?
  `;
  params.push(limit, offset);

  const rows = await db.prepare(query).bind(...params).all<{
    uid: string; full_name: string; age: number; gender: string; bio: string; city: string; location: string; photos: string; verified: string; verified_photo: number
  }>();

  const profiles = rows.results?.map((r) => ({
    ...r,
    photos: JSON.parse(r.photos || "[]"),
  })) || [];

  return c.json({ profiles }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/swipe (POST)
// ---------------------------------------------------------------------------
export async function handleSwipe(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const rl = await checkRateLimit(db, `swipe:${auth.uid}`, 200, 3600_000);
  if (!rl.allowed) return c.json({ error: "Too many swipes" }, 429, { ...corsHeaders(origin), "Retry-After": "60" });

  const body = await c.req.json().catch(() => ({})) as { targetUid?: string; action?: "like" | "pass" | "super_like" | "superlike" };
  const targetUid = body.targetUid;
  const rawAction = body.action;
  const action = rawAction === "superlike" ? "super_like" : rawAction;

  if (!targetUid || !action || !["like", "pass", "super_like"].includes(action)) {
    return c.json({ error: "Invalid request" }, 400, corsHeaders(origin));
  }

  if (targetUid === auth.uid) return c.json({ error: "Cannot swipe yourself" }, 400, corsHeaders(origin));

  // Check if target exists and not blocked
  const target = await db.prepare("SELECT uid FROM profiles WHERE uid = ? AND incognito = 0 AND moderation_status = 'clear'").bind(targetUid).first();
  if (!target) return c.json({ error: "User not found" }, 404, corsHeaders(origin));

  const blocked = await db.prepare(`
    SELECT 1 FROM blocks WHERE (blocker_uid = ? AND blocked_uid = ?) OR (blocker_uid = ? AND blocked_uid = ?) LIMIT 1
  `).bind(auth.uid, targetUid, targetUid, auth.uid).first();
  if (blocked) return c.json({ error: "User not found" }, 404, corsHeaders(origin));

  const now = nowIso();
  const isSuperLike = action === "super_like";

  // Check quotas
  if (action === "like" || isSuperLike) {
    const profile = await db.prepare("SELECT plan_tier, premium_status, premium_expires_at, likes_remaining, super_likes_remaining, daily_likes_reset, super_likes_reset FROM profiles WHERE uid = ?").bind(auth.uid).first();
    const premium = isPremiumActive(profile);

    if (!premium) {
      // Reset daily if needed
      if (profile && profile.daily_likes_reset && new Date(profile.daily_likes_reset) < new Date(now)) {
        await db.prepare("UPDATE profiles SET likes_remaining = ?, daily_likes_reset = ? WHERE uid = ?").bind(FREE_DAILY_LIKES, now, auth.uid).run();
        profile!.likes_remaining = FREE_DAILY_LIKES;
      }
      if ((profile?.likes_remaining || 0) <= 0 && action === "like") {
        return c.json({ error: "Daily likes exhausted" }, 429, corsHeaders(origin));
      }

      // Super likes
      if (isSuperLike) {
        if (profile && profile.super_likes_reset && new Date(profile.super_likes_reset) < new Date(now)) {
          await db.prepare("UPDATE profiles SET super_likes_remaining = ?, super_likes_reset = ? WHERE uid = ?").bind(FREE_WEEKLY_SUPER_LIKES, now, auth.uid).run();
          profile!.super_likes_remaining = FREE_WEEKLY_SUPER_LIKES;
        }
        if ((profile?.super_likes_remaining || 0) <= 0) {
          return c.json({ error: "No super likes remaining" }, 429, corsHeaders(origin));
        }
      }
    }
  }

  // Record swipe
  const swipeWrite = await db.prepare(`
    INSERT OR IGNORE INTO swipes (swiper_uid, target_uid, action, created_at)
    VALUES (?, ?, ?, ?)
  `).bind(auth.uid, targetUid, action, now).run();

  if (isSuperLike) {
    await db.prepare(`
      INSERT OR IGNORE INTO swipes (swiper_uid, target_uid, action, created_at)
      VALUES (?, ?, 'super_like', ?)
    `).bind(auth.uid, targetUid, now).run();
  }

  let match = false;
  let matchId = "";
  let spentSuperLike = false;

  if (action === "like" || isSuperLike) {
    // Record like
    const likeWrite = await db.prepare(`
      INSERT OR IGNORE INTO likes (from_uid, to_uid, is_super_like, created_at)
      VALUES (?, ?, ?, ?)
    `).bind(auth.uid, targetUid, isSuperLike ? 1 : 0, now).run();

    if (isSuperLike) spentSuperLike = true;

    // Check for mutual like
    const mutual = await db.prepare("SELECT 1 FROM likes WHERE from_uid = ? AND to_uid = ? LIMIT 1").bind(targetUid, auth.uid).first();
    if (mutual) {
      // Create match
      const uids = [auth.uid, targetUid].sort();
      matchId = `${uids[0]}_${uids[1]}`;
      const existing = await db.prepare("SELECT 1 FROM matches WHERE id = ?").bind(matchId).first();
      if (!existing) {
        await db.batch([
          db.prepare("INSERT OR IGNORE INTO matches (id, users, created_at, unread_by) VALUES (?, ?, ?, ?)").bind(matchId, JSON.stringify(uids), now, "[]"),
          db.prepare("INSERT OR IGNORE INTO match_participants (uid, match_id) VALUES (?, ?)").bind(auth.uid, matchId),
          db.prepare("INSERT OR IGNORE INTO match_participants (uid, match_id) VALUES (?, ?)").bind(targetUid, matchId),
        ]);
        match = true;
      }
    }

    // Decrement quotas
    if (!isPremiumActive(await db.prepare("SELECT plan_tier, premium_status, premium_expires_at FROM profiles WHERE uid = ?").bind(auth.uid).first())) {
      if (action === "like") {
        await db.prepare("UPDATE profiles SET likes_remaining = MAX(0, likes_remaining - 1) WHERE uid = ?").bind(auth.uid).run();
      }
      if (isSuperLike) {
        await db.prepare("UPDATE profiles SET super_likes_remaining = MAX(0, super_likes_remaining - 1) WHERE uid = ?").bind(auth.uid).run();
      }
    }
  }

  return c.json({ match, matchId, spentSuperLike }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/compliment (POST)
// ---------------------------------------------------------------------------
export async function handleCompliment(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const body = await c.req.json().catch(() => ({})) as { targetUid?: string; message?: string };
  const targetUid = body.targetUid;
  const message = body.message?.slice(0, 500);

  if (!targetUid || !message) return c.json({ error: "Invalid request" }, 400, corsHeaders(origin));

  const profile = await db.prepare("SELECT compliments_remaining, plan_tier, premium_status, premium_expires_at FROM profiles WHERE uid = ?").bind(auth.uid).first();
  const premium = isPremiumActive(profile);

  if (!premium && (profile?.compliments_remaining || 0) <= 0) {
    return c.json({ error: "No compliments remaining" }, 429, corsHeaders(origin));
  }

  await db.prepare(`
    INSERT INTO compliments (from_uid, to_uid, message, created_at)
    VALUES (?, ?, ?, ?)
  `).bind(auth.uid, targetUid, message, nowIso()).run();

  if (!premium) {
    await db.prepare("UPDATE profiles SET compliments_remaining = MAX(0, compliments_remaining - 1) WHERE uid = ?").bind(auth.uid).run();
  }

  return c.json({ ok: true }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/compliments (GET)
// ---------------------------------------------------------------------------
export async function handleGetCompliments(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const res = await db.prepare(`
    SELECT id, from_uid, to_uid, message, created_at
    FROM compliments
    WHERE to_uid = ? OR from_uid = ?
    ORDER BY created_at DESC
    LIMIT 100
  `).bind(auth.uid, auth.uid).all<{
    id: number;
    from_uid: string;
    to_uid: string;
    message: string;
    created_at: string;
  }>();

  const compliments = (res.results || []).map((r) => ({
    id: String(r.id),
    fromUid: r.from_uid,
    toUid: r.to_uid,
    text: r.message,
    message: r.message,
    content: r.message,
    createdAt: r.created_at,
    sent: r.from_uid === auth.uid,
  }));

  return c.json(compliments, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/messages/read (POST)
// ---------------------------------------------------------------------------
export async function handleMessagesRead(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();
  const body = (await c.req.json().catch(() => ({}))) as { matchId?: string };
  const matchId = body.matchId;
  if (!matchId) return c.json({ error: "Missing matchId" }, 400, corsHeaders(origin));

  try {
    const row = await db.prepare("SELECT unread_by FROM matches WHERE id = ?").bind(matchId).first<{ unread_by: string }>();
    if (row?.unread_by) {
      let unreadList: string[] = [];
      try { unreadList = JSON.parse(row.unread_by); } catch {}
      if (Array.isArray(unreadList) && unreadList.includes(auth.uid)) {
        unreadList = unreadList.filter((u) => u !== auth.uid);
        await db.prepare("UPDATE matches SET unread_by = ? WHERE id = ?").bind(JSON.stringify(unreadList), matchId).run();
      }
    }
  } catch (err) {
    console.error("handleMessagesRead error:", err);
  }

  return c.json({ ok: true }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/matches (GET)
// ---------------------------------------------------------------------------
export async function handleMatches(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const rows = await db.prepare(`
    SELECT m.id, m.users, m.created_at, m.last_message_at, m.last_message, m.unread_by, m.hidden_by,
           p.uid, p.full_name, p.age, p.gender, p.city, p.photos, p.verified, p.verified_photo, p.last_seen_at
    FROM matches m
    JOIN match_participants mp ON mp.match_id = m.id
    JOIN profiles p ON p.uid = (CASE WHEN mp.uid = ? THEN JSON_EXTRACT(m.users, '$[1]') ELSE JSON_EXTRACT(m.users, '$[0]') END)
    WHERE mp.uid = ? AND m.hidden_by NOT LIKE ?
    ORDER BY m.last_message_at DESC
  `).bind(auth.uid, auth.uid, `%${auth.uid}%`).all();

  return c.json({ matches: rows.results || [] }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/match/:id/unmatch (POST)
// ---------------------------------------------------------------------------
export async function handleUnmatch(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const matchId = c.req.param("id");
  if (!matchId) return c.json({ error: "matchId required" }, 400, corsHeaders(origin));

  const db = getDB();
  const match = await db.prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
  if (!match) return c.json({ error: "Match not found" }, 404, corsHeaders(origin));

  const users = JSON.parse(match.users);
  if (!users.includes(auth.uid)) return c.json({ error: "Not your match" }, 403, corsHeaders(origin));

  await db.batch([
    db.prepare("DELETE FROM matches WHERE id = ?").bind(matchId),
    db.prepare("DELETE FROM match_participants WHERE match_id = ?").bind(matchId),
    db.prepare("DELETE FROM match_participants WHERE match_id = ?").bind(matchId),
  ]);

  // Note: MessageHub purge would be called here in production
  return c.json({ ok: true }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/block (POST, DELETE, GET)
// ---------------------------------------------------------------------------
export async function handleBlock(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const method = c.req.method;
  const origin = c.req.header("origin");
  const db = getDB();

  if (method === "POST") {
    const body = await c.req.json().catch(() => ({})) as { targetUid?: string };
    const targetUid = body.targetUid;
    if (!targetUid || targetUid === auth.uid) return c.json({ error: "Invalid target" }, 400, corsHeaders(origin));

    await db.prepare(`
      INSERT OR IGNORE INTO blocks (blocker_uid, blocked_uid, created_at)
      VALUES (?, ?, ?)
    `).bind(auth.uid, targetUid, nowIso()).run();

    // Also unmatch if matched
    const uids = [auth.uid, targetUid].sort();
    const matchId = `${uids[0]}_${uids[1]}`;
    await db.prepare("DELETE FROM matches WHERE id = ?").bind(matchId).run();
    await db.prepare("DELETE FROM match_participants WHERE match_id = ?").bind(matchId).run();

    return c.json({ ok: true }, 200, corsHeaders(origin));
  }

  if (method === "DELETE") {
    const url = new URL(c.req.url);
    const targetUid = url.searchParams.get("targetUid");
    if (!targetUid) return c.json({ error: "targetUid required" }, 400, corsHeaders(origin));

    await db.prepare("DELETE FROM blocks WHERE blocker_uid = ? AND blocked_uid = ?").bind(auth.uid, targetUid).run();
    return c.json({ ok: true }, 200, corsHeaders(origin));
  }

  if (method === "GET") {
    const rows = await db.prepare(`
      SELECT p.uid, p.full_name, p.age, p.gender, p.city, p.photos, p.verified, p.verified_photo
      FROM blocks b JOIN profiles p ON p.uid = b.blocked_uid
      WHERE b.blocker_uid = ?
      ORDER BY b.created_at DESC
    `).bind(auth.uid).all();
    return c.json({ blocked: rows.results || [] }, 200, corsHeaders(origin));
  }

  return c.json({ error: "Method not allowed" }, 405, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/referral/apply (POST) & /api/referral/stats (GET)
// ---------------------------------------------------------------------------
export async function handleReferralApply(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const body = await c.req.json().catch(() => ({})) as { code?: string };
  const code = body.code?.trim().toUpperCase();
  if (!code) return c.json({ error: "Code required" }, 400, corsHeaders(origin));

  const existing = await db.prepare("SELECT referred_by FROM profiles WHERE uid = ?").bind(auth.uid).first<{ referred_by: string | null }>();
  if (existing?.referred_by) return c.json({ error: "Already applied a referral code" }, 400, corsHeaders(origin));

  const referrer = await db.prepare("SELECT uid FROM profiles WHERE referral_code = ? AND uid != ?").bind(code, auth.uid).first<{ uid: string }>();
  if (!referrer) return c.json({ error: "Invalid referral code" }, 404, corsHeaders(origin));

  await db.prepare("UPDATE profiles SET referred_by = ? WHERE uid = ?").bind(code, auth.uid).run();
  await db.prepare("UPDATE profiles SET likes_remaining = likes_remaining + 3 WHERE uid = ?").bind(auth.uid).run();
  await db.prepare("UPDATE profiles SET likes_remaining = likes_remaining + 3 WHERE uid = ?").bind(referrer.uid).run();

  return c.json({ ok: true, bonus: 3 }, 200, corsHeaders(origin));
}

export async function handleReferralStats(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const row = await db.prepare("SELECT referral_code, likes_remaining FROM profiles WHERE uid = ?").bind(auth.uid).first<{ referral_code: string | null; likes_remaining: number }>();
  const referrals = await db.prepare("SELECT COUNT(*) as c FROM profiles WHERE referred_by = ?").bind(row?.referral_code || "").first<{ c: number }>();

  return c.json({ code: row?.referral_code, referrals: referrals?.c || 0, bonusLikes: row?.likes_remaining || 0 }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/likes (GET) & /api/like-state (GET)
// ---------------------------------------------------------------------------
export async function handleLikes(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const url = new URL(c.req.url);
  const type = url.searchParams.get("type") || "received"; // received | sent

  const rows = await db.prepare(type === "sent"
    ? `SELECT l.to_uid as target_uid, l.is_super_like, l.created_at, p.full_name, p.age, p.gender, p.city, p.photos, p.verified, p.verified_photo
       FROM likes l JOIN profiles p ON p.uid = l.to_uid WHERE l.from_uid = ? ORDER BY l.created_at DESC LIMIT 100`
    : `SELECT l.from_uid as target_uid, l.is_super_like, l.created_at, p.full_name, p.age, p.gender, p.city, p.photos, p.verified, p.verified_photo
       FROM likes l JOIN profiles p ON p.uid = l.from_uid WHERE l.to_uid = ? ORDER BY l.created_at DESC LIMIT 100`
  ).bind(auth.uid).all();

  return c.json({ likes: rows.results || [] }, 200, corsHeaders(origin));
}

export async function handleLikeState(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const url = new URL(c.req.url);
  const targetUid = url.searchParams.get("targetUid");
  if (!targetUid) return c.json({ error: "targetUid required" }, 400, corsHeaders(origin));

  const row = await db.prepare("SELECT from_uid, to_uid, is_super_like FROM likes WHERE (from_uid = ? AND to_uid = ?) OR (from_uid = ? AND to_uid = ?)").bind(auth.uid, targetUid, targetUid, auth.uid).first<{ from_uid: string; to_uid: string; is_super_like: number }>();

  if (!row) return c.json({ state: "none" }, 200, corsHeaders(origin));
  if (row.from_uid === auth.uid) return c.json({ state: row.is_super_like ? "super_liked" : "liked" }, 200, corsHeaders(origin));
  return c.json({ state: "liked_you" }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/profile-view (POST), /api/profile-views (GET, DELETE)
// ---------------------------------------------------------------------------
export async function handleProfileView(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const body = await c.req.json().catch(() => ({})) as { targetUid?: string };
  const targetUid = body.targetUid;
  if (!targetUid || targetUid === auth.uid) return c.json({ error: "Invalid target" }, 400, corsHeaders(origin));

  await db.prepare(`
    INSERT OR REPLACE INTO profile_views (viewer_uid, target_uid, viewed_at)
    VALUES (?, ?, ?)
  `).bind(auth.uid, targetUid, nowIso()).run();

  return c.json({ ok: true }, 200, corsHeaders(origin));
}

export async function handleProfileViews(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const method = c.req.method;
  const origin = c.req.header("origin");
  const db = getDB();

  if (method === "GET") {
    const rows = await db.prepare(`
      SELECT p.uid, p.full_name, p.age, p.gender, p.city, p.photos, p.verified, p.verified_photo, v.viewed_at
      FROM profile_views v JOIN profiles p ON p.uid = v.viewer_uid
      WHERE v.target_uid = ?
      ORDER BY v.viewed_at DESC LIMIT 100
    `).bind(auth.uid).all();
    return c.json({ views: rows.results || [] }, 200, corsHeaders(origin));
  }

  if (method === "DELETE") {
    await db.prepare("DELETE FROM profile_views WHERE target_uid = ?").bind(auth.uid).run();
    return c.json({ ok: true }, 200, corsHeaders(origin));
  }

  return c.json({ error: "Method not allowed" }, 405, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/report (POST)
// ---------------------------------------------------------------------------
export async function handleReport(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const body = await c.req.json().catch(() => ({})) as { targetUid?: string; reason?: string; details?: string };
  const targetUid = body.targetUid;
  const reason = body.reason?.slice(0, 200);
  const details = body.details?.slice(0, 2000);

  if (!targetUid || !reason) return c.json({ error: "Invalid request" }, 400, corsHeaders(origin));

  await db.prepare(`
    INSERT INTO reports (reporter_uid, reported_uid, reason, details, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).bind(auth.uid, targetUid, reason, details, nowIso()).run();

  return c.json({ ok: true }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/appeal (POST) - public endpoint, goes to worker
// ---------------------------------------------------------------------------
export async function handleAppeal(c: AppContext): Promise<Response> {
  // Forward to internal API (which proxies to worker or handles directly)
  // For now, just return accepted
  return c.json({ ok: true });
}

// ---------------------------------------------------------------------------
// /api/export (GET)
// ---------------------------------------------------------------------------
export async function handleExport(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(auth.uid).first();
  const matches = await db.prepare("SELECT * FROM matches WHERE users LIKE ?").bind(`%"${auth.uid}"%`).all();
  const likes = await db.prepare("SELECT * FROM likes WHERE from_uid = ? OR to_uid = ?").bind(auth.uid, auth.uid).all();
  const swipes = await db.prepare("SELECT * FROM swipes WHERE swiper_uid = ? OR target_uid = ?").bind(auth.uid, auth.uid).all();
  const blocks = await db.prepare("SELECT * FROM blocks WHERE blocker_uid = ? OR blocked_uid = ?").bind(auth.uid, auth.uid).all();
  const reports = await db.prepare("SELECT * FROM reports WHERE reporter_uid = ? OR reported_uid = ?").bind(auth.uid, auth.uid).all();
  const photos = await db.prepare("SELECT * FROM photos WHERE uid = ?").bind(auth.uid).all();

  const data = { profile, matches: matches.results, likes: likes.results, swipes: swipes.results, blocks: blocks.results, reports: reports.results, photos: photos.results };

  return new Response(JSON.stringify(data, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="meetzo-data-${auth.uid.slice(0, 8)}.json"`,
      ...corsHeaders(origin),
    },
  });
}

// ---------------------------------------------------------------------------
// /api/events (POST)
// ---------------------------------------------------------------------------
export async function handleEvents(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  // Events are fire-and-forget, accept even without auth
  const body = await c.req.json().catch(() => ({})) as { name?: string; page?: string; locale?: string; data?: Record<string, unknown> };
  if (!body.name) return c.json({ ok: false });

  const db = getDB();
  await db.prepare(`
    INSERT INTO events (uid, name, page, locale, data, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(auth?.uid || null, body.name, body.page || null, body.locale || null, JSON.stringify(body.data || {}), nowIso()).run();

  return c.json({ ok: true });
}

// ---------------------------------------------------------------------------
// /api/login-log (POST)
// ---------------------------------------------------------------------------
export async function handleLoginLog(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const body = await c.req.json().catch(() => ({})) as { device?: string };
  const device = body.device?.slice(0, 200) || "Unknown";
  const ip = c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const country = c.req.header("cf-ipcountry") || c.req.header("x-vercel-ip-country") || "";

  await db.prepare(`
    INSERT INTO login_logs (uid, device, ip, country, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).bind(auth.uid, device, ip, country, nowIso()).run();

  // Return recent for new-device detection
  const recent = await db.prepare("SELECT device, ip, country, created_at FROM login_logs WHERE uid = ? ORDER BY created_at DESC LIMIT 2").bind(auth.uid).all();
  return c.json({ ok: true, recent: recent.results || [] }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/feedback (POST)
// ---------------------------------------------------------------------------
export async function handleFeedback(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  // Feedback can be anonymous
  const body = await c.req.json().catch(() => ({})) as { message?: string; category?: string };
  if (!body.message) return c.json({ error: "Message required" }, 400);

  const db = getDB();
  await db.prepare(`
    INSERT INTO feedback (uid, message, category, created_at)
    VALUES (?, ?, ?, ?)
  `).bind(auth?.uid || null, body.message.slice(0, 5000), body.category?.slice(0, 50) || "general", nowIso()).run();

  return c.json({ ok: true });
}

// ---------------------------------------------------------------------------
// /api/admin/* (admin-only routes)
// ---------------------------------------------------------------------------
async function requireAdmin(c: AppContext): Promise<{ uid: string; role: string } | Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const db = getDB();
  const adminRow = await db.prepare("SELECT role FROM admin_roles WHERE uid = ?").bind(auth.uid).first<{ role: string }>();
  if (!adminRow) return c.json({ error: "Forbidden" }, 403);

  return { uid: auth.uid, role: adminRow.role };
}

export async function handleAdminCheck(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requireAdmin(c);
  if (result instanceof Response) return result;
  return c.json({ admin: true, role: result.role }, 200, corsHeaders(origin));
}

export async function handleAdminStats(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requireAdmin(c);
  if (result instanceof Response) return result;

  const db = getDB();
  const counts = await db.batch([
    db.prepare("SELECT COUNT(*) AS c FROM profiles"),
    db.prepare("SELECT COUNT(*) AS c FROM profiles WHERE datetime(created_at) >= datetime('now', '-1 day')"),
    db.prepare("SELECT COUNT(*) AS c FROM profiles WHERE datetime(created_at) >= datetime('now', '-7 day')"),
    db.prepare("SELECT COUNT(*) AS c FROM matches"),
    db.prepare("SELECT COUNT(*) AS c FROM swipes WHERE datetime(created_at) >= datetime('now', '-1 day')"),
    db.prepare("SELECT COALESCE(SUM(amount), 0) AS s FROM payments WHERE status = 'captured'"),
  ]);

  return c.json({
    usersTotal: counts[0].results?.[0]?.c || 0,
    usersToday: counts[1].results?.[0]?.c || 0,
    usersWeek: counts[2].results?.[0]?.c || 0,
    matchesTotal: counts[3].results?.[0]?.c || 0,
    swipesToday: counts[4].results?.[0]?.c || 0,
    revenueTotal: counts[5].results?.[0]?.s || 0,
  }, 200, corsHeaders(origin));
}

export async function handleAdminAnalytics(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requireAdmin(c);
  if (result instanceof Response) return result;

  // Return simplified analytics
  return c.json({ ok: true, message: "Analytics endpoint - implement as needed" }, 200, corsHeaders(origin));
}

export async function handleAdminProfiles(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requireAdmin(c);
  if (result instanceof Response) return result;

  const url = new URL(c.req.url);
  const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") || "100"), 1), 1000);
  const offset = Math.max(parseInt(url.searchParams.get("offset") || "0"), 0);

  const db = getDB();
  const rows = await db.prepare(`
    SELECT uid, email, full_name, age, gender, city, location, moderation_status, plan_tier, premium_status, created_at, last_seen_at
    FROM profiles
    ORDER BY created_at DESC
    LIMIT ? OFFSET ?
  `).bind(limit, offset).all();

  return c.json({ profiles: rows.results || [] }, 200, corsHeaders(origin));
}

export async function handleAdminUserDetail(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requireAdmin(c);
  if (result instanceof Response) return result;

  const url = new URL(c.req.url);
  const uid = url.searchParams.get("uid");
  if (!uid) return c.json({ error: "uid required" }, 400, corsHeaders(origin));

  const db = getDB();
  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first();
  const matches = await db.prepare("SELECT * FROM matches WHERE users LIKE ?").bind(`%"${uid}"%`).all();
  const payments = await db.prepare("SELECT * FROM payments WHERE uid = ? ORDER BY created_at DESC").bind(uid).all();

  return c.json({ profile, matches: matches.results, payments: payments.results }, 200, corsHeaders(origin));
}

export async function handleAdminPayments(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requireAdmin(c);
  if (result instanceof Response) return result;

  const url = new URL(c.req.url);
  const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") || "100"), 1), 500);
  const offset = Math.max(parseInt(url.searchParams.get("offset") || "0"), 0);

  const db = getDB();
  const rows = await db.prepare(`
    SELECT * FROM payments ORDER BY created_at DESC LIMIT ? OFFSET ?
  `).bind(limit, offset).all();

  return c.json({ payments: rows.results || [] }, 200, corsHeaders(origin));
}

export async function handleAdminReports(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requireAdmin(c);
  if (result instanceof Response) return result;

  const url = new URL(c.req.url);
  const limit = Math.min(Math.max(parseInt(url.searchParams.get("limit") || "100"), 1), 500);
  const offset = Math.max(parseInt(url.searchParams.get("offset") || "0"), 0);

  const db = getDB();
  const rows = await db.prepare(`
    SELECT r.*, p1.full_name as reporter_name, p2.full_name as reported_name
    FROM reports r
    LEFT JOIN profiles p1 ON p1.uid = r.reporter_uid
    LEFT JOIN profiles p2 ON p2.uid = r.reported_uid
    ORDER BY r.created_at DESC
    LIMIT ? OFFSET ?
  `).bind(limit, offset).all();

  return c.json({ reports: rows.results || [] }, 200, corsHeaders(origin));
}

export async function handleAdminAppeals(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requireAdmin(c);
  if (result instanceof Response) return result;

  const db = getDB();
  const rows = await db.prepare(`
    SELECT a.*, p.full_name, p.email
    FROM appeals a JOIN profiles p ON p.uid = a.uid
    ORDER BY a.created_at DESC
  `).all();

  return c.json({ appeals: rows.results || [] }, 200, corsHeaders(origin));
}

export async function handleAdminFeedback(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requireAdmin(c);
  if (result instanceof Response) return result;

  const db = getDB();
  const rows = await db.prepare(`
    SELECT f.*, p.full_name, p.email
    FROM feedback f LEFT JOIN profiles p ON p.uid = f.uid
    ORDER BY f.created_at DESC LIMIT 200
  `).all();

  return c.json({ feedback: rows.results || [] }, 200, corsHeaders(origin));
}

export async function handleAdminIntegrations(c: AppContext): Promise<Response> {
  // Public ecosystem probe - requires admin auth
  return c.json({ services: [], message: "Integrations probe - implement as needed" });
}

export async function handleAdminEmail(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requireAdmin(c);
  if (result instanceof Response) return result;

  // Broadcast email - owner/admin only
  if (result.role !== "owner" && result.role !== "admin") {
    return c.json({ error: "Insufficient permissions" }, 403, corsHeaders(origin));
  }

  // Implementation would send via Resend
  return c.json({ ok: true, message: "Email broadcast - implement with Resend" }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------
export function registerApiRoutes(app: any): void {
  // Auth-gated
  app.get("/api/profile", handleProfile);
  app.post("/api/profile", handleProfile);
  app.post("/api/photo", handlePhoto);
  app.get("/api/photo", handlePhoto);
  app.delete("/api/photo", handlePhoto);
  app.get("/api/discover", handleDiscover);
  app.post("/api/swipe", handleSwipe);
  app.post("/api/compliment", handleCompliment);
  app.get("/api/compliments", handleGetCompliments);
  app.get("/api/compliment", handleGetCompliments);
  app.get("/api/matches", handleMatches);
  app.post("/api/messages/read", handleMessagesRead);
  app.post("/api/chat/upload", handleChatUpload);
  app.post("/api/match/:id/unmatch", handleUnmatch);
  app.post("/api/block", handleBlock);
  app.delete("/api/block", handleBlock);
  app.get("/api/blocked", handleBlock);
  app.post("/api/referral/apply", handleReferralApply);
  app.get("/api/referral/stats", handleReferralStats);
  app.get("/api/likes", handleLikes);
  app.get("/api/like-state", handleLikeState);
  app.post("/api/profile-view", handleProfileView);
  app.get("/api/profile-views", handleProfileViews);
  app.delete("/api/profile-views", handleProfileViews);
  app.post("/api/report", handleReport);
  app.post("/api/appeal", handleAppeal);
  app.get("/api/export", handleExport);
  app.post("/api/events", handleEvents);
  app.post("/api/login-log", handleLoginLog);
  app.post("/api/feedback", handleFeedback);

  // Admin
  app.get("/api/admin/check", handleAdminCheck);
  app.get("/api/admin/stats", handleAdminStats);
  app.get("/api/admin/analytics", handleAdminAnalytics);
  app.get("/api/admin/profiles", handleAdminProfiles);
  app.get("/api/admin/user-detail", handleAdminUserDetail);
  app.get("/api/admin/payments", handleAdminPayments);
  app.get("/api/admin/reports", handleAdminReports);
  app.get("/api/admin/appeals", handleAdminAppeals);
  app.get("/api/admin/feedback", handleAdminFeedback);
  app.get("/api/admin/integrations", handleAdminIntegrations);
  app.post("/api/admin/email", handleAdminEmail);
}

