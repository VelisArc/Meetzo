// Meetzo Relationship Depth — the half of a profile a member only trusts with
// one chosen match.
//
// Swipes, matches and chat answer "who do I talk to". This module answers the
// next three questions, which is where dating products either win or stall:
//
//   1. Prompts — a server-curated Q&A bank, so a profile carries substance
//      instead of one line of bio. The bank is owned server-side; members pick
//      from it and may publish up to three answers (see profilePromptAnswers.ts
//      for the editor, and `mapProfileRow` for how they reach the clients).
//   2. Private albums — photo sets that stay locked until the *owner* approves a
//      specific match, with an append-only audit trail of every decision.
//   3. Spotlight — a paid, time-boxed lift in the discovery deck whose result is
//      reported back (impressions and profile opens per session) instead of a
//      flag nobody reads.
//
// Two invariants are enforced in SQL, not in the UI, because a UI check is an
// invitation: at most one active spotlight per member, and at most one approved
// grant per (album, grantee) pair. Everything that expires is closed by
// `processSpotlightExpiry` / `processAlbumGrantExpiry`, which the ecosystem
// worker runs every 30 seconds, so a window that ends on a locked phone still
// stops being applied.

import crypto from "node:crypto";
import type { Context } from "hono";
import { getDB, getPhotos, checkRateLimit, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { createNotification } from "./notifications.js";
import { requireAdminAccess } from "./adminAccess.js";

type Ctx = Context<{ Variables: AppVariables }>;
type AlbumRow = {
  id: string; uid: string; title: string; description: string; status: string;
  grant_expiry_hours: number; created_at: string; updated_at: string; archived_at: string | null;
};
type GrantRow = {
  id: string; album_id: string; owner_uid: string; grantee_uid: string; status: string;
  requested_by: string; expires_at: string | null;
};

const MAX_PROMPT_ANSWERS = 3;
const MAX_ALBUM_ITEMS = 20;
const MAX_ALBUM_IMAGE_BYTES = 8_000_000;
const ALBUM_MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
};
const SPOTLIGHT_CATALOG = [
  { durationMinutes: 30, coins: 75 },
  { durationMinutes: 60, coins: 135 },
  { durationMinutes: 90, coins: 185 },
  { durationMinutes: 180, coins: 330 },
  { durationMinutes: 360, coins: 575 },
  { durationMinutes: 720, coins: 950 },
  { durationMinutes: 1440, coins: 1500 },
] as const;
  /** Days of daily rollup the console widget shows. Server-owned, not a parameter. */
  const SPOTLIGHT_ADMIN_WINDOW_DAYS = 30;
const user = (c: Ctx) => c.get("user") || null;
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const fail = (error: string, status = 400) => json({ error }, status);
const cleanText = (value: unknown, max: number) => typeof value === "string" ? value.normalize("NFC").trim().slice(0, max) : "";
const digest = (value: string) => crypto.createHash("sha256").update(value).digest("hex");

async function limited(uid: string, action: string, max = 30): Promise<boolean> {
  return (await checkRateLimit(getDB(), `relationship:${action}:${uid}`, max, 60_000, true)).allowed;
}

async function blockedPair(uidA: string, uidB: string): Promise<boolean> {
  return Boolean(await getDB().prepare(
    "SELECT 1 FROM blocks WHERE (blocker_uid=? AND blocked_uid=?) OR (blocker_uid=? AND blocked_uid=?) LIMIT 1",
  ).bind(uidA, uidB, uidB, uidA).first());
}

async function matchedPair(matchId: string, uid: string): Promise<string | null> {
  const rows = await getDB().prepare(`
    SELECT other.uid AS partner_uid
    FROM matches m
    JOIN match_participants mine ON mine.match_id=m.id AND mine.uid=?
    JOIN match_participants other ON other.match_id=m.id AND other.uid<>?
    WHERE m.id=? LIMIT 1
  `).bind(uid, uid, matchId).first<{ partner_uid: string }>();
  if (!rows || await blockedPair(uid, rows.partner_uid)) return null;
  return rows.partner_uid;
}

async function getAlbum(albumId: string): Promise<AlbumRow | null> {
  return await getDB().prepare("SELECT * FROM photo_albums WHERE id=?").bind(albumId).first<AlbumRow>();
}

async function activeGrant(albumId: string, ownerUid: string, viewerUid: string): Promise<GrantRow | null> {
  const grant = await getDB().prepare(`
    SELECT id,album_id,owner_uid,grantee_uid,status,requested_by,expires_at
    FROM photo_album_grants
    WHERE album_id=? AND owner_uid=? AND grantee_uid=? AND status='approved' AND expires_at>?
    LIMIT 1
  `).bind(albumId, ownerUid, viewerUid, nowIso()).first<GrantRow>();
  if (!grant || !(await matchedPairForPair(ownerUid, viewerUid))) return null;
  return grant;
}

async function matchedPairForPair(uidA: string, uidB: string): Promise<boolean> {
  if (await blockedPair(uidA, uidB)) return false;
  const row = await getDB().prepare(`
    SELECT 1 AS ok FROM matches m
    JOIN match_participants a ON a.match_id=m.id AND a.uid=?
    JOIN match_participants b ON b.match_id=m.id AND b.uid=?
    WHERE m.id=? LIMIT 1
  `).bind(uidA, uidB, `${[uidA, uidB].sort()[0]}_${[uidA, uidB].sort()[1]}`).first();
  if (row) return true;
  // Imported and older matches need not use the deterministic id convention.
  return Boolean(await getDB().prepare(`
    SELECT 1 AS ok FROM match_participants a
    JOIN match_participants b ON b.match_id=a.match_id AND b.uid=?
    JOIN matches m ON m.id=a.match_id
    WHERE a.uid=? LIMIT 1
  `).bind(uidB, uidA).first());
}

async function albumVisibleTo(album: AlbumRow, viewerUid: string): Promise<boolean> {
  if (album.uid === viewerUid) return true;
  if (album.status !== "open") return false;
  return Boolean(await activeGrant(album.id, album.uid, viewerUid));
}

async function logAlbum(albumId: string, actorUid: string, action: string, grantId: string | null = null): Promise<void> {
  await getDB().prepare(`INSERT INTO photo_album_access_log(album_id,actor_uid,action,granted_id,created_at)
    VALUES(?,?,?,?,?)`).bind(albumId, actorUid, action, grantId, nowIso()).run();
}

