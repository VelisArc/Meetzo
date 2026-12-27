// Durable notification centre.
//
// Push was the only delivery channel: a member who dismissed a banner, had
// notifications muted at the OS level or was simply offline never learned that
// a like, match, event change or safety reminder had happened. This module is
// the canonical inbox. Push becomes one channel beside the durable row instead
// of the record itself.
//
// Design notes:
//   • `dedupe_key` is unique per member, so a replayed webhook, a double-tap or
//     two workers racing the same fan-out produce one card, not two.
//   • Every row is written before delivery. Realtime and push are best-effort
//     and must never be required for the member to see the notification later.
//   • Preference checks are category based and live here; the legacy push keys
//     on `profiles.notification_prefs` are kept in step on save so existing
//     devices keep honouring the toggles they already know.
//   • Admin broadcasts are queued and fanned out by the worker in bounded
//     batches. A broadcast to a large audience cannot hold an HTTP request open
//     or exhaust the D1 statement limit.

import crypto from "node:crypto";
import type { Context } from "hono";
import { getDB, checkRateLimit, type AppVariables } from "./env.js";
import { publishUserEvent } from "./chat.js";
import { requireAdminAccess } from "./adminAccess.js";
import { nowIso } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;

export const NOTIFICATION_CATEGORIES = [
  "social",
  "match",
  "message",
  "event",
  "meetup",
  "safety",
  "billing",
  "gamification",
  "system",
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

const CHANNELS = ["inApp", "push", "email"] as const;
type Channel = (typeof CHANNELS)[number];

const ID_RE = /^[A-Za-z0-9_-]{3,128}$/;
const CURSOR_RE = /^[A-Za-z0-9_-]{1,512}$/;

const safeJson = <T>(value: unknown, fallback: T): T => {
  try {
    return typeof value === "string" ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
};
const cleanText = (value: unknown, max: number): string =>
  typeof value === "string" ? value.normalize("NFC").trim().slice(0, max) : "";
const user = (c: Ctx) => c.get("user") || null;
const json = (c: Ctx, value: unknown, status = 200) =>
  c.json(value, status as never, { "Cache-Control": "no-store" });
const fail = (c: Ctx, error: string, status = 400) => json(c, { error }, status);
const rate = async (uid: string, key: string, limit = 60, windowMs = 60_000) =>
  (await checkRateLimit(getDB(), `notifications:${key}:${uid}`, limit, windowMs, true)).allowed;

function isCategory(value: unknown): value is NotificationCategory {
  return typeof value === "string" && (NOTIFICATION_CATEGORIES as readonly string[]).includes(value);
}

function encodeCursor(row: { created_at: string; id: string }): string {
  return Buffer.from(`${row.created_at}|${row.id}`, "utf8").toString("base64url");
}

function decodeCursor(raw: string | undefined): { createdAt: string; id: string } | null {
  if (!raw || !CURSOR_RE.test(raw)) return null;
  try {
    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    const index = decoded.lastIndexOf("|");
    if (index < 1) return null;
    const createdAt = decoded.slice(0, index);
    const id = decoded.slice(index + 1);
    if (!Number.isFinite(Date.parse(createdAt)) || !ID_RE.test(id)) return null;
    return { createdAt, id };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Preferences
// ---------------------------------------------------------------------------

export interface NotificationPreferences {
  inApp: Record<NotificationCategory, boolean>;
  push: Record<NotificationCategory, boolean>;
  email: Record<NotificationCategory, boolean>;
  digestFrequency: "off" | "daily" | "weekly";
  digestHour: number;
  updatedAt: string | null;
}

const defaultChannelMap = (value: boolean): Record<NotificationCategory, boolean> =>
  Object.fromEntries(NOTIFICATION_CATEGORIES.map((category) => [category, value])) as Record<NotificationCategory, boolean>;

/** Safety and billing are transactional; a member cannot switch them off. */
const LOCKED_CATEGORIES = new Set<NotificationCategory>(["safety", "billing"]);

function defaultPreferences(): NotificationPreferences {
  return {
    inApp: defaultChannelMap(true),
    push: defaultChannelMap(true),
    email: defaultChannelMap(false),
    digestFrequency: "off",
    digestHour: 9,
    updatedAt: null,
  };
}

function mergeChannel(
  target: Record<NotificationCategory, boolean>,
  raw: unknown,
  locked: Set<NotificationCategory>,
): void {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isCategory(key) || typeof value !== "boolean") continue;
    if (locked.has(key)) continue;
    target[key] = value;
  }
}

export async function loadNotificationPreferences(uid: string): Promise<NotificationPreferences> {
  const row = await getDB()
    .prepare(
      "SELECT in_app_json,push_json,email_json,digest_frequency,digest_hour,updated_at FROM notification_preferences WHERE uid=?",
    )
    .bind(uid)
    .first<{
      in_app_json: string;
      push_json: string;
      email_json: string;
      digest_frequency: string;
      digest_hour: number;
      updated_at: string;
    }>();
  const prefs = defaultPreferences();
  if (!row) return prefs;
  mergeChannel(prefs.inApp, safeJson<unknown>(row.in_app_json, {}), LOCKED_CATEGORIES);
  mergeChannel(prefs.push, safeJson<unknown>(row.push_json, {}), LOCKED_CATEGORIES);
  mergeChannel(prefs.email, safeJson<unknown>(row.email_json, {}), LOCKED_CATEGORIES);
  prefs.digestFrequency =
    row.digest_frequency === "daily" || row.digest_frequency === "weekly" ? row.digest_frequency : "off";
  prefs.digestHour = Number.isFinite(Number(row.digest_hour))
    ? Math.max(0, Math.min(23, Math.trunc(Number(row.digest_hour))))
    : 9;
  prefs.updatedAt = row.updated_at || null;
  return prefs;
}

function channelEnabled(
  prefs: NotificationPreferences,
  category: NotificationCategory,
  channel: Channel,
): boolean {
  if (category === "safety" || category === "billing") return true;
  return prefs[channel][category] !== false;
}

/** Recheck preferences when a queued notification is actually delivered. */
export async function canDeliverNotificationPush(uid: string, category: unknown, notificationId: unknown): Promise<boolean> {
  if (!isCategory(category) || typeof notificationId !== "string") return false;
  const notification = await getDB().prepare(`SELECT category FROM notifications
    WHERE id=? AND uid=? AND archived_at IS NULL AND (expires_at IS NULL OR julianday(expires_at)>julianday(?))
      AND (read_at IS NULL OR category IN ('safety','billing'))`)
    .bind(notificationId, uid, nowIso()).first<{ category: string }>();
  return Boolean(notification && notification.category === category)
    && channelEnabled(await loadNotificationPreferences(uid), category, "push");
}

/** Deliver from the stored notification after checking the current email preference. */
export async function deliverNotificationEmail(uid: string, notificationId: string): Promise<boolean> {
  const row = await getDB().prepare(`SELECT n.category,n.title,n.body,n.url,p.email FROM notifications n
    JOIN profiles p ON p.uid=n.uid WHERE n.id=? AND n.uid=? AND n.archived_at IS NULL
      AND (n.expires_at IS NULL OR julianday(n.expires_at)>julianday(?))`)
    .bind(notificationId, uid, nowIso()).first<{ category: string; title: string; body: string; url: string; email: string | null }>();
  if (!row || !isCategory(row.category) || !row.email || !channelEnabled(await loadNotificationPreferences(uid), row.category, "email")) return true;
  const { sendTransactionalEmail } = await import("./mailer.js");
  return sendTransactionalEmail({
    to: row.email, subject: row.title, heading: row.title,
    paragraphs: [row.body || "Open Meetzo to see the details.", row.url ? `Open: ${row.url}` : ""].filter(Boolean),
    idempotencyKey: `notification-email/${notificationId}`,
  });
}

// ---------------------------------------------------------------------------
// Creation
// ---------------------------------------------------------------------------

export interface CreateNotificationInput {
  uid: string;
  category: NotificationCategory;
  kind: string;
  title: string;
  body?: string;
  url?: string;
  imageUrl?: string;
  actorUid?: string;
  entityType?: string;
  entityId?: string;
  dedupeKey?: string;
  priority?: number;
  metadata?: Record<string, unknown>;
  expiresAt?: string;
  /** Defaults to true for everything except message (chat has its own push). */
  push?: boolean;
  pushTitle?: string;
  pushBody?: string;
  /** Explicit transactional email; off by default. */
  email?: boolean;
}

export interface NotificationRow {
  id: string;
  uid: string;
  category: NotificationCategory;
  kind: string;
  title: string;
  body: string;
  url: string;
  imageUrl: string | null;
  actorUid: string | null;
  actorName: string | null;
  actorPhoto: string | null;
  actorVerified: boolean;
  entityType: string | null;
  entityId: string | null;
  priority: number;
  metadata: Record<string, unknown>;
  isOfficial?: boolean;
  readAt: string | null;
  seenAt: string | null;
  archivedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

function parseActorPhoto(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && typeof parsed[0] === "string" && parsed[0].trim()) {
      return parsed[0].trim();
    }
  } catch { /* ignore */ }
  return null;
}

function toNotification(row: Record<string, unknown>): NotificationRow {
  const kind = String(row.kind);
  const metadata = safeJson<Record<string, unknown>>(row.metadata_json, {});
  const isOfficial = Boolean(
    metadata.official === true
    || metadata.highlight === true
    || kind === "broadcast"
    || kind.startsWith("company_")
  );
  const actorPhoto = parseActorPhoto(row.actor_photos);
  const actorVerified = row.actor_verified === "verified" || row.actor_verified === "true" || row.actor_verified === "1";
  return {
    id: String(row.id),
    uid: String(row.uid),
    category: row.category as NotificationCategory,
    kind,
    title: String(row.title || ""),
    body: String(row.body || ""),
    url: String(row.url || ""),
    imageUrl: row.image_url ? String(row.image_url) : actorPhoto,
    actorUid: row.actor_uid ? String(row.actor_uid) : null,
    actorName: row.actor_name ? String(row.actor_name) : null,
    actorPhoto,
    actorVerified,
    entityType: row.entity_type ? String(row.entity_type) : null,
    entityId: row.entity_id ? String(row.entity_id) : null,
    priority: Number(row.priority || 2),
    metadata,
    isOfficial,
    readAt: row.read_at ? String(row.read_at) : null,
    seenAt: row.seen_at ? String(row.seen_at) : null,
    archivedAt: row.archived_at ? String(row.archived_at) : null,
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    createdAt: String(row.created_at),
  };
}

const PUSH_KIND: Record<NotificationCategory, string> = {
  social: "like",
  match: "match",
  message: "chat",
  event: "event",
  meetup: "event",
  safety: "safety_checkin",
  billing: "promotion",
  gamification: "promotion",
  system: "promotion",
};

export async function unreadNotificationCount(uid: string): Promise<number> {
  const row = await getDB()
    .prepare("SELECT COUNT(*) AS count FROM notifications WHERE uid=? AND read_at IS NULL AND archived_at IS NULL")
    .bind(uid)
    .first<{ count: number }>();
  return Number(row?.count || 0);
}

/**
 * Persist one notification and fan it out over realtime + push.
 *
 * Returns `null` when the member has switched this category's inbox channel
 * off. A duplicate (same `dedupeKey`) returns the existing id with
 * `created: false` and never sends a second push.
 */
export async function createNotification(
  input: CreateNotificationInput,
): Promise<{ id: string; created: boolean; unreadCount: number } | null> {
  const uid = cleanText(input.uid, 128);
  const title = cleanText(input.title, 200);
  if (!uid || !title) return null;
  const db = getDB();
  const category: NotificationCategory = isCategory(input.category) ? input.category : "system";
  const prefs = await loadNotificationPreferences(uid);
  if (!channelEnabled(prefs, category, "inApp")) return null;

  const id = crypto.randomUUID();
  const stamp = nowIso();
  const dedupeKey = input.dedupeKey ? cleanText(input.dedupeKey, 200) : null;
  const priority = Math.max(1, Math.min(5, Math.trunc(Number(input.priority) || 2)));
  const metadata = input.metadata && typeof input.metadata === "object" ? input.metadata : {};
  const shouldPush = input.push !== false && category !== "message" && channelEnabled(prefs, category, "push");
  const insert = db
    .prepare(
      `INSERT OR IGNORE INTO notifications
        (id,uid,category,kind,title,body,url,image_url,actor_uid,entity_type,entity_id,dedupe_key,priority,metadata_json,expires_at,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .bind(
      id,
      uid,
      category,
      cleanText(input.kind, 64) || "update",
      title,
      cleanText(input.body, 2000),
      cleanText(input.url, 500),
      input.imageUrl ? cleanText(input.imageUrl, 1000) : null,
      input.actorUid ? cleanText(input.actorUid, 128) : null,
      input.entityType ? cleanText(input.entityType, 64) : null,
      input.entityId ? cleanText(input.entityId, 128) : null,
      dedupeKey,
      priority,
      JSON.stringify(metadata).slice(0, 8000),
      input.expiresAt && Number.isFinite(Date.parse(input.expiresAt)) ? new Date(input.expiresAt).toISOString() : null,
      stamp,
    );
  // Commit the inbox row and its push job together. A deduplicated notification
  // must never enqueue another push, even when two writers race.
  const pushPayload = {
    toUid: uid,
    notificationId: id,
    notificationCategory: category,
    kind: PUSH_KIND[category],
    fromUid: input.actorUid ? cleanText(input.actorUid, 128) : undefined,
    title: cleanText(input.pushTitle, 120) || title,
    body: cleanText(input.pushBody, 240) || cleanText(input.body, 2000),
    url: cleanText(input.url, 500),
  };
  const statements = [insert];
  if (shouldPush) statements.push(db.prepare(`INSERT OR IGNORE INTO durable_jobs
      (id,kind,payload_json,status,attempts,max_attempts,run_at,created_at,updated_at)
      SELECT ?,'push_notify',?,'queued',0,5,?,?,? WHERE EXISTS
        (SELECT 1 FROM notifications WHERE id=?)`)
      .bind(`notification-push:${id}`, JSON.stringify(pushPayload), stamp, stamp, stamp, id));
  if (input.email === true && channelEnabled(prefs, category, "email")) {
    statements.push(db.prepare(`INSERT OR IGNORE INTO durable_jobs
      (id,kind,payload_json,status,attempts,max_attempts,run_at,created_at,updated_at)
      SELECT ?,'notification_email',?,'queued',0,5,?,?,? WHERE EXISTS
        (SELECT 1 FROM notifications WHERE id=?)`)
      .bind(`notification-email:${id}`, JSON.stringify({ toUid: uid, notificationId: id }), stamp, stamp, stamp, id));
  }
  const results = await db.batch(statements);
  const result = results[0];

  if (Number(result.meta?.changes ?? 0) !== 1) {
    const existing = dedupeKey
      ? await db
          .prepare("SELECT id FROM notifications WHERE uid=? AND dedupe_key=?")
          .bind(uid, dedupeKey)
          .first<{ id: string }>()
      : null;
    return existing ? { id: existing.id, created: false, unreadCount: await unreadNotificationCount(uid) } : null;
  }

  const unreadCount = await unreadNotificationCount(uid);
  const kind = cleanText(input.kind, 64) || "update";
  const actorUid = input.actorUid ? cleanText(input.actorUid, 128) : null;
  let actorName: string | null = null;
  let actorPhoto: string | null = null;
  let actorVerified = false;
  if (actorUid) {
    try {
      const actorRow = await db
        .prepare("SELECT full_name, photos, verified FROM profiles WHERE uid=? LIMIT 1")
        .bind(actorUid)
        .first<{ full_name?: string | null; photos?: unknown; verified?: string | null }>();
      if (actorRow) {
        actorName = actorRow.full_name ? String(actorRow.full_name) : null;
        actorPhoto = parseActorPhoto(actorRow.photos);
        actorVerified = actorRow.verified === "verified"
          || actorRow.verified === "true"
          || actorRow.verified === "1";
      }
    } catch {
      // Best-effort avatar enrichment; never fail the notification write.
    }
  }
  const notification: NotificationRow = {
    id,
    uid,
    category,
    kind,
    title,
    body: cleanText(input.body, 2000),
    url: cleanText(input.url, 500),
    imageUrl: input.imageUrl ? cleanText(input.imageUrl, 1000) : actorPhoto,
    actorUid,
    actorName,
    actorPhoto,
    actorVerified,
    entityType: input.entityType ? cleanText(input.entityType, 64) : null,
    entityId: input.entityId ? cleanText(input.entityId, 128) : null,
    priority,
    metadata,
    isOfficial: Boolean(metadata.official === true || metadata.highlight === true || kind === "broadcast" || kind.startsWith("company_")),
    readAt: null,
    seenAt: null,
    archivedAt: null,
    expiresAt: null,
    createdAt: stamp,
  };

  // Realtime first: it is free and immediate for open clients. A closed socket
  // still has the durable row above.
  try {
    publishUserEvent(uid, "notification_created", { notification, unreadCount });
  } catch {
    // Socket fan-out is best-effort; never fail the write because of it.
  }

  return { id, created: true, unreadCount };
}

// ---------------------------------------------------------------------------
// Member endpoints
// ---------------------------------------------------------------------------

async function handleList(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await rate(auth.uid, "list", 120))) return fail(c, "Too many requests. Try again shortly.", 429);

  const url = new URL(c.req.url);
  const limit = Math.max(1, Math.min(50, Number(url.searchParams.get("limit")) || 20));
  const category = url.searchParams.get("category");
  const unreadOnly = url.searchParams.get("unread") === "1" || url.searchParams.get("unread") === "true";
  const includeArchived = url.searchParams.get("archived") === "1";
  const cursor = decodeCursor(url.searchParams.get("cursor") || undefined);

  const where: string[] = ["n.uid=?"];
  const params: unknown[] = [auth.uid];
  if (isCategory(category)) {
    where.push("n.category=?");
    params.push(category);
  }
  if (unreadOnly) where.push("n.read_at IS NULL");
  if (!includeArchived) where.push("n.archived_at IS NULL");
  if (cursor) {
    where.push("(n.created_at < ? OR (n.created_at = ? AND n.id < ?))");
    params.push(cursor.createdAt, cursor.createdAt, cursor.id);
  }
  params.push(limit + 1);

  const rows = await getDB()
    .prepare(
      `SELECT n.*, actor.full_name AS actor_name, actor.photos AS actor_photos, actor.verified AS actor_verified
       FROM notifications n
       LEFT JOIN profiles actor ON actor.uid = n.actor_uid
       WHERE ${where.join(" AND ")}
       ORDER BY n.created_at DESC, n.id DESC LIMIT ?`,
    )
    .bind(...params)
    .all<Record<string, unknown>>();

  const items = (rows.results || []).slice(0, limit).map(toNotification);
  const last = items[items.length - 1];
  const hasMore = (rows.results || []).length > limit;
  const unreadCount = await unreadNotificationCount(auth.uid);
  return json(c, {
    items,
    nextCursor: hasMore && last ? encodeCursor({ created_at: last.createdAt, id: last.id }) : null,
    unreadCount,
  });
}

async function countClaimableRewards(uid: string): Promise<number> {
  try {
    const db = getDB();
    const now = nowIso();
    const today = now.slice(0, 10);
    let total = 0;

    const wallet = await db
      .prepare("SELECT last_daily_bonus_at FROM user_wallets WHERE uid=?")
      .bind(uid)
      .first<{ last_daily_bonus_at: string | null }>();
    if (wallet && String(wallet.last_daily_bonus_at || "").slice(0, 10) !== today) {
      total += 1;
    }

    const challengeRows = await db
      .prepare(
        `SELECT c.criteria_json, c.max_completions, p.progress, p.completions
         FROM challenges c
         JOIN user_challenge_progress p ON p.challenge_id = c.id AND p.uid = ?
         WHERE c.is_active = 1 AND c.starts_at <= ? AND c.ends_at >= ?`,
      )
      .bind(uid, now, now)
      .all<{
        criteria_json: string | null;
        max_completions: number | null;
        progress: number | null;
        completions: number | null;
      }>();

    for (const row of challengeRows.results || []) {
      let target = 1;
      try {
        const parsed = JSON.parse(String(row.criteria_json || "{}")) as { count?: number };
        target = Math.max(1, Number(parsed.count || 1));
      } catch {
        target = 1;
      }
      const progress = Math.max(0, Number(row.progress || 0));
      const completions = Math.max(0, Number(row.completions || 0));
      const maxCompletions = Math.max(1, Number(row.max_completions || 1));
      if (progress >= target && completions < maxCompletions) total += 1;
    }

    return total;
  } catch {
    return 0;
  }
}

async function handleUnread(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const [rows, claimableRewards] = await Promise.all([
    getDB()
      .prepare(
        "SELECT category,COUNT(*) AS count FROM notifications WHERE uid=? AND read_at IS NULL AND archived_at IS NULL GROUP BY category",
      )
      .bind(auth.uid)
      .all<{ category: string; count: number }>(),
    countClaimableRewards(auth.uid),
  ]);
  const byCategory: Record<string, number> = {};
  let total = 0;
  for (const row of rows.results || []) {
    const count = Number(row.count || 0);
    byCategory[row.category] = count;
    total += count;
  }
  return json(c, { total, claimableRewards, menuTotal: total + claimableRewards, byCategory });
}

async function handleRead(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const id = c.req.param("id");
  if (!ID_RE.test(id)) return fail(c, "Notification not found.", 404);
  const stamp = nowIso();
  const result = await getDB()
    .prepare("UPDATE notifications SET read_at=COALESCE(read_at,?),seen_at=COALESCE(seen_at,?) WHERE id=? AND uid=?")
    .bind(stamp, stamp, id, auth.uid)
    .run();
  if (Number(result.meta?.changes ?? 0) !== 1) {
    const exists = await getDB().prepare("SELECT 1 FROM notifications WHERE id=? AND uid=?").bind(id, auth.uid).first();
    if (!exists) return fail(c, "Notification not found.", 404);
  }
  const unreadCount = await unreadNotificationCount(auth.uid);
  publishUserEvent(auth.uid, "notification_read", { id, unreadCount });
  return json(c, { ok: true, unreadCount });
}

async function handleReadAll(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const category = body.category;
  const stamp = nowIso();
  const result = isCategory(category)
    ? await getDB()
        .prepare("UPDATE notifications SET read_at=?,seen_at=? WHERE uid=? AND category=? AND read_at IS NULL")
        .bind(stamp, stamp, auth.uid, category)
        .run()
    : await getDB()
        .prepare("UPDATE notifications SET read_at=?,seen_at=? WHERE uid=? AND read_at IS NULL")
        .bind(stamp, stamp, auth.uid)
        .run();
  const unreadCount = await unreadNotificationCount(auth.uid);
  publishUserEvent(auth.uid, "notifications_read_all", { category: isCategory(category) ? category : null, unreadCount });
  return json(c, { ok: true, marked: Number(result.meta?.changes ?? 0), unreadCount });
}

async function handleSeen(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const id = c.req.param("id");
  if (!ID_RE.test(id)) return fail(c, "Notification not found.", 404);
  const stamp = nowIso();
  const result = await getDB()
    .prepare("UPDATE notifications SET seen_at=COALESCE(seen_at,?) WHERE id=? AND uid=?")
    .bind(stamp, id, auth.uid)
    .run();
  if (Number(result.meta?.changes ?? 0) !== 1) {
    const exists = await getDB().prepare("SELECT 1 FROM notifications WHERE id=? AND uid=?").bind(id, auth.uid).first();
    if (!exists) return fail(c, "Notification not found.", 404);
  }
  return json(c, { ok: true });
}

async function handleArchive(c: Ctx, dismiss = false): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const id = c.req.param("id");
  if (!ID_RE.test(id)) return fail(c, "Notification not found.", 404);
  const stamp = nowIso();
  const result = await getDB()
    .prepare("UPDATE notifications SET archived_at=?,read_at=COALESCE(read_at,?),seen_at=COALESCE(seen_at,?),dismissed_at=COALESCE(dismissed_at,?) WHERE id=? AND uid=?")
    .bind(stamp, stamp, stamp, dismiss ? stamp : null, id, auth.uid)
    .run();
  if (Number(result.meta?.changes ?? 0) !== 1) {
    const exists = await getDB().prepare("SELECT 1 FROM notifications WHERE id=? AND uid=?").bind(id, auth.uid).first();
    if (!exists) return fail(c, "Notification not found.", 404);
  }
  const unreadCount = await unreadNotificationCount(auth.uid);
  publishUserEvent(auth.uid, "notification_archived", { id, unreadCount });
  return json(c, { ok: true, unreadCount });
}

async function handleDelete(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const id = c.req.param("id");
  if (!ID_RE.test(id)) return fail(c, "Notification not found.", 404);
  const result = await getDB().prepare("DELETE FROM notifications WHERE id=? AND uid=?").bind(id, auth.uid).run();
  if (Number(result.meta?.changes ?? 0) !== 1) return fail(c, "Notification not found.", 404);
  const unreadCount = await unreadNotificationCount(auth.uid);
  publishUserEvent(auth.uid, "notification_deleted", { id, unreadCount });
  return json(c, { ok: true, unreadCount });
}

async function handleDeleteBulk(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await rate(auth.uid, "delete_bulk", 30))) return fail(c, "Too many requests. Try again shortly.", 429);
  const body = (await c.req.json().catch(() => ({}))) as { ids?: unknown };
  const ids = Array.isArray(body.ids)
    ? [...new Set(body.ids.filter((id): id is string => typeof id === "string" && ID_RE.test(id)))].slice(0, 100)
    : [];
  if (ids.length === 0) return fail(c, "Select at least one notification.", 400);
  const placeholders = ids.map(() => "?").join(",");
  const result = await getDB()
    .prepare(`DELETE FROM notifications WHERE uid=? AND id IN (${placeholders})`)
    .bind(auth.uid, ...ids)
    .run();
  const deleted = Number(result.meta?.changes ?? 0);
  const unreadCount = await unreadNotificationCount(auth.uid);
  publishUserEvent(auth.uid, "notifications_deleted_bulk", { ids, deleted, unreadCount });
  return json(c, { ok: true, deleted, unreadCount });
}

async function handleDeleteAll(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await rate(auth.uid, "delete_all", 20))) return fail(c, "Too many requests. Try again shortly.", 429);
  const body = (await c.req.json().catch(() => ({}))) as { category?: unknown; archived?: unknown; unread?: unknown };
  const where = ["uid=?"];
  const params: unknown[] = [auth.uid];
  if (isCategory(body.category)) {
    where.push("category=?");
    params.push(body.category);
  }
  if (body.archived !== true) {
    where.push("archived_at IS NULL");
  }
  if (body.unread === true) {
    where.push("read_at IS NULL");
  }
  const result = await getDB()
    .prepare(`DELETE FROM notifications WHERE ${where.join(" AND ")}`)
    .bind(...params)
    .run();
  const deleted = Number(result.meta?.changes ?? 0);
  const unreadCount = await unreadNotificationCount(auth.uid);
  publishUserEvent(auth.uid, "notifications_deleted_all", { category: isCategory(body.category) ? body.category : null, deleted, unreadCount });
  return json(c, { ok: true, deleted, unreadCount });
}

async function handlePreferences(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (c.req.method === "GET") {
    return json(c, await loadNotificationPreferences(auth.uid));
  }
  if (!(await rate(auth.uid, "preferences", 30))) return fail(c, "Too many requests. Try again shortly.", 429);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const prefs = await loadNotificationPreferences(auth.uid);
  mergeChannel(prefs.inApp, body.inApp, LOCKED_CATEGORIES);
  mergeChannel(prefs.push, body.push, LOCKED_CATEGORIES);
  mergeChannel(prefs.email, body.email, LOCKED_CATEGORIES);
  if (body.digestFrequency === "daily" || body.digestFrequency === "weekly" || body.digestFrequency === "off") {
    prefs.digestFrequency = body.digestFrequency;
  }
  if (body.digestHour !== undefined) {
    const hour = Math.trunc(Number(body.digestHour));
    if (Number.isFinite(hour) && hour >= 0 && hour <= 23) prefs.digestHour = hour;
  }
  const stamp = nowIso();
  const db = getDB();
  await db
    .prepare(
      `INSERT INTO notification_preferences(uid,in_app_json,push_json,email_json,digest_frequency,digest_hour,created_at,updated_at)
       VALUES(?,?,?,?,?,?,?,?)
       ON CONFLICT(uid) DO UPDATE SET
         in_app_json=excluded.in_app_json,
         push_json=excluded.push_json,
         email_json=excluded.email_json,
         digest_frequency=excluded.digest_frequency,
         digest_hour=excluded.digest_hour,
         updated_at=excluded.updated_at`,
    )
    .bind(
      auth.uid,
      JSON.stringify(prefs.inApp),
      JSON.stringify(prefs.push),
      JSON.stringify(prefs.email),
      prefs.digestFrequency,
      prefs.digestHour,
      stamp,
      stamp,
    )
    .run();

  // Keep the legacy push document in step. Devices and the existing dispatch
  // path read these keys; leaving them stale made the new screen lie.
  const legacy = await db
    .prepare("SELECT notification_prefs FROM profiles WHERE uid=?")
    .bind(auth.uid)
    .first<{ notification_prefs: string | null }>();
  if (legacy) {
    const doc = safeJson<Record<string, unknown>>(legacy.notification_prefs, {});
    doc.likes = prefs.push.social !== false;
    doc.superLikes = prefs.push.social !== false;
    doc.matches = prefs.push.match !== false;
    doc.messages = prefs.push.message !== false;
    doc.events = prefs.push.event !== false;
    doc.promotions = prefs.push.billing !== false && prefs.push.gamification !== false && prefs.push.system !== false;
    await db.prepare("UPDATE profiles SET notification_prefs=? WHERE uid=?").bind(JSON.stringify(doc), auth.uid).run();
  }

  prefs.updatedAt = stamp;
  return json(c, prefs);
}

// ---------------------------------------------------------------------------
// Admin broadcasts
// ---------------------------------------------------------------------------

const AUDIENCE_SQL: Record<string, string> = {
  all: "1=1",
  premium:
    "p.premium_status='active' AND (p.premium_expires_at IS NULL OR datetime(p.premium_expires_at) > datetime('now'))",
  free:
    "(p.premium_status<>'active' OR (p.premium_expires_at IS NOT NULL AND datetime(p.premium_expires_at) <= datetime('now')))",
  verified: "p.verified='verified'",
  active_7d: "p.last_seen_at IS NOT NULL AND datetime(p.last_seen_at) >= datetime('now','-7 days')",
  inactive_30d: "(p.last_seen_at IS NULL OR datetime(p.last_seen_at) < datetime('now','-30 days'))",
};

async function handleBroadcastCreate(c: Ctx): Promise<Response> {
  const access = await requireAdminAccess(c, "admin");
  if (!access) return fail(c, "Admin access required.", 403);
  if (!(await rate(access.uid, "broadcast", 10, 60_000))) return fail(c, "Too many broadcasts. Try again shortly.", 429);

  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const title = cleanText(body.title, 160);
  const message = cleanText(body.body, 2000);
  const url = cleanText(body.url, 500);
  const category = isCategory(body.category) ? body.category : "system";
  const audience = typeof body.audience === "string" && AUDIENCE_SQL[body.audience] ? body.audience : "all";
  if (title.length < 3 || !message) return fail(c, "A title and message are required.");
  if (url && !/^\/[A-Za-z0-9/_-]{0,400}$/.test(url)) return fail(c, "Use an in-app path for the link.");

  const db = getDB();
  const countRow = await db
    .prepare(`SELECT COUNT(*) AS count FROM profiles p WHERE ${AUDIENCE_SQL[audience]}`)
    .first<{ count: number }>();
  const recipientCount = Number(countRow?.count || 0);
  const id = crypto.randomUUID();
  const stamp = nowIso();
  await db.batch([
    db
      .prepare(
        `INSERT INTO notification_broadcasts(id,actor_uid,title,body,url,category,audience,status,recipient_count,delivered_count,created_at)
         VALUES(?,?,?,?,?,?,?,'queued',?,0,?)`,
      )
      .bind(id, access.uid, title, message, url, category, audience, recipientCount, stamp),
    db
      .prepare(
        "INSERT INTO admin_audit_log(actor_uid,actor_role,action,target_type,target_id,detail,created_at) VALUES(?,?,?,?,?,?,?)",
      )
      .bind(
        access.uid,
        access.role,
        "notification_broadcast_created",
        "notification_broadcast",
        id,
        `${audience} / ${category} / ${recipientCount} recipients`,
        stamp,
      ),
  ]);

  return json(c, { id, status: "queued", recipientCount, audience, category }, 201);
}

async function handleBroadcastList(c: Ctx): Promise<Response> {
  const access = await requireAdminAccess(c);
  if (!access) return fail(c, "Admin access required.", 403);
  const rows = await getDB()
    .prepare(
      `SELECT id,actor_uid,title,body,url,category,audience,status,recipient_count,delivered_count,created_at,sent_at
       FROM notification_broadcasts ORDER BY created_at DESC LIMIT 50`,
    )
    .all<Record<string, unknown>>();
  return json(c, { items: rows.results || [] });
}

async function handleBroadcastCancel(c: Ctx): Promise<Response> {
  const access = await requireAdminAccess(c, "admin");
  if (!access) return fail(c, "Admin access required.", 403);
  const id = c.req.param("id");
  if (!ID_RE.test(id)) return fail(c, "Broadcast not found.", 404);
  const stamp = nowIso();
  const result = await getDB()
    .prepare("UPDATE notification_broadcasts SET status='cancelled' WHERE id=? AND status IN ('queued','sending')")
    .bind(id)
    .run();
  if (Number(result.meta?.changes ?? 0) !== 1) return fail(c, "Only queued or sending broadcasts can be cancelled.", 409);
  await getDB()
    .prepare(
      "INSERT INTO admin_audit_log(actor_uid,actor_role,action,target_type,target_id,detail,created_at) VALUES(?,?,?,?,?,?,?)",
    )
    .bind(access.uid, access.role, "notification_broadcast_cancelled", "notification_broadcast", id, "", stamp)
    .run();
  return json(c, { ok: true });
}

// ---------------------------------------------------------------------------
// Worker jobs (called from ecosystemWorkers)
// ---------------------------------------------------------------------------

/**
 * Fan out queued broadcasts in bounded batches.
 *
 * The `dedupe_key` makes the fan-out idempotent: a worker restart, an overlapping
 * sweep or a cancelled broadcast cannot deliver the same card twice.
 */
export async function processNotificationBroadcasts(now = Date.now()): Promise<{ count: number; degraded: boolean }> {
  const db = getDB();
  const current = new Date(now).toISOString();
  const stale = new Date(now - 5 * 60_000).toISOString();
  const claimed = await db
    .prepare(
      `UPDATE notification_broadcasts SET status='sending'
       WHERE id IN (
         SELECT id FROM notification_broadcasts
         WHERE status='queued' OR (status='sending' AND created_at<=?)
         ORDER BY created_at LIMIT 1
       ) RETURNING id,title,body,url,category,audience`,
    )
    .bind(stale)
    .all<{ id: string; title: string; body: string; url: string; category: string; audience: string }>();
  const broadcast = (claimed.results || [])[0];
  if (!broadcast) return { count: 0, degraded: false };

  const audienceSql = AUDIENCE_SQL[broadcast.audience] || AUDIENCE_SQL.all;
  const dedupe = `broadcast:${broadcast.id}`;
  const recipients = await db
    .prepare(
      `SELECT p.uid FROM profiles p
       WHERE ${audienceSql}
         AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.uid=p.uid AND n.dedupe_key=?)
       LIMIT 400`,
    )
    .bind(dedupe)
    .all<{ uid: string }>();

  const stamp = nowIso();
  const category = isCategory(broadcast.category) ? broadcast.category : "system";
  let inserted = 0;
  const insertedUids: string[] = [];
  const statements: ReturnType<typeof db.prepare>[] = [];
  const broadcastMetadata = JSON.stringify({
    official: true,
    highlight: true,
    badge: "Meetzo Official",
    accent: "gold",
    broadcastId: broadcast.id,
  });
  for (const row of recipients.results || []) {
    const notificationId = crypto.randomUUID();
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO notifications
            (id,uid,category,kind,title,body,url,dedupe_key,priority,metadata_json,created_at)
           VALUES(?,?,?,'broadcast',?,?,?,?,5,?,?)`,
        )
        .bind(notificationId, row.uid, category, broadcast.title, broadcast.body, broadcast.url, dedupe, broadcastMetadata, stamp),
      db.prepare(`INSERT OR IGNORE INTO durable_jobs
        (id,kind,payload_json,status,attempts,max_attempts,run_at,created_at,updated_at)
        SELECT ?,'push_notify',?,'queued',0,5,?,?,? WHERE EXISTS
          (SELECT 1 FROM notifications WHERE id=?)`)
        .bind(`notification-push:${notificationId}`, JSON.stringify({
          toUid: row.uid, notificationId, notificationCategory: category,
          kind: PUSH_KIND[category], title: broadcast.title, body: broadcast.body, url: broadcast.url,
        }), stamp, stamp, stamp, notificationId),
    );
  }
  if (statements.length) {
    const results = await db.batch(statements);
    results.forEach((result, index) => {
      if (index % 2 !== 0) return;
      if (Number(result.meta?.changes ?? 0) > 0) {
        inserted++;
        const uid = recipients.results?.[index / 2]?.uid;
        if (uid) insertedUids.push(uid);
      }
    });
  }

  const remaining = await db
    .prepare(
      `SELECT COUNT(*) AS count FROM profiles p
       WHERE ${audienceSql} AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.uid=p.uid AND n.dedupe_key=?)`,
    )
    .bind(dedupe)
    .first<{ count: number }>();
  const left = Number(remaining?.count || 0);
  await db
    .prepare(
      `UPDATE notification_broadcasts SET delivered_count=delivered_count+?,status=?,sent_at=?
       WHERE id=?`,
    )
    .bind(inserted, left > 0 ? "sending" : "sent", left > 0 ? null : stamp, broadcast.id)
    .run();

  // Nudge open sockets so the inbox badge moves without a refresh.
  if (inserted > 0) {
    for (const uid of insertedUids) {
      try {
        publishUserEvent(uid, "notification_created", { broadcastId: broadcast.id, unread: true });
      } catch {
        // best-effort
      }
    }
  }

  return { count: inserted, degraded: false };
}

