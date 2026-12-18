import {
  Accessibility,
  Activity,
  BarChart3,
  Beaker,
  Bell,
  DatabaseBackup,
  Flag,
  Gauge,
  Gavel,
  Gift,
  HeartPulse,
  Images,
  KeyRound,
  LayoutDashboard,
  Lock,
  Mail,
  MessageSquare,
  ScrollText,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Undo2,
  UserCog,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

/* ────────────────────────────────────────────────────────────────────────────
   Console identity, permissions and navigation
   ──────────────────────────────────────────────────────────────────────────── */

export type AdminRole = "owner" | "admin" | "manager" | "viewer";

export const ADMIN_ROLES: AdminRole[] = ["owner", "admin", "manager", "viewer"];

export const ROLE_LABEL: Record<AdminRole, string> = {
  owner: "Owner",
  admin: "Administrator",
  manager: "Manager",
  viewer: "Viewer",
};

export const ROLE_TONE: Record<AdminRole, Tone> = {
  owner: "gold",
  admin: "info",
  manager: "violet",
  viewer: "neutral",
};

export const ROLE_DESCRIPTION: Record<AdminRole, string> = {
  owner: "Full control including team management. Configured through ADMIN_UIDS.",
  admin: "Full console: moderation, payments, broadcasts, settings and team access.",
  manager: "Moderation and triage: verifications, reports, appeals, feedback and member actions.",
  viewer: "Read-only: every queue and profile, no state-changing action.",
};

export type Tone = "neutral" | "info" | "ok" | "warn" | "danger" | "gold" | "violet";

export type PermissionKey =
  | "overview.view"
  | "analytics.view"
  | "users.view"
  | "users.moderate"
  | "users.export"
  | "verifications.view"
  | "verifications.manage"
  | "reports.view"
  | "reports.manage"
  | "appeals.view"
  | "appeals.manage"
  | "feedback.view"
  | "feedback.manage"
  | "payments.view"
  | "payments.export"
  | "payments.refund"
  | "email.send"
  | "email.templates"
  | "coupons.manage"
  | "settings.view"
  | "settings.manage"
  | "branding.manage"
  | "team.view"
  | "team.manage"
  | "permissions.manage"
  | "audit.view"
  | "apiKeys.view"
  | "apiKeys.manage"
  | "apiKeys.fullAccess"
  | "governance.view"
  | "governance.manage"
  | "content.view"
  | "content.moderate"
  | "observability.view"
  | "observability.manage"
  | "economy.view"
  | "economy.manage"
  | "ecosystem.view"
  | "ecosystem.manage"
  | "safety.manage";

export interface PermissionDefinition {
  key: PermissionKey;
  label: string;
  group: string;
}

/**
 * Offline fallback mirroring the server matrix. Used only when /api/admin/settings
 * cannot be reached; the server remains the enforcement point.
 */
export const FALLBACK_PERMISSIONS: Record<AdminRole, Record<string, boolean>> = {
  owner: {
    "overview.view": true, "analytics.view": true, "users.view": true, "users.moderate": true, "users.export": true,
    "verifications.view": true, "verifications.manage": true, "reports.view": true, "reports.manage": true,
    "appeals.view": true, "appeals.manage": true, "feedback.view": true, "feedback.manage": true,
    "payments.view": true, "payments.export": true, "payments.refund": true, "email.send": true, "email.templates": true,
    "coupons.manage": true, "settings.view": true, "settings.manage": true, "branding.manage": true,
    "team.view": true, "team.manage": true, "permissions.manage": true, "audit.view": true,
    "apiKeys.view": true, "apiKeys.manage": true, "apiKeys.fullAccess": true,
    "governance.view": true, "governance.manage": true, "content.view": true, "content.moderate": true,
    "observability.view": true, "observability.manage": true, "economy.view": true, "economy.manage": true,
    "ecosystem.view": true, "ecosystem.manage": true, "safety.manage": true,
  },
  admin: {
    "overview.view": true, "analytics.view": true, "users.view": true, "users.moderate": true, "users.export": true,
    "verifications.view": true, "verifications.manage": true, "reports.view": true, "reports.manage": true,
    "appeals.view": true, "appeals.manage": true, "feedback.view": true, "feedback.manage": true,
    "payments.view": true, "payments.export": true, "payments.refund": true, "email.send": true, "email.templates": true,
    "coupons.manage": true, "settings.view": true, "settings.manage": true, "branding.manage": true,
    "team.view": true, "team.manage": true, "permissions.manage": true, "audit.view": true,
    "apiKeys.view": true, "apiKeys.manage": true, "apiKeys.fullAccess": false,
    "governance.view": true, "governance.manage": true, "content.view": true, "content.moderate": true,
    "observability.view": true, "observability.manage": true, "economy.view": true, "economy.manage": true,
    "ecosystem.view": true, "ecosystem.manage": true, "safety.manage": true,
  },
  manager: {
    "overview.view": true, "analytics.view": true, "users.view": true, "users.moderate": true, "users.export": false,
    "verifications.view": true, "verifications.manage": true, "reports.view": true, "reports.manage": true,
    "appeals.view": true, "appeals.manage": true, "feedback.view": true, "feedback.manage": true,
    "payments.view": true, "payments.export": false, "payments.refund": false, "email.send": false, "email.templates": false,
    "coupons.manage": false, "settings.view": true, "settings.manage": false, "branding.manage": false,
    "team.view": true, "team.manage": false, "permissions.manage": false, "audit.view": false,
    "apiKeys.view": false, "apiKeys.manage": false, "apiKeys.fullAccess": false,
    "governance.view": true, "governance.manage": false, "content.view": true, "content.moderate": true,
    "observability.view": true, "observability.manage": false, "economy.view": true, "economy.manage": false,
    "ecosystem.view": true, "ecosystem.manage": false, "safety.manage": true,
  },
  viewer: {
    "overview.view": true, "analytics.view": true, "users.view": true, "users.moderate": false, "users.export": false,
    "verifications.view": true, "verifications.manage": false, "reports.view": true, "reports.manage": false,
    "appeals.view": true, "appeals.manage": false, "feedback.view": true, "feedback.manage": false,
    "payments.view": true, "payments.export": false, "payments.refund": false, "email.send": false, "email.templates": false,
    "coupons.manage": false, "settings.view": true, "settings.manage": false, "branding.manage": false,
    "team.view": false, "team.manage": false, "permissions.manage": false, "audit.view": false,
    "apiKeys.view": false, "apiKeys.manage": false, "apiKeys.fullAccess": false,
    "governance.view": true, "governance.manage": false, "content.view": true, "content.moderate": false,
    "observability.view": true, "observability.manage": false, "economy.view": true, "economy.manage": false,
    "ecosystem.view": true, "ecosystem.manage": false, "safety.manage": false,
  },
};

export interface AdminSettingsPayload {
  settings: {
    business: BusinessSettings;
    branding: BrandingSettings;
    console: ConsoleDefaults;
  };
  permissions: Record<string, boolean>;
  definitions: PermissionDefinition[];
  defaults: Record<string, Record<string, boolean>>;
  matrix: Record<string, Record<string, boolean>>;
  can: {
    manage: boolean;
    branding: boolean;
    permissions: boolean;
    coupons: boolean;
    templates: boolean;
  };
  version: string;
}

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

export interface AdminOverview {
  generatedAt: string;
  stats: {
    users: number;
    newToday: number;
    new7d: number;
    active24h: number;
    onlineNow: number;
    premium: number;
    verified: number;
    banned: number;
    matches: number;
    messages: number;
    revenueToday: number;
    revenueMonth: number;
    openReports: number;
    openAppeals: number;
    openFeedback: number;
    pendingVerifications: number;
    totalReports: number;
    totalFeedback: number;
    openReferrals: number;
    totalReferrals: number;
    openRefundRequests: number;
  };
  queues: {
    verifications: number;
    reports: number;
    appeals: number;
    feedback: number;
    referrals: number;
    refundRequests: number;
    promptFlags?: number;
    openDsars?: number;
    overdueDsars?: number;
    deadJobs?: number;
  };
  ecosystem?: {
    activeCoupleSpaces: number;
    activeSpotlights: number;
    activeLegalHolds: number;
    activeVenues: number;
    totalCreators: number;
  };
  channels: { telegramLinked: number; telegramGroups: number; broadcasts: number };
  storage: { d1Bytes: number | null; d1Tables: number | null };
  recent: {
    users: import("@/types/profile").UserProfile[];
    reports: ReportRow[];
    payments: PaymentRow[];
    appeals: AppealRow[];
    feedback: FeedbackRow[];
    verifications: import("@/types/profile").UserProfile[];
  };
}

/* ────────────────────────────────────────────────────────────────────────────
   Row shapes used by the admin APIs
   ──────────────────────────────────────────────────────────────────────────── */

export interface ReportRow {
  id: number | string;
  reporter_uid: string;
  reported_uid: string;
  reporter_name?: string | null;
  reported_name?: string | null;
  reason: string;
  details?: string | null;
  status: "open" | "reviewing" | "resolved" | "dismissed";
  created_at: string;
  resolved_at?: string | null;
  resolved_by?: string | null;
}

export interface AppealRow {
  id: string;
  uid: string;
  email?: string | null;
  full_name?: string | null;
  reason: string;
  details?: string | null;
  status: "open" | "resolved" | "dismissed";
  admin_reply?: string | null;
  action?: string | null;
  created_at: string;
  updated_at?: string | null;
  resolved_at?: string | null;
}

export interface FeedbackRow {
  id: string;
  uid: string;
  full_name?: string | null;
  email?: string | null;
  sender_name?: string | null;
  sender_display?: string | null;
  sender_photos?: string[];
  sender_location?: string | null;
  sender_plan_tier?: string | null;
  sender_verified?: boolean;
  sender_age?: number | null;
  sender_gender?: string | null;
  sender_joined_at?: string | null;
  sender_total_feedback?: number;
  category?: string | null;
  rating?: number | null;
  platform?: string | null;
  app_version?: string | null;
  device_info?: string | null;
  source_screen?: string | null;
  priority?: string | null;
  subject: string;
  message: string;
  image_url?: string | null;
  status: "open" | "replied" | "dismissed";
  admin_reply?: string | null;
  created_at: string;
  updated_at?: string | null;
}

export interface ErrorEventRow {
  id: string;
  fingerprint: string;
  level: "error" | "fatal" | "warn";
  source: "server" | "web" | "android" | "worker";
  error_name: string;
  error_code?: string | null;
  message: string;
  stack?: string | null;
  root_cause: string;
  http_method?: string | null;
  http_path?: string | null;
  http_status?: number | null;
  uid?: string | null;
  user_name?: string | null;
  user_email?: string | null;
  platform?: string | null;
  app_version?: string | null;
  device_info?: string | null;
  context?: Record<string, unknown> | null;
  occurrences: number;
  first_seen_at: string;
  last_seen_at: string;
  status: "open" | "investigating" | "resolved" | "ignored";
  resolved_by?: string | null;
  resolved_at?: string | null;
  resolution_note?: string | null;
}

export interface TrafficErrorRow {
  method: string;
  path: string;
  status: number;
  hits: number;
  avgMs: number;
  maxMs: number;
  firstSeenAt: string;
  lastSeenAt: string;
  rootCause: string;
}

export interface AdminObservabilityErrorsPayload {
  errors: ErrorEventRow[];
  summary: {
    totalIssues: number;
    openIssues: number;
    criticalOpen: number;
    totalOccurrences: number;
    affectedUsers: number;
  };
  bySource: Array<{ source: string; issues: number; occurrences: number }>;
  topPaths: Array<{ path: string; issues: number; occurrences: number }>;
  trafficSummary?: {
    days: number;
    totalErrors: number;
    errors4xx: number;
    errors5xx: number;
    uniqueEndpoints: number;
  };
  trafficByStatus?: Array<{ status: number; hits: number }>;
  trafficErrors?: TrafficErrorRow[];
}

export interface ReferralRow {
  id: string;
  referrer_uid: string;
  referred_uid: string;
  code: string | null;
  status: "pending" | "review" | "qualified" | "rejected" | "legacy";
  /** Machine reason for the current status (`same_device`, `profile_incomplete`, …). */
  reason: string | null;
  risk_score: number | null;
  /** Parsed server-side from the JSON column; never a string here. */
  risk_flags: string[];
  platform: string | null;
  created_at: string;
  qualified_at: string | null;
  rejected_at: string | null;
  reward_id: string | null;
  referrer_name?: string | null;
  referrer_email?: string | null;
  invitee_name?: string | null;
  invitee_email?: string | null;
  reward_expires_at?: string | null;
  reward_seen_at?: string | null;
}

export interface AdminReferralsPayload {
  total: number;
  counts: Record<string, number>;
  rewards: { granted: number; active: number };
  items: ReferralRow[];
}

export interface PaymentRow {
  id: string;
  uid: string;
  order_id?: string | null;
  rzp_payment_id?: string | null;
  plan_id?: string | null;
  plan_name?: string | null;
  amount: number;
  currency?: string | null;
  provider?: string | null;
  status: string;
  created_at: string;
  paid_at?: string | null;
  /** Cumulative paise refunded against the original charge (0 on refund rows). */
  refundedAmount?: number;
  /** rzp_payment_id of the original charge, set on refund ledger rows. */
  refund_of?: string | null;
  /** Admin/webhook reason recorded on the refund row. */
  refund_reason?: string | null;
  /** 1 once the purchase's entitlements were clawed back. */
  entitlement_revoked?: number | null;
}

export interface AdminPaymentsPayload {
  totalRevenue: number;
  totalPayments: number;
  monthRevenue: number;
  monthPayments: number;
  filteredRevenue: number;
  filteredCount: number;
  refundCount: number;
  refundedTotal: number;
  recent: PaymentRow[];
}

/**
 * A member row as `/api/admin/users` actually returns it: `SELECT * FROM
 * profiles`, so the columns are snake_case database fields, not the camelCase
 * client profile shape. Typing it as UserProfile made every real column look
 * like a typo and hid the fact that the UI was reading `plan`/`status` while the
 * API returns `plan_tier`/`moderation_status`.
 */
export interface AdminUserRow {
  uid: string;
  full_name?: string | null;
  email?: string | null;
  gender?: string | null;
  country?: string | null;
  city?: string | null;
  location?: string | null;
  status?: string | null;
  moderation_status?: string | null;
  plan_tier?: string | null;
  premium_expires_at?: string | null;
  created_at?: string | null;
  last_seen_at?: string | null;
  [column: string]: unknown;
}

export interface AdminUsersPayload {
  rows: import("@/types/profile").UserProfile[];
  total: number;
  limit: number;
  offset: number;
}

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

export interface AuditEntry {
  id: number;
  actor_uid: string;
  actor_name?: string | null;
  actor_photos?: string | null;
  actor_role?: string | null;
  action: string;
  target_type?: string | null;
  target_id?: string | null;
  detail?: string | null;
  created_at: string;
}

export interface AuditPayload {
  entries: AuditEntry[];
  total: number;
  limit: number;
  offset: number;
  actions: string[];
}

export interface AccessibilityAudit {
  id: string;
  audit_type: "automated" | "manual" | "user_reported" | "third_party" | "wcag_audit";
  scope: string;
  feature_area: string | null;
  wcag_version: string;
  target_level: "A" | "AA" | "AAA";
  total_pages_tested: number | null;
  total_issues_found: number;
  critical_issues: number;
  serious_issues: number;
  moderate_issues: number;
  minor_issues: number;
  passed_criteria: number;
  failed_criteria: number;
  inapplicable_criteria: number;
  report_url: string | null;
  summary: { notes?: string };
  conducted_by_uid: string | null;
  started_at: string;
  completed_at: string | null;
  status: "in_progress" | "completed" | "failed" | "cancelled";
}

export interface AccessibilityIssue {
  id: string;
  audit_id: string;
  wcag_criterion: string;
  wcag_level: "A" | "AA" | "AAA";
  severity: "critical" | "serious" | "moderate" | "minor";
  title: string;
  description: string;
  element_selector: string | null;
  page_url: string | null;
  component_name: string | null;
  platform: "web" | "ios" | "android" | "both" | null;
  code_snippet: string | null;
  recommended_fix: string | null;
  user_impact: string | null;
  status: "open" | "in_progress" | "fixed" | "wont_fix" | "false_positive" | "deferred";
  assigned_to_uid: string | null;
  verification_status: "pending" | "verified" | "failed" | null;
  created_at: string;
  updated_at: string;
}

export interface AdminTeamMember {
  uid: string;
  role: "admin" | "manager" | "viewer";
  email: string | null;
  granted_by: string | null;
  granted_at: string | null;
  updated_at: string | null;
}

/* ────────────────────────────────────────────────────────────────────────────
   Navigation
   ──────────────────────────────────────────────────────────────────────────── */

export interface AdminNavItem {
  id: string;
  label: string;
  href: string;
  icon: LucideIcon;
  permission: PermissionKey;
  blurb: string;
  group: "Overview" | "Moderation" | "Community" | "Operations" | "Configuration";
  /** Count key in the overview payload, when this page owns a queue. */
  countKey?: "verifications" | "reports" | "appeals" | "feedback" | "referrals" | "refundRequests" | "promptFlags" | "openDsars" | "deadJobs";
}

export const ADMIN_NAV: AdminNavItem[] = [
  { id: "overview", label: "Overview", href: "/admin", icon: LayoutDashboard, permission: "overview.view", blurb: "Review member activity, moderation queues and revenue.", group: "Overview" },
  { id: "analytics", label: "Analytics", href: "/admin/analytics", icon: BarChart3, permission: "analytics.view", blurb: "Traffic, engagement, storage and live connection health.", group: "Overview" },
  { id: "audiences", label: "Audience studio", href: "/admin/analytics/segments", icon: Users, permission: "analytics.view", blurb: "Build reusable dynamic segments for flags and experiments.", group: "Overview" },
  { id: "ecosystem", label: "Ecosystem operations", href: "/admin/ecosystem", icon: Activity, permission: "ecosystem.view", blurb: "Creators, virtual economy, flags, workers, trust cases and rollouts.", group: "Operations" },
  { id: "safety-center", label: "Safety & threats", href: "/admin/safety", icon: ShieldAlert, permission: "reports.view", blurb: "Safety incidents, threat intelligence scans, trust scores and moderation actions.", group: "Moderation" },
  { id: "content-ops", label: "Content & relationships", href: "/admin/content", icon: Sparkles, permission: "content.view", blurb: "Moderate prompts, curate questions, icebreakers, venues, couple spaces & spotlights.", group: "Moderation", countKey: "promptFlags" },
  { id: "safety", label: "Safety command", href: "/admin/safety", icon: ShieldAlert, permission: "reports.view", blurb: "Safety incidents, threat intelligence scans, trust tiers and enforcement actions.", group: "Moderation" },
  { id: "governance", label: "Data governance", href: "/admin/governance", icon: Lock, permission: "governance.view", blurb: "DSAR queues, retention policies, legal holds, processing register & compliance audit.", group: "Operations", countKey: "openDsars" },
  { id: "observability", label: "Observability & SLOs", href: "/admin/observability", icon: HeartPulse, permission: "observability.view", blurb: "Service health, SLO error budgets, alert rules, traces and live logs.", group: "Operations", countKey: "deadJobs" },
  { id: "accessibility", label: "Accessibility reviews", href: "/admin/accessibility", icon: Accessibility, permission: "audit.view", blurb: "Record WCAG reviews, AT compatibility tests, staff training and verify fixes.", group: "Operations" },
  { id: "verifications", label: "Verifications", href: "/admin/verifications", icon: ShieldCheck, permission: "verifications.view", blurb: "Review photo identity verification requests.", group: "Moderation", countKey: "verifications" },
  { id: "reports", label: "Reports", href: "/admin/reports", icon: Flag, permission: "reports.view", blurb: "Behaviour reports filed by members.", group: "Moderation", countKey: "reports" },
  { id: "appeals", label: "Appeals", href: "/admin/appeals", icon: Gavel, permission: "appeals.view", blurb: "Members asking for a moderation decision to be revisited.", group: "Moderation", countKey: "appeals" },
  { id: "users", label: "Members", href: "/admin/users", icon: Users, permission: "users.view", blurb: "Search, inspect, moderate and export member profiles.", group: "Community" },
  { id: "referrals", label: "Referrals", href: "/admin/referrals", icon: Gift, permission: "users.view", blurb: "Who invited whom, the signals behind each decision, and the trials it earned.", group: "Community", countKey: "referrals" },
  { id: "feedback", label: "Feedback", href: "/admin/feedback", icon: MessageSquare, permission: "feedback.view", blurb: "Direct messages from members about the product.", group: "Community", countKey: "feedback" },
  { id: "payments", label: "Payments", href: "/admin/payments", icon: Wallet, permission: "payments.view", blurb: "Revenue, subscriptions and payment attempts.", group: "Operations" },
  { id: "refund-requests", label: "Refund requests", href: "/admin/refund-requests", icon: Undo2, permission: "payments.view", blurb: "Review member refund requests and payment history.", group: "Operations", countKey: "refundRequests" },
  { id: "email", label: "Broadcasts", href: "/admin/email", icon: Mail, permission: "email.send", blurb: "Audience builder, templates and delivery history.", group: "Operations" },
  { id: "notifications", label: "App notifications", href: "/admin/notifications", icon: Bell, permission: "email.send", blurb: "Send inbox updates and mobile push alerts without email.", group: "Operations" },
  { id: "audit", label: "Audit log", href: "/admin/audit", icon: ScrollText, permission: "audit.view", blurb: "Every action taken inside this console.", group: "Operations" },
  { id: "settings", label: "Settings", href: "/admin/settings", icon: Settings, permission: "settings.view", blurb: "Business rules, branding, plans and coupons.", group: "Configuration" },
  { id: "team", label: "Team & access", href: "/admin/team", icon: UserCog, permission: "team.view", blurb: "Who can open this console and what they can do.", group: "Configuration" },
  { id: "api-keys", label: "API keys", href: "/admin/api-keys", icon: KeyRound, permission: "apiKeys.view", blurb: "Mint scoped or complete-access admin API keys, rotate, revoke and review usage.", group: "Configuration" },
  { id: "performance", label: "Performance", href: "/admin/analytics/performance-optimizer", icon: Gauge, permission: "analytics.view", blurb: "Cache, slow queries, jobs, budgets and capacity for the API.", group: "Operations" },
  { id: "moderation-metrics", label: "Moderation metrics", href: "/admin/analytics/moderation-dashboard", icon: ShieldAlert, permission: "reports.view", blurb: "Queue health: 30-day volume, SLA, severity mix and worker runs.", group: "Moderation" },
  { id: "experiments", label: "Experiments & flags", href: "/admin/analytics/ecosystem-hub", icon: Beaker, permission: "analytics.view", blurb: "Experiment results, flag evaluation and staged-rollout analytics.", group: "Overview" },
  { id: "ai-engagement", label: "AI engagement", href: "/admin/analytics/ai-insights", icon: BarChart3, permission: "analytics.view", blurb: "Recorded AI metrics and funnels — only what the analytics layer measured.", group: "Overview" },
  { id: "notification-metrics", label: "Notification metrics", href: "/admin/analytics/notification-center", icon: Bell, permission: "email.send", blurb: "Broadcast delivery ledger and the alert rules raised against it.", group: "Operations" },
  { id: "revenue", label: "Revenue & premium", href: "/admin/analytics/premium-super", icon: Wallet, permission: "payments.view", blurb: "Recorded revenue series beside the payment ledger and refunds.", group: "Operations" },
  { id: "data-quality", label: "Data quality", href: "/admin/analytics/data-export", icon: DatabaseBackup, permission: "analytics.view", blurb: "Run data-quality checks and audit the media inventory.", group: "Operations" },
  { id: "media-processing", label: "Media inventory", href: "/admin/analytics/media-processing", icon: Images, permission: "analytics.view", blurb: "Review photo and video records and processing status.", group: "Operations" },
  { id: "advanced-analytics", label: "Advanced analysis", href: "/admin/analytics/advanced", icon: BarChart3, permission: "analytics.view", blurb: "Explore audience, retention and engagement metrics.", group: "Overview" },
  { id: "community-health", label: "Community health", href: "/admin/analytics/community-groups", icon: Users, permission: "analytics.view", blurb: "Lifecycle events, cohorts and recorded community metrics.", group: "Community" },
  { id: "member-search", label: "Member search", href: "/admin/analytics/advanced-search", icon: Search, permission: "users.view", blurb: "Query members by every field the API exposes, with CSV export.", group: "Community" },
];

export const NAV_GROUPS: AdminNavItem["group"][] = ["Overview", "Moderation", "Community", "Operations", "Configuration"];

/* ────────────────────────────────────────────────────────────────────────────
   Console preferences (localStorage, per browser)
   ──────────────────────────────────────────────────────────────────────────── */

export interface SavedView {
  id: string;
  name: string;
  page: string;
  query: Record<string, string>;
  createdAt: string;
}

export interface AdminPrefs {
  density: "compact" | "comfortable" | "spacious";
  pageSize: number;
  autoRefreshSeconds: number;
  sidebarCollapsed: boolean;
  columns: Record<string, string[]>;
  savedViews: SavedView[];
}

export const DEFAULT_PREFS: AdminPrefs = {
  density: "comfortable",
  pageSize: 25,
  autoRefreshSeconds: 0,
  sidebarCollapsed: false,
  columns: {},
  savedViews: [],
};
