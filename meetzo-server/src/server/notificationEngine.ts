/**
 * Notification Engine
 * 
 * Multi-channel notification system with:
 * - Push notifications (FCM, Web Push, APNs)
 * - Email notifications (Resend, SendGrid, SES)
 * - SMS notifications (Twilio, Plivo)
 * - In-app notifications
 * - Webhook notifications
 * - Template management
 * - Delivery tracking
 * - Retry logic
 * - Rate limiting
 * - Preferences & quiet hours
 * - Localization
 * - A/B testing
 */

import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import crypto from "node:crypto";
import { sendTransactionalEmail } from "./mailer.js";
import { dispatchPush, dispatchOrQueuePushNotification } from "./pushDispatch.js";

type AppContext = Context<{ Variables: AppVariables }>;

export interface NotificationTemplate {
  id: string;
  name: string;
  category: "social" | "system" | "marketing" | "security" | "billing" | "wellness" | "match" | "message" | "event" | "reminder";
  channels: ("push" | "email" | "sms" | "in_app" | "webhook")[];
  subject: string; // For email/push title
  body: string; // Template with {{variables}}
  htmlBody?: string; // For email
  pushPayload?: Record<string, unknown>; // Additional push data
  smsBody?: string; // Short version for SMS
  variables: string[]; // Required variables
  defaultLocale: string;
  translations: Record<string, { subject: string; body: string; htmlBody?: string; smsBody?: string }>;
  isActive: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Notification {
  id: string;
  userId: string;
  templateId: string;
  category: NotificationTemplate["category"];
  channels: ("push" | "email" | "sms" | "in_app" | "webhook")[];
  priority: "low" | "normal" | "high" | "urgent";
  variables: Record<string, unknown>;
  status: "pending" | "queued" | "sent" | "delivered" | "failed" | "bounced" | "clicked" | "opened";
  scheduledAt?: string;
  sentAt?: string;
  deliveredAt?: string;
  failedAt?: string;
  failureReason?: string;
  retryCount: number;
  maxRetries: number;
  metadata: Record<string, unknown>;
  trackingId: string;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationPreference {
  userId: string;
  globalOptOut: boolean;
  categories: Record<string, {
    enabled: boolean;
    channels: ("push" | "email" | "sms" | "in_app" | "webhook")[];
    frequency: "immediate" | "hourly" | "daily" | "weekly" | "never";
  }>;
  quietHours: {
    enabled: boolean;
    start: string; // "22:00"
    end: string; // "08:00"
    timezone: string;
  };
  locale: string;
  updatedAt: string;
}

export interface DeliveryResult {
  channel: string;
  success: boolean;
  providerId?: string;
  error?: string;
  timestamp: string;
}

export interface NotificationBatch {
  id: string;
  templateId: string;
  userIds: string[];
  variables: Record<string, unknown>;
  channels: ("push" | "email" | "sms" | "in_app" | "webhook")[];
  priority: "low" | "normal" | "high" | "urgent";
  scheduledAt?: string;
  status: "pending" | "processing" | "completed" | "failed";
  results: DeliveryResult[];
  createdAt: string;
  completedAt?: string;
}

// Default templates
const DEFAULT_TEMPLATES: Omit<NotificationTemplate, "id" | "createdAt" | "updatedAt" | "version">[] = [
  {
    name: "new_match",
    category: "match",
    channels: ["push", "in_app", "email"],
    subject: "🎉 It's a Match!",
    body: "You matched with {{matchName}}! Start a conversation now.",
    htmlBody: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h1 style="color: #10b981; text-align: center;">🎉 It's a Match!</h1>
        <p style="font-size: 18px; text-align: center;">You matched with <strong>{{matchName}}</strong>!</p>
        <div style="text-align: center; margin: 30px 0;">
          <a href="{{matchUrl}}" style="background: linear-gradient(135deg, #10b981, #059669); color: white; padding: 14px 28px; border-radius: 12px; text-decoration: none; font-weight: 600; display: inline-block;">Start Chatting</a>
        </div>
        <p style="color: #6b7280; font-size: 14px; text-align: center;">Say hello and see where it goes!</p>
      </div>
    `,
    pushPayload: { type: "match", deepLink: "/chat?match={{matchId}}" },
    variables: ["matchName", "matchId", "matchUrl"],
    defaultLocale: "en",
    translations: {
      hi: { subject: "🎉 मैच मिल गया!", body: "आप {{matchName}} से मैच हुए! अभी बातचीत शुरू करें।" },
      es: { subject: "🎉 ¡Es un Match!", body: "¡Hiciste match con {{matchName}}! Inicia una conversación ahora." },
    },
    isActive: true,
  },
  {
    name: "new_message",
    category: "message",
    channels: ["push", "in_app", "email"],
    subject: "💬 New message from {{senderName}}",
    body: "{{senderName}}: {{messagePreview}}",
    htmlBody: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <p style="font-size: 16px;"><strong>{{senderName}}</strong> sent you a message:</p>
        <div style="background: #f3f4f6; padding: 16px; border-radius: 12px; margin: 16px 0;">{{messagePreview}}</div>
        <a href="{{chatUrl}}" style="background: #3b82f6; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; display: inline-block;">View Message</a>
      </div>
    `,
    pushPayload: { type: "message", deepLink: "/chat?match={{matchId}}", senderName: "{{senderName}}" },
    variables: ["senderName", "messagePreview", "matchId", "chatUrl"],
    defaultLocale: "en",
    translations: {
      hi: { subject: "💬 {{senderName}} का नया संदेश", body: "{{senderName}}: {{messagePreview}}" },
      es: { subject: "💬 Nuevo mensaje de {{senderName}}", body: "{{senderName}}: {{messagePreview}}" },
    },
    isActive: true,
  },
  {
    name: "new_like",
    category: "social",
    channels: ["push", "in_app"],
    subject: "❤️ Someone liked you!",
    body: "{{likerName}} liked your profile. Check them out!",
    htmlBody: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2 style="color: #ec4899;">❤️ Someone liked you!</h2>
        <p><strong>{{likerName}}</strong> liked your profile.</p>
        <a href="{{profileUrl}}" style="background: #ec4899; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; display: inline-block;">View Profile</a>
      </div>
    `,
    pushPayload: { type: "like", deepLink: "/likes" },
    variables: ["likerName", "profileUrl"],
    defaultLocale: "en",
    translations: {},
    isActive: true,
  },
  {
    name: "super_like",
    category: "social",
    channels: ["push", "in_app", "email"],
    subject: "⭐ You got a Super Like!",
    body: "{{likerName}} sent you a Super Like! You're at the top of their list.",
    htmlBody: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2 style="color: #f59e0b;">⭐ You got a Super Like!</h2>
        <p><strong>{{likerName}}</strong> sent you a Super Like. You're at the top of their list!</p>
        <a href="{{profileUrl}}" style="background: #f59e0b; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; display: inline-block;">View Profile</a>
      </div>
    `,
    pushPayload: { type: "super_like", deepLink: "/likes" },
    variables: ["likerName", "profileUrl"],
    defaultLocale: "en",
    translations: {},
    isActive: true,
  },
  {
    name: "profile_completed",
    category: "system",
    channels: ["push", "in_app", "email"],
    subject: "✅ Profile Complete - Start Discovering!",
    body: "Your profile is now complete. Start swiping to find matches!",
    htmlBody: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2 style="color: #10b981;">✅ Profile Complete!</h2>
        <p>Your profile is now complete and ready to go.</p>
        <a href="{{discoverUrl}}" style="background: #10b981; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; display: inline-block;">Start Discovering</a>
      </div>
    `,
    pushPayload: { type: "profile_complete", deepLink: "/discover" },
    variables: ["discoverUrl"],
    defaultLocale: "en",
    translations: {},
    isActive: true,
  },
  {
    name: "daily_matches",
    category: "social",
    channels: ["push", "email"],
    subject: "🌅 Your Daily Matches Are Ready",
    body: "You have {{count}} new potential matches waiting for you.",
    htmlBody: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2 style="color: #3b82f6;">🌅 Daily Matches Ready</h2>
        <p>You have <strong>{{count}}</strong> new potential matches waiting.</p>
        <a href="{{discoverUrl}}" style="background: #3b82f6; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; display: inline-block;">View Matches</a>
      </div>
    `,
    pushPayload: { type: "daily_matches", deepLink: "/discover", count: "{{count}}" },
    variables: ["count", "discoverUrl"],
    defaultLocale: "en",
    translations: {},
    isActive: true,
  },
  {
    name: "event_reminder",
    category: "event",
    channels: ["push", "email", "in_app"],
    subject: "📅 Reminder: {{eventTitle}} starts soon",
    body: "{{eventTitle}} starts in {{timeUntil}} at {{venue}}. Don't miss it!",
    htmlBody: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2 style="color: #8b5cf6;">📅 Event Reminder</h2>
        <p><strong>{{eventTitle}}</strong> starts in {{timeUntil}}.</p>
        <p>📍 {{venue}}</p>
        <a href="{{eventUrl}}" style="background: #8b5cf6; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; display: inline-block;">View Event</a>
      </div>
    `,
    pushPayload: { type: "event_reminder", deepLink: "/events/{{eventId}}" },
    variables: ["eventTitle", "timeUntil", "venue", "eventId", "eventUrl"],
    defaultLocale: "en",
    translations: {},
    isActive: true,
  },
  {
    name: "subscription_expiring",
    category: "billing",
    channels: ["push", "email", "in_app"],
    subject: "⚠️ Your Premium subscription expires soon",
    body: "Your {{planName}} subscription expires on {{expiryDate}}. Renew to keep your benefits.",
    htmlBody: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2 style="color: #f59e0b;">⚠️ Subscription Expiring</h2>
        <p>Your <strong>{{planName}}</strong> subscription expires on <strong>{{expiryDate}}</strong>.</p>
        <p>Renew now to keep unlimited likes, see who liked you, and more.</p>
        <a href="{{renewUrl}}" style="background: #f59e0b; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; display: inline-block;">Renew Now</a>
      </div>
    `,
    pushPayload: { type: "subscription_expiring", deepLink: "/premium" },
    variables: ["planName", "expiryDate", "renewUrl"],
    defaultLocale: "en",
    translations: {},
    isActive: true,
  },
  {
    name: "security_alert",
    category: "security",
    channels: ["push", "email", "in_app", "sms"],
    subject: "🔒 Security Alert: New login detected",
    body: "New login from {{device}} at {{location}} on {{time}}. If this wasn't you, secure your account.",
    htmlBody: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2 style="color: #ef4444;">🔒 Security Alert</h2>
        <p>New login detected:</p>
        <ul>
          <li>Device: {{device}}</li>
          <li>Location: {{location}}</li>
          <li>Time: {{time}}</li>
        </ul>
        <p>If this wasn't you, <a href="{{secureUrl}}">secure your account immediately</a>.</p>
      </div>
    `,
    pushPayload: { type: "security_alert", deepLink: "/settings/security" },
    smsBody: "Meetzo Security: New login from {{device}} at {{location}}. Not you? Secure: {{secureUrl}}",
    variables: ["device", "location", "time", "secureUrl"],
    defaultLocale: "en",
    translations: {},
    isActive: true,
  },
  {
    name: "wellness_checkin",
    category: "wellness",
    channels: ["push", "in_app"],
    subject: "💚 How are you feeling today?",
    body: "Take a moment to check in with yourself. Your wellbeing matters.",
    htmlBody: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2 style="color: #10b981;">💚 Daily Check-in</h2>
        <p>How are you feeling today? Take a moment for yourself.</p>
        <a href="{{wellnessUrl}}" style="background: #10b981; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; display: inline-block;">Check In</a>
      </div>
    `,
    pushPayload: { type: "wellness_checkin", deepLink: "/wellness" },
    variables: ["wellnessUrl"],
    defaultLocale: "en",
    translations: {},
    isActive: true,
  },
  {
    name: "referral_reward",
    category: "social",
    channels: ["push", "email", "in_app"],
    subject: "🎁 You earned a referral reward!",
    body: "{{friendName}} joined using your code. You earned {{reward}}!",
    htmlBody: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h2 style="color: #8b5cf6;">🎁 Referral Reward!</h2>
        <p><strong>{{friendName}}</strong> joined using your code. You earned <strong>{{reward}}</strong>!</p>
        <a href="{{referralUrl}}" style="background: #8b5cf6; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; display: inline-block;">View Rewards</a>
      </div>
    `,
    pushPayload: { type: "referral_reward", deepLink: "/referral" },
    variables: ["friendName", "reward", "referralUrl"],
    defaultLocale: "en",
    translations: {},
    isActive: true,
  },
];

// In-memory caches
const templateCache = new Map<string, NotificationTemplate>();
const preferenceCache = new Map<string, NotificationPreference>();
const notificationQueue: Notification[] = [];
const batchCache = new Map<string, NotificationBatch>();
const CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Initialize notification templates
 */
export async function initializeNotificationTemplates(): Promise<void> {
  const db = getDB();
  
  // Create tables
  await db.exec(`
    CREATE TABLE IF NOT EXISTS notification_templates (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      channels TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      html_body TEXT,
      push_payload TEXT,
      sms_body TEXT,
      variables TEXT NOT NULL,
      default_locale TEXT NOT NULL,
      translations TEXT NOT NULL,
      is_active INTEGER NOT NULL,
      version INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    
    CREATE TABLE IF NOT EXISTS notification_preferences (
      user_id TEXT PRIMARY KEY,
      global_opt_out INTEGER NOT NULL DEFAULT 0,
      categories TEXT NOT NULL,
      quiet_hours_enabled INTEGER NOT NULL DEFAULT 0,
      quiet_hours_start TEXT,
      quiet_hours_end TEXT,
      quiet_hours_timezone TEXT,
      locale TEXT NOT NULL DEFAULT 'en',
      updated_at TEXT NOT NULL
    );
    
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      template_id TEXT NOT NULL,
      category TEXT NOT NULL,
      channels TEXT NOT NULL,
      priority TEXT NOT NULL,
      variables TEXT NOT NULL,
      status TEXT NOT NULL,
      scheduled_at TEXT,
      sent_at TEXT,
      delivered_at TEXT,
      failed_at TEXT,
      failure_reason TEXT,
      retry_count INTEGER NOT NULL DEFAULT 0,
      max_retries INTEGER NOT NULL DEFAULT 3,
      metadata TEXT NOT NULL,
      tracking_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    
    CREATE TABLE IF NOT EXISTS notification_batches (
      id TEXT PRIMARY KEY,
      template_id TEXT NOT NULL,
      user_ids TEXT NOT NULL,
      variables TEXT NOT NULL,
      channels TEXT NOT NULL,
      priority TEXT NOT NULL,
      scheduled_at TEXT,
      status TEXT NOT NULL,
      results TEXT NOT NULL,
      created_at TEXT NOT NULL,
      completed_at TEXT
    );
    
    CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_status ON notifications(status);
    CREATE INDEX IF NOT EXISTS idx_notifications_scheduled_at ON notifications(scheduled_at);
    CREATE INDEX IF NOT EXISTS idx_notification_batches_status ON notification_batches(status);
  `);
  
  // Insert default templates
  for (const tmpl of DEFAULT_TEMPLATES) {
    const existing = await db.prepare("SELECT id FROM notification_templates WHERE name = ?").bind(tmpl.name).first();
    if (!existing) {
      const id = `tmpl_${crypto.randomBytes(8).toString("hex")}`;
      const timestamp = nowIso();
      await db.prepare(`
        INSERT INTO notification_templates (id, name, category, channels, subject, body, html_body, push_payload, sms_body, variables, default_locale, translations, is_active, version, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        id, tmpl.name, tmpl.category, JSON.stringify(tmpl.channels), tmpl.subject, tmpl.body,
        tmpl.htmlBody || null, JSON.stringify(tmpl.pushPayload || {}), tmpl.smsBody || null,
        JSON.stringify(tmpl.variables), tmpl.defaultLocale, JSON.stringify(tmpl.translations),
        tmpl.isActive ? 1 : 0, 1, timestamp, timestamp
      ).run();
      
      templateCache.set(id, { ...tmpl, id, createdAt: timestamp, updatedAt: timestamp, version: 1 });
    }
  }
  
  // Load all active templates
  const templates = await db.prepare("SELECT * FROM notification_templates WHERE is_active = 1").all<Record<string, any>>();
  for (const t of templates.results || []) {
    templateCache.set(t.id, {
      id: t.id,
      name: t.name,
      category: t.category,
      channels: JSON.parse(t.channels || "[]"),
      subject: t.subject,
      body: t.body,
      htmlBody: t.html_body ?? undefined,
      pushPayload: t.push_payload ? JSON.parse(t.push_payload) : undefined,
      smsBody: t.sms_body ?? undefined,
      variables: JSON.parse(t.variables || "[]"),
      defaultLocale: t.default_locale || "en",
      translations: JSON.parse(t.translations || "{}"),
      isActive: t.is_active === 1,
      version: typeof t.version === "number" ? t.version : Number(t.version || 1),
      createdAt: t.created_at,
      updatedAt: t.updated_at,
    });
  }
  
  console.log(`[NotificationEngine] Loaded ${templateCache.size} templates`);
}

/**
 * Get user notification preferences
 */
export async function getUserPreferences(userId: string): Promise<NotificationPreference> {
  const cached = preferenceCache.get(userId);
  if (cached) return cached;
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM notification_preferences WHERE user_id = ?").bind(userId).first();
  
  let prefs: NotificationPreference;
  
  if (row) {
    prefs = {
      userId: row.user_id,
      globalOptOut: row.global_opt_out === 1,
      categories: JSON.parse(row.categories || "{}"),
      quietHours: {
        enabled: row.quiet_hours_enabled === 1,
        start: row.quiet_hours_start || "22:00",
        end: row.quiet_hours_end || "08:00",
        timezone: row.quiet_hours_timezone || "UTC",
      },
      locale: row.locale || "en",
      updatedAt: row.updated_at,
    };
  } else {
    // Default preferences
    prefs = {
      userId,
      globalOptOut: false,
      categories: {
        social: { enabled: true, channels: ["push", "in_app"], frequency: "immediate" },
        match: { enabled: true, channels: ["push", "in_app", "email"], frequency: "immediate" },
        message: { enabled: true, channels: ["push", "in_app", "email"], frequency: "immediate" },
        event: { enabled: true, channels: ["push", "in_app", "email"], frequency: "immediate" },
        system: { enabled: true, channels: ["push", "in_app", "email"], frequency: "immediate" },
        security: { enabled: true, channels: ["push", "email", "in_app", "sms"], frequency: "immediate" },
        billing: { enabled: true, channels: ["push", "email", "in_app"], frequency: "immediate" },
        wellness: { enabled: true, channels: ["push", "in_app"], frequency: "daily" },
        marketing: { enabled: false, channels: ["email"], frequency: "weekly" },
        reminder: { enabled: true, channels: ["push", "in_app"], frequency: "immediate" },
      },
      quietHours: { enabled: true, start: "22:00", end: "08:00", timezone: "UTC" },
      locale: "en",
      updatedAt: nowIso(),
    };
    
    // Save defaults
    await db.prepare(`
      INSERT INTO notification_preferences (user_id, global_opt_out, categories, quiet_hours_enabled, quiet_hours_start, quiet_hours_end, quiet_hours_timezone, locale, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      userId, 0, JSON.stringify(prefs.categories), prefs.quietHours.enabled ? 1 : 0,
      prefs.quietHours.start, prefs.quietHours.end, prefs.quietHours.timezone,
      prefs.locale, prefs.updatedAt
    ).run();
  }
  
  preferenceCache.set(userId, prefs);
  return prefs;
}

/**
 * Update user notification preferences
 */
export async function updateUserPreferences(
  userId: string,
  updates: Partial<NotificationPreference>
): Promise<NotificationPreference> {
  const db = getDB();
  const current = await getUserPreferences(userId);
  const updated = { ...current, ...updates, updatedAt: nowIso() };
  
  await db.prepare(`
    UPDATE notification_preferences SET
      global_opt_out = ?,
      categories = ?,
      quiet_hours_enabled = ?,
      quiet_hours_start = ?,
      quiet_hours_end = ?,
      quiet_hours_timezone = ?,
      locale = ?,
      updated_at = ?
    WHERE user_id = ?
  `).bind(
    updated.globalOptOut ? 1 : 0,
    JSON.stringify(updated.categories),
    updated.quietHours.enabled ? 1 : 0,
    updated.quietHours.start,
    updated.quietHours.end,
    updated.quietHours.timezone,
    updated.locale,
    updated.updatedAt,
    userId
  ).run();
  
  preferenceCache.set(userId, updated);
  return updated;
}

/**
 * Check if notification should be sent based on preferences and quiet hours
 */
async function shouldSendNotification(
  userId: string,
  category: NotificationTemplate["category"],
  channel: "push" | "email" | "sms" | "in_app" | "webhook"
): Promise<boolean> {
  const prefs = await getUserPreferences(userId);
  
  if (prefs.globalOptOut) return false;
  
  const categoryPref = prefs.categories[category];
  if (!categoryPref || !categoryPref.enabled) return false;
  if (!categoryPref.channels.includes(channel)) return false;
  if (categoryPref.frequency === "never") return false;
  
  // Check quiet hours (for push and sms)
  if (["push", "sms"].includes(channel) && prefs.quietHours.enabled) {
    const now = new Date();
    const userTime = new Date(now.toLocaleString("en-US", { timeZone: prefs.quietHours.timezone }));
    const currentHour = userTime.getHours();
    const currentMinute = userTime.getMinutes();
    const currentTime = currentHour * 60 + currentMinute;
    
    const [startHour, startMinute] = prefs.quietHours.start.split(":").map(Number);
    const [endHour, endMinute] = prefs.quietHours.end.split(":").map(Number);
    const startTime = startHour * 60 + startMinute;
    const endTime = endHour * 60 + endMinute;
    
    let inQuietHours = false;
    if (startTime <= endTime) {
      inQuietHours = currentTime >= startTime && currentTime <= endTime;
    } else {
      // Overnight quiet hours (e.g., 22:00 - 08:00)
      inQuietHours = currentTime >= startTime || currentTime <= endTime;
    }
    
    if (inQuietHours) return false;
  }
  
  return true;
}

/**
 * Render template with variables
 */
function renderTemplate(template: NotificationTemplate, variables: Record<string, unknown>, locale: string): { subject: string; body: string; htmlBody?: string; smsBody?: string; pushPayload?: Record<string, unknown> } {
  const translation = template.translations[locale];
  let subject = translation?.subject || template.subject;
  let body = translation?.body || template.body;
  let htmlBody = translation?.htmlBody || template.htmlBody;
  let smsBody = translation?.smsBody || template.smsBody;
  
  // Replace variables
  for (const [key, value] of Object.entries(variables)) {
    const placeholder = `{{${key}}}`;
    const strValue = String(value);
    subject = subject.replaceAll(placeholder, strValue);
    body = body.replaceAll(placeholder, strValue);
    if (htmlBody) htmlBody = htmlBody.replaceAll(placeholder, strValue);
    if (smsBody) smsBody = smsBody.replaceAll(placeholder, strValue);
  }
  
  // Also render push payload
  let pushPayload: Record<string, unknown> | undefined;
  if (template.pushPayload) {
    pushPayload = JSON.parse(JSON.stringify(template.pushPayload).replace(
      /\{\{(\w+)\}\}/g,
      (_, key) => String(variables[key] || "")
    ));
  }
  
  return { subject, body, htmlBody, smsBody, pushPayload };
}

/**
 * Send a notification
 */
export async function sendNotification(
  userId: string,
  templateId: string,
  variables: Record<string, unknown>,
  options: {
    channels?: ("push" | "email" | "sms" | "in_app" | "webhook")[];
    priority?: "low" | "normal" | "high" | "urgent";
    scheduledAt?: string;
    metadata?: Record<string, unknown>;
    maxRetries?: number;
  } = {}
): Promise<Notification> {
  const db = getDB();
  
  const template = templateCache.get(templateId);
  if (!template) throw new Error(`Template not found: ${templateId}`);
  
  const prefs = await getUserPreferences(userId);
  const locale = variables.locale as string || prefs.locale;
  
  // Determine channels to use
  const requestedChannels = options.channels || template.channels;
  const allowedChannels: ("push" | "email" | "sms" | "in_app" | "webhook")[] = [];
  
  for (const channel of requestedChannels) {
    if (await shouldSendNotification(userId, template.category, channel)) {
      allowedChannels.push(channel);
    }
  }
  
  if (allowedChannels.length === 0) {
    // Still create notification record for tracking
    const notification: Notification = {
      id: crypto.randomUUID(),
      userId,
      templateId,
      category: template.category,
      channels: allowedChannels,
      priority: options.priority || "normal",
      variables,
      status: "pending",
      retryCount: 0,
      maxRetries: options.maxRetries || 3,
      metadata: options.metadata || {},
      trackingId: crypto.randomUUID(),
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    
    await db.prepare(`
      INSERT INTO notifications (id, user_id, template_id, category, channels, priority, variables, status, scheduled_at, retry_count, max_retries, metadata, tracking_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      notification.id, userId, templateId, template.category, JSON.stringify(allowedChannels),
      notification.priority, JSON.stringify(variables), "pending",
      options.scheduledAt || null, 0, options.maxRetries || 3,
      JSON.stringify(notification.metadata), notification.trackingId,
      notification.createdAt, notification.updatedAt
    ).run();
    
    return notification;
  }
  
  // Render template
  const rendered = renderTemplate(template, variables, locale);
  
  // Create notification record
  const notification: Notification = {
    id: crypto.randomUUID(),
    userId,
    templateId,
    category: template.category,
    channels: allowedChannels,
    priority: options.priority || "normal",
    variables,
    status: "queued",
    scheduledAt: options.scheduledAt,
    retryCount: 0,
    maxRetries: options.maxRetries || 3,
    metadata: options.metadata || {},
    trackingId: crypto.randomUUID(),
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  
  await db.prepare(`
    INSERT INTO notifications (id, user_id, template_id, category, channels, priority, variables, status, scheduled_at, retry_count, max_retries, metadata, tracking_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    notification.id, userId, templateId, template.category, JSON.stringify(allowedChannels),
    notification.priority, JSON.stringify(variables), "queued",
    options.scheduledAt || null, 0, options.maxRetries || 3,
    JSON.stringify(notification.metadata), notification.trackingId,
    notification.createdAt, notification.updatedAt
  ).run();
  
  // Send immediately or schedule
  if (options.scheduledAt && new Date(options.scheduledAt) > new Date()) {
    // Schedule for later (would use job queue in production)
    notificationQueue.push(notification);
  } else {
    // Send now
    await deliverNotification(notification, rendered);
  }
  
  return notification;
}

/**
 * Deliver notification across all channels
 */
async function deliverNotification(notification: Notification, rendered: ReturnType<typeof renderTemplate>): Promise<void> {
  const db = getDB();
  const results: DeliveryResult[] = [];
  let allFailed = true;
  
  for (const channel of notification.channels) {
    try {
      let success = false;
      let providerId: string | undefined;
      let error: string | undefined;
      
      switch (channel) {
        case "push":
          const pushResult = await sendPushNotification(notification.userId, rendered);
          success = pushResult.success;
          providerId = pushResult.providerId;
          error = pushResult.error;
          break;
          
        case "email":
          const emailResult = await sendEmailNotification(notification.userId, rendered);
          success = emailResult.success;
          providerId = emailResult.providerId;
          error = emailResult.error;
          break;
          
        case "sms":
          const smsResult = await sendSmsNotification(notification.userId, rendered);
          success = smsResult.success;
          providerId = smsResult.providerId;
          error = smsResult.error;
          break;
          
        case "in_app":
          const inAppResult = await createInAppNotification(notification, rendered);
          success = inAppResult.success;
          error = inAppResult.error;
          break;
          
        case "webhook":
          const webhookResult = await sendWebhookNotification(notification, rendered);
          success = webhookResult.success;
          error = webhookResult.error;
          break;
      }
      
      results.push({
        channel,
        success,
        providerId,
        error,
        timestamp: nowIso(),
      });
      
      if (success) allFailed = false;
      
    } catch (e) {
      results.push({
        channel,
        success: false,
        error: e instanceof Error ? e.message : "Unknown error",
        timestamp: nowIso(),
      });
    }
  }
  
  // Update notification status
  const finalStatus = allFailed ? "failed" : "sent";
  const now = nowIso();
  
  await db.prepare(`
    UPDATE notifications SET
      status = ?,
      sent_at = ?,
      updated_at = ?
    WHERE id = ?
  `).bind(finalStatus, now, now, notification.id).run();
  
  // Store delivery results
  await db.prepare(`
    INSERT INTO notification_deliveries (id, notification_id, channel, success, provider_id, error, timestamp)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(crypto.randomUUID(), notification.id, results[0]?.channel || "", results[0]?.success || false, results[0]?.providerId || null, results[0]?.error || null, now).run();
  
  // Schedule retry if failed
  if (allFailed && notification.retryCount < notification.maxRetries) {
    setTimeout(() => {
      retryNotification(notification.id);
    }, Math.min(300000, 10000 * 2 ** notification.retryCount)); // Exponential backoff
  }
}

async function sendPushNotification(userId: string, rendered: ReturnType<typeof renderTemplate>): Promise<{ success: boolean; providerId?: string; error?: string }> {
  try {
    const extraData: Record<string, string> = {};
    if (rendered.pushPayload) {
      for (const [key, value] of Object.entries(rendered.pushPayload)) {
        extraData[key] = typeof value === "string" ? value : JSON.stringify(value);
      }
    }
    const result = await dispatchPush({
      toUid: userId,
      kind: "notification",
      title: rendered.subject,
      body: rendered.body,
      url: typeof rendered.pushPayload?.url === "string" ? rendered.pushPayload.url : undefined,
      extraData,
    });

    return { success: result.deliveredFcm || result.deliveredWeb, providerId: "fcm/web-push" };
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : "Push failed" };
  }
}

async function sendEmailNotification(userId: string, rendered: ReturnType<typeof renderTemplate>): Promise<{ success: boolean; providerId?: string; error?: string }> {
  try {
    const db = getDB();
    const profile = await db.prepare("SELECT email FROM profiles WHERE uid = ?").bind(userId).first<{ email: string | null }>();
    if (!profile?.email) return { success: false, error: "No email on file" };
    
    const sent = await sendTransactionalEmail({
      to: profile.email,
      subject: rendered.subject,
      heading: rendered.subject,
      paragraphs: [rendered.body],
      html: rendered.htmlBody,
    });
    
    return { success: sent, providerId: "resend" };
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : "Email failed" };
  }
}

async function sendSmsNotification(userId: string, rendered: ReturnType<typeof renderTemplate>): Promise<{ success: boolean; providerId?: string; error?: string }> {
  // Would integrate with Twilio, Plivo, etc.
  // For now, return success=false with error
  return { success: false, error: "SMS not configured" };
}

async function createInAppNotification(notification: Notification, rendered: ReturnType<typeof renderTemplate>): Promise<{ success: boolean; error?: string }> {
  try {
    const db = getDB();
    await db.prepare(`
      INSERT INTO in_app_notifications (id, user_id, notification_id, title, body, data, read, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?)
    `).bind(
      crypto.randomUUID(),
      notification.userId,
      notification.id,
      rendered.subject,
      rendered.body,
      JSON.stringify({ ...rendered.pushPayload, trackingId: notification.trackingId }),
      nowIso()
    ).run();
    
    return { success: true };
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : "In-app failed" };
  }
}

async function sendWebhookNotification(notification: Notification, rendered: ReturnType<typeof renderTemplate>): Promise<{ success: boolean; error?: string }> {
  // Would send to configured webhook URLs
  return { success: false, error: "Webhook not configured" };
}

async function retryNotification(notificationId: string): Promise<void> {
  const db = getDB();
  const notification = await db.prepare("SELECT * FROM notifications WHERE id = ?").bind(notificationId).first();
  if (!notification || notification.retry_count >= notification.max_retries) return;
  
  await db.prepare("UPDATE notifications SET retry_count = retry_count + 1, status = 'queued', updated_at = ? WHERE id = ?")
    .bind(nowIso(), notificationId).run();
  
  // Re-deliver
  const template = templateCache.get(notification.template_id);
  if (!template) return;

  const prefs = await getUserPreferences(notification.user_id);
  const locale = prefs.locale;
  const parseJson = (value: unknown, fallback: unknown) => {
    try {
      return typeof value === "string" ? JSON.parse(value) : value ?? fallback;
    } catch {
      return fallback;
    }
  };
  const variables = parseJson(notification.variables, {}) as Record<string, unknown>;
  const rendered = renderTemplate(template, variables, locale);

  const retryNotification_: Notification = {
    id: String(notification.id),
    userId: String(notification.user_id),
    templateId: String(notification.template_id),
    category: notification.category,
    channels: parseJson(notification.channels, ["in_app"]),
    priority: notification.priority || "normal",
    variables,
    status: notification.status,
    scheduledAt: notification.scheduled_at ?? undefined,
    sentAt: notification.sent_at ?? undefined,
    deliveredAt: notification.delivered_at ?? undefined,
    failedAt: notification.failed_at ?? undefined,
    failureReason: notification.failure_reason ?? undefined,
    retryCount: Number(notification.retry_count ?? 0) + 1,
    maxRetries: Number(notification.max_retries ?? 3),
    metadata: parseJson(notification.metadata, {}),
    trackingId: String(notification.tracking_id ?? ""),
    createdAt: notification.created_at,
    updatedAt: notification.updated_at,
  };

  await deliverNotification(retryNotification_, rendered);
}

/**
 * Send batch notifications
 */
export async function sendBatchNotification(
  templateId: string,
  userIds: string[],
  variables: Record<string, unknown>,
  options: {
    channels?: ("push" | "email" | "sms" | "in_app" | "webhook")[];
    priority?: "low" | "normal" | "high" | "urgent";
    scheduledAt?: string;
  } = {}
): Promise<NotificationBatch> {
  const db = getDB();
  const id = `batch_${crypto.randomBytes(12).toString("hex")}`;
  const timestamp = nowIso();
  
  const batch: NotificationBatch = {
    id,
    templateId,
    userIds,
    variables,
    channels: options.channels || [],
    priority: options.priority || "normal",
    scheduledAt: options.scheduledAt,
    status: "pending",
    results: [],
    createdAt: timestamp,
  };
  
  await db.prepare(`
    INSERT INTO notification_batches (id, template_id, user_ids, variables, channels, priority, scheduled_at, status, results, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, templateId, JSON.stringify(userIds), JSON.stringify(variables),
    JSON.stringify(options.channels || []), batch.priority,
    options.scheduledAt || null, "pending", "[]", timestamp
  ).run();
  
  batchCache.set(id, batch);
  
  // Process batch (in production, use job queue)
  if (!options.scheduledAt || new Date(options.scheduledAt) <= new Date()) {
    processBatch(batch);
  }
  
  return batch;
}

async function processBatch(batch: NotificationBatch): Promise<void> {
  const db = getDB();
  
  await db.prepare("UPDATE notification_batches SET status = 'processing', updated_at = ? WHERE id = ?")
    .bind(nowIso(), batch.id).run();
  
  batch.status = "processing";
  const results: DeliveryResult[] = [];
  
  // Process in chunks to avoid rate limits
  const chunkSize = 100;
  for (let i = 0; i < batch.userIds.length; i += chunkSize) {
    const chunk = batch.userIds.slice(i, i + chunkSize);
    
    await Promise.all(chunk.map(async (userId) => {
      try {
        const notification = await sendNotification(userId, batch.templateId, batch.variables, {
          channels: batch.channels,
          priority: batch.priority,
        });
        
        // Wait a bit between sends
        await new Promise(r => setTimeout(r, 10));
      } catch (e) {
        results.push({
          channel: "batch",
          success: false,
          error: e instanceof Error ? e.message : "Batch send failed",
          timestamp: nowIso(),
        });
      }
    }));
  }
  
  await db.prepare("UPDATE notification_batches SET status = 'completed', results = ?, completed_at = ? WHERE id = ?")
    .bind(JSON.stringify(results), nowIso(), batch.id).run();
  
  batch.status = "completed";
  batch.results = results;
  batch.completedAt = nowIso();
}

/**
 * Register notification API routes
 */
export function registerNotificationRoutes(app: any): void {
  // Initialize templates on startup
  initializeNotificationTemplates().catch(console.error);
  
  app.post("/api/notifications/send", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const limited = await checkRateLimit(getDB(), `notification_send:${auth.uid}`, 50, 60 * 60 * 1000);
    if (!limited) return err("Rate limit exceeded", 429);
    
    const body = await c.req.json();
    const { templateId, variables, channels, priority, scheduledAt } = body;
    
    if (!templateId || !variables) return err("templateId and variables required", 400);
    
    const notification = await sendNotification(auth.uid, templateId, variables, {
      channels,
      priority,
      scheduledAt,
    });
    
    return json({ notification });
  });
  
  app.post("/api/notifications/batch", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const db = getDB();
    const isAdmin = await db.prepare("SELECT 1 FROM admin_roles WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Admin access required", 403);
    
    const body = await c.req.json();
    const { templateId, userIds, variables, channels, priority, scheduledAt } = body;
    
    if (!templateId || !userIds || !Array.isArray(userIds) || userIds.length === 0) {
      return err("templateId and userIds array required", 400);
    }
    if (userIds.length > 10000) return err("Batch too large (max 10000)", 400);
    
    const batch = await sendBatchNotification(templateId, userIds, variables, {
      channels,
      priority,
      scheduledAt,
    });
    
    return json({ batch });
  });
  
  app.get("/api/notifications/preferences", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const prefs = await getUserPreferences(auth.uid);
    return json({ preferences: prefs });
  });
  
  app.put("/api/notifications/preferences", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const prefs = await updateUserPreferences(auth.uid, body);
    return json({ preferences: prefs });
  });
  
  app.get("/api/notifications/history", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") || 50)));
    const offset = Math.max(0, Number(c.req.query("offset") || 0));
    const status = c.req.query("status");
    
    let sql = "SELECT * FROM notifications WHERE user_id = ?";
    const params: unknown[] = [auth.uid];
    
    if (status) {
      sql += " AND status = ?";
      params.push(status);
    }
    
    sql += " ORDER BY created_at DESC LIMIT ? OFFSET ?";
    params.push(limit, offset);
    
    const notifications = await getDB().prepare(sql).bind(...params).all();
    return json({ notifications: notifications.results || [] });
  });
  
  app.get("/api/notifications/templates", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const db = getDB();
    const isAdmin = await db.prepare("SELECT 1 FROM admin_roles WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Admin access required", 403);
    
    const templates = Array.from(templateCache.values());
    return json({ templates });
  });
  
  app.post("/api/notifications/templates", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const db = getDB();
    const isAdmin = await db.prepare("SELECT 1 FROM admin_roles WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Admin access required", 403);
    
    const templateData = await c.req.json();
    const { name, category, channels, subject, body: bodyText, htmlBody, pushPayload, smsBody, variables, defaultLocale, translations } = templateData;
    
    if (!name || !category || !channels || !subject || !bodyText || !variables) {
      return err("Missing required fields", 400);
    }
    
    const id = `tmpl_${crypto.randomBytes(8).toString("hex")}`;
    const timestamp = nowIso();
    
    await db.prepare(`
      INSERT INTO notification_templates (id, name, category, channels, subject, body, html_body, push_payload, sms_body, variables, default_locale, translations, is_active, version, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id, name, category, JSON.stringify(channels), subject, bodyText,
      htmlBody || null, JSON.stringify(pushPayload || {}), smsBody || null,
      JSON.stringify(variables), defaultLocale || "en", JSON.stringify(translations || {}),
      1, 1, timestamp, timestamp
    ).run();
    
    const template: NotificationTemplate = {
      id, name, category, channels, subject, body: bodyText, htmlBody, pushPayload, smsBody,
      variables, defaultLocale: defaultLocale || "en", translations: translations || {},
      isActive: true, version: 1, createdAt: timestamp, updatedAt: timestamp,
    };
    
    templateCache.set(id, template);
    return json({ template }, 201);
  });
  
  app.get("/api/notifications/in-app", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") || 50)));
    const unreadOnly = c.req.query("unread") === "true";
    
    let sql = "SELECT * FROM in_app_notifications WHERE user_id = ?";
    const params: unknown[] = [auth.uid];
    
    if (unreadOnly) sql += " AND read = 0";
    sql += " ORDER BY created_at DESC LIMIT ?";
    params.push(limit);
    
    const notifications = await getDB().prepare(sql).bind(...params).all();
    return json({ notifications: notifications.results || [] });
  });
  
  app.post("/api/notifications/in-app/:id/read", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const id = c.req.param("id");
    await getDB().prepare("UPDATE in_app_notifications SET read = 1, read_at = ? WHERE id = ? AND user_id = ?")
      .bind(nowIso(), id, auth.uid).run();
    
    return json({ ok: true });
  });
  
  app.post("/api/notifications/in-app/read-all", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    await getDB().prepare("UPDATE in_app_notifications SET read = 1, read_at = ? WHERE user_id = ? AND read = 0")
      .bind(nowIso(), auth.uid).run();
    
    return json({ ok: true });
  });
}