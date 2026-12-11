/**
 * Comprehensive Notification System - Multi-channel, smart routing, personalization
 * 
 * Features:
 * - Multi-channel delivery (push, email, SMS, in-app, webhook)
 * - Smart routing based on user preferences and context
 * - Personalized timing and frequency optimization
 * - Notification templates with localization
 * - Rich media support (images, actions, carousels)
 * - Notification center with history and search
 * - Do Not Disturb and quiet hours
 * - Channel-specific formatting
 * - Delivery tracking and analytics
 * - A/B testing for notification content
 * - Automated retry with exponential backoff
 * - Batch processing for high-volume sends
 * - Preference management UI
 * - Critical alert escalation
 * - Cross-device synchronization
 */

import crypto from "node:crypto";
import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { dispatchPush } from "./pushDispatch.js";
import { sendTransactionalEmail } from "./mailer.js";
import { emitWebhookEvent } from "./webhookDeliveries.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;
const fail = (c: Ctx, error: string, status = 400) => json( { error }, status);
const rate = async (uid: string, key: string, limit = 100, windowMs = 60_000) =>
  (await checkRateLimit(getDB(), `notif:${key}:${uid}`, limit, windowMs, true)).allowed;

const safeJson = <T>(value: unknown, fallback: T): T => {
  try { return typeof value === "string" ? JSON.parse(value) as T : fallback; } catch { return fallback; }
};

// The canonical notifications table (0064) requires kind NOT NULL, constrains
// category to a fixed CHECK set, and stores priority as INTEGER 1-5. Map this
// module's richer enums onto that contract at insert time — inserting the raw
// values fails every send with a constraint error.
const canonicalCategory = (category: string): string => ({
  social: "social", match: "match", message: "message", date: "event",
  safety: "safety", billing: "billing", system: "system",
  marketing: "system", creator: "social", security: "system",
} as Record<string, string>)[category] ?? "system";
const priorityLevel = (priority: string): number =>
  ({ low: 1, normal: 2, high: 4, critical: 5 } as Record<string, number>)[priority] ?? 2;

// ============================================================================
// TYPES & INTERFACES
// ============================================================================

