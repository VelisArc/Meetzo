import { Context } from "hono";
import crypto from "node:crypto";
import { getDB, json, err, corsHeaders, requireInternal, checkRateLimit } from "./env.js";
import { deleteAccountMedia } from "./accountMedia.js";
import { accountRestricted, readSessionAccount } from "./accountAccess.js";
import { nowIso, PROFILE_COLUMNS, FORBIDDEN_PROFILE_WRITE_COLUMNS, COUNTRY_SET, isPremiumActive, FREE_DAILY_LIKES, FREE_WEEKLY_SUPER_LIKES, PROFILE_UNSET_CHOICE_COLUMNS, PROFILE_UNSET_CHOICE_VALUES } from "../shared/common.js";
import { dispatchOrQueuePushNotification } from "./pushDispatch.js";

interface OtpRecord {
  code_hash: string;
  expires_at: string;
  attempts: number;
}

/** JSON.parse that never throws — a corrupt-but-valid row degrades to `null`
 *  instead of a 500 that would lock one user out of the path forever. */
function safeJsonParse<T = unknown>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    console.warn("internal: dropping unparseable JSON column:", err instanceof Error ? err.message : err);
    return null;
  }
}

// Structured JSON logs so Workers/VM platform logs stay queryable.
function logJson(level: string, event: string, fields: Record<string, unknown> = {}): void {
  try {
    console.log(JSON.stringify({ level, event, ts: nowIso(), ...fields }));
  } catch { /* logging must never throw */ }
}

// ---------------------------------------------------------------------------
// /api/internal/rate-limit
// ---------------------------------------------------------------------------
export async function handleRateLimit(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const body = await c.req.json().catch(() => ({})) as { key?: string; max?: number; windowSeconds?: number };
  const key = String(body.key || "");
  const max = Math.max(1, Number(body.max || 10));
  const windowMs = Math.max(1, Number(body.windowSeconds || 60)) * 1000;

  if (!key || key.length > 256) return c.json({ error: "Invalid key" }, 400);

  const db = getDB();
  const result = await checkRateLimit(db, key, max, windowMs, false);
  return c.json(result);
}

// ---------------------------------------------------------------------------
// /api/internal/otp (POST, GET, DELETE, /attempts)
// ---------------------------------------------------------------------------
export async function handleOtpInternal(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const method = c.req.method;
  const db = getDB();
  const url = new URL(c.req.url);
  const email = url.searchParams.get("email") || "";

  // The attempts route must be tested before the generic POST branch below,
  // otherwise it is unreachable and failed bot logins never increment
  // `attempts` — which leaves the five-try lock on the 6-digit link code inert.
  if (method === "POST" && url.pathname.endsWith("/attempts")) {
    const body = email ? null : await c.req.json().catch(() => ({})) as { email?: string };
    const target = email || String(body?.email || "").trim().toLowerCase();
    if (!target) return c.json({ error: "email required" }, 400);
    const res = await db.prepare("UPDATE otps SET attempts = attempts + 1 WHERE email = ?").bind(target).run();
    return c.json({ ok: true, updated: (res as unknown as { meta?: { changes?: number } })?.meta?.changes ?? 0 });
  }

  if (method === "POST") {
    const body = await c.req.json().catch(() => ({})) as { email?: string; codeHash?: string; expiresAt?: string };
    const e = (body.email || "").trim().toLowerCase();
    if (!e) return c.json({ error: "email required" }, 400);
    await db.prepare(`
      INSERT INTO otps (email, code_hash, expires_at, attempts, purpose)
      VALUES (?, ?, ?, 0, 'login')
      ON CONFLICT(email) DO UPDATE SET
        code_hash = excluded.code_hash,
        expires_at = excluded.expires_at,
        attempts = 0,
        purpose = excluded.purpose
    `).bind(e, body.codeHash || "", body.expiresAt || "").run();
    return c.json({ ok: true });
  }

  if (method === "GET") {
    if (!email) return c.json({ found: false }, 400);
    const row = await db.prepare("SELECT code_hash, expires_at, attempts FROM otps WHERE email = ?").bind(email).first<OtpRecord>();
    if (!row || new Date(row.expires_at).getTime() < Date.now()) {
      if (row) await db.prepare("DELETE FROM otps WHERE email = ?").bind(email).run();
      return c.json({ found: false });
    }
    return c.json({ found: true, codeHash: row.code_hash, expiresAt: row.expires_at, attempts: row.attempts });
  }

  if (method === "DELETE") {
    if (!email) return c.json({ error: "email required" }, 400);
    await db.prepare("DELETE FROM otps WHERE email = ?").bind(email).run();
    return c.json({ ok: true });
  }

  return c.json({ error: "Method not allowed" }, 405);
}

// ---------------------------------------------------------------------------
// /api/internal/plan-tier/:uid
// ---------------------------------------------------------------------------
export async function handlePlanTierInternal(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const uid = c.req.param("uid");
  if (!uid) return c.json({ error: "uid required" }, 400);

  const db = getDB();
  const row = await db.prepare("SELECT plan_tier, premium_status, premium_expires_at FROM profiles WHERE uid = ?").bind(uid).first<{ plan_tier: string | null; premium_status: string | null; premium_expires_at: string | null }>();
  return c.json({ tier: isPremiumActive(row) ? row!.plan_tier : "free" });
}

// ---------------------------------------------------------------------------
// /api/internal/touch-match
// ---------------------------------------------------------------------------
export async function handleTouchMatch(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const body = await c.req.json().catch(() => ({})) as { matchId?: string; targetUid?: string; lastMessage?: string };
  const matchId = body.matchId;
  const targetUid = body.targetUid;
  const lastMessage = body.lastMessage || "";

  if (!matchId || !targetUid) return c.json({ error: "matchId and targetUid required" }, 400);

  const db = getDB();
  await db.prepare(`
    UPDATE matches
    SET last_message_at = ?, last_message = ?
    WHERE id = ?
  `).bind(nowIso(), lastMessage.slice(0, 500), matchId).run();

  // Unread bookkeeping: `/api/matches` exposes `unreadBy` and the clients render
  // their badges from it, but nothing ever added a uid, so every thread looked
  // read the moment the 60s poll replaced the optimistic local count.
  // `/api/messages/read` (and the socket's `messages_read`) clears it again.
  try {
    const matchRow = await db
      .prepare("SELECT unread_by, users FROM matches WHERE id = ?")
      .bind(matchId)
      .first<{ unread_by: string | null; users: string | null }>();
    if (matchRow) {
      const participants: string[] = (() => {
        try {
          const parsed = JSON.parse(matchRow.users || "[]");
          return Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === "string") : [];
        } catch {
          return [];
        }
      })();
      if (participants.includes(targetUid)) {
        const unread: string[] = (() => {
          try {
            const parsed = JSON.parse(matchRow.unread_by || "[]");
            return Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === "string") : [];
          } catch {
            return [];
          }
        })();
        if (!unread.includes(targetUid)) {
          unread.push(targetUid);
          await db.prepare("UPDATE matches SET unread_by = ? WHERE id = ?").bind(JSON.stringify(unread), matchId).run();
        }
      }
    }
  } catch {
    /* the badge is not worth failing the message touch */
  }

  return c.json({ ok: true });
}

/** Replaces only the stale E2EE placeholder; never changes unread state/time. */
export async function handleMigrateChatPreview(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);
  const body = await c.req.json().catch(() => ({})) as {
    matchId?: string; messageId?: string; messageAt?: string; lastMessage?: string;
  };
  const { matchId, messageId, messageAt } = body;
  const lastMessage = typeof body.lastMessage === "string" ? body.lastMessage.slice(0, 500) : "";
  if (!matchId || !messageId || !messageAt || !lastMessage || !Number.isFinite(Date.parse(messageAt))) {
    return c.json({ error: "Invalid legacy chat preview" }, 400);
  }
  await getDB().prepare(`
    UPDATE matches SET last_message = ?
    WHERE id = ? AND last_message_at = ?
      AND last_message IN ('🔒 Encrypted message', 'Encrypted message', 'Earlier message')
      AND EXISTS (
        SELECT 1 FROM messages
        WHERE messages.id = ? AND messages.match_id = ? AND messages.timestamp = ?
      )
  `).bind(lastMessage, matchId, messageAt, messageId, matchId, messageAt).run();
  return c.json({ ok: true });
}

// ---------------------------------------------------------------------------
// /api/internal/profile-name
// ---------------------------------------------------------------------------
export async function handleProfileName(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const url = new URL(c.req.url);
  const uid = url.searchParams.get("uid");
  if (!uid) return c.json({ error: "uid required" }, 400);

  const db = getDB();
  const row = await db.prepare("SELECT full_name FROM profiles WHERE uid = ?").bind(uid).first<{ full_name: string | null }>();
  return c.json({ fullName: row?.full_name || null, name: row?.full_name || null });
}

// ---------------------------------------------------------------------------
// /api/internal/push-subscription/:uid (GET, DELETE)
// ---------------------------------------------------------------------------
export async function handlePushSubscription(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const uid = c.req.param("uid");
  const method = c.req.method;
  const url = new URL(c.req.url);
  const kind = url.searchParams.get("kind");

  if (!uid) return c.json({ error: "uid required" }, 400);

  const db = getDB();

  if (method === "GET") {
    const row = await db.prepare("SELECT push_subscription, fcm_token, notification_prefs, locale FROM profiles WHERE uid = ?").bind(uid).first<{ push_subscription: string | null; fcm_token: string | null; notification_prefs: string | null; locale: string | null }>();
    const devices = await db.prepare("SELECT id,kind,token FROM push_devices WHERE uid=? ORDER BY last_seen_at DESC")
      .bind(uid).all<{ id: string; kind: "web" | "fcm"; token: string }>();
    return c.json({
      pushSubscription: row?.push_subscription || null,
      fcmToken: row?.fcm_token || null,
      pushDevices: devices.results || [],
      notificationPrefs: safeJsonParse(row?.notification_prefs),
      locale: row?.locale || null,
    });
  }

  if (method === "DELETE") {
    const deviceId = url.searchParams.get("deviceId");
    if (deviceId) {
      await db.prepare("DELETE FROM push_devices WHERE uid=? AND id=?").bind(uid, deviceId).run();
    } else if (kind === "fcm") {
      await db.prepare("UPDATE profiles SET fcm_token = NULL WHERE uid = ?").bind(uid).run();
    } else {
      await db.prepare("UPDATE profiles SET push_subscription = NULL WHERE uid = ?").bind(uid).run();
    }
    return c.json({ ok: true });
  }

  return c.json({ error: "Method not allowed" }, 405);
}

// ---------------------------------------------------------------------------
// /api/internal/account-status
// ---------------------------------------------------------------------------
export async function handleAccountStatus(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const url = new URL(c.req.url);
  const uid = url.searchParams.get("uid");
  if (!uid) return c.json({ error: "uid required" }, 400);

  const row = readSessionAccount(uid);
  return c.json({ banned: Boolean(row && accountRestricted(row)) });
}

