// Admin console ecosystem helpers.
//
// Everything here is deliberately small and data-driven so the console can add
// a setting, permission or template without another schema change. The API
// handlers in api.ts stay the only place that knows how a request is shaped;
// this module owns the defaults, persistence and enforcement primitives.

import { nowIso } from "../shared/common.js";
import type { D1DatabaseAdapter } from "./env.js";

export type AdminRole = "owner" | "admin" | "manager" | "viewer";

export const ADMIN_ROLES: AdminRole[] = ["owner", "admin", "manager", "viewer"];

// ---------------------------------------------------------------------------
// Permissions
// ---------------------------------------------------------------------------

export const PERMISSION_DEFINITIONS = [
  { key: "overview.view", label: "View overview", group: "Overview" },
  { key: "analytics.view", label: "View analytics", group: "Overview" },

  { key: "users.view", label: "View members", group: "Community" },
  { key: "users.moderate", label: "Warn / ban members", group: "Community" },
  { key: "users.export", label: "Export member data", group: "Community" },

  { key: "verifications.view", label: "View verification queue", group: "Moderation" },
  { key: "verifications.manage", label: "Approve / reject verification", group: "Moderation" },
  { key: "reports.view", label: "View reports", group: "Moderation" },
  { key: "reports.manage", label: "Resolve / dismiss reports", group: "Moderation" },
  { key: "appeals.view", label: "View appeals", group: "Moderation" },
  { key: "appeals.manage", label: "Resolve / dismiss appeals", group: "Moderation" },
  { key: "feedback.view", label: "View feedback", group: "Moderation" },
  { key: "feedback.manage", label: "Reply / dismiss feedback", group: "Moderation" },

  { key: "payments.view", label: "View payments", group: "Operations" },
  { key: "payments.export", label: "Export payments", group: "Operations" },
  { key: "payments.refund", label: "Refund & revoke purchases", group: "Operations" },
  { key: "email.send", label: "Send broadcasts", group: "Operations" },
  { key: "email.templates", label: "Manage email templates", group: "Operations" },
  { key: "coupons.manage", label: "Manage coupons", group: "Operations" },

  { key: "settings.view", label: "View settings", group: "Configuration" },
  { key: "settings.manage", label: "Change business settings", group: "Configuration" },
  { key: "branding.manage", label: "Change branding & announcement", group: "Configuration" },

  { key: "team.view", label: "View team", group: "Access" },
  { key: "team.manage", label: "Grant / revoke access", group: "Access" },
  { key: "permissions.manage", label: "Change permission matrix", group: "Access" },
  { key: "audit.view", label: "View audit log", group: "Access" },
  { key: "apiKeys.view", label: "View admin API keys", group: "Access" },
  { key: "apiKeys.manage", label: "Create, rotate & revoke admin API keys", group: "Access" },
  { key: "apiKeys.fullAccess", label: "Mint complete-access admin API keys", group: "Access" },

  { key: "governance.view", label: "View data governance & DSARs", group: "Governance" },
  { key: "governance.manage", label: "Manage DSARs, retention & legal holds", group: "Governance" },
  { key: "content.view", label: "View content, prompts & venues", group: "Content & Relationships" },
  { key: "content.moderate", label: "Moderate prompts, venues & couple spaces", group: "Content & Relationships" },
  { key: "observability.view", label: "View SLOs, health, traces & logs", group: "Reliability" },
  { key: "observability.manage", label: "Manage alert rules & acknowledge alerts", group: "Reliability" },
  { key: "economy.view", label: "View virtual economy & spotlights", group: "Economy" },
  { key: "economy.manage", label: "Manage currencies & grant spotlights", group: "Economy" },
  { key: "ecosystem.view", label: "View ecosystem command center", group: "Ecosystem" },
  { key: "ecosystem.manage", label: "Manage ecosystem flags, workers & ops", group: "Ecosystem" },
  { key: "safety.manage", label: "Manage safety incidents & threat scans", group: "Moderation" },
] as const;

export type PermissionKey = (typeof PERMISSION_DEFINITIONS)[number]["key"];

const ALL_PERMISSIONS = PERMISSION_DEFINITIONS.map((p) => p.key) as PermissionKey[];

function allPermissions(allowed: boolean): Record<string, boolean> {
  return Object.fromEntries(ALL_PERMISSIONS.map((key) => [key, allowed]));
}