async function handlePrompts(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail( "Unauthorized", 401);
  const requestedUid = c.req.query("uid") || auth.uid;
  const isOwner = requestedUid === auth.uid;
  if (!isOwner) {
    const target = await getDB().prepare("SELECT incognito,moderation_status FROM profiles WHERE uid=?")
      .bind(requestedUid).first<{ incognito: number; moderation_status: string }>();
    if (!target || target.incognito || target.moderation_status !== "clear" || await blockedPair(auth.uid, requestedUid)) {
      return fail( "Profile not found", 404);
    }
  }
  const rows = await getDB().prepare(`
    SELECT p.id,p.category,p.prompt_text,p.hint,p.weight,a.id AS answer_id,
      a.answer_text,a.display_order,a.status,a.updated_at
    FROM profile_prompts p
    LEFT JOIN profile_prompt_answers a ON a.prompt_id=p.id AND a.uid=?
    WHERE p.active=1 ${isOwner ? "" : "AND (a.status='published' OR a.id IS NULL)"}
    ORDER BY p.category,p.weight DESC,p.id
  `).bind(requestedUid).all<Record<string, unknown>>();
  return json({
    prompts: (rows.results || []).map((row) => ({
      id: row.id, category: row.category, promptText: row.prompt_text, hint: row.hint,
      answer: row.status === "published" || isOwner ? row.answer_text : null,
      answerId: isOwner ? row.answer_id : undefined,
      displayOrder: isOwner ? Number(row.display_order || 0) : undefined,
      status: isOwner ? row.status : undefined,
      updatedAt: isOwner ? row.updated_at : undefined,
    })),
  });
}

async function handleSavePrompt(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail( "Unauthorized", 401);
  if (!(await limited(auth.uid, "prompt-write", 20))) return fail( "Too many edits. Try again shortly.", 429);
  const promptId = c.req.param("promptId");
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const answer = cleanText(body.answer ?? body.answerText, 300);
  const order = Number(body.displayOrder ?? 0);
  if (!promptId || answer.length < 1 || !Number.isInteger(order) || order < 0 || order >= MAX_PROMPT_ANSWERS) {
    return fail( "Choose a prompt, write an answer, and use a valid display order.");
  }
  const prompt = await getDB().prepare("SELECT id FROM profile_prompts WHERE id=? AND active=1")
    .bind(promptId).first();
  if (!prompt) return fail( "Prompt not found", 404);
  const existing = await getDB().prepare("SELECT id,status FROM profile_prompt_answers WHERE uid=? AND prompt_id=?")
    .bind(auth.uid, promptId).first<{ id: string; status: string }>();
  if (existing?.status === "flagged") return fail( "This answer is under review and cannot be edited yet.", 409);
  const count = await getDB().prepare("SELECT COUNT(*) AS total FROM profile_prompt_answers WHERE uid=? AND status!='flagged'")
    .bind(auth.uid).first<{ total: number }>();
  if (!existing && Number(count?.total || 0) >= MAX_PROMPT_ANSWERS) return fail( "You can publish up to three profile answers.", 409);
  const stamp = nowIso();
  const id = existing?.id || crypto.randomUUID();
  await getDB().prepare(`
    INSERT INTO profile_prompt_answers(id,uid,prompt_id,answer_text,display_order,status,created_at,updated_at)
    VALUES(?,?,?,?,?,'published',?,?)
    ON CONFLICT(uid,prompt_id) DO UPDATE SET answer_text=excluded.answer_text,
      display_order=excluded.display_order,status='published',updated_at=excluded.updated_at
    WHERE profile_prompt_answers.status!='flagged'
  `).bind(id, auth.uid, promptId, answer, order, stamp, stamp).run();
  return json({ ok: true, answerId: id, promptId, answer, displayOrder: order });
}

async function handleDeletePrompt(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail( "Unauthorized", 401);
  const result = await getDB().prepare("DELETE FROM profile_prompt_answers WHERE uid=? AND prompt_id=? AND status!='flagged'")
    .bind(auth.uid, c.req.param("promptId")).run();
  return Number(result.meta?.changes || 0) ? json({ ok: true }) : fail( "Answer not found or under review", 404);
}

async function handleFlagPrompt(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail( "Unauthorized", 401);
  if (!(await limited(auth.uid, "prompt-flag", 8))) return fail( "Too many reports. Try again later.", 429);
  const answerId = c.req.param("answerId");
  const answer = await getDB().prepare("SELECT uid FROM profile_prompt_answers WHERE id=? AND status='published'")
    .bind(answerId).first<{ uid: string }>();
  if (!answer || answer.uid === auth.uid || await blockedPair(auth.uid, answer.uid)) return fail( "Answer not found", 404);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const reason = cleanText(body.reason, 80);
  const detail = cleanText(body.detail, 1000);
  if (!reason) return fail( "A report reason is required.");
  const existing = await getDB().prepare("SELECT id FROM prompt_answer_flags WHERE answer_id=? AND reporter_uid=? AND status='open'")
    .bind(answerId, auth.uid).first();
  if (existing) return json({ ok: true, alreadyReported: true });
  const stamp = nowIso();
  await getDB().prepare(`INSERT INTO prompt_answer_flags(id,answer_id,reporter_uid,reason,detail,created_at)
    VALUES(?,?,?,?,?,?)`).bind(crypto.randomUUID(), answerId, auth.uid, reason, detail, stamp).run();
  return json({ ok: true }, 201);
}

async function handleIcebreakerUse(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail( "Unauthorized", 401);
  if (!(await limited(auth.uid, "icebreaker-use", 80))) return fail( "Too many selections. Try again shortly.", 429);
  const body = await c.req.json().catch(() => ({})) as { matchId?: unknown };
  const matchId = typeof body.matchId === "string" ? body.matchId : "";
  if (!matchId || !(await matchedPair(matchId, auth.uid))) return fail( "Conversation unavailable", 404);
  const icebreakerId = c.req.param("icebreakerId");
  const row = await getDB().prepare("SELECT id FROM icebreakers WHERE id=? AND active=1")
    .bind(icebreakerId).first();
  if (!row) return fail( "Conversation starter not found", 404);
  const inserted = await getDB().prepare(`INSERT INTO icebreaker_uses(uid,icebreaker_id,match_id,created_at)
    VALUES(?,?,?,?)`).bind(auth.uid, icebreakerId, matchId, nowIso()).run();
  return json({ ok: true, useId: inserted.meta?.last_row_id }, 201);
}

async function handleIcebreakerFeedback(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail( "Unauthorized", 401);
  if (!(await limited(auth.uid, "icebreaker-feedback", 30))) return fail( "Too many ratings. Try again shortly.", 429);
  const icebreakerId = c.req.param("icebreakerId");
  const body = await c.req.json().catch(() => ({})) as { verdict?: unknown };
  if (body.verdict !== "good" && body.verdict !== "bad") return fail( "Rating must be good or bad.");
  const row = await getDB().prepare("SELECT id FROM icebreakers WHERE id=? AND active=1").bind(icebreakerId).first();
  if (!row) return fail( "Conversation starter not found", 404);
  const stamp = nowIso();
  await getDB().batch([
    getDB().prepare("DELETE FROM icebreaker_feedback WHERE uid=? AND icebreaker_id=?").bind(auth.uid, icebreakerId),
    getDB().prepare("INSERT INTO icebreaker_feedback(uid,icebreaker_id,verdict,created_at) VALUES(?,?,?,?)")
      .bind(auth.uid, icebreakerId, body.verdict, stamp),
  ]);
  return json({ ok: true, verdict: body.verdict });
}

