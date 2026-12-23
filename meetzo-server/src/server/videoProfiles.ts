// Meetzo Video Profiles & Stories Module
// Video profiles, stories, live streaming, video dating events

import type { Context } from "hono";
import { config } from "../config.js";
import { getDB, getPhotos, checkRateLimit, json, err, corsHeaders, type AppVariables } from "./env.js";
import { countryFromLocation, nowIso } from "../shared/common.js";
import { createNotification } from "./notifications.js";
import { accountRestricted, readSessionAccount } from "./accountAccess.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;

type StoryAccessRecord = { uid: string; visibility: string; custom_viewers_json: string };

function isAllowedStoryMediaOrigin(url: URL, requestUrl: string): boolean {
  if (!url.pathname.startsWith("/photos/")) return false;
  try {
    if (url.origin === new URL(requestUrl).origin) return true;
  } catch { /* ignore */ }
  try {
    const pub = new URL(config.publicApiUrl);
    if (url.origin === pub.origin) return true;
    // Behind TLS-terminating reverse proxies, Hono sees http:// while public URL is https://
    if (url.hostname === pub.hostname) return true;
  } catch { /* ignore */ }
  return false;
}

const STORY_VIDEO_OPEN_RANGE_CHUNK_BYTES = 2 * 1024 * 1024;
const STORY_MEDIA_CACHE_CONTROL = "private, max-age=300, stale-while-revalidate=60";

function normalizeEtag(raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  return `"${raw.trim().replace(/^W\//i, "").replace(/^"|"$/g, "")}"`;
}

function etagMatches(header: string | undefined, etag: string | undefined): boolean {
  if (!header || !etag) return false;
  const trimmed = header.trim();
  if (trimmed === "*") return true;
  return trimmed.split(",").some((candidate) => normalizeEtag(candidate) === etag);
}

async function ownedStoryPhotoEntry(
  uid: string,
  reference: unknown,
  requestUrl: string,
  expectedKind?: "story-private-image" | "story-video",
): Promise<{ key: string; meta: any } | null> {
  if (typeof reference !== "string" || !reference.trim()) return null;
  try {
    const url = new URL(reference, requestUrl);
    if (!isAllowedStoryMediaOrigin(url, requestUrl)) return null;
    const key = decodeURIComponent(url.pathname.slice("/photos/".length));
    if (!key.startsWith(`${uid}/`) || key.includes("..") || key.includes("\\")) return null;
    const object = await getPhotos().head(key);
    return object?.customMetadata?.uid === uid
      && (!expectedKind || object.customMetadata.mediaKind === expectedKind)
      ? { key, meta: object }
      : null;
  } catch {
    return null;
  }
}

async function ownedStoryPhotoKey(
  uid: string,
  reference: unknown,
  requestUrl: string,
  expectedKind?: "story-private-image" | "story-video",
): Promise<string | null> {
  const entry = await ownedStoryPhotoEntry(uid, reference, requestUrl, expectedKind);
  return entry?.key ?? null;
}

async function uploadedVideoPoster(uid: string, media: unknown, requestUrl: string): Promise<string | null> {
  const key = await ownedStoryPhotoKey(uid, media, requestUrl, "story-video");
  if (!key) return null;
  const video = await getPhotos().head(key);
  const thumbnailKey = video?.customMetadata?.thumbnailKey;
  if (typeof thumbnailKey !== "string" || !thumbnailKey.startsWith(`${uid}/stories/`)) return null;
  return "/photos/" + thumbnailKey.split("/").map(encodeURIComponent).join("/");
}

function isStoryBucketMedia(uid: string, reference: unknown, requestUrl: string): boolean {
  if (typeof reference !== "string" || !reference.trim()) return false;
  try {
    const url = new URL(reference, requestUrl);
    if (!isAllowedStoryMediaOrigin(url, requestUrl)) return false;
    const key = decodeURIComponent(url.pathname.slice("/photos/".length));
    return key.startsWith(`${uid}/stories/`) && !key.includes("..") && !key.includes("\\");
  } catch {
    return false;
  }
}

async function storyProfileAccess(uid: string) {
  return getDB().prepare("SELECT location,plan_tier,premium_status,premium_expires_at FROM profiles WHERE uid=?")
    .bind(uid)
    .first<{ location: string | null; plan_tier: string | null; premium_status: string | null; premium_expires_at: string | null }>();
}

async function activeStoryCloseFriendCount(ownerUid: string): Promise<number> {
  const result = await getDB().prepare(`
    SELECT COUNT(DISTINCT cf.friend_uid) AS count
    FROM story_close_friends AS cf
    JOIN match_participants AS viewer ON viewer.uid = cf.friend_uid
    JOIN match_participants AS owner ON owner.match_id = viewer.match_id AND owner.uid = cf.owner_uid
    JOIN matches AS m ON m.id = owner.match_id
    JOIN profiles AS friend ON friend.uid = cf.friend_uid
    WHERE cf.owner_uid = ?
      AND friend.moderation_status = 'clear' AND COALESCE(friend.incognito, 0) = 0
      AND NOT EXISTS (
        SELECT 1 FROM blocks AS b
        WHERE (b.blocker_uid = cf.owner_uid AND b.blocked_uid = cf.friend_uid)
           OR (b.blocker_uid = cf.friend_uid AND b.blocked_uid = cf.owner_uid)
      )
  `).bind(ownerUid).first<{ count: number }>();
  return Number(result?.count || 0);
}

async function canViewStory(uid: string, story: StoryAccessRecord): Promise<boolean> {
  if (story.uid === uid) return true;
  const owner = readSessionAccount(story.uid);
  if (!owner || accountRestricted(owner)) return false;
  const blocked = await getDB().prepare(`
    SELECT 1 AS blocked
    FROM blocks AS b
    WHERE (b.blocker_uid = ? AND b.blocked_uid = ?)
       OR (b.blocker_uid = ? AND b.blocked_uid = ?)
    LIMIT 1
  `).bind(story.uid, uid, uid, story.uid).first<{ blocked: number }>();
  if (blocked) return false;
  if (story.visibility === "matches") {
    const match = await getDB().prepare(`
      SELECT 1 AS allowed
      FROM match_participants AS viewer
      JOIN match_participants AS owner ON owner.match_id = viewer.match_id
      JOIN matches AS m ON m.id = viewer.match_id
      WHERE viewer.uid = ? AND owner.uid = ?
      LIMIT 1
    `).bind(uid, story.uid).first<{ allowed: number }>();
    return Boolean(match);
  }
  if (story.visibility === "close_friends") {
    const friendship = await getDB().prepare(`
      SELECT 1 AS allowed
      FROM story_close_friends AS cf
      JOIN match_participants AS viewer ON viewer.uid = cf.friend_uid
      JOIN match_participants AS owner ON owner.match_id = viewer.match_id AND owner.uid = cf.owner_uid
      JOIN matches AS m ON m.id = owner.match_id
      JOIN profiles AS friend ON friend.uid = cf.friend_uid
      WHERE cf.owner_uid = ? AND cf.friend_uid = ?
        AND friend.moderation_status = 'clear' AND COALESCE(friend.incognito, 0) = 0
        AND NOT EXISTS (
          SELECT 1 FROM blocks AS b
          WHERE (b.blocker_uid = cf.owner_uid AND b.blocked_uid = cf.friend_uid)
             OR (b.blocker_uid = cf.friend_uid AND b.blocked_uid = cf.owner_uid)
        )
      LIMIT 1
    `).bind(story.uid, uid).first<{ allowed: number }>();
    return Boolean(friendship);
  }
  if (story.visibility === "custom") {
    try {
      const viewers: unknown = JSON.parse(story.custom_viewers_json || "[]");
      return Array.isArray(viewers) && viewers.some((viewer) => viewer === uid);
    } catch {
      return false;
    }
  }
  if (["country", "global", "public"].includes(story.visibility)) {
    if (story.visibility === "global" || story.visibility === "public") return true;
    const [owner, viewer] = await Promise.all([storyProfileAccess(story.uid), storyProfileAccess(uid)]);
    const ownerCountry = countryFromLocation(owner?.location);
    const viewerCountry = countryFromLocation(viewer?.location);
    return Boolean(ownerCountry && viewerCountry && ownerCountry === viewerCountry);
  }
  // Unknown or unconfigured visibility values fail closed.
  return false;
}