// ---------------------------------------------------------------------------
// /api/internal/match-access
// ---------------------------------------------------------------------------
export async function handleMatchAccess(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const url = new URL(c.req.url);
  const matchId = url.searchParams.get("matchId");
  const uid = url.searchParams.get("uid");
  const targetUid = url.searchParams.get("targetUid");
  const scope = url.searchParams.get("scope") === "call" ? "call" : "chat";

  if (!matchId || !uid) return c.json({ error: "matchId and uid required" }, 400);

  const db = getDB();
  const match = await db.prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
  if (match) {
    const users = safeJsonParse<string[]>(match.users);
    if (!Array.isArray(users)) return c.json({ allowed: false });
    const allowed = users.includes(uid) && (!targetUid || users.includes(targetUid));
    return c.json({ allowed, users: allowed ? users : [] });
  }

  // Speed-date call IDs are short-lived capabilities scoped to exactly one
  // active round. They are intentionally valid only for WebRTC signaling;
  // chat, history, profile access and messages still require a normal match.
  if (scope !== "call" || !matchId.startsWith("speedcall_")) return c.json({ allowed: false });
  const round = await db.prepare(`SELECT r.uid_a,r.uid_b FROM speed_date_rounds r
    JOIN speed_date_sessions s ON s.id=r.session_id
    WHERE r.call_match_id=? AND s.status='active' AND r.starts_at<=? AND r.ends_at>? AND r.status IN ('scheduled','active')
      AND EXISTS (SELECT 1 FROM speed_date_participants p WHERE p.session_id=r.session_id AND p.uid=r.uid_a AND p.status='joined')
      AND EXISTS (SELECT 1 FROM speed_date_participants p WHERE p.session_id=r.session_id AND p.uid=r.uid_b AND p.status='joined')
      AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_uid=r.uid_a AND b.blocked_uid=r.uid_b) OR (b.blocker_uid=r.uid_b AND b.blocked_uid=r.uid_a))
    LIMIT 1`).bind(matchId, new Date().toISOString(), new Date().toISOString()).first<{ uid_a: string; uid_b: string }>();
  if (!round) return c.json({ allowed: false });
  const users = [round.uid_a, round.uid_b];
  const allowed = users.includes(uid) && (!targetUid || users.includes(targetUid));
  return c.json({ allowed, users: allowed ? users : [] });
}

// ---------------------------------------------------------------------------
// /api/internal/match-partners
// ---------------------------------------------------------------------------
export async function handleMatchPartners(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const url = new URL(c.req.url);
  const uid = url.searchParams.get("uid");
  if (!uid) return c.json({ partners: [] });

  const db = getDB();
  // match_participants is normalized membership — one (uid, match_id) row per
  // participant — so the partner comes from a self-join on match_id. The old
  // query treated it as a (u1, u2) pair table, which failed with
  // "no such column: u1" and silently returned an empty partner list: presence
  // updates never reached anyone on the WebSocket side.
  const rows = await db.prepare(`
    SELECT DISTINCT other.uid AS partner
    FROM match_participants me
    JOIN match_participants other ON other.match_id = me.match_id
    WHERE me.uid = ? AND other.uid != ?
  `).bind(uid, uid).all<{ partner: string }>();

  return c.json({ partners: rows.results?.map((r) => r.partner).filter(Boolean) || [] });
}

// ---------------------------------------------------------------------------
// /api/internal/block-check
// ---------------------------------------------------------------------------
export async function handleBlockCheck(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const url = new URL(c.req.url);
  const a = url.searchParams.get("a");
  const b = url.searchParams.get("b");
  if (!a || !b) return c.json({ error: "a and b required" }, 400);

  const db = getDB();
  const blocked = await db.prepare(`
    SELECT 1 FROM blocks WHERE (blocker_uid = ? AND blocked_uid = ?) OR (blocker_uid = ? AND blocked_uid = ?) LIMIT 1
  `).bind(a, b, b, a).first();

  return c.json({ blocked: !!blocked });
}

// ---------------------------------------------------------------------------
// /api/internal/notify-chat
// ---------------------------------------------------------------------------
export async function handleNotifyChat(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const url = new URL(c.req.url);
  const uid = url.searchParams.get("uid");
  const sender = url.searchParams.get("sender");

  if (!uid) return c.json({ error: "uid required" }, 400);

  const db = getDB();
  const row = await db.prepare("SELECT telegram_id, telegram_username, telegram_visible FROM profiles WHERE uid = ?").bind(uid).first<{ telegram_id: string | null; telegram_username: string | null; telegram_visible: number | null }>();

  if (!row?.telegram_id) return c.json({ ok: true, chatId: null });

  return c.json({
    ok: true,
    chatId: Number(row.telegram_id),
    senderName: sender ? "Someone" : null,
  });
}