async function handleAlbums(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail( "Unauthorized", 401);
  if (c.req.method === "GET") {
    const [owned, grants, requests, available] = await Promise.all([
      getDB().prepare(`SELECT a.*,COUNT(i.id) AS item_count FROM photo_albums a
        LEFT JOIN photo_album_items i ON i.album_id=a.id WHERE a.uid=?
        GROUP BY a.id ORDER BY a.updated_at DESC`).bind(auth.uid).all<Record<string, unknown>>(),
      getDB().prepare(`SELECT g.id,g.album_id,g.owner_uid,g.grantee_uid,g.status,g.expires_at,g.created_at,
          p.full_name AS owner_name,a.title AS album_title
        FROM photo_album_grants g JOIN photo_albums a ON a.id=g.album_id
        JOIN profiles p ON p.uid=g.owner_uid WHERE g.grantee_uid=?
        ORDER BY g.updated_at DESC LIMIT 100`).bind(auth.uid).all<Record<string, unknown>>(),
      getDB().prepare(`SELECT g.id,g.album_id,g.owner_uid,g.grantee_uid,g.status,g.requested_by,g.created_at,
          p.full_name AS grantee_name,a.title AS album_title
        FROM photo_album_grants g JOIN photo_albums a ON a.id=g.album_id
        JOIN profiles p ON p.uid=g.grantee_uid WHERE g.owner_uid=? AND g.status IN ('requested','approved')
        ORDER BY CASE g.status WHEN 'requested' THEN 0 ELSE 1 END,g.created_at ASC LIMIT 100`).bind(auth.uid).all<Record<string, unknown>>(),
      getDB().prepare(`SELECT a.id,a.title,a.description,a.grant_expiry_hours,COUNT(i.id) AS item_count,
          owner.uid AS owner_uid,owner.full_name AS owner_name,viewer_match.match_id,
          g.id AS grant_id,g.status AS grant_status,g.expires_at
        FROM photo_albums a
        JOIN profiles owner ON owner.uid=a.uid AND owner.incognito=0 AND owner.moderation_status='clear'
        JOIN match_participants owner_match ON owner_match.uid=a.uid
        JOIN match_participants viewer_match ON viewer_match.match_id=owner_match.match_id AND viewer_match.uid=?
        JOIN matches m ON m.id=owner_match.match_id
        LEFT JOIN photo_album_items i ON i.album_id=a.id
        LEFT JOIN photo_album_grants g ON g.album_id=a.id AND g.grantee_uid=?
        WHERE a.uid<>? AND a.status='open'
          AND NOT EXISTS(SELECT 1 FROM blocks b WHERE
            (b.blocker_uid=? AND b.blocked_uid=a.uid) OR (b.blocker_uid=a.uid AND b.blocked_uid=?))
        GROUP BY a.id ORDER BY a.updated_at DESC LIMIT 100`).bind(auth.uid, auth.uid, auth.uid, auth.uid, auth.uid)
        .all<Record<string, unknown>>(),
    ]);
    const stamp = nowIso();
    return json({
      albums: (owned.results || []).map((row) => ({
        id: row.id, title: row.title, description: row.description, status: row.status,
        grantExpiryHours: Number(row.grant_expiry_hours) || 168, itemCount: Number(row.item_count) || 0,
        createdAt: row.created_at, updatedAt: row.updated_at,
      })),
      grants: (grants.results || []).map((row) => ({
        id: row.id, albumId: row.album_id, ownerUid: row.owner_uid, granteeUid: row.grantee_uid,
        status: row.status, expiresAt: row.expires_at, ownerName: row.owner_name, albumTitle: row.album_title,
      })),
      requests: (requests.results || []).map((row) => ({
        id: row.id, albumId: row.album_id, ownerUid: row.owner_uid, granteeUid: row.grantee_uid,
        status: row.status === "approved" && row.expires_at && String(row.expires_at) <= stamp ? "expired" : row.status,
        expiresAt: row.expires_at, requestedBy: row.requested_by, granteeName: row.grantee_name, albumTitle: row.album_title,
      })),
      available: (available.results || []).map((row) => {
        const status = String(row.grant_status || "");
        const expiresAt = row.expires_at ? String(row.expires_at) : null;
        return {
          id: row.id, title: row.title, description: row.description,
          grantExpiryHours: Number(row.grant_expiry_hours) || 168, itemCount: Number(row.item_count) || 0,
          ownerUid: row.owner_uid, ownerName: row.owner_name, matchId: row.match_id,
          grantId: row.grant_id || null,
          grantStatus: status === "approved" && (!expiresAt || expiresAt <= stamp) ? "expired" : (status || null),
          expiresAt,
        };
      }),
    });
  }
  if (!(await limited(auth.uid, "album-write", 20))) return fail( "Too many album changes. Try again shortly.", 429);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const title = cleanText(body.title, 80);
  const description = cleanText(body.description, 500);
  const expiry = Number(body.grantExpiryHours ?? 168);
  if (title.length < 2 || !Number.isInteger(expiry) || expiry < 1 || expiry > 720) {
    return fail( "A title and a grant expiry from 1 to 720 hours are required.");
  }
  const id = crypto.randomUUID(), stamp = nowIso();
  await getDB().prepare(`INSERT INTO photo_albums(id,uid,title,description,grant_expiry_hours,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?)`).bind(id, auth.uid, title, description, expiry, stamp, stamp).run();
  return json({ ok: true, album: { id, title, description, status: "open", grantExpiryHours: expiry } }, 201);
}

async function handleAlbumUpdate(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail( "Unauthorized", 401);
  if (!(await limited(auth.uid, "album-write", 30))) return fail( "Too many album changes. Try again shortly.", 429);
  const album = await getAlbum(c.req.param("albumId"));
  if (!album || album.uid !== auth.uid) return fail( "Album not found", 404);
  if (c.req.method === "DELETE") {
    const stamp = nowIso();
    await getDB().batch([
      getDB().prepare("UPDATE photo_albums SET status='archived',archived_at=?,updated_at=? WHERE id=? AND uid=?")
        .bind(stamp, stamp, album.id, auth.uid),
      getDB().prepare("UPDATE photo_album_grants SET status='revoked',decided_at=?,updated_at=? WHERE album_id=? AND status IN ('approved','requested')")
        .bind(stamp, stamp, album.id),
    ]);
    await logAlbum(album.id, auth.uid, "revoke");
    return json({ ok: true, status: "archived" });
  }
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const title = body.title === undefined ? album.title : cleanText(body.title, 80);
  const description = body.description === undefined ? album.description : cleanText(body.description, 500);
  const expiry = body.grantExpiryHours === undefined ? album.grant_expiry_hours : Number(body.grantExpiryHours);
  if (title.length < 2 || !Number.isInteger(expiry) || expiry < 1 || expiry > 720) return fail( "Album details are invalid.");
  const stamp = nowIso();
  await getDB().prepare(`UPDATE photo_albums SET title=?,description=?,grant_expiry_hours=?,status='open',archived_at=NULL,updated_at=?
    WHERE id=? AND uid=?`).bind(title, description, expiry, stamp, album.id, auth.uid).run();
  return json({ ok: true, album: { id: album.id, title, description, status: "open", grantExpiryHours: expiry } });
}

