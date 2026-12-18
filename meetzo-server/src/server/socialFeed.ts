// Social Feed / Stories System
// Complete feed with posts, stories, comments, reactions, shares, hashtags, topics

import crypto from "node:crypto";
import type { Context } from "hono";
import type { Hono } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { isProfileSetupComplete, profileIncompletePayload } from "./accountAccess.js";
import { nowIso, parseJsonArray } from "../shared/common.js";
import { createNotification } from "./notifications.js";
import { dispatchOrQueuePushNotification } from "./pushDispatch.js";
import { emitWebhookEvent } from "./webhookDeliveries.js";
import { recordGamificationActivity } from "./gamification.js";

type AppContext = Context<{ Variables: AppVariables }>;
const user = (c: AppContext) => c.get("user") || null;

const ID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const cleanText = (value: unknown, max: number) => typeof value === "string" ? value.normalize("NFC").trim().slice(0, max) : "";
const parseJson = <T>(value: unknown, fallback: T): T => {
  try { return typeof value === "string" ? JSON.parse(value) as T : fallback; } catch { return fallback; }
};

function extractHashtags(text: string): string[] {
  const matches = text.match(/#[\p{L}\p{N}_]+/gu);
  return matches ? [...new Set(matches.map(m => m.slice(1).toLowerCase()))].slice(0, 20) : [];
}

function extractMentions(text: string): string[] {
  const matches = text.match(/@[\w.]+/g);
  return matches ? [...new Set(matches.map(m => m.slice(1)))].slice(0, 20) : [];
}

async function upsertHashtags(db: ReturnType<typeof getDB>, tags: string[]): Promise<void> {
  if (tags.length === 0) return;
  const stamp = nowIso();
  for (const tag of tags) {
    const normalized = tag.toLowerCase();
    await db.prepare(`
      INSERT INTO hashtags (id, tag, normalized_tag, post_count, last_used_at, updated_at)
      VALUES (?, ?, ?, 1, ?, ?)
      ON CONFLICT(normalized_tag) DO UPDATE SET
        post_count = post_count + 1,
        last_used_at = excluded.last_used_at,
        updated_at = excluded.updated_at
    `).bind(crypto.randomUUID(), tag, normalized, stamp, stamp).run();
  }
}

async function updateFeedAlgorithmSignal(
  db: ReturnType<typeof getDB>,
  uid: string,
  signalType: string,
  targetType: string,
  targetId: string,
  weight: number = 1.0,
  metadata: Record<string, unknown> = {}
): Promise<void> {
  await db.prepare(`
    INSERT INTO feed_algorithm_signals (uid, signal_type, target_type, target_id, weight, metadata_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(uid, signalType, targetType, targetId, weight, JSON.stringify(metadata), nowIso()).run();
}

function mapFeedPost(row: Record<string, unknown>, currentUid?: string) {
  const author = parseJson<Record<string, unknown>>(row.author_json, null);
  return {
    id: row.id,
    author: author ? {
      uid: author.uid,
      fullName: author.full_name,
      avatarUrl: author.photos ? parseJson<unknown[]>(author.photos, [])[0] ?? null : null,
      verified: author.verified,
    } : null,
    content: row.content,
    contentType: row.content_type,
    mediaUrls: parseJson<string[]>(row.media_urls_json, []),
    mediaMetadata: parseJson<Array<Record<string, unknown>>>(row.media_metadata_json, []),
    linkMetadata: parseJson<unknown>(row.link_metadata_json, null),
    pollData: parseJson<unknown>(row.poll_data_json, null),
    location: parseJson<unknown>(row.location_json, null),
    visibility: row.visibility,
    circleId: row.circle_id,
    closeFriendsOnly: Boolean(row.close_friends_only),
    allowComments: Boolean(row.allow_comments),
    allowShares: Boolean(row.allow_shares),
    allowReactions: Boolean(row.allow_reactions),
    isPinned: Boolean(row.is_pinned),
    isAnnouncement: Boolean(row.is_announcement),
    isSponsored: Boolean(row.is_sponsored),
    sponsorId: row.sponsor_id,
    language: row.language,
    hashtags: parseJson<string[]>(row.hashtags_json, []),
    mentions: parseJson<string[]>(row.mentions_json, []),
    topics: parseJson<string[]>(row.topics_json, []),
    status: row.status,
    scheduledAt: row.scheduled_at,
    publishedAt: row.published_at,
    editedAt: row.edited_at,
    viewCount: row.view_count,
    likeCount: row.like_count,
    commentCount: row.comment_count,
    shareCount: row.share_count,
    reactionCounts: parseJson<Record<string, number>>(row.reaction_counts_json, {}),
    myReaction: (() => {
      if (!currentUid) return null;
      const reactions = parseJson<Record<string, unknown>>(row.reaction_counts_json, {});
      return Object.keys(reactions).find(
        (key) => Array.isArray(reactions[key]) && (reactions[key] as string[]).includes(currentUid),
      ) ?? null;
    })(),
    isBookmarked: currentUid ? false : false, // would check bookmarks table
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapStory(row: Record<string, unknown>, currentUid?: string) {
  return {
    id: row.id,
    authorUid: row.author_uid,
    contentType: row.content_type,
    mediaUrl: row.media_url,
    mediaThumbnailUrl: row.media_thumbnail_url,
    mediaMetadata: parseJson<unknown>(row.media_metadata_json, null),
    textContent: row.text_content,
    backgroundColor: row.background_color,
    backgroundGradient: row.background_gradient,
    fontFamily: row.font_family,
    stickers: parseJson<Array<Record<string, unknown>>>(row.stickers_json, []),
    mentions: parseJson<string[]>(row.mentions_json, []),
    hashtags: parseJson<string[]>(row.hashtags_json, []),
    location: parseJson<unknown>(row.location_json, null),
    music: parseJson<unknown>(row.music_json, null),
    pollData: row.poll_data_json ? JSON.parse(row.poll_data_json as string) : null,
    questionData: row.question_data_json ? JSON.parse(row.question_data_json as string) : null,
    countdownData: row.countdown_data_json ? JSON.parse(row.countdown_data_json as string) : null,
    linkData: row.link_data_json ? JSON.parse(row.link_data_json as string) : null,
    visibility: row.visibility,
    circleId: row.circle_id,
    closeFriendsOnly: Boolean(row.close_friends_only),
    selectedUids: parseJson<string[]>(row.selected_uids_json, []),
    allowReplies: Boolean(row.allow_replies),
    allowShares: Boolean(row.allow_shares),
    isHighlight: Boolean(row.is_highlight),
    highlightId: row.highlight_id,
    expiresAt: row.expires_at,
    viewCount: row.view_count,
    replyCount: row.reply_count,
    reactionCounts: parseJson<Record<string, number>>(row.reaction_counts_json, {}),
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ============ FEED POSTS ============

async function handleFeedPosts(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const rawLimit = Number(c.req.query("limit") || 20);
  const rawOffset = Number(c.req.query("offset") || 0);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, Math.trunc(rawLimit))) : 20;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.min(1_000_000, Math.trunc(rawOffset))) : 0;
  const filter = c.req.query("filter") || "following"; // following, for_you, trending, topic, hashtag
  const topicId = c.req.query("topic") || "";
  const hashtag = c.req.query("hashtag") || "";
  const authorUid = c.req.query("author") || "";
  const sort = c.req.query("sort") || "algorithmic"; // algorithmic, chronological, popular

  let sql = `
    SELECT fp.*, p.full_name, p.photos, p.verified, p.uid as author_uid
    FROM feed_posts fp
    JOIN profiles p ON p.uid = fp.author_uid
    WHERE fp.status = 'published' AND p.moderation_status = 'clear' AND p.incognito = 0
  `;
  const params: unknown[] = [];

  if (filter === "following") {
    // Posts from followed users + own posts
    sql += ` AND (fp.author_uid IN (SELECT following_uid FROM follows WHERE follower_uid = ?) OR fp.author_uid = ?)`;
    params.push(auth.uid, auth.uid);
  } else if (filter === "for_you") {
    // Algorithmic feed - use signals for ranking
    sql += ` AND fp.published_at > datetime('now', '-7 days')`;
  } else if (filter === "trending") {
    sql += ` AND fp.published_at > datetime('now', '-24 hours') AND fp.view_count > 10`;
  } else if (filter === "topic" && topicId) {
    sql += ` AND fp.topics_json LIKE ?`;
    params.push(`%"${topicId}"%`);
  } else if (filter === "hashtag" && hashtag) {
    sql += ` AND fp.hashtags_json LIKE ?`;
    params.push(`%"${hashtag.toLowerCase()}"%`);
  } else if (filter === "author" && authorUid && ID_RE.test(authorUid)) {
    sql += ` AND fp.author_uid = ?`;
    params.push(authorUid);
  }

  // Visibility filtering
  sql += ` AND (fp.visibility = 'public'
    OR (fp.visibility = 'followers' AND fp.author_uid IN (SELECT following_uid FROM follows WHERE follower_uid = ?))
    OR (fp.visibility = 'matches' AND fp.author_uid IN (SELECT uid FROM matches m JOIN json_each(m.users) WHERE value = ?))
    OR fp.author_uid = ?)`;
  params.push(auth.uid, auth.uid, auth.uid);

  if (sort === "chronological") {
    sql += ` ORDER BY fp.published_at DESC`;
  } else if (sort === "popular") {
    sql += ` ORDER BY (fp.like_count + fp.comment_count * 2 + fp.share_count * 3) DESC, fp.published_at DESC`;
  } else {
    // algorithmic - simplified scoring
    sql += ` ORDER BY (fp.like_count * 0.5 + fp.comment_count * 1.5 + fp.share_count * 2 + fp.view_count * 0.1) DESC, fp.published_at DESC`;
  }

  sql += ` LIMIT ? OFFSET ?`;
  params.push(limit + 1, offset);

  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  const found = rows.results || [];

  return json( {
    posts: found.slice(0, limit).map(row => mapFeedPost(row, auth.uid)),
    hasMore: found.length > limit,
  });
}

async function handleFeedPostCreate(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  if (!(await isProfileSetupComplete(auth.uid))) return c.json(profileIncompletePayload(), 403);

  const rl = await checkRateLimit(getDB(), `feed_post:${auth.uid}`, 30, 3600_000);
  if (!rl.allowed) return err("Too many posts. Please slow down.", 429);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const content = cleanText(body.content, 10000);
  const contentType = typeof body.contentType === "string" && ['text', 'image', 'video', 'audio', 'link', 'poll', 'event'].includes(body.contentType) ? body.contentType : 'text';
  const mediaUrls = Array.isArray(body.mediaUrls) ? body.mediaUrls.filter((u): u is string => typeof u === "string" && u.startsWith("https://")).slice(0, 10) : [];
  const mediaMetadata = Array.isArray(body.mediaMetadata) ? body.mediaMetadata.slice(0, 10) : [];
  const linkMetadata = typeof body.linkMetadata === "object" ? body.linkMetadata : null;
  const pollData = typeof body.pollData === "object" ? body.pollData : null;
  const location = typeof body.location === "object" ? body.location : null;
  const visibility = typeof body.visibility === "string" && ['public', 'followers', 'matches', 'circle', 'close_friends', 'private'].includes(body.visibility) ? body.visibility : 'public';
  const circleId = typeof body.circleId === "string" && ID_RE.test(body.circleId) ? body.circleId : null;
  const closeFriendsOnly = body.closeFriendsOnly === true;
  const allowComments = body.allowComments !== false;
  const allowShares = body.allowShares !== false;
  const allowReactions = body.allowReactions !== false;
  const scheduledAt = typeof body.scheduledAt === "string" ? body.scheduledAt : null;
  const topics = Array.isArray(body.topics) ? body.topics.filter((t): t is string => typeof t === "string" && ID_RE.test(t)).slice(0, 10) : [];

  // Validation
  if (contentType !== 'text' && mediaUrls.length === 0 && !linkMetadata && !pollData) {
    return err("Media, link, or poll required for non-text posts.", 400);
  }
  if (contentType === 'text' && content.length === 0 && !pollData) {
    return err("Content cannot be empty.", 400);
  }
  if (visibility === 'circle' && !circleId) return err("Circle ID required for circle visibility.", 400);
  if (visibility === 'close_friends' && !closeFriendsOnly) return err("Close friends only required for this visibility.", 400);

  const hashtags = extractHashtags(content);
  const mentions = extractMentions(content);

  const postId = crypto.randomUUID();
  const stamp = nowIso();
  const status = scheduledAt ? 'scheduled' : 'published';
  const publishedAt = scheduledAt ? null : stamp;

  const db = getDB();
  await db.batch([
    db.prepare(`
      INSERT INTO feed_posts (id, author_uid, content, content_type, media_urls_json, media_metadata_json, link_metadata_json, poll_data_json, location_json,
        visibility, circle_id, close_friends_only, allow_comments, allow_shares, allow_reactions, language, hashtags_json, mentions_json, topics_json,
        status, scheduled_at, published_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      postId, auth.uid, content, contentType,
      JSON.stringify(mediaUrls), JSON.stringify(mediaMetadata), linkMetadata ? JSON.stringify(linkMetadata) : null,
      pollData ? JSON.stringify(pollData) : null, location ? JSON.stringify(location) : null,
      visibility, circleId, closeFriendsOnly ? 1 : 0, allowComments ? 1 : 0, allowShares ? 1 : 0, allowReactions ? 1 : 0,
      'en', JSON.stringify(hashtags), JSON.stringify(mentions), JSON.stringify(topics),
      status, scheduledAt, publishedAt, stamp, stamp
    ),
  ]);

  // Update hashtag counts
  await upsertHashtags(db, hashtags);

  // Notify mentions
  for (const mention of mentions) {
    const mentionedUser = await db.prepare("SELECT uid FROM profiles WHERE full_name = ? OR uid = ?").bind(mention, mention).first<{ uid: string }>();
    if (mentionedUser) {
      await createNotification({
        uid: mentionedUser.uid,
        category: 'social',
        kind: 'mention',
        title: `You were mentioned`,
        body: `${auth.uid} mentioned you in a post`,
        url: `/feed/post/${postId}`,
        actorUid: auth.uid,
        entityType: 'feed_post',
        entityId: postId,
        push: true,
      }).catch(() => {});
    }
  }

  // Webhook
  await emitWebhookEvent("feed.post_created", {
    postId,
    authorUid: auth.uid,
    contentType,
    visibility,
    hashtags,
    mentions,
    createdAt: stamp,
  }, [auth.uid, ...mentions], `feed:post:${postId}`).catch(() => {});

  // Gamification
  await recordGamificationActivity(auth.uid, "post_created", postId).catch(() => {});

  const post = await db.prepare("SELECT * FROM feed_posts WHERE id = ?").bind(postId).first<Record<string, unknown>>();
  return json( mapFeedPost(post!), 201);
}

