/**
 * Content Platform with AI Moderation
 * 
 * Enterprise-grade content management with:
 * - User-generated content (posts, stories, reviews, media)
 * - AI-powered content moderation (text, image, video)
 * - Content recommendation & discovery
 * - Creator tools & analytics
 * - Monetization (tips, subscriptions, paid content)
 * - Copyright & DMCA handling
 * - Content versioning & collaboration
 * - Real-time content feed with ranking
 * - Community guidelines enforcement
 * - Automated content categorization & tagging
 */

import type { Context } from "hono";
import crypto from "node:crypto";
import { getDB, checkRateLimit, json, err, type AppVariables, type D1DatabaseAdapter } from "./env.js";
import { nowIso } from "../shared/common.js";

type AppContext = Context<{ Variables: AppVariables }>;

// ============================================================
// Types
// ============================================================

export type ContentType = 
  | "post" 
  | "story" 
  | "review" 
  | "article" 
  | "video" 
  | "audio" 
  | "image" 
  | "poll" 
  | "event_announcement"
  | "tip"
  | "paid_content"
  | "collaborative";

export type ContentStatus = 
  | "draft" 
  | "pending_review" 
  | "approved" 
  | "rejected" 
  | "flagged" 
  | "removed" 
  | "archived" 
  | "scheduled";

export type ModerationAction = 
  | "approve" 
  | "reject" 
  | "shadow_ban" 
  | "blur_media" 
  | "add_warning" 
  | "require_edit" 
  | "escalate" 
  | "auto_approve";