async function handleAlbumItems(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail( "Unauthorized", 401);
  const albumId = c.req.param("albumId");
  const album = await getAlbum(albumId);
  if (!album || !(await albumVisibleTo(album, auth.uid))) return fail( "Album not found", 404);
  if (c.req.method === "GET") {
    const items = await getDB().prepare(`SELECT id,album_id,caption,position,created_at
      FROM photo_album_items WHERE album_id=? ORDER BY position,created_at`).bind(albumId).all<Record<string, unknown>>();
    if (album.uid !== auth.uid) {
      const grant = await activeGrant(albumId, album.uid, auth.uid);
      if (grant) await logAlbum(albumId, auth.uid, "view", grant.id);
    }
    return json({ album: { id: album.id, title: album.title, description: album.description }, items: items.results || [] });
  }
  if (!(await limited(auth.uid, "album-upload", 12))) return fail( "Too many uploads. Try again shortly.", 429);
  if (album.uid !== auth.uid || album.status !== "open") return fail( "Only the album owner can add photos.", 403);
  const contentLength = Number(c.req.header("content-length") || 0);
  if (contentLength > MAX_ALBUM_IMAGE_BYTES + 64_000) return fail( "Image is larger than 8 MB.", 413);
  const form = await c.req.parseBody().catch(() => null);
  const file = form?.file;
  if (!(file instanceof File)) return fail( "Choose an image file.");
  const extension = ALBUM_MIME_EXT[file.type];
  if (!extension || file.size < 32 || file.size > MAX_ALBUM_IMAGE_BYTES) return fail( "Use a JPEG, PNG, or WebP image up to 8 MB.");
  const current = await getDB().prepare("SELECT COUNT(*) AS n FROM photo_album_items WHERE album_id=?")
    .bind(albumId).first<{ n: number }>();
  if (Number(current?.n || 0) >= MAX_ALBUM_ITEMS) return fail( "An album can contain up to 20 photos.", 409);
  const bytes = Buffer.from(await file.arrayBuffer());
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isWebp = bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  if (!(file.type === "image/jpeg" && isJpeg) && !(file.type === "image/png" && isPng) && !(file.type === "image/webp" && isWebp)) {
    return fail( "The file content does not match its image type.");
  }
  const id = crypto.randomUUID();
  const key = `private-albums/${auth.uid}/${albumId}/${id}.${extension}`;
  const caption = cleanText(form?.caption, 160);
  const stamp = nowIso();
  try {
    await getPhotos().put(key, bytes, { httpMetadata: { contentType: file.type }, customMetadata: { private: "true" } });
    await getDB().prepare(`INSERT INTO photo_album_items(id,album_id,uid,storage_key,caption,position,created_at)
      VALUES(?,?,?,?,?,(SELECT COALESCE(MAX(position),-1)+1 FROM photo_album_items WHERE album_id=?),?)`)
      .bind(id, albumId, auth.uid, key, caption, albumId, stamp).run();
    await getDB().prepare("UPDATE photo_albums SET updated_at=? WHERE id=?").bind(stamp, albumId).run();
    await logAlbum(albumId, auth.uid, "add");
  } catch (error) {
    await getPhotos().delete(key).catch(() => {});
    console.error("[private_album_upload]", error instanceof Error ? error.name : "unknown");
    return fail( "Photo upload failed. Please try again.", 503);
  }
  return json({ ok: true, item: { id, caption, position: Number(current?.n || 0) } }, 201);
}

async function handleAlbumItemDelete(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail( "Unauthorized", 401);
  const { albumId, itemId } = c.req.param();
  const item = await getDB().prepare(`SELECT i.id,i.storage_key,a.uid,a.id AS album_id
    FROM photo_album_items i JOIN photo_albums a ON a.id=i.album_id WHERE i.id=? AND a.id=?`)
    .bind(itemId, albumId).first<{ id: string; storage_key: string; uid: string; album_id: string }>();
  if (!item || item.uid !== auth.uid) return fail( "Photo not found", 404);
  await getDB().prepare("DELETE FROM photo_album_items WHERE id=? AND album_id=?").bind(itemId, albumId).run();
  await getPhotos().delete(item.storage_key).catch(() => {});
  await logAlbum(albumId, auth.uid, "remove");
  return json({ ok: true });
}

async function handleAlbumRequest(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail( "Unauthorized", 401);
  if (!(await limited(auth.uid, "album-request", 10))) return fail( "Too many access requests. Try again later.", 429);
  const album = await getAlbum(c.req.param("albumId"));
  const body = await c.req.json().catch(() => ({})) as { matchId?: unknown };
  const matchId = typeof body.matchId === "string" ? body.matchId : "";
  if (!album || album.status !== "open" || album.uid === auth.uid || !matchId) return fail( "Album not found", 404);
  const partner = await matchedPair(matchId, auth.uid);
  if (!partner || partner !== album.uid) return fail( "A current match with the album owner is required.", 403);
  const old = await getDB().prepare("SELECT id,status FROM photo_album_grants WHERE album_id=? AND grantee_uid=?")
    .bind(album.id, auth.uid).first<{ id: string; status: string }>();
  if (old?.status === "approved" && await activeGrant(album.id, album.uid, auth.uid)) return json({ ok: true, status: "approved", grantId: old.id });
  if (old?.status === "requested") return json({ ok: true, status: "requested", grantId: old.id });
  const id = old?.id || crypto.randomUUID(), stamp = nowIso();
  await getDB().prepare(`INSERT INTO photo_album_grants(id,album_id,owner_uid,grantee_uid,status,requested_by,created_at,updated_at)
    VALUES(?,?,?,?,'requested',?,?,?)
    ON CONFLICT(album_id,grantee_uid) DO UPDATE SET status='requested',requested_by=excluded.requested_by,
      decided_at=NULL,expires_at=NULL,updated_at=excluded.updated_at`)
    .bind(id, album.id, album.uid, auth.uid, auth.uid, stamp, stamp).run();
  await logAlbum(album.id, auth.uid, "request", id);
  const profile = await getDB().prepare("SELECT full_name FROM profiles WHERE uid=?").bind(auth.uid).first<{ full_name: string | null }>();
  await createNotification({
    uid: album.uid, category: "social", kind: "album_access_request",
    title: `${profile?.full_name?.trim() || "A match"} requested a private album`,
    body: `Review the access request for ${album.title}.`, url: "/profile/coach",
    actorUid: auth.uid, entityType: "photo_album", entityId: album.id,
    dedupeKey: `album-request:${id}:${stamp.slice(0, 10)}`,
  }).catch(() => {});
  return json({ ok: true, status: "requested", grantId: id }, 201);
}