/** One digest per member per period, built from unread inbox rows. */
export async function processNotificationDigests(now = Date.now()): Promise<{ count: number; degraded: boolean }> {
  const db = getDB();
  const current = new Date(now);
  const stamp = current.toISOString();
  const rows = await db
    .prepare(
      `SELECT p.uid,p.digest_frequency,p.digest_hour,p.last_digest_at
       FROM notification_preferences p
       WHERE p.digest_frequency<>'off'
         AND (p.last_digest_at IS NULL OR p.last_digest_at<=?)
       ORDER BY p.last_digest_at LIMIT 200`,
    )
    .bind(new Date(now - 24 * 60 * 60_000).toISOString())
    .all<{ uid: string; digest_frequency: string; digest_hour: number; last_digest_at: string | null }>();

  let count = 0;
  for (const row of rows.results || []) {
    const weekly = row.digest_frequency === "weekly";
    const periodMs = weekly ? 7 * 86_400_000 : 86_400_000;
    const last = row.last_digest_at ? Date.parse(row.last_digest_at) : 0;
    if (Number.isFinite(last) && now - last < periodMs) continue;
    if (current.getUTCHours() < Number(row.digest_hour || 9)) continue;
    const since = new Date(Math.max(last || 0, now - periodMs)).toISOString();
    const unread = await db
      .prepare(
        "SELECT COUNT(*) AS count FROM notifications WHERE uid=? AND read_at IS NULL AND archived_at IS NULL AND created_at>=?",
      )
      .bind(row.uid, since)
      .first<{ count: number }>();
    const total = Number(unread?.count || 0);
    if (total > 0) {
      const result = await createNotification({
        uid: row.uid,
        category: "system",
        kind: "digest",
        title: weekly ? "Your weekly Meetzo digest" : "Your daily Meetzo digest",
        body: `${total} update${total === 1 ? "" : "s"} are waiting in your inbox.`,
        url: "/notifications",
        dedupeKey: `digest:${row.uid}:${weekly ? "w" : "d"}:${stamp.slice(0, 10)}`,
        priority: 1,
        metadata: { unread: total, period: weekly ? "weekly" : "daily" },
      });
      if (result?.created) count++;
    }
    await db
      .prepare("UPDATE notification_preferences SET last_digest_at=?,updated_at=? WHERE uid=?")
      .bind(stamp, stamp, row.uid)
      .run();
  }
  return { count, degraded: false };
}