/** Built-in matrix. The owner is always full-access and is never overridable. */
export const DEFAULT_ROLE_PERMISSIONS: Record<AdminRole, Record<string, boolean>> = {
  owner: allPermissions(true),
  // Admins run every console surface except minting complete-access keys:
  // those are owner-only so a delegated admin can never escalate to owner.
  admin: { ...allPermissions(true), "apiKeys.fullAccess": false },
  manager: {
    ...allPermissions(false),
    "overview.view": true,
    "analytics.view": true,
    "users.view": true,
    "users.moderate": true,
    "verifications.view": true,
    "verifications.manage": true,
    "reports.view": true,
    "reports.manage": true,
    "appeals.view": true,
    "appeals.manage": true,
    "feedback.view": true,
    "feedback.manage": true,
    "payments.view": true,
    "settings.view": true,
    "team.view": true,
    "governance.view": true,
    "content.view": true,
    "content.moderate": true,
    "observability.view": true,
    "economy.view": true,
    "ecosystem.view": true,
    "safety.manage": true,
  },
  viewer: {
    ...allPermissions(false),
    "overview.view": true,
    "analytics.view": true,
    "users.view": true,
    "verifications.view": true,
    "reports.view": true,
    "appeals.view": true,
    "feedback.view": true,
    "payments.view": true,
    "settings.view": true,
    "governance.view": true,
    "content.view": true,
    "observability.view": true,
    "economy.view": true,
    "ecosystem.view": true,
  },
};

export function isPermissionKey(value: string): value is PermissionKey {
  return (ALL_PERMISSIONS as string[]).includes(value);
}

export async function resolvePermissions(
  db: D1DatabaseAdapter,
  role: AdminRole | string,
): Promise<Record<string, boolean>> {
  const normalized = (ADMIN_ROLES as string[]).includes(role) ? (role as AdminRole) : "viewer";
  const base: Record<string, boolean> = { ...DEFAULT_ROLE_PERMISSIONS[normalized] };
  // The owner is configured through the environment allowlist; no matrix row
  // may ever take a capability away from them.
  if (normalized === "owner") return base;
  try {
    const rows = await db
      .prepare("SELECT permission, allowed FROM admin_permissions WHERE role = ?")
      .bind(normalized)
      .all<{ permission: string; allowed: number }>();
    for (const row of rows.results || []) {
      if (row.permission in base) base[row.permission] = Number(row.allowed) === 1;
    }
  } catch {
    // Table missing on an old database: built-in defaults still apply.
  }
  return base;
}

export async function hasPermission(
  db: D1DatabaseAdapter,
  role: AdminRole | string,
  permission: PermissionKey,
): Promise<boolean> {
  if (role === "owner") return true;
  const permissions = await resolvePermissions(db, role);
  return permissions[permission] === true;
}

// ---------------------------------------------------------------------------
// Settings sections (JSON documents, one row per section)
// ---------------------------------------------------------------------------

export interface AnnouncementSettings {
  enabled: boolean;
  text: string;
  level: "info" | "warn" | "critical";
  link: string;
  expiresAt: string;
}

export interface BusinessSettings {
  maintenanceMode: boolean;
  signupOpen: boolean;
  verificationRequired: boolean;
  autoBanReportThreshold: number;
  supportSlaHours: number;
  premiumEnabled: boolean;
  broadcastDailyLimit: number;
  announcement: AnnouncementSettings;
}

export interface BrandingSettings {
  productName: string;
  supportEmail: string;
  accentColor: string;
  emailFooter: string;
  logoUrl: string;
}

export interface ConsoleDefaults {
  defaultSection: string;
  pageSize: number;
  density: "compact" | "comfortable" | "spacious";
  autoRefreshSeconds: number;
}

export const DEFAULT_BUSINESS_SETTINGS: BusinessSettings = {
  maintenanceMode: false,
  signupOpen: true,
  verificationRequired: false,
  autoBanReportThreshold: 0,
  supportSlaHours: 48,
  premiumEnabled: true,
  broadcastDailyLimit: 10,
  announcement: { enabled: false, text: "", level: "info", link: "", expiresAt: "" },
};