// ---------------------------------------------------------------------------
// /api/internal/telegram-profile
// ---------------------------------------------------------------------------
export async function handleTelegramProfile(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const url = new URL(c.req.url);
  const uid = url.searchParams.get("uid");
  const telegramId = url.searchParams.get("telegramId");
  if (!uid && !telegramId) return c.json({ error: "uid or telegramId required" }, 400);

  const db = getDB();
  // The bot resolves a Meetzo account from its Telegram id, the app resolves the
  // same record by uid; both must work or the login step silently dead-ends.
  const row = await db.prepare(
    `SELECT uid, full_name, age, gender, looking_for, age_min, age_max, bio, location, city,
            latitude, longitude, interests, languages, favorites, height, smoking, drinking,
            exercise, diet, kids, politics, religion, ethnicity, zodiac, chronotype, incognito,
            occupation, education, verified, referral_code, photos, plan_tier, premium_status,
            telegram_id, telegram_username, telegram_visible
       FROM profiles WHERE ${uid ? "uid = ?" : "telegram_id = ?"}`
  ).bind(uid || telegramId).first<Record<string, any>>();

  if (!row) return c.json({ ok: false, found: false, profile: null });

  const asArray = (v: unknown): string[] => {
    try {
      const parsed = typeof v === "string" ? JSON.parse(v) : v;
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const profile = {
    uid: row.uid,
    fullName: row.full_name ?? "",
    age: row.age ?? null,
    gender: row.gender ?? null,
    lookingFor: row.looking_for ?? "",
    ageMin: row.age_min ?? null,
    ageMax: row.age_max ?? null,
    bio: row.bio ?? "",
    location: row.location ?? "",
    city: row.city ?? "",
    latitude: row.latitude ?? null,
    longitude: row.longitude ?? null,
    interests: asArray(row.interests),
    languages: asArray(row.languages),
    favorites: asArray(row.favorites),
    height: row.height ?? null,
    smoking: row.smoking ?? "",
    drinking: row.drinking ?? "",
    exercise: row.exercise ?? "",
    diet: row.diet ?? "",
    kids: row.kids ?? "",
    politics: row.politics ?? "",
    religion: row.religion ?? "",
    ethnicity: row.ethnicity ?? "",
    zodiac: row.zodiac ?? "",
    chronotype: row.chronotype ?? "",
    incognito: Number(row.incognito ?? 0) === 1,
    occupation: row.occupation ?? "",
    education: row.education ?? "",
    verified: row.verified ?? "unverified",
    referralCode: row.referral_code ?? null,
    photos: asArray(row.photos),
    planTier: row.plan_tier ?? "free",
    telegramId: row.telegram_id ?? null,
    telegramUsername: row.telegram_username ?? null,
    telegramVisible: Number(row.telegram_visible ?? 1) === 1,
  };

  // Flat keys are kept for callers that read the response shape from the API
  // route rather than the `profile` envelope.
  return c.json({ ok: true, found: true, profile, ...profile });
}

// ---------------------------------------------------------------------------
// /api/internal/telegram-contact
// ---------------------------------------------------------------------------
export async function handleTelegramContact(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const url = new URL(c.req.url);
  // The bot asks for one uid (its own match check already passed); the app can
  // pass both so the server verifies the mutual match itself.
  const targetUid = url.searchParams.get("targetUid") || url.searchParams.get("uid");
  const requesterUid = url.searchParams.get("requesterUid") || (url.searchParams.get("uid") !== targetUid ? url.searchParams.get("uid") : null);
  if (!targetUid) return c.json({ error: "uid required" }, 400);

  const db = getDB();

  if (requesterUid) {
    const uids = [requesterUid, targetUid].sort();
    const allowed = await db
      .prepare("SELECT 1 FROM matches WHERE id = ? LIMIT 1")
      .bind(`${uids[0]}_${uids[1]}`)
      .first();
    if (!allowed) return c.json({ ok: false, found: false, visible: false });
  }

  const row = await db.prepare("SELECT uid, full_name, telegram_id, telegram_username, telegram_visible FROM profiles WHERE uid = ?").bind(targetUid).first<{ uid: string; full_name: string; telegram_id: string | null; telegram_username: string | null; telegram_visible: number | null }>();

  if (!row?.telegram_id) return c.json({ ok: false, found: false, visible: false });

  const visible = Number(row.telegram_visible ?? 0) === 1;
  return c.json({
    ok: visible,
    found: visible,
    visible,
    telegramId: String(row.telegram_id),
    telegramUsername: row.telegram_username ?? null,
    displayName: row.full_name ?? null,
    // Legacy keys kept for the previous response shape.
    chatId: Number(row.telegram_id),
    username: row.telegram_username,
    link: row.telegram_username ? `https://t.me/${row.telegram_username}` : null,
  });
}

// ---------------------------------------------------------------------------
// /api/internal/telegram-unlink
// ---------------------------------------------------------------------------
export async function handleTelegramUnlink(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const body = await c.req.json().catch(() => ({})) as { telegramId?: string; exceptUid?: string };
  const telegramId = body.telegramId;
  const exceptUid = body.exceptUid;

  if (!telegramId) return c.json({ error: "telegramId required" }, 400);

  const db = getDB();
  if (exceptUid) {
    await db.prepare("UPDATE profiles SET telegram_id = NULL, telegram_username = NULL, telegram_visible = 0 WHERE telegram_id = ? AND uid != ?").bind(telegramId, exceptUid).run();
  } else {
    await db.prepare("UPDATE profiles SET telegram_id = NULL, telegram_username = NULL, telegram_visible = 0 WHERE telegram_id = ?").bind(telegramId).run();
  }
  await db.prepare("DELETE FROM telegram_state WHERE telegram_id = ?").bind(telegramId).run();
  await db.prepare("DELETE FROM telegram_group_joins WHERE user_id = ?").bind(telegramId).run();
  await db.prepare("DELETE FROM telegram_group_admins WHERE user_id = ?").bind(telegramId).run();

  return c.json({ ok: true });
}

// ---------------------------------------------------------------------------
// /api/internal/telegram-queue (POST) + /telegram-pending (GET)
// /api/internal/telegram-{queue,pending}/delivered (POST)
//
// telegram_messages (migration 0012) stores one row per offline in-bot chat
// message: the recipient is the one who has not opened the bot yet, and the
// row is removed once it has been delivered. The queue handlers used to read a
// (uid, payload) blob schema that has never existed in any migration, so every
// queue write threw and the bot's "chat while away" feature silently lost
// messages.
// ---------------------------------------------------------------------------
interface TelegramMessageRow {
  id: number;
  match_id: string;
  sender_uid: string;
  sender_name: string;
  sender_chat_id: number | null;
  message_id: number | null;
  text: string;
  has_photo: number;
  created_at: string;
}

/** Maps a stored row to the camelCase shape `telegramAccount.ts` consumes. */
function toQueuedChatMessage(row: TelegramMessageRow) {
  return {
    id: row.id,
    matchId: row.match_id,
    senderUid: row.sender_uid,
    senderName: row.sender_name,
    senderChatId: row.sender_chat_id,
    messageId: row.message_id,
    text: row.text,
    hasPhoto: row.has_photo === 1,
    createdAt: row.created_at,
  };
}

async function queueTelegramMessage(c: Context): Promise<Response> {
  const body = await c.req.json().catch(() => ({})) as {
    matchId?: string; senderUid?: string; senderName?: string; recipientUid?: string;
    senderChatId?: number; messageId?: number; text?: string; hasPhoto?: boolean;
  };

  const recipientUid = typeof body.recipientUid === "string" ? body.recipientUid.trim() : "";
  if (!recipientUid) return c.json({ error: "recipientUid required" }, 400);

  const text = typeof body.text === "string" ? body.text.slice(0, 4000) : "";
  const hasPhoto = Boolean(body.hasPhoto);
  if (!text.trim() && !hasPhoto) return c.json({ error: "text or photo required" }, 400);

  const senderChatId = Number.isFinite(Number(body.senderChatId)) ? Number(body.senderChatId) : null;
  const messageId = Number.isFinite(Number(body.messageId)) ? Number(body.messageId) : null;

  const row = await getDB()
    .prepare(`
      INSERT INTO telegram_messages
        (match_id, sender_uid, sender_name, recipient_uid, sender_chat_id, message_id, text, has_photo, delivered)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
    `)
    .bind(
      String(body.matchId || "").slice(0, 120),
      String(body.senderUid || "").slice(0, 120),
      String(body.senderName || "").slice(0, 200),
      recipientUid,
      senderChatId,
      messageId,
      text,
      hasPhoto ? 1 : 0,
    )
    .run();

  return c.json({ ok: true, id: Number(row.meta?.last_row_id ?? 0) });
}

async function getPendingTelegramMessages(c: Context): Promise<Response> {
  const uid = new URL(c.req.url).searchParams.get("uid");
  if (!uid) return c.json({ error: "uid required" }, 400);

  const rows = await getDB()
    .prepare(`
      SELECT id, match_id, sender_uid, sender_name, sender_chat_id, message_id, text, has_photo, created_at
      FROM telegram_messages
      WHERE recipient_uid = ? AND delivered = 0
      ORDER BY created_at ASC
      LIMIT 50
    `)
    .bind(uid)
    .all<TelegramMessageRow>();

  return c.json((rows.results || []).map(toQueuedChatMessage));
}

async function markTelegramMessagesDelivered(c: Context): Promise<Response> {
  const body = await c.req.json().catch(() => ({})) as { ids?: number[] };
  const ids = Array.isArray(body.ids)
    ? body.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 200)
    : [];

  if (ids.length) {
    await getDB()
      .prepare(`DELETE FROM telegram_messages WHERE id IN (${ids.map(() => "?").join(",")})`)
      .bind(...ids)
      .run();
  }

  return c.json({ ok: true });
}

export async function handleTelegramQueue(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  if (c.req.method === "POST") return queueTelegramMessage(c);
  if (c.req.method === "GET") return getPendingTelegramMessages(c);

  return c.json({ error: "Method not allowed" }, 405);
}

export async function handleTelegramPending(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  if (c.req.method === "GET") return getPendingTelegramMessages(c);
  if (c.req.method === "POST") return markTelegramMessagesDelivered(c);

  return c.json({ error: "Method not allowed" }, 405);
}

// ---------------------------------------------------------------------------
// /api/internal/telegram-state
// ---------------------------------------------------------------------------
export async function handleTelegramState(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const method = c.req.method;
  const db = getDB();
  const url = new URL(c.req.url);

  if (method === "GET") {
    const telegramId = url.searchParams.get("telegramId");
    if (!telegramId) return c.json({ error: "telegramId required" }, 400);

    const row = await db.prepare("SELECT state FROM telegram_state WHERE telegram_id = ?").bind(telegramId).first<{ state: string }>();
    // `found` is part of the bot's contract: without it the caller treated every
    // read as a miss and overwrote the session (step, uid, active chat) with the
    // default state on the very next update.
    let parsed: unknown = null;
    try {
      parsed = row?.state ? JSON.parse(row.state) : null;
    } catch {
      parsed = null;
    }
    return c.json({ ok: true, found: Boolean(row && parsed), state: parsed ?? null });
  }

  if (method === "POST") {
    const body = await c.req.json().catch(() => ({})) as { telegramId?: string; state?: any };
    const telegramId = body.telegramId;
    if (!telegramId) return c.json({ error: "telegramId required" }, 400);

    await db.prepare(`
      INSERT INTO telegram_state (telegram_id, state)
      VALUES (?, ?)
      ON CONFLICT(telegram_id) DO UPDATE SET state = excluded.state, updated_at = datetime('now')
    `).bind(telegramId, JSON.stringify(body.state || {})).run();

    return c.json({ ok: true });
  }

  return c.json({ error: "Method not allowed" }, 405);
}

// ---------------------------------------------------------------------------
// /api/internal/push-send
// ---------------------------------------------------------------------------

/**
 * Server-to-server push sender. The chat WebSocket worker and the retention
 * reminder call this when a recipient is offline. Delivery itself lives in
 * pushDispatch so the durable-job worker and the member test endpoint share
 * the exact same target resolution, quiet hours and stale-install cleanup.
 */
export async function handlePushSend(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const body = await c.req.json().catch(() => ({})) as {
    toUid?: string;
    uid?: string;
    kind?: string;
    title?: string;
    body?: string;
    url?: string;
    matchId?: string;
    fromUid?: string;
    name?: string;
  };

  // Accept both `toUid` (push-send contract) and `uid` (legacy chat-worker contract).
  const toUid = (typeof body.toUid === "string" && body.toUid) || (typeof body.uid === "string" && body.uid) || "";
  if (!toUid) return c.json({ error: "uid required" }, 400);

  const notification = {
    toUid,
    kind: typeof body.kind === "string" && body.kind ? body.kind : "chat",
    title: typeof body.title === "string" ? body.title : undefined,
    body: typeof body.body === "string" ? body.body : undefined,
    url: typeof body.url === "string" ? body.url : undefined,
    matchId: typeof body.matchId === "string" ? body.matchId : undefined,
    fromUid: typeof body.fromUid === "string" ? body.fromUid : undefined,
    name: typeof body.name === "string" ? body.name : undefined,
  };
  try {
    const result = await dispatchOrQueuePushNotification(notification);
    return c.json(result, result.queued ? 202 : 200);
  } catch (queueError) {
    const code = queueError instanceof Error ? queueError.name : "unknown";
    console.error("[push_enqueue_failed]", { uid: toUid, code });
    return c.json({ error: "Push delivery could not be queued" }, 503);
  }
}

// ---------------------------------------------------------------------------
// /api/internal/user/premium (POST)
// ---------------------------------------------------------------------------
export async function handleUserPremium(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const body = await c.req.json().catch(() => ({})) as {
    uid?: string;
    planTier?: string;
    extendDays?: number;
    expiresAt?: string;
    likesRemaining?: number;
    minSuperLikes?: number;
    superLikesReset?: string;
    paymentId?: string;
    addSuperLikes?: number;
    addCompliments?: number;
    addBoostHours?: number;
    removeSuperLikes?: number;
    removeCompliments?: number;
    removeBoostHours?: number;
    onlyIfPlanTier?: string;
  };

  const uid = body.uid;
  if (!uid) return c.json({ error: "uid required" }, 400);

  const db = getDB();
  const now = nowIso();

  const current = await db
    .prepare("SELECT plan_tier, premium_status, premium_expires_at FROM profiles WHERE uid = ?")
    .bind(uid)
    .first<{ plan_tier: string | null; premium_status: string | null; premium_expires_at: string | null }>();
  if (!current) return c.json({ error: "Unknown uid" }, 404);

  // `onlyIfPlanTier` is the guard the store webhooks rely on: a late EXPIRATION
  // for a tier the user has since upgraded from must not wipe the newer plan.
  if (body.onlyIfPlanTier && current.plan_tier !== body.onlyIfPlanTier) {
    return c.json({ ok: true, skipped: "plan_tier_mismatch", planTier: current.plan_tier });
  }

  // An explicit `expiresAt: ""` is a deactivation. It used to fall into
  // `if (body.expiresAt)`, which is falsy for "", so refunds and expiries were
  // accepted, acknowledged with 200, and changed nothing: paid-for access stayed
  // granted forever.
  if ("expiresAt" in body && !body.expiresAt) {
    await db.prepare(`
      UPDATE profiles
         SET plan_tier = 'free',
             premium_status = 'inactive',
             premium_expires_at = NULL,
             likes_remaining = ?,
             boost_active = 0,
             updated_at = ?
       WHERE uid = ?
    `).bind(FREE_DAILY_LIKES, now, uid).run();
    const revoked = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first();
    return c.json({ ok: true, deactivated: true, profile: revoked });
  }

  const updates: string[] = [];
  const params: unknown[] = [];

  if (body.planTier) {
    updates.push("plan_tier = ?");
    params.push(body.planTier);
  }
  if (body.extendDays) {
    // Stack onto an active term, but start from now when the old plan has
    // already expired (otherwise a late renewal would be shortened).
    updates.push("premium_expires_at = datetime(MAX(COALESCE(strftime('%s', premium_expires_at), 0), strftime('%s', 'now')) + ?, 'unixepoch')");
    params.push(body.extendDays * 86400);
  }
  if (body.expiresAt) {
    updates.push("premium_expires_at = ?");
    params.push(body.expiresAt);
    updates.push("premium_status = ?");
    params.push("active");
  }
  if (typeof body.likesRemaining === "number") {
    updates.push("likes_remaining = ?");
    params.push(body.likesRemaining);
  }
  if (typeof body.minSuperLikes === "number") {
    updates.push("super_likes_remaining = MAX(COALESCE(super_likes_remaining, 0), ?)");
    params.push(body.minSuperLikes);
    updates.push("super_likes_reset = ?");
    params.push(body.superLikesReset || now);
  }
  if (typeof body.addSuperLikes === "number") {
    updates.push("super_likes_remaining = COALESCE(super_likes_remaining, 0) + ?");
    params.push(body.addSuperLikes);
  }
  if (typeof body.addCompliments === "number") {
    updates.push("compliments_remaining = COALESCE(compliments_remaining, 0) + ?");
    params.push(body.addCompliments);
  }
  if (typeof body.addBoostHours === "number") {
    updates.push("boost_active = 1");
    updates.push("boost_expires_at = datetime(MAX(COALESCE(strftime('%s', boost_expires_at), 0), strftime('%s', 'now')) + ?, 'unixepoch')");
    params.push(body.addBoostHours * 3600);
  }
  if (body.paymentId) {
    updates.push("premium_status = 'active'");
  }
  // Refund-side removals. Consumable clawback floors at zero so refunded
  // credits can never drive the balance negative, and a shortened boost is
  // dropped entirely when nothing remains.
  if (typeof body.removeSuperLikes === "number" && body.removeSuperLikes > 0) {
    updates.push("super_likes_remaining = MAX(0, COALESCE(super_likes_remaining, 0) - ?)");
    params.push(Math.floor(body.removeSuperLikes));
  }
  if (typeof body.removeCompliments === "number" && body.removeCompliments > 0) {
    updates.push("compliments_remaining = MAX(0, COALESCE(compliments_remaining, 0) - ?)");
    params.push(Math.floor(body.removeCompliments));
  }
  if (typeof body.removeBoostHours === "number" && body.removeBoostHours > 0) {
    const seconds = Math.floor(body.removeBoostHours * 3600);
    updates.push("boost_expires_at = CASE WHEN boost_expires_at IS NULL THEN NULL WHEN strftime('%s', boost_expires_at) - ? <= strftime('%s', 'now') THEN NULL ELSE datetime(strftime('%s', boost_expires_at) - ?, 'unixepoch') END");
    params.push(seconds, seconds);
    updates.push("boost_active = CASE WHEN boost_expires_at IS NULL THEN 0 WHEN strftime('%s', boost_expires_at) - ? <= strftime('%s', 'now') THEN 0 ELSE boost_active END");
    params.push(seconds);
  }

  if (updates.length) {
    params.push(uid);
    await db.prepare(`UPDATE profiles SET ${updates.join(", ")} WHERE uid = ?`).bind(...params).run();
  }

  // Return updated profile
  const row = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first();
  return c.json({ ok: true, profile: row });
}

// ---------------------------------------------------------------------------
// /api/internal/payment (POST)
// ---------------------------------------------------------------------------
export async function handlePayment(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const body = await c.req.json().catch(() => ({})) as {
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

  if (!body.uid || !body.id) return c.json({ error: "uid and id required" }, 400);

  const db = getDB();
  await db.prepare(`
    INSERT INTO payments (id, uid, order_id, rzp_payment_id, amount, currency, plan_id, plan_name, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      uid = excluded.uid,
      order_id = excluded.order_id,
      rzp_payment_id = excluded.rzp_payment_id,
      amount = excluded.amount,
      currency = excluded.currency,
      plan_id = excluded.plan_id,
      plan_name = excluded.plan_name,
      status = excluded.status
  `).bind(body.id, body.uid, body.orderId || "", body.rzpPaymentId || "", body.amount || 0, body.currency || "INR", body.planId || "", body.planName || "", body.status || "pending").run();

  return c.json({ ok: true });
}

// ---------------------------------------------------------------------------
// /api/internal/payment/claim (POST, DELETE)
// ---------------------------------------------------------------------------
export async function handlePaymentClaim(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const method = c.req.method;
  const db = getDB();

  if (method === "POST") {
    const body = await c.req.json().catch(() => ({})) as { paymentId?: string; uid?: string; planId?: string };
    const paymentId = body.paymentId;
    const uid = body.uid;
    if (!paymentId || !uid) return c.json({ error: "paymentId and uid required" }, 400);

    const r = await db.prepare(`
      INSERT OR IGNORE INTO payment_fulfillments (payment_id, uid, plan_id, created_at)
      VALUES (?, ?, ?, datetime('now'))
    `).bind(paymentId, uid, body.planId || "").run();

    return c.json({ claimed: (r.meta.changes ?? 0) > 0 });
  }

  if (method === "DELETE") {
    const url = new URL(c.req.url);
    const paymentId = url.searchParams.get("paymentId");
    if (!paymentId) return c.json({ error: "paymentId required" }, 400);

    await db.prepare("DELETE FROM payment_fulfillments WHERE payment_id = ?").bind(paymentId).run();
    return c.json({ ok: true });
  }

  return c.json({ error: "Method not allowed" }, 405);
}

// ---------------------------------------------------------------------------
// /api/internal/user/by-email (GET)
// ---------------------------------------------------------------------------

/**
 * `profiles.photos` is a JSON array stored as text, so indexing it directly
 * returned the first *character* of the serialised array (`"["`) instead of a
 * URL. Both user lookup endpoints feed the web/mobile session `picture`, which
 * is how avatars broke for the account screens.
 */
function firstPhoto(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const first = parsed.find((p) => typeof p === "string" && p.trim().length > 0);
      return typeof first === "string" ? first : null;
    }
  } catch {
    /* legacy rows may hold a bare URL */
  }
  return /^https?:\/\//i.test(raw) ? raw : null;
}