/** Return current mutual matches with private membership flags. */
export async function handleStoryCloseFriends(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const db = getDB();
  const method = c.req.method;

  if (method === "GET") {
    const limited = await checkRateLimit(db, `story:close-friends:read:${auth.uid}`, 120, 60_000);
    if (!limited.allowed) return err("Too many requests. Try again shortly.", 429);
    const [candidates, selected] = await Promise.all([
      db.prepare(`
        SELECT DISTINCT p.uid, p.full_name, p.photos
        FROM match_participants AS mine
        JOIN match_participants AS theirs ON theirs.match_id = mine.match_id AND theirs.uid != mine.uid
        JOIN matches AS m ON m.id = mine.match_id
        JOIN profiles AS p ON p.uid = theirs.uid
        WHERE mine.uid = ? AND p.moderation_status = 'clear'
          AND COALESCE(p.incognito, 0) = 0
          AND NOT EXISTS (
            SELECT 1 FROM blocks AS b
            WHERE (b.blocker_uid = mine.uid AND b.blocked_uid = theirs.uid)
               OR (b.blocker_uid = theirs.uid AND b.blocked_uid = mine.uid)
          )
        ORDER BY p.full_name COLLATE NOCASE, p.uid
        LIMIT 100
      `).bind(auth.uid).all<{ uid: string; full_name: string | null; photos: string | null }>(),
      db.prepare(`
        SELECT DISTINCT cf.friend_uid, cf.created_at
        FROM story_close_friends AS cf
        JOIN match_participants AS viewer ON viewer.uid = cf.friend_uid
        JOIN match_participants AS owner ON owner.match_id = viewer.match_id AND owner.uid = cf.owner_uid
        JOIN matches AS m ON m.id = owner.match_id
        JOIN profiles AS friend ON friend.uid = cf.friend_uid
        WHERE cf.owner_uid = ? AND friend.moderation_status = 'clear' AND COALESCE(friend.incognito, 0) = 0
          AND NOT EXISTS (
            SELECT 1 FROM blocks AS b
            WHERE (b.blocker_uid = cf.owner_uid AND b.blocked_uid = cf.friend_uid)
               OR (b.blocker_uid = cf.friend_uid AND b.blocked_uid = cf.owner_uid)
          )
        ORDER BY cf.created_at, cf.friend_uid
      `)
        .bind(auth.uid).all<{ friend_uid: string }>(),
    ]);
    return json({
      candidates: (candidates.results || []).map((row) => ({ uid: row.uid, fullName: row.full_name || "", photos: row.photos || null })),
      friendUids: (selected.results || []).map((row) => row.friend_uid),
      maxFriends: 100,
    });
  }

  if (method !== "PUT") return err("Method not allowed", 405);
  const limited = await checkRateLimit(db, `story:close-friends:${auth.uid}`, 20, 60 * 60_000);
  if (!limited.allowed) return err("Too many close friends updates. Try again later.", 429);

  const body = await c.req.json().catch(() => null) as { friendUids?: unknown } | null;
  if (!body || !Array.isArray(body.friendUids) || body.friendUids.length > 100
    || body.friendUids.some((uid) => typeof uid !== "string" || uid.length < 1 || uid.length > 200)) {
    return err("friendUids must be an array of at most 100 member IDs", 400);
  }
  const friendUids = [...new Set(body.friendUids as string[])];
  if (friendUids.length !== body.friendUids.length) return err("Duplicate close friends are not allowed", 400);
  if (friendUids.some((uid) => uid === auth.uid)) return err("You cannot add yourself", 400);

  if (friendUids.length) {
    const eligible = await db.prepare(`
      SELECT DISTINCT theirs.uid
      FROM match_participants AS mine
      JOIN match_participants AS theirs ON theirs.match_id = mine.match_id AND theirs.uid != mine.uid
      JOIN matches AS m ON m.id = mine.match_id
      JOIN profiles AS p ON p.uid = theirs.uid
      WHERE mine.uid = ? AND EXISTS (
        SELECT 1 FROM json_each(?) AS requested WHERE requested.type = 'text' AND requested.value = theirs.uid
      )
        AND p.moderation_status = 'clear' AND COALESCE(p.incognito, 0) = 0
        AND NOT EXISTS (
          SELECT 1 FROM blocks AS b
          WHERE (b.blocker_uid = mine.uid AND b.blocked_uid = theirs.uid)
             OR (b.blocker_uid = theirs.uid AND b.blocked_uid = mine.uid)
        )
    `).bind(auth.uid, JSON.stringify(friendUids)).all<{ uid: string }>();
    const eligibleUids = new Set((eligible.results || []).map((row) => row.uid));
    if (friendUids.some((uid) => !eligibleUids.has(uid))) {
      return err("Close friends must be clear, unblocked members you have matched with", 400);
    }
  }

  const stamp = nowIso();
  const statements = [db.prepare("DELETE FROM story_close_friends WHERE owner_uid = ?").bind(auth.uid)];
  if (friendUids.length) {
    statements.push(db.prepare(`
      INSERT INTO story_close_friends(owner_uid, friend_uid, created_at)
      SELECT ?, requested.value, ? FROM json_each(?) AS requested
      WHERE requested.type = 'text'
    `).bind(auth.uid, stamp, JSON.stringify(friendUids)));
  }
  await db.batch(statements);
  return json({ ok: true, friendUids, updatedAt: stamp });
}

/** The match id shared by two members, or null. Reads like a relationship guard
 *  and is reused by every module that must refuse a stranger — stories, live
 *  rooms, private albums and the icebreaker shelf all ask the same question. */
export async function findSharedMatchId(uid: string, otherUid: string): Promise<string | null> {
  const match = await getDB().prepare(`
    SELECT viewer.match_id
    FROM match_participants AS viewer
    JOIN match_participants AS other ON other.match_id = viewer.match_id
    JOIN matches AS m ON m.id = viewer.match_id
    WHERE viewer.uid = ? AND other.uid = ?
    LIMIT 1
  `).bind(uid, otherUid).first<{ match_id: string }>();
  return match?.match_id ?? null;
}

// ---------------------------------------------------------------------------
// Video Profiles
// ---------------------------------------------------------------------------

export async function handleUploadVideoProfile(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  return err("Video profile uploads are unavailable until moderation and media storage are configured", 503);
}

export async function handleGetVideoProfiles(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const targetUid = c.req.query("uid") || auth.uid;

  // If viewing own videos, show all statuses. If viewing others, only approved.
  const isOwn = targetUid === auth.uid;
  const statusFilter = isOwn ? "" : "AND status = 'approved'";

  const videos = await getDB().prepare(`
    SELECT * FROM video_profiles
    WHERE uid = ? ${statusFilter}
    ORDER BY display_order, created_at DESC
  `).bind(targetUid).all<Record<string, unknown>>();

  return json({ videoProfiles: videos.results || [] });
}

export async function handleUpdateVideoProfile(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const videoId = c.req.param("videoId");
  const body = await c.req.json().catch(() => ({})) as { caption?: string; displayOrder?: number };

  const updates: string[] = [];
  const params: unknown[] = [];

  if (body.caption !== undefined) { updates.push("caption = ?"); params.push(body.caption); }
  if (body.displayOrder !== undefined) { updates.push("display_order = ?"); params.push(body.displayOrder); }

  if (updates.length === 0) return err("No updates provided", 400);

  updates.push("updated_at = ?");
  params.push(nowIso());
  params.push(videoId);
  params.push(auth.uid);

  const result = await getDB().prepare(`UPDATE video_profiles SET ${updates.join(", ")} WHERE id = ? AND uid = ?`).bind(...params).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Video profile not found", 404);

  return json({ ok: true });
}

export async function handleDeleteVideoProfile(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const videoId = c.req.param("videoId");

  const result = await getDB().prepare("DELETE FROM video_profiles WHERE id = ? AND uid = ?").bind(videoId, auth.uid).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Video profile not found", 404);

  return json({ ok: true });
}

export async function handleLikeVideoProfile(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const videoId = c.req.param("videoId");

  // Verify video exists and is approved
  const video = await getDB().prepare("SELECT uid FROM video_profiles WHERE id = ? AND status = 'approved'").bind(videoId).first<{ uid: string }>();
  if (!video) return err("Video not found", 404);
  if (video.uid === auth.uid) return err("Cannot like your own video", 400);

  const createdAt = nowIso();

  try {
    await getDB().prepare("INSERT INTO video_profile_likes (video_id, uid, created_at) VALUES (?, ?, ?)")
      .bind(videoId, auth.uid, createdAt).run();

    // Increment like count
    await getDB().prepare("UPDATE video_profiles SET likes_count = likes_count + 1 WHERE id = ?").bind(videoId).run();
  } catch (e: any) {
    if (e.message?.includes('UNIQUE')) {
      return err("Already liked", 409);
    }
    throw e;
  }

  return json({ ok: true });
}