export const DEFAULT_BRANDING_SETTINGS: BrandingSettings = {
  productName: "Meetzo",
  supportEmail: "support@meetzo.online",
  accentColor: "#C9A227",
  emailFooter: "— Meetzo Team",
  logoUrl: "",
};

export const DEFAULT_CONSOLE_SETTINGS: ConsoleDefaults = {
  defaultSection: "dashboard",
  pageSize: 25,
  density: "comfortable",
  autoRefreshSeconds: 0,
};

const SETTINGS_KEYS = ["business", "branding", "console"] as const;
export type SettingsKey = (typeof SETTINGS_KEYS)[number];

const SETTINGS_DEFAULTS: Record<SettingsKey, unknown> = {
  business: DEFAULT_BUSINESS_SETTINGS,
  branding: DEFAULT_BRANDING_SETTINGS,
  console: DEFAULT_CONSOLE_SETTINGS,
};

export function isSettingsKey(value: string): value is SettingsKey {
  return (SETTINGS_KEYS as readonly string[]).includes(value);
}

export async function getSettingsSection<T>(db: D1DatabaseAdapter, key: SettingsKey): Promise<T> {
  const fallback = SETTINGS_DEFAULTS[key] as T;
  try {
    const row = await db.prepare("SELECT value FROM admin_settings WHERE key = ?").bind(key).first<{ value: string }>();
    if (!row?.value) return fallback;
    const parsed = JSON.parse(row.value) as Partial<T>;
    if (!parsed || typeof parsed !== "object") return fallback;
    // Merge so a field added after a section was last saved still gets a value.
    return { ...(fallback as object), ...(parsed as object) } as T;
  } catch {
    return fallback;
  }
}

export async function getAllSettings(db: D1DatabaseAdapter): Promise<{
  business: BusinessSettings;
  branding: BrandingSettings;
  console: ConsoleDefaults;
}> {
  const [business, branding, consoleDefaults] = await Promise.all([
    getSettingsSection<BusinessSettings>(db, "business"),
    getSettingsSection<BrandingSettings>(db, "branding"),
    getSettingsSection<ConsoleDefaults>(db, "console"),
  ]);
  return { business, branding, console: consoleDefaults };
}

export async function saveSettingsSection(
  db: D1DatabaseAdapter,
  key: SettingsKey,
  value: unknown,
  actorUid: string,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO admin_settings (key, value, updated_by, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`,
    )
    .bind(key, JSON.stringify(value ?? {}), actorUid, nowIso())
    .run();
}

/** Clamp values that flow into the UI or the mailer. */
export function sanitizeBusinessSettings(input: Partial<BusinessSettings>): BusinessSettings {
  const base = { ...DEFAULT_BUSINESS_SETTINGS, ...input };
  const announcement = { ...DEFAULT_BUSINESS_SETTINGS.announcement, ...(input.announcement || {}) };
  return {
    maintenanceMode: Boolean(base.maintenanceMode),
    signupOpen: Boolean(base.signupOpen),
    verificationRequired: Boolean(base.verificationRequired),
    autoBanReportThreshold: Math.max(0, Math.min(100, Number(base.autoBanReportThreshold) || 0)),
    supportSlaHours: Math.max(1, Math.min(720, Number(base.supportSlaHours) || 48)),
    premiumEnabled: Boolean(base.premiumEnabled),
    broadcastDailyLimit: Math.max(1, Math.min(100, Number(base.broadcastDailyLimit) || 10)),
    announcement: {
      enabled: Boolean(announcement.enabled),
      text: String(announcement.text || "").slice(0, 300),
      level: ["info", "warn", "critical"].includes(announcement.level) ? announcement.level : "info",
      link: String(announcement.link || "").slice(0, 500),
      expiresAt: String(announcement.expiresAt || "").slice(0, 40),
    },
  };
}

export function sanitizeBrandingSettings(input: Partial<BrandingSettings>): BrandingSettings {
  const base = { ...DEFAULT_BRANDING_SETTINGS, ...input };
  return {
    productName: String(base.productName || "Meetzo").slice(0, 60) || "Meetzo",
    supportEmail: String(base.supportEmail || "").slice(0, 160),
    accentColor: /^#[0-9a-fA-F]{6}$/.test(String(base.accentColor || "")) ? String(base.accentColor) : "#C9A227",
    emailFooter: String(base.emailFooter || "").slice(0, 300),
    logoUrl: String(base.logoUrl || "").slice(0, 500),
  };
}

export function sanitizeConsoleDefaults(input: Partial<ConsoleDefaults>): ConsoleDefaults {
  const base = { ...DEFAULT_CONSOLE_SETTINGS, ...input };
  return {
    defaultSection: String(base.defaultSection || "dashboard").slice(0, 40),
    pageSize: Math.max(10, Math.min(200, Number(base.pageSize) || 25)),
    density: ["compact", "comfortable", "spacious"].includes(base.density) ? base.density : "comfortable",
    autoRefreshSeconds: Math.max(0, Math.min(600, Number(base.autoRefreshSeconds) || 0)),
  };
}

// ---------------------------------------------------------------------------
// Audit trail
// ---------------------------------------------------------------------------

export interface AuditEntryInput {
  actorUid: string;
  actorRole?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  detail?: string | null;
}

export async function recordAudit(db: D1DatabaseAdapter, entry: AuditEntryInput): Promise<void> {
  try {
    await db
      .prepare(
        `INSERT INTO admin_audit_log
           (actor_uid, actor_role, action, target_type, target_id, detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        entry.actorUid,
        entry.actorRole ?? null,
        entry.action,
        entry.targetType ?? null,
        entry.targetId != null ? String(entry.targetId) : null,
        entry.detail ? entry.detail.slice(0, 2000) : null,
        nowIso(),
      )
      .run();
  } catch (err) {
    // Never fail the admin operation because its audit row could not be
    // written; the log is important, not transactional.
    console.warn("[admin] audit write failed:", err instanceof Error ? err.message : err);
  }
}