export async function handleUserByEmail(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const url = new URL(c.req.url);
  const email = url.searchParams.get("email");
  if (!email) return c.json({ error: "email required" }, 400);

  const db = getDB();
  const row = await db.prepare("SELECT * FROM profiles WHERE email = ?").bind(email.toLowerCase()).first();
  if (!row) return c.json({ error: "Not found" }, 404);

  return c.json({
    uid: row.uid,
    email: row.email,
    name: row.full_name,
    picture: firstPhoto(row.photos),
    emailVerified: true,
    provider: row.provider || "email",
    createdAt: row.created_at,
  });
}

// ---------------------------------------------------------------------------
// /api/internal/user/by-uid (GET)
// ---------------------------------------------------------------------------
export async function handleUserByUID(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const url = new URL(c.req.url);
  const uid = url.searchParams.get("uid");
  if (!uid) return c.json({ error: "uid required" }, 400);

  const db = getDB();
  const row = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first();
  if (!row) return c.json({ error: "Not found" }, 404);

  return c.json({
    uid: row.uid,
    email: row.email,
    name: row.full_name,
    picture: firstPhoto(row.photos),
    emailVerified: true,
    provider: row.provider || "email",
    createdAt: row.created_at,
    // The Telegram bot mints its own access tokens for this uid; it needs the
    // current token_version to mint one the server will accept (see requireUser).
    tokenVersion: Number(row.token_version ?? 0),
  });
}

// ---------------------------------------------------------------------------
// /api/internal/user/create (POST)
// ---------------------------------------------------------------------------
export async function handleUserCreate(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const body = await c.req.json().catch(() => ({})) as {
    uid?: string;
    email?: string;
    name?: string;
    picture?: string;
    emailVerified?: boolean;
    provider?: "email" | "google";
  };

  const uid = body.uid || crypto.randomUUID();
  const email = body.email?.toLowerCase();
  const name = body.name;
  const picture = body.picture;
  const provider = body.provider || "email";

  if (!email) return c.json({ error: "email required" }, 400);

  const db = getDB();
  const now = nowIso();

  // Check if user already exists
  const existing = await db.prepare("SELECT uid FROM profiles WHERE email = ?").bind(email).first();
  if (existing) {
    return c.json({ error: "User already exists" }, 409);
  }

  // Create profile — quotas are listed so the table's `super_likes_remaining
  // DEFAULT 1` cannot hand a new account a Super Like it has not paid for, and
  // the choice columns are listed as NULL so the table's own defaults cannot
  // answer a member's questions for them. A caller-supplied name is kept (an
  // operator may be importing a real record); the "New User" placeholder and
  // the provider avatar are not: an account must start empty and let the
  // person fill the form.
  await db.prepare(`
    INSERT INTO profiles (uid, email, full_name, photos, verified, created_at, updated_at, provider,
                          likes_remaining, daily_likes_reset, super_likes_remaining, ${PROFILE_UNSET_CHOICE_COLUMNS})
    VALUES (?, ?, ?, '[]', 'unverified', ?, ?, ?, ?, ?, ?, ${PROFILE_UNSET_CHOICE_VALUES})
  `).bind(uid, email, name?.trim() || null, now, now, provider, FREE_DAILY_LIKES, now, FREE_WEEKLY_SUPER_LIKES).run();

  return c.json({
    uid,
    email,
    name,
    picture,
    emailVerified: true,
    provider,
    createdAt: now,
  });
}

// ---------------------------------------------------------------------------
// /api/internal/user/update (PATCH)
// ---------------------------------------------------------------------------
export async function handleUserUpdate(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const url = new URL(c.req.url);
  const uid = url.searchParams.get("uid");
  if (!uid) return c.json({ error: "uid required" }, 400);

  const body = await c.req.json().catch(() => ({})) as {
    name?: string;
    picture?: string;
    email?: string;
  };

  const db = getDB();
  const updates: string[] = [];
  const params: unknown[] = [];

  if (body.name !== undefined) {
    updates.push("full_name = ?");
    params.push(body.name);
  }
  if (body.picture !== undefined) {
    updates.push("photos = ?");
    params.push(JSON.stringify(body.picture ? [body.picture] : []));
  }
  if (body.email !== undefined) {
    updates.push("email = ?");
    params.push(body.email.toLowerCase());
  }

  if (updates.length === 0) return c.json({ ok: true });

  updates.push("updated_at = ?");
  params.push(nowIso());
  params.push(uid);

  await db.prepare(`UPDATE profiles SET ${updates.join(", ")} WHERE uid = ?`).bind(...params).run();

  return c.json({ ok: true });
}

