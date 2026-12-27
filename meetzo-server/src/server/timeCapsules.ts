/** Time capsules: messages revealed to their recipient at a chosen time. */
import crypto from "node:crypto";
import type { Context } from "hono";
import { getDB, getPhotos, checkRateLimit, err, json, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { createNotification } from "./notifications.js";

type Ctx = Context<{ Variables: AppVariables }>;
type CapsuleRow = {
  id: string; sender_uid: string; recipient_uid: string; space_id: string | null;
  title: string; message: string; media_key: string | null; media_type: string | null;
  theme: string; unlock_at: string; status: string; delivered_at: string | null;
  opened_at: string | null; reaction: string | null; reaction_at: string | null;
  sender_archived: number; recipient_archived: number; cancelled_at: string | null;
  created_at: string; updated_at: string;
};
const MAX_MESSAGE = 10_000;
const MAX_TITLE = 100;
const MAX_MEDIA = 8 * 1024 * 1024;
const THEMES = new Set(["rose", "ocean", "sunset", "lavender", "forest", "midnight"]);
const REACTIONS = new Set(["heart", "laugh", "wow", "sad", "thumbs_up", "celebrate"]);
const MIME_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

async function cancelSealedCapsule(id: string, mediaKey: string | null, stamp: string, dueAt?: string): Promise<boolean> {
  const db = getDB();
  const results = await db.batch([
    db.prepare(`UPDATE time_capsules SET status='cancelled',cancelled_at=?,updated_at=?,media_key=NULL,media_type=NULL
      WHERE id=? AND status='sealed' AND media_key IS ? AND (? IS NULL OR unlock_at<=?)`)
      .bind(stamp, stamp, id, mediaKey, dueAt ?? null, dueAt ?? null),
    ...(mediaKey ? [db.prepare(`INSERT OR IGNORE INTO durable_jobs
      (id,kind,payload_json,status,attempts,max_attempts,run_at,created_at,updated_at)
      SELECT ?,'media_delete',?,'queued',0,10,?,?,? WHERE changes()=1`)
      .bind(`media-delete:${crypto.createHash("sha256").update(mediaKey).digest("hex")}`,
        JSON.stringify({ key: mediaKey }), stamp, stamp, stamp)] : []),
  ]);
  return Number(results[0].meta?.changes) === 1;
}
const IDEAS = [
  { id: "future-self", category: "future", prompt: "What do you hope your future self remembers about today?" },
  { id: "first-date", category: "connection", prompt: "What moment from getting to know each other would you like to remember?" },
  { id: "small-joy", category: "today", prompt: "What small thing made you smile today?" },
  { id: "promise", category: "future", prompt: "What is one kind promise you want to keep for yourself?" },
  { id: "anniversary", category: "connection", prompt: "Write to the version of you two that celebrates one year together." },
  { id: "gratitude", category: "today", prompt: "List five things you are grateful for today, however ordinary." },
  { id: "fear-bucket", category: "growth", prompt: "What are you afraid of right now, and what would you tell a friend feeling the same?" },
  { id: "dream-life", category: "future", prompt: "Describe an ordinary Tuesday in the life you want to live in five years." },
  { id: "letter-them", category: "connection", prompt: "Say the thing you are glad you did not have to say out loud yet." },
  { id: "milestone", category: "growth", prompt: "Mark the milestone you are proud of that nobody else noticed." },
  { id: "season", category: "today", prompt: "What does this season of your life feel like, in three sentences?" },
  { id: "tradition", category: "connection", prompt: "Describe a small ritual you want the two of you to keep forever." },
];

function uid(c: Ctx): string | null { return c.get("user")?.uid || null; }
function origin(c: Ctx): string | null { return c.req.header("origin") || null; }
function safeJson<T>(value: unknown, fallback: T): T {
  try { return typeof value === "string" ? JSON.parse(value) as T : fallback; } catch { return fallback; }
}
function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function responseError(c: Ctx, message: string, status = 400): Response { return err(message, status, origin(c)); }
function responseJson<T>(c: Ctx, data: T, status = 200): Response { return json(data, status, origin(c)); }

/** Advance due capsules idempotently; called on reads and by the maintenance worker. */
export async function processDueTimeCapsules(limit = 500): Promise<number> {
  const now = nowIso();
  const due = await getDB().prepare(`SELECT id,recipient_uid,title,sender_uid,media_key FROM time_capsules WHERE status='sealed' AND unlock_at<=? ORDER BY unlock_at LIMIT ?`)
    .bind(now, Math.max(1, Math.min(5000, Math.trunc(limit)))).all<{ id: string; recipient_uid: string; title: string; sender_uid: string; media_key: string | null }>();
  let changed = 0;
  for (const row of due.results || []) {
    // A block in either direction at delivery time cancels the capsule:
    // the content must never surface for someone the sender now refuses.
    const blocked = await getDB().prepare("SELECT 1 AS blocked FROM blocks WHERE (blocker_uid = ? AND blocked_uid = ?) OR (blocker_uid = ? AND blocked_uid = ?) LIMIT 1")
      .bind(row.sender_uid, row.recipient_uid, row.recipient_uid, row.sender_uid).first();
    if (blocked) {
      if (await cancelSealedCapsule(row.id, row.media_key, now, now)) {
        changed++;
        await getDB().prepare("INSERT INTO time_capsule_events(capsule_id,actor_uid,action,created_at) VALUES(?,NULL,'cancelled_block',?)")
          .bind(row.id, now).run();
      }
      continue;
    }
    const result = await getDB().prepare(`UPDATE time_capsules SET status='delivered',delivered_at=?,updated_at=? WHERE id=? AND status='sealed' AND unlock_at<=?`)
      .bind(now, now, row.id, now).run();
    if (Number(result.meta?.changes || 0) > 0) {
      changed++;
      await getDB().prepare("INSERT INTO time_capsule_events(capsule_id,actor_uid,action,created_at) VALUES(?,NULL,'delivered',?)")
        .bind(row.id, now).run();
      await createNotification({
        uid: row.recipient_uid, category: "match", kind: "capsule_unlocked",
        title: "A time capsule is ready to open",
        body: ["A time capsule sealed for you: ", row.title.slice(0, 120)].join(""),
        url: `/capsules?capsule=${encodeURIComponent(row.id)}`,
        actorUid: row.sender_uid, entityType: "time_capsule", entityId: row.id,
        dedupeKey: `time-capsule:delivered:${row.id}`, priority: 3,
        metadata: { capsuleId: row.id },
      }).catch((error) => console.warn("[time_capsule] delivery notification failed", error instanceof Error ? error.name : "unknown"));
    }
  }
  return changed;
}

async function getCapsule(id: string): Promise<CapsuleRow | null> {
  return getDB().prepare("SELECT * FROM time_capsules WHERE id=?").bind(id).first<CapsuleRow>();
}
async function isCurrentMatch(matchId: string, a: string, b: string): Promise<boolean> {
  const match = await getDB().prepare("SELECT users FROM matches WHERE id=?").bind(matchId).first<{ users: string }>();
  if (!match) return false;
  const members = safeJson<string[]>(match.users, []);
  if (!members.includes(a) || !members.includes(b) || a === b) return false;
  const blocked = await getDB().prepare("SELECT 1 AS blocked FROM blocks WHERE (blocker_uid=? AND blocked_uid=?) OR (blocker_uid=? AND blocked_uid=?) LIMIT 1")
    .bind(a, b, b, a).first();
  return !blocked;
}
async function person(id: string): Promise<{ uid: string; name: string; photo: string | null }> {
  const row = await getDB().prepare("SELECT full_name,photos FROM profiles WHERE uid=?").bind(id)
    .first<{ full_name: string | null; photos: string | null }>();
  const photos = safeJson<unknown[]>(row?.photos, []);
  const photo = typeof photos[0] === "string" ? photos[0] : null;
  return { uid: id, name: row?.full_name?.trim() || "Meetzo member", photo };
}
async function present(row: CapsuleRow, viewer: string): Promise<Record<string, unknown>> {
  const isSender = row.sender_uid === viewer;
  const isRecipient = row.recipient_uid === viewer;
  const [sender, recipient] = await Promise.all([person(row.sender_uid), person(row.recipient_uid)]);
  const unlocked = row.status === "delivered" || row.status === "opened";
  const locked = !unlocked && isRecipient && !isSender;
  return {
    id: row.id, title: row.title, theme: row.theme, unlockAt: row.unlock_at,
    status: row.status, deliveredAt: row.delivered_at, openedAt: row.opened_at,
    reaction: isSender ? row.reaction : null, reactionAt: isSender ? row.reaction_at : null,
    createdAt: row.created_at, updatedAt: row.updated_at, spaceId: row.space_id,
    sender, recipient, isSender, isRecipient, locked,
    unlockDue: unlocked, canOpen: isRecipient && row.status === "delivered",
    canEdit: isSender && row.status === "sealed", canCancel: isSender && row.status === "sealed",
    canReact: isRecipient && row.status === "opened", hasMedia: Boolean(row.media_key),
    ...(unlocked || isSender ? { message: row.message } : {}),
  };
}
async function loadAuthorized(c: Ctx, id: string, options: { allowCancelled?: boolean } = {}): Promise<{ row: CapsuleRow; viewer: string } | Response> {
  const viewer = uid(c);
  if (!viewer) return responseError(c, "Authentication required", 401);
  const row = await getCapsule(id);
  if (!row || (row.sender_uid !== viewer && row.recipient_uid !== viewer) || (!options.allowCancelled && row.status === "cancelled")) {
    return responseError(c, "Capsule not found", 404);
  }
  return { row, viewer };
}
function isResponse(value: unknown): value is Response { return value instanceof Response; }
async function event(id: string, actor: string, action: string): Promise<void> {
  await getDB().prepare("INSERT INTO time_capsule_events(capsule_id,actor_uid,action,created_at) VALUES(?,?,?,?)")
    .bind(id, actor, action, nowIso()).run();
}

async function list(c: Ctx): Promise<Response> {
  const viewer = uid(c);
  if (!viewer) return responseError(c, "Authentication required", 401);
  await processDueTimeCapsules();
  const box = ["inbox", "sent", "all"].includes(c.req.query("box") || "") ? c.req.query("box")! : "inbox";
  const status = c.req.query("status") || "";
  const limit = Math.max(1, Math.min(100, Number.parseInt(c.req.query("limit") || "30", 10) || 30));
  const offset = Math.max(0, Math.min(100_000, Number.parseInt(c.req.query("offset") || "0", 10) || 0));
  const boxWhere = box === "sent" ? "sender_uid=? AND sender_archived=0" : box === "inbox" ? "recipient_uid=? AND recipient_archived=0" : "(sender_uid=? AND sender_archived=0) OR (recipient_uid=? AND recipient_archived=0)";
  const params: unknown[] = box === "all" ? [viewer, viewer] : [viewer];
  const where = status && ["sealed", "delivered", "opened", "cancelled"].includes(status) ? `(${boxWhere}) AND status=?` : `(${boxWhere})`;
  if (where.endsWith("status=?")) params.push(status);
  const [rows, countRows, countsRows] = await Promise.all([
    getDB().prepare(`SELECT * FROM time_capsules WHERE ${where} ORDER BY unlock_at DESC LIMIT ? OFFSET ?`).bind(...params, limit, offset).all<CapsuleRow>(),
    getDB().prepare(`SELECT COUNT(*) AS total FROM time_capsules WHERE ${where}`).bind(...params).first<{ total: number }>(),
    getDB().prepare(`SELECT
      SUM(CASE WHEN sender_uid=? AND status='sealed' AND sender_archived=0 THEN 1 ELSE 0 END) AS sealed_sent,
      SUM(CASE WHEN recipient_uid=? AND status='sealed' AND recipient_archived=0 THEN 1 ELSE 0 END) AS sealed_received,
      SUM(CASE WHEN recipient_uid=? AND status='delivered' AND recipient_archived=0 THEN 1 ELSE 0 END) AS awaiting_open,
      SUM(CASE WHEN (sender_uid=? OR recipient_uid=?) AND status='opened' THEN 1 ELSE 0 END) AS opened
      FROM time_capsules`).bind(viewer, viewer, viewer, viewer, viewer).first<Record<string, number>>(),
  ]);
  const items = await Promise.all((rows.results || []).map((row) => present(row, viewer)));
  const total = Number(countRows?.total || 0);
  return responseJson(c, { items, total, nextOffset: offset + items.length < total ? offset + items.length : null,
    counts: { sealedSent: Number(countsRows?.sealed_sent || 0), sealedReceived: Number(countsRows?.sealed_received || 0), awaitingOpen: Number(countsRows?.awaiting_open || 0), opened: Number(countsRows?.opened || 0) } });
}

async function stats(c: Ctx): Promise<Response> {
  const viewer = uid(c);
  if (!viewer) return responseError(c, "Authentication required", 401);
  await processDueTimeCapsules();
  const r = await getDB().prepare(`SELECT
    SUM(CASE WHEN sender_uid=? AND status='sealed' THEN 1 ELSE 0 END) AS sealed_sent,
    SUM(CASE WHEN sender_uid=? AND status='delivered' THEN 1 ELSE 0 END) AS delivered_sent,
    SUM(CASE WHEN recipient_uid=? AND status='sealed' THEN 1 ELSE 0 END) AS sealed_received,
    SUM(CASE WHEN recipient_uid=? AND status='delivered' THEN 1 ELSE 0 END) AS awaiting_open,
    SUM(CASE WHEN recipient_uid=? AND status='opened' THEN 1 ELSE 0 END) AS opened_received,
    SUM(CASE WHEN sender_uid=? AND reaction IS NOT NULL THEN 1 ELSE 0 END) AS reacted
    FROM time_capsules WHERE sender_uid=? OR recipient_uid=?`).bind(viewer, viewer, viewer, viewer, viewer, viewer, viewer, viewer)
    .first<Record<string, number>>();
  const next = await getDB().prepare("SELECT unlock_at,title FROM time_capsules WHERE recipient_uid=? AND status='sealed' AND recipient_archived=0 ORDER BY unlock_at LIMIT 1")
    .bind(viewer).first<{ unlock_at: string; title: string }>();
  const recent = await getDB().prepare("SELECT id,title,status,unlock_at,updated_at FROM time_capsules WHERE sender_uid=? OR recipient_uid=? ORDER BY updated_at DESC LIMIT 5")
    .bind(viewer, viewer).all<Record<string, unknown>>();
  return responseJson(c, { stats: { sealedSent: Number(r?.sealed_sent || 0), deliveredSent: Number(r?.delivered_sent || 0), sealedReceived: Number(r?.sealed_received || 0), awaitingOpen: Number(r?.awaiting_open || 0), openedReceived: Number(r?.opened_received || 0), reacted: Number(r?.reacted || 0), nextUnlockAt: next?.unlock_at || null, nextUnlockTitle: next?.title || null }, ideas: IDEAS, recent: recent.results || [] });
}

export const registerTimeCapsuleRoutes = registerTimeCapsulesRoutes;

export function registerTimeCapsulesRoutes(app: any): void {
  app.get("/api/capsules", list);
  app.get("/api/capsules/stats", stats);
  app.get("/api/capsules/ideas", (c: Ctx) => {
    const category = c.req.query("category");
    const ideas = category ? IDEAS.filter((idea) => idea.category === category) : IDEAS;
    return responseJson(c, { ideas, categories: [...new Set(IDEAS.map((idea) => idea.category))] });
  });
  app.get("/api/capsules/:id", async (c: Ctx) => {
    const loaded = await loadAuthorized(c, c.req.param("id"), { allowCancelled: true });
    if (isResponse(loaded)) return loaded;
    return responseJson(c, { capsule: await present(loaded.row, loaded.viewer) });
  });
  app.post("/api/capsules", async (c: Ctx) => {
    const sender = uid(c);
    if (!sender) return responseError(c, "Authentication required", 401);
    const throttle = await checkRateLimit(getDB(), `capsule:create:${sender}`, 10, 60 * 60 * 1000);
    if (!throttle.allowed) return responseError(c, "You have sealed your capsules for this hour. Try again later.", 429);
    const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return responseError(c, "Invalid request body");
    const title = clean(body.title, MAX_TITLE), message = clean(body.message, MAX_MESSAGE);
    const unlockTime = typeof body.unlockAt === "string" ? Date.parse(body.unlockAt) : NaN;
    if (!title || !message) return responseError(c, "Add a title and a message before sealing.");
    if (!Number.isFinite(unlockTime) || unlockTime < Date.now() + 60_000 || unlockTime > Date.now() + 10 * 365 * 86400_000) return responseError(c, "Choose an unlock date at least one minute from now and within ten years.");
    const theme = THEMES.has(String(body.theme)) ? String(body.theme) : "rose";
    let recipient = sender;
    let matchId: string | null = null;
    const spaceId = typeof body.spaceId === "string" && body.spaceId.trim() ? body.spaceId.trim() : null;
    if (spaceId) {
      const space = await getDB().prepare(`SELECT s.match_id,s.status,m.uid AS recipient_uid FROM couple_spaces s
        JOIN couple_members mine ON mine.space_id=s.id AND mine.uid=?
        JOIN couple_members m ON m.space_id=s.id AND m.uid<>?
        WHERE s.id=?`).bind(sender, sender, spaceId).first<{ match_id: string; status: string; recipient_uid: string }>();
      if (!space || space.status !== "active") return responseError(c, "Choose an active couple space you belong to.", 403);
      recipient = space.recipient_uid;
      matchId = space.match_id;
      if (typeof body.matchId === "string" && body.matchId !== matchId) return responseError(c, "The selected match does not belong to this couple space.");
      if (!(await isCurrentMatch(matchId, sender, recipient))) return responseError(c, "This couple space is no longer connected to a current match.", 403);
    } else if (typeof body.matchId === "string" && body.matchId.trim()) {
      matchId = body.matchId.trim();
      const match = await getDB().prepare("SELECT users FROM matches WHERE id=?").bind(matchId).first<{ users: string }>();
      const members = safeJson<string[]>(match?.users, []);
      recipient = members.find((member) => member !== sender) || "";
      if (!recipient || !(await isCurrentMatch(matchId, sender, recipient))) return responseError(c, "Choose one of your current, unblocked matches.", 403);
    } else if (typeof body.recipientUid === "string" && body.recipientUid.trim()) {
      const requested = body.recipientUid.trim();
      if (requested === sender) {
        // A letter to one's future self: no match required.
        recipient = sender;
        matchId = null;
      } else {
      const match = await getDB().prepare(`SELECT mp1.match_id AS id FROM match_participants mp1
        JOIN match_participants mp2 ON mp2.match_id = mp1.match_id AND mp2.uid = ?
        WHERE mp1.uid = ? LIMIT 1`).bind(requested, sender).first<{ id: string }>();
      if (!match) return responseError(c, "Choose a current match as the recipient.", 403);
      if (!(await isCurrentMatch(match.id, sender, requested))) return responseError(c, "That match is no longer available.", 403);
      recipient = requested;
      matchId = match.id;
      }
    }
    const now = nowIso(), id = crypto.randomUUID();
    await getDB().prepare(`INSERT INTO time_capsules(id,sender_uid,recipient_uid,space_id,title,message,theme,unlock_at,status,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,'sealed',?,?)`).bind(id, sender, recipient, spaceId, title, message, theme, new Date(unlockTime).toISOString(), now, now).run();
    await event(id, sender, "sealed");
    const row = await getCapsule(id);
    return responseJson(c, { capsule: await present(row!, sender) }, 201);
  });
  app.patch("/api/capsules/:id", async (c: Ctx) => {
    const loaded = await loadAuthorized(c, c.req.param("id"));
    if (isResponse(loaded)) return loaded;
    const { row, viewer } = loaded;
    if (row.sender_uid !== viewer) return responseError(c, "Only the sender can edit this capsule.", 403);
    if (row.status !== "sealed") return responseError(c, "Only a sealed capsule you sent can be edited.", 409);
    const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return responseError(c, "Invalid request body");
    const title = body.title === undefined ? row.title : clean(body.title, MAX_TITLE);
    const message = body.message === undefined ? row.message : clean(body.message, MAX_MESSAGE);
    const unlockTime = body.unlockAt === undefined ? Date.parse(row.unlock_at) : typeof body.unlockAt === "string" ? Date.parse(body.unlockAt) : NaN;
    const theme = body.theme === undefined ? row.theme : String(body.theme);
    if (!title || !message || !Number.isFinite(unlockTime) || unlockTime < Date.now() + 60_000 || unlockTime > Date.now() + 10 * 365 * 86400_000 || !THEMES.has(theme)) return responseError(c, "Check the title, message, theme, and future unlock date.");
    const now = nowIso();
    await getDB().prepare("UPDATE time_capsules SET title=?,message=?,theme=?,unlock_at=?,updated_at=? WHERE id=? AND sender_uid=? AND status='sealed'")
      .bind(title, message, theme, new Date(unlockTime).toISOString(), now, row.id, viewer).run();
    await event(row.id, viewer, "edited");
    return responseJson(c, { capsule: await present((await getCapsule(row.id))!, viewer) });
  });
  app.delete("/api/capsules/:id", async (c: Ctx) => {
    const loaded = await loadAuthorized(c, c.req.param("id"));
    if (isResponse(loaded)) return loaded;
    const { row, viewer } = loaded;
    if (row.sender_uid !== viewer) return responseError(c, "Only the sender can withdraw this capsule.", 403);
    const now = nowIso();
    if (row.status !== "sealed") return responseError(c, "A delivered capsule can no longer be withdrawn.", 409);
    if (!(await cancelSealedCapsule(row.id, row.media_key, now))) return responseError(c, "The capsule changed. Refresh and try again.", 409);
    await event(row.id, viewer, "cancelled");
    return responseJson(c, { ok: true, status: "cancelled" });
  });
  app.post("/api/capsules/:id/open", async (c: Ctx) => {
    const loaded = await loadAuthorized(c, c.req.param("id"));
    if (isResponse(loaded)) return loaded;
    const { row, viewer } = loaded;
    await processDueTimeCapsules();
    const current = await getCapsule(row.id);
    if (current?.recipient_uid !== viewer) return responseError(c, "Only the recipient can open this capsule.", 403);
    if (current.status === "sealed") return responseError(c, "This capsule is still sealed until its unlock date.", 409);
    if (current.status !== "opened") {
      const now = nowIso();
      await getDB().prepare("UPDATE time_capsules SET status='opened',opened_at=?,updated_at=? WHERE id=? AND status='delivered'").bind(now, now, row.id).run();
      await getDB().prepare("UPDATE time_capsules SET recipient_archived=0 WHERE id=?").bind(row.id).run();
      await event(row.id, viewer, "opened");
    }
    return responseJson(c, { capsule: await present((await getCapsule(row.id))!, viewer) });
  });
  app.post("/api/capsules/:id/reaction", async (c: Ctx) => {
    const loaded = await loadAuthorized(c, c.req.param("id"));
    if (isResponse(loaded)) return loaded;
    if (loaded.row.recipient_uid !== loaded.viewer || loaded.row.status !== "opened") return responseError(c, "Open the capsule before reacting.", 409);
    if (loaded.row.reaction) return responseError(c, "You already reacted to this capsule.", 409);
    const throttle = await checkRateLimit(getDB(), `capsule:reaction:${loaded.viewer}`, 30, 60_000);
    if (!throttle.allowed) return responseError(c, "Too many reactions. Try again shortly.", 429);
    const body = await c.req.json().catch(() => ({})) as { reaction?: unknown };
    if (typeof body.reaction !== "string" || !REACTIONS.has(body.reaction)) return responseError(c, "Choose a supported reaction.");
    const now = nowIso();
    const updated = await getDB().prepare("UPDATE time_capsules SET reaction=?,reaction_at=?,updated_at=? WHERE id=? AND status='opened' AND reaction IS NULL").bind(body.reaction, now, now, loaded.row.id).run();
    if (Number(updated.meta?.changes ?? 0) !== 1) return responseError(c, "You already reacted to this capsule.", 409);
    await event(loaded.row.id, loaded.viewer, "reacted");
    return responseJson(c, { ok: true, reaction: body.reaction });
  });
  app.post("/api/capsules/:id/media", async (c: Ctx) => {
    const loaded = await loadAuthorized(c, c.req.param("id"));
    if (isResponse(loaded)) return loaded;
    const { row, viewer } = loaded;
    if (row.sender_uid !== viewer || row.status !== "sealed") return responseError(c, "Only the sender can add a photo to a sealed capsule.", 403);
    const throttle = await checkRateLimit(getDB(), `capsule:media:${viewer}`, 10, 60 * 60 * 1000);
    if (!throttle.allowed) return responseError(c, "Too many uploads. Try again later.", 429);
    if (Number(c.req.header("content-length") || 0) > MAX_MEDIA + 64_000) return responseError(c, "Photo must be 8 MB or smaller.", 413);
    const form = await c.req.parseBody().catch(() => null);
    const file = form?.file;
    if (!(file instanceof File) || !MIME_EXT[file.type] || file.size < 32 || file.size > MAX_MEDIA) return responseError(c, "Choose a JPEG, PNG, or WebP photo up to 8 MB.");
    const bytes = Buffer.from(await file.arrayBuffer());
    const valid = file.type === "image/jpeg" ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
      : file.type === "image/png" ? bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
      : bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
    if (!valid) return responseError(c, "The photo contents do not match its file type.");
    const key = `time-capsules/${viewer}/${row.id}/${crypto.randomUUID()}.${MIME_EXT[file.type]}`;
    await getPhotos().put(key, bytes, { httpMetadata: { contentType: file.type }, customMetadata: { private: "true", capsuleId: row.id } });
    const now = nowIso();
    try {
      const db = getDB();
      const results = await db.batch([
        db.prepare(`UPDATE time_capsules SET media_key=?,media_type=?,updated_at=?
          WHERE id=? AND sender_uid=? AND status='sealed' AND media_key IS ?`)
          .bind(key, file.type, now, row.id, viewer, row.media_key),
        db.prepare(`INSERT INTO time_capsule_events(capsule_id,actor_uid,action,created_at)
          SELECT ?,?,'media_added',? WHERE EXISTS (SELECT 1 FROM time_capsules WHERE id=? AND media_key=?)`)
          .bind(row.id, viewer, now, row.id, key),
        ...(row.media_key ? [db.prepare(`INSERT OR IGNORE INTO durable_jobs
          (id,kind,payload_json,status,attempts,max_attempts,run_at,created_at,updated_at)
          SELECT ?,'media_delete',?,'queued',0,10,?,?,? WHERE EXISTS
            (SELECT 1 FROM time_capsules WHERE id=? AND media_key=?)`)
          .bind(`media-delete:${crypto.createHash("sha256").update(row.media_key).digest("hex")}`,
            JSON.stringify({ key: row.media_key }), now, now, now, row.id, key)] : []),
      ]);
      if (Number(results[0].meta?.changes) !== 1) {
        await getPhotos().delete(key);
        return responseError(c, "The capsule changed. Refresh and try again.", 409);
      }
    } catch (error) { await getPhotos().delete(key).catch(() => {}); throw error; }
    return responseJson(c, { ok: true, mediaType: file.type });
  });
  app.get("/api/capsules/:id/media", async (c: Ctx) => {
    const loaded = await loadAuthorized(c, c.req.param("id"));
    if (isResponse(loaded)) return loaded;
    const { row } = loaded;
    if ((row.status === "sealed" && row.sender_uid !== loaded.viewer) || !row.media_key) return responseError(c, "Photo not available.", 404);
    const object = await getPhotos().get(row.media_key);
    if (!object) return responseError(c, "Photo not available.", 404);
    const bytes = new Uint8Array(await object.arrayBuffer());
    return new Response(bytes, { headers: { "Content-Type": row.media_type || "application/octet-stream", "Content-Length": String(bytes.byteLength), "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline", "Referrer-Policy": "no-referrer" } });
  });
  app.delete("/api/capsules/:id/media", async (c: Ctx) => {
    const loaded = await loadAuthorized(c, c.req.param("id"));
    if (isResponse(loaded)) return loaded;
    const { row, viewer } = loaded;
    if (row.sender_uid !== viewer || row.status !== "sealed") return responseError(c, "Only the sender can remove a photo from a sealed capsule.", 403);
    const db = getDB();
    const stamp = nowIso();
    const results = await db.batch([
      db.prepare(`UPDATE time_capsules SET media_key=NULL,media_type=NULL,updated_at=?
        WHERE id=? AND sender_uid=? AND status='sealed' AND media_key IS ?`)
        .bind(stamp, row.id, viewer, row.media_key),
      ...(row.media_key ? [db.prepare(`INSERT OR IGNORE INTO durable_jobs
        (id,kind,payload_json,status,attempts,max_attempts,run_at,created_at,updated_at)
        SELECT ?,'media_delete',?,'queued',0,10,?,?,? WHERE changes()=1`)
        .bind(`media-delete:${crypto.createHash("sha256").update(row.media_key).digest("hex")}`,
          JSON.stringify({ key: row.media_key }), stamp, stamp, stamp)] : []),
    ]);
    if (Number(results[0].meta?.changes) !== 1) return responseError(c, "The capsule changed. Refresh and try again.", 409);
    await event(row.id, viewer, "media_removed");
    return responseJson(c, { ok: true });
  });
}