export async function handleUnlikeVideoProfile(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const videoId = c.req.param("videoId");

  const result = await getDB().prepare("DELETE FROM video_profile_likes WHERE video_id = ? AND uid = ?").bind(videoId, auth.uid).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Like not found", 404);

  await getDB().prepare("UPDATE video_profiles SET likes_count = likes_count - 1 WHERE id = ?").bind(videoId).run();

  return json({ ok: true });
}

// ---------------------------------------------------------------------------
// Stories
// ---------------------------------------------------------------------------

type StoryTextOverlayInput = { text: string; x: number; y: number; color: string; font?: string; animation?: string };
type StoryStickerInput = { stickerId: string; x: number; y: number; scale: number; rotation: number };

function isStoryTextOverlays(value: unknown): value is StoryTextOverlayInput[] {
  return Array.isArray(value) && value.length <= 5 && value.every((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const overlay = item as Record<string, unknown>;
    return typeof overlay.text === "string" && overlay.text.trim().length > 0 && overlay.text.length <= 160
      && typeof overlay.x === "number" && Number.isFinite(overlay.x) && overlay.x >= 0 && overlay.x <= 100
      && typeof overlay.y === "number" && Number.isFinite(overlay.y) && overlay.y >= 0 && overlay.y <= 100
      && typeof overlay.color === "string" && /^#[\da-f]{6}$/i.test(overlay.color)
      && (overlay.font === undefined || (typeof overlay.font === "string" && overlay.font.length <= 24))
      && (overlay.animation === undefined || (typeof overlay.animation === "string" && overlay.animation.length <= 24));
  });
}

function isStoryStickers(value: unknown): value is StoryStickerInput[] {
  return Array.isArray(value) && value.length <= 8 && value.every((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const sticker = item as Record<string, unknown>;
    return typeof sticker.stickerId === "string" && sticker.stickerId.length > 0 && sticker.stickerId.length <= 24
      && typeof sticker.x === "number" && Number.isFinite(sticker.x) && sticker.x >= 0 && sticker.x <= 100
      && typeof sticker.y === "number" && Number.isFinite(sticker.y) && sticker.y >= 0 && sticker.y <= 100
      && typeof sticker.scale === "number" && Number.isFinite(sticker.scale) && sticker.scale >= 0.5 && sticker.scale <= 3
      && typeof sticker.rotation === "number" && Number.isFinite(sticker.rotation) && sticker.rotation >= -180 && sticker.rotation <= 180;
  });
}