async function handleFeedPostDetail(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const postId = c.req.param("id");
  if (!postId || !ID_RE.test(postId)) return err("Post not found.", 404);

  const db = getDB();
  const post = await db.prepare(`
    SELECT fp.*, p.full_name, p.photos, p.verified, p.uid as author_uid
    FROM feed_posts fp
    JOIN profiles p ON p.uid = fp.author_uid
    WHERE fp.id = ? AND fp.status = 'published' AND p.moderation_status = 'clear'
  `).bind(postId).first<Record<string, unknown>>();

  if (!post) return err("Post not found.", 404);

  // Check visibility
  const visibility = post.visibility as string;
  const authorUid = post.author_uid as string;
  if (visibility !== 'public' && authorUid !== auth.uid) {
    if (visibility === 'followers') {
      const follows = await db.prepare("SELECT 1 FROM follows WHERE follower_uid = ? AND following_uid = ?").bind(auth.uid, authorUid).first();
      if (!follows) return err("Post not found.", 404);
    } else if (visibility === 'matches') {
      const match = await db.prepare("SELECT 1 FROM matches m JOIN json_each(m.users) j1 ON j1.value = ? JOIN json_each(m.users) j2 ON j2.value = ? WHERE j1.value != j2.value").bind(auth.uid, authorUid).first();
      if (!match) return err("Post not found.", 404);
    } else if (visibility === 'private') {
      return err("Post not found.", 404);
    }
  }

  // Increment view count
  await db.prepare("UPDATE feed_posts SET view_count = view_count + 1 WHERE id = ?").bind(postId).run();

  // Record view
  await db.prepare(`
    INSERT INTO feed_post_views (post_id, uid, viewed_at, source)
    VALUES (?, ?, ?, 'feed')
    ON CONFLICT(post_id, uid) DO UPDATE SET viewed_at = excluded.viewed_at
  `).bind(postId, auth.uid, nowIso()).run();

  return json( mapFeedPost(post, auth.uid));
}