/** Retention sweep. Bounded so one huge inbox cannot stall the worker loop. */
export async function processNotificationRetention(now = Date.now()): Promise<{ count: number; degraded: boolean }> {
  const db = getDB();
  const stamp = new Date(now).toISOString();
  const readCutoff = new Date(now - 120 * 86_400_000).toISOString();
  const hardCutoff = new Date(now - 365 * 86_400_000).toISOString();
  const expired = await db
    .prepare(
      `DELETE FROM notifications WHERE id IN (
         SELECT id FROM notifications
         WHERE (expires_at IS NOT NULL AND expires_at<=?)
            OR (read_at IS NOT NULL AND created_at<=?)
            OR created_at<=?
         LIMIT 500
       )`,
    )
    .bind(stamp, readCutoff, hardCutoff)
    .run();
  const removed = Number(expired.meta?.changes ?? 0);
  // Broadcast ledgers are kept for audit; the delivered notification rows above
  // are the member-visible copy.
  await db
    .prepare("DELETE FROM notification_broadcasts WHERE status IN ('sent','cancelled') AND created_at<=?")
    .bind(new Date(now - 400 * 86_400_000).toISOString())
    .run()
    .catch(() => {});
  return { count: removed, degraded: false };
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

export function registerNotificationRoutes(app: any): void {
  // Static paths first: Hono matches in registration order and `/unread-count`
  // must not be swallowed by `/:id`.
  app.get("/api/notifications", handleList);
  app.get("/api/notifications/unread-count", handleUnread);
  app.get("/api/notifications/preferences", handlePreferences);
  app.put("/api/notifications/preferences", handlePreferences);
  app.post("/api/notifications/read-all", handleReadAll);
  app.post("/api/notifications/delete-selected", handleDeleteBulk);
  app.post("/api/notifications/delete-all", handleDeleteAll);
  app.post("/api/notifications/:id/read", handleRead);
  app.post("/api/notifications/:id/seen", handleSeen);
  app.post("/api/notifications/:id/archive", (c) => handleArchive(c));
  app.post("/api/notifications/:id/dismiss", (c) => handleArchive(c, true));
  app.delete("/api/notifications/:id", handleDelete);

  app.post("/api/admin/notifications/broadcast", handleBroadcastCreate);
  app.get("/api/admin/notifications/broadcasts", handleBroadcastList);
  app.post("/api/admin/notifications/broadcasts/:id/cancel", handleBroadcastCancel);
}