export async function handleCreateStory(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const rl = await checkRateLimit(getDB(), `story:create:${auth.uid}`, 20, 3600_000);
  if (!rl.allowed) return err("Too many stories. Try again later.", 429);

  const body = await c.req.json().catch(() => ({})) as {
    mediaUrl: string;
    mediaType: 'image' | 'video';
    thumbnailUrl?: string;
    durationSeconds?: number;
    caption?: string;
    backgroundColor?: string;
    textOverlays?: Array<{ text: string; x: number; y: number; color: string; font?: string; animation?: string }>;
    stickers?: Array<{ stickerId: string; x: number; y: number; scale: number; rotation: number }>;
    music?: { trackId: string; title: string; artist: string; startTime: number; duration: number };
    locationText?: string;
    locationLat?: number;
    locationLon?: number;
    visibility?: 'public' | 'matches' | 'country' | 'global' | 'close_friends' | 'custom';
    customViewers?: string[];
  };

  const {
    mediaUrl, mediaType, thumbnailUrl, durationSeconds, caption = '',
    backgroundColor, textOverlays = [], stickers = [], music,
    locationText, locationLat, locationLon,
    visibility: requestedVisibility = 'matches', customViewers = []
  } = body;

  const ownerProfile = await storyProfileAccess(auth.uid);
  const visibility = requestedVisibility === "public" ? "global" : requestedVisibility;

  if (typeof mediaUrl !== "string" || !mediaUrl.trim() || mediaUrl.length > 2048 || (mediaType !== "image" && mediaType !== "video")) return err("A valid mediaUrl and mediaType are required", 400);
  if (mediaType === 'video' && (!Number.isFinite(durationSeconds) || Number(durationSeconds) < 1 || Number(durationSeconds) > 65)) return err("Video duration must be between 1 and 65 seconds", 400);
  if (!['country', 'global', 'matches', 'close_friends', 'custom'].includes(visibility)) return err("Invalid story visibility", 400);
  if (visibility === "country" && !countryFromLocation(ownerProfile?.location)) return err("Add your country to your profile before sharing a country-wide story", 400);
  if (visibility === "close_friends") {
    if (await activeStoryCloseFriendCount(auth.uid) === 0) return err("Add at least one active close friend before sharing to this audience", 400);
    const mediaKind = mediaType === "video" ? "story-video" : "story-private-image";
    if (!(await ownedStoryPhotoKey(auth.uid, mediaUrl, c.req.url, mediaKind))) {
      return err("Close-friends stories must use media uploaded to your Meetzo account", 400);
    }
    if (thumbnailUrl && !(await ownedStoryPhotoKey(auth.uid, thumbnailUrl, c.req.url, "story-private-image"))) return err("Close-friends story thumbnails must be uploaded to your Meetzo account", 400);
  }
  if (!Array.isArray(customViewers) || customViewers.length > 500 || customViewers.some((viewer) => typeof viewer !== "string" || !viewer || viewer.length > 200)) {
    return err("customViewers must contain at most 500 valid user IDs", 400);
  }
  if (typeof caption !== "string" || caption.length > 2000) return err("Story caption must be 2000 characters or fewer", 400);
  if (!isStoryTextOverlays(textOverlays)) return err("Story text overlays are invalid", 400);
  if (!isStoryStickers(stickers)) return err("Story stickers are invalid", 400);
  if (backgroundColor !== undefined && backgroundColor !== null && (typeof backgroundColor !== "string" || !/^#[\da-f]{6}$/i.test(backgroundColor))) return err("Story background color is invalid", 400);

  const id = crypto.randomUUID();
  const createdAt = nowIso();
  const expiresAt = new Date(Date.parse(createdAt) + 48 * 60 * 60 * 1000).toISOString();

  await getDB().prepare(`
    INSERT INTO stories (id, uid, media_url, media_type, thumbnail_url, duration_seconds, caption, background_color, text_overlays_json, stickers_json, music_json, location_text, location_lat, location_lon, visibility, custom_viewers_json, status, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
  `).bind(
    id, auth.uid, mediaUrl, mediaType, thumbnailUrl || (mediaType === "video" ? await uploadedVideoPoster(auth.uid, mediaUrl, c.req.url) : null),
    durationSeconds || null, caption, backgroundColor || null,
    JSON.stringify(textOverlays), JSON.stringify(stickers), music ? JSON.stringify(music) : null,
    locationText || null, locationLat || null, locationLon || null,
    visibility, JSON.stringify(customViewers), createdAt, expiresAt
  ).run();

  return json({ story: { id, mediaUrl, mediaType, caption, visibility, createdAt, expiresAt } });
}

export async function handleUpdateStory(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const storyId = c.req.param("storyId");
  const story = await getDB().prepare("SELECT id, expires_at, visibility, media_url, media_type, thumbnail_url FROM stories WHERE id = ? AND uid = ? AND status = 'active'")
    .bind(storyId, auth.uid)
    .first<{ id: string; expires_at: string; visibility: string; media_url: string; media_type: "image" | "video"; thumbnail_url: string | null }>();
  if (!story) return err("Story not found", 404);
  if (new Date(story.expires_at).getTime() <= Date.now()) return err("Story expired", 410);

  const rl = await checkRateLimit(getDB(), `story:update:${auth.uid}`, 60, 3600_000);
  if (!rl.allowed) return err("Too many story updates. Try again later.", 429);

  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return err("A valid story update is required", 400);

  if (story.visibility === "close_friends" && body.visibility !== undefined && body.visibility !== "close_friends"
    && story.media_type === "image" && !Object.prototype.hasOwnProperty.call(body, "mediaUrl")) {
    return err("Re-upload this image before sharing it with a wider audience", 400);
  }

  const switchesToCloseFriends = body.visibility === "close_friends";
  const updatesCloseFriendsMedia = story.visibility === "close_friends" && Object.prototype.hasOwnProperty.call(body, "mediaUrl");
  const remainsCloseFriends = body.visibility === undefined && story.visibility === "close_friends";
  const updatesCloseFriendsThumbnail = remainsCloseFriends && Object.prototype.hasOwnProperty.call(body, "thumbnailUrl");
  if (switchesToCloseFriends || updatesCloseFriendsMedia || updatesCloseFriendsThumbnail) {
    const nextMediaUrl = Object.prototype.hasOwnProperty.call(body, "mediaUrl") ? body.mediaUrl : story.media_url;
    const nextThumbnailUrl = Object.prototype.hasOwnProperty.call(body, "thumbnailUrl")
      ? body.thumbnailUrl
      : Object.prototype.hasOwnProperty.call(body, "mediaUrl") ? null : story.thumbnail_url;
    const nextMediaType = body.mediaType === "video" || body.mediaType === "image" ? body.mediaType : story.media_type;
    const expectedKind = nextMediaType === "video" ? "story-video" : "story-private-image";
    if (!(await ownedStoryPhotoKey(auth.uid, nextMediaUrl, c.req.url, expectedKind))) {
      return err("Close-friends stories must use media uploaded to your Meetzo account", 400);
    }
    if (nextThumbnailUrl && !(await ownedStoryPhotoKey(auth.uid, nextThumbnailUrl, c.req.url, "story-private-image"))) {
      return err("Close-friends story thumbnails must be uploaded to your Meetzo account", 400);
    }
  }

  const updates: string[] = [];
  const values: unknown[] = [];
  if (Object.prototype.hasOwnProperty.call(body, "mediaUrl")) {
    if (typeof body.mediaUrl !== "string" || !body.mediaUrl.trim() || body.mediaUrl.length > 2048) return err("A valid mediaUrl is required", 400);
    const mediaType = body.mediaType === undefined ? "image" : body.mediaType;
    if (mediaType !== "image" && mediaType !== "video") return err("Story media type is invalid", 400);
    const durationSeconds = body.durationSeconds;
    if (mediaType === "video" && (typeof durationSeconds !== "number" || !Number.isFinite(durationSeconds) || durationSeconds < 1 || durationSeconds > 65)) {
      return err("Video duration must be between 1 and 65 seconds", 400);
    }
    updates.push("media_url = ?", "media_type = ?", "thumbnail_url = ?", "duration_seconds = ?");
    const thumbnail = typeof body.thumbnailUrl === "string" && body.thumbnailUrl.trim()
      ? body.thumbnailUrl.trim().slice(0, 2048)
      : mediaType === "video" ? await uploadedVideoPoster(auth.uid, body.mediaUrl, c.req.url) : null;
    values.push(body.mediaUrl.trim(), mediaType, thumbnail, mediaType === "video" ? durationSeconds : null);
  }
  if (Object.prototype.hasOwnProperty.call(body, "caption")) {
    if (typeof body.caption !== "string" || body.caption.length > 2000) return err("Story caption must be 2000 characters or fewer", 400);
    updates.push("caption = ?");
    values.push(body.caption);
  }
  if (Object.prototype.hasOwnProperty.call(body, "visibility")) {
    if (body.visibility !== "public" && body.visibility !== "matches" && body.visibility !== "country" && body.visibility !== "global" && body.visibility !== "close_friends") return err("Story visibility is invalid", 400);
    const ownerProfile = await storyProfileAccess(auth.uid);
    const visibility = body.visibility === "public" ? "global" : body.visibility;
    if (visibility === "country" && !countryFromLocation(ownerProfile?.location)) return err("Add your country to your profile before sharing a country-wide story", 400);
    if (visibility === "close_friends") {
      if (await activeStoryCloseFriendCount(auth.uid) === 0) return err("Add at least one active close friend before sharing to this audience", 400);
    }
    updates.push("visibility = ?");
    values.push(visibility);
  }
  if (Object.prototype.hasOwnProperty.call(body, "textOverlays")) {
    if (!isStoryTextOverlays(body.textOverlays)) return err("Story text overlays are invalid", 400);
    updates.push("text_overlays_json = ?");
    values.push(JSON.stringify(body.textOverlays));
  }
  if (Object.prototype.hasOwnProperty.call(body, "stickers")) {
    if (!isStoryStickers(body.stickers)) return err("Story stickers are invalid", 400);
    updates.push("stickers_json = ?");
    values.push(JSON.stringify(body.stickers));
  }
  if (Object.prototype.hasOwnProperty.call(body, "backgroundColor")) {
    if (body.backgroundColor !== null && (typeof body.backgroundColor !== "string" || !/^#[\da-f]{6}$/i.test(body.backgroundColor))) return err("Story background color is invalid", 400);
    updates.push("background_color = ?");
    values.push(body.backgroundColor);
  }
  if (updates.length === 0) return err("No editable story fields were provided", 400);

  const result = await getDB().prepare(`UPDATE stories SET ${updates.join(", ")} WHERE id = ? AND uid = ? AND status = 'active' AND expires_at > ?`)
    .bind(...values, storyId, auth.uid, nowIso())
    .run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Story not found or expired", 404);
  return json({ ok: true, storyId });
}

function readStoryJson(value: unknown): unknown {
  try { return typeof value === "string" ? JSON.parse(value) as unknown : null; }
  catch { return null; }
}

export async function handleGetStories(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const targetUid = c.req.query("uid");
  const includeExpired = c.req.query("include_expired") === "true";
  if (includeExpired && targetUid !== auth.uid) return err("Expired stories are only available to their owner", 403);

  let sql = `
    SELECT s.*, p.full_name as user_name, p.photos as user_photos, p.location AS story_owner_location,
      p.plan_tier AS story_owner_plan_tier, p.premium_status AS story_owner_premium_status,
      p.premium_expires_at AS story_owner_premium_expires_at
    FROM stories s
    JOIN profiles p ON p.uid = s.uid
    WHERE s.status = 'active'
  `;
  const params: unknown[] = [];
  if (!includeExpired) {
    sql += " AND s.expires_at > ?";
    params.push(nowIso());
  }
  if (targetUid) {
    sql += " AND s.uid = ?";
    params.push(targetUid);
  }
  sql += ` AND (
    s.uid = ?
    OR (
      COALESCE(p.moderation_status, 'clear') != 'banned'
      AND (p.moderation_status IS NOT 'suspended' OR julianday(p.suspended_until) <= julianday('now'))
      AND NOT EXISTS (
        SELECT 1 FROM blocks AS b
        WHERE (b.blocker_uid = s.uid AND b.blocked_uid = ?)
           OR (b.blocker_uid = ? AND b.blocked_uid = s.uid)
      )
    )
  )`;
  params.push(auth.uid, auth.uid, auth.uid);
  sql += ` AND (
    s.uid = ?
    OR s.visibility = 'public'
    OR s.visibility IN ('country','global')
    OR (s.visibility = 'matches' AND EXISTS (
      SELECT 1
      FROM match_participants AS viewer
      JOIN match_participants AS owner ON owner.match_id = viewer.match_id
      JOIN matches AS m ON m.id = viewer.match_id
      WHERE viewer.uid = ? AND owner.uid = s.uid
    ))
    OR (s.visibility = 'close_friends' AND EXISTS (
      SELECT 1
      FROM story_close_friends AS cf
      JOIN match_participants AS viewer ON viewer.uid = cf.friend_uid
      JOIN match_participants AS owner ON owner.match_id = viewer.match_id AND owner.uid = cf.owner_uid
      JOIN matches AS m ON m.id = owner.match_id
      JOIN profiles AS eligible_friend ON eligible_friend.uid = cf.friend_uid
      WHERE cf.owner_uid = s.uid AND cf.friend_uid = ?
        AND eligible_friend.moderation_status = 'clear' AND COALESCE(eligible_friend.incognito, 0) = 0
        AND NOT EXISTS (
          SELECT 1 FROM blocks AS b
          WHERE (b.blocker_uid = cf.owner_uid AND b.blocked_uid = cf.friend_uid)
             OR (b.blocker_uid = cf.friend_uid AND b.blocked_uid = cf.owner_uid)
        )
    ))
    OR (s.visibility = 'custom'
      AND json_type(CASE WHEN json_valid(s.custom_viewers_json) THEN s.custom_viewers_json ELSE '[]' END) = 'array'
      AND EXISTS (
        SELECT 1
        FROM json_each(CASE WHEN json_valid(s.custom_viewers_json) THEN s.custom_viewers_json ELSE '[]' END) AS custom_viewer
        WHERE custom_viewer.type = 'text' AND custom_viewer.value = ?
      )
    )
  )`;
  params.push(auth.uid, auth.uid, auth.uid, auth.uid);

  sql += " ORDER BY s.created_at DESC LIMIT 100";

  const stories = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();
  const candidates = stories.results || [];
  const viewerCountry = countryFromLocation((await storyProfileAccess(auth.uid))?.location);
  const visibleStories = candidates.filter((story) => {
    if (String(story.uid) === auth.uid) return true;
    if (!["country", "global", "public"].includes(String(story.visibility))) return true;
    if (story.visibility === "global" || story.visibility === "public") return true;
    const ownerCountry = countryFromLocation(story.story_owner_location);
    return Boolean(viewerCountry && ownerCountry && viewerCountry === ownerCountry);
  });

  // Add view status for current user
  const storyIds = visibleStories.map(s => s.id);
  let views = new Set<string>();
  if (storyIds.length > 0) {
    const viewResults = await getDB().prepare(`SELECT story_id FROM story_views WHERE story_id IN (${storyIds.map(() => '?').join(',')}) AND viewer_uid = ?`).bind(...storyIds, auth.uid).all<{ story_id: string }>();
    views = new Set(viewResults.results?.map(v => v.story_id) || []);
  }

  const enrichedStories = visibleStories.map(({ custom_viewers_json: _customViewers, story_owner_location: _ownerLocation, story_owner_plan_tier: _ownerPlanTier, story_owner_premium_status: _ownerPremiumStatus, story_owner_premium_expires_at: _ownerPremiumExpiresAt, ...s }) => ({
    ...s,
    ...(s.visibility === "close_friends" || s.media_type === "video" || isStoryBucketMedia(String(s.uid), s.media_url, c.req.url) ? {
      media_url: `/api/stories/${encodeURIComponent(String(s.id))}/media`,
    } : {}),
    ...(s.visibility === "close_friends" || isStoryBucketMedia(String(s.uid), s.thumbnail_url, c.req.url) ? {
      thumbnail_url: s.thumbnail_url ? `/api/stories/${encodeURIComponent(String(s.id))}/media?variant=thumbnail` : null,
    } : {}),
    visibility: s.visibility === "public" ? "global" : s.visibility,
    textOverlays: readStoryJson(s.text_overlays_json) || [],
    stickers: readStoryJson(s.stickers_json) || [],
    music: readStoryJson(s.music_json),
    viewed: views.has(s.id as string)
  }));

  return json({ stories: enrichedStories });
}

/** Private story media is streamed only after the same live audience check as
 * the story listing. Public `/photos/*` URLs are never returned for this mode. */
export async function handleStoryMedia(c: Ctx): Promise<Response> {
  const origin = c.req.header("origin") || null;
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401, origin);

  const rl = await checkRateLimit(getDB(), `story-media:${auth.uid}`, 300, 60_000, false);
  if (!rl.allowed) {
    return new Response(JSON.stringify({ error: "Too many media requests. Please slow down." }), {
      status: 429,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        ...corsHeaders(origin),
        "Retry-After": String(Math.max(1, Math.ceil((rl.resetAt - Date.now()) / 1000))),
      },
    });
  }

  const storyId = c.req.param("storyId");
  const variant = c.req.query("variant") === "thumbnail" ? "thumbnail_url" : "media_url";
  const story = await getDB().prepare(`
    SELECT id, uid, visibility, media_type, custom_viewers_json,
      COALESCE(${variant}, media_url) AS media_ref, expires_at
    FROM stories WHERE id = ? AND status = 'active'
  `).bind(storyId).first<StoryAccessRecord & { id: string; media_type: "image" | "video"; media_ref: string; expires_at: string }>();
  if (!story || (story.visibility !== "close_friends" && story.media_type !== "video" && !isStoryBucketMedia(story.uid, story.media_ref, c.req.url))) return err("Story media not found", 404, origin);
  if (Date.parse(story.expires_at) <= Date.now()) return err("Story expired", 410, origin);
  if (!(await canViewStory(auth.uid, story))) return err("Story media not found", 404, origin);
  const isVideo = variant !== "thumbnail_url" && story.media_type === "video";
  const expectedKind = isVideo ? "story-video" : "story-private-image";
  const entry = await ownedStoryPhotoEntry(story.uid, story.media_ref, c.req.url, expectedKind);
  if (!entry) return err("Story media not found", 404, origin);

  const etag = normalizeEtag(entry.meta?.httpEtag);
  if (etagMatches(c.req.header("if-none-match"), etag)) {
    return new Response(null, {
      status: 304,
      headers: {
        ...corsHeaders(origin),
        "Cache-Control": STORY_MEDIA_CACHE_CONTROL,
        Vary: "Origin, Range",
        ...(etag ? { ETag: etag } : {}),
      },
    });
  }

  const ifRange = c.req.header("if-range");
  const rangeAllowed = !ifRange || (etag ? normalizeEtag(ifRange) === etag : false);
  const rangeHeader = rangeAllowed ? c.req.header("range") : undefined;
  const isHead = c.req.method === "HEAD";
  const object = await getPhotos().get(entry.key, {
    range: rangeHeader,
    maxRangeBytes: isVideo ? STORY_VIDEO_OPEN_RANGE_CHUNK_BYTES : undefined,
    headOnly: isHead,
  });
  if (!object) return err("Story media not found", 404, origin);

  const objectEtag = normalizeEtag(object.httpEtag) || etag;
  const headers: Record<string, string> = {
    ...corsHeaders(origin),
    "Cache-Control": STORY_MEDIA_CACHE_CONTROL,
    Vary: "Origin, Range",
    "Content-Type": object.httpMetadata?.contentType || "application/octet-stream",
    "Cross-Origin-Resource-Policy": "same-site",
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
    ...(objectEtag ? { ETag: objectEtag } : {}),
  };
  if (object.rangeNotSatisfiable) {
    headers["Content-Range"] = `bytes */${object.size}`;
    return new Response(null, { status: 416, headers });
  }
  if (object.range) {
    const { start, end } = object.range;
    headers["Content-Range"] = `bytes ${start}-${end}/${object.size}`;
    headers["Content-Length"] = String(end - start + 1);
    return new Response(isHead ? null : object.body, { status: 206, headers });
  }
  if (typeof object.size === "number") headers["Content-Length"] = String(object.size);
  return new Response(isHead ? null : object.body, { status: 200, headers });
}

export async function handleViewStory(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const storyId = c.req.param("storyId");

  // Verify story exists and is active
  const story = await getDB().prepare("SELECT uid, expires_at, visibility, custom_viewers_json FROM stories WHERE id = ? AND status = 'active'").bind(storyId).first<StoryAccessRecord & { expires_at: string }>();
  if (!story) return err("Story not found", 404);
  if (new Date(story.expires_at).getTime() <= Date.now()) return err("Story expired", 410);
  if (!(await canViewStory(auth.uid, story))) return err("Cannot view this story", 403);
  if (story.uid === auth.uid) return json({ ok: true });

  // Record view
  const viewedAt = nowIso();
  try {
    const view = await getDB().prepare(
      "INSERT INTO story_views (story_id, viewer_uid, viewed_at) SELECT id, ?, ? FROM stories WHERE id = ? AND status = 'active' AND expires_at > ?",
    ).bind(auth.uid, viewedAt, storyId, viewedAt).run();
    if (!view.meta?.changes) return err("Story expired", 410);

    await getDB().prepare("UPDATE stories SET view_count = view_count + 1 WHERE id = ?").bind(storyId).run();
  } catch (e: any) {
    if (!e.message?.includes('UNIQUE')) throw e;
  }

  return json({ ok: true });
}

export async function handleReplyToStory(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const storyId = c.req.param("storyId");
  const body = await c.req.json().catch(() => ({})) as { messageText?: string; messageType?: 'text' | 'emoji' | 'voice' | 'photo'; mediaUrl?: string };

  const { messageText, messageType = 'text', mediaUrl } = body;
  if (typeof messageText !== "string" || !messageText.trim() || messageText.length > 2000) return err("messageText is required and must be 2000 characters or fewer", 400);
  if (!['text', 'emoji', 'voice', 'photo'].includes(messageType)) return err("Invalid story reply type", 400);
  if (mediaUrl !== undefined && (typeof mediaUrl !== "string" || mediaUrl.length > 2048)) return err("Invalid mediaUrl", 400);
  if ((messageType === "voice" || messageType === "photo") && !mediaUrl) return err("mediaUrl is required for voice and photo replies", 400);

  // Verify story exists
  const story = await getDB().prepare("SELECT uid, expires_at, visibility, custom_viewers_json FROM stories WHERE id = ? AND status = 'active'").bind(storyId).first<StoryAccessRecord & { expires_at: string }>();
  if (!story) return err("Story not found", 404);
  if (new Date(story.expires_at).getTime() <= Date.now()) return err("Story expired", 410);
  if (story.uid === auth.uid) return err("You cannot reply to your own story", 400);
  if (!(await canViewStory(auth.uid, story))) return err("Cannot reply to this story", 403);

  const matchId = await findSharedMatchId(auth.uid, story.uid);

  const id = crypto.randomUUID();
  const createdAt = nowIso();

  const reply = await getDB().prepare(
    `INSERT INTO story_replies (id, story_id, sender_uid, message_text, message_type, media_url, match_id, created_at)
     SELECT ?, id, ?, ?, ?, ?, ?, ? FROM stories WHERE id = ? AND status = 'active' AND expires_at > ?`,
  ).bind(id, auth.uid, messageText, messageType, mediaUrl || null, matchId, createdAt, storyId, createdAt).run();
  if (!reply.meta?.changes) return err("Story expired", 410);

  // Increment reply count
  await getDB().prepare("UPDATE stories SET reply_count = reply_count + 1 WHERE id = ?").bind(storyId).run();

  // Keep story replies visible in the durable inbox even when the owner is
  // offline. The notification stays in-app so reply text is not exposed in a
  // lock-screen push preview.
  void (async () => {
    const sender = await getDB().prepare("SELECT full_name FROM profiles WHERE uid = ?")
      .bind(auth.uid)
      .first<{ full_name: string | null }>();
    const senderName = sender?.full_name?.trim() || "Someone";
    await createNotification({
      uid: story.uid,
      category: "social",
      kind: "story_reply",
      title: messageType === "emoji"
        ? `${senderName} reacted to your story: ${messageText.trim()}`
        : `${senderName} replied to your story`,
      body: "Open Moments to view reactions and replies.",
      url: "/moments",
      actorUid: auth.uid,
      entityType: "story",
      entityId: storyId,
      dedupeKey: "story_reply:" + id,
      expiresAt: story.expires_at,
      push: false,
    });
  })().catch((error) => {
    const code = error instanceof Error ? error.name : "unknown";
    console.warn("[story_reply_notification_failed]", { code });
  });

  return json({ reply: { id, storyId, messageText, messageType, matchId, createdAt } });
}

export async function handleGetStoryReplies(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const storyId = c.req.param("storyId");

  // A viewer may see only their own replies. The story owner can see every
  // reply sent to that story.
  const story = await getDB().prepare("SELECT uid, visibility, custom_viewers_json FROM stories WHERE id = ?").bind(storyId).first<StoryAccessRecord>();
  if (!story) return err("Story not found", 404);
  const isOwner = story.uid === auth.uid;
  if (!isOwner && !(await canViewStory(auth.uid, story))) return err("Not authorized", 403);

  const replies = await getDB().prepare(`
    SELECT sr.*, COALESCE(p.full_name, '') as sender_name, p.photos as sender_photos,
           p.age as sender_age, COALESCE(p.city, '') as sender_city, COALESCE(p.location, '') as sender_location,
           COALESCE(p.verified, 'unverified') as sender_verified
    FROM story_replies sr
    LEFT JOIN profiles p ON p.uid = sr.sender_uid
    WHERE sr.story_id = ? AND (? = 1 OR sr.sender_uid = ?)
    ORDER BY sr.created_at DESC
  `).bind(storyId, isOwner ? 1 : 0, auth.uid).all<Record<string, unknown>>();

  return json({ replies: replies.results || [] });
}

export async function handleGetStoryViews(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const storyId = c.req.param("storyId");
  const story = await getDB().prepare("SELECT uid FROM stories WHERE id = ?").bind(storyId).first<{ uid: string }>();
  if (!story) return err("Story not found", 404);
  if (story.uid !== auth.uid) return err("Not authorized", 403);

  const views = await getDB().prepare(`
    SELECT sv.viewer_uid, sv.viewed_at, COALESCE(p.full_name, '') AS viewer_name, p.photos AS viewer_photos,
           p.age AS viewer_age, COALESCE(p.city, '') AS viewer_city, COALESCE(p.location, '') AS viewer_location,
           COALESCE(p.verified, 'unverified') AS viewer_verified
    FROM story_views sv
    LEFT JOIN profiles p ON p.uid = sv.viewer_uid
    WHERE sv.story_id = ? AND sv.viewer_uid != ?
    ORDER BY sv.viewed_at DESC
    LIMIT 200
  `).bind(storyId, auth.uid).all<Record<string, unknown>>();

  return json({ views: views.results || [] });
}

export async function purgeExpiredStories(now: number): Promise<{ count: number; degraded: boolean }> {
  const db = getDB();
  const cutoff = new Date(now).toISOString();
  // Batch the dependent rows with their stories so an interrupted sweep is retryable.
  const results = await db.batch([
    db.prepare("DELETE FROM story_views WHERE story_id IN (SELECT id FROM stories WHERE expires_at <= ? ORDER BY expires_at, id LIMIT 250)").bind(cutoff),
    db.prepare("DELETE FROM story_replies WHERE story_id IN (SELECT id FROM stories WHERE expires_at <= ? ORDER BY expires_at, id LIMIT 250)").bind(cutoff),
    db.prepare("DELETE FROM stories WHERE id IN (SELECT id FROM stories WHERE expires_at <= ? ORDER BY expires_at, id LIMIT 250)").bind(cutoff),
  ]);
  return { count: Number(results[2]?.meta?.changes ?? 0), degraded: false };
}

export async function handleDeleteStory(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const storyId = c.req.param("storyId");

  const result = await getDB().prepare("UPDATE stories SET status = 'deleted', deleted_at = ? WHERE id = ? AND uid = ?").bind(nowIso(), storyId, auth.uid).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Story not found", 404);

  return json({ ok: true });
}

// ---------------------------------------------------------------------------
// Story Highlights
// ---------------------------------------------------------------------------

export async function handleCreateStoryHighlight(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as { title: string; coverMediaUrl: string; storyIds: string[]; visibility?: 'public' | 'matches' | 'private' };
  const { title, coverMediaUrl, storyIds, visibility = 'public' } = body;

  if (!title || !coverMediaUrl || !storyIds.length) return err("title, coverMediaUrl, and storyIds required", 400);
  if (title.length > 50) return err("Title too long", 400);

  // Verify all stories belong to user
  const stories = await getDB().prepare(`SELECT id FROM stories WHERE id IN (${storyIds.map(() => '?').join(',')}) AND uid = ?`).bind(...storyIds, auth.uid).all<{ id: string }>();
  if (stories.results?.length !== storyIds.length) return err("Some stories not found or not yours", 400);

  const maxOrder = await getDB().prepare("SELECT COALESCE(MAX(display_order), -1) + 1 as next_order FROM story_highlights WHERE uid = ?").bind(auth.uid).first<{ next_order: number }>();

  const id = crypto.randomUUID();
  const createdAt = nowIso();

  await getDB().prepare(`
    INSERT INTO story_highlights (id, uid, title, cover_media_url, story_ids_json, display_order, visibility, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, auth.uid, title, coverMediaUrl, JSON.stringify(storyIds), maxOrder?.next_order || 0, visibility, createdAt, createdAt).run();

  return json({ highlight: { id, title, coverMediaUrl, storyIds, visibility, displayOrder: maxOrder?.next_order || 0, createdAt } });
}

export async function handleGetStoryHighlights(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const targetUid = c.req.query("uid") || auth.uid;
  const isOwn = targetUid === auth.uid;

  let sql = "SELECT * FROM story_highlights WHERE uid = ?";
  const params = [targetUid];

  if (!isOwn) {
    sql += " AND visibility != 'private'";
  }

  sql += " ORDER BY display_order, created_at DESC";

  const highlights = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ highlights: (highlights.results || []).map(h => ({
    ...h,
    storyIds: JSON.parse(h.story_ids_json as string)
  })) });
}

export async function handleUpdateStoryHighlight(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const highlightId = c.req.param("highlightId");
  const body = await c.req.json().catch(() => ({})) as { title?: string; coverMediaUrl?: string; storyIds?: string[]; visibility?: 'public' | 'matches' | 'private'; displayOrder?: number };

  const updates: string[] = [];
  const params: unknown[] = [];

  if (body.title !== undefined) { updates.push("title = ?"); params.push(body.title); }
  if (body.coverMediaUrl !== undefined) { updates.push("cover_media_url = ?"); params.push(body.coverMediaUrl); }
  if (body.storyIds !== undefined) {
    // Verify ownership
    const stories = await getDB().prepare(`SELECT id FROM stories WHERE id IN (${body.storyIds.map(() => '?').join(',')}) AND uid = ?`).bind(...body.storyIds, auth.uid).all<{ id: string }>();
    if (stories.results?.length !== body.storyIds.length) return err("Some stories not found or not yours", 400);
    updates.push("story_ids_json = ?"); params.push(JSON.stringify(body.storyIds));
  }
  if (body.visibility !== undefined) { updates.push("visibility = ?"); params.push(body.visibility); }
  if (body.displayOrder !== undefined) { updates.push("display_order = ?"); params.push(body.displayOrder); }

  if (updates.length === 0) return err("No updates provided", 400);

  updates.push("updated_at = ?");
  params.push(nowIso());
  params.push(highlightId);
  params.push(auth.uid);

  const result = await getDB().prepare(`UPDATE story_highlights SET ${updates.join(", ")} WHERE id = ? AND uid = ?`).bind(...params).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Highlight not found", 404);

  return json({ ok: true });
}

export async function handleDeleteStoryHighlight(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const highlightId = c.req.param("highlightId");

  const result = await getDB().prepare("DELETE FROM story_highlights WHERE id = ? AND uid = ?").bind(highlightId, auth.uid).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Highlight not found", 404);

  return json({ ok: true });
}

// ---------------------------------------------------------------------------
// Live Streaming / Video Dating Events
// ---------------------------------------------------------------------------

export async function handleCreateLiveStream(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  // Check if user can host (premium, verified, etc.)
  const profile = await getDB().prepare("SELECT premium_status, verified FROM profiles WHERE uid = ?").bind(auth.uid).first<{ premium_status: string; verified: string }>();
  if (!profile || profile.premium_status !== 'active') return err("Premium subscription required to host live streams", 403);
  if (profile.verified !== 'verified') return err("Profile verification required to host live streams", 403);

  const body = await c.req.json().catch(() => ({})) as {
    title: string;
    description?: string;
    category: 'speed_dating' | 'q_and_a' | 'workshop' | 'social' | 'game' | 'music' | 'other';
    tags?: string[];
    scheduledAt: string;
    maxViewers?: number;
    isPrivate?: boolean;
    invitedUids?: string[];
    ticketPriceCents?: number;
  };

  const { title, description = '', category, tags = [], scheduledAt, maxViewers = 100, isPrivate = false, invitedUids = [], ticketPriceCents = 0 } = body;

  if (!title || !category || !scheduledAt) return err("title, category, and scheduledAt required", 400);
  if (new Date(scheduledAt).getTime() < Date.now() + 60_000) return err("Scheduled time must be at least 1 minute in future", 400);

  const streamKey = crypto.randomUUID().replace(/-/g, '').slice(0, 32);
  const id = crypto.randomUUID();
  const createdAt = nowIso();

  await getDB().prepare(`
    INSERT INTO live_streams (id, host_uid, co_host_uids_json, title, description, category, tags_json, status, stream_key, scheduled_at, max_viewers, current_viewers, peak_viewers, total_unique_viewers, chat_enabled, recording_enabled, is_private, invited_uids_json, ticket_price_cents, created_at, updated_at)
    VALUES (?, ?, '[]', ?, ?, ?, ?, 'scheduled', ?, ?, ?, 0, 0, 0, 1, 1, ?, ?, ?, ?, ?)
  `).bind(id, auth.uid, title, description, category, JSON.stringify(tags), streamKey, scheduledAt, maxViewers, isPrivate ? 1 : 0, JSON.stringify(invitedUids), ticketPriceCents, createdAt, createdAt).run();

  return json({ liveStream: { id, streamKey, title, category, scheduledAt, status: 'scheduled' } });
}

export async function handleGetLiveStreams(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const status = c.req.query("status");
  const category = c.req.query("category");
  const limit = parseInt(c.req.query("limit") || "20");
  const offset = parseInt(c.req.query("offset") || "0");

  let sql = `
    SELECT ls.*, p.full_name as host_name, p.photos as host_photos
    FROM live_streams ls
    JOIN profiles p ON p.uid = ls.host_uid
    WHERE ls.status IN ('scheduled', 'registration_open', 'live')
  `;
  const params: unknown[] = [];

  if (status) { sql += " AND ls.status = ?"; params.push(status); }
  if (category) { sql += " AND ls.category = ?"; params.push(category); }

  // Filter private streams
  sql += " AND (ls.is_private = 0 OR ls.host_uid = ? OR ls.invited_uids_json LIKE ?)";
  params.push(auth.uid, `%${auth.uid}%`);

  sql += " ORDER BY ls.scheduled_at LIMIT ? OFFSET ?";
  params.push(limit, offset);

  const streams = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ liveStreams: (streams.results || []).map(s => ({
    ...s,
    tags: JSON.parse(s.tags_json as string),
    coHostUids: JSON.parse(s.co_host_uids_json as string),
    invitedUids: JSON.parse(s.invited_uids_json as string)
  })) });
}

export async function handleJoinLiveStream(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const streamId = c.req.param("streamId");

  const stream = await getDB().prepare("SELECT * FROM live_streams WHERE id = ?").bind(streamId).first<Record<string, unknown>>();
  if (!stream) return err("Stream not found", 404);
  if (stream.status !== 'live' && stream.status !== 'lobby') return err("Stream not live", 400);

  // Check private access
  if (stream.is_private) {
    const invitedUids = JSON.parse(stream.invited_uids_json as string) as string[];
    if (stream.host_uid !== auth.uid && !invitedUids.includes(auth.uid)) {
      return err("Private stream - invitation required", 403);
    }
  }

  // Check capacity
  if (stream.current_viewers >= stream.max_viewers) return err("Stream at capacity", 429);

  // Check if already joined
  const existing = await getDB().prepare("SELECT * FROM live_stream_viewers WHERE stream_id = ? AND viewer_uid = ?").bind(streamId, auth.uid).first<Record<string, unknown>>();
  if (existing) return json({ ok: true, alreadyJoined: true });

  const joinedAt = nowIso();
  await getDB().prepare("INSERT INTO live_stream_viewers (stream_id, viewer_uid, joined_at, is_host, is_moderator) VALUES (?, ?, ?, ?, ?)")
    .bind(streamId, auth.uid, joinedAt, stream.host_uid === auth.uid ? 1 : 0, 0).run();

  await getDB().prepare("UPDATE live_streams SET current_viewers = current_viewers + 1, total_unique_viewers = total_unique_viewers + 1, peak_viewers = MAX(peak_viewers, current_viewers + 1) WHERE id = ?").bind(streamId).run();

  return json({ ok: true, playbackUrl: stream.playback_url, streamKey: stream.stream_key });
}

export async function handleLeaveLiveStream(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const streamId = c.req.param("streamId");

  const result = await getDB().prepare("UPDATE live_stream_viewers SET left_at = ? WHERE stream_id = ? AND viewer_uid = ?").bind(nowIso(), streamId, auth.uid).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Not in stream", 404);

  await getDB().prepare("UPDATE live_streams SET current_viewers = current_viewers - 1 WHERE id = ? AND current_viewers > 0").bind(streamId).run();

  return json({ ok: true });
}

export async function handleSendLiveChatMessage(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const streamId = c.req.param("streamId");
  const body = await c.req.json().catch(() => ({})) as { message: string; messageType?: 'text' | 'emoji' | 'sticker' | 'donation'; metadata?: Record<string, unknown> };

  const { message, messageType = 'text', metadata = {} } = body;
  if (!message || message.length > 500) return err("Message required (max 500 chars)", 400);

  // Verify user is in stream
  const viewer = await getDB().prepare("SELECT * FROM live_stream_viewers WHERE stream_id = ? AND viewer_uid = ? AND left_at IS NULL").bind(streamId, auth.uid).first<Record<string, unknown>>();
  if (!viewer) return err("Not in stream", 403);

  const stream = await getDB().prepare("SELECT chat_enabled FROM live_streams WHERE id = ?").bind(streamId).first<{ chat_enabled: number }>();
  if (!stream || !stream.chat_enabled) return err("Chat disabled", 403);

  const id = crypto.randomUUID();
  const createdAt = nowIso();

  await getDB().prepare(`
    INSERT INTO live_stream_chat (id, stream_id, sender_uid, message, message_type, metadata_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(id, streamId, auth.uid, message, messageType, JSON.stringify(metadata), createdAt).run();

  return json({ message: { id, streamId, senderUid: auth.uid, message, messageType, metadata, createdAt } });
}

export async function handleGetLiveChatMessages(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const streamId = c.req.param("streamId");
  const limit = parseInt(c.req.query("limit") || "50");
  const before = c.req.query("before"); // timestamp for pagination

  let sql = `
    SELECT lsc.*, p.full_name as sender_name
    FROM live_stream_chat lsc
    JOIN profiles p ON p.uid = lsc.sender_uid
    WHERE lsc.stream_id = ?
  `;
  const params: unknown[] = [streamId];

  if (before) { sql += " AND lsc.created_at < ?"; params.push(before); }

  sql += " ORDER BY lsc.created_at DESC LIMIT ?";
  params.push(limit);

  const messages = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ messages: (messages.results || []).reverse() });
}

export async function handleSendLiveGift(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const streamId = c.req.param("streamId");
  const body = await c.req.json().catch(() => ({})) as { giftId?: string; recipientUid?: string; message?: string; useInventory?: boolean };

  const { giftId, recipientUid, message = '' } = body;
  if (typeof giftId !== "string" || !giftId || typeof recipientUid !== "string" || !recipientUid) return err("giftId and recipientUid required", 400);
  if (typeof message !== "string" || message.length > 500) return err("Gift message must be 500 characters or fewer", 400);
  if (body.useInventory !== undefined && typeof body.useInventory !== "boolean") return err("useInventory must be a boolean", 400);

  // Verify gift exists
  const gift = await getDB().prepare("SELECT * FROM virtual_gifts WHERE id = ? AND is_active = 1").bind(giftId).first<Record<string, unknown>>();
  if (!gift) return err("Gift not found", 404);

  // Verify recipient is host/co-host
  const stream = await getDB().prepare("SELECT host_uid, co_host_uids_json FROM live_streams WHERE id = ? AND status = 'live'").bind(streamId).first<{ host_uid: string; co_host_uids_json: string }>();
  if (!stream) return err("Stream not live", 400);
  let coHosts: string[];
  try {
    const parsed: unknown = JSON.parse(stream.co_host_uids_json || "[]");
    if (!Array.isArray(parsed) || parsed.some((uid) => typeof uid !== "string")) return err("Live stream host configuration is invalid", 500);
    coHosts = parsed;
  } catch {
    return err("Live stream host configuration is invalid", 500);
  }
  if (stream.host_uid !== recipientUid && !coHosts.includes(recipientUid)) return err("Invalid recipient", 400);

  let usedInventory = false;
  if (body.useInventory !== false) {
    const consumed = await getDB().prepare(`
      UPDATE user_virtual_gift_inventory
      SET quantity = quantity - 1, updated_at = ?
      WHERE uid = ? AND gift_id = ? AND quantity > 0
    `).bind(nowIso(), auth.uid, giftId).run();
    usedInventory = Number(consumed.meta?.changes ?? 0) > 0;
  }

  let senderBalanceAfter: number | null = null;
  if (!usedInventory) {
    const debit = await getDB().prepare(`
      UPDATE user_wallets
      SET coins_balance = coins_balance - ?, total_coins_spent = total_coins_spent + ?, updated_at = ?
      WHERE uid = ? AND coins_balance >= ?
    `).bind(gift.coin_price, gift.coin_price, nowIso(), auth.uid, gift.coin_price).run();
    if (Number(debit.meta?.changes ?? 0) === 0) return err("Insufficient coins", 402);
    const senderWallet = await getDB().prepare("SELECT coins_balance FROM user_wallets WHERE uid = ?").bind(auth.uid).first<{ coins_balance: number }>();
    senderBalanceAfter = senderWallet?.coins_balance ?? 0;

    await getDB().prepare(`
      INSERT INTO wallet_transactions (id, uid, type, currency, amount, balance_after, description, reference_id, reference_type, created_at)
      VALUES (?, ?, 'spend', 'coins', ?, ?, ?, ?, 'gift', ?)
    `).bind(crypto.randomUUID(), auth.uid, -(gift.coin_price as number), senderBalanceAfter, `Sent gift: ${gift.name}`, giftId, nowIso()).run();
  }

  // Coin-paid gifts transfer value to the host. Promotional inventory gifts
  // grant the item only, so gifting them cannot mint new coins.
  if (!usedInventory) {
    await getDB().prepare("INSERT OR IGNORE INTO user_wallets (uid, updated_at) VALUES (?, ?)").bind(recipientUid, nowIso()).run();
    await getDB().prepare("UPDATE user_wallets SET coins_balance = coins_balance + ?, total_coins_earned = total_coins_earned + ?, updated_at = ? WHERE uid = ?").bind(gift.coin_price, gift.coin_price, nowIso(), recipientUid).run();
    const recipientWallet = await getDB().prepare("SELECT coins_balance FROM user_wallets WHERE uid = ?").bind(recipientUid).first<{ coins_balance: number }>();

    await getDB().prepare(`
      INSERT INTO wallet_transactions (id, uid, type, currency, amount, balance_after, description, reference_id, reference_type, created_at)
      VALUES (?, ?, 'earn', 'coins', ?, ?, ?, ?, 'gift_received', ?)
    `).bind(crypto.randomUUID(), recipientUid, gift.coin_price, recipientWallet?.coins_balance ?? 0, `Received gift: ${gift.name}`, giftId, nowIso()).run();
  }

  // Record gift
  const id = crypto.randomUUID();
  const createdAt = nowIso();

  await getDB().prepare(`
    INSERT INTO live_stream_gifts (id, stream_id, sender_uid, recipient_uid, gift_id, gift_name, gift_value_coins, animation_url, message, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, streamId, auth.uid, recipientUid, giftId, gift.name, gift.coin_price, gift.animation_url, message, createdAt).run();

  return json({ ok: true, gift: { id, giftId, giftName: gift.name, value: gift.coin_price, paidWith: usedInventory ? "inventory" : "coins", senderBalanceAfter } });
}

// ---------------------------------------------------------------------------
// Virtual Gifts Catalog
// ---------------------------------------------------------------------------

export async function handleGetVirtualGifts(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const category = c.req.query("category");

  let sql = `SELECT vg.*, COALESCE(inventory.quantity, 0) AS inventory_quantity
    FROM virtual_gifts vg
    LEFT JOIN user_virtual_gift_inventory inventory ON inventory.gift_id = vg.id AND inventory.uid = ?
    WHERE vg.is_active = 1`;
  const params: unknown[] = [auth.uid];

  if (category) { sql += " AND vg.category = ?"; params.push(category); }

  sql += " ORDER BY vg.category, vg.coin_price";

  const gifts = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ virtualGifts: gifts.results || [] });
}

// ---------------------------------------------------------------------------
// Register Routes
// ---------------------------------------------------------------------------

export function registerVideoProfilesRoutes(app: any): void {
  // Video Profiles
  app.post("/api/video-profiles", handleUploadVideoProfile);
  app.get("/api/video-profiles", handleGetVideoProfiles);
  app.put("/api/video-profiles/:videoId", handleUpdateVideoProfile);
  app.delete("/api/video-profiles/:videoId", handleDeleteVideoProfile);
  app.post("/api/video-profiles/:videoId/like", handleLikeVideoProfile);
  app.delete("/api/video-profiles/:videoId/like", handleUnlikeVideoProfile);

  // Stories
  app.get("/api/stories/close-friends", handleStoryCloseFriends);
  app.put("/api/stories/close-friends", handleStoryCloseFriends);
  app.post("/api/stories", handleCreateStory);
  app.patch("/api/stories/:storyId", handleUpdateStory);
  app.get("/api/stories", handleGetStories);
  app.get("/api/stories/:storyId/media", handleStoryMedia);
  app.on(["HEAD"], "/api/stories/:storyId/media", handleStoryMedia);
  app.post("/api/stories/:storyId/view", handleViewStory);
  app.get("/api/stories/:storyId/views", handleGetStoryViews);
  app.post("/api/stories/:storyId/reply", handleReplyToStory);
  app.get("/api/stories/:storyId/replies", handleGetStoryReplies);
  app.delete("/api/stories/:storyId", handleDeleteStory);

  // Story Highlights
  app.post("/api/story-highlights", handleCreateStoryHighlight);
  app.get("/api/story-highlights", handleGetStoryHighlights);
  app.put("/api/story-highlights/:highlightId", handleUpdateStoryHighlight);
  app.delete("/api/story-highlights/:highlightId", handleDeleteStoryHighlight);

  // Live Streams
  app.post("/api/live-streams", handleCreateLiveStream);
  app.get("/api/live-streams", handleGetLiveStreams);
  app.post("/api/live-streams/:streamId/join", handleJoinLiveStream);
  app.post("/api/live-streams/:streamId/leave", handleLeaveLiveStream);
  app.post("/api/live-streams/:streamId/chat", handleSendLiveChatMessage);
  app.get("/api/live-streams/:streamId/chat", handleGetLiveChatMessages);
  app.post("/api/live-streams/:streamId/gifts", handleSendLiveGift);

  // Virtual Gifts
  app.get("/api/virtual-gifts", handleGetVirtualGifts);
}