async function handleFeedPostUpdate(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const postId = c.req.param("id");
  if (!postId || !ID_RE.test(postId)) return err("Post not found.", 404);

  const db = getDB();
  const post = await db.prepare("SELECT * FROM feed_posts WHERE id = ?").bind(postId).first<Record<string, unknown>>();
  if (!post) return err("Post not found.", 404);
  if (post.author_uid !== auth.uid) return err("Not authorized to edit this post.", 403);
  if (post.status !== 'published') return err("Can only edit published posts.", 400);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const updates: string[] = [];
  const params: unknown[] = [];

  if (body.content !== undefined) {
    const content = cleanText(body.content, 10000);
    const hashtags = extractHashtags(content);
    const mentions = extractMentions(content);
    updates.push("content = ?", "hashtags_json = ?", "mentions_json = ?", "edited_at = ?");
    params.push(content, JSON.stringify(hashtags), JSON.stringify(mentions), nowIso());
    await upsertHashtags(db, hashtags);
  }
  if (body.mediaUrls !== undefined) {
    const mediaUrls = Array.isArray(body.mediaUrls) ? body.mediaUrls.filter((u): u is string => typeof u === "string" && u.startsWith("https://")).slice(0, 10) : [];
    updates.push("media_urls_json = ?");
    params.push(JSON.stringify(mediaUrls));
  }
  if (body.visibility !== undefined && ['public', 'followers', 'matches', 'circle', 'close_friends', 'private'].includes(String(body.visibility))) {
    updates.push("visibility = ?");
    params.push(body.visibility);
  }
  if (body.allowComments !== undefined) {
    updates.push("allow_comments = ?");
    params.push(body.allowComments ? 1 : 0);
  }

  if (updates.length === 0) return err("No valid fields to update.", 400);

  params.push(postId);
  await db.prepare(`UPDATE feed_posts SET ${updates.join(", ")} WHERE id = ?`).bind(...params).run();

  const updated = await db.prepare("SELECT * FROM feed_posts WHERE id = ?").bind(postId).first<Record<string, unknown>>();
  return json( mapFeedPost(updated!));
}

async function handleFeedPostDelete(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const postId = c.req.param("id");
  if (!postId || !ID_RE.test(postId)) return err("Post not found.", 404);

  const db = getDB();
  const post = await db.prepare("SELECT * FROM feed_posts WHERE id = ?").bind(postId).first<Record<string, unknown>>();
  if (!post) return err("Post not found.", 404);
  if (post.author_uid !== auth.uid) return err("Not authorized to delete this post.", 403);

  await db.prepare("UPDATE feed_posts SET status = 'deleted', deleted_at = ?, deleted_reason = 'user_deleted' WHERE id = ?").bind(nowIso(), postId).run();

  return json( { ok: true });
}

async function handleFeedPostReact(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  if (!(await isProfileSetupComplete(auth.uid))) return c.json(profileIncompletePayload(), 403);

  const postId = c.req.param("id");
  if (!postId || !ID_RE.test(postId)) return err("Post not found.", 404);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const emoji = cleanText(body.emoji, 8);
  if (!emoji) return err("Emoji required.", 400);

  const db = getDB();
  const post = await db.prepare("SELECT * FROM feed_posts WHERE id = ? AND status = 'published'").bind(postId).first<Record<string, unknown>>();
  if (!post) return err("Post not found.", 404);

  if (!post.allow_reactions) return err("Reactions not allowed on this post.", 403);

  const existing = await db.prepare("SELECT id FROM feed_post_reactions WHERE post_id = ? AND uid = ? AND emoji = ?").bind(postId, auth.uid, emoji).first();

  if (existing) {
    // Remove reaction
    await db.prepare("DELETE FROM feed_post_reactions WHERE post_id = ? AND uid = ? AND emoji = ?").bind(postId, auth.uid, emoji).run();
  } else {
    // Add reaction
    await db.prepare("INSERT INTO feed_post_reactions (id, post_id, uid, emoji, created_at) VALUES (?, ?, ?, ?, ?)").bind(crypto.randomUUID(), postId, auth.uid, emoji, nowIso()).run();
  }

  // Update reaction counts
  const reactions = await db.prepare("SELECT emoji, COUNT(*) as count FROM feed_post_reactions WHERE post_id = ? GROUP BY emoji").bind(postId).all<{ emoji: string; count: number }>();
  const reactionCounts = Object.fromEntries(reactions.results?.map(r => [r.emoji, r.count]) || []);
  await db.prepare("UPDATE feed_posts SET reaction_counts_json = ?, like_count = ? WHERE id = ?").bind(JSON.stringify(reactionCounts), reactionCounts['❤️'] || reactionCounts['👍'] || 0, postId).run();

  // Notify author
  if (!existing && post.author_uid !== auth.uid) {
    await createNotification({
      uid: String(post.author_uid),
      category: 'social',
      kind: 'reaction',
      title: `New reaction on your post`,
      body: `${auth.uid} reacted with ${emoji}`,
      url: `/feed/post/${postId}`,
      actorUid: auth.uid,
      entityType: 'feed_post',
      entityId: postId,
      push: true,
    }).catch(() => {});
  }

  await updateFeedAlgorithmSignal(db, auth.uid, existing ? 'unreact' : 'react', 'post', postId, existing ? -0.5 : 1.0, { emoji });

  return json( { ok: true, reactions: reactionCounts });
}