// ---------------------------------------------------------------------------
// Email templates
// ---------------------------------------------------------------------------

export interface EmailTemplate {
  id: string;
  name: string;
  category: string;
  subject: string;
  body: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

const DEFAULT_TEMPLATES: Array<Omit<EmailTemplate, "id" | "createdBy" | "createdAt" | "updatedAt">> = [
  {
    name: "Warm welcome",
    category: "onboarding",
    subject: "Welcome to {{product}}, {{name}}",
    body:
      "Hi {{name}},\n\nWelcome to {{product}} — we are glad you are here.\n\nComplete your profile, add a clear photo and tell us what you are looking for. Your first matches are waiting.\n\nIf you need anything, reply to this email.\n\n{{footer}}",
  },
  {
    name: "Finish your profile",
    category: "onboarding",
    subject: "{{name}}, your profile is almost ready",
    body:
      "Hi {{name}},\n\nYour {{product}} profile is missing a few details, and complete profiles get far more matches.\n\nOpen the app and add the missing bits — it takes less than a minute.\n\n{{footer}}",
  },
  {
    name: "Verification approved",
    category: "verification",
    subject: "You are verified on {{product}}",
    body:
      "Hi {{name}},\n\nGood news — your photo verification is approved. Your profile now shows the verified badge.\n\n{{footer}}",
  },
  {
    name: "Verification needs another try",
    category: "verification",
    subject: "Let us try that verification photo again",
    body:
      "Hi {{name}},\n\nWe could not approve your verification photo. Please retake it in good light, facing the camera, with your whole face visible.\n\nYou can retry from Profile → Verification.\n\n{{footer}}",
  },
  {
    name: "Policy reminder",
    category: "moderation",
    subject: "A reminder about community guidelines",
    body:
      "Hi {{name}},\n\nWe reviewed activity on your account and want to remind you of our community guidelines. Please keep conversations respectful so {{product}} stays a safe place for everyone.\n\n{{footer}}",
  },
  {
    name: "Maintenance notice",
    category: "announcement",
    subject: "Scheduled maintenance on {{product}}",
    body:
      "Hi {{name}},\n\n{{product}} will be briefly unavailable while we ship improvements. We expect to be back shortly.\n\nThanks for your patience.\n\n{{footer}}",
  },
  {
    name: "We miss you",
    category: "re-engagement",
    subject: "New people joined {{product}} this week",
    body:
      "Hi {{name}},\n\nThere are new profiles near you on {{product}}. Come see who is waiting.\n\n{{footer}}",
  },
];

export async function ensureDefaultTemplates(db: D1DatabaseAdapter): Promise<void> {
  try {
    const row = await db.prepare("SELECT COUNT(*) AS c FROM admin_email_templates").first<{ c: number }>();
    if (Number(row?.c ?? 0) > 0) return;
    for (const template of DEFAULT_TEMPLATES) {
      await db
        .prepare(
          `INSERT INTO admin_email_templates
             (id, name, category, subject, body, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`,
        )
        .bind(crypto.randomUUID(), template.name, template.category, template.subject, template.body, nowIso(), nowIso())
        .run();
    }
  } catch {
    // A database without the table simply has no starter templates.
  }
}

// ---------------------------------------------------------------------------
// Coupons
// ---------------------------------------------------------------------------

export interface AdminCoupon {
  code: string;
  discountPercent: number;
  description: string;
  minAmountPaise: number | null;
  planTypes: Array<"subscription" | "consumable"> | null;
  expiresAt: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

interface CouponRow {
  code: string;
  discount_percent: number;
  description: string;
  min_amount_paise: number | null;
  plan_types: string | null;
  expires_at: string | null;
  active: number;
  created_at: string;
  updated_at: string;
}

function mapCouponRow(row: CouponRow): AdminCoupon {
  let planTypes: AdminCoupon["planTypes"] = null;
  if (row.plan_types) {
    try {
      const parsed = JSON.parse(row.plan_types);
      if (Array.isArray(parsed)) {
        planTypes = parsed.filter((v): v is "subscription" | "consumable" => v === "subscription" || v === "consumable");
      }
    } catch {
      planTypes = null;
    }
  }
  return {
    code: row.code,
    discountPercent: Number(row.discount_percent),
    description: row.description || "",
    minAmountPaise: row.min_amount_paise != null ? Number(row.min_amount_paise) : null,
    planTypes,
    expiresAt: row.expires_at,
    active: Number(row.active) === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listCoupons(db: D1DatabaseAdapter): Promise<AdminCoupon[]> {
  try {
    const rows = await db
      .prepare("SELECT * FROM admin_coupons ORDER BY active DESC, created_at DESC")
      .all<CouponRow>();
    return (rows.results || []).map(mapCouponRow);
  } catch {
    return [];
  }
}

/**
 * Coupon check used by billing.
 *
 * The database catalogue is the only source of truth whenever the table can be
 * read, so a coupon created, changed, paused or **deleted** in the console
 * takes effect immediately.
 *
 * The static catalogue is a fallback for the one case the database cannot
 * answer: the table itself is missing, because the migration has not run yet.
 * It used to be a fallback for a *missing code* as well, and that made the
 * console's delete button a no-op — deleting WELCOME2026 removed the row, the
 * lookup found nothing, and the static copy handed the discount straight
 * back. A code that is not in the table is a code that does not exist.
 */
export async function validateCouponFromDb(
  db: D1DatabaseAdapter,
  code: string,
  planType?: "subscription" | "consumable",
  amountPaise?: number,
): Promise<{ valid: boolean; code?: string; discountPercent?: number; description?: string; error?: string }> {
  const normalized = (code || "").trim().toUpperCase();
  if (!normalized) return { valid: false, error: "Please enter a promo code." };

  let row: CouponRow | undefined;
  try {
    row = await db.prepare("SELECT * FROM admin_coupons WHERE code = ?").bind(normalized).first<CouponRow>();
  } catch {
    // The table is absent — the migration has not run. Fall back to the static
    // catalogue, which is the only answer available.
    const { validateCoupon } = await import("../shared/coupons.js");
    return validateCoupon(normalized, planType, amountPaise);
  }

  if (!row) return { valid: false, error: "Invalid or expired promo code." };

  const coupon = mapCouponRow(row);
  if (!coupon.active) return { valid: false, error: "Invalid or expired promo code." };
  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < Date.now()) {
    return { valid: false, error: "This promo code has expired." };
  }
  if (planType && coupon.planTypes && !coupon.planTypes.includes(planType)) {
    return { valid: false, error: "This promo code is only valid for subscriptions." };
  }
  if (amountPaise != null && coupon.minAmountPaise != null && amountPaise < coupon.minAmountPaise) {
    return {
      valid: false,
      error: `This promo code requires a minimum purchase of ₹${Math.ceil(coupon.minAmountPaise / 100)}.`,
    };
  }
  return {
    valid: true,
    code: coupon.code,
    discountPercent: coupon.discountPercent,
    description: coupon.description,
  };
}