async function handleGrantDecision(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail( "Unauthorized", 401);
  if (!(await limited(auth.uid, "album-decision", 30))) return fail( "Too many access changes. Try again shortly.", 429);
  const grant = await getDB().prepare("SELECT * FROM photo_album_grants WHERE id=?")
    .bind(c.req.param("grantId")).first<GrantRow>();
  if (!grant) return fail( "Access request not found", 404);
  if (c.req.method === "DELETE") {
    if (auth.uid !== grant.owner_uid && auth.uid !== grant.grantee_uid) return fail( "Access request not found", 404);
    const stamp = nowIso();
    // Either side may end access. The owner *withdraws* an approval, which is
    // "revoked" everywhere it is shown; a grantee who never wanted it
    // "declines". A grantee walking away from an approval they already accepted
    // is a revoke too — calling it "declined" would show the album owner a
    // refusal that never happened.
    const status = grant.status === "requested" && auth.uid === grant.grantee_uid ? "declined" : "revoked";
    await getDB().prepare("UPDATE photo_album_grants SET status=?,decided_at=?,updated_at=? WHERE id=? AND status IN ('requested','approved')")
      .bind(status, stamp, stamp, grant.id).run();
    await logAlbum(grant.album_id, auth.uid, "revoke", grant.id);
    return json({ ok: true, status });
  }
  if (grant.owner_uid !== auth.uid || grant.status !== "requested") return fail( "Access request not found", 404);
  const body = await c.req.json().catch(() => ({})) as { decision?: unknown };
  if (body.decision !== "approved" && body.decision !== "declined") return fail( "Choose approved or declined.");
  const album = await getAlbum(grant.album_id);
  if (!album || album.status !== "open") return fail( "Album is unavailable", 404);
  if (body.decision === "approved" && !(await matchedPairForPair(grant.owner_uid, grant.grantee_uid))) return fail( "A current match is required to grant album access.", 409);
  const stamp = nowIso();
  const expires = body.decision === "approved" ? new Date(Date.now() + album.grant_expiry_hours * 3_600_000).toISOString() : null;
  const changed = await getDB().prepare(`UPDATE photo_album_grants SET status=?,decided_at=?,expires_at=?,updated_at=?
    WHERE id=? AND status='requested' AND owner_uid=?`).bind(body.decision, stamp, expires, stamp, grant.id, auth.uid).run();
  if (Number(changed.meta?.changes || 0) !== 1) return fail( "This request was already handled.", 409);
  await logAlbum(album.id, auth.uid, body.decision === "approved" ? "grant" : "revoke", grant.id);
  if (body.decision === "approved") {
    await createNotification({
      uid: grant.grantee_uid, category: "social", kind: "album_access_granted",
      title: "A match shared a private album with you", body: `You can view “${album.title}” for a limited time.`,
      url: "/profile", actorUid: auth.uid, entityType: "photo_album", entityId: album.id,
      dedupeKey: `album-grant:${grant.id}:${stamp}`,
    }).catch(() => {});
  }
  return json({ ok: true, status: body.decision, expiresAt: expires });
}

async function handleAlbumMedia(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail( "Unauthorized", 401);
  if (!(await limited(auth.uid, "album-media", 120))) return fail("Too many album photo requests. Try again shortly.", 429);
  const item = await getDB().prepare(`SELECT i.id,i.storage_key,i.caption,a.id AS album_id,a.uid,a.status
    FROM photo_album_items i JOIN photo_albums a ON a.id=i.album_id WHERE i.id=? AND a.id=?`)
    .bind(c.req.param("itemId"), c.req.param("albumId"))
    .first<{ id: string; storage_key: string; caption: string; album_id: string; uid: string; status: string }>();
  if (!item) return fail( "Photo not found", 404);
  const album = await getAlbum(item.album_id);
  if (!album || !(await albumVisibleTo(album, auth.uid))) return fail( "Photo not found", 404);
  let grant: GrantRow | null = null;
  if (album.uid !== auth.uid) {
    grant = await activeGrant(album.id, album.uid, auth.uid);
    if (!grant) return fail( "Photo not found", 404);
    const stamp = nowIso();
    await getDB().batch([
      getDB().prepare("UPDATE photo_album_grants SET view_count=view_count+1,last_viewed_at=?,updated_at=? WHERE id=? AND status='approved'")
        .bind(stamp, stamp, grant.id),
      getDB().prepare("INSERT INTO photo_album_access_log(album_id,actor_uid,action,granted_id,created_at) VALUES(?,?,'view',?,?)")
        .bind(album.id, auth.uid, grant.id, stamp),
    ]);
  }
  const object = await getPhotos().get(item.storage_key);
  if (!object) return fail( "Photo not found", 404);
  const contentType = String((object.httpMetadata as { contentType?: string } | undefined)?.contentType || "application/octet-stream");
  if (!contentType.startsWith("image/")) return fail( "Photo not found", 404);
  const bytes = new Uint8Array(await object.arrayBuffer());
  return new Response(bytes, { status: 200, headers: {
    "Content-Type": contentType, "Content-Length": String(bytes.byteLength),
    "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff",
    "Content-Disposition": "inline", "Referrer-Policy": "no-referrer", "Cross-Origin-Resource-Policy": "same-site",
  } });
}

async function handleAlbumAudit(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail( "Unauthorized", 401);
  const album = await getAlbum(c.req.param("albumId"));
  if (!album || album.uid !== auth.uid) return fail( "Album not found", 404);
  const rows = await getDB().prepare(`SELECT l.action,l.created_at,p.full_name AS actor_name,g.grantee_uid
    FROM photo_album_access_log l LEFT JOIN profiles p ON p.uid=l.actor_uid
    LEFT JOIN photo_album_grants g ON g.id=l.granted_id
    WHERE l.album_id=? ORDER BY l.created_at DESC LIMIT 200`).bind(album.id).all<Record<string, unknown>>();
  return json({ audit: rows.results || [] });
}

async function handleSpotlightCatalog(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail( "Unauthorized", 401);
  const [wallet, active, history, daily] = await Promise.all([
    getDB().prepare("SELECT coins_balance FROM user_wallets WHERE uid=?").bind(auth.uid).first<{ coins_balance: number }>(),
    getDB().prepare("SELECT id,duration_min,coins_spent,impressions,taps,started_at,ends_at FROM spotlight_sessions WHERE uid=? AND status='active' AND ends_at>? ORDER BY started_at DESC LIMIT 1")
      .bind(auth.uid, nowIso()).first<Record<string, unknown>>(),
    getDB().prepare("SELECT id,status,duration_min,coins_spent,impressions,taps,started_at,ends_at,ended_at FROM spotlight_sessions WHERE uid=? ORDER BY created_at DESC LIMIT 30")
      .bind(auth.uid).all<Record<string, unknown>>(),
    getDB().prepare("SELECT utc_day,impressions,taps,sessions,coins_spent FROM spotlight_daily WHERE uid=? ORDER BY utc_day DESC LIMIT 30")
      .bind(auth.uid).all<Record<string, unknown>>(),
  ]);
  return json({ catalog: SPOTLIGHT_CATALOG, coins: Number(wallet?.coins_balance || 0), active: active || null, history: history.results || [], daily: daily.results || [] });
}