async function handleFeedPostShare(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const postId = c.req.param("id");
  if (!postId || !ID_RE.test(postId)) return err("Post not found.", 404);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const shareType = typeof body.shareType === "string" && ['repost', 'quote', 'story', 'dm', 'external'].includes(body.shareType) ? body.shareType : 'repost';
  const quoteContent = cleanText(body.quoteContent, 5000);
  const quoteMediaUrls = Array.isArray(body.quoteMediaUrls) ? body.quoteMediaUrls.filter((u): u is string => typeof u === "string" && u.startsWith("https://")).slice(0, 5) : [];
  const visibility = typeof body.visibility === "string" && ['public', 'followers', 'matches', 'private'].includes(body.visibility) ? body.visibility : 'public';

  const db = getDB();
  const post = await db.prepare("SELECT * FROM feed_posts WHERE id = ? AND status = 'published'").bind(postId).first<Record<string, unknown>>();
  if (!post) return err("Post not found.", 404);
  if (!post.allow_shares) return err("Sharing not allowed on this post.", 403);

  const shareId = crypto.randomUUID();
  await db.batch([
    db.prepare("INSERT INTO feed_post_shares (id, post_id, author_uid, share_type, quote_content, quote_media_urls_json, visibility, original_post_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(shareId, postId, auth.uid, shareType, quoteContent || null, JSON.stringify(quoteMediaUrls), visibility, postId, nowIso()),
    db.prepare("UPDATE feed_posts SET share_count = share_count + 1 WHERE id = ?").bind(postId),
  ]);

  await updateFeedAlgorithmSignal(db, auth.uid, 'share', 'post', postId, 2.0, { shareType });

  return json( { ok: true, shareId });
}

async function handleFeedPostBookmark(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const postId = c.req.param("id");
  if (!postId || !ID_RE.test(postId)) return err("Post not found.", 404);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const collectionId = typeof body.collectionId === "string" && ID_RE.test(body.collectionId) ? body.collectionId : null;

  const db = getDB();
  const post = await db.prepare("SELECT id FROM feed_posts WHERE id = ? AND status = 'published'").bind(postId).first();
  if (!post) return err("Post not found.", 404);

  const existing = await db.prepare("SELECT id FROM feed_post_bookmarks WHERE post_id = ? AND uid = ?").bind(postId, auth.uid).first();

  if (existing) {
    await db.prepare("DELETE FROM feed_post_bookmarks WHERE post_id = ? AND uid = ?").bind(postId, auth.uid).run();
    return json( { ok: true, bookmarked: false });
  } else {
    await db.prepare("INSERT INTO feed_post_bookmarks (id, post_id, uid, collection_id, created_at) VALUES (?, ?, ?, ?, ?)").bind(crypto.randomUUID(), postId, auth.uid, collectionId, nowIso()).run();
    return json( { ok: true, bookmarked: true });
  }
}

// ============ FEED COMMENTS ============

async function handleFeedComments(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const postId = c.req.param("id");
  if (!postId || !ID_RE.test(postId)) return err("Post not found.", 404);

  const rawLimit = Number(c.req.query("limit") || 50);
  const rawOffset = Number(c.req.query("offset") || 0);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.trunc(rawLimit))) : 50;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.min(1_000_000, Math.trunc(rawOffset))) : 0;
  const sort = c.req.query("sort") || "top"; // top, newest, oldest

  const db = getDB();
  const post = await db.prepare("SELECT allow_comments, visibility, author_uid, status FROM feed_posts WHERE id = ?").bind(postId).first<{ allow_comments: number; visibility: string; author_uid: string; status: string }>();
  if (!post || post.status !== 'published') return err("Post not found.", 404);
  if (!post.allow_comments) return err("Comments disabled on this post.", 403);

  // Same visibility gate as the post detail handler: comments must not leak
  // the existence or content of a post the viewer cannot see.
  if (post.visibility !== 'public' && post.author_uid !== auth.uid) {
    if (post.visibility === 'followers') {
      const follows = await db.prepare("SELECT 1 FROM follows WHERE follower_uid = ? AND following_uid = ?").bind(auth.uid, post.author_uid).first();
      if (!follows) return err("Post not found.", 404);
    } else if (post.visibility === 'matches') {
      const match = await db.prepare("SELECT 1 FROM matches m JOIN json_each(m.users) j1 ON j1.value = ? JOIN json_each(m.users) j2 ON j2.value = ? WHERE j1.value != j2.value").bind(auth.uid, post.author_uid).first();
      if (!match) return err("Post not found.", 404);
    } else if (post.visibility === 'private') {
      return err("Post not found.", 404);
    }
  }

  let sql = `
    SELECT fpc.*, p.full_name, p.photos, p.verified, p.uid as author_uid
    FROM feed_post_comments fpc
    JOIN profiles p ON p.uid = fpc.author_uid
    WHERE fpc.post_id = ? AND fpc.is_deleted = 0 AND fpc.parent_comment_id IS NULL
  `;

  if (sort === 'newest') sql += ` ORDER BY fpc.created_at DESC`;
  else if (sort === 'oldest') sql += ` ORDER BY fpc.created_at ASC`;
  else sql += ` ORDER BY fpc.like_count DESC, fpc.created_at DESC`;

  sql += ` LIMIT ? OFFSET ?`;

  const rows = await db.prepare(sql).bind(postId, limit + 1, offset).all<Record<string, unknown>>();
  const found = rows.results || [];

  return json( {
    comments: found.slice(0, limit).map(row => ({
      id: row.id,
      postId: row.post_id,
      authorUid: row.author_uid,
      author: {
        uid: row.author_uid,
        fullName: row.full_name,
        avatarUrl: row.photos ? JSON.parse(row.photos as string)[0] : null,
        verified: row.verified,
      },
      parentCommentId: row.parent_comment_id,
      content: row.content,
      contentType: row.content_type,
      mediaUrl: row.media_url,
      mediaMetadata: row.media_metadata_json ? JSON.parse(row.media_metadata_json as string) : null,
      mentions: parseJson<string[]>(row.mentions_json, []),
      isEdited: Boolean(row.is_edited),
      isPinned: Boolean(row.is_pinned),
      likeCount: row.like_count,
      replyCount: row.reply_count,
      reactionCounts: parseJson<Record<string, number>>(row.reaction_counts_json, {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
    hasMore: found.length > limit,
  });
}

async function handleFeedCommentCreate(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  if (!(await isProfileSetupComplete(auth.uid))) return c.json(profileIncompletePayload(), 403);

  const postId = c.req.param("id");
  if (!postId || !ID_RE.test(postId)) return err("Post not found.", 404);

  const rl = await checkRateLimit(getDB(), `feed_comment:${auth.uid}`, 60, 3600_000);
  if (!rl.allowed) return err("Too many comments. Please slow down.", 429);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const content = cleanText(body.content, 5000);
  const contentType = typeof body.contentType === "string" && ['text', 'image', 'sticker', 'gif'].includes(body.contentType) ? body.contentType : 'text';
  const mediaUrl = typeof body.mediaUrl === "string" && body.mediaUrl.startsWith("https://") ? body.mediaUrl : null;
  const mediaMetadata = typeof body.mediaMetadata === "object" ? body.mediaMetadata : null;
  const parentCommentId = typeof body.parentCommentId === "string" && ID_RE.test(body.parentCommentId) ? body.parentCommentId : null;
  const mentions = Array.isArray(body.mentions) ? body.mentions.filter((m): m is string => typeof m === "string" && ID_RE.test(m)).slice(0, 10) : [];

  if (content.length === 0 && contentType === 'text') return err("Comment cannot be empty.", 400);

  const db = getDB();
  const post = await db.prepare("SELECT allow_comments, author_uid FROM feed_posts WHERE id = ? AND status = 'published'").bind(postId).first<{ allow_comments: number; author_uid: string }>();
  if (!post || !post.allow_comments) return err("Comments disabled on this post.", 403);

  if (parentCommentId) {
    const parent = await db.prepare("SELECT id FROM feed_post_comments WHERE id = ? AND post_id = ? AND is_deleted = 0").bind(parentCommentId, postId).first();
    if (!parent) return err("Parent comment not found.", 404);
  }

  const commentId = crypto.randomUUID();
  const stamp = nowIso();

  await db.batch([
    db.prepare(`
      INSERT INTO feed_post_comments (id, post_id, author_uid, parent_comment_id, content, content_type, media_url, media_metadata_json, mentions_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(commentId, postId, auth.uid, parentCommentId, content, contentType, mediaUrl, mediaMetadata ? JSON.stringify(mediaMetadata) : null, JSON.stringify(mentions), stamp, stamp),
    db.prepare("UPDATE feed_posts SET comment_count = comment_count + 1 WHERE id = ?").bind(postId),
    parentCommentId ? db.prepare("UPDATE feed_post_comments SET reply_count = reply_count + 1 WHERE id = ?").bind(parentCommentId) : null,
  ].filter(Boolean));

  // Notify post author
  if (post.author_uid !== auth.uid) {
    await createNotification({
      uid: post.author_uid,
      category: 'social',
      kind: parentCommentId ? 'comment_reply' : 'comment',
      title: parentCommentId ? `Reply to your comment` : `New comment on your post`,
      body: content.slice(0, 100),
      url: `/feed/post/${postId}`,
      actorUid: auth.uid,
      entityType: 'feed_comment',
      entityId: commentId,
      push: true,
    }).catch(() => {});
  }

  // Notify mentions
  for (const mention of mentions) {
    const mentionedUser = await db.prepare("SELECT uid FROM profiles WHERE full_name = ? OR uid = ?").bind(mention, mention).first<{ uid: string }>();
    if (mentionedUser && mentionedUser.uid !== auth.uid) {
      await createNotification({
        uid: mentionedUser.uid,
        category: 'social',
        kind: 'mention',
        title: `You were mentioned in a comment`,
        body: `${auth.uid} mentioned you`,
        url: `/feed/post/${postId}`,
        actorUid: auth.uid,
        entityType: 'feed_comment',
        entityId: commentId,
        push: true,
      }).catch(() => {});
    }
  }

  await updateFeedAlgorithmSignal(db, auth.uid, 'comment', 'post', postId, 1.5, { parentCommentId });

  const comment = await db.prepare("SELECT * FROM feed_post_comments WHERE id = ?").bind(commentId).first<Record<string, unknown>>();
  return json( {
    id: comment!.id,
    postId: comment!.post_id,
    authorUid: comment!.author_uid,
    parentCommentId: comment!.parent_comment_id,
    content: comment!.content,
    contentType: comment!.content_type,
    mediaUrl: comment!.media_url,
    mediaMetadata: comment!.media_metadata_json ? JSON.parse(comment!.media_metadata_json as string) : null,
    mentions: parseJson<string[]>(comment!.mentions_json, []),
    isEdited: Boolean(comment!.is_edited),
    isPinned: Boolean(comment!.is_pinned),
    likeCount: comment!.like_count,
    replyCount: comment!.reply_count,
    reactionCounts: parseJson<Record<string, number>>(comment!.reaction_counts_json, {}),
    createdAt: comment!.created_at,
    updatedAt: comment!.updated_at,
  }, 201);
}

async function handleFeedCommentReact(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const commentId = c.req.param("commentId");
  if (!commentId || !ID_RE.test(commentId)) return err("Comment not found.", 404);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const emoji = cleanText(body.emoji, 8);
  if (!emoji) return err("Emoji required.", 400);

  const db = getDB();
  const comment = await db.prepare("SELECT * FROM feed_post_comments WHERE id = ? AND is_deleted = 0").bind(commentId).first<Record<string, unknown>>();
  if (!comment) return err("Comment not found.", 404);

  const existing = await db.prepare("SELECT id FROM feed_comment_reactions WHERE comment_id = ? AND uid = ? AND emoji = ?").bind(commentId, auth.uid, emoji).first();

  if (existing) {
    await db.prepare("DELETE FROM feed_comment_reactions WHERE comment_id = ? AND uid = ? AND emoji = ?").bind(commentId, auth.uid, emoji).run();
  } else {
    await db.prepare("INSERT INTO feed_comment_reactions (id, comment_id, uid, emoji, created_at) VALUES (?, ?, ?, ?, ?)").bind(crypto.randomUUID(), commentId, auth.uid, emoji, nowIso()).run();
  }

  const reactions = await db.prepare("SELECT emoji, COUNT(*) as count FROM feed_comment_reactions WHERE comment_id = ? GROUP BY emoji").bind(commentId).all<{ emoji: string; count: number }>();
  const reactionCounts = Object.fromEntries(reactions.results?.map(r => [r.emoji, r.count]) || []);
  await db.prepare("UPDATE feed_post_comments SET reaction_counts_json = ? WHERE id = ?").bind(JSON.stringify(reactionCounts), commentId).run();

  return json( { ok: true, reactions: reactionCounts });
}

// ============ STORIES ============

async function handleStoriesTray(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  // Get stories from followed users + own stories
  const rows = await db.prepare(`
    SELECT s.*, p.full_name, p.photos, p.verified, p.uid as author_uid
    FROM stories s
    JOIN profiles p ON p.uid = s.author_uid
    WHERE s.status = 'active' AND s.expires_at > ? AND p.moderation_status = 'clear'
      AND (s.visibility = 'public'
        OR (s.visibility = 'followers' AND s.author_uid IN (SELECT following_uid FROM follows WHERE follower_uid = ?))
        OR (s.visibility = 'close_friends' AND s.author_uid IN (SELECT following_uid FROM follows WHERE follower_uid = ? AND is_close_friend = 1))
        OR (s.visibility = 'matches' AND s.author_uid IN (SELECT uid FROM matches m JOIN json_each(m.users) WHERE value = ?))
        OR (s.visibility = 'selected' AND ? IN (SELECT value FROM json_each(s.selected_uids_json)))
        OR s.author_uid = ?)
    ORDER BY s.created_at DESC
  `).bind(nowIso(), auth.uid, auth.uid, auth.uid, auth.uid, auth.uid).all<Record<string, unknown>>();

  // Group by author
  const storiesByAuthor = new Map<string, Record<string, unknown>[]>();
  for (const row of rows.results || []) {
    const authorUid = row.author_uid as string;
    if (!storiesByAuthor.has(authorUid)) storiesByAuthor.set(authorUid, []);
    storiesByAuthor.get(authorUid)!.push(mapStory(row, auth.uid));
  }

  // Check viewed status
  const viewedStories = new Set<string>();
  const storyIds = rows.results?.map(r => r.id as string) || [];
  if (storyIds.length > 0) {
    const views = await db.prepare(`SELECT story_id FROM story_views WHERE story_id IN (${storyIds.map(() => '?').join(',')}) AND viewer_uid = ?`).bind(...storyIds, auth.uid).all<{ story_id: string }>();
    for (const v of views.results || []) viewedStories.add(v.story_id);
  }

  const tray = Array.from(storiesByAuthor.entries()).map(([authorUid, stories]) => {
    const author = stories[0]['author'] as { fullName?: string; avatarUrl?: string; verified?: boolean } | undefined;
    return {
      authorUid,
      author: {
        uid: authorUid,
        fullName: author?.fullName,
        avatarUrl: author?.avatarUrl,
        verified: author?.verified,
      },
      stories: stories.map(s => ({ ...s, viewed: viewedStories.has(String(s.id)) })),
      hasUnviewed: stories.some(s => !viewedStories.has(String(s.id))),
    };
  });

  return json( { tray });
}

async function handleStoryCreate(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const rl = await checkRateLimit(getDB(), `story:${auth.uid}`, 50, 3600_000);
  if (!rl.allowed) return err("Too many stories. Please slow down.", 429);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const contentType = typeof body.contentType === "string" && ['image', 'video', 'text', 'music', 'poll', 'question', 'countdown', 'link'].includes(body.contentType) ? body.contentType : 'image';
  const mediaUrl = typeof body.mediaUrl === "string" && body.mediaUrl.startsWith("https://") ? body.mediaUrl : null;
  const mediaThumbnailUrl = typeof body.mediaThumbnailUrl === "string" && body.mediaThumbnailUrl.startsWith("https://") ? body.mediaThumbnailUrl : null;
  const mediaMetadata = typeof body.mediaMetadata === "object" ? body.mediaMetadata : null;
  const textContent = cleanText(body.textContent, 2000);
  const backgroundColor = typeof body.backgroundColor === "string" ? body.backgroundColor.slice(0, 7) : null;
  const backgroundGradient = typeof body.backgroundGradient === "string" ? body.backgroundGradient : null;
  const fontFamily = typeof body.fontFamily === "string" ? body.fontFamily : null;
  const stickers = Array.isArray(body.stickers) ? body.stickers.slice(0, 20) : [];
  const mentions = Array.isArray(body.mentions) ? body.mentions.filter((m): m is string => typeof m === "string" && ID_RE.test(m)).slice(0, 20) : [];
  const hashtags = Array.isArray(body.hashtags) ? body.hashtags.filter((h): h is string => typeof h === "string" && /^[\p{L}\p{N}_]+$/u.test(h)).slice(0, 20) : [];
  const location = typeof body.location === "object" ? body.location : null;
  const music = typeof body.music === "object" ? body.music : null;
  const pollData = typeof body.pollData === "object" ? body.pollData : null;
  const questionData = typeof body.questionData === "object" ? body.questionData : null;
  const countdownData = typeof body.countdownData === "object" ? body.countdownData : null;
  const linkData = typeof body.linkData === "object" ? body.linkData : null;
  const visibility = typeof body.visibility === "string" && ['public', 'followers', 'close_friends', 'matches', 'circle', 'selected'].includes(body.visibility) ? body.visibility : 'followers';
  const circleId = typeof body.circleId === "string" && ID_RE.test(body.circleId) ? body.circleId : null;
  const closeFriendsOnly = body.closeFriendsOnly === true;
  const selectedUids = Array.isArray(body.selectedUids) ? body.selectedUids.filter((u): u is string => typeof u === "string" && ID_RE.test(u)).slice(0, 100) : [];
  const allowReplies = body.allowReplies !== false;
  const allowShares = body.allowShares !== false;
  const durationHours = typeof body.durationHours === "number" && Number.isInteger(body.durationHours) ? Math.max(1, Math.min(72, body.durationHours)) : 24;

  // Validation
  if (contentType !== 'text' && !mediaUrl) return err("Media required for non-text stories.", 400);
  if (contentType === 'text' && textContent.length === 0) return err("Text content required for text stories.", 400);
  if (visibility === 'circle' && !circleId) return err("Circle ID required.", 400);
  if (visibility === 'selected' && selectedUids.length === 0) return err("Selected users required.", 400);

  const storyId = crypto.randomUUID();
  const stamp = nowIso();
  const expiresAt = new Date(Date.now() + durationHours * 3600_000).toISOString();

  const db = getDB();
  await db.prepare(`
    INSERT INTO stories (id, uid, author_uid, content_type, media_type, media_url, media_thumbnail_url, media_metadata_json, text_content,
      background_color, background_gradient, font_family, stickers_json, mentions_json, hashtags_json, location_json,
      music_json, poll_data_json, question_data_json, countdown_data_json, link_data_json,
      visibility, circle_id, close_friends_only, selected_uids_json, allow_replies, allow_shares,
      expires_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    storyId, auth.uid, auth.uid, contentType, contentType === "video" ? "video" : "image", mediaUrl || "", mediaThumbnailUrl, mediaMetadata ? JSON.stringify(mediaMetadata) : null, textContent,
    backgroundColor, backgroundGradient, fontFamily, JSON.stringify(stickers), JSON.stringify(mentions), JSON.stringify(hashtags), location ? JSON.stringify(location) : null,
    music ? JSON.stringify(music) : null, pollData ? JSON.stringify(pollData) : null, questionData ? JSON.stringify(questionData) : null,
    countdownData ? JSON.stringify(countdownData) : null, linkData ? JSON.stringify(linkData) : null,
    visibility, circleId, closeFriendsOnly ? 1 : 0, JSON.stringify(selectedUids), allowReplies ? 1 : 0, allowShares ? 1 : 0,
    expiresAt, stamp, stamp
  ).run();

  // Notify mentions
  for (const mention of mentions) {
    const mentionedUser = await db.prepare("SELECT uid FROM profiles WHERE full_name = ? OR uid = ?").bind(mention, mention).first<{ uid: string }>();
    if (mentionedUser) {
      await createNotification({
        uid: mentionedUser.uid,
        category: 'social',
        kind: 'story_mention',
        title: `You were mentioned in a story`,
        body: `${auth.uid} mentioned you`,
        url: `/story/${storyId}`,
        actorUid: auth.uid,
        entityType: 'story',
        entityId: storyId,
        push: true,
      }).catch(() => {});
    }
  }

  // Gamification
  await recordGamificationActivity(auth.uid, "story_created", storyId).catch(() => {});

  const story = await db.prepare("SELECT * FROM stories WHERE id = ?").bind(storyId).first<Record<string, unknown>>();
  return json( mapStory(story!), 201);
}

async function handleStoryView(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const storyId = c.req.param("id");
  if (!storyId || !ID_RE.test(storyId)) return err("Story not found.", 404);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const viewDuration = Number.isInteger(body.viewDuration) ? body.viewDuration : 0;
  const reactionEmoji = typeof body.reaction === "string" ? cleanText(body.reaction, 8) : null;

  const db = getDB();
  const story = await db.prepare("SELECT author_uid FROM stories WHERE id = ? AND status = 'active' AND expires_at > ?").bind(storyId, nowIso()).first<{ author_uid: string }>();
  if (!story) return err("Story not found or expired.", 404);

  // Record view
  await db.batch([
    db.prepare(`
      INSERT INTO story_views (id, story_id, viewer_uid, author_uid, viewed_at, view_duration_ms, reaction_emoji)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(story_id, viewer_uid) DO UPDATE SET viewed_at = excluded.viewed_at, view_duration_ms = excluded.view_duration_ms, reaction_emoji = excluded.reaction_emoji
    `).bind(crypto.randomUUID(), storyId, auth.uid, story.author_uid, nowIso(), viewDuration, reactionEmoji),
    db.prepare("UPDATE stories SET view_count = view_count + 1 WHERE id = ?").bind(storyId),
  ]);

  // Notify author if first view
  if (story.author_uid !== auth.uid) {
    const existing = await db.prepare("SELECT 1 FROM story_views WHERE story_id = ? AND viewer_uid = ?").bind(storyId, auth.uid).first();
    if (!existing) {
      await createNotification({
        uid: story.author_uid,
        category: 'social',
        kind: 'story_view',
        title: `Someone viewed your story`,
        body: `${auth.uid} viewed your story`,
        url: `/story/${storyId}`,
        actorUid: auth.uid,
        entityType: 'story',
        entityId: storyId,
        push: true,
      }).catch(() => {});
    }
  }

  return json( { ok: true });
}

async function handleStoryReply(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  if (!(await isProfileSetupComplete(auth.uid))) return c.json(profileIncompletePayload(), 403);

  const storyId = c.req.param("id");
  if (!storyId || !ID_RE.test(storyId)) return err("Story not found.", 404);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const content = cleanText(body.content, 2000);
  const contentType = typeof body.contentType === "string" && ['text', 'image', 'sticker', 'gif', 'voice'].includes(body.contentType) ? body.contentType : 'text';
  const mediaUrl = typeof body.mediaUrl === "string" && body.mediaUrl.startsWith("https://") ? body.mediaUrl : null;
  const mediaMetadata = typeof body.mediaMetadata === "object" ? body.mediaMetadata : null;
  const reactionEmoji = typeof body.reaction === "string" ? cleanText(body.reaction, 8) : null;

  if (content.length === 0 && contentType === 'text') return err("Reply cannot be empty.", 400);

  const db = getDB();
  const story = await db.prepare("SELECT author_uid, allow_replies FROM stories WHERE id = ? AND status = 'active' AND expires_at > ?").bind(storyId, nowIso()).first<{ author_uid: string; allow_replies: number }>();
  if (!story) return err("Story not found or expired.", 404);
  if (!story.allow_replies) return err("Replies not allowed on this story.", 403);

  const replyId = crypto.randomUUID();
  await db.batch([
    db.prepare(`
      INSERT INTO story_replies (id, story_id, author_uid, content, content_type, media_url, media_metadata_json, reaction_emoji, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'sent', ?)
    `).bind(replyId, storyId, auth.uid, content, contentType, mediaUrl, mediaMetadata ? JSON.stringify(mediaMetadata) : null, reactionEmoji, nowIso()),
    db.prepare("UPDATE stories SET reply_count = reply_count + 1 WHERE id = ?").bind(storyId),
  ]);

  // Notify story author
  if (story.author_uid !== auth.uid) {
    await createNotification({
      uid: story.author_uid,
      category: 'social',
      kind: 'story_reply',
      title: `New reply to your story`,
      body: content.slice(0, 100),
      url: `/story/${storyId}`,
      actorUid: auth.uid,
      entityType: 'story_reply',
      entityId: replyId,
      push: true,
    }).catch(() => {});
  }

  return json( { ok: true, replyId }, 201);
}

async function handleStoryHighlights(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const targetUid = c.req.query("uid") || auth.uid;
  if (!ID_RE.test(targetUid)) return err("Invalid user.", 400);

  const db = getDB();
  const highlights = await db.prepare(`
    SELECT sh.*, s.media_url as cover_media_url
    FROM story_highlights sh
    LEFT JOIN stories s ON s.id = sh.cover_story_id
    WHERE sh.author_uid = ? AND sh.is_visible = 1
    ORDER BY sh.created_at DESC
  `).bind(targetUid).all<Record<string, unknown>>();

  return json( { highlights: highlights.results || [] });
}

async function handleStoryHighlightCreate(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const title = cleanText(body.title, 30);
  const coverStoryId = typeof body.coverStoryId === "string" && ID_RE.test(body.coverStoryId) ? body.coverStoryId : null;
  const storyIds = Array.isArray(body.storyIds) ? body.storyIds.filter((s): s is string => typeof s === "string" && ID_RE.test(s)).slice(0, 100) : [];

  if (title.length < 1) return err("Title required.", 400);
  if (storyIds.length < 1) return err("At least one story required.", 400);

  // Verify ownership of stories
  const db = getDB();
  const stories = await db.prepare(`SELECT id FROM stories WHERE id IN (${storyIds.map(() => '?').join(',')}) AND author_uid = ? AND status != 'deleted'`).bind(...storyIds, auth.uid).all<{ id: string }>();
  if (stories.results?.length !== storyIds.length) return err("Some stories not found or not owned.", 400);

  const coverMediaUrl = coverStoryId
    ? (await db.prepare("SELECT media_url FROM stories WHERE id = ?").bind(coverStoryId).first<{ media_url: string }>())?.media_url || null
    : (stories.results?.[0] ? (await db.prepare("SELECT media_url FROM stories WHERE id = ?").bind(stories.results[0].id).first<{ media_url: string }>())?.media_url : null);

  const highlightId = crypto.randomUUID();
  const stamp = nowIso();

  await db.prepare(`
    INSERT INTO story_highlights (id, author_uid, title, cover_media_url, cover_story_id, story_ids_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(highlightId, auth.uid, title, coverMediaUrl, coverStoryId, JSON.stringify(storyIds), stamp, stamp).run();

  // Update stories to mark as highlight
  await db.prepare(`UPDATE stories SET is_highlight = 1, highlight_id = ? WHERE id IN (${storyIds.map(() => '?').join(',')})`).bind(highlightId, ...storyIds).run();

  return json( { highlightId }, 201);
}

// ============ HASHTAGS & TOPICS ============

async function handleTrendingHashtags(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const rawLimit = Number(c.req.query("limit") || 20);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, Math.trunc(rawLimit))) : 20;
  const category = c.req.query("category") || "";

  let sql = `SELECT * FROM hashtags WHERE is_blocked = 0 AND last_used_at > datetime('now', '-7 days')`;
  const params: unknown[] = [];

  if (category) {
    sql += ` AND category = ?`;
    params.push(category);
  }

  sql += ` ORDER BY trending_score DESC, post_count DESC LIMIT ?`;
  params.push(limit);

  const rows = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json( { hashtags: rows.results || [] });
}

async function handleHashtagFeed(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const hashtag = c.req.param("tag");
  if (!hashtag || hashtag.length > 50) return err("Invalid hashtag.", 400);

  const rawLimit = Number(c.req.query("limit") || 20);
  const rawOffset = Number(c.req.query("offset") || 0);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, Math.trunc(rawLimit))) : 20;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.min(1_000_000, Math.trunc(rawOffset))) : 0;

  const normalizedTag = hashtag.toLowerCase();
  const db = getDB();

  // Increment usage
  await db.prepare("UPDATE hashtags SET post_count = post_count + 1, last_used_at = ? WHERE normalized_tag = ?").bind(nowIso(), normalizedTag).run();

  const rows = await db.prepare(`
    SELECT fp.*, p.full_name, p.photos, p.verified, p.uid as author_uid
    FROM feed_posts fp
    JOIN profiles p ON p.uid = fp.author_uid
    WHERE fp.status = 'published' AND fp.hashtags_json LIKE ? AND p.moderation_status = 'clear' AND p.incognito = 0
      AND (fp.visibility = 'public' OR fp.author_uid = ?)
    ORDER BY fp.published_at DESC LIMIT ? OFFSET ?
  `).bind(`%"${normalizedTag}"%`, auth.uid, limit + 1, offset).all<Record<string, unknown>>();

  const found = rows.results || [];

  return json( {
    posts: found.slice(0, limit).map(row => mapFeedPost(row, auth.uid)),
    hasMore: found.length > limit,
  });
}

async function handleTopics(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const rows = await getDB().prepare("SELECT * FROM feed_topics WHERE is_active = 1 ORDER BY sort_order, name").all<Record<string, unknown>>();

  return json( { topics: rows.results || [] });
}

async function handleTopicFollow(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const topicId = c.req.param("id");
  if (!topicId || !ID_RE.test(topicId)) return err("Invalid topic.", 404);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const action = typeof body.action === "string" ? body.action : "follow";

  const db = getDB();
  if (action === "follow") {
    await db.prepare("INSERT INTO topic_follows (uid, topic_id, followed_at, notifications_enabled) VALUES (?, ?, ?, ?) ON CONFLICT(uid, topic_id) DO UPDATE SET notifications_enabled = excluded.notifications_enabled")
      .bind(auth.uid, topicId, nowIso(), body.notificationsEnabled !== false ? 1 : 0).run();
    await db.prepare("UPDATE feed_topics SET follower_count = follower_count + 1 WHERE id = ?").bind(topicId).run();
  } else {
    await db.prepare("DELETE FROM topic_follows WHERE uid = ? AND topic_id = ?").bind(auth.uid, topicId).run();
    await db.prepare("UPDATE feed_topics SET follower_count = MAX(0, follower_count - 1) WHERE id = ?").bind(topicId).run();
  }

  return json( { ok: true });
}

async function handleFeedPreferences(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();

  if (c.req.method === "GET") {
    const prefs = await db.prepare("SELECT * FROM feed_preferences WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>();
    return json( prefs || {
      showSponsored: true,
      showSuggestedPosts: true,
      showSuggestedUsers: true,
      showSuggestedTopics: true,
      contentLanguages: ["en"],
      contentRegions: [],
      hiddenAuthors: [],
      hiddenTopics: [],
      hiddenHashtags: [],
      mutedKeywords: [],
      sortOrder: "algorithmic",
      reducedMotion: false,
      autoPlayVideos: true,
      showViewCounts: true,
    });
  }

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const updates: string[] = [];
  const params: unknown[] = [];

  const allowedFields = [
    'showSponsored', 'showSuggestedPosts', 'showSuggestedUsers', 'showSuggestedTopics',
    'contentLanguages', 'contentRegions', 'hiddenAuthors', 'hiddenTopics',
    'hiddenHashtags', 'mutedKeywords', 'sortOrder', 'reducedMotion', 'autoPlayVideos', 'showViewCounts'
  ];

  for (const field of allowedFields) {
    const snakeField = field.replace(/[A-Z]/g, m => `_${m.toLowerCase()}`);
    if (body[field] !== undefined) {
      if (['contentLanguages', 'contentRegions', 'hiddenAuthors', 'hiddenTopics', 'hiddenHashtags', 'mutedKeywords'].includes(field)) {
        updates.push(`${snakeField}_json = ?`);
        params.push(JSON.stringify(Array.isArray(body[field]) ? body[field] : []));
      } else {
        updates.push(`${snakeField} = ?`);
        params.push(typeof body[field] === 'boolean' ? (body[field] ? 1 : 0) : body[field]);
      }
    }
  }

  if (updates.length === 0) return err("No valid fields to update.", 400);

  updates.push("updated_at = ?");
  params.push(nowIso());
  params.push(auth.uid);

  await db.prepare(`INSERT INTO feed_preferences (uid, ${updates.map(u => u.split(" = ")[0]).join(", ")}, updated_at) VALUES (?, ${updates.map(() => "?").join(", ")}, ?) ON CONFLICT(uid) DO UPDATE SET ${updates.join(", ")}`).bind(auth.uid, ...params).run();

  return json( { ok: true });
}

async function handleFeedSearch(c: AppContext): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const query = cleanText(c.req.query("q"), 200);
  if (!query) return err("Search query required.", 400);

  const rawLimit = Number(c.req.query("limit") || 20);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(50, Math.trunc(rawLimit))) : 20;
  const type = c.req.query("type") || "posts"; // posts, stories, users, hashtags, topics

  const db = getDB();

  if (type === "posts") {
    const rows = await db.prepare(`
      SELECT fp.*, p.full_name, p.photos, p.verified, p.uid as author_uid,
        snippet(feed_posts_fts, '<mark>', '</mark>', '...', 2, 80) as snippet
      FROM feed_posts_fts
      JOIN feed_posts fp ON fp.id = feed_posts_fts.post_id
      JOIN profiles p ON p.uid = fp.author_uid
      WHERE feed_posts_fts.content MATCH ? AND fp.status = 'published' AND p.moderation_status = 'clear'
        AND (fp.visibility = 'public' OR fp.author_uid = ?)
      ORDER BY rank LIMIT ?
    `).bind(query, auth.uid, limit).all<Record<string, unknown>>();

    return json( { results: rows.results?.map(r => ({ ...mapFeedPost(r, auth.uid), snippet: r.snippet })) || [] });
  }

  if (type === "hashtags") {
    const rows = await db.prepare("SELECT * FROM hashtags WHERE normalized_tag LIKE ? AND is_blocked = 0 ORDER BY post_count DESC LIMIT ?").bind(`${query.toLowerCase()}%`, limit).all<Record<string, unknown>>();
    return json( { results: rows.results || [] });
  }

  if (type === "topics") {
    const rows = await db.prepare("SELECT * FROM feed_topics WHERE is_active = 1 AND (name LIKE ? OR key LIKE ?) ORDER BY follower_count DESC LIMIT ?").bind(`%${query}%`, `%${query}%`, limit).all<Record<string, unknown>>();
    return json( { results: rows.results || [] });
  }

  return err("Invalid search type.", 400);
}

// ============ ROUTE REGISTRATION ============

export function registerSocialFeedRoutes(app: Hono<{ Variables: AppVariables }>): void {
  // Feed Posts
  app.get("/api/feed/posts", handleFeedPosts);
  app.post("/api/feed/posts", handleFeedPostCreate);
  app.get("/api/feed/posts/:id", handleFeedPostDetail);
  app.patch("/api/feed/posts/:id", handleFeedPostUpdate);
  app.delete("/api/feed/posts/:id", handleFeedPostDelete);
  app.post("/api/feed/posts/:id/react", handleFeedPostReact);
  app.post("/api/feed/posts/:id/share", handleFeedPostShare);
  app.post("/api/feed/posts/:id/bookmark", handleFeedPostBookmark);

  // Feed Comments
  app.get("/api/feed/posts/:id/comments", handleFeedComments);
  app.post("/api/feed/posts/:id/comments", handleFeedCommentCreate);
  app.post("/api/feed/comments/:commentId/react", handleFeedCommentReact);

  // Stories (`POST /api/stories` is owned by videoProfiles.ts)
  app.get("/api/stories/tray", handleStoriesTray);
  app.post("/api/stories/:id/view", handleStoryView);
  app.post("/api/stories/:id/reply", handleStoryReply);
  app.get("/api/stories/highlights", handleStoryHighlights);
  app.post("/api/stories/highlights", handleStoryHighlightCreate);

  // Hashtags
  app.get("/api/hashtags/trending", handleTrendingHashtags);
  app.get("/api/hashtags/:tag/feed", handleHashtagFeed);

  // Topics
  app.get("/api/topics", handleTopics);
  app.post("/api/topics/:id/follow", handleTopicFollow);

  // Preferences
  app.get("/api/feed/preferences", handleFeedPreferences);
  app.patch("/api/feed/preferences", handleFeedPreferences);

  // Search
  app.get("/api/feed/search", handleFeedSearch);
}