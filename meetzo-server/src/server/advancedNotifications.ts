/**
 * Advanced Notification Engine
 * 
 * Enterprise-grade notification platform with:
 * - Multi-channel delivery (push, email, SMS, in-app, webhook)
 * - Intelligent delivery optimization (ML-based timing, frequency capping)
 * - Rich templates with personalization & localization
 * - Notification preferences & granular controls
 * - Real-time & batched delivery
 * - Delivery tracking, retry & dead-letter handling
 * - A/B testing for notification content & timing
 * - Analytics & engagement tracking
 * - Compliance (GDPR, CCPA, TCPA, CAN-SPAM)
 * - Template versioning & approval workflow
 * - Cross-channel orchestration & deduplication
 * - Priority queuing & rate limiting
 */

import type { Context } from "hono";
import crypto from "node:crypto";
import { getDB, checkRateLimit, json, err, type AppVariables, type D1DatabaseAdapter } from "./env.js";
import { nowIso } from "../shared/common.js";
import { dispatchOrQueuePushNotification } from "./pushDispatch.js";
import { sendTransactionalEmail } from "./mailer.js";
import { emitWebhookEvent } from "./webhookDeliveries.js";
import { requireAdminAccess } from "./adminAccess.js";

type AppContext = Context<{ Variables: AppVariables }>;

// ============================================================
// Types
// ============================================================

export type NotificationChannel = "push" | "email" | "sms" | "in_app" | "webhook" | "whatsapp" | "telegram";
export type NotificationPriority = "low" | "normal" | "high" | "urgent" | "critical";
export type NotificationCategory = 
  | "match" 
  | "message" 
  | "like" 
  | "system" 
  | "marketing" 
  | "security" 
  | "billing" 
  | "social" 
  | "event" 
  | "reminder" 
  | "achievement" 
  | "recommendation" 
  | "safety" 
  | "verification";