// ---------------------------------------------------------------------------
// /api/internal/account/:uid (DELETE)
// ---------------------------------------------------------------------------
export async function handleInternalAccountDelete(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);

  const uid = c.req.param("uid");
  if (!uid) return c.json({ error: "uid required" }, 400);

  const db = getDB();

  let erasedObjects = 0;
  try {
    erasedObjects = await deleteAccountMedia(uid);
  } catch (error) {
    console.error("internal account media cleanup failed:", error instanceof Error ? error.name : "unknown");
    return c.json({ error: "Could not delete account media" }, 503);
  }

  // Get telegramId before deleting profile
  const telegramRow = await db.prepare("SELECT telegram_id FROM profiles WHERE uid = ?").bind(uid).first<{ telegram_id: string | null }>();
  const telegramId = telegramRow?.telegram_id || null;

  // Get chat match IDs before deleting matches
  const matchRows = await db.prepare("SELECT id FROM matches WHERE users LIKE ?").bind(`%"${uid}"%`).all<{ id: string }>();
  const chatMatchIds = matchRows.results?.map((r) => r.id) || [];

  // Keep this list in step with handleAccountDelete in api.ts. This route is
  // the internal/admin purge path, but the privacy promise is the same: no
  // table may keep the uid of the deleted account. Ledger rows are detached
  // rather than deleted so accounting and chargeback records survive.
  const erasedUid = `erased:${crypto.createHash("sha256").update(uid).digest("hex").slice(0, 24)}`;
  const likePattern = `%"${uid}"%`;

  await db.batch([
    // These records can belong to a match even when the erased member was
    // not the original caller or the person who enabled disappearing mode.
    // Remove them while the match row is still available to the subqueries.
    db.prepare("DELETE FROM call_metrics WHERE caller_uid = ? OR callee_uid = ? OR match_id IN (SELECT id FROM matches WHERE users LIKE ?)").bind(uid, uid, likePattern),
    db.prepare("DELETE FROM disappearing_messages_config WHERE enabled_by_uid = ? OR match_id IN (SELECT id FROM matches WHERE users LIKE ?)").bind(uid, likePattern),
    db.prepare("DELETE FROM video_call_recordings WHERE initiator_uid = ? OR participant_uids_json LIKE ? OR consent_given_json LIKE ? OR match_id IN (SELECT id FROM matches WHERE users LIKE ?)").bind(uid, likePattern, likePattern, likePattern),
    // Remove message children before their messages. Replies have enforced
    // foreign keys; the other records must not outlive an erased thread.
    // Additional ecosystem tables holding account identifiers
    db.prepare("DELETE FROM ab_metrics WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM ab_test_assignments WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM accessibility_profiles WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM account_analytics WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM account_recovery_methods WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM activity_events WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM activity_feed WHERE actor_uid = ? OR target_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM activity_log WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM activity_rsvps WHERE user_uid = ? OR uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM admin_users WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM ai_coach_insights WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM ai_coach_preferences WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM ai_coach_sessions WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM analytics_buffer WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM api_applications WHERE owner_uid = ?").bind(uid),
    db.prepare("DELETE FROM api_usage WHERE user_id = ? OR uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM api_usage_metrics WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM app_performance_metrics WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM app_sessions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM authority_reports WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM brand_deals WHERE creator_uid = ? OR brand_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM breakup_support WHERE user_uid = ? OR uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM call_history_summary WHERE uid = ? OR last_call_with_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM call_invites WHERE inviter_uid = ? OR invitee_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM call_preferences WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM call_quality_metrics WHERE uid = ? OR participant_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM call_recordings WHERE initiator_uid = ?").bind(uid),
    db.prepare("DELETE FROM call_sessions WHERE initiator_uid = ?").bind(uid),
    db.prepare("DELETE FROM call_signals WHERE from_uid = ? OR to_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM calls WHERE caller_uid = ? OR callee_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM catfish_detections WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM centrality_scores WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM checkin_sessions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM churn_predictions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM circle_activities WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM circle_memberships WHERE user_uid = ? OR uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM circle_post_likes WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM virtual_event_registrations WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM virtual_rooms WHERE host_uid = ?").bind(uid),
    db.prepare("DELETE FROM virtual_event_attendees WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM cm_actions WHERE target_uid = ? OR moderator_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM cm_authority_reports WHERE target_uid = ?").bind(uid),
    db.prepare("DELETE FROM cm_cases WHERE content_uid = ? OR reporter_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM coach_profiles WHERE user_uid = ?").bind(uid),
    db.prepare("DELETE FROM coach_session_feedback WHERE user_uid = ? OR uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM coaching_activities WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM coaching_plans WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM comments WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM commissions WHERE creator_uid = ? OR client_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM community_circles WHERE owner_uid = ?").bind(uid),
    db.prepare("DELETE FROM community_connections WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM group_post_likes WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM group_comments WHERE author_uid = ?").bind(uid),
    db.prepare("DELETE FROM group_posts WHERE author_uid = ?").bind(uid),
    db.prepare("DELETE FROM group_invitations WHERE inviter_uid = ? OR invitee_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM community_group_members WHERE uid = ? OR group_id IN (SELECT id FROM community_groups WHERE owner_uid = ?)").bind(uid, uid),
    db.prepare("DELETE FROM community_groups WHERE owner_uid = ?").bind(uid),
    db.prepare("DELETE FROM compatibility_insights WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM compatibility_scores WHERE uid_a = ? OR uid_b = ?").bind(uid, uid),
    db.prepare("DELETE FROM compliance_records WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM conflict_events WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM connection_compatibility_reports WHERE uid = ? OR partner_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM connection_conversation_checkins WHERE uid = ? OR partner_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM connection_ghosting_nudges WHERE uid = ? OR target_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM connection_readiness_assessments WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM connection_values_quizzes WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM connections WHERE user1_uid = ? OR user2_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM content_moderation WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM content WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM content_likes WHERE user_uid = ? OR user_id = ?").bind(uid, uid),
    db.prepare("DELETE FROM content_saves WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM content_shares WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM conversation_analyses WHERE uid = ? OR match_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM relationship_couple_invitations WHERE requester_uid = ? OR invitee_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM relationship_couple_health_assessments WHERE uid = ? OR couple_id IN (SELECT id FROM couples WHERE uid_a = ? OR uid_b = ?)").bind(uid, uid, uid),
    db.prepare("DELETE FROM relationship_couple_conflict_events WHERE uid = ? OR couple_id IN (SELECT id FROM couples WHERE uid_a = ? OR uid_b = ?)").bind(uid, uid, uid),
    db.prepare("DELETE FROM relationship_couple_intimacy_checkins WHERE uid = ? OR couple_id IN (SELECT id FROM couples WHERE uid_a = ? OR uid_b = ?)").bind(uid, uid, uid),
    db.prepare("DELETE FROM relationship_couple_goals WHERE created_by = ? OR couple_id IN (SELECT id FROM couples WHERE uid_a = ? OR uid_b = ?)").bind(uid, uid, uid),
    db.prepare("DELETE FROM relationship_couple_checkin_sessions WHERE uid = ? OR couple_id IN (SELECT id FROM couples WHERE uid_a = ? OR uid_b = ?)").bind(uid, uid, uid),
    db.prepare("DELETE FROM relationship_couple_insights WHERE uid = ? OR couple_id IN (SELECT id FROM couples WHERE uid_a = ? OR uid_b = ?)").bind(uid, uid, uid),
    db.prepare("DELETE FROM couples WHERE uid_a = ? OR uid_b = ?").bind(uid, uid),
    db.prepare("DELETE FROM coupon_redemptions WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM coupon_usage WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM creator_analytics_cache WHERE creator_uid = ?").bind(uid),
    db.prepare("DELETE FROM creator_analytics_snapshots WHERE creator_uid = ?").bind(uid),
    db.prepare("DELETE FROM creator_content WHERE creator_uid = ?").bind(uid),
    db.prepare("DELETE FROM creator_payouts WHERE creator_uid = ?").bind(uid),
    db.prepare("DELETE FROM creator_profile_views WHERE creator_uid = ? OR viewer_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM creator_profiles WHERE uid = ? OR user_id = ?").bind(uid, uid),
    db.prepare("DELETE FROM creator_revenue WHERE creator_uid = ?").bind(uid),
    db.prepare("DELETE FROM creator_sessions WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM creator_service_profiles WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM crisis_alerts WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM currency_transactions WHERE uid = ? OR related_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM custom_dashboards WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM data_subject_requests WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM date_check_ins WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM date_debriefs WHERE owner_uid = ? OR partner_uid = ? OR uid = ?").bind(uid, uid, uid),
    db.prepare("DELETE FROM date_prep_plans WHERE user_uid = ? OR match_uid = ? OR uid = ?").bind(uid, uid, uid),
    db.prepare("DELETE FROM dating_coach_sessions WHERE user_uid = ? OR uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM dating_concierges WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM developer_accounts WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM device_fingerprints WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM device_security_profiles WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM device_sync_states WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM digital_good_purchases WHERE buyer_uid = ? OR creator_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM digital_goods WHERE creator_uid = ?").bind(uid),
    db.prepare("DELETE FROM emergency_alerts WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM engagement_predictions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM event_attendees WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM event_sessions WHERE host_uid = ?").bind(uid),
    db.prepare("DELETE FROM expansion_ambassadors WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM expansion_group_chat_members WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM expansion_group_message_reads WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM expansion_group_messages WHERE sender_uid = ?").bind(uid),
    db.prepare("DELETE FROM expansion_group_poll_votes WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM expansion_moderation_audit WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM expansion_moderation_queue WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM expansion_notification_digests WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM expansion_notification_preferences WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM expansion_notifications WHERE uid = ? OR actor_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM expansion_push_devices WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM expansion_referrals WHERE referrer_uid = ? OR referred_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM expansion_referral_codes WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM expansion_referral_rewards WHERE referrer_uid = ?").bind(uid),
    db.prepare("DELETE FROM expansion_user_moderation_profiles WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM feature_usage WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM feed_algorithm_signals WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM feed_collections WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM feed_comment_reactions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM feed_items WHERE uid = ? OR source_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM feed_post_bookmarks WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM feed_post_comments WHERE author_uid = ? OR deleted_by_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM feed_post_reactions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM feed_post_shares WHERE author_uid = ?").bind(uid),
    db.prepare("DELETE FROM feed_post_views WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM feed_posts WHERE author_uid = ?").bind(uid),
    db.prepare("DELETE FROM feed_posts_fts WHERE author_uid = ?").bind(uid),
    db.prepare("DELETE FROM feed_preferences WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM feed_reports WHERE reporter_uid = ? OR resolved_by_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM flag_overrides WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM follows WHERE follower_uid = ? OR following_uid = ? OR target_uid = ?").bind(uid, uid, uid),
    db.prepare("DELETE FROM fraud_signals WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM friend_connections WHERE requester_uid = ? OR addressee_uid = ? OR uid = ? OR friend_uid = ?").bind(uid, uid, uid, uid),
    db.prepare("DELETE FROM free_monthly_match_usage WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM friend_recommendations WHERE user_uid = ? OR target_uid = ? OR recommended_uid = ?").bind(uid, uid, uid),
    db.prepare("DELETE FROM funnel_results WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM gamification_badges WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM gamification_events WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM generated_content WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM group_activities WHERE organizer_uid = ? OR host_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM group_chat_bans WHERE uid = ? OR banned_by_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM group_chat_call_participants WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM group_chat_calls WHERE host_uid = ?").bind(uid),
    db.prepare("DELETE FROM group_chat_invites WHERE inviter_uid = ? OR invitee_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM group_chat_links WHERE sender_uid = ?").bind(uid),
    db.prepare("DELETE FROM group_chat_media WHERE sender_uid = ?").bind(uid),
    db.prepare("DELETE FROM group_chat_members WHERE uid = ? OR invited_by_uid = ? OR inviter_uid = ?").bind(uid, uid, uid),
    db.prepare("DELETE FROM group_chat_message_reactions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM group_chat_message_replies WHERE sender_uid = ?").bind(uid),
    db.prepare("DELETE FROM group_chat_messages WHERE sender_uid = ? OR deleted_by_uid = ? OR pinned_by_uid = ?").bind(uid, uid, uid),
    db.prepare("DELETE FROM group_chat_messages_fts WHERE sender_uid = ?").bind(uid),
    db.prepare("DELETE FROM group_chat_poll_votes WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM group_chat_polls WHERE creator_uid = ?").bind(uid),
    db.prepare("DELETE FROM group_chat_reports WHERE reported_uid = ? OR reporter_uid = ? OR resolved_by_uid = ?").bind(uid, uid, uid),
    db.prepare("DELETE FROM realtime_collab_sessions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM group_chats WHERE creator_uid = ? OR owner_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM group_members WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM hashtag_follows WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM identity_verifications WHERE uid = ? OR user_id = ?").bind(uid, uid),
    db.prepare("DELETE FROM in_app_notifications WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM intimacy_checkins WHERE user_uid = ? OR uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM invoices WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM lifetime_value_predictions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM local_guide_applications WHERE uid = ? OR verified_by_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM local_guide_bookings WHERE traveler_uid = ?").bind(uid),
    db.prepare("DELETE FROM location_events WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM location_shares WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM ltv_predictions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM marketplace_installs WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM marketplace_reviews WHERE buyer_uid = ? OR seller_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM marketplace_orders WHERE buyer_uid = ? OR seller_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM marketplace_listings WHERE seller_uid = ?").bind(uid),
    db.prepare("DELETE FROM marketplace_products WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM match_analyses WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM match_outcomes WHERE uid_a = ? OR uid_b = ?").bind(uid, uid),
    db.prepare("DELETE FROM match_predictions WHERE uid_a = ? OR uid_b = ?").bind(uid, uid),
    db.prepare("DELETE FROM match_quality_signals WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM match_recommendations WHERE uid = ? OR recommended_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM match_success_predictions WHERE user1_uid = ? OR user2_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM mentorship_sessions WHERE mentor_uid = ? OR mentee_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM message_analyses WHERE user_uid = ? OR uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM message_insights WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM message_playbacks WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM mobile_engagement_score WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM mobile_sessions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM moderation_appeals WHERE appellant_uid = ? OR reviewer_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM moderation_cases WHERE content_uid = ? OR reporter_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM moderation_queue WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM moderation_reports WHERE reporter_uid = ? OR reported_uid = ? OR reviewer_uid = ?").bind(uid, uid, uid),
    db.prepare("DELETE FROM moderation_results WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM moderation_warnings WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM mood_entries WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM notification_digest_emails WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM notification_digest_scan_state WHERE last_uid = ?").bind(uid),
    db.prepare("DELETE FROM notification_digests WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM oauth_auth_codes WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM oauth_tokens WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM payment_methods WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM pending_sync_changes WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM personality_assessments WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM personality_insights WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM personality_matches WHERE uid_a = ? OR uid_b = ?").bind(uid, uid),
    db.prepare("DELETE FROM poll_votes WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM predictive_insights WHERE target_uid = ?").bind(uid),
    db.prepare("DELETE FROM predictive_signals WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM presence_config WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM presence_subscriptions WHERE uid = ? OR target_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM private_messages WHERE from_uid = ? OR to_uid = ? OR creator_uid = ?").bind(uid, uid, uid),
    db.prepare("DELETE FROM profile_analyses WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM profile_reviews WHERE user_uid = ? OR reviewed_uid = ? OR uid = ?").bind(uid, uid, uid),
    db.prepare("DELETE FROM slow_dating_preferences WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM push_notifications_scheduled WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM recovery_tokens WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_insights WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM user_two_factor WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM two_factor_challenges WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_subscriptions WHERE user_id = ? OR uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM wallets WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM user_predictions WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM safety_analyses WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM user_safety_profiles WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM safety_escalations WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM recommendation_feedback WHERE uid = ? OR user_id = ?").bind(uid, uid),
    db.prepare("DELETE FROM safety_settings WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM safety_plans WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_experiment_assignments WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM user_2fa WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM screen_time WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM relationship_health_assessments WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM reel_comments WHERE author_uid = ?").bind(uid),
    db.prepare("DELETE FROM reel_likes WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM reel_views WHERE viewer_uid = ?").bind(uid),
    db.prepare("DELETE FROM reels WHERE author_uid = ?").bind(uid),
    db.prepare("DELETE FROM relationship_advice WHERE user_uid = ? OR uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM relationship_insights WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM relationship_predictions WHERE uid = ? OR match_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM revenue_events WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM risk_alerts WHERE user_uid = ?").bind(uid),
    db.prepare("DELETE FROM safe_meetings WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM safety_alerts WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM safety_audit_log WHERE user_uid = ?").bind(uid),
    db.prepare("DELETE FROM safety_badges WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM safety_checkins WHERE user_uid = ?").bind(uid),
    db.prepare("DELETE FROM safety_incidents WHERE reporter_uid = ? OR reported_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM safety_reports WHERE reporter_uid = ? OR reported_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM safety_risk_factors WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM safety_score_history WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM safety_scores WHERE user_uid = ? OR uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM sandboxes WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM security_challenges WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM security_events WHERE user_id = ? OR uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM slow_queries WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM smart_date_plan_messages WHERE sender_uid = ?").bind(uid),
    db.prepare("DELETE FROM smart_date_plans WHERE initiator_uid = ? OR recipient_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM smart_date_ratings WHERE rater_uid = ? OR rated_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM smart_date_safety_check_ins WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM social_activities WHERE user_uid = ? OR actor_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM social_circles WHERE owner_uid = ?").bind(uid),
    db.prepare("DELETE FROM social_connections WHERE follower_uid = ? OR following_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM social_graph_edges WHERE source_uid = ? OR target_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM social_graph_stats WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM social_links WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM social_proof_signals WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM social_recommendations WHERE uid = ? OR recommended_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM spotlight_features WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM spotlight_placements WHERE profile_uid = ?").bind(uid),
    db.prepare("DELETE FROM story_highlight_views WHERE viewer_uid = ?").bind(uid),
    db.prepare("DELETE FROM streaks WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM stream_chat WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM stream_viewers WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM subscribers WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM subscriptions WHERE user_id = ? OR uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM suspicious_activities WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM swipe_feedback WHERE uid = ? OR target_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM time_capsule_events WHERE actor_uid = ?").bind(uid),
    db.prepare("DELETE FROM time_capsules WHERE sender_uid = ? OR recipient_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM tips WHERE fan_uid = ? OR creator_uid = ? OR uid = ?").bind(uid, uid, uid),
    db.prepare("DELETE FROM topic_follows WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM transactions WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM translation_usage WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM travel_event_rsvps WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM travel_events WHERE organizer_uid = ?").bind(uid),
    db.prepare("DELETE FROM travel_group_members WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM travel_groups WHERE creator_uid = ?").bind(uid),
    db.prepare("DELETE FROM travel_match_messages WHERE sender_uid = ?").bind(uid),
    db.prepare("DELETE FROM travel_matches WHERE local_uid = ? OR visitor_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM travel_mode_analytics WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM travel_plan_companions WHERE companion_uid = ?").bind(uid),
    db.prepare("DELETE FROM travel_plans WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM travel_preferences WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM travel_profiles WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM travel_recommendation_reviews WHERE author_uid = ?").bind(uid),
    db.prepare("DELETE FROM travel_recommendation_saves WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM travel_recommendations WHERE author_uid = ? OR verified_by_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM travel_safety_alerts WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM travel_safety_checkins WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM travel_trip_checkins WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM travel_trips WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM turn_credentials WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_battle_passes WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_boosts WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM user_challenges WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_currency WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM user_currency_balances WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_embeddings WHERE uid = ? OR user_id = ?").bind(uid, uid),
    db.prepare("DELETE FROM user_integrations WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM user_interests WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_inventory WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_levels WHERE user_id = ? OR uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM user_metrics WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_prediction_profiles WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM user_presence WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_profile_vectors WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_quests WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM user_reward_redemptions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_risk_profiles WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM user_tournaments WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_translation_glossary WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM user_translation_preferences WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM video_call_participants WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM video_calls WHERE caller_uid = ? OR callee_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM users WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM verification_badges WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM verification_requests WHERE user_id = ? OR uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM verifications WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM video_date_feedback WHERE from_uid = ? OR to_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM video_dates WHERE initiator_uid = ?").bind(uid),
    db.prepare("DELETE FROM video_messages WHERE sender_uid = ?").bind(uid),
    db.prepare("DELETE FROM virtual_transactions WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM voice_messages WHERE sender_uid = ?").bind(uid),
    db.prepare("DELETE FROM voice_video_settings WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM xp_log WHERE user_id = ?").bind(uid),
    db.prepare("DELETE FROM message_replies WHERE sender_uid = ? OR user_id = ? OR match_id IN (SELECT id FROM matches WHERE users LIKE ?)").bind(uid, uid, likePattern),
    db.prepare("DELETE FROM message_reactions WHERE uid = ? OR message_id IN (SELECT id FROM messages WHERE sender_uid = ? OR match_id IN (SELECT id FROM matches WHERE users LIKE ?))").bind(uid, uid, likePattern),
    db.prepare("DELETE FROM message_read_receipts WHERE uid = ? OR message_id IN (SELECT id FROM messages WHERE sender_uid = ? OR match_id IN (SELECT id FROM matches WHERE users LIKE ?))").bind(uid, uid, likePattern),
    db.prepare("DELETE FROM message_edits WHERE edited_by_uid = ? OR message_id IN (SELECT id FROM messages WHERE sender_uid = ? OR match_id IN (SELECT id FROM matches WHERE users LIKE ?))").bind(uid, uid, likePattern),
    db.prepare("DELETE FROM message_mentions WHERE mentioned_uid = ? OR mentioned_by_uid = ? OR message_id IN (SELECT id FROM messages WHERE sender_uid = ? OR match_id IN (SELECT id FROM matches WHERE users LIKE ?))").bind(uid, uid, uid, likePattern),
    db.prepare("DELETE FROM voice_message_metadata WHERE message_id IN (SELECT id FROM messages WHERE sender_uid = ? OR match_id IN (SELECT id FROM matches WHERE users LIKE ?))").bind(uid, likePattern),
    db.prepare("DELETE FROM pinned_messages WHERE pinned_by_uid = ? OR match_id IN (SELECT id FROM matches WHERE users LIKE ?)").bind(uid, likePattern),
    db.prepare("DELETE FROM messages WHERE sender_uid = ? OR match_id IN (SELECT id FROM matches WHERE users LIKE ?)").bind(uid, likePattern),
    db.prepare("DELETE FROM swipes WHERE swiper_uid = ? OR target_uid = ? OR uid = ?").bind(uid, uid, uid),
    db.prepare("DELETE FROM swipe_rewind_usage WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM likes WHERE from_uid = ? OR to_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM compliments WHERE from_uid = ? OR to_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM blocks WHERE blocker_uid = ? OR blocked_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM profile_views WHERE viewer_uid = ? OR target_uid = ? OR profile_uid = ?").bind(uid, uid, uid),
    db.prepare("DELETE FROM reports WHERE reporter_uid = ? OR reported_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM appeals WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM matches WHERE users LIKE ?").bind(likePattern),
    db.prepare("DELETE FROM matches WHERE user1_uid = ? OR user2_uid = ? OR uid_a = ? OR uid_b = ? OR matched_uid = ? OR uid = ?").bind(uid, uid, uid, uid, uid, uid),
    db.prepare("DELETE FROM match_participants WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM events WHERE uid = ? OR user_id = ?").bind(uid, uid),
    db.prepare("DELETE FROM login_logs WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM admin_roles WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM feedback WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM date_safety_plans WHERE owner_uid = ? OR partner_uid = ? OR user_id = ? OR uid = ?").bind(uid, uid, uid, uid),
    db.prepare("DELETE FROM match_request_email_daily WHERE recipient_uid = ?").bind(uid),
    db.prepare("DELETE FROM referrals WHERE referrer_uid = ? OR referred_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM referral_rewards WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM profile_devices WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM push_devices WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM mobile_devices WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM account_activity WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM profile_exports WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_sessions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM google_oauth_handoffs WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM unmatch_events WHERE from_uid = ? OR to_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM telegram_messages WHERE sender_uid = ? OR recipient_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM support_ticket_messages WHERE author_uid = ? OR ticket_id IN (SELECT id FROM support_tickets WHERE uid = ?)").bind(uid, uid),
    db.prepare("DELETE FROM support_tickets WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM event_interest_votes WHERE from_uid = ? OR to_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM event_messages WHERE sender_uid = ?").bind(uid),
    db.prepare("DELETE FROM event_rsvps WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM speed_date_votes WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM speed_date_rounds WHERE uid_a = ? OR uid_b = ?").bind(uid, uid),
    db.prepare("DELETE FROM speed_date_participants WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM circle_members WHERE uid = ? OR user_id = ?").bind(uid, uid),
    db.prepare("DELETE FROM compatibility_feedback WHERE uid = ? OR target_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM experiment_assignments WHERE uid = ? OR user_id = ?").bind(uid, uid),
    db.prepare("DELETE FROM platform_experiment_assignments WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM experiment_events WHERE uid = ? OR user_id = ?").bind(uid, uid),
    db.prepare("DELETE FROM profile_verification_requests WHERE uid = ?").bind(uid),
    db.prepare("UPDATE prompt_answer_flags SET reporter_uid = ? WHERE reporter_uid = ?").bind(null, uid),
    db.prepare("DELETE FROM profile_prompt_answers WHERE uid=?").bind(uid),
    db.prepare("DELETE FROM photo_album_access_log WHERE actor_uid=? OR album_id IN (SELECT id FROM photo_albums WHERE uid=?)").bind(uid, uid),
    db.prepare("DELETE FROM photo_album_grants WHERE owner_uid=? OR grantee_uid=? OR album_id IN (SELECT id FROM photo_albums WHERE uid=?)").bind(uid, uid, uid),
    db.prepare("DELETE FROM photo_album_items WHERE uid=?").bind(uid),
    db.prepare("DELETE FROM photo_albums WHERE uid=?").bind(uid),
    db.prepare("DELETE FROM icebreaker_uses WHERE uid=?").bind(uid),
    db.prepare("DELETE FROM icebreaker_feedback WHERE uid=?").bind(uid),
    db.prepare("DELETE FROM spotlight_exposures WHERE viewer_uid=? OR session_id IN (SELECT id FROM spotlight_sessions WHERE uid=?)").bind(uid, uid),
    db.prepare("DELETE FROM spotlight_taps WHERE viewer_uid=? OR session_id IN (SELECT id FROM spotlight_sessions WHERE uid=?)").bind(uid, uid),
    db.prepare("DELETE FROM spotlight_daily WHERE uid=?").bind(uid),
    db.prepare("DELETE FROM spotlight_sessions WHERE uid=?").bind(uid),
    db.prepare("DELETE FROM scheduled_messages WHERE sender_uid = ? OR recipient_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM user_privacy_preferences WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM trusted_contacts WHERE owner_uid = ? OR uid = ? OR contact_uid = ?").bind(uid, uid, uid),
    db.prepare("DELETE FROM dating_pause_notices WHERE uid = ? OR recipient_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM dating_pause_current WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM dating_pauses WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM saved_profiles WHERE uid = ? OR target_uid = ?").bind(uid, uid),
    // Feature tables keep user-owned content, safety data, credentials and
    // analytics. Remove it with the account; remove children before owners.
    db.prepare("DELETE FROM chat_folder_members WHERE folder_id IN (SELECT id FROM chat_folders WHERE uid = ?) OR match_id IN (SELECT id FROM matches WHERE users LIKE ?)").bind(uid, likePattern),
    db.prepare("DELETE FROM chat_folders WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM chat_themes WHERE uid = ? OR match_id IN (SELECT id FROM matches WHERE users LIKE ?)").bind(uid, likePattern),
    db.prepare("DELETE FROM chat_exports WHERE uid = ? OR match_id IN (SELECT id FROM matches WHERE users LIKE ?)").bind(uid, likePattern),
    db.prepare("DELETE FROM ai_profile_analyses WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM ai_conversation_starters WHERE sender_uid = ?").bind(uid),
    db.prepare("DELETE FROM ai_content_moderation WHERE uid = ? OR reviewer_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM ai_notification_preferences WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM ai_photo_analyses WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM ai_personality_assessments WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM ai_coaching_sessions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM ai_match_predictions WHERE uid_a = ? OR uid_b = ?").bind(uid, uid),
    db.prepare("DELETE FROM ai_compatibility_scores WHERE uid_a = ? OR uid_b = ?").bind(uid, uid),
    db.prepare("DELETE FROM compatibility_analyses WHERE uid_a = ? OR uid_b = ?").bind(uid, uid),
    db.prepare("DELETE FROM question_match_scores WHERE uid_a = ? OR uid_b = ?").bind(uid, uid),
    db.prepare("DELETE FROM gamification_activity_events WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM advanced_match_preferences WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM discovery_feed_preferences WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_match_answers WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_personality_results WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM video_speed_dating_participants WHERE uid = ? OR event_id IN (SELECT id FROM video_speed_dating_events WHERE host_uid = ?)").bind(uid, uid),
    db.prepare("DELETE FROM video_speed_dating_rounds WHERE uid_a = ? OR uid_b = ? OR event_id IN (SELECT id FROM video_speed_dating_events WHERE host_uid = ?)").bind(uid, uid, uid),
    db.prepare("DELETE FROM video_speed_dating_events WHERE host_uid = ?").bind(uid),
    db.prepare("DELETE FROM video_profile_likes WHERE uid = ? OR video_id IN (SELECT id FROM video_profiles WHERE uid = ?)").bind(uid, uid),
    db.prepare("DELETE FROM video_profiles WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM story_views WHERE viewer_uid = ? OR author_uid = ? OR story_id IN (SELECT id FROM stories WHERE uid = ? OR author_uid = ?)").bind(uid, uid, uid, uid),
    db.prepare("DELETE FROM story_replies WHERE sender_uid = ? OR author_uid = ? OR story_id IN (SELECT id FROM stories WHERE uid = ? OR author_uid = ?)").bind(uid, uid, uid, uid),
    db.prepare("DELETE FROM story_highlights WHERE uid = ? OR author_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM stories WHERE uid = ? OR author_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM live_stream_chat WHERE sender_uid = ? OR uid = ? OR stream_id IN (SELECT id FROM live_streams WHERE host_uid = ?)").bind(uid, uid, uid),
    db.prepare("DELETE FROM live_stream_gifts WHERE sender_uid = ? OR recipient_uid = ? OR stream_id IN (SELECT id FROM live_streams WHERE host_uid = ?)").bind(uid, uid, uid),
    db.prepare("DELETE FROM live_stream_viewers WHERE viewer_uid = ? OR uid = ? OR stream_id IN (SELECT id FROM live_streams WHERE host_uid = ?)").bind(uid, uid, uid),
    db.prepare("DELETE FROM live_streams WHERE host_uid = ?").bind(uid),
    db.prepare("DELETE FROM user_achievements WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_challenge_progress WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_streaks WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_badges WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_wallets WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM wallet_transactions WHERE uid = ? OR user_id = ?").bind(uid, uid),
    db.prepare("DELETE FROM user_purchases WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM leaderboard_entries WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_claimed_rewards WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_season_progress WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_virtual_gift_inventory WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_safety_interactions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_safety_scores WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM date_checkins WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM date_location_shares WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM emergency_contacts WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM sos_alerts WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM background_checks WHERE uid = ? OR paid_by_uid = ? OR user_id = ?").bind(uid, uid, uid),
    db.prepare("DELETE FROM consent_records WHERE uid = ?").bind(uid),
    // Data Governance erasure mirrors handleAccountDelete in api.ts: personal
    // governance rows are deleted, the compliance audit trail is retained but
    // detached with the unlinkable stand-in.
    db.prepare("DELETE FROM consent_history WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM consent_preferences WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM dsar_communications WHERE dsar_id IN (SELECT id FROM dsar_requests WHERE uid = ?)").bind(uid),
    db.prepare("DELETE FROM dsar_communications WHERE sender_uid = ? OR recipient_uid = ? OR dsar_id IN (SELECT id FROM dsar_requests WHERE uid = ?)").bind(uid, uid, uid),
    db.prepare("DELETE FROM dsar_requests WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM data_export_jobs WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM legal_hold_entities WHERE entity_type = 'user' AND entity_id = ?").bind(uid),
    db.prepare("UPDATE processing_register SET owner_uid = ? WHERE owner_uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE compliance_audit_log SET actor_uid = ? WHERE actor_uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE compliance_audit_log SET target_uid = ? WHERE target_uid = ?").bind(erasedUid, uid),
    db.prepare("DELETE FROM safety_pattern_alerts WHERE target_uid = ? OR source_uid = ? OR assigned_moderator_uid = ?").bind(uid, uid, uid),
    db.prepare("DELETE FROM video_verifications WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM api_keys WHERE uid = ? OR user_id = ?").bind(uid, uid),
    db.prepare("DELETE FROM admin_api_keys WHERE owner_uid = ?").bind(uid),
    db.prepare("UPDATE admin_api_keys SET created_by = ? WHERE created_by = ?").bind(erasedUid, uid),
    db.prepare("UPDATE admin_api_keys SET revoked_by = ? WHERE revoked_by = ?").bind(erasedUid, uid),
    db.prepare("DELETE FROM webhook_deliveries WHERE subscription_id IN (SELECT id FROM webhook_subscriptions WHERE uid = ?)").bind(uid),
    db.prepare("DELETE FROM story_close_friends WHERE owner_uid = ? OR friend_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM webhook_subscriptions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM third_party_integrations WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM oauth_authorization_codes WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM oauth_access_tokens WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM developer_applications WHERE owner_uid = ?").bind(uid),
    db.prepare("DELETE FROM analytics_events WHERE uid = ? OR user_id = ?").bind(uid, uid),
    db.prepare("DELETE FROM feature_flag_evaluations WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM segment_memberships WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_lifecycle_events WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM admin_dashboard_layouts WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_accessibility_preferences WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM content_accessibility_metadata WHERE uid = ? OR reviewed_by_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM user_inclusive_language_feedback WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM accessibility_training_records WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM query_performance_logs WHERE uid = ?").bind(uid),
    db.prepare("UPDATE accessibility_audits SET conducted_by_uid = ? WHERE conducted_by_uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE accessibility_issues SET assigned_to_uid = ? WHERE assigned_to_uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE accessibility_issues SET fixed_by_uid = ? WHERE fixed_by_uid = ?").bind(erasedUid, uid),
    db.prepare("DELETE FROM asset_optimization_jobs WHERE requested_by_uid = ?").bind(uid),
    db.prepare("DELETE FROM at_compatibility_tests WHERE tested_by_uid = ?").bind(uid),
    db.prepare("UPDATE community_moderation_queue SET moderator_uid = ? WHERE moderator_uid = ?").bind(erasedUid, uid),
    db.prepare("DELETE FROM date_plan_checkins WHERE checked_by_uid = ? OR plan_id IN (SELECT id FROM date_plans WHERE host_uid = ? OR target_uid = ?)").bind(uid, uid, uid),
    db.prepare("DELETE FROM group_match_invitations WHERE inviter_uid = ? OR invitee_uid = ? OR group_match_id IN (SELECT id FROM group_matches WHERE initiator_uid = ? OR member_uids_json LIKE ?)").bind(uid, uid, uid, likePattern),
    db.prepare("DELETE FROM group_matches WHERE initiator_uid = ? OR member_uids_json LIKE ?").bind(uid, likePattern),
    db.prepare("DELETE FROM mentorship_requests WHERE mentor_uid = ? OR mentee_uid = ?").bind(uid, uid),
    db.prepare("UPDATE moderation_actions SET moderator_uid = ? WHERE moderator_uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE moderation_actions SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE profile_verification_requests SET reviewer_uid = ? WHERE reviewer_uid = ?").bind(erasedUid, uid),
    db.prepare("DELETE FROM profile_stats WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM swipe_rewind_usage_log WHERE uid = ? OR source_uid = ?").bind(uid, uid),
    db.prepare("UPDATE video_verifications SET moderator_uid = ? WHERE moderator_uid = ?").bind(erasedUid, uid),
    // Keep the internal purge aligned with the member deletion path for later
    // ecosystem tables that hold a Meetzo account id.
    db.prepare("UPDATE admin_audit_log SET actor_uid = ? WHERE actor_uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE email_log SET sender_uid = ? WHERE sender_uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE payu_orders SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE admin_audit_log_extended SET actor_uid = ? WHERE actor_uid = ?").bind(erasedUid, uid),
    db.prepare("DELETE FROM advanced_search_sessions WHERE uid = ? OR clicked_result_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM ai_conversation_suggestions WHERE sender_uid = ? OR recipient_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM ai_matching_signals WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM album_access_audit WHERE owner_uid = ? OR accessor_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM api_health_metrics WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM app_subscriptions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM circle_event_rsvps WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM circle_comments WHERE author_uid = ?").bind(uid),
    db.prepare("DELETE FROM circle_post_reactions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM circle_posts WHERE author_uid = ?").bind(uid),
    db.prepare("DELETE FROM circle_events WHERE host_uid = ?").bind(uid),
    db.prepare("DELETE FROM community_members WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM community_post_likes WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM community_post_reactions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM community_posts WHERE author_uid = ?").bind(uid),
    db.prepare("DELETE FROM content_recommendation_logs WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM data_export_requests WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM data_exports WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM date_plans WHERE host_uid = ? OR target_uid = ? OR user_id = ? OR uid_a = ? OR uid_b = ? OR planner_uid = ?").bind(uid, uid, uid, uid, uid, uid),
    db.prepare("DELETE FROM event_checkins WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM ecosystem_events WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM event_message_backups WHERE sender_uid = ?").bind(uid),
    db.prepare("DELETE FROM feature_flag_evaluation_log WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM gift_inventories WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM gift_inventory WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM gift_transactions WHERE sender_uid = ? OR recipient_uid = ? OR from_uid = ? OR to_uid = ?").bind(uid, uid, uid, uid),
    db.prepare("DELETE FROM gift_transfers WHERE sender_uid = ? OR receiver_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM group_challenge_participants WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM loyalty_achievements WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM loyalty_balances WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM loyalty_transactions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM match_analytics WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM match_feedback WHERE from_uid = ? OR to_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM match_improvement_logs WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM mentor_profiles WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM mood_checkins WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM notification_preferences_advanced WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM priority_match_requests WHERE uid = ? OR target_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM profile_analytics WHERE uid = ? OR viewer_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM profile_backup_tokens WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM profile_completeness_scores WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM profile_mutes WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM rate_limit_usage WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM relationship_health WHERE uid = ? OR partner_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM saved_search_filters WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM sent_gifts WHERE from_uid = ? OR to_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM spotlight_analytics WHERE viewer_uid = ? OR profile_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM trust_scores WHERE uid = ? OR user_id = ?").bind(uid, uid),
    db.prepare("DELETE FROM user_activity_log WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_engagement_metrics WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_matching_experiments WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_matching_preferences WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_preferences WHERE uid = ? OR user_id = ?").bind(uid, uid),
    db.prepare("DELETE FROM user_settings WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_session_analytics WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_wellness_plans WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_wellness_progress WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM virtual_event_participants WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM virtual_event_sessions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM virtual_event_waitlist WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM virtual_events WHERE host_uid = ?").bind(uid),
    db.prepare("DELETE FROM virtual_gift_transactions WHERE sender_uid = ? OR recipient_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM virtual_gifts_sent WHERE sender_uid = ? OR recipient_uid = ?").bind(uid, uid),
    db.prepare("DELETE FROM wellness_insights WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM wellness_plans WHERE uid = ?").bind(uid),
    // Keep the internal purge in lockstep with member deletion. Meetup child
    // rows go before proposals; published venue suggestions are retained but
    // no longer point to the deleted creator. Notifications to other members
    // remain, while the deleted account is removed as an actor.
    db.prepare("DELETE FROM meetup_proposal_reminders WHERE uid = ? OR proposal_id IN (SELECT id FROM meetup_proposals WHERE proposer_uid = ? OR recipient_uid = ?)").bind(uid, uid, uid),
    db.prepare("DELETE FROM meetup_feedback WHERE uid = ? OR proposal_id IN (SELECT id FROM meetup_proposals WHERE proposer_uid = ? OR recipient_uid = ?)").bind(uid, uid, uid),
    db.prepare("DELETE FROM meetup_proposal_revisions WHERE actor_uid = ? OR proposal_id IN (SELECT id FROM meetup_proposals WHERE proposer_uid = ? OR recipient_uid = ?)").bind(uid, uid, uid),
    db.prepare("DELETE FROM meetup_proposals WHERE proposer_uid = ? OR recipient_uid = ? OR last_actor_uid = ?").bind(uid, uid, uid),
    db.prepare("DELETE FROM meetup_availability WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM meetup_venue_favorites WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM meetup_calendar_tokens WHERE uid = ?").bind(uid),
    db.prepare("UPDATE meetup_proposals SET last_actor_uid = ? WHERE last_actor_uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE meetup_venues SET created_by_uid = ? WHERE created_by_uid = ? AND status = 'published'").bind(erasedUid, uid),
    db.prepare("DELETE FROM meetup_venues WHERE created_by_uid = ?").bind(uid),
    // Couple spaces are shared. Keep the internal purge in lockstep with
    // member deletion: remove the whole space and every child row so the other
    // member is not left with a dangling shared history.
    db.prepare("DELETE FROM couple_reminders WHERE uid = ? OR space_id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid, uid),
    db.prepare("DELETE FROM couple_prompt_answers WHERE uid = ? OR space_id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid, uid),
    db.prepare("DELETE FROM couple_checkins WHERE uid = ? OR space_id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid, uid),
    // Keep the internal purge in lockstep with member deletion: Couple Pulse
    // actions and check-ins are shared relationship data and must not survive
    // the parent Couple Space.
    db.prepare("DELETE FROM couple_pulse_actions WHERE space_id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid),
    db.prepare("DELETE FROM couple_pulse_checkins WHERE uid = ? OR space_id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid, uid),
    db.prepare("DELETE FROM couple_goals WHERE created_by_uid = ? OR space_id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid, uid),
    db.prepare("DELETE FROM couple_memories WHERE created_by_uid = ? OR space_id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid, uid),
    db.prepare("DELETE FROM couple_milestones WHERE created_by_uid = ? OR space_id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid, uid),
    db.prepare("DELETE FROM couple_activity WHERE actor_uid = ? OR space_id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid, uid),
    db.prepare("DELETE FROM couple_ranking_opt_in WHERE uid = ? OR space_id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid, uid),
    db.prepare("DELETE FROM couple_spaces WHERE id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid),
    db.prepare("DELETE FROM couple_members WHERE uid = ? OR space_id NOT IN (SELECT id FROM couple_spaces)").bind(uid),
    db.prepare("DELETE FROM couple_calendar_tokens WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM notifications WHERE uid = ? OR user_id = ?").bind(uid, uid),
    db.prepare("UPDATE notifications SET actor_uid = ? WHERE actor_uid = ?").bind(erasedUid, uid),
    db.prepare("DELETE FROM notification_preferences WHERE uid = ? OR user_id = ?").bind(uid, uid),
    db.prepare("UPDATE notification_broadcasts SET actor_uid = ? WHERE actor_uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE admin_feature_flags SET owner_uid = ? WHERE owner_uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE circles SET owner_uid = ? WHERE owner_uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE community_events SET host_uid = ? WHERE host_uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE speed_date_sessions SET host_uid = ? WHERE host_uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE moderation_signals SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE moderation_audit SET actor_uid = ? WHERE actor_uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE payments SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE payment_fulfillments SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE refund_requests SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE telegram_group_bans SET by_uid = ? WHERE by_uid = ?").bind(erasedUid, uid),
    // Keep the internal purge in lockstep with member deletion (see api.ts):
    // personal rows go, audit/log rows are detached.
    db.prepare("DELETE FROM collaboration_messages WHERE sender_uid = ?").bind(uid),
    db.prepare("DELETE FROM collaboration_rooms WHERE owner_uid = ?").bind(uid),
    db.prepare("DELETE FROM device_registry WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM local_versions WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM offline_entities WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM search_index WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM user_safety_settings WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM webhook_deliveries WHERE webhook_id IN (SELECT id FROM webhooks WHERE uid = ?)").bind(uid),
    db.prepare("DELETE FROM webhooks WHERE uid = ?").bind(uid),
    db.prepare("DELETE FROM accessibility_profiles WHERE uid = ?").bind(uid),
    db.prepare("UPDATE accessibility_audits SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE accessibility_metrics SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE content_moderation_logs SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE ml_inference_logs SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
    db.prepare("UPDATE voice_command_logs SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
    db.prepare("DELETE FROM account_deletion_requests WHERE uid = ?").bind(uid),
    db.prepare("UPDATE error_events SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
    db.prepare("DELETE FROM profiles WHERE uid = ?").bind(uid),
  ]);

  if (telegramId) {
    await db.batch([
      db.prepare("DELETE FROM telegram_state WHERE telegram_id = ?").bind(telegramId),
      db.prepare("DELETE FROM telegram_group_joins WHERE user_id = ?").bind(telegramId),
      db.prepare("DELETE FROM telegram_group_admins WHERE user_id = ?").bind(telegramId),
    ]);
  }

  // Durable Object message purge would need a separate worker call
  // For now just return the match IDs so the chat worker can be called
  return c.json({ ok: true, chatMatchIds, erasedObjects });
}

export function registerInternalRoutes(app: any): void {
  // Rate limit
  app.post("/api/internal/rate-limit", handleRateLimit);

  // OTP
  app.post("/api/internal/otp", handleOtpInternal);
  app.get("/api/internal/otp", handleOtpInternal);
  app.post("/api/internal/otp/attempts", handleOtpInternal);
  app.delete("/api/internal/otp", handleOtpInternal);

  // Plan tier
  app.get("/api/internal/plan-tier/:uid", handlePlanTierInternal);

  // Touch match
  app.post("/api/internal/touch-match", handleTouchMatch);
  app.post("/api/internal/migrate-chat-preview", handleMigrateChatPreview);

  // Profile name
  app.get("/api/internal/profile-name", handleProfileName);

  // Push subscription
  app.get("/api/internal/push-subscription/:uid", handlePushSubscription);
  app.delete("/api/internal/push-subscription/:uid", handlePushSubscription);

  // Account status
  app.get("/api/internal/account-status", handleAccountStatus);

  // Match access
  app.get("/api/internal/match-access", handleMatchAccess);

  // Match partners
  app.get("/api/internal/match-partners", handleMatchPartners);

  // Block check
  app.get("/api/internal/block-check", handleBlockCheck);

  // Notify chat
  app.get("/api/internal/notify-chat", handleNotifyChat);

  // Telegram profile
  app.get("/api/internal/telegram-profile", handleTelegramProfile);

  // Telegram contact
  app.get("/api/internal/telegram-contact", handleTelegramContact);

  // Telegram unlink
  app.post("/api/internal/telegram-unlink", handleTelegramUnlink);

  // Telegram offline chat queue
  app.post("/api/internal/telegram-queue", handleTelegramQueue);
  app.get("/api/internal/telegram-queue", handleTelegramQueue);
  app.post("/api/internal/telegram-queue/delivered", handleTelegramPending);
  app.get("/api/internal/telegram-pending", handleTelegramPending);
  app.post("/api/internal/telegram-pending/delivered", handleTelegramPending);

  // Telegram state
  app.get("/api/internal/telegram-state", handleTelegramState);
  app.post("/api/internal/telegram-state", handleTelegramState);

  // Push send
  app.post("/api/internal/push-send", handlePushSend);

  // User management
  app.get("/api/internal/user/by-email", handleUserByEmail);
  app.get("/api/internal/user/by-uid", handleUserByUID);
  app.post("/api/internal/user/create", handleUserCreate);
  app.patch("/api/internal/user/update", handleUserUpdate);

  // User premium
  app.post("/api/internal/user/premium", handleUserPremium);

  // Payment
  app.post("/api/internal/payment", handlePayment);

  // Payment claim
  app.post("/api/internal/payment/claim", handlePaymentClaim);
  app.delete("/api/internal/payment/claim", handlePaymentClaim);

  // Account delete
  app.delete("/api/internal/account/:uid", handleInternalAccountDelete);
}