async function handleSpotlightStart(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail( "Unauthorized", 401);
  if (!(await limited(auth.uid, "spotlight-purchase", 5))) return fail( "Too many spotlight purchases. Try again later.", 429);
  const body = await c.req.json().catch(() => ({})) as { durationMinutes?: unknown; idempotencyKey?: unknown };
  const duration = Number(body.durationMinutes);
  const item = SPOTLIGHT_CATALOG.find((candidate) => candidate.durationMinutes === duration);
  if (!item) return fail( "Choose an available spotlight duration.");
  const rawIdempotencyKey = String(c.req.header("idempotency-key") || body.idempotencyKey || "").trim();
  if (rawIdempotencyKey && (rawIdempotencyKey.length < 8 || rawIdempotencyKey.length > 128 || !/^[\w.:-]+$/.test(rawIdempotencyKey))) {
    return fail("The idempotency key must be 8–128 letters, numbers, dots, underscores, colons, or hyphens.");
  }
  const idempotencyKey = rawIdempotencyKey ? digest(rawIdempotencyKey) : null;
  const db = getDB();
  const stamp = nowIso();
  const sessionId = crypto.randomUUID();
  type StartResult = {
    session: { id: string; status: string; durationMinutes: number; coinsSpent: number; startedAt: string; endsAt: string };
    coins: number;
    replayed: boolean;
  };
  try {
    // The wallet debit, ledger row, and session creation are one SQLite write
    // transaction. A repeated idempotency key returns the original session and
    // cannot charge the wallet twice, even after the active window has ended.
    const transaction = db.raw.transaction(() => {
      db.raw.prepare("INSERT OR IGNORE INTO user_wallets(uid,updated_at) VALUES(?,?)").run(auth.uid, stamp);
      if (idempotencyKey) {
        const previous = db.raw.prepare(`SELECT id,status,duration_min,coins_spent,started_at,ends_at
          FROM spotlight_sessions WHERE uid=? AND idempotency_key=? LIMIT 1`)
          .get(auth.uid, idempotencyKey) as { id: string; status: string; duration_min: number; coins_spent: number; started_at: string; ends_at: string } | undefined;
        if (previous) {
          if (Number(previous.duration_min) !== item.durationMinutes) throw new Error("spotlight_idempotency_conflict");
          const wallet = db.raw.prepare("SELECT coins_balance FROM user_wallets WHERE uid=?").get(auth.uid) as { coins_balance: number };
          return {
            session: { id: previous.id, status: previous.status, durationMinutes: Number(previous.duration_min), coinsSpent: Number(previous.coins_spent), startedAt: previous.started_at, endsAt: previous.ends_at },
            coins: Number(wallet.coins_balance), replayed: true,
          } satisfies StartResult;
        }
      }
      db.raw.prepare("UPDATE spotlight_sessions SET status='spent',ended_at=ends_at,updated_at=? WHERE uid=? AND status='active' AND ends_at<=?")
        .run(stamp, auth.uid, stamp);
      const active = db.raw.prepare("SELECT id FROM spotlight_sessions WHERE uid=? AND status='active' AND ends_at>? LIMIT 1")
        .get(auth.uid, stamp) as { id: string } | undefined;
      if (active) throw new Error("spotlight_active");
      const debit = db.raw.prepare(`UPDATE user_wallets SET coins_balance=coins_balance-?,total_coins_spent=total_coins_spent+?,updated_at=?
        WHERE uid=? AND coins_balance>=?`).run(item.coins, item.coins, stamp, auth.uid, item.coins);
      if (Number(debit.changes || 0) !== 1) throw new Error("spotlight_insufficient_coins");
      const wallet = db.raw.prepare("SELECT coins_balance FROM user_wallets WHERE uid=?").get(auth.uid) as { coins_balance: number };
      const endsAt = new Date(Date.now() + item.durationMinutes * 60_000).toISOString();
      db.raw.prepare(`INSERT INTO spotlight_sessions(id,uid,source,status,duration_min,coins_spent,started_at,ends_at,created_at,updated_at,idempotency_key)
        VALUES(?,?,'coins','active',?,?,?,?,?,?,?)`).run(sessionId, auth.uid, item.durationMinutes, item.coins, stamp, endsAt, stamp, stamp, idempotencyKey);
      db.raw.prepare(`INSERT INTO wallet_transactions(id,uid,type,currency,amount,balance_after,description,reference_id,reference_type,created_at)
        VALUES(?,?,'spend','coins',?,?,? ,?,'spotlight',?)`).run(
        crypto.randomUUID(), auth.uid, -item.coins, wallet.coins_balance,
        `Spotlight for ${item.durationMinutes} minutes`, sessionId, stamp,
      );
      db.raw.prepare(`INSERT INTO spotlight_daily(utc_day,uid,impressions,taps,sessions,coins_spent,updated_at)
        VALUES(?,?,0,0,1,?,?) ON CONFLICT(utc_day,uid) DO UPDATE SET sessions=sessions+1,
        coins_spent=coins_spent+excluded.coins_spent,updated_at=excluded.updated_at`)
        .run(stamp.slice(0, 10), auth.uid, item.coins, stamp);
      return {
        session: { id: sessionId, status: "active", durationMinutes: item.durationMinutes, coinsSpent: item.coins, startedAt: stamp, endsAt },
        coins: Number(wallet.coins_balance), replayed: false,
      } satisfies StartResult;
    });
    const result = (transaction as unknown as { immediate: () => StartResult }).immediate();
    return json({ ok: true, ...result }, result.replayed ? 200 : 201);
  } catch (error) {
    if (error instanceof Error && error.message === "spotlight_active") return fail( "Your current spotlight is still running.", 409);
    if (error instanceof Error && error.message === "spotlight_insufficient_coins") return fail( "You do not have enough coins.", 402);
    if (error instanceof Error && error.message === "spotlight_idempotency_conflict") return fail("That idempotency key was already used for a different spotlight duration.", 409);
    console.error("[spotlight_start]", error instanceof Error ? error.name : "unknown");
    return fail( "Spotlight could not start. Please try again.", 503);
  }
}

async function recordExposure(uid: string, viewerUid: string, sessionId: string, kind: "impression" | "tap"): Promise<void> {
  if (uid === viewerUid) return;
  const stamp = nowIso(), day = stamp.slice(0, 10);
  const table = kind === "impression" ? "spotlight_exposures" : "spotlight_taps";
  const column = kind === "impression" ? "impressions" : "taps";
  const db = getDB();
  const transaction = db.raw.transaction(() => {
    const inserted = db.raw.prepare(`INSERT OR IGNORE INTO ${table}(session_id,viewer_uid,utc_day,created_at)
      SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM spotlight_sessions WHERE id=? AND uid=? AND status='active' AND ends_at>?)`)
      .run(sessionId, viewerUid, day, stamp, sessionId, uid, stamp);
    if (Number(inserted.changes || 0) !== 1) return;
    const updated = db.raw.prepare(`UPDATE spotlight_sessions SET ${column}=${column}+1,updated_at=?
      WHERE id=? AND uid=? AND status='active' AND ends_at>?`).run(stamp, sessionId, uid, stamp);
    if (Number(updated.changes || 0) !== 1) throw new Error("spotlight_session_inactive");
    db.raw.prepare(`INSERT INTO spotlight_daily(utc_day,uid,${column},updated_at) VALUES(?,?,1,?)
      ON CONFLICT(utc_day,uid) DO UPDATE SET ${column}=${column}+1,updated_at=excluded.updated_at`)
      .run(day, uid, stamp);
  });
  (transaction as unknown as { immediate: () => void }).immediate();
}

/** Count an impression only after a ranked page is ready to be returned. */
export async function recordSpotlightImpressions<T extends { row: Record<string, unknown> }>(
  page: T[], viewerUid: string,
): Promise<void> {
  await Promise.allSettled(page.map((entry) => {
    const uid = String(entry.row.uid || "");
    const sessionId = String(entry.row.spotlight_session_id || "");
    return uid && sessionId ? recordExposure(uid, viewerUid, sessionId, "impression") : Promise.resolve();
  }));
}

export async function recordSpotlightTap(uid: string, viewerUid: string): Promise<void> {
  if (!uid || !viewerUid || uid === viewerUid) return;
  const session = await getDB().prepare("SELECT id FROM spotlight_sessions WHERE uid=? AND status='active' AND ends_at>? ORDER BY started_at DESC LIMIT 1")
    .bind(uid, nowIso()).first<{ id: string }>();
  if (!session) return;
  const shown = await getDB().prepare(
    "SELECT 1 AS shown FROM spotlight_exposures WHERE session_id=? AND viewer_uid=? LIMIT 1",
  ).bind(session.id, viewerUid).first<{ shown: number }>();
  if (shown) await recordExposure(uid, viewerUid, session.id, "tap");
}

/**
 * Close finished spotlight sessions.
 *
 * Without this a spent session keeps `status='active'` forever: the deck keeps
 * re-promoting a member who stopped paying, and the daily rollup never gets the
 * session's impressions, so the admin analytics report under-counts every one of
 * them. Called by the ecosystem worker every 30 seconds; each session is closed
 * with a guarded UPDATE so a second sweep in the same window is a no-op.
 */
export async function processSpotlightExpiry(now = Date.now()): Promise<{ count: number; degraded: boolean }> {
  const stamp = new Date(now).toISOString();
  try {
    const rows = await getDB().prepare(
      "SELECT id FROM spotlight_sessions WHERE status='active' AND ends_at<=? ORDER BY ends_at LIMIT 200",
    ).bind(stamp).all<{ id: string }>();
    let count = 0;
    for (const row of rows.results || []) {
      const closed = await getDB().prepare(
        "UPDATE spotlight_sessions SET status='spent',ended_at=COALESCE(ended_at,ends_at),updated_at=? WHERE id=? AND status='active'",
      ).bind(stamp, row.id).run();
      if (Number(closed.meta?.changes || 0) === 1) count++;
    }
    return { count, degraded: false };
  } catch (error) {
    console.warn("[spotlight_expiry]", error instanceof Error ? error.name : "unknown");
    return { count: 0, degraded: true };
  }
}

/** Mark expired grants in the same consent audit trail used for approvals. */
export async function processAlbumGrantExpiry(now = Date.now()): Promise<{ count: number; degraded: boolean }> {
  const db = getDB();
  const stamp = new Date(now).toISOString();
  try {
    const rows = await db.prepare(`SELECT id,album_id,owner_uid FROM photo_album_grants
      WHERE status='approved' AND expires_at IS NOT NULL AND expires_at<=?
      ORDER BY expires_at LIMIT 200`).bind(stamp)
      .all<{ id: string; album_id: string; owner_uid: string }>();
    let count = 0;
    for (const row of rows.results || []) {
      const expire = db.raw.transaction(() => {
        const changed = db.raw.prepare(`UPDATE photo_album_grants SET status='expired',decided_at=?,updated_at=?
          WHERE id=? AND status='approved' AND expires_at IS NOT NULL AND expires_at<=?`)
          .run(stamp, stamp, row.id, stamp);
        if (Number(changed.changes || 0) !== 1) return false;
        db.raw.prepare(`INSERT INTO photo_album_access_log(album_id,actor_uid,action,granted_id,created_at)
          VALUES(?,?,'expire',?,?)`).run(row.album_id, row.owner_uid, row.id, stamp);
        return true;
      });
      if ((expire as unknown as { immediate: () => boolean }).immediate()) count++;
    }
    return { count, degraded: false };
  } catch (error) {
    console.warn("[album_grant_expiry]", error instanceof Error ? error.name : "unknown");
    return { count: 0, degraded: true };
  }
}

/**
 * End the running spotlight early and refund what is left.
 *
 * Prorating by the remaining wall-clock time is the honest refund: a member who
 * cancels with thirty of sixty minutes left gets half back, not everything, and
 * the ledger row records the amount actually returned.
 */
async function handleSpotlightCancel(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail("Unauthorized", 401);
  if (!(await limited(auth.uid, "spotlight-cancel", 5))) return fail("Too many cancellation requests. Try again shortly.", 429);
  const db = getDB();
  const stamp = nowIso();
  const active = await db.prepare("SELECT id,coins_spent,started_at,ends_at,duration_min FROM spotlight_sessions WHERE uid=? AND status='active' AND ends_at>? ORDER BY started_at DESC LIMIT 1")
    .bind(auth.uid, stamp).first<{ id: string; coins_spent: number; started_at: string; ends_at: string; duration_min: number }>();
  if (!active) return fail("There is no running spotlight to cancel.", 404);

  const nowMs = Date.now();
  const total = Math.max(0, Number(active.duration_min) * 60_000);
  const endsAtMs = new Date(active.ends_at).getTime();
  const startedAtMs = new Date(active.started_at).getTime();
  const byEnd = Number.isFinite(endsAtMs) ? Math.max(0, endsAtMs - nowMs) : total;
  const byStart = Number.isFinite(startedAtMs) && total > 0 ? Math.max(0, total - Math.max(0, nowMs - startedAtMs)) : byEnd;
  const remaining = Math.min(byEnd, byStart);
  const refund = total > 0 ? Math.floor((Number(active.coins_spent) || 0) * Math.max(0, Math.min(1, remaining / total))) : 0;

  try {
    const transaction = db.raw.transaction(() => {
      const cancelled = db.raw.prepare("UPDATE spotlight_sessions SET status='cancelled',ended_at=?,updated_at=? WHERE id=? AND uid=? AND status='active' AND ends_at>?")
        .run(stamp, stamp, active.id, auth.uid, stamp);
      if (Number(cancelled.changes || 0) !== 1) throw new Error("spotlight_not_active");
      if (refund > 0) {
        db.raw.prepare("INSERT OR IGNORE INTO user_wallets(uid,updated_at) VALUES(?,?)").run(auth.uid, stamp);
        const debited = db.raw.prepare("UPDATE user_wallets SET coins_balance=coins_balance+?,updated_at=? WHERE uid=?")
          .run(refund, stamp, auth.uid);
        if (Number(debited.changes || 0) !== 1) throw new Error("spotlight_refund_failed");
        const wallet = db.raw.prepare("SELECT coins_balance FROM user_wallets WHERE uid=?").get(auth.uid) as { coins_balance: number };
        db.raw.prepare(`INSERT INTO wallet_transactions(id,uid,type,currency,amount,balance_after,description,reference_id,reference_type,created_at)
          VALUES(?,?,'refund','coins',?,?,?,?,'spotlight',?)`).run(
          crypto.randomUUID(), auth.uid, refund, wallet.coins_balance,
          `Spotlight cancelled — ${refund} coin${refund === 1 ? "" : "s"} returned`, active.id, stamp,
        );
      }
      return refund;
    });
    return json({ ok: true, refunded: (transaction as unknown as { immediate: () => number }).immediate() });
  } catch (error) {
    if (error instanceof Error && error.message === "spotlight_not_active") {
      return fail("That spotlight has already ended or was cancelled.", 409);
    }
    if (error instanceof Error && error.message === "spotlight_refund_failed") {
      return fail("The refund could not be applied. Please contact support.", 409);
    }
    console.error("[spotlight_cancel]", error instanceof Error ? error.name : "unknown");
    return fail("The spotlight could not be cancelled. Please try again.", 503);
  }
}

/**
 * Spotlight economics for the admin console.
 *
 * The one number that decides whether the product is worth keeping is the tap
 * rate: impressions are what a member paid for, taps are what it produced.
 */
async function handleAdminSpotlightStats(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail("Unauthorized", 401);
  const admin = await requireAdminAccess(c, "viewer");
  if (!admin) return fail("Forbidden", 403);

  const url = new URL(c.req.url);
  // The window is a server-owned constant, not a query parameter: no console widget sends one yet, and a parameter nothing produces is dead surface.
  const days = SPOTLIGHT_ADMIN_WINDOW_DAYS;
  const totals = await getDB().prepare(`
    SELECT COUNT(*) AS sessions,
           COALESCE(SUM(coins_spent),0) AS coinsSpent,
           COALESCE(SUM(impressions),0) AS impressions,
           COALESCE(SUM(taps),0) AS taps,
           COUNT(DISTINCT uid) AS members
    FROM spotlight_sessions
  `).first<{ sessions: number; coinsSpent: number; impressions: number; taps: number; members: number }>();

  const daily = await getDB().prepare(
    "SELECT utc_day,impressions,taps,sessions,coins_spent FROM spotlight_daily WHERE utc_day>=date('now',?) ORDER BY utc_day DESC",
  ).bind(`-${days} day`).all<Record<string, unknown>>();

  const top = await getDB().prepare(`
    SELECT s.uid AS uid, COUNT(*) AS sessions, COALESCE(SUM(s.coins_spent),0) AS coinsSpent,
           COALESCE(SUM(s.impressions),0) AS impressions, COALESCE(SUM(s.taps),0) AS taps,
           p.full_name AS fullName
    FROM spotlight_sessions s LEFT JOIN profiles p ON p.uid = s.uid
    GROUP BY s.uid ORDER BY coinsSpent DESC LIMIT 25
  `).all<Record<string, unknown>>();

  const impressions = Number(totals?.impressions || 0);
  return json({
    days,
    totals: {
      sessions: Number(totals?.sessions || 0),
      coinsSpent: Number(totals?.coinsSpent || 0),
      impressions,
      taps: Number(totals?.taps || 0),
      // Taps per impression, as a percentage. Zero impressions means zero rate,
      // never a division by zero.
      tapRate: impressions > 0 ? (Number(totals?.taps || 0) / impressions) : 0,
      members: Number(totals?.members || 0),
    },
    daily: daily.results || [],
    top: top.results || [],
    prices: SPOTLIGHT_CATALOG,
  });
}

/**
 * Grant a spotlight from the console, free of charge.
 *
 * Support recovery and campaign comps both need this. It writes a session with
 * `source='admin'` and no wallet movement, so the economics report can separate
 * paid spotlights from gifted ones.
 */
async function handleAdminSpotlightGrant(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail("Unauthorized", 401);
  const admin = await requireAdminAccess(c, "manager");
  if (!admin) return fail("Forbidden", 403);

  const body = await c.req.json().catch(() => null) as { uid?: unknown; durationMinutes?: unknown } | null;
  const uid = typeof body?.uid === "string" ? body.uid.trim() : "";
  const durationMinutes = Number(body?.durationMinutes);
  const item = SPOTLIGHT_CATALOG.find((candidate) => candidate.durationMinutes === durationMinutes);
  if (!uid || uid.length > 64) return fail("A member is required.", 400);
  if (!item) return fail("Choose an available spotlight duration.", 400);

  const profile = await getDB().prepare("SELECT uid FROM profiles WHERE uid=?").bind(uid).first<{ uid: string }>();
  if (!profile) return fail("Member not found.", 404);

  const stamp = nowIso();
  const sessionId = crypto.randomUUID();
  try {
    // An already-running spotlight would be shadowed by the new one, and the
    // member would pay twice for one window, so refuse instead.
    const clash = await getDB().prepare("SELECT id FROM spotlight_sessions WHERE uid=? AND status='active' AND ends_at>? LIMIT 1")
      .bind(uid, stamp).first<{ id: string }>();
    if (clash) return fail("That member already has a running spotlight.", 409);

    await getDB().prepare(`INSERT INTO spotlight_sessions(id,uid,source,status,duration_min,coins_spent,started_at,ends_at,created_at,updated_at)
      VALUES(?,?,'admin','active',?,0,?,?,?,?)`).bind(
      sessionId, uid, item.durationMinutes, stamp,
      new Date(Date.now() + item.durationMinutes * 60_000).toISOString(), stamp, stamp,
    ).run();
    return json({ ok: true, id: sessionId, uid, durationMinutes: item.durationMinutes }, 201);
  } catch (error) {
    console.error("[spotlight_grant]", error instanceof Error ? error.name : "unknown");
    return fail("The spotlight could not be granted. Please try again.", 503);
  }
}

export function registerRelationshipDepthRoutes(app: any): void {
  app.get("/api/relationship/prompts", handlePrompts);
  app.put("/api/relationship/prompts/:promptId", handleSavePrompt);
  app.delete("/api/relationship/prompts/:promptId", handleDeletePrompt);
  app.post("/api/relationship/prompts/:answerId/flag", handleFlagPrompt);

  app.post("/api/relationship/icebreakers/:icebreakerId/use", handleIcebreakerUse);
  app.post("/api/relationship/icebreakers/:icebreakerId/feedback", handleIcebreakerFeedback);

  app.get("/api/relationship/albums", handleAlbums);
  app.post("/api/relationship/albums", handleAlbums);
  app.patch("/api/relationship/albums/:albumId", handleAlbumUpdate);
  app.delete("/api/relationship/albums/:albumId", handleAlbumUpdate);
  app.get("/api/relationship/albums/:albumId/items", handleAlbumItems);
  app.post("/api/relationship/albums/:albumId/items", handleAlbumItems);
  app.delete("/api/relationship/albums/:albumId/items/:itemId", handleAlbumItemDelete);
  app.get("/api/relationship/albums/:albumId/items/:itemId/content", handleAlbumMedia);
  app.get("/api/relationship/albums/:albumId/audit", handleAlbumAudit);
  app.post("/api/relationship/albums/:albumId/request", handleAlbumRequest);
  app.patch("/api/relationship/albums/grants/:grantId", handleGrantDecision);
  app.delete("/api/relationship/albums/grants/:grantId", handleGrantDecision);

  app.get("/api/relationship/spotlight", handleSpotlightCatalog);
  app.post("/api/relationship/spotlight", handleSpotlightStart);
  app.post("/api/relationship/spotlight/cancel", handleSpotlightCancel);
  app.get("/api/admin/spotlight/stats", handleAdminSpotlightStats);
  app.post("/api/admin/spotlight/grant", handleAdminSpotlightGrant);
}