export interface ContentItem {
  id: string;
  authorId: string;
  type: ContentType;
  title?: string;
  body?: string;
  media: ContentMedia[];
  tags: string[];
  categories: string[];
  status: ContentStatus;
  visibility: "public" | "followers" | "private" | "paid" | "circle";
  circleId?: string;
  scheduledAt?: string;
  publishedAt?: string;
  moderationStatus: "pending" | "approved" | "rejected" | "flagged" | "escalated";
  moderationDetails?: ModerationDetails;
  metrics: ContentMetrics;
  monetization?: MonetizationConfig;
  collaborations: Collaboration[];
  version: number;
  parentId?: string; // For edits/replies
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface ContentMedia {
  id: string;
  type: "image" | "video" | "audio" | "document" | "gif";
  url: string;
  thumbnailUrl?: string;
  duration?: number; // For video/audio
  width?: number;
  height?: number;
  size: number;
  mimeType: string;
  moderationStatus: "pending" | "approved" | "rejected" | "blurred";
  moderationLabels: string[];
  altText?: string;
  position: number;
}

export interface ModerationDetails {
  reviewedBy: "ai" | "human" | "hybrid";
  reviewedAt: string;
  reviewerId?: string;
  confidence: number;
  labels: ModerationLabel[];
  actions: ModerationAction[];
  reason?: string;
  appealStatus?: "none" | "pending" | "approved" | "denied";
  appealId?: string;
}

export interface ModerationLabel {
  category: "sexual" | "violence" | "hate_speech" | "harassment" | "spam" | 
          "scam" | "illegal" | "self_harm" | "misinformation" | "copyright" | 
          "child_safety" | "extreme_violence" | "drugs" | "weapons" | "pii";
  subcategory?: string;
  confidence: number;
  severity: "low" | "medium" | "high" | "critical";
  source: "ai_text" | "ai_image" | "ai_video" | "ai_audio" | "human" | "user_report" | "hash_match";
}

export interface ContentMetrics {
  views: number;
  uniqueViews: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  reports: number;
  tipsReceived: number;
  tipsAmountCents: number;
  avgViewDuration?: number;
  completionRate?: number;
  engagementRate: number;
  viralScore: number;
}

export interface MonetizationConfig {
  enabled: boolean;
  type: "free" | "tip" | "subscription" | "pay_per_view" | "unlock";
  priceCents?: number;
  currency: string;
  subscriberOnly: boolean;
  revenueSplit: number; // Creator percentage
  tipsEnabled: boolean;
  minTipCents: number;
  maxTipCents: number;
}

export interface Collaboration {
  id: string;
  userId: string;
  role: "co_author" | "editor" | "reviewer" | "translator";
  status: "pending" | "accepted" | "declined" | "removed";
  invitedAt: string;
  acceptedAt?: string;
  permissions: string[];
}

export interface ContentFeedItem extends ContentItem {
  author: ContentAuthor;
  isLiked: boolean;
  isSaved: boolean;
  isFollowing: boolean;
  mutualConnections: number;
  rankScore: number;
}

export interface ContentAuthor {
  uid: string;
  fullName: string;
  username: string;
  photoUrl?: string;
  verified: boolean;
  premiumTier: string;
  followerCount: number;
  isFollowing: boolean;
}

export interface Comment {
  id: string;
  contentId: string;
  authorId: string;
  parentId?: string;
  body: string;
  media: ContentMedia[];
  status: "visible" | "hidden" | "deleted" | "flagged";
  metrics: {
    likes: number;
    replies: number;
    reports: number;
  };
  moderationStatus: "pending" | "approved" | "rejected" | "flagged";
  createdAt: string;
  updatedAt: string;
}

export interface ContentReport {
  id: string;
  contentId: string;
  reporterId: string;
  reason: "spam" | "inappropriate" | "harassment" | "hate_speech" | 
        "misinformation" | "copyright" | "illegal" | "self_harm" | "scam" | "other";
  description?: string;
  status: "pending" | "reviewing" | "resolved" | "dismissed";
  moderatorId?: string;
  resolution?: ModerationAction;
  createdAt: string;
  resolvedAt?: string;
}

export interface ContentCollection {
  id: string;
  name: string;
  description: string;
  coverImage?: string;
  authorId: string;
  contentIds: string[];
  isPublic: boolean;
  tags: string[];
  followerCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreatorProfile {
  userId: string;
  displayName: string;
  bio: string;
  categories: string[];
  socialLinks: Record<string, string>;
  monetizationEnabled: boolean;
  subscriptionTiers: SubscriptionTier[];
  totalSubscribers: number;
  monthlyRevenueCents: number;
  totalContentCount: number;
  avgEngagementRate: number;
  verificationStatus: "none" | "pending" | "verified" | "rejected";
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionTier {
  id: string;
  name: string;
  description: string;
  priceCents: number;
  currency: string;
  interval: "monthly" | "yearly";
  benefits: string[];
  subscriberCount: number;
  isActive: boolean;
}

// ============================================================
// In-Memory Caches
// ============================================================

const contentCache = new Map<string, ContentItem>();
const feedCache = new Map<string, ContentFeedItem[]>();
const creatorCache = new Map<string, CreatorProfile>();
const CACHE_TTL_MS = 2 * 60 * 1000;

// ============================================================
// Content CRUD
// ============================================================

export async function createContent(
  authorId: string,
  data: Partial<ContentItem>
): Promise<ContentItem> {
  const db = getDB();
  
  const id = `content_${crypto.randomUUID()}`;
  const now = nowIso();
  
  const content: ContentItem = {
    id,
    authorId,
    type: data.type || "post",
    title: data.title,
    body: data.body,
    media: data.media || [],
    tags: data.tags || [],
    categories: data.categories || [],
    status: data.status || "draft",
    visibility: data.visibility || "public",
    circleId: data.circleId,
    scheduledAt: data.scheduledAt,
    publishedAt: data.status === "approved" ? now : undefined,
    moderationStatus: "pending",
    metrics: {
      views: 0,
      uniqueViews: 0,
      likes: 0,
      comments: 0,
      shares: 0,
      saves: 0,
      reports: 0,
      tipsReceived: 0,
      tipsAmountCents: 0,
      engagementRate: 0,
      viralScore: 0,
    },
    monetization: data.monetization,
    collaborations: [],
    version: 1,
    parentId: data.parentId,
    metadata: data.metadata || {},
    createdAt: now,
    updatedAt: now,
  };
  
  await db.prepare(`
    INSERT INTO content_items (
      id, author_id, type, title, body, media_json, tags_json, categories_json,
      status, visibility, circle_id, scheduled_at, published_at,
      moderation_status, metrics_json, monetization_json, collaborations_json,
      version, parent_id, metadata_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    authorId,
    content.type,
    content.title || null,
    content.body || null,
    JSON.stringify(content.media),
    JSON.stringify(content.tags),
    JSON.stringify(content.categories),
    content.status,
    content.visibility,
    content.circleId || null,
    content.scheduledAt || null,
    content.publishedAt || null,
    content.moderationStatus,
    JSON.stringify(content.metrics),
    JSON.stringify(content.monetization || null),
    JSON.stringify(content.collaborations),
    content.version,
    content.parentId || null,
    JSON.stringify(content.metadata),
    now,
    now
  ).run();
  
  // Trigger moderation
  if (content.status !== "draft") {
    setImmediate(() => moderateContent(id));
  }
  
  contentCache.set(id, content);
  return content;
}

export async function getContent(contentId: string): Promise<ContentItem | null> {
  if (contentCache.has(contentId)) {
    return contentCache.get(contentId)!;
  }
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM content_items WHERE id = ?").bind(contentId).first();
  
  if (!row) return null;
  
  const content = mapContentRow(row);
  contentCache.set(contentId, content);
  return content;
}

export async function updateContent(
  contentId: string,
  authorId: string,
  data: Partial<ContentItem>
): Promise<ContentItem | null> {
  const db = getDB();
  
  const existing = await getContent(contentId);
  if (!existing) return null;
  if (existing.authorId !== authorId) return null;
  
  const now = nowIso();
  const version = existing.version + 1;
  
  const updated: ContentItem = {
    ...existing,
    ...data,
    id: contentId, // Immutable
    authorId, // Immutable
    version,
    updatedAt: now,
    // Don't overwrite these automatically
    moderationStatus: data.status === "approved" ? "pending" : existing.moderationStatus,
    publishedAt: data.status === "approved" && existing.status !== "approved" ? now : existing.publishedAt,
  };
  
  await db.prepare(`
    UPDATE content_items SET
      type = ?, title = ?, body = ?, media_json = ?, tags_json = ?, categories_json = ?,
      status = ?, visibility = ?, circle_id = ?, scheduled_at = ?, published_at = ?,
      moderation_status = ?, metrics_json = ?, monetization_json = ?, collaborations_json = ?,
      version = ?, parent_id = ?, metadata_json = ?, updated_at = ?
    WHERE id = ?
  `).bind(
    updated.type,
    updated.title || null,
    updated.body || null,
    JSON.stringify(updated.media),
    JSON.stringify(updated.tags),
    JSON.stringify(updated.categories),
    updated.status,
    updated.visibility,
    updated.circleId || null,
    updated.scheduledAt || null,
    updated.publishedAt || null,
    updated.moderationStatus,
    JSON.stringify(updated.metrics),
    JSON.stringify(updated.monetization || null),
    JSON.stringify(updated.collaborations),
    updated.version,
    updated.parentId || null,
    JSON.stringify(updated.metadata),
    now,
    contentId
  ).run();
  
  contentCache.set(contentId, updated);
  
  // Re-moderate if status changed
  if (data.status && data.status !== "draft") {
    setImmediate(() => moderateContent(contentId));
  }
  
  return updated;
}

export async function deleteContent(contentId: string, authorId: string): Promise<boolean> {
  const db = getDB();
  
  const existing = await getContent(contentId);
  if (!existing) return false;
  if (existing.authorId !== authorId) return false;
  
  await db.prepare("UPDATE content_items SET status = 'removed', updated_at = ? WHERE id = ?")
    .bind(nowIso(), contentId).run();
  
  contentCache.delete(contentId);
  return true;
}

export async function listContent(filters: {
  authorId?: string;
  type?: ContentType;
  status?: ContentStatus;
  visibility?: ContentItem["visibility"];
  category?: string;
  tag?: string;
  circleId?: string;
  limit?: number;
  offset?: number;
  sortBy?: "created" | "updated" | "engagement" | "viral";
  sortOrder?: "asc" | "desc";
}): Promise<{ items: ContentItem[]; total: number }> {
  const db = getDB();
  
  let where = "WHERE 1=1";
  const params: unknown[] = [];
  
  if (filters.authorId) {
    where += " AND author_id = ?";
    params.push(filters.authorId);
  }
  if (filters.type) {
    where += " AND type = ?";
    params.push(filters.type);
  }
  if (filters.status) {
    where += " AND status = ?";
    params.push(filters.status);
  }
  if (filters.visibility) {
    where += " AND visibility = ?";
    params.push(filters.visibility);
  }
  if (filters.category) {
    where += " AND JSON_EXTRACT(categories_json, '$') LIKE ?";
    params.push(`%${filters.category}%`);
  }
  if (filters.tag) {
    where += " AND JSON_EXTRACT(tags_json, '$') LIKE ?";
    params.push(`%${filters.tag}%`);
  }
  if (filters.circleId) {
    where += " AND circle_id = ?";
    params.push(filters.circleId);
  }
  
  const countRow = await db.prepare(`SELECT COUNT(*) as c FROM content_items ${where}`)
    .bind(...params).first();
  const total = countRow?.c || 0;
  
  const sortBy = filters.sortBy || "created";
  const sortOrder = String(filters.sortOrder || "desc").toLowerCase() === "asc" ? "ASC" : "DESC";
  const sortColumn = sortBy === "created" ? "created_at" : 
                     sortBy === "updated" ? "updated_at" :
                     sortBy === "engagement" ? "json_extract(metrics_json, '$.likes') + json_extract(metrics_json, '$.comments') + json_extract(metrics_json, '$.shares')" :
                     "json_extract(metrics_json, '$.viral_score')";
  
  const limit = Math.min(100, Math.max(1, filters.limit || 20));
  const offset = Math.max(0, filters.offset || 0);
  
  const rows = await db.prepare(`
    SELECT * FROM content_items ${where}
    ORDER BY ${sortColumn} ${sortOrder}
    LIMIT ? OFFSET ?
  `).bind(...params, limit, offset).all();
  
  const items = (rows.results || []).map(mapContentRow);
  return { items, total };
}

function mapContentRow(row: any): ContentItem {
  return {
    id: row.id,
    authorId: row.author_id,
    type: row.type,
    title: row.title,
    body: row.body,
    media: JSON.parse(row.media_json || "[]"),
    tags: JSON.parse(row.tags_json || "[]"),
    categories: JSON.parse(row.categories_json || "[]"),
    status: row.status,
    visibility: row.visibility,
    circleId: row.circle_id,
    scheduledAt: row.scheduled_at,
    publishedAt: row.published_at,
    moderationStatus: row.moderation_status,
    moderationDetails: row.moderation_details_json ? JSON.parse(row.moderation_details_json) : undefined,
    metrics: JSON.parse(row.metrics_json || "{}"),
    monetization: row.monetization_json ? JSON.parse(row.monetization_json) : undefined,
    collaborations: JSON.parse(row.collaborations_json || "[]"),
    version: row.version,
    parentId: row.parent_id,
    metadata: JSON.parse(row.metadata_json || "{}"),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ============================================================
// AI Content Moderation
// ============================================================

export async function moderateContent(contentId: string): Promise<ModerationDetails> {
  const content = await getContent(contentId);
  if (!content) throw new Error("Content not found");
  
  const db = getDB();
  const labels: ModerationLabel[] = [];
  const actions: ModerationAction[] = [];
  let maxSeverity: ModerationLabel["severity"] = "low";
  let overallConfidence = 0;
  
  // Text moderation
  if (content.body) {
    const textLabels = await moderateText(content.body);
    labels.push(...textLabels);
  }
  
  if (content.title) {
    const titleLabels = await moderateText(content.title);
    labels.push(...titleLabels);
  }
  
  // Media moderation
  for (const media of content.media) {
    if (media.type === "image") {
      const imageLabels = await moderateImage(media.url);
      labels.push(...imageLabels);
    } else if (media.type === "video") {
      const videoLabels = await moderateVideo(media.url);
      labels.push(...videoLabels);
    } else if (media.type === "audio") {
      const audioLabels = await moderateAudio(media.url);
      labels.push(...audioLabels);
    }
  }
  
  // Determine overall severity and actions
  for (const label of labels) {
    if (severityOrder(label.severity) > severityOrder(maxSeverity)) {
      maxSeverity = label.severity;
    }
    overallConfidence = Math.max(overallConfidence, label.confidence);
  }
  
  // Determine actions based on severity and labels
  if (maxSeverity === "critical") {
    actions.push("reject", "escalate");
  } else if (maxSeverity === "high") {
    actions.push("reject");
    if (labels.some(l => l.category === "sexual" || l.category === "violence")) {
      actions.push("blur_media");
    }
  } else if (maxSeverity === "medium") {
    actions.push("shadow_ban", "add_warning");
  } else {
    actions.push("auto_approve");
  }
  
  // Check for specific categories requiring specific actions
  if (labels.some(l => l.category === "child_safety")) {
    actions.push("escalate", "reject");
  }
  if (labels.some(l => l.category === "copyright")) {
    actions.push("escalate");
  }
  if (labels.some(l => l.category === "spam" || l.category === "scam")) {
    actions.push("shadow_ban");
  }
  
  const moderationStatus = actions.includes("reject") ? "rejected" : 
                           actions.includes("escalate") ? "escalated" :
                           actions.includes("shadow_ban") ? "flagged" : "approved";
  
  const details: ModerationDetails = {
    reviewedBy: "ai",
    reviewedAt: nowIso(),
    confidence: overallConfidence,
    labels,
    actions: [...new Set(actions)],
    reason: labels.length > 0 ? labels[0].category : undefined,
  };
  
  // Update content
  await db.prepare(`
    UPDATE content_items SET
      moderation_status = ?,
      moderation_details_json = ?,
      status = CASE 
        WHEN ? = 'rejected' THEN 'rejected'
        WHEN ? = 'escalated' THEN 'pending_review'
        WHEN ? = 'flagged' THEN 'flagged'
        ELSE status
      END,
      updated_at = ?
    WHERE id = ?
  `).bind(
    moderationStatus,
    JSON.stringify(details),
    moderationStatus,
    moderationStatus,
    moderationStatus,
    nowIso(),
    contentId
  ).run();
  
  contentCache.delete(contentId);
  
  // Log moderation action
  await db.prepare(`
    INSERT INTO moderation_logs (
      id, content_id, action, labels_json, confidence, reviewer, timestamp
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(
    `mod_${crypto.randomUUID()}`,
    contentId,
    actions.join(","),
    JSON.stringify(labels),
    overallConfidence,
    "ai",
    nowIso()
  ).run();
  
  // Notify author if rejected/flagged
  if (["rejected", "flagged", "escalated"].includes(moderationStatus)) {
    await notifyAuthor(content.authorId, contentId, moderationStatus, details);
  }
  
  return details;
}

function severityOrder(severity: ModerationLabel["severity"]): number {
  const order = { low: 1, medium: 2, high: 3, critical: 4 };
  return order[severity];
}

async function moderateText(text: string): Promise<ModerationLabel[]> {
  // In production, integrate with Perspective API, Azure Content Moderator, or custom model
  // This is a simplified simulation
  const labels: ModerationLabel[] = [];
  const lowerText = text.toLowerCase();
  
  // Simple keyword-based detection (replace with ML model)
  const patterns: Record<string, { category: ModerationLabel["category"]; severity: ModerationLabel["severity"]; keywords: string[] }> = {
    hate_speech: { 
      category: "hate_speech", 
      severity: "high", 
      keywords: ["hate", "racist", "nazi", "supremacist"] 
    },
    harassment: { 
      category: "harassment", 
      severity: "medium", 
      keywords: ["harass", "stalk", "threaten", "bully"] 
    },
    sexual: { 
      category: "sexual", 
      severity: "medium", 
      keywords: ["explicit sexual content"] 
    },
    violence: { 
      category: "violence", 
      severity: "high", 
      keywords: ["kill", "murder", "assault", "bomb", "weapon"] 
    },
    self_harm: { 
      category: "self_harm", 
      severity: "critical", 
      keywords: ["suicide", "kill myself", "self harm", "cut myself"] 
    },
    spam: { 
      category: "spam", 
      severity: "low", 
      keywords: ["buy now", "click here", "free money", "crypto scam"] 
    },
    scam: { 
      category: "scam", 
      severity: "high", 
      keywords: ["investment opportunity", "guaranteed returns", "send money"] 
    },
    misinformation: { 
      category: "misinformation", 
      severity: "medium", 
      keywords: ["fake news", "conspiracy", "hoax"] 
    },
    drugs: { 
      category: "drugs", 
      severity: "medium", 
      keywords: ["buy drugs", "cocaine", "heroin", "meth"] 
    },
    weapons: { 
      category: "weapons", 
      severity: "high", 
      keywords: ["buy gun", "weapon sale", "explosives"] 
    },
  };
  
  // Deterministic confidence: severity base plus a small bump per extra
  // keyword hit. (Previously Math.random(), so identical text moderated
  // differently on every run and stored confidences were meaningless.)
  const severityBase: Record<ModerationLabel["severity"], number> = {
    critical: 0.9, high: 0.8, medium: 0.65, low: 0.5,
  };
  for (const [key, pattern] of Object.entries(patterns)) {
    const hits = pattern.keywords.filter((keyword) => lowerText.includes(keyword.toLowerCase())).length;
    if (hits > 0) {
      labels.push({
        category: pattern.category,
        confidence: Math.min(0.95, severityBase[pattern.severity] + (hits - 1) * 0.05),
        severity: pattern.severity,
        source: "ai_text",
      });
    }
  }
  
  // PII detection
  if (/\b\d{3}-\d{2}-\d{4}\b/.test(text) || /\b\d{4}\s\d{4}\s\d{4}\s\d{4}\b/.test(text)) {
    labels.push({
      category: "pii",
      confidence: 0.9,
      severity: "high",
      source: "ai_text",
    });
  }
  
  return labels;
}

async function moderateImage(url: string): Promise<ModerationLabel[]> {
  // No vision-moderation provider is integrated in this codebase. This
  // previously rolled Math.random() dice that labelled ~5% of innocent
  // images "sexual" and ~2% "child_safety" (auto-reject + escalate). Until a
  // real vision API is wired in, media gets no automated label and relies on
  // text moderation, user reports, and the human review queue.
  void url;
  return [];
}

async function moderateVideo(url: string): Promise<ModerationLabel[]> {
  // See moderateImage: no video-intelligence provider is integrated, so no
  // automated labels are claimed instead of random ones.
  void url;
  return [];
}

async function moderateAudio(url: string): Promise<ModerationLabel[]> {
  // See moderateImage: no speech-to-text/audio provider is integrated, so no
  // automated labels are claimed instead of random ones.
  void url;
  return [];
}

async function notifyAuthor(
  authorId: string,
  contentId: string,
  status: string,
  details: ModerationDetails
): Promise<void> {
  const db = getDB();
  
  const messages: Record<string, string> = {
    rejected: "Your content was removed for violating community guidelines.",
    flagged: "Your content has been flagged for review.",
    escalated: "Your content has been escalated for manual review.",
  };
  
  // Canonical notifications table requires uid + category (CHECK) + kind
  // NOT NULL (0064); the previous insert omitted all three and always threw.
  await db.prepare(`
    INSERT INTO notifications (id, uid, user_id, category, kind, type, title, body, data_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    `notif_${crypto.randomUUID()}`,
    authorId,
    authorId,
    "system",
    "content_moderation",
    "content_moderation",
    "Content Moderation Update",
    messages[status] || "Your content was reviewed.",
    JSON.stringify({ contentId, status, labels: details.labels.map(l => l.category) }),
    nowIso()
  ).run();
}

// ============================================================
// Content Feed & Ranking
// ============================================================

export async function getPersonalizedFeed(
  userId: string,
  options: {
    limit?: number;
    offset?: number;
    contentTypes?: ContentType[];
    excludeIds?: string[];
    includeCircles?: string[];
  } = {}
): Promise<ContentFeedItem[]> {
  const cacheKey = `feed:${userId}:${JSON.stringify(options)}`;
  if (feedCache.has(cacheKey)) {
    return feedCache.get(cacheKey)!;
  }
  
  const db = getDB();
  
  // Get user's follow graph
  const following = await db.prepare(`
    SELECT target_uid FROM follows WHERE follower_uid = ? AND status = 'accepted'
  `).bind(userId).all<{ target_uid: string }>();
  const followingIds = new Set((following.results || []).map(f => f.target_uid));
  
  // Get user's circles
  const circles = await db.prepare(`
    SELECT circle_id FROM circle_members WHERE user_id = ? AND status = 'active'
  `).bind(userId).all<{ circle_id: string }>();
  const circleIds = new Set((circles.results || []).map(c => c.circle_id));
  
  // Get blocked users
  const blocked = await db.prepare(`
    SELECT blocked_uid FROM blocks WHERE blocker_uid = ?
  `).bind(userId).all<{ blocked_uid: string }>();
  const blockedIds = new Set((blocked.results || []).map(b => b.blocked_uid));
  
  // Build query
  let where = `
    WHERE c.status IN ('approved', 'published')
    AND c.visibility IN ('public', 'followers')
    AND c.author_id NOT IN (${blockedIds.size > 0 ? Array.from(blockedIds).map(() => "?").join(",") : "NULL"})
  `;
  const params: unknown[] = [...blockedIds];
  
  if (options.contentTypes && options.contentTypes.length > 0) {
    where += ` AND c.type IN (${options.contentTypes.map(() => "?").join(",")})`;
    params.push(...options.contentTypes);
  }
  
  if (options.excludeIds && options.excludeIds.length > 0) {
    where += ` AND c.id NOT IN (${options.excludeIds.map(() => "?").join(",")})`;
    params.push(...options.excludeIds);
  }
  
  // Circle content
  const circleCondition = options.includeCircles && options.includeCircles.length > 0
    ? options.includeCircles
    : Array.from(circleIds);
  
  if (circleCondition.length > 0) {
    where += ` OR (c.visibility = 'circle' AND c.circle_id IN (${circleCondition.map(() => "?").join(",")}))`;
    params.push(...circleCondition);
  }
  
  // Following users' content (followers visibility)
  if (followingIds.size > 0) {
    where += ` OR (c.visibility = 'followers' AND c.author_id IN (${Array.from(followingIds).map(() => "?").join(",")}))`;
    params.push(...followingIds);
  }
  
  const limit = Math.min(50, Math.max(1, options.limit || 20));
  const offset = Math.max(0, options.offset || 0);
  
  const rows = await db.prepare(`
    SELECT c.*, p.full_name, p.telegram_username, p.photos, p.verified, COALESCE(NULLIF(p.plan_tier, ''), 'free') AS plan_tier
    FROM content_items c
    JOIN profiles p ON p.uid = c.author_id
    ${where}
    ORDER BY 
      (CASE WHEN c.author_id = ? THEN 1000 ELSE 0 END) + -- Own content boost
      (CASE WHEN c.author_id IN (${followingIds.size > 0 ? Array.from(followingIds).map(() => "?").join(",") : "NULL"}) THEN 500 ELSE 0 END) + -- Following boost
      (json_extract(c.metrics_json, '$.viral_score') * 10) +
      (json_extract(c.metrics_json, '$.engagement_rate') * 100) +
      (CASE WHEN datetime(c.published_at) > datetime('now', '-1 hour') THEN 200 ELSE 0 END) + -- Recency
      (CASE WHEN datetime(c.published_at) > datetime('now', '-24 hour') THEN 100 ELSE 0 END)
    DESC
    LIMIT ? OFFSET ?
  `).bind(userId, ...(followingIds.size > 0 ? Array.from(followingIds) : []), limit, offset).all();
  
  const contentIds = (rows.results || []).map((r) => String(r.id)).filter(Boolean);
  const likedSet = new Set<string>();
  const savedSet = new Set<string>();
  if (contentIds.length > 0) {
    const placeholders = contentIds.map(() => "?").join(",");
    const [likeRows, saveRows] = await Promise.all([
      db.prepare(`SELECT content_id FROM content_likes WHERE user_id = ? AND content_id IN (${placeholders})`).bind(userId, ...contentIds).all<{ content_id: string }>().catch(() => ({ results: [] as Array<{ content_id: string }> })),
      db.prepare(`SELECT content_id FROM content_saves WHERE user_id = ? AND content_id IN (${placeholders})`).bind(userId, ...contentIds).all<{ content_id: string }>().catch(() => ({ results: [] as Array<{ content_id: string }> })),
    ]);
    for (const r of likeRows.results || []) likedSet.add(String(r.content_id));
    for (const r of saveRows.results || []) savedSet.add(String(r.content_id));
  }

  const safePhotos = (raw: unknown): string[] => {
    if (typeof raw !== "string" || !raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  };

  const items: ContentFeedItem[] = (rows.results || []).map(row => {
    const content = mapContentRow(row);
    const photos = safePhotos(row.photos);
    const author: ContentAuthor = {
      uid: row.author_id,
      fullName: row.full_name,
      username: row.telegram_username || row.author_id,
      photoUrl: photos[0],
      verified: row.verified === "verified",
      premiumTier: row.plan_tier || "free",
      followerCount: 0,
      isFollowing: followingIds.has(row.author_id),
    };
    
    return {
      ...content,
      author,
      isLiked: likedSet.has(String(row.id)),
      isSaved: savedSet.has(String(row.id)),
      isFollowing: author.isFollowing,
      mutualConnections: 0,
      rankScore: 0,
    };
  });
  
  feedCache.set(cacheKey, items);
  return items;
}

export async function getTrendingContent(
  options: {
    timeWindow?: "1h" | "24h" | "7d" | "30d";
    category?: string;
    contentType?: ContentType;
    limit?: number;
  } = {}
): Promise<ContentFeedItem[]> {
  const db = getDB();
  
  let timeFilter = "24 hours";
  switch (options.timeWindow) {
    case "1h": timeFilter = "1 hour"; break;
    case "7d": timeFilter = "7 days"; break;
    case "30d": timeFilter = "30 days"; break;
  }
  
  let where = `
    WHERE c.status = 'approved'
    AND c.visibility = 'public'
    AND datetime(c.published_at) >= datetime('now', '-${timeFilter}')
  `;
  const params: unknown[] = [];
  
  if (options.category) {
    where += ` AND JSON_EXTRACT(c.categories_json, '$') LIKE ?`;
    params.push(`%${options.category}%`);
  }
  if (options.contentType) {
    where += ` AND c.type = ?`;
    params.push(options.contentType);
  }
  
  const limit = Math.min(50, Math.max(1, options.limit || 20));
  
  const rows = await db.prepare(`
    SELECT c.*, p.full_name, p.telegram_username, p.photos, p.verified, COALESCE(NULLIF(p.plan_tier, ''), 'free') AS plan_tier
    FROM content_items c
    JOIN profiles p ON p.uid = c.author_id
    ${where}
    ORDER BY 
      (json_extract(c.metrics_json, '$.views') * 0.1) +
      (json_extract(c.metrics_json, '$.likes') * 2) +
      (json_extract(c.metrics_json, '$.comments') * 3) +
      (json_extract(c.metrics_json, '$.shares') * 5) +
      (json_extract(c.metrics_json, '$.viral_score') * 10)
    DESC
    LIMIT ?
  `).bind(...params, limit).all();
  
  return (rows.results || []).map(row => {
    const content = mapContentRow(row);
    let photos: string[] = [];
    try {
      const parsed = JSON.parse(row.photos || "[]");
      if (Array.isArray(parsed)) photos = parsed.filter((x): x is string => typeof x === "string");
    } catch { /* ignore malformed photos JSON */ }
    return {
      ...content,
      author: {
        uid: row.author_id,
        fullName: row.full_name,
        username: row.telegram_username || row.author_id,
        photoUrl: photos[0],
        verified: row.verified === "verified",
        premiumTier: row.plan_tier || "free",
        followerCount: 0,
        isFollowing: false,
      },
      isLiked: false,
      isSaved: false,
      isFollowing: false,
      mutualConnections: 0,
      rankScore: 0,
    };
  });
}

// ============================================================
// Engagement (Likes, Comments, Shares, Saves)
// ============================================================

export async function toggleLike(contentId: string, userId: string): Promise<{ liked: boolean; count: number }> {
  const db = getDB();
  
  const existing = await db.prepare(
    "SELECT 1 FROM content_likes WHERE content_id = ? AND user_id = ?"
  ).bind(contentId, userId).first();
  
  if (existing) {
    await db.prepare("DELETE FROM content_likes WHERE content_id = ? AND user_id = ?")
      .bind(contentId, userId).run();
    await db.prepare(`
      UPDATE content_items SET 
        metrics_json = json_set(COALESCE(metrics_json, '{}'), '$.likes', MAX(0, COALESCE(CAST(json_extract(COALESCE(metrics_json, '{}'), '$.likes') AS INTEGER), 0) - 1)),
        updated_at = ?
      WHERE id = ?
    `).bind(nowIso(), contentId).run();
    contentCache.delete(contentId);
    const countRow = await db.prepare("SELECT COALESCE(CAST(json_extract(COALESCE(metrics_json, '{}'), '$.likes') AS INTEGER), 0) AS likes FROM content_items WHERE id = ?").bind(contentId).first<{ likes: number }>();
    return { liked: false, count: Number(countRow?.likes ?? 0) };
  } else {
    await db.prepare(`
      INSERT INTO content_likes (id, content_id, user_id, created_at)
      VALUES (?, ?, ?, ?)
    `).bind(`like_${crypto.randomUUID()}`, contentId, userId, nowIso()).run();
    await db.prepare(`
      UPDATE content_items SET 
        metrics_json = json_set(COALESCE(metrics_json, '{}'), '$.likes', COALESCE(CAST(json_extract(COALESCE(metrics_json, '{}'), '$.likes') AS INTEGER), 0) + 1),
        updated_at = ?
      WHERE id = ?
    `).bind(nowIso(), contentId).run();
    contentCache.delete(contentId);
    const countRow = await db.prepare("SELECT COALESCE(CAST(json_extract(COALESCE(metrics_json, '{}'), '$.likes') AS INTEGER), 0) AS likes FROM content_items WHERE id = ?").bind(contentId).first<{ likes: number }>();
    return { liked: true, count: Number(countRow?.likes ?? 0) };
  }
}

export async function addComment(
  contentId: string,
  authorId: string,
  body: string,
  parentId?: string,
  media: ContentMedia[] = []
): Promise<Comment> {
  const db = getDB();
  
  const id = `comment_${crypto.randomUUID()}`;
  const now = nowIso();
  
  const comment: Comment = {
    id,
    contentId,
    authorId,
    parentId,
    body,
    media,
    status: "visible",
    metrics: { likes: 0, replies: 0, reports: 0 },
    moderationStatus: "pending",
    createdAt: now,
    updatedAt: now,
  };
  
  await db.prepare(`
    INSERT INTO content_comments (
      id, content_id, author_id, parent_id, body, media_json,
      status, metrics_json, moderation_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    contentId,
    authorId,
    parentId || null,
    body,
    JSON.stringify(media),
    comment.status,
    JSON.stringify(comment.metrics),
    comment.moderationStatus,
    now,
    now
  ).run();
  
  // Update content metrics
  await db.prepare(`
    UPDATE content_items SET 
      metrics_json = json_set(metrics_json, '$.comments', json_extract(metrics_json, '$.comments') + 1),
      updated_at = ?
    WHERE id = ?
  `).bind(nowIso(), contentId).run();
  contentCache.delete(contentId);
  
  // Moderate comment
  setImmediate(() => moderateComment(id));
  
  return comment;
}

async function moderateComment(commentId: string): Promise<void> {
  const db = getDB();
  const row = await db.prepare("SELECT * FROM content_comments WHERE id = ?").bind(commentId).first();
  if (!row) return;
  
  const labels = await moderateText(row.body);
  const maxSeverity = labels.reduce((max, l) => 
    severityOrder(l.severity) > severityOrder(max) ? l.severity : max, "low" as ModerationLabel["severity"]);
  
  let status: Comment["moderationStatus"] = "approved";
  if (maxSeverity === "critical" || maxSeverity === "high") status = "rejected";
  else if (maxSeverity === "medium") status = "flagged";
  
  await db.prepare(`
    UPDATE content_comments SET moderation_status = ?, updated_at = ? WHERE id = ?
  `).bind(status, nowIso(), commentId).run();
}

export async function getComments(
  contentId: string,
  options: { limit?: number; offset?: number; parentId?: string } = {}
): Promise<Comment[]> {
  const db = getDB();
  
  let where = "WHERE content_id = ? AND status = 'visible' AND moderation_status = 'approved'";
  const params: unknown[] = [contentId];
  
  if (options.parentId) {
    where += " AND parent_id = ?";
    params.push(options.parentId);
  } else {
    where += " AND parent_id IS NULL";
  }
  
  const limit = Math.min(100, Math.max(1, options.limit || 20));
  const offset = Math.max(0, options.offset || 0);
  
  const rows = await db.prepare(`
    SELECT * FROM content_comments ${where}
    ORDER BY created_at DESC
    LIMIT ? OFFSET ?
  `).bind(...params, limit, offset).all();
  
  return (rows.results || []).map(mapCommentRow);
}

function mapCommentRow(row: any): Comment {
  return {
    id: row.id,
    contentId: row.content_id,
    authorId: row.author_id,
    parentId: row.parent_id,
    body: row.body,
    media: JSON.parse(row.media_json || "[]"),
    status: row.status,
    metrics: JSON.parse(row.metrics_json || "{}"),
    moderationStatus: row.moderation_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function toggleSave(contentId: string, userId: string): Promise<{ saved: boolean }> {
  const db = getDB();
  
  const existing = await db.prepare(
    "SELECT 1 FROM content_saves WHERE content_id = ? AND user_id = ?"
  ).bind(contentId, userId).first();
  
  if (existing) {
    await db.prepare("DELETE FROM content_saves WHERE content_id = ? AND user_id = ?")
      .bind(contentId, userId).run();
    await db.prepare(`
      UPDATE content_items SET 
        metrics_json = json_set(metrics_json, '$.saves', json_extract(metrics_json, '$.saves') - 1),
        updated_at = ?
      WHERE id = ?
    `).bind(nowIso(), contentId).run();
    contentCache.delete(contentId);
    return { saved: false };
  } else {
    await db.prepare(`
      INSERT INTO content_saves (id, content_id, user_id, created_at)
      VALUES (?, ?, ?, ?)
    `).bind(`save_${crypto.randomUUID()}`, contentId, userId, nowIso()).run();
    await db.prepare(`
      UPDATE content_items SET 
        metrics_json = json_set(metrics_json, '$.saves', json_extract(metrics_json, '$.saves') + 1),
        updated_at = ?
      WHERE id = ?
    `).bind(nowIso(), contentId).run();
    contentCache.delete(contentId);
    return { saved: true };
  }
}

export async function shareContent(contentId: string, userId: string, platform: string): Promise<void> {
  const db = getDB();
  
  await db.prepare(`
    INSERT INTO content_shares (id, content_id, user_id, platform, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).bind(`share_${crypto.randomUUID()}`, contentId, userId, platform, nowIso()).run();
  
  await db.prepare(`
    UPDATE content_items SET 
      metrics_json = json_set(metrics_json, '$.shares', json_extract(metrics_json, '$.shares') + 1),
      updated_at = ?
    WHERE id = ?
  `).bind(nowIso(), contentId).run();
  contentCache.delete(contentId);
}

export async function reportContent(
  contentId: string,
  reporterId: string,
  reason: ContentReport["reason"],
  description?: string
): Promise<ContentReport> {
  const db = getDB();
  
  const id = `report_${crypto.randomUUID()}`;
  const now = nowIso();
  
  const report: ContentReport = {
    id,
    contentId,
    reporterId,
    reason,
    description,
    status: "pending",
    createdAt: now,
  };
  
  await db.prepare(`
    INSERT INTO content_reports (
      id, content_id, reporter_id, reason, description, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(id, contentId, reporterId, reason, description || null, report.status, now).run();
  
  // Update content metrics
  await db.prepare(`
    UPDATE content_items SET 
      metrics_json = json_set(metrics_json, '$.reports', json_extract(metrics_json, '$.reports') + 1),
      updated_at = ?
    WHERE id = ?
  `).bind(nowIso(), contentId).run();
  contentCache.delete(contentId);
  
  // Auto-escalate if multiple reports
  const reportCount = await db.prepare(
    "SELECT COUNT(*) as c FROM content_reports WHERE content_id = ? AND status = 'pending'"
  ).bind(contentId).first();
  
  if ((reportCount?.c || 0) >= 3) {
    await db.prepare(`
      UPDATE content_items SET 
        moderation_status = 'flagged',
        status = 'flagged',
        updated_at = ?
      WHERE id = ?
    `).bind(nowIso(), contentId).run();
    contentCache.delete(contentId);
  }
  
  return report;
}

// ============================================================
// Creator Tools & Monetization
// ============================================================

export async function getCreatorProfile(userId: string): Promise<CreatorProfile | null> {
  if (creatorCache.has(userId)) {
    return creatorCache.get(userId)!;
  }
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM creator_profiles WHERE user_id = ?").bind(userId).first();
  
  if (!row) return null;
  
  const profile: CreatorProfile = {
    userId: row.user_id,
    displayName: row.display_name,
    bio: row.bio,
    categories: JSON.parse(row.categories_json || "[]"),
    socialLinks: JSON.parse(row.social_links_json || "{}"),
    monetizationEnabled: row.monetization_enabled === 1,
    subscriptionTiers: JSON.parse(row.subscription_tiers_json || "[]"),
    totalSubscribers: row.total_subscribers,
    monthlyRevenueCents: row.monthly_revenue_cents,
    totalContentCount: row.total_content_count,
    avgEngagementRate: row.avg_engagement_rate,
    verificationStatus: row.verification_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  
  creatorCache.set(userId, profile);
  return profile;
}

export async function createCreatorProfile(
  userId: string,
  data: Partial<CreatorProfile>
): Promise<CreatorProfile> {
  const db = getDB();
  
  const now = nowIso();
  const profile: CreatorProfile = {
    userId,
    displayName: data.displayName || "",
    bio: data.bio || "",
    categories: data.categories || [],
    socialLinks: data.socialLinks || {},
    monetizationEnabled: false,
    subscriptionTiers: [],
    totalSubscribers: 0,
    monthlyRevenueCents: 0,
    totalContentCount: 0,
    avgEngagementRate: 0,
    verificationStatus: "none",
    createdAt: now,
    updatedAt: now,
  };
  
  await db.prepare(`
    INSERT INTO creator_profiles (
      user_id, display_name, bio, categories_json, social_links_json,
      monetization_enabled, subscription_tiers_json, total_subscribers,
      monthly_revenue_cents, total_content_count, avg_engagement_rate,
      verification_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    userId,
    profile.displayName,
    profile.bio,
    JSON.stringify(profile.categories),
    JSON.stringify(profile.socialLinks),
    profile.monetizationEnabled ? 1 : 0,
    JSON.stringify(profile.subscriptionTiers),
    profile.totalSubscribers,
    profile.monthlyRevenueCents,
    profile.totalContentCount,
    profile.avgEngagementRate,
    profile.verificationStatus,
    now,
    now
  ).run();
  
  creatorCache.set(userId, profile);
  return profile;
}

export async function updateCreatorProfile(
  userId: string,
  data: Partial<CreatorProfile>
): Promise<CreatorProfile | null> {
  const db = getDB();
  
  const existing = await getCreatorProfile(userId);
  if (!existing) return null;
  
  const now = nowIso();
  const updated = { ...existing, ...data, updatedAt: now };
  
  await db.prepare(`
    UPDATE creator_profiles SET
      display_name = ?, bio = ?, categories_json = ?, social_links_json = ?,
      monetization_enabled = ?, subscription_tiers_json = ?, updated_at = ?
    WHERE user_id = ?
  `).bind(
    updated.displayName,
    updated.bio,
    JSON.stringify(updated.categories),
    JSON.stringify(updated.socialLinks),
    updated.monetizationEnabled ? 1 : 0,
    JSON.stringify(updated.subscriptionTiers),
    now,
    userId
  ).run();
  
  creatorCache.set(userId, updated);
  return updated;
}

export async function getCreatorAnalytics(userId: string, timeWindow: "7d" | "30d" | "90d" = "30d"): Promise<{
  overview: { totalViews: number; totalEngagement: number; revenueCents: number; newSubscribers: number };
  contentPerformance: Array<{ contentId: string; title: string; views: number; engagement: number; revenueCents: number }>;
  audienceGrowth: Array<{ date: string; followers: number; subscribers: number }>;
  revenueBreakdown: { tips: number; subscriptions: number; paidContent: number; ads: number };
  topContent: Array<{ contentId: string; title: string; metric: number }>;
}> {
  const db = getDB();
  
  let timeFilter = "30 days";
  if (timeWindow === "7d") timeFilter = "7 days";
  if (timeWindow === "90d") timeFilter = "90 days";
  
  // Overview
  const contentStats = await db.prepare(`
    SELECT 
      SUM(json_extract(metrics_json, '$.views')) as total_views,
      SUM(json_extract(metrics_json, '$.likes') + json_extract(metrics_json, '$.comments') + json_extract(metrics_json, '$.shares')) as total_engagement,
      SUM(json_extract(metrics_json, '$.tips_amount_cents')) as total_tips
    FROM content_items
    WHERE author_id = ? AND datetime(created_at) >= datetime('now', '-${timeFilter}')
  `).bind(userId).first();
  
  const subStats = await db.prepare(`
    SELECT COUNT(*) as new_subs FROM subscriptions 
    WHERE creator_id = ? AND datetime(created_at) >= datetime('now', '-${timeFilter}')
  `).bind(userId).first();
  
  // Content performance
  const contentPerf = await db.prepare(`
    SELECT id, title, 
      json_extract(metrics_json, '$.views') as views,
      json_extract(metrics_json, '$.likes') + json_extract(metrics_json, '$.comments') + json_extract(metrics_json, '$.shares') as engagement,
      json_extract(metrics_json, '$.tips_amount_cents') as revenue
    FROM content_items
    WHERE author_id = ? AND datetime(created_at) >= datetime('now', '-${timeFilter}')
    ORDER BY views DESC
    LIMIT 20
  `).bind(userId).all();
  
  return {
    overview: {
      totalViews: contentStats?.total_views || 0,
      totalEngagement: contentStats?.total_engagement || 0,
      revenueCents: contentStats?.total_tips || 0,
      newSubscribers: subStats?.new_subs || 0,
    },
    contentPerformance: (contentPerf.results || []).map(r => ({
      contentId: r.id,
      title: r.title || "Untitled",
      views: r.views || 0,
      engagement: r.engagement || 0,
      revenueCents: r.revenue || 0,
    })),
    audienceGrowth: [], // Would compute from analytics events
    revenueBreakdown: {
      tips: contentStats?.total_tips || 0,
      subscriptions: 0,
      paidContent: 0,
      ads: 0,
    },
    topContent: (contentPerf.results || []).slice(0, 5).map(r => ({
      contentId: r.id,
      title: r.title || "Untitled",
      metric: r.views || 0,
    })),
  };
}

// ============================================================
// Content Collections
// ============================================================

export async function createCollection(
  authorId: string,
  data: { name: string; description: string; coverImage?: string; isPublic: boolean; tags: string[] }
): Promise<ContentCollection> {
  const db = getDB();
  
  const id = `collection_${crypto.randomUUID()}`;
  const now = nowIso();
  
  const collection: ContentCollection = {
    id,
    name: data.name,
    description: data.description,
    coverImage: data.coverImage,
    authorId,
    contentIds: [],
    isPublic: data.isPublic,
    tags: data.tags,
    followerCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  
  await db.prepare(`
    INSERT INTO content_collections (
      id, name, description, cover_image, author_id, content_ids_json,
      is_public, tags_json, follower_count, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    collection.name,
    collection.description,
    collection.coverImage || null,
    collection.authorId,
    JSON.stringify(collection.contentIds),
    collection.isPublic ? 1 : 0,
    JSON.stringify(collection.tags),
    collection.followerCount,
    now,
    now
  ).run();
  
  return collection;
}

export async function addToCollection(collectionId: string, contentId: string, userId: string): Promise<boolean> {
  const db = getDB();
  
  const row = await db.prepare("SELECT * FROM content_collections WHERE id = ? AND author_id = ?")
    .bind(collectionId, userId).first();
  if (!row) return false;
  
  const contentIds = JSON.parse(row.content_ids_json || "[]");
  if (!contentIds.includes(contentId)) {
    contentIds.push(contentId);
    await db.prepare(`
      UPDATE content_collections SET content_ids_json = ?, updated_at = ? WHERE id = ?
    `).bind(JSON.stringify(contentIds), nowIso(), collectionId).run();
  }
  
  return true;
}

// ============================================================
// Route Registration
// ============================================================

export function registerContentPlatformRoutes(app: any): void {
  // Content CRUD
  app.post("/api/content", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const content = await createContent(auth.uid, body);
    return json({ content }, 201);
  });
  
  // Feed and trending must be registered before the generic `:id` route: Hono
  // matches the first pattern that fits, so `/api/content/:id` would swallow
  // both and they could never be reached.
  app.get("/api/content/feed", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const feed = await getPersonalizedFeed(auth.uid, {
      limit: Number(c.req.query("limit") || 20),
      offset: Number(c.req.query("offset") || 0),
      contentTypes: c.req.query("types")?.split(",") as ContentType[],
      excludeIds: c.req.query("exclude")?.split(","),
      includeCircles: c.req.query("circles")?.split(","),
    });
    return json({ items: feed });
  });
  
  app.get("/api/content/trending", async (c: AppContext) => {
    const trending = await getTrendingContent({
      timeWindow: c.req.query("window") as "1h" | "24h" | "7d" | "30d",
      category: c.req.query("category"),
      contentType: c.req.query("type") as ContentType,
      limit: Number(c.req.query("limit") || 20),
    });
    return json({ items: trending });
  });
  
  app.get("/api/content/:id", async (c: AppContext) => {
    const content = await getContent(c.req.param("id"));
    if (!content) return err("Content not found", 404);
    
    // Increment view count
    const db = getDB();
    await db.prepare(`
      UPDATE content_items SET 
        metrics_json = json_set(metrics_json, '$.views', json_extract(metrics_json, '$.views') + 1),
        updated_at = ?
      WHERE id = ?
    `).bind(nowIso(), content.id).run();
    
    return json({ content });
  });
  
  app.patch("/api/content/:id", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const content = await updateContent(c.req.param("id"), auth.uid, body);
    if (!content) return err("Content not found or unauthorized", 404);
    return json({ content });
  });
  
  app.delete("/api/content/:id", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const success = await deleteContent(c.req.param("id"), auth.uid);
    if (!success) return err("Content not found or unauthorized", 404);
    return json({ success: true });
  });
  
  app.get("/api/content", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const filters = {
      authorId: c.req.query("author_id"),
      type: c.req.query("type") as ContentType,
      status: c.req.query("status") as ContentStatus,
      visibility: c.req.query("visibility") as ContentItem["visibility"],
      category: c.req.query("category"),
      tag: c.req.query("tag"),
      circleId: c.req.query("circle_id"),
      limit: Number(c.req.query("limit") || 20),
      offset: Number(c.req.query("offset") || 0),
      sortBy: c.req.query("sort_by") as "created" | "updated" | "engagement" | "viral",
      sortOrder: c.req.query("sort_order") as "asc" | "desc",
    };
    
    const result = await listContent(filters);
    return json(result);
  });
  
  // Engagement
  app.post("/api/content/:id/like", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const result = await toggleLike(c.req.param("id"), auth.uid);
    return json(result);
  });
  
  app.post("/api/content/:id/comments", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const { body, parent_id, media } = await c.req.json();
    if (!body) return err("Comment body required", 400);
    
    const comment = await addComment(c.req.param("id"), auth.uid, body, parent_id, media || []);
    return json({ comment }, 201);
  });
  
  app.get("/api/content/:id/comments", async (c: AppContext) => {
    const comments = await getComments(c.req.param("id"), {
      limit: Number(c.req.query("limit") || 20),
      offset: Number(c.req.query("offset") || 0),
      parentId: c.req.query("parent_id"),
    });
    return json({ comments });
  });
  
  app.post("/api/content/:id/save", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const result = await toggleSave(c.req.param("id"), auth.uid);
    return json(result);
  });
  
  app.post("/api/content/:id/share", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const { platform } = await c.req.json();
    await shareContent(c.req.param("id"), auth.uid, platform || "native");
    return json({ success: true });
  });
  
  app.post("/api/content/:id/report", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const { reason, description } = await c.req.json();
    const report = await reportContent(c.req.param("id"), auth.uid, reason, description);
    return json({ report }, 201);
  });
  
  // Creator
  app.get("/api/creator/profile", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    let profile = await getCreatorProfile(auth.uid);
    if (!profile) {
      profile = await createCreatorProfile(auth.uid, {});
    }
    return json({ profile });
  });
  
  app.post("/api/creator/profile", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    let profile = await getCreatorProfile(auth.uid);
    if (!profile) {
      profile = await createCreatorProfile(auth.uid, {});
    }
    
    const body = await c.req.json();
    const updated = await updateCreatorProfile(auth.uid, body);
    return json({ profile: updated });
  });
  
  app.get("/api/creator/analytics", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const analytics = await getCreatorAnalytics(auth.uid, c.req.query("window") as "7d" | "30d" | "90d");
    return json({ analytics });
  });
  
  // Collections
  app.post("/api/collections", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const collection = await createCollection(auth.uid, body);
    return json({ collection }, 201);
  });
  
  app.post("/api/collections/:id/content", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const { content_id } = await c.req.json();
    const success = await addToCollection(c.req.param("id"), content_id, auth.uid);
    if (!success) return err("Collection not found or unauthorized", 404);
    return json({ success: true });
  });
}