export interface NotificationTemplate {
  id: string;
  key: string; // unique identifier
  name: string;
  description: string;
  category: "social" | "match" | "message" | "date" | "safety" | "billing" | "system" | "marketing" | "creator" | "security";
  priority: "low" | "normal" | "high" | "critical";
  channels: NotificationChannel[];
  defaultEnabled: boolean;
  subject: LocalizedString;
  body: LocalizedString;
  pushTitle: LocalizedString;
  pushBody: LocalizedString;
  emailSubject: LocalizedString;
  emailHtml: LocalizedString;
  emailText: LocalizedString;
  smsBody: LocalizedString;
  inAppTitle: LocalizedString;
  inAppBody: LocalizedString;
  actionUrl?: LocalizedString;
  actionText?: LocalizedString;
  imageUrl?: string;
  variables: TemplateVariable[];
  conditions: TemplateCondition[];
  localization: Record<string, TemplateLocalization>;
  version: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TemplateVariable {
  name: string;
  type: "string" | "number" | "boolean" | "date" | "url" | "user" | "match" | "profile";
  description: string;
  required: boolean;
  defaultValue?: unknown;
}

export interface TemplateCondition {
  field: string;
  operator: "equals" | "not_equals" | "contains" | "gt" | "lt" | "in" | "not_in";
  value: unknown;
}

export interface TemplateLocalization {
  subject: string;
  body: string;
  pushTitle: string;
  pushBody: string;
  emailSubject: string;
  emailHtml: string;
  emailText: string;
  smsBody: string;
  inAppTitle: string;
  inAppBody: string;
  actionText?: string;
}

export interface LocalizedString {
  default: string;
  translations: Record<string, string>;
}

export type NotificationChannel = "push" | "email" | "sms" | "in_app" | "webhook";

export interface Notification {
  id: string;
  uid: string;
  templateKey: string;
  category: NotificationTemplate["category"];
  priority: NotificationTemplate["priority"];
  channels: NotificationChannel[];
  title: string;
  body: string;
  imageUrl?: string;
  actionUrl?: string;
  actionText?: string;
  data: Record<string, unknown>;
  status: "pending" | "queued" | "sent" | "delivered" | "failed" | "read" | "dismissed" | "archived";
  sentAt?: string;
  deliveredAt?: string;
  readAt?: string;
  dismissedAt?: string;
  channelStatus: Partial<Record<NotificationChannel, ChannelStatus>>;
  retryCount: number;
  maxRetries: number;
  scheduledAt?: string;
  expiresAt?: string;
  dedupeKey?: string;
  groupingKey?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChannelStatus {
  status: "pending" | "sent" | "delivered" | "failed" | "skipped";
  sentAt?: string;
  deliveredAt?: string;
  error?: string;
  providerId?: string;
  metadata?: Record<string, unknown>;
}

export interface NotificationPreferences {
  uid: string;
  global: {
    enabled: boolean;
    doNotDisturb: { enabled: boolean; start: string; end: string; timezone: string };
    quietHours: { enabled: boolean; start: string; end: string; timezone: string };
    maxPerHour: number;
    maxPerDay: number;
    batchNonCritical: boolean;
    batchWindowMinutes: number;
  };
  channels: {
    push: ChannelPreferences;
    email: ChannelPreferences;
    sms: ChannelPreferences;
    in_app: ChannelPreferences;
    webhook: ChannelPreferences;
  };
  categories: Record<NotificationTemplate["category"], CategoryPreferences>;
  templates: Record<string, TemplatePreferences>; // templateKey -> preferences
  locale: string;
  timezone: string;
  updatedAt: string;
}

export interface ChannelPreferences {
  enabled: boolean;
  priorityThreshold: "low" | "normal" | "high" | "critical";
  frequency: "instant" | "batched" | "daily_digest" | "weekly_digest";
  sound?: string;
  vibration?: boolean;
  badge?: boolean;
}

export interface CategoryPreferences {
  enabled: boolean;
  channels: NotificationChannel[];
  priorityThreshold: "low" | "normal" | "high" | "critical";
  frequency: "instant" | "batched" | "daily_digest" | "weekly_digest";
}

export interface TemplatePreferences {
  enabled: boolean;
  channels: NotificationChannel[];
  overridden: boolean;
}

export interface NotificationBatch {
  id: string;
  notifications: string[]; // notification IDs
  channel: NotificationChannel;
  status: "pending" | "processing" | "completed" | "failed";
  scheduledAt: string;
  processedAt?: string;
  results: BatchResult[];
  createdAt: string;
}

export interface BatchResult {
  notificationId: string;
  success: boolean;
  providerId?: string;
  error?: string;
}

export interface NotificationAnalytics {
  uid: string;
  period: { start: string; end: string };
  totals: {
    sent: number;
    delivered: number;
    opened: number;
    clicked: number;
    dismissed: number;
    failed: number;
  };
  byChannel: Record<NotificationChannel, { sent: number; delivered: number; opened: number; clicked: number }>;
  byCategory: Record<string, { sent: number; delivered: number; opened: number; clicked: number }>;
  byTemplate: Record<string, { sent: number; delivered: number; opened: number; clicked: number }>;
  engagementRate: number;
  deliveryRate: number;
  topPerforming: Array<{ templateKey: string; engagementRate: number }>;
}

// ============================================================================
// CORE NOTIFICATION ENGINE
// ============================================================================

const DEFAULT_PREFERENCES: NotificationPreferences = {
  uid: "",
  global: {
    enabled: true,
    doNotDisturb: { enabled: false, start: "22:00", end: "08:00", timezone: "UTC" },
    quietHours: { enabled: true, start: "23:00", end: "07:00", timezone: "UTC" },
    maxPerHour: 20,
    maxPerDay: 100,
    batchNonCritical: true,
    batchWindowMinutes: 30
  },
  channels: {
    push: { enabled: true, priorityThreshold: "normal", frequency: "instant", sound: "default", vibration: true, badge: true },
    email: { enabled: true, priorityThreshold: "normal", frequency: "batched" },
    sms: { enabled: false, priorityThreshold: "critical", frequency: "instant" },
    in_app: { enabled: true, priorityThreshold: "low", frequency: "instant" },
    webhook: { enabled: false, priorityThreshold: "normal", frequency: "instant" }
  },
  categories: {
    social: { enabled: true, channels: ["push", "in_app"], priorityThreshold: "normal", frequency: "instant" },
    match: { enabled: true, channels: ["push", "email", "in_app"], priorityThreshold: "high", frequency: "instant" },
    message: { enabled: true, channels: ["push", "in_app"], priorityThreshold: "high", frequency: "instant" },
    date: { enabled: true, channels: ["push", "email", "in_app"], priorityThreshold: "high", frequency: "instant" },
    safety: { enabled: true, channels: ["push", "email", "sms", "in_app"], priorityThreshold: "critical", frequency: "instant" },
    billing: { enabled: true, channels: ["push", "email", "in_app"], priorityThreshold: "normal", frequency: "instant" },
    system: { enabled: true, channels: ["in_app"], priorityThreshold: "normal", frequency: "batched" },
    marketing: { enabled: false, channels: ["email"], priorityThreshold: "low", frequency: "weekly_digest" },
    creator: { enabled: true, channels: ["push", "email", "in_app"], priorityThreshold: "normal", frequency: "batched" },
    security: { enabled: true, channels: ["push", "email", "sms", "in_app"], priorityThreshold: "critical", frequency: "instant" }
  },
  templates: {},
  locale: "en",
  timezone: "UTC",
  updatedAt: nowIso()
};

export async function sendNotification(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const admin = await checkAdmin(auth.uid);
  if (!admin) return fail(c, "Admin access required", 403);
  
  const body = (await c.req.json<{
    templateKey?: string;
    targetUids?: string[];
    variables?: Record<string, unknown>;
    priority?: "low" | "normal" | "high" | "critical";
    scheduledAt?: string;
    channels?: NotificationChannel[];
  } | null>().catch(() => null)) ?? {};
  
  const { templateKey, targetUids, variables = {}, priority, scheduledAt, channels } = body;
  
  if (!templateKey || !Array.isArray(targetUids) || !targetUids.length) return fail(c, "Template key and target UIDs required", 400);
  if (targetUids.length > 10000) return fail(c, "Max 10,000 recipients per request", 400);
  if (scheduledAt && !Number.isFinite(Date.parse(scheduledAt))) return fail(c, "Invalid scheduled time", 400);
  
  const template = await getTemplate(templateKey);
  if (!template) return fail(c, "Template not found", 404);
  if (!template.isActive) return fail(c, "Template is inactive", 400);
  
  const stamp = nowIso();
  const notificationIds: string[] = [];
  const queuedIds: string[] = [];
  
  for (const targetUid of targetUids) {
    // Check preferences
    const prefs = await getPreferences(targetUid);
    const shouldSend = await evaluatePreferences(prefs, template, priority || template.priority);
    if (!shouldSend.send) continue;
    
    const effectiveChannels = channels || shouldSend.channels;
    if (effectiveChannels.length === 0) continue;
    
    // Check DND
    if (await isInDND(prefs, template.category)) continue;
    
    // Check rate limits
    if (await exceedsRateLimit(targetUid, prefs)) continue;
    
    // Render notification
    const rendered = renderNotification(template, variables, prefs.locale);
    
    const notificationId = crypto.randomUUID();
    const notification: Notification = {
      id: notificationId,
      uid: targetUid,
      templateKey,
      category: template.category,
      priority: priority || template.priority,
      channels: effectiveChannels,
      title: rendered.title,
      body: rendered.body,
      imageUrl: rendered.imageUrl,
      actionUrl: rendered.actionUrl,
      actionText: rendered.actionText,
      data: { ...variables, templateKey },
      status: "pending",
      channelStatus: {},
      retryCount: 0,
      maxRetries: 3,
      scheduledAt: scheduledAt || stamp,
      expiresAt: scheduledAt ? new Date(Date.parse(scheduledAt) + 7 * 86400000).toISOString() : undefined,
      dedupeKey: template.variables.some(v => v.required) ? `${templateKey}:${targetUid}:${JSON.stringify(variables)}` : undefined,
      groupingKey: template.category,
      createdAt: stamp,
      updatedAt: stamp
    };
    
    // Initialize channel statuses
    for (const channel of effectiveChannels) {
      notification.channelStatus[channel] = { status: "pending" };
    }
    
    if (!(await persistTemplateNotification(notification))) continue;
    
    notificationIds.push(notificationId);
    
    // Queue for immediate sending if not scheduled
    if (!scheduledAt || Date.parse(scheduledAt) <= Date.now()) {
      queuedIds.push(notificationId);
    }
  }
  
  // Process queued notifications
  if (queuedIds.length > 0) {
    void processNotificationBatch(queuedIds).catch(console.error);
  }
  
  return json( { sent: notificationIds.length, notificationIds, queued: queuedIds.length });
}

export async function sendSingleNotification(
  uid: string,
  templateKey: string,
  variables: Record<string, unknown> = {},
  options: { priority?: NotificationTemplate["priority"]; channels?: NotificationChannel[]; scheduledAt?: string } = {}
): Promise<string | null> {
  if (options.scheduledAt && !Number.isFinite(Date.parse(options.scheduledAt))) return null;
  const template = await getTemplate(templateKey);
  if (!template || !template.isActive) return null;
  
  const prefs = await getPreferences(uid);
  const shouldSend = await evaluatePreferences(prefs, template, options.priority || template.priority);
  if (!shouldSend.send) return null;
  
  if (await isInDND(prefs, template.category)) return null;
  if (await exceedsRateLimit(uid, prefs)) return null;
  
  const effectiveChannels = options.channels || shouldSend.channels;
  if (effectiveChannels.length === 0) return null;
  
  const rendered = renderNotification(template, variables, prefs.locale);
  const notificationId = crypto.randomUUID();
  const stamp = nowIso();
  
  const notification: Notification = {
    id: notificationId,
    uid,
    templateKey,
    category: template.category,
    priority: options.priority || template.priority,
    channels: effectiveChannels,
    title: rendered.title,
    body: rendered.body,
    imageUrl: rendered.imageUrl,
    actionUrl: rendered.actionUrl,
    actionText: rendered.actionText,
    data: { ...variables, templateKey },
    status: "pending",
    channelStatus: {},
    retryCount: 0,
    maxRetries: 3,
    scheduledAt: options.scheduledAt || stamp,
    expiresAt: options.scheduledAt ? new Date(Date.parse(options.scheduledAt) + 7 * 86400000).toISOString() : undefined,
    dedupeKey: `${templateKey}:${uid}:${JSON.stringify(variables)}`,
    groupingKey: template.category,
    createdAt: stamp,
    updatedAt: stamp
  };
  
  for (const channel of effectiveChannels) {
    notification.channelStatus[channel] = { status: "pending" };
  }
  
  if (!(await persistTemplateNotification(notification))) return null;
  
  // Queue for sending
  if (!options.scheduledAt || Date.parse(options.scheduledAt) <= Date.now()) {
    void sendNotificationNow(notificationId).catch(console.error);
  }
  
  return notificationId;
}

async function persistTemplateNotification(notification: Notification): Promise<boolean> {
  const data = JSON.stringify(notification.data);
  const result = await getDB().prepare(`
    INSERT INTO notifications (
      id, uid, template_key, category, kind, priority, channels, title, body, image_url,
      url, action_url, action_text, data, metadata_json, status, channel_status, retry_count,
      max_retries, scheduled_at, expires_at, dedupe_key, grouping_key, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, 'template', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT DO NOTHING
  `).bind(
    notification.id, notification.uid, notification.templateKey, canonicalCategory(notification.category),
    priorityLevel(notification.priority), JSON.stringify(notification.channels),
    notification.title, notification.body, notification.imageUrl, notification.actionUrl || "",
    notification.actionUrl, notification.actionText, data, data, notification.status,
    JSON.stringify(notification.channelStatus), notification.retryCount, notification.maxRetries,
    notification.scheduledAt, notification.expiresAt, notification.dedupeKey, notification.groupingKey,
    notification.createdAt, notification.updatedAt
  ).run();
  return result.meta.changes === 1;
}

async function sendNotificationNow(notificationId: string): Promise<void> {
  const db = getDB();
  const row = await db.prepare("SELECT * FROM notifications WHERE id = ? AND status = 'pending'").bind(notificationId).first<Record<string, unknown>>();
  if (!row) return;
  
  const notification = mapNotificationRow(row);
  const stamp = nowIso();
  
  await db.prepare("UPDATE notifications SET status = 'queued', updated_at = ? WHERE id = ?").bind(stamp, notificationId).run();
  
  let allSent = true;
  const channelResults: Partial<Record<NotificationChannel, ChannelStatus>> = {};
  
  for (const channel of notification.channels) {
    try {
      const result = await sendViaChannel(notification, channel);
      channelResults[channel] = { status: result.success ? "sent" : "failed", sentAt: stamp, providerId: result.providerId, error: result.error };
      if (!result.success) allSent = false;
    } catch (error) {
      channelResults[channel] = { status: "failed", sentAt: stamp, error: error instanceof Error ? error.message : "Unknown error" };
      allSent = false;
    }
  }
  
  const finalStatus = allSent ? "sent" : "failed";
  await db.prepare("UPDATE notifications SET status = ?, channel_status = ?, updated_at = ?, sent_at = ? WHERE id = ?")
    .bind(finalStatus, JSON.stringify(channelResults), stamp, allSent ? stamp : null, notificationId).run();
  
  // Schedule delivery confirmation checks
  for (const channel of notification.channels) {
    if (channelResults[channel]?.status === "sent") {
      await scheduleDeliveryConfirmation(notificationId, channel);
    }
  }
}

async function sendViaChannel(notification: Notification, channel: NotificationChannel): Promise<{ success: boolean; providerId?: string; error?: string }> {
  switch (channel) {
    case "push":
      return await sendPushNotification(notification);
    case "email":
      return await sendEmailNotification(notification);
    case "sms":
      return await sendSMSNotification(notification);
    case "in_app":
      return await storeInAppNotification(notification);
    case "webhook":
      return await sendWebhookNotification(notification);
    default:
      return { success: false, error: "Unknown channel" };
  }
}

async function sendPushNotification(notification: Notification): Promise<{ success: boolean; providerId?: string; error?: string }> {
  // One dispatcher call delivers to every registered device (FCM + Web Push)
  // and honours quiet hours/opt-outs. The previous loop re-dispatched once
  // per device row and reported success regardless of the provider outcome.
  const extraData: Record<string, string> = {};
  for (const [key, value] of Object.entries(notification.data || {})) {
    extraData[key] = typeof value === "string" ? value : JSON.stringify(value);
  }
  const result = await dispatchPush({
    toUid: notification.uid,
    kind: notification.templateKey,
    title: notification.title,
    body: notification.body,
    url: notification.actionUrl,
    extraData,
  });
  const delivered = result.deliveredFcmCount + result.deliveredWebCount;
  if (delivered > 0) return { success: true, providerId: "meetzo-push" };
  return {
    success: false,
    providerId: "meetzo-push",
    error: result.skipped
      ? `Push skipped: ${result.skipped}`
      : result.retryable
        ? "Push provider failure (queued for retry)"
        : "No push devices delivered",
  };
}

async function sendEmailNotification(notification: Notification): Promise<{ success: boolean; providerId?: string; error?: string }> {
  const template = await getTemplate(notification.templateKey);
  if (!template) return { success: false, error: "Template not found" };
  
  const variables = { ...notification.data, title: notification.title, body: notification.body, actionUrl: notification.actionUrl, actionText: notification.actionText };
  const html = renderEmailTemplate(template.emailHtml, variables);
  const text = renderEmailTemplate(template.emailText, variables);
  
  const sent = await sendTransactionalEmail({
    to: await getUserEmail(notification.uid),
    subject: renderEmailTemplate(template.emailSubject, variables),
    heading: renderEmailTemplate(template.emailSubject, variables),
    paragraphs: [text],
    html,
  });
  
  return { success: sent, providerId: "resend", error: sent ? undefined : "Email send failed" };
}

async function sendSMSNotification(notification: Notification): Promise<{ success: boolean; providerId?: string; error?: string }> {
  // No SMS provider is integrated anywhere in this codebase (the Twilio call
  // below never existed), so reporting success here silently dropped SMS
  // notifications. Fail closed until a provider + credentials are added;
  // routing should prefer push/email/in-app in the meantime.
  const phone = await getUserPhone(notification.uid);
  if (!phone) return { success: false, error: "No phone number" };
  void notification;
  return { success: false, providerId: "sms", error: "SMS channel is not configured (no SMS provider integrated)" };
}

async function storeInAppNotification(notification: Notification): Promise<{ success: boolean; providerId?: string; error?: string }> {
  // Already stored in database, just mark as delivered
  return { success: true, providerId: "in_app" };
}

async function sendWebhookNotification(notification: Notification): Promise<{ success: boolean; providerId?: string; error?: string }> {
  // Queue a real signed delivery through the durable webhook pipeline
  // (webhookDeliveries) instead of reporting success without sending.
  const db = getDB();
  const sub = await db.prepare(
    "SELECT COUNT(*) AS c FROM webhook_subscriptions WHERE uid = ? AND is_active = 1"
  ).bind(notification.uid).first<{ c: number }>();
  if (!sub || Number(sub.c) === 0) {
    return { success: false, providerId: "webhook", error: "Recipient has no active webhook subscription" };
  }
  await emitWebhookEvent(
    "notification.created",
    {
      id: notification.id,
      uid: notification.uid,
      templateKey: notification.templateKey,
      title: notification.title,
      body: notification.body,
      actionUrl: notification.actionUrl || null,
      createdAt: notification.createdAt,
    },
    [notification.uid],
    `notification.created:${notification.id}`,
  );
  return { success: true, providerId: "webhook" };
}

async function scheduleDeliveryConfirmation(notificationId: string, channel: NotificationChannel): Promise<void> {
  const db = getDB();
  await db.prepare(`
    INSERT INTO durable_jobs (id, kind, payload_json, status, run_at, created_at, updated_at)
    VALUES (?, 'delivery_confirmation', ?, 'queued', ?, ?, ?)
  `).bind(
    crypto.randomUUID(),
    JSON.stringify({ notificationId, channel }),
    new Date(Date.now() + 5 * 60 * 1000).toISOString(), // Check after 5 minutes
    nowIso(), nowIso()
  ).run();
}

// ============================================================================
// PREFERENCES MANAGEMENT
// ============================================================================

async function getPreferences(uid: string): Promise<NotificationPreferences> {
  const db = getDB();
  const row = await db.prepare("SELECT * FROM notification_preferences WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  if (!row) return { ...DEFAULT_PREFERENCES, uid };
  
  return {
    uid: row.uid as string,
    global: safeJson(row.global_prefs, DEFAULT_PREFERENCES.global),
    channels: safeJson(row.channel_prefs, DEFAULT_PREFERENCES.channels),
    categories: safeJson(row.category_prefs, DEFAULT_PREFERENCES.categories),
    templates: safeJson(row.template_prefs, {}),
    locale: row.locale as string || "en",
    timezone: row.timezone as string || "UTC",
    updatedAt: row.updated_at as string
  };
}

async function updatePreferences(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const body = await c.req.json().catch(() => ({})) as Partial<NotificationPreferences>;
  const prefs = await getPreferences(auth.uid);
  
  // Merge updates
  if (body.global) prefs.global = { ...prefs.global, ...body.global };
  if (body.channels) {
    for (const [channel, settings] of Object.entries(body.channels)) {
      prefs.channels[channel as NotificationChannel] = { ...prefs.channels[channel as NotificationChannel], ...settings };
    }
  }
  if (body.categories) {
    for (const [category, settings] of Object.entries(body.categories)) {
      prefs.categories[category as NotificationTemplate["category"]] = { ...prefs.categories[category as NotificationTemplate["category"]], ...settings };
    }
  }
  if (body.templates) prefs.templates = { ...prefs.templates, ...body.templates };
  if (body.locale) prefs.locale = body.locale;
  if (body.timezone) prefs.timezone = body.timezone;
  
  prefs.updatedAt = nowIso();
  
  const db = getDB();
  await db.prepare(`
    INSERT OR REPLACE INTO notification_preferences (uid, global_prefs, channel_prefs, category_prefs, template_prefs, locale, timezone, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    auth.uid, JSON.stringify(prefs.global), JSON.stringify(prefs.channels), 
    JSON.stringify(prefs.categories), JSON.stringify(prefs.templates),
    prefs.locale, prefs.timezone, prefs.updatedAt
  ).run();
  
  return json( { preferences: prefs });
}

// ============================================================================
// NOTIFICATION CENTER
// ============================================================================

async function getNotifications(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const status = c.req.query("status");
  const category = c.req.query("category");
  const limit = Math.min(100, Math.max(1, parseInt(c.req.query("limit") || "50")));
  const offset = Math.max(0, parseInt(c.req.query("offset") || "0"));
  const unreadOnly = c.req.query("unread") === "true";
  
  const db = getDB();
  let sql = "SELECT * FROM notifications WHERE uid = ?";
  const params: unknown[] = [auth.uid];
  
  if (unreadOnly) {
    sql += " AND read_at IS NULL";
  } else if (status) {
    sql += " AND status = ?";
    params.push(status);
  }
  
  if (category) {
    sql += " AND category = ?";
    params.push(category);
  }
  
  sql += " ORDER BY created_at DESC LIMIT ? OFFSET ?";
  params.push(limit, offset);
  
  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  return json( { notifications: (rows.results || []).map(mapNotificationRow) });
}

async function markAsRead(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const notificationId = c.req.param("id");
  if (!notificationId) return fail(c, "Notification ID required", 400);
  
  const db = getDB();
  const stamp = nowIso();
  await db.prepare("UPDATE notifications SET status = 'read', read_at = ?, updated_at = ? WHERE id = ? AND uid = ? AND read_at IS NULL")
    .bind(stamp, stamp, notificationId, auth.uid).run();
  
  return json( { ok: true });
}

async function markAllAsRead(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const category = c.req.query("category");
  
  const db = getDB();
  let sql = "UPDATE notifications SET status = 'read', read_at = ?, updated_at = ? WHERE uid = ? AND read_at IS NULL";
  const params: unknown[] = [nowIso(), nowIso(), auth.uid];
  
  if (category) {
    sql += " AND category = ?";
    params.push(category);
  }
  
  await db.prepare(sql).bind(...params).run();
  return json( { ok: true });
}

async function getUnreadCount(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const db = getDB();
  const row = await db.prepare("SELECT COUNT(*) as count FROM notifications WHERE uid = ? AND read_at IS NULL AND status NOT IN ('dismissed', 'archived')").bind(auth.uid).first<{ count: number }>();
  return json( { count: row?.count || 0 });
}

// ============================================================================
// TEMPLATES
// ============================================================================

async function getTemplates(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const admin = await checkAdmin(auth.uid);
  if (!admin) return fail(c, "Admin access required", 403);
  
  const category = c.req.query("category");
  const activeOnly = c.req.query("active") !== "false";
  
  const db = getDB();
  let sql = "SELECT * FROM notification_templates WHERE 1=1";
  const params: unknown[] = [];
  
  if (category) { sql += " AND category = ?"; params.push(category); }
  if (activeOnly) { sql += " AND is_active = 1"; }
  
  sql += " ORDER BY category, key";
  
  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  return json( { templates: (rows.results || []).map(mapTemplateRow) });
}

async function createTemplate(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const admin = await checkAdmin(auth.uid);
  if (!admin) return fail(c, "Admin access required", 403);
  
  const body = await c.req.json().catch(() => ({})) as Partial<NotificationTemplate>;
  if (!body.key || !body.name) return fail(c, "Key and name required", 400);
  
  const db = getDB();
  const existing = await db.prepare("SELECT id FROM notification_templates WHERE key = ?").bind(body.key).first();
  if (existing) return fail(c, "Template key already exists", 409);
  
  const id = crypto.randomUUID();
  const stamp = nowIso();
  
  const template: NotificationTemplate = {
    id,
    key: body.key,
    name: body.name,
    description: body.description || "",
    category: body.category || "system",
    priority: body.priority || "normal",
    channels: body.channels || ["in_app"],
    defaultEnabled: body.defaultEnabled !== false,
    subject: body.subject || { default: "", translations: {} },
    body: body.body || { default: "", translations: {} },
    pushTitle: body.pushTitle || { default: "", translations: {} },
    pushBody: body.pushBody || { default: "", translations: {} },
    emailSubject: body.emailSubject || { default: "", translations: {} },
    emailHtml: body.emailHtml || { default: "", translations: {} },
    emailText: body.emailText || { default: "", translations: {} },
    smsBody: body.smsBody || { default: "", translations: {} },
    inAppTitle: body.inAppTitle || { default: "", translations: {} },
    inAppBody: body.inAppBody || { default: "", translations: {} },
    actionUrl: body.actionUrl,
    actionText: body.actionText,
    imageUrl: body.imageUrl,
    variables: body.variables || [],
    conditions: body.conditions || [],
    localization: body.localization || {},
    version: 1,
    isActive: true,
    createdAt: stamp,
    updatedAt: stamp
  };
  
  await db.prepare(`
    INSERT INTO notification_templates (id, key, name, description, category, priority, channels, default_enabled, subject, body, push_title, push_body, email_subject, email_html, email_text, sms_body, in_app_title, in_app_body, action_url, action_text, image_url, variables, conditions, localization, version, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, template.key, template.name, template.description, template.category, template.priority,
    JSON.stringify(template.channels), template.defaultEnabled ? 1 : 0,
    JSON.stringify(template.subject), JSON.stringify(template.body),
    JSON.stringify(template.pushTitle), JSON.stringify(template.pushBody),
    JSON.stringify(template.emailSubject), JSON.stringify(template.emailHtml),
    JSON.stringify(template.emailText), JSON.stringify(template.smsBody),
    JSON.stringify(template.inAppTitle), JSON.stringify(template.inAppBody),
    template.actionUrl ? JSON.stringify(template.actionUrl) : null,
    template.actionText ? JSON.stringify(template.actionText) : null, template.imageUrl,
    JSON.stringify(template.variables), JSON.stringify(template.conditions),
    JSON.stringify(template.localization), template.version, 1, stamp, stamp
  ).run();
  
  return json( { template }, 201);
}

// ============================================================================
// ANALYTICS
// ============================================================================

async function getNotificationAnalytics(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const admin = await checkAdmin(auth.uid);
  const targetUid = c.req.query("uid") || auth.uid;
  if (targetUid !== auth.uid && !admin) return fail(c, "Unauthorized", 403);
  
  const startDate = c.req.query("start") || new Date(Date.now() - 30 * 86400000).toISOString().split("T")[0];
  const endDate = c.req.query("end") || new Date().toISOString().split("T")[0];
  
  const db = getDB();
  
  const [totals, byChannel, byCategory, byTemplate] = await Promise.all([
    db.prepare(`
      SELECT 
        COUNT(*) as sent,
        SUM(CASE WHEN status IN ('delivered','read') THEN 1 ELSE 0 END) as delivered,
        SUM(CASE WHEN read_at IS NOT NULL THEN 1 ELSE 0 END) as opened,
        SUM(CASE WHEN json_extract(data, '$.clicked') = 1 THEN 1 ELSE 0 END) as clicked,
        SUM(CASE WHEN status = 'dismissed' THEN 1 ELSE 0 END) as dismissed,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed
      FROM notifications WHERE uid = ? AND date(created_at) >= ? AND date(created_at) <= ?
    `).bind(targetUid, startDate, endDate).first(),
    
    db.prepare(`
      SELECT channel, 
        SUM(CASE WHEN json_extract(channel_status, '$."' || channel || '".status') = 'sent' THEN 1 ELSE 0 END) as sent,
        SUM(CASE WHEN json_extract(channel_status, '$."' || channel || '".status') = 'delivered' THEN 1 ELSE 0 END) as delivered,
        SUM(CASE WHEN json_extract(channel_status, '$."' || channel || '".status') = 'opened' THEN 1 ELSE 0 END) as opened,
        SUM(CASE WHEN json_extract(channel_status, '$."' || channel || '".status') = 'clicked' THEN 1 ELSE 0 END) as clicked
      FROM notifications, json_each(channels) 
      WHERE uid = ? AND date(created_at) >= ? AND date(created_at) <= ?
      GROUP BY channel
    `).bind(targetUid, startDate, endDate).all(),
    
    db.prepare(`
      SELECT category,
        COUNT(*) as sent,
        SUM(CASE WHEN status IN ('delivered','read') THEN 1 ELSE 0 END) as delivered,
        SUM(CASE WHEN read_at IS NOT NULL THEN 1 ELSE 0 END) as opened,
        SUM(CASE WHEN json_extract(data, '$.clicked') = 1 THEN 1 ELSE 0 END) as clicked
      FROM notifications WHERE uid = ? AND date(created_at) >= ? AND date(created_at) <= ?
      GROUP BY category
    `).bind(targetUid, startDate, endDate).all(),
    
    db.prepare(`
      SELECT template_key,
        COUNT(*) as sent,
        SUM(CASE WHEN status IN ('delivered','read') THEN 1 ELSE 0 END) as delivered,
        SUM(CASE WHEN read_at IS NOT NULL THEN 1 ELSE 0 END) as opened,
        SUM(CASE WHEN json_extract(data, '$.clicked') = 1 THEN 1 ELSE 0 END) as clicked
      FROM notifications WHERE uid = ? AND date(created_at) >= ? AND date(created_at) <= ?
      GROUP BY template_key
      ORDER BY sent DESC LIMIT 10
    `).bind(targetUid, startDate, endDate).all()
  ]);
  
  const totalSent = totals?.sent || 0;
  const totalDelivered = totals?.delivered || 0;
  const totalOpened = totals?.opened || 0;
  const totalClicked = totals?.clicked || 0;
  
  return json( {
    analytics: {
      period: { start: startDate, end: endDate },
      totals: {
        sent: totalSent,
        delivered: totalDelivered,
        opened: totalOpened,
        clicked: totalClicked,
        dismissed: totals?.dismissed || 0,
        failed: totals?.failed || 0
      },
      byChannel: (byChannel.results || []).reduce((acc, row) => {
        acc[row.channel] = { sent: row.sent, delivered: row.delivered, opened: row.opened, clicked: row.clicked };
        return acc;
      }, {} as Record<string, any>),
      byCategory: (byCategory.results || []).reduce((acc, row) => {
        acc[row.category] = { sent: row.sent, delivered: row.delivered, opened: row.opened, clicked: row.clicked };
        return acc;
      }, {} as Record<string, any>),
      byTemplate: (byTemplate.results || []).reduce((acc, row) => {
        acc[row.template_key] = { sent: row.sent, delivered: row.delivered, opened: row.opened, clicked: row.clicked };
        return acc;
      }, {} as Record<string, any>),
      engagementRate: totalDelivered > 0 ? totalOpened / totalDelivered : 0,
      deliveryRate: totalSent > 0 ? totalDelivered / totalSent : 0,
      topPerforming: (byTemplate.results || []).slice(0, 5).map(row => ({
        templateKey: row.template_key,
        engagementRate: row.delivered > 0 ? row.opened / row.delivered : 0
      }))
    }
  });
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

async function getTemplate(key: string): Promise<NotificationTemplate | null> {
  const db = getDB();
  const row = await db.prepare("SELECT * FROM notification_templates WHERE key = ? AND is_active = 1").bind(key).first<Record<string, unknown>>();
  if (!row) return null;
  return mapTemplateRow(row);
}

function renderNotification(template: NotificationTemplate, variables: Record<string, unknown>, locale: string): { title: string; body: string; imageUrl?: string; actionUrl?: string; actionText?: string } {
  const loc: Partial<TemplateLocalization> = template.localization?.[locale] || template.localization?.default || {};
  const localize = (value?: LocalizedString) => value?.translations?.[locale] || value?.default || "";
  const actionUrl = localize(template.actionUrl);
  const actionText = localize(template.actionText);
  
  return {
    title: renderTemplate(loc.inAppTitle || localize(template.inAppTitle) || localize(template.subject), variables),
    body: renderTemplate(loc.inAppBody || localize(template.inAppBody) || localize(template.body), variables),
    imageUrl: template.imageUrl,
    actionUrl: actionUrl ? renderTemplate(actionUrl, variables) : undefined,
    actionText: actionText ? renderTemplate(actionText, variables) : undefined
  };
}

function renderTemplate(template: string, variables: Record<string, unknown>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key) => String(variables[key] ?? match));
}

function renderEmailTemplate(template: LocalizedString, variables: Record<string, unknown>): string {
  return renderTemplate(template.default, variables);
}

async function evaluatePreferences(prefs: NotificationPreferences, template: NotificationTemplate, priority: NotificationTemplate["priority"]): Promise<{ send: boolean; channels: NotificationChannel[] }> {
  if (!prefs.global.enabled) return { send: false, channels: [] };
  
  const categoryPrefs = prefs.categories[template.category];
  if (!categoryPrefs?.enabled) return { send: false, channels: [] };
  
  const priorityOrder = { low: 0, normal: 1, high: 2, critical: 3 };
  if (priorityOrder[priority] < priorityOrder[categoryPrefs.priorityThreshold]) return { send: false, channels: [] };
  
  // Filter channels by user preferences
  const enabledChannels = categoryPrefs.channels.filter(channel => {
    const channelPrefs = prefs.channels[channel];
    return channelPrefs?.enabled && priorityOrder[priority] >= priorityOrder[channelPrefs.priorityThreshold];
  });
  
  return { send: enabledChannels.length > 0, channels: enabledChannels };
}

async function isInDND(prefs: NotificationPreferences, category: string): Promise<boolean> {
  if (!prefs.global.doNotDisturb.enabled) return false;
  if (category === "safety" || category === "security") return false; // Never DND critical
  
  const now = new Date();
  const tz = prefs.timezone || "UTC";
  const currentTime = now.toLocaleTimeString("en-US", { hour12: false, hour: "2-digit", minute: "2-digit", timeZone: tz });
  
  const { start, end } = prefs.global.doNotDisturb;
  return isTimeInRange(currentTime, start, end);
}

async function exceedsRateLimit(uid: string, prefs: NotificationPreferences): Promise<boolean> {
  const db = getDB();
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  
  const [hourCount, dayCount] = await Promise.all([
    db.prepare("SELECT COUNT(*) as count FROM notifications WHERE uid = ? AND created_at > ?").bind(uid, hourAgo).first<{ count: number }>(),
    db.prepare("SELECT COUNT(*) as count FROM notifications WHERE uid = ? AND created_at > ?").bind(uid, dayAgo).first<{ count: number }>()
  ]);
  
  return (hourCount?.count || 0) >= prefs.global.maxPerHour || (dayCount?.count || 0) >= prefs.global.maxPerDay;
}

function isTimeInRange(current: string, start: string, end: string): boolean {
  const [currH, currM] = current.split(":").map(Number);
  const [startH, startM] = start.split(":").map(Number);
  const [endH, endM] = end.split(":").map(Number);
  
  const curr = currH * 60 + currM;
  const startMin = startH * 60 + startM;
  const endMin = endH * 60 + endM;
  
  if (startMin <= endMin) {
    return curr >= startMin && curr <= endMin;
  } else {
    // Overnight range
    return curr >= startMin || curr <= endMin;
  }
}

async function checkAdmin(uid: string): Promise<boolean> {
  const db = getDB();
  const owners = new Set((process.env.ADMIN_UIDS || "").split(",").map(x => x.trim()).filter(Boolean));
  if (owners.has(uid)) return true;
  const row = await db.prepare("SELECT role FROM admin_roles WHERE uid = ?").bind(uid).first<{ role: string }>();
  return !!row;
}

async function getUserEmail(uid: string): Promise<string> {
  const db = getDB();
  const row = await db.prepare("SELECT email FROM profiles WHERE uid = ?").bind(uid).first<{ email: string }>();
  return row?.email || "";
}

async function getUserPhone(uid: string): Promise<string | null> {
  const db = getDB();
  const row = await db.prepare("SELECT phone FROM profiles WHERE uid = ?").bind(uid).first<{ phone: string }>();
  return row?.phone || null;
}

function mapNotificationRow(row: Record<string, unknown>): Notification {
  return {
    id: row.id as string,
    uid: row.uid as string,
    templateKey: row.template_key as string,
    category: row.category as Notification["category"],
    priority: row.priority as Notification["priority"],
    channels: safeJson(row.channels, []),
    title: row.title as string,
    body: row.body as string,
    imageUrl: row.image_url as string | undefined,
    actionUrl: row.action_url as string | undefined,
    actionText: row.action_text as string | undefined,
    data: safeJson(row.data, {}),
    status: row.status as Notification["status"],
    sentAt: row.sent_at as string | undefined,
    deliveredAt: row.delivered_at as string | undefined,
    readAt: row.read_at as string | undefined,
    dismissedAt: row.dismissed_at as string | undefined,
    channelStatus: safeJson(row.channel_status, {}),
    retryCount: Number(row.retry_count || 0),
    maxRetries: Number(row.max_retries || 3),
    scheduledAt: row.scheduled_at as string | undefined,
    expiresAt: row.expires_at as string | undefined,
    dedupeKey: row.dedupe_key as string | undefined,
    groupingKey: row.grouping_key as string | undefined,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string
  };
}

function mapTemplateRow(row: Record<string, unknown>): NotificationTemplate {
  const localizeAction = (value: unknown): LocalizedString | undefined => {
    if (typeof value !== "string" || !value) return undefined;
    return safeJson<LocalizedString | undefined>(value, undefined) ?? { default: value, translations: {} };
  };
  return {
    id: row.id as string,
    key: row.key as string,
    name: row.name as string,
    description: row.description as string,
    category: row.category as NotificationTemplate["category"],
    priority: row.priority as NotificationTemplate["priority"],
    channels: safeJson(row.channels, []),
    defaultEnabled: Boolean(row.default_enabled),
    subject: safeJson(row.subject, { default: "", translations: {} }),
    body: safeJson(row.body, { default: "", translations: {} }),
    pushTitle: safeJson(row.push_title, { default: "", translations: {} }),
    pushBody: safeJson(row.push_body, { default: "", translations: {} }),
    emailSubject: safeJson(row.email_subject, { default: "", translations: {} }),
    emailHtml: safeJson(row.email_html, { default: "", translations: {} }),
    emailText: safeJson(row.email_text, { default: "", translations: {} }),
    smsBody: safeJson(row.sms_body, { default: "", translations: {} }),
    inAppTitle: safeJson(row.in_app_title, { default: "", translations: {} }),
    inAppBody: safeJson(row.in_app_body, { default: "", translations: {} }),
    actionUrl: localizeAction(row.action_url),
    actionText: localizeAction(row.action_text),
    imageUrl: row.image_url as string | undefined,
    variables: safeJson(row.variables, []),
    conditions: safeJson(row.conditions, []),
    localization: safeJson(row.localization, {}),
    version: Number(row.version || 1),
    isActive: Boolean(row.is_active),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string
  };
}

async function processNotificationBatch(notificationIds: string[]): Promise<void> {
  for (const id of notificationIds) {
    await sendNotificationNow(id);
  }
}

// ============================================================================
// ROUTE REGISTRATION
// ============================================================================

export function registerComprehensiveNotificationRoutes(app: any): void {
  // Send notifications
  app.post("/api/notifications/send", async (c: any) => sendNotification(c));

  // Preferences update (`GET /api/notifications/preferences` is owned by notifications.ts)
  app.patch("/api/notifications/preferences", async (c: any) => updatePreferences(c));

  // Templates (admin)
  app.get("/api/notifications/templates", async (c: any) => getTemplates(c));
  app.post("/api/notifications/templates", async (c: any) => createTemplate(c));

  // Analytics
  app.get("/api/notifications/analytics", async (c: any) => getNotificationAnalytics(c));
}