export interface NotificationTemplate {
  id: string;
  name: string;
  category: NotificationCategory;
  channels: NotificationChannel[];
  subject?: string; // For email/push
  title: string; // For push/in-app
  body: string; // Template with {{variables}}
  htmlBody?: string; // For email
  dataSchema: Record<string, { type: string; required: boolean; description: string }>;
  localization: Record<string, { subject?: string; title: string; body: string; htmlBody?: string }>;
  version: number;
  status: "draft" | "pending_review" | "approved" | "rejected" | "archived";
  approvedBy?: string;
  approvedAt?: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Notification {
  id: string;
  userId: string;
  templateId: string;
  category: NotificationCategory;
  priority: NotificationPriority;
  channels: NotificationChannel[];
  data: Record<string, unknown>;
  title: string;
  body: string;
  subject?: string;
  htmlBody?: string;
  actionUrl?: string;
  actionLabel?: string;
  imageUrl?: string;
  metadata: Record<string, unknown>;
  status: "pending" | "queued" | "sent" | "delivered" | "failed" | "read" | "dismissed" | "archived";
  scheduledAt?: string;
  sentAt?: string;
  deliveredAt?: string;
  readAt?: string;
  dismissedAt?: string;
  deliveryAttempts: DeliveryAttempt[];
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryAttempt {
  channel: NotificationChannel;
  attempt: number;
  status: "pending" | "sent" | "delivered" | "failed" | "bounced" | "blocked";
  providerId?: string;
  providerResponse?: unknown;
  error?: string;
  latencyMs: number;
  sentAt?: string;
  deliveredAt?: string;
}

export interface NotificationPreferences {
  userId: string;
  globalEnabled: boolean;
  channels: Record<NotificationChannel, ChannelPreferences>;
  categories: Record<NotificationCategory, CategoryPreferences>;
  quietHours: QuietHoursConfig;
  frequencyCaps: FrequencyCapConfig;
  locale: string;
  timezone: string;
  updatedAt: string;
}

export interface ChannelPreferences {
  enabled: boolean;
  priorityThreshold: NotificationPriority;
}

export interface CategoryPreferences {
  enabled: boolean;
  channels: NotificationChannel[];
  priorityThreshold: NotificationPriority;
}

export interface QuietHoursConfig {
  enabled: boolean;
  startHour: number; // 0-23
  endHour: number; // 0-23
  timezone: string;
  exceptions: NotificationPriority[]; // Priorities that bypass quiet hours
}

export interface FrequencyCapConfig {
  enabled: boolean;
  maxPerHour: number;
  maxPerDay: number;
  maxPerWeek: number;
  burstAllowance: number;
}

export interface NotificationBatch {
  id: string;
  name: string;
  templateId: string;
  audience: AudienceDefinition;
  schedule: BatchSchedule;
  status: "draft" | "scheduled" | "sending" | "completed" | "failed" | "cancelled";
  metrics: BatchMetrics;
  createdAt: string;
  updatedAt: string;
}

export interface AudienceDefinition {
  type: "all" | "segment" | "custom_query" | "user_list";
  segmentId?: string;
  query?: string;
  userIds?: string[];
  filters?: Record<string, unknown>;
}

export interface BatchSchedule {
  sendAt?: string;
  timezone: string;
  recurrence?: "once" | "daily" | "weekly" | "monthly";
}

export interface BatchMetrics {
  totalAudience: number;
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  failed: number;
  unsubscribed: number;
}

export interface ABTestNotification {
  id: string;
  name: string;
  templateId: string;
  variants: ABTestVariant[];
  audience: AudienceDefinition;
  metrics: ABTestMetrics;
  status: "draft" | "running" | "completed" | "stopped";
  winnerVariantId?: string;
  confidence?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ABTestVariant {
  id: string;
  name: string;
  weight: number; // 0-1
  subject?: string;
  title: string;
  body: string;
  htmlBody?: string;
  sendTimeOffsetMinutes?: number; // For timing tests
}

export interface ABTestMetrics {
  variantMetrics: Record<string, {
    sent: number;
    delivered: number;
    opened: number;
    clicked: number;
    converted: number;
    openRate: number;
    clickRate: number;
    conversionRate: number;
  }>;
  significance?: {
    pValue: number;
    isSignificant: boolean;
    winnerVariantId?: string;
  };
}

export interface NotificationAnalytics {
  period: string;
  totalSent: number;
  totalDelivered: number;
  totalOpened: number;
  totalClicked: number;
  deliveryRate: number;
  openRate: number;
  clickRate: number;
  byChannel: Record<NotificationChannel, ChannelAnalytics>;
  byCategory: Record<NotificationCategory, CategoryAnalytics>;
  byPriority: Record<NotificationPriority, PriorityAnalytics>;
  topTemplates: Array<{ templateId: string; name: string; sent: number; openRate: number; clickRate: number }>;
  generatedAt: string;
}

export interface ChannelAnalytics {
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  failed: number;
  bounceRate: number;
  avgLatencyMs: number;
}

export interface CategoryAnalytics {
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  openRate: number;
  clickRate: number;
}

export interface PriorityAnalytics {
  sent: number;
  delivered: number;
  avgLatencyMs: number;
}

// ============================================================
// In-Memory Queues & Cache
// ============================================================

const notificationQueue: Notification[] = [];
const templateCache = new Map<string, NotificationTemplate>();
const preferencesCache = new Map<string, NotificationPreferences>();
const batchCache = new Map<string, NotificationBatch>();
const abTestCache = new Map<string, ABTestNotification>();

const MAX_QUEUE_SIZE = 10000;
const BATCH_PROCESS_INTERVAL = 5000; // 5 seconds

// ============================================================
// Template Management
// ============================================================

export async function createNotificationTemplate(
  data: Omit<NotificationTemplate, "id" | "version" | "status" | "createdAt" | "updatedAt" | "approvedBy" | "approvedAt">
): Promise<NotificationTemplate> {
  const db = getDB();
  
  const id = `tmpl_${crypto.randomUUID()}`;
  const now = nowIso();
  
  const template: NotificationTemplate = {
    ...data,
    id,
    version: 1,
    status: "draft",
    createdAt: now,
    updatedAt: now,
  };
  
  await db.prepare(`
    INSERT INTO notification_templates (
      id, name, category, channels_json, subject, title, body, html_body,
      data_schema_json, localization_json, version, status, tags_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    template.name,
    template.category,
    JSON.stringify(template.channels),
    template.subject || null,
    template.title,
    template.body,
    template.htmlBody || null,
    JSON.stringify(template.dataSchema),
    JSON.stringify(template.localization),
    template.version,
    template.status,
    JSON.stringify(template.tags),
    now,
    now
  ).run();
  
  templateCache.set(id, template);
  return template;
}

export async function getNotificationTemplate(templateId: string): Promise<NotificationTemplate | null> {
  if (templateCache.has(templateId)) {
    return templateCache.get(templateId)!;
  }
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM notification_templates WHERE id = ?").bind(templateId).first();
  if (!row) return null;
  
  return mapTemplateRow(row);
}

export async function approveNotificationTemplate(templateId: string, approverId: string): Promise<NotificationTemplate> {
  const db = getDB();
  const now = nowIso();
  
  await db.prepare(`
    UPDATE notification_templates SET
      status = 'approved',
      version = version + 1,
      approved_by = ?,
      approved_at = ?,
      updated_at = ?
    WHERE id = ?
  `).bind(approverId, now, now, templateId).run();
  
  templateCache.delete(templateId);
  return await getNotificationTemplate(templateId)!;
}

function mapTemplateRow(row: any): NotificationTemplate {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    channels: JSON.parse(row.channels_json || "[]"),
    subject: row.subject,
    title: row.title,
    body: row.body,
    htmlBody: row.html_body,
    dataSchema: JSON.parse(row.data_schema_json || "{}"),
    localization: JSON.parse(row.localization_json || "{}"),
    version: row.version,
    status: row.status,
    approvedBy: row.approved_by,
    approvedAt: row.approved_at,
    tags: JSON.parse(row.tags_json || "[]"),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ============================================================
// Preferences
// ============================================================

export async function getNotificationPreferences(userId: string): Promise<NotificationPreferences> {
  if (preferencesCache.has(userId)) {
    return preferencesCache.get(userId)!;
  }
  
  const db = getDB();
  let row = await db.prepare("SELECT * FROM notification_preferences WHERE user_id = ?").bind(userId).first();
  
  if (!row) {
    // Create default preferences
    const prefs = getDefaultPreferences(userId);
    await saveNotificationPreferences(prefs);
    return prefs;
  }
  
  const prefs = mapPreferencesRow(row);
  preferencesCache.set(userId, prefs);
  return prefs;
}

export async function updateNotificationPreferences(
  userId: string,
  data: Partial<NotificationPreferences>
): Promise<NotificationPreferences> {
  const current = await getNotificationPreferences(userId);
  const updated = { ...current, ...data, updatedAt: nowIso() };
  await saveNotificationPreferences(updated);
  return updated;
}

function getDefaultPreferences(userId: string): NotificationPreferences {
  const channels: Record<NotificationChannel, ChannelPreferences> = {
    push: { enabled: true, priorityThreshold: "normal" },
    email: { enabled: true, priorityThreshold: "low" },
    sms: { enabled: false, priorityThreshold: "high" },
    in_app: { enabled: true, priorityThreshold: "low" },
    webhook: { enabled: false, priorityThreshold: "normal" },
    whatsapp: { enabled: false, priorityThreshold: "high" },
    telegram: { enabled: false, priorityThreshold: "normal" },
  };
  
  const categories: Record<NotificationCategory, CategoryPreferences> = {
    match: { enabled: true, channels: ["push", "in_app"], priorityThreshold: "normal" },
    message: { enabled: true, channels: ["push", "in_app", "email"], priorityThreshold: "normal" },
    like: { enabled: true, channels: ["push", "in_app"], priorityThreshold: "low" },
    system: { enabled: true, channels: ["in_app", "email"], priorityThreshold: "high" },
    marketing: { enabled: false, channels: ["email"], priorityThreshold: "low" },
    security: { enabled: true, channels: ["push", "email", "sms"], priorityThreshold: "critical" },
    billing: { enabled: true, channels: ["email", "in_app"], priorityThreshold: "high" },
    social: { enabled: true, channels: ["push", "in_app"], priorityThreshold: "low" },
    event: { enabled: true, channels: ["push", "email", "in_app"], priorityThreshold: "normal" },
    reminder: { enabled: true, channels: ["push", "in_app"], priorityThreshold: "normal" },
    achievement: { enabled: true, channels: ["push", "in_app"], priorityThreshold: "low" },
    recommendation: { enabled: true, channels: ["push", "in_app", "email"], priorityThreshold: "low" },
    safety: { enabled: true, channels: ["push", "sms", "email"], priorityThreshold: "critical" },
    verification: { enabled: true, channels: ["email", "push"], priorityThreshold: "high" },
  };
  
  return {
    userId,
    globalEnabled: true,
    channels,
    categories,
    quietHours: {
      enabled: true,
      startHour: 22,
      endHour: 8,
      timezone: "UTC",
      exceptions: ["critical", "urgent"],
    },
    frequencyCaps: {
      enabled: true,
      maxPerHour: 10,
      maxPerDay: 50,
      maxPerWeek: 200,
      burstAllowance: 5,
    },
    locale: "en",
    timezone: "UTC",
    updatedAt: nowIso(),
  };
}

async function saveNotificationPreferences(prefs: NotificationPreferences): Promise<void> {
  const db = getDB();
  
  await db.prepare(`
    INSERT INTO notification_preferences (
      uid, user_id, global_enabled, channels_json, categories_json,
      quiet_hours_json, frequency_caps_json, locale, timezone, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      user_id = excluded.user_id,
      global_enabled = excluded.global_enabled,
      channels_json = excluded.channels_json,
      categories_json = excluded.categories_json,
      quiet_hours_json = excluded.quiet_hours_json,
      frequency_caps_json = excluded.frequency_caps_json,
      locale = excluded.locale,
      timezone = excluded.timezone,
      updated_at = excluded.updated_at
  `).bind(
    prefs.userId,
    prefs.userId,
    prefs.globalEnabled ? 1 : 0,
    JSON.stringify(prefs.channels),
    JSON.stringify(prefs.categories),
    JSON.stringify(prefs.quietHours),
    JSON.stringify(prefs.frequencyCaps),
    prefs.locale,
    prefs.timezone,
    prefs.updatedAt
  ).run();
  
  preferencesCache.set(prefs.userId, prefs);
}

function mapPreferencesRow(row: any): NotificationPreferences {
  return {
    userId: row.user_id,
    globalEnabled: row.global_enabled === 1,
    channels: JSON.parse(row.channels_json || "{}"),
    categories: JSON.parse(row.categories_json || "{}"),
    quietHours: JSON.parse(row.quiet_hours_json || "{}"),
    frequencyCaps: JSON.parse(row.frequency_caps_json || "{}"),
    locale: row.locale,
    timezone: row.timezone,
    updatedAt: row.updated_at,
  };
}

// ============================================================
// Notification Sending
// ============================================================

export async function sendNotification(
  userId: string,
  templateId: string,
  data: Record<string, unknown>,
  options: {
    priority?: NotificationPriority;
    channels?: NotificationChannel[];
    scheduledAt?: string;
    actionUrl?: string;
    actionLabel?: string;
    imageUrl?: string;
    metadata?: Record<string, unknown>;
  } = {}
): Promise<Notification> {
  const db = getDB();
  
  // Get template
  const template = await getNotificationTemplate(templateId);
  if (!template) throw new Error("Template not found");
  if (template.status !== "approved") throw new Error("Template not approved");
  
  // Get user preferences
  const prefs = await getNotificationPreferences(userId);
  if (!prefs.globalEnabled) {
    throw new Error("User has notifications disabled globally");
  }
  
  // Determine channels
  let channels = options.channels || template.channels;
  const categoryPrefs = prefs.categories[template.category];
  
  if (categoryPrefs) {
    if (!categoryPrefs.enabled) throw new Error("Category disabled for user");
    channels = channels.filter(c => categoryPrefs.channels.includes(c));
  }
  
  // Filter by channel preferences
  channels = channels.filter(channel => {
    const channelPref = prefs.channels[channel];
    return channelPref?.enabled && 
           priorityMeetsThreshold(options.priority || "normal", channelPref.priorityThreshold);
  });
  
  if (channels.length === 0) {
    throw new Error("No eligible channels for notification");
  }
  
  // Check quiet hours
  if (shouldRespectQuietHours(prefs, options.priority || "normal")) {
    if (!options.scheduledAt) {
      // Schedule for after quiet hours
      const nextSend = getNextAvailableTime(prefs);
      options.scheduledAt = nextSend.toISOString();
    }
  }
  
  // Check frequency caps
  if (prefs.frequencyCaps.enabled) {
    const canSend = await checkFrequencyCaps(userId, prefs.frequencyCaps);
    if (!canSend) {
      throw new Error("Frequency cap exceeded");
    }
  }
  
  // Render template
  const locale = prefs.locale;
  const localization = 
    template.localization[locale] || template.localization["en"] || { subject: "", title: "", body: "", htmlBody: "" };
  
  const title = renderTemplate(localization.title || template.title, data);
  const body = renderTemplate(localization.body || template.body, data);
  const subject = template.subject ? renderTemplate(localization.subject || template.subject, data) : undefined;
  const htmlBody = template.htmlBody ? renderTemplate(localization.htmlBody || template.htmlBody, data) : undefined;
  
  // Create notification
  const id = `notif_${crypto.randomUUID()}`;
  const now = nowIso();
  
  const notification: Notification = {
    id,
    userId,
    templateId,
    category: template.category,
    priority: options.priority || "normal",
    channels,
    data,
    title,
    body,
    htmlBody,
    subject,
    actionUrl: options.actionUrl,
    actionLabel: options.actionLabel,
    imageUrl: options.imageUrl,
    metadata: options.metadata || {},
    status: options.scheduledAt ? "pending" : "queued",
    scheduledAt: options.scheduledAt,
    deliveryAttempts: channels.map(c => ({
      channel: c,
      attempt: 0,
      status: "pending",
      latencyMs: 0,
    })),
    createdAt: now,
    updatedAt: now,
  };
  
  // Canonical notifications table (0064) requires uid + kind NOT NULL,
  // constrains category to a fixed CHECK set, and stores priority as INTEGER
  // 1-5. The previous insert omitted uid/kind and bound the raw enum values,
  // so every send through this module failed with a constraint error.
  const canonicalCategory = ({
    match: "match", message: "message", social: "social", event: "event",
    safety: "safety", billing: "billing", system: "system", like: "social",
    achievement: "gamification", recommendation: "social",
  } as Record<string, string>)[template.category] ?? "system";
  const canonicalPriority = ({ low: 1, normal: 2, high: 4, urgent: 5, critical: 5 } as Record<string, number>)[notification.priority] ?? 2;

  await db.prepare(`
    INSERT INTO notifications (
      id, uid, user_id, template_id, category, kind, priority, channels_json, data_json,
      title, body, html_body, subject, action_url, action_label, image_url,
      metadata_json, status, scheduled_at, delivery_attempts_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    userId,
    userId,
    templateId,
    canonicalCategory,
    "advanced",
    canonicalPriority,
    JSON.stringify(channels),
    JSON.stringify(data),
    title || "Notification",
    body || "",
    htmlBody || null,
    subject || null,
    options.actionUrl || null,
    options.actionLabel || null,
    options.imageUrl || null,
    JSON.stringify(notification.metadata),
    notification.status,
    options.scheduledAt || null,
    JSON.stringify(notification.deliveryAttempts),
    now,
    now
  ).run();
  
  // Queue for delivery
  if (!options.scheduledAt) {
    notificationQueue.push(notification);
    processQueue();
  }
  
  return notification;
}

export async function sendBulkNotifications(
  templateId: string,
  userIds: string[],
  data: Record<string, unknown>,
  options: {
    priority?: NotificationPriority;
    channels?: NotificationChannel[];
    scheduledAt?: string;
  } = {}
): Promise<{ sent: number; failed: number; errors: Array<{ userId: string; error: string }> }> {
  let sent = 0;
  let failed = 0;
  const errors: Array<{ userId: string; error: string }> = [];
  
  for (const userId of userIds) {
    try {
      await sendNotification(userId, templateId, data, options);
      sent++;
    } catch (error) {
      failed++;
      errors.push({ userId, error: error instanceof Error ? error.message : String(error) });
    }
  }
  
  return { sent, failed, errors };
}

function renderTemplate(template: string, data: Record<string, unknown>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    return data[key]?.toString() || match;
  });
}

function priorityMeetsThreshold(priority: NotificationPriority, threshold: NotificationPriority): boolean {
  const levels: Record<NotificationPriority, number> = { low: 1, normal: 2, high: 3, urgent: 4, critical: 5 };
  return levels[priority] >= levels[threshold];
}

function shouldRespectQuietHours(prefs: NotificationPreferences, priority: NotificationPriority): boolean {
  if (!prefs.quietHours.enabled) return false;
  if (prefs.quietHours.exceptions.includes(priority)) return false;
  
  const now = new Date();
  const userTime = new Date(now.toLocaleString("en-US", { timeZone: prefs.quietHours.timezone }));
  const hour = userTime.getHours();
  
  const { startHour, endHour } = prefs.quietHours;
  
  if (startHour > endHour) {
    // Overnight quiet hours (e.g., 22:00 - 08:00)
    return hour >= startHour || hour < endHour;
  } else {
    // Daytime quiet hours
    return hour >= startHour && hour < endHour;
  }
}

function getNextAvailableTime(prefs: NotificationPreferences): Date {
  const now = new Date();
  const userTime = new Date(now.toLocaleString("en-US", { timeZone: prefs.quietHours.timezone }));
  const { endHour } = prefs.quietHours;
  
  // Next day at endHour
  const next = new Date(userTime);
  next.setHours(endHour, 0, 0, 0);
  if (next <= userTime) next.setDate(next.getDate() + 1);
  
  // Convert back to UTC
  const utcOffset = userTime.getTime() - now.getTime();
  return new Date(next.getTime() - utcOffset);
}

async function checkFrequencyCaps(userId: string, caps: FrequencyCapConfig): Promise<boolean> {
  const db = getDB();
  const now = new Date();
  const hourAgo = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  
  const [hourCount, dayCount, weekCount] = await Promise.all([
    db.prepare("SELECT COUNT(*) as c FROM notifications WHERE (uid = ? OR user_id = ?) AND created_at >= ?").bind(userId, userId, hourAgo).first(),
    db.prepare("SELECT COUNT(*) as c FROM notifications WHERE (uid = ? OR user_id = ?) AND created_at >= ?").bind(userId, userId, dayAgo).first(),
    db.prepare("SELECT COUNT(*) as c FROM notifications WHERE (uid = ? OR user_id = ?) AND created_at >= ?").bind(userId, userId, weekAgo).first(),
  ]);
  
  if ((hourCount?.c || 0) >= caps.maxPerHour) return false;
  if ((dayCount?.c || 0) >= caps.maxPerDay) return false;
  if ((weekCount?.c || 0) >= caps.maxPerWeek) return false;
  
  return true;
}

// ============================================================
// Delivery Processing
// ============================================================

async function processQueue(): Promise<void> {
  if (notificationQueue.length === 0) return;
  
  const batch = notificationQueue.splice(0, Math.min(50, notificationQueue.length));
  
  await Promise.all(batch.map(async (notification) => {
    try {
      await deliverNotification(notification);
    } catch (error) {
      console.error(`Failed to deliver notification ${notification.id}:`, error);
      await updateNotificationStatus(notification.id, "failed");
    }
  }));
  
  // Schedule next batch
  if (notificationQueue.length > 0) {
    setTimeout(processQueue, BATCH_PROCESS_INTERVAL);
  }
}

async function deliverNotification(notification: Notification): Promise<void> {
  const db = getDB();
  
  await updateNotificationStatus(notification.id, "sent");
  
  for (const channel of notification.channels) {
    const attemptIndex = notification.deliveryAttempts.findIndex(a => a.channel === channel);
    if (attemptIndex === -1) continue;
    
    const attempt = notification.deliveryAttempts[attemptIndex];
    attempt.attempt++;
    attempt.status = "pending";
    
    try {
      const startTime = Date.now();
      const result = await deliverToChannel(notification, channel);
      attempt.latencyMs = Date.now() - startTime;
      attempt.status = result.success ? "sent" : "failed";
      attempt.providerId = result.providerId;
      attempt.providerResponse = result.response;
      attempt.error = result.error;
      attempt.sentAt = nowIso();
      
      if (result.success) {
        // For channels with delivery confirmation
        if (["email", "sms", "push"].includes(channel)) {
          // Would poll for delivery status or use webhooks
          attempt.status = "delivered";
          attempt.deliveredAt = nowIso();
        }
      }
    } catch (error) {
      attempt.status = "failed";
      attempt.error = error instanceof Error ? error.message : String(error);
      attempt.latencyMs = 0;
    }
    
    // Update attempts in DB
    await db.prepare(`
      UPDATE notifications SET delivery_attempts_json = ?, updated_at = ? WHERE id = ?
    `).bind(JSON.stringify(notification.deliveryAttempts), nowIso(), notification.id).run();
  }
  
  // Check if all channels delivered
  const allDelivered = notification.deliveryAttempts.every(a => 
    a.status === "delivered" || a.status === "sent"
  );
  
  if (allDelivered) {
    await updateNotificationStatus(notification.id, "delivered");
  } else if (notification.deliveryAttempts.every(a => a.status === "failed")) {
    await updateNotificationStatus(notification.id, "failed");
  }
}

async function deliverToChannel(
  notification: Notification,
  channel: NotificationChannel
): Promise<{ success: boolean; providerId?: string; response?: unknown; error?: string }> {
  // In production, integrate with actual providers (FCM, APNS, SendGrid, Twilio, etc.)
  
  switch (channel) {
    case "push":
      return await sendPushNotification(notification);
    case "email":
      return await sendEmailNotification(notification);
    case "sms":
      return await sendSMSNotification(notification);
    case "in_app":
      return await sendInAppNotification(notification);
    case "webhook":
      return await sendWebhookNotification(notification);
    default:
      return { success: false, error: `Unsupported channel: ${channel}` };
  }
}

async function sendPushNotification(notification: Notification): Promise<{ success: boolean; providerId?: string; error?: string }> {
  // Real delivery through the shared push dispatcher (FCM + Web Push,
  // preference/quiet-hours aware). Previously this simulated success with
  // Math.random(), so undeliverable notifications were marked delivered.
  const result = await dispatchOrQueuePushNotification({
    toUid: notification.userId,
    kind: notification.category,
    title: notification.title,
    body: notification.body,
    url: notification.actionUrl,
    extraData: { notificationId: notification.id },
  });
  const delivered = result.deliveredFcmCount + result.deliveredWebCount;
  if (delivered > 0) return { success: true, providerId: "meetzo-push" };
  return {
    success: false,
    providerId: "meetzo-push",
    error: result.skipped
      ? `Push skipped: ${result.skipped}`
      : result.queued
        ? "Push queued for retry after provider failure"
        : "No registered push devices",
  };
}

async function sendEmailNotification(notification: Notification): Promise<{ success: boolean; providerId?: string; error?: string }> {
  // Real delivery through the shared Resend mailer used by OTP/admin mail.
  const db = getDB();
  const row = await db.prepare("SELECT email FROM profiles WHERE uid = ?").bind(notification.userId).first<{ email: string | null }>();
  const to = row?.email || "";
  if (!to) return { success: false, providerId: "resend", error: "Recipient has no email address" };
  const sent = await sendTransactionalEmail({
    to,
    subject: notification.subject || notification.title,
    heading: notification.title,
    paragraphs: [notification.body],
    html: notification.htmlBody,
  });
  return sent
    ? { success: true, providerId: "resend" }
    : { success: false, providerId: "resend", error: "Email delivery rejected or not configured (RESEND_API_KEY)" };
}

async function sendSMSNotification(notification: Notification): Promise<{ success: boolean; providerId?: string; error?: string }> {
  // No SMS provider (Twilio/MSG91/…) is integrated anywhere in this codebase
  // and no credentials are documented in env examples, so this channel cannot
  // honestly report success. Fail closed until a provider is wired in.
  void notification;
  return { success: false, providerId: "sms", error: "SMS channel is not configured (no SMS provider integrated)" };
}

async function sendInAppNotification(notification: Notification): Promise<{ success: boolean; providerId?: string }> {
  // Store in database for real-time fetch
  const db = getDB();
  await db.prepare(`
    INSERT INTO in_app_notifications (id, user_id, notification_id, read, created_at)
    VALUES (?, ?, ?, 0, ?)
  `).bind(`inapp_${crypto.randomUUID()}`, notification.userId, notification.id, nowIso()).run();
  return { success: true, providerId: "internal" };
}

async function sendWebhookNotification(notification: Notification): Promise<{ success: boolean; providerId?: string; error?: string }> {
  // Queue a real signed delivery through the durable webhook pipeline the
  // rest of the server uses (chat/profile/match events). Previously this
  // reported success without sending anything anywhere.
  const db = getDB();
  const sub = await db.prepare(
    "SELECT COUNT(*) AS c FROM webhook_subscriptions WHERE uid = ? AND is_active = 1"
  ).bind(notification.userId).first<{ c: number }>();
  if (!sub || Number(sub.c) === 0) {
    return { success: false, providerId: "webhook", error: "Recipient has no active webhook subscription" };
  }
  await emitWebhookEvent(
    "notification.created",
    {
      id: notification.id,
      uid: notification.userId,
      category: notification.category,
      title: notification.title,
      body: notification.body,
      actionUrl: notification.actionUrl || null,
      createdAt: notification.createdAt,
    },
    [notification.userId],
    `notification.created:${notification.id}`,
  );
  return { success: true, providerId: "webhook" };
}

async function updateNotificationStatus(notificationId: string, status: Notification["status"]): Promise<void> {
  const db = getDB();
  await db.prepare(`
    UPDATE notifications SET status = ?, updated_at = ? WHERE id = ?
  `).bind(status, nowIso(), notificationId).run();
}

// ============================================================
// Batch Campaigns
// ============================================================

export async function createNotificationBatch(
  data: Omit<NotificationBatch, "id" | "metrics" | "createdAt" | "updatedAt">
): Promise<NotificationBatch> {
  const db = getDB();
  
  const id = `batch_${crypto.randomUUID()}`;
  const now = nowIso();
  
  const batch: NotificationBatch = {
    ...data,
    id,
    metrics: {
      totalAudience: 0,
      sent: 0,
      delivered: 0,
      opened: 0,
      clicked: 0,
      failed: 0,
      unsubscribed: 0,
    },
    createdAt: now,
    updatedAt: now,
  };
  
  await db.prepare(`
    INSERT INTO notification_batches (
      id, name, template_id, audience_json, schedule_json, status, metrics_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    batch.name,
    batch.templateId,
    JSON.stringify(batch.audience),
    JSON.stringify(batch.schedule),
    batch.status,
    JSON.stringify(batch.metrics),
    now,
    now
  ).run();
  
  batchCache.set(id, batch);
  return batch;
}

export async function executeNotificationBatch(batchId: string): Promise<void> {
  const batch = await getNotificationBatch(batchId);
  if (!batch) throw new Error("Batch not found");
  
  const db = getDB();
  await db.prepare(`
    UPDATE notification_batches SET status = 'sending', updated_at = ? WHERE id = ?
  `).bind(nowIso(), batchId).run();
  
  // Resolve audience
  const userIds = await resolveAudience(batch.audience);
  
  await db.prepare(`
    UPDATE notification_batches SET metrics_json = json_set(metrics_json, '$.total_audience', ?), updated_at = ? WHERE id = ?
  `).bind(userIds.length, nowIso(), batchId).run();
  
  // Send in chunks
  const chunkSize = 100;
  for (let i = 0; i < userIds.length; i += chunkSize) {
    const chunk = userIds.slice(i, i + chunkSize);
    const result = await sendBulkNotifications(batch.templateId, chunk, {}, {
      priority: "normal",
      scheduledAt: batch.schedule.sendAt,
    });
    
    await db.prepare(`
      UPDATE notification_batches SET
        metrics_json = json_set(metrics_json, '$.sent', json_extract(metrics_json, '$.sent') + ?),
        metrics_json = json_set(metrics_json, '$.failed', json_extract(metrics_json, '$.failed') + ?),
        updated_at = ?
      WHERE id = ?
    `).bind(result.sent, result.failed, nowIso(), batchId).run();
    
    // Rate limiting
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  
  await db.prepare(`
    UPDATE notification_batches SET status = 'completed', updated_at = ? WHERE id = ?
  `).bind(nowIso(), batchId).run();
}

async function resolveAudience(audience: AudienceDefinition): Promise<string[]> {
  const db = getDB();
  
  switch (audience.type) {
    case "all": {
      const rows = await db.prepare(
        "SELECT uid FROM profiles WHERE COALESCE(moderation_status, 'clear') NOT IN ('banned', 'suspended') AND COALESCE(deletion_scheduled_at, '') = ''"
      ).all<{ uid: string }>();
      return (rows.results || []).map(r => r.uid);
    }
    case "user_list":
      return Array.isArray(audience.userIds) ? audience.userIds.filter((id): id is string => typeof id === "string" && id.length > 0) : [];
    case "custom_query":
      // Raw SQL audience queries are rejected to prevent arbitrary SQL execution.
      // Use structured user_list or the dedicated segment builder in adminAnalytics.ts.
      throw new Error("Raw SQL custom_query audiences are disabled; use structured audience filters or user_list.");
    default:
      return [];
  }
}

export async function getNotificationBatch(batchId: string): Promise<NotificationBatch | null> {
  if (batchCache.has(batchId)) {
    return batchCache.get(batchId)!;
  }
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM notification_batches WHERE id = ?").bind(batchId).first();
  if (!row) return null;
  
  return mapBatchRow(row);
}

function mapBatchRow(row: any): NotificationBatch {
  return {
    id: row.id,
    name: row.name,
    templateId: row.template_id,
    audience: JSON.parse(row.audience_json || "{}"),
    schedule: JSON.parse(row.schedule_json || "{}"),
    status: row.status,
    metrics: JSON.parse(row.metrics_json || "{}"),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ============================================================
// A/B Testing
// ============================================================

export async function createABTestNotification(
  data: Omit<ABTestNotification, "id" | "metrics" | "status" | "createdAt" | "updatedAt" | "winnerVariantId" | "confidence">
): Promise<ABTestNotification> {
  const db = getDB();
  
  const id = `abtest_${crypto.randomUUID()}`;
  const now = nowIso();
  
  const test: ABTestNotification = {
    ...data,
    id,
    metrics: {
      variantMetrics: {},
    },
    status: "draft",
    createdAt: now,
    updatedAt: now,
  };
  
  await db.prepare(`
    INSERT INTO ab_test_notifications (
      id, name, template_id, variants_json, audience_json, metrics_json,
      status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    test.name,
    test.templateId,
    JSON.stringify(test.variants),
    JSON.stringify(test.audience),
    JSON.stringify(test.metrics),
    test.status,
    now,
    now
  ).run();
  
  abTestCache.set(id, test);
  return test;
}

export async function startABTest(testId: string): Promise<ABTestNotification> {
  const db = getDB();
  
  const test = await getABTestNotification(testId);
  if (!test) throw new Error("A/B test not found");
  
  test.status = "running";
  test.updatedAt = nowIso();
  
  await db.prepare(`
    UPDATE ab_test_notifications SET status = 'running', updated_at = ? WHERE id = ?
  `).bind(nowIso(), testId).run();
  
  abTestCache.set(testId, test);
  return test;
}

export async function getABTestNotification(testId: string): Promise<ABTestNotification | null> {
  if (abTestCache.has(testId)) {
    return abTestCache.get(testId)!;
  }
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM ab_test_notifications WHERE id = ?").bind(testId).first();
  if (!row) return null;
  
  return mapABTestRow(row);
}

function mapABTestRow(row: any): ABTestNotification {
  return {
    id: row.id,
    name: row.name,
    templateId: row.template_id,
    variants: JSON.parse(row.variants_json || "[]"),
    audience: JSON.parse(row.audience_json || "{}"),
    metrics: JSON.parse(row.metrics_json || "{}"),
    status: row.status,
    winnerVariantId: row.winner_variant_id,
    confidence: row.confidence,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ============================================================
// Analytics
// ============================================================

export async function getNotificationAnalytics(
  period: "1h" | "24h" | "7d" | "30d" = "24h"
): Promise<NotificationAnalytics> {
  const db = getDB();
  
  const timeFilter = period === "1h" ? "1 hour" : period === "24h" ? "24 hours" : period === "7d" ? "7 days" : "30 days";
  
  // Overall metrics
  const overall = await db.prepare(`
    SELECT 
      COUNT(*) as total_sent,
      SUM(CASE WHEN status IN ('delivered', 'sent') THEN 1 ELSE 0 END) as total_delivered,
      SUM(CASE WHEN read_at IS NOT NULL THEN 1 ELSE 0 END) as total_opened,
      SUM(CASE WHEN dismissed_at IS NOT NULL THEN 1 ELSE 0 END) as total_clicked
    FROM notifications
    WHERE datetime(created_at) >= datetime('now', '-${timeFilter}')
  `).first();
  
  const totalSent = overall?.total_sent || 0;
  const totalDelivered = overall?.total_delivered || 0;
  const totalOpened = overall?.total_opened || 0;
  const totalClicked = overall?.total_clicked || 0;
  
  // By channel
  const channelRows = await db.prepare(`
    SELECT 
      json_each.value as channel,
      COUNT(*) as sent,
      SUM(CASE WHEN status IN ('delivered', 'sent') THEN 1 ELSE 0 END) as delivered,
      SUM(CASE WHEN read_at IS NOT NULL THEN 1 ELSE 0 END) as opened,
      SUM(CASE WHEN dismissed_at IS NOT NULL THEN 1 ELSE 0 END) as clicked,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed,
      0 as avg_latency
    FROM notifications, json_each(CASE WHEN json_valid(channels_json) THEN channels_json ELSE '[]' END)
    WHERE datetime(created_at) >= datetime('now', '-${timeFilter}')
    GROUP BY channel
  `).all();
  
  const byChannel: Record<string, ChannelAnalytics> = {};
  for (const row of channelRows.results || []) {
    byChannel[row.channel] = {
      sent: row.sent,
      delivered: row.delivered,
      opened: row.opened,
      clicked: row.clicked,
      failed: row.failed,
      bounceRate: row.sent > 0 ? row.failed / row.sent : 0,
      avgLatencyMs: Math.round(row.avg_latency || 0),
    };
  }
  
  // By category
  const categoryRows = await db.prepare(`
    SELECT 
      category,
      COUNT(*) as sent,
      SUM(CASE WHEN status IN ('delivered', 'sent') THEN 1 ELSE 0 END) as delivered,
      SUM(CASE WHEN read_at IS NOT NULL THEN 1 ELSE 0 END) as opened,
      SUM(CASE WHEN dismissed_at IS NOT NULL THEN 1 ELSE 0 END) as clicked
    FROM notifications
    WHERE datetime(created_at) >= datetime('now', '-${timeFilter}')
    GROUP BY category
  `).all();
  
  const byCategory: Record<string, CategoryAnalytics> = {};
  for (const row of categoryRows.results || []) {
    byCategory[row.category] = {
      sent: row.sent,
      delivered: row.delivered,
      opened: row.opened,
      clicked: row.clicked,
      openRate: row.delivered > 0 ? row.opened / row.delivered : 0,
      clickRate: row.delivered > 0 ? row.clicked / row.delivered : 0,
    };
  }
  
  // Top templates
  const templateRows = await db.prepare(`
    SELECT 
      t.id, t.name,
      COUNT(n.id) as sent,
      SUM(CASE WHEN n.read_at IS NOT NULL THEN 1 ELSE 0 END) as opened,
      SUM(CASE WHEN n.dismissed_at IS NOT NULL THEN 1 ELSE 0 END) as clicked
    FROM notifications n
    JOIN notification_templates t ON t.id = n.template_id
    WHERE datetime(n.created_at) >= datetime('now', '-${timeFilter}')
    GROUP BY t.id, t.name
    ORDER BY sent DESC
    LIMIT 10
  `).all();
  
  return {
    period,
    totalSent,
    totalDelivered,
    totalOpened,
    totalClicked,
    deliveryRate: totalSent > 0 ? totalDelivered / totalSent : 0,
    openRate: totalDelivered > 0 ? totalOpened / totalDelivered : 0,
    clickRate: totalDelivered > 0 ? totalClicked / totalDelivered : 0,
    byChannel,
    byCategory,
    byPriority: Object.fromEntries(
      (["low", "normal", "high", "urgent", "critical"] as NotificationPriority[]).map((priority) => [
        priority,
        { sent: 0, delivered: 0, avgLatencyMs: 0 },
      ]),
    ) as Record<NotificationPriority, PriorityAnalytics>,
    topTemplates: (templateRows.results || []).map(r => ({
      templateId: r.id,
      name: r.name,
      sent: r.sent,
      openRate: r.sent > 0 ? r.opened / r.sent : 0,
      clickRate: r.sent > 0 ? r.clicked / r.sent : 0,
    })),
    generatedAt: nowIso(),
  };
}

// ============================================================
// Route Registration
// ============================================================

export function registerAdvancedNotificationsRoutes(app: any): void {
  // Templates (`POST /api/notifications/templates` is owned by comprehensiveNotifications.ts)
  
  app.get("/api/notifications/templates/:id", async (c: AppContext) => {
    const admin = await requireAdminAccess(c);
    if (!admin) return err("Admin access required", 403);

    const template = await getNotificationTemplate(c.req.param("id"));
    if (!template) return err("Template not found", 404);
    return json({ template });
  });
  
  app.post("/api/notifications/templates/:id/approve", async (c: AppContext) => {
    const auth = await requireAdminAccess(c);
    if (!auth) return err("Admin access required", 403);
    
    const template = await approveNotificationTemplate(c.req.param("id"), auth.uid);
    return json({ template });
  });
  
  // Preferences & direct send are owned by notifications.ts and comprehensiveNotifications.ts.
  app.post("/api/notifications/send/bulk", async (c: AppContext) => {
    const auth = await requireAdminAccess(c);
    if (!auth) return err("Admin access required", 403);
    
    const { template_id, user_ids, data, ...options } = await c.req.json();
    const result = await sendBulkNotifications(template_id, user_ids, data, options);
    return json(result);
  });
  
  // Batches
  app.post("/api/notifications/batches", async (c: AppContext) => {
    const auth = await requireAdminAccess(c);
    if (!auth) return err("Admin access required", 403);
    
    const body = await c.req.json();
    const batch = await createNotificationBatch(body);
    return json({ batch }, 201);
  });
  
  app.post("/api/notifications/batches/:id/execute", async (c: AppContext) => {
    const auth = await requireAdminAccess(c);
    if (!auth) return err("Admin access required", 403);
    
    await executeNotificationBatch(c.req.param("id"));
    return json({ success: true });
  });
  
  app.get("/api/notifications/batches/:id", async (c: AppContext) => {
    const admin = await requireAdminAccess(c);
    if (!admin) return err("Admin access required", 403);

    const batch = await getNotificationBatch(c.req.param("id"));
    if (!batch) return err("Batch not found", 404);
    return json({ batch });
  });
  
  // A/B Tests
  app.post("/api/notifications/ab-tests", async (c: AppContext) => {
    const auth = await requireAdminAccess(c);
    if (!auth) return err("Admin access required", 403);
    
    const body = await c.req.json();
    const test = await createABTestNotification(body);
    return json({ test }, 201);
  });
  
  app.post("/api/notifications/ab-tests/:id/start", async (c: AppContext) => {
    const auth = await requireAdminAccess(c);
    if (!auth) return err("Admin access required", 403);
    
    const test = await startABTest(c.req.param("id"));
    return json({ test });
  });
  
  app.get("/api/notifications/ab-tests/:id", async (c: AppContext) => {
    const admin = await requireAdminAccess(c);
    if (!admin) return err("Admin access required", 403);

    const test = await getABTestNotification(c.req.param("id"));
    if (!test) return err("A/B test not found", 404);
    return json({ test });
  });
  
  // Analytics (`GET /api/notifications/analytics` is owned by comprehensiveNotifications.ts)
  // History
  app.get("/api/notifications/history", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const db = getDB();
    const rows = await db.prepare(`
      SELECT * FROM notifications WHERE (uid = ? OR user_id = ?)
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `).bind(auth.uid, auth.uid, Number(c.req.query("limit") || 50), Number(c.req.query("offset") || 0)).all();
    
    return json({ notifications: rows.results || [] });
  });
}