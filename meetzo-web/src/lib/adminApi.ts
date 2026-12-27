import { getApiUrl } from "./api";
import { useAppStore } from "./store";
import type { UserProfile } from "@/types/profile";
import type {
  AdminCoupon,
  AdminOverview,
  AdminPaymentsPayload,
  AdminReferralsPayload,
  AdminSettingsPayload,
  AdminTeamMember,
  AdminUsersPayload,
  AccessibilityAudit,
  AccessibilityIssue,
  AdminObservabilityErrorsPayload,
  AppealRow,
  AuditPayload,
  EmailTemplate,
  ErrorEventRow,
  FeedbackRow,
  ReportRow,
} from "@/components/admin/types";

/**
 * Admin API client.
 *
 * The console is a static export, so every call goes to the VM API through
 * getApiUrl. Errors keep their HTTP status and the server's message so a page
 * can show a specific instruction instead of a generic failure.
 */
export class AdminApiError extends Error {
  status: number;
  permission?: string;
  constructor(message: string, status: number, permission?: string) {
    super(message);
    this.name = "AdminApiError";
    this.status = status;
    this.permission = permission;
  }
}

function token(): string | null {
  if (typeof window === "undefined") return null;
  return useAppStore.getState().idToken;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string> | undefined) };
  const authToken = token();
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  if (typeof init.body === "string" && !headers["Content-Type"]) headers["Content-Type"] = "application/json";

  const res = await fetch(getApiUrl(path), { ...init, headers, credentials: "include" });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const body = (data || {}) as { error?: string; permission?: string };
    throw new AdminApiError(
      body.error || `Request failed (${res.status})`,
      res.status,
      body.permission,
    );
  }
  return data as T;
}

function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const str = search.toString();
  return str ? `?${str}` : "";
}

/* ── Overview & analytics ─────────────────────────────────────────────────── */

export function getAdminOverview(): Promise<AdminOverview> {
  return request<AdminOverview>("/api/admin/overview");
}

export function getAdminAnalytics(): Promise<import("@/lib/database").AdminAnalytics> {
  return request("/api/admin/analytics");
}

export function getAdminIntegrations(): Promise<import("@/lib/database").AdminIntegrations> {
  return request("/api/admin/integrations");
}

export function getAdminRoleInfo(): Promise<{ admin: boolean; role: string }> {
  return request("/api/admin/check");
}

/* ── Users ────────────────────────────────────────────────────────────────── */

export interface UserQuery {
  q?: string;
  status?: string;
  gender?: string;
  plan?: string;
  country?: string;
  sort?: string;
  limit?: number;
  offset?: number;
}

export function getAdminUsers(query: UserQuery): Promise<AdminUsersPayload> {
  // Spell the keys out: the wiring audit reads query parameter names from the
  // source, and a cast `as Record<...>` hid every filter from it.
  return request<AdminUsersPayload>(`/api/admin/users${qs({
    q: query.q,
    status: query.status,
    gender: query.gender,
    plan: query.plan,
    country: query.country,
    sort: query.sort,
    limit: query.limit,
    offset: query.offset,
  })}`);
}

export async function getAdminUserDetail(uid: string): Promise<import("@/lib/database").AdminUserDetail | null> {
  try {
    const data = await request<{
      profile?: UserProfile;
      stats?: Record<string, number>;
      recent?: Record<string, unknown[]>;
    }>(`/api/admin/user-detail${qs({ uid })}`);
    const profile = data.profile || null;
    const recent = data.recent || {};
    return {
      profile,
      stats: {
        swipesGiven: 0,
        likesReceived: 0,
        viewsReceived: 0,
        matches: 0,
        compliments: 0,
        reportsAgainst: 0,
        feedbackCount: 0,
        paymentsCount: 0,
        appealsCount: 0,
        messagesSent: 0,
        logins: 0,
        ...(data.stats || {}),
      },
      recent: {
        swipes: [],
        likes: [],
        views: [],
        matches: [],
        compliments: [],
        reports: [],
        feedback: [],
        payments: [],
        appeals: [],
        messages: [],
        ...(recent as object),
      },
    } as import("@/lib/database").AdminUserDetail;
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 404) return null;
    throw err;
  }
}

export function updateAdminUser(
  uid: string,
  body: { moderationStatus?: string; verified?: string },
): Promise<{ ok: boolean }> {
  return request(`/api/admin/user/${encodeURIComponent(uid)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteAdminUser(
  uid: string,
  mode: "permanent" | "schedule_7d" | "schedule_180d" | "cancel_deletion" = "permanent",
  reason?: string,
): Promise<{ ok: boolean; mode?: string; scheduledAt?: string; erasedObjects?: number }> {
  return request(`/api/admin/user/${encodeURIComponent(uid)}${qs({ mode })}`, {
    method: "DELETE",
    body: JSON.stringify({ mode, reason }),
  });
}

/* ── Referral ledger ──────────────────────────────────────────────────────── */
// The invite ledger earns a member a month of Premium at two qualified
// invites, so a held invite is money waiting on a decision. It shares the
// users.* permissions because that is exactly what the server enforces.

export function getAdminReferrals(
  query: { status?: string; q?: string; limit?: number; offset?: number } = {},
): Promise<AdminReferralsPayload> {
  return request(`/api/admin/referrals${qs(query as Record<string, string | number | undefined>)}`);
}

export function decideAdminReferral(
  id: string,
  decision: "qualified" | "rejected",
  reason?: string,
): Promise<{ ok: boolean; status?: string; rewardGranted?: boolean }> {
  return request(`/api/admin/referrals/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ decision, reason }),
  });
}

/* ── Moderation queues ───────────────────────────────────────────────────── */

export interface QueueQuery {
  status?: string;
  q?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export function getAdminReports(query: QueueQuery = {}): Promise<ReportRow[]> {
  return request<ReportRow[]>(`/api/admin/reports${qs(query as Record<string, string | number | undefined>)}`);
}

export function updateAdminReport(id: string | number, status: ReportRow["status"]): Promise<{ ok: boolean }> {
  return request(`/api/admin/report/${encodeURIComponent(String(id))}`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export function getAdminAppeals(query: QueueQuery = {}): Promise<AppealRow[]> {
  return request<AppealRow[]>(`/api/admin/appeals${qs(query as Record<string, string | number | undefined>)}`);
}

export function updateAdminAppeal(
  id: string,
  status: AppealRow["status"],
  input?: { adminReply?: string; action?: string },
): Promise<{ ok: boolean }> {
  return request(`/api/admin/appeal/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ status, ...input }),
  });
}

export function getAdminFeedback(query: QueueQuery & { category?: string; uid?: string } = {}): Promise<FeedbackRow[]> {
  return request<FeedbackRow[]>(`/api/admin/feedback${qs(query as Record<string, string | number | undefined>)}`);
}

export function updateAdminFeedback(
  id: string,
  status: FeedbackRow["status"],
  adminReply?: string,
): Promise<{ ok: boolean }> {
  return request(`/api/admin/feedback/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ status, adminReply }),
  });
}

/* ── Payments ─────────────────────────────────────────────────────────────── */

export interface PaymentQuery {
  status?: string;
  plan?: string;
  q?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export function getAdminPayments(query: PaymentQuery = {}): Promise<AdminPaymentsPayload> {
  return request<AdminPaymentsPayload>(`/api/admin/payments${qs({
    status: query.status,
    plan: query.plan,
    q: query.q,
    from: query.from,
    to: query.to,
    limit: query.limit,
    offset: query.offset,
  })}`);
}

export interface AdminRefundResult {
  ok: boolean;
  refundId: string;
  refundStatus: string;
  refundedAmount: number;
  refundedTotal: number;
  remainingRefundable: number;
  fullyRefunded: boolean;
  revoked: RevocationDetails | null;
  revokedSummary: string;
  entitlementRevoked: boolean;
}

export interface RevocationDetails {
  planId: string;
  planType: string;
  subscriptionRevoked: boolean;
  superLikesRemoved: number;
  complimentsRemoved: number;
  boostSecondsRemoved: number;
  skipped?: string;
}

/** Issue a Razorpay refund and take back what the purchase granted. */
export function issueAdminRefund(body: {
  paymentRowId: string;
  /** Paise; omit to refund everything that remains. */
  amount?: number;
  reason?: string;
  /** auto = subscription on full refund, consumables on any refund (default);
   *  always = also take back a differently-tiered subscription;
   *  never = money back, access stays. */
  revoke?: "auto" | "always" | "never";
}): Promise<AdminRefundResult> {
  return request<AdminRefundResult>("/api/admin/payments/refund", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/** Take back a purchase without moving money (refund already issued elsewhere). */
export function revokeAdminPayment(body: {
  paymentRowId: string;
  force?: boolean;
}): Promise<{ ok: boolean; revoked: RevocationDetails | null; revokedSummary: string; alreadyRevoked?: boolean; entitlementRevoked: boolean }> {
  return request("/api/admin/payments/revoke", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/* ── Refund requests (member-initiated) ─────────────────────────────────── */

export interface AdminRefundRequestRow {
  id: string;
  uid: string;
  paymentId: string;
  planId: string | null;
  provider: string;
  amount: number;
  currency: string | null;
  reason: string;
  status: "pending" | "approved" | "declined" | "cancelled";
  adminNote: string | null;
  createdAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  refundLedgerId: string | null;
  paymentStatus: string | null;
  refundedAmount: number;
}

export interface AdminRefundRequestsPayload {
  items: AdminRefundRequestRow[];
  total: number;
  pendingCount: number;
}

export function getAdminRefundRequests(query: { status?: string; limit?: number; offset?: number } = {}): Promise<AdminRefundRequestsPayload> {
  return request<AdminRefundRequestsPayload>(`/api/admin/refund-requests${qs({
    status: query.status,
    limit: query.limit,
    offset: query.offset,
  })}`);
}

export function decideAdminRefundRequest(
  id: string,
  body: { decision: "approve" | "decline"; note?: string; revoke?: "auto" | "always" | "never" },
): Promise<AdminRefundResult & { status: "approved" | "declined" }> {
  return request(`/api/admin/refund-requests/${encodeURIComponent(id)}/decision`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/* ── Settings, permissions, templates, audit, coupons ────────────────────── */

export function getAdminSettings(): Promise<AdminSettingsPayload> {
  return request<AdminSettingsPayload>("/api/admin/settings");
}

export function saveAdminSettings(body: {
  section?: "business" | "branding" | "console";
  value?: unknown;
  business?: object;
  branding?: object;
  console?: object;
}): Promise<{ ok: boolean; settings: AdminSettingsPayload["settings"] }> {
  return request("/api/admin/settings", { method: "PUT", body: JSON.stringify(body) });
}

export interface PermissionsPayload {
  definitions: Array<{ key: string; label: string; group: string }>;
  defaults: Record<string, Record<string, boolean>>;
  matrix: Record<string, Record<string, boolean>>;
  overrides: Array<{ role: string; permission: string; allowed: number; updated_at: string }>;
  owner: Record<string, boolean>;
}

export function getAdminPermissions(): Promise<PermissionsPayload> {
  return request<PermissionsPayload>("/api/admin/permissions");
}

export function saveAdminPermissions(body: {
  role?: string;
  permission?: string;
  allowed?: boolean;
  matrix?: Record<string, Record<string, boolean>>;
}): Promise<{ ok: boolean }> {
  return request("/api/admin/permissions", { method: "PUT", body: JSON.stringify(body) });
}

export function getAdminTemplates(): Promise<{ templates: EmailTemplate[] }> {
  return request("/api/admin/templates");
}

export function createAdminTemplate(body: {
  name: string;
  category: string;
  subject: string;
  body: string;
}): Promise<{ ok: boolean; id: string }> {
  return request("/api/admin/templates", { method: "POST", body: JSON.stringify(body) });
}

export function updateAdminTemplate(body: {
  id: string;
  name: string;
  category: string;
  subject: string;
  body: string;
}): Promise<{ ok: boolean }> {
  return request("/api/admin/templates", { method: "PUT", body: JSON.stringify(body) });
}

export function deleteAdminTemplate(id: string): Promise<{ ok: boolean }> {
  return request(`/api/admin/templates${qs({ id })}`, { method: "DELETE" });
}

export function getAdminAudit(query: {
  q?: string;
  action?: string;
  actor?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<AuditPayload> {
  return request<AuditPayload>(`/api/admin/audit${qs({
    q: query.q,
    action: query.action,
    actor: query.actor,
    from: query.from,
    to: query.to,
    limit: query.limit,
    offset: query.offset,
  })}`);
}

/* ── Accessibility reviews ─────────────────────────────────────────────────── */

export function getAdminAccessibilityAudits(limit = 50): Promise<{ audits: AccessibilityAudit[] }> {
  return request(`/api/admin/accessibility/audits${qs({ limit })}`);
}

export function getAdminAccessibilityIssues(query: {
  auditId: string;
  limit?: number;
  offset?: number;
  status?: AccessibilityIssue["status"];
  severity?: AccessibilityIssue["severity"];
}): Promise<{ issues: AccessibilityIssue[] }> {
  return request(`/api/admin/accessibility/issues${qs({
    audit_id: query.auditId,
    limit: query.limit,
    offset: query.offset,
    status: query.status,
    severity: query.severity,
  })}`);
}

export interface AccessibilityAuditDraft {
  scope: string;
  featureArea?: string;
  wcagVersion: string;
  targetLevel: string;
  totalPagesTested?: number | null;
  passedCriteria: number;
  failedCriteria: number;
  inapplicableCriteria: number;
  reportUrl?: string;
  notes?: string;
  issues: Array<{
    wcagCriterion: string;
    wcagLevel: string;
    severity: string;
    title: string;
    description: string;
    pageUrl?: string;
    componentName?: string;
    platform?: string;
    recommendedFix?: string;
    userImpact?: string;
  }>;
}

export function createAdminAccessibilityAudit(body: AccessibilityAuditDraft): Promise<{
  ok: boolean;
  auditId: string;
  issueCount: number;
}> {
  return request("/api/admin/accessibility/audits", { method: "POST", body: JSON.stringify(body) });
}

export function updateAdminAccessibilityIssue(
  issueId: string,
  body: { status?: AccessibilityIssue["status"]; verificationStatus?: AccessibilityIssue["verification_status"] },
): Promise<{ ok: boolean }> {
  return request(`/api/admin/accessibility/issues/${encodeURIComponent(issueId)}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export function getAdminCoupons(): Promise<{ coupons: AdminCoupon[] }> {
  return request("/api/admin/coupons");
}

export function createAdminCoupon(body: Partial<AdminCoupon>): Promise<{ ok: boolean }> {
  return request("/api/admin/coupons", { method: "POST", body: JSON.stringify(body) });
}

export function updateAdminCoupon(body: Partial<AdminCoupon> & { originalCode?: string }): Promise<{ ok: boolean }> {
  return request("/api/admin/coupons", { method: "PUT", body: JSON.stringify(body) });
}

export function deleteAdminCoupon(code: string): Promise<{ ok: boolean }> {
  return request(`/api/admin/coupons${qs({ code })}`, { method: "DELETE" });
}

/* ── Team & email ─────────────────────────────────────────────────────────── */

export function getAdminTeam(): Promise<{ owners: string[]; members: AdminTeamMember[] }> {
  return request("/api/admin/team");
}

export function saveAdminTeamMember(
  uid: string,
  role: "admin" | "manager" | "viewer",
  email?: string,
): Promise<{ ok: boolean }> {
  return request("/api/admin/team", { method: "PUT", body: JSON.stringify({ uid, role, email }) });
}

export function removeAdminTeamMember(uid: string): Promise<{ ok: boolean }> {
  return request(`/api/admin/team${qs({ uid })}`, { method: "DELETE" });
}

export interface BroadcastLogEntry {
  id: string;
  senderUid: string | null;
  senderName: string;
  subject: string;
  recipients: number;
  sentAt: string;
}

export function getAdminBroadcastLog(limit = 20): Promise<{ emails: BroadcastLogEntry[] }> {
  return request(`/api/admin/email-log${qs({ limit })}`);
}

export function sendAdminBroadcast(body: {
  uids: string[];
  emails?: string[];
  subject: string;
  message: string;
}): Promise<{ ok: boolean; sent: number; total: number; failed?: number; error?: string }> {
  return request("/api/admin/email", { method: "POST", body: JSON.stringify(body) });
}

export interface AdminNotificationBroadcast {
  id: string;
  actor_uid: string;
  title: string;
  body: string;
  url: string;
  category: string;
  audience: string;
  status: "queued" | "sending" | "sent" | "cancelled" | string;
  recipient_count: number;
  delivered_count: number;
  created_at: string;
  sent_at: string | null;
}

export function getAdminNotificationBroadcasts(): Promise<{ items: AdminNotificationBroadcast[] }> {
  return request("/api/admin/notifications/broadcasts");
}

export function createAdminNotificationBroadcast(body: {
  title: string;
  body: string;
  url?: string;
  category: string;
  audience: string;
}): Promise<{ id: string; status: string; recipientCount: number; audience: string; category: string }> {
  return request("/api/admin/notifications/broadcast", { method: "POST", body: JSON.stringify(body) });
}

export function cancelAdminNotificationBroadcast(id: string): Promise<{ ok: boolean }> {
  return request(`/api/admin/notifications/broadcasts/${encodeURIComponent(id)}/cancel`, { method: "POST", body: "{}" });
}

/* ── Analytics & performance console ─────────────────────────────────────────
 * The console previously stopped at the overview, users, reports and payments
 * surfaces, while the API already served funnels, cohorts, segments, alerts,
 * data-quality, jobs, budgets and capacity. These are the client halves of
 * those routes; every page that consumes them renders real rows or an honest
 * empty state — never a simulated number.
 */

export interface DailyMetricRow {
  id?: string;
  metric_key: string;
  date: string;
  value: number;
  dimension?: unknown;
  dimension_json?: string;
  created_at?: string;
}

export function getAdminAnalyticsMetrics(query: {
  metric_key?: string;
  start_date?: string;
  end_date?: string;
  limit?: number;
} = {}): Promise<{ metrics: DailyMetricRow[] }> {
  return request(`/api/admin/analytics/metrics${qs(query)}`);
}

export function getAdminMetricKeys(): Promise<{ metricKeys: string[] }> {
  return request("/api/admin/analytics/metric-keys");
}

export interface FunnelRow {
  id: string;
  key: string;
  name: string;
  description?: string | null;
  steps: unknown;
  is_active?: number;
  created_at?: string;
}

export function getAdminFunnels(): Promise<{ funnels: FunnelRow[] }> {
  return request("/api/admin/analytics/funnels");
}

export function getAdminFunnelSnapshot(funnelId: string): Promise<{ snapshots: Array<Record<string, unknown>> }> {
  return request(`/api/admin/analytics/funnels/${encodeURIComponent(funnelId)}/snapshots`);
}

export function getAdminCohorts(): Promise<{ cohorts: Array<Record<string, unknown>> }> {
  return request("/api/admin/analytics/cohorts");
}

export function getAdminRevenueMetrics(query: {
  metric_type?: string;
  start_date?: string;
  end_date?: string;
  limit?: number;
} = {}): Promise<{ metrics: DailyMetricRow[] }> {
  return request(`/api/admin/analytics/revenue${qs(query)}`);
}

export function getAdminLifecycle(query: { limit?: number; uid?: string; event_type?: string } = {}): Promise<{
  events: Array<Record<string, unknown>>;
}> {
  return request(`/api/admin/analytics/lifecycle${qs(query)}`);
}

export function getAdminAlertRules(): Promise<{ alertRules: Array<Record<string, unknown>> }> {
  return request("/api/admin/analytics/alerts/rules");
}

export function getAdminAlertInstances(): Promise<{ alertInstances: Array<Record<string, unknown>> }> {
  return request("/api/admin/analytics/alerts/instances");
}

export function acknowledgeAdminAlert(id: string): Promise<{ ok: boolean }> {
  return request(`/api/admin/analytics/alerts/${encodeURIComponent(id)}/acknowledge`, { method: "POST", body: "{}" });
}

export function resolveAdminAlert(id: string): Promise<{ ok: boolean }> {
  return request(`/api/admin/analytics/alerts/${encodeURIComponent(id)}/resolve`, { method: "POST", body: "{}" });
}

export function getAdminDataQualityChecks(): Promise<{ dataQualityChecks: Array<Record<string, unknown>> }> {
  return request("/api/admin/analytics/data-quality");
}

export function runAdminDataQualityCheck(id: string): Promise<{ ok: boolean }> {
  return request(`/api/admin/analytics/data-quality/${encodeURIComponent(id)}/run`, { method: "POST", body: "{}" });
}

export function getAdminMediaInventory(): Promise<{ media: Array<Record<string, unknown>>; summary?: Record<string, unknown> }> {
  return request("/api/admin/analytics/media-inventory");
}

export function getAdminDashboardWidgets(): Promise<{ widgets: Array<Record<string, unknown>> }> {
  return request("/api/admin/analytics/dashboard/widgets");
}

/* ── Ecosystem ops (flags / trust / reliability) ───────────────────────────── */

export interface FeatureFlagRow {
  key: string;
  description?: string | null;
  enabled: number;
  rollout_percent: number;
  rules_json?: string;
  revision?: number;
  updated_by?: string | null;
  updated_at?: string | null;
}

export function getAdminEcosystemFlags(): Promise<{ flags: FeatureFlagRow[] }> {
  return request<FeatureFlagRow[]>("/api/admin/ecosystem/flags").then((rows) => ({ flags: Array.isArray(rows) ? rows : [] }));
}

export function updateAdminEcosystemFlag(body: {
  key: string;
  enabled: boolean;
  rolloutPercent: number;
  description?: string;
  rules?: Record<string, unknown>;
  expectedRevision?: number;
  reason?: string;
  createOnly?: boolean;
}): Promise<{ ok: boolean; key: string; enabled: boolean; rolloutPercent: number; revision: number }> {
  return request("/api/admin/ecosystem/flags", { method: "PUT", body: JSON.stringify(body) });
}

export interface PlatformFlagChange {
  revision: number;
  previous_json: string | null;
  current_json: string;
  actor_uid: string;
  reason: string;
  created_at: string;
}

export function getPlatformFlagHistory(key: string): Promise<{ changes: PlatformFlagChange[] }> {
  return request(`/api/admin/ecosystem/flags/${encodeURIComponent(key)}/history`);
}

export function restorePlatformFlag(key: string, revision: number, expectedRevision: number, reason: string): Promise<{ ok: boolean; revision: number }> {
  return request(`/api/admin/ecosystem/flags/${encodeURIComponent(key)}/restore`, {
    method: "POST", body: JSON.stringify({ revision, expectedRevision, reason }),
  });
}

export interface EcosystemTrustPayload {
  role: string;
  signals: Array<Record<string, unknown>>;
  reports: Array<Record<string, unknown>>;
  appeals: Array<Record<string, unknown>>;
  tickets: Array<Record<string, unknown>>;
  verifications: Array<Record<string, unknown>>;
  metrics: Record<string, number>;
  jobs: Array<Record<string, unknown>>;
  audit: Array<Record<string, unknown>>;
}

export function getAdminEcosystemTrust(): Promise<EcosystemTrustPayload> {
  return request("/api/admin/ecosystem/trust");
}

export function decideAdminEcosystemCase(body: {
  action: string;
  id: string;
  status?: string;
  reason?: string;
}): Promise<{ ok: boolean }> {
  return request("/api/admin/ecosystem/trust", { method: "POST", body: JSON.stringify(body) });
}

export interface ReliabilityPayload {
  role: string;
  queue: Array<{ status: string; count: number }>;
  failed: Array<Record<string, unknown>>;
  runs: Array<Record<string, unknown>>;
  migrations: Array<Record<string, unknown>>;
  providerConfiguration: Record<string, boolean>;
}

export function getAdminReliability(): Promise<ReliabilityPayload> {
  return request("/api/admin/ecosystem/reliability");
}

export function retryAdminDurableJob(id: string): Promise<{ ok: boolean; status: string }> {
  return request("/api/admin/ecosystem/reliability", { method: "POST", body: JSON.stringify({ action: "retry", id }) });
}

export function getAdminExperiments(): Promise<{ experiments: Array<Record<string, unknown>> }> {
  return request("/api/admin/ecosystem/experiments");
}

/* ── Performance & scaling ─────────────────────────────────────────────────── */

export function getAdminCacheStats(): Promise<{ stats: { totalEntries: number; expiredEntries: number; totalSizeBytes: number } }> {
  return request("/api/admin/performance/cache/stats");
}

export function getAdminMaterializedViews(): Promise<{ views: Array<Record<string, unknown>> }> {
  return request("/api/admin/performance/views");
}

export function refreshAdminMaterializedView(name: string): Promise<{ ok: boolean }> {
  return request(`/api/admin/performance/views/${encodeURIComponent(name)}/refresh`, { method: "POST", body: "{}" });
}

export function getAdminSlowQueries(query: { threshold_ms?: number; limit?: number } = {}): Promise<{ queries: Array<Record<string, unknown>> }> {
  return request(`/api/admin/performance/queries/slow${qs(query)}`);
}

export function getAdminQueryStats(): Promise<{ stats: Record<string, unknown>; byEndpoint: Array<Record<string, unknown>> }> {
  return request("/api/admin/performance/queries/stats");
}

export function getAdminIndexUsage(): Promise<{ indexes: Array<Record<string, unknown>> }> {
  return request("/api/admin/performance/indexes");
}

export function getAdminConnectionPool(): Promise<{ metrics: Array<Record<string, unknown>> }> {
  return request("/api/admin/performance/connection-pool");
}

export function getAdminJobQueues(): Promise<{ queues: Array<Record<string, unknown>> }> {
  return request("/api/admin/performance/job-queues");
}

export function getAdminWorkers(): Promise<{ workers: Array<Record<string, unknown>> }> {
  return request("/api/admin/performance/workers");
}

export function getAdminPerformanceBudgets(): Promise<{ budgets: Array<Record<string, unknown>> }> {
  return request("/api/admin/performance/budgets");
}

export function getAdminBudgetViolations(): Promise<{ violations: Array<Record<string, unknown>> }> {
  return request("/api/admin/performance/budgets/violations");
}

export function getAdminCapacityMetrics(): Promise<{ metrics: Array<Record<string, unknown>> }> {
  return request("/api/admin/performance/capacity");
}

/* ── Analytics experiments & feature flags ─────────────────────────────────── */

export function getAdminAnalyticsFeatureFlags(): Promise<{ flags: Array<Record<string, unknown>> }> {
  return request("/api/admin/analytics/feature-flags");
}

export function createAdminAnalyticsFeatureFlag(body: {
  key: string;
  description?: string;
  rolloutPercent?: number;
  enabled?: boolean;
}): Promise<{ ok: boolean }> {
  return request("/api/admin/analytics/feature-flags", { method: "POST", body: JSON.stringify(body) });
}

export function updateAdminAnalyticsFeatureFlag(flagKey: string, body: {
  description?: string;
  rolloutPercent?: number;
  enabled?: boolean;
}): Promise<{ ok: boolean }> {
  return request(`/api/admin/analytics/feature-flags/${encodeURIComponent(flagKey)}`, { method: "PUT", body: JSON.stringify(body) });
}

export function evaluateAdminAnalyticsFeatureFlag(flagKey: string, body: { uid?: string; context?: Record<string, unknown> } = {}): Promise<Record<string, unknown>> {
  return request(`/api/admin/analytics/feature-flags/${encodeURIComponent(flagKey)}/evaluate`, { method: "POST", body: JSON.stringify(body) });
}

export function getAdminAnalyticsExperiments(): Promise<{ experiments: Array<Record<string, unknown>> }> {
  return request("/api/admin/analytics/experiments");
}

export function createAdminAnalyticsExperiment(body: {
  name: string;
  featureKey: string;
  primaryMetric: string;
  variants: string;
  description?: string;
}): Promise<{ ok: boolean; id?: string }> {
  return request("/api/admin/analytics/experiments", { method: "POST", body: JSON.stringify(body) });
}

export function startAdminAnalyticsExperiment(id: string): Promise<{ ok: boolean }> {
  return request(`/api/admin/analytics/experiments/${encodeURIComponent(id)}/start`, { method: "POST", body: "{}" });
}

export function stopAdminAnalyticsExperiment(id: string): Promise<{ ok: boolean }> {
  return request(`/api/admin/analytics/experiments/${encodeURIComponent(id)}/stop`, { method: "POST", body: "{}" });
}

export function computeAdminAnalyticsExperiment(id: string): Promise<{ ok: boolean }> {
  return request(`/api/admin/analytics/experiments/${encodeURIComponent(id)}/compute`, { method: "POST", body: "{}" });
}

export function getAdminAnalyticsExperimentResults(id: string): Promise<Record<string, unknown>> {
  return request(`/api/admin/analytics/experiments/${encodeURIComponent(id)}/results`);
}

/* ── Data Governance & Privacy Compliance ──────────────────────────────────── */

export interface GovernanceDashboardPayload {
  dsar: { total?: number; open?: number; completed?: number; overdue?: number };
  retention: { totalPolicies?: number; activePolicies?: number };
  legalHolds: { totalHolds?: number; activeHolds?: number };
  audit: { total?: number };
  exports: { total?: number; queued?: number; processing?: number; completed?: number };
  consent?: { usersWithConsent?: number };
}

export function getAdminGovernanceDashboard(): Promise<GovernanceDashboardPayload> {
  return request("/api/admin/governance/dashboard");
}

export function getAdminDsarRequests(query: {
  status?: string;
  type?: string;
  priority?: string;
  assignedTo?: string;
  overdue?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<{ requests: Array<Record<string, unknown>>; total: number; stats: Record<string, number> }> {
  return request(`/api/admin/dsar${qs({
    status: query.status,
    type: query.type,
    priority: query.priority,
    assignedTo: query.assignedTo,
    overdue: query.overdue,
    limit: query.limit,
    offset: query.offset,
  })}`);
}

export function updateAdminDsarRequest(id: string, body: {
  status?: string;
  priority?: string;
  assignedTo?: string;
  adminNotes?: string;
  rejectionReason?: string;
}): Promise<{ ok: boolean }> {
  return request(`/api/admin/dsar/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) });
}

export function assignAdminDsarRequest(id: string, assignedTo: string): Promise<{ ok: boolean }> {
  return request(`/api/admin/dsar/${encodeURIComponent(id)}/assign`, { method: "POST", body: JSON.stringify({ assignedTo }) });
}

export function getAdminRetentionPolicies(query: { category?: string; active?: string } = {}): Promise<{ policies: Array<Record<string, unknown>> }> {
  return request(`/api/admin/retention/policies${qs({ category: query.category, active: query.active })}`);
}

export function createAdminRetentionPolicy(body: {
  name: string;
  description?: string;
  category: string;
  retentionDays: number;
  retentionType?: string;
  eventTrigger?: string;
  legalBasis?: string;
  appliesToRegions?: string;
}): Promise<{ ok: boolean; id: string }> {
  return request("/api/admin/retention/policies", { method: "POST", body: JSON.stringify(body) });
}

export function updateAdminRetentionPolicy(id: string, body: {
  retentionDays?: number;
  description?: string;
  isActive?: boolean;
  legalBasis?: string;
}): Promise<{ ok: boolean }> {
  return request(`/api/admin/retention/policies/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) });
}

export function deleteAdminRetentionPolicy(id: string): Promise<{ ok: boolean }> {
  return request(`/api/admin/retention/policies/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function assignAdminRetentionTable(body: {
  policyId: string;
  tableName: string;
  columnName?: string;
  condition?: Record<string, string | number | null>;
  priority?: number;
}): Promise<{ ok: boolean; id: string }> {
  return request("/api/admin/retention/assignments", { method: "POST", body: JSON.stringify(body) });
}

export function getAdminRetentionAssignments(policyId: string): Promise<{ assignments: Array<Record<string, unknown>> }> {
  return request(`/api/admin/retention/policies/${encodeURIComponent(policyId)}/assignments`);
}

export function deleteAdminRetentionAssignment(id: string): Promise<{ ok: boolean }> {
  return request(`/api/admin/retention/assignments/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function dryRunAdminRetentionPolicy(policyId: string): Promise<{ result: Record<string, unknown> }> {
  return request(`/api/admin/retention/execute/${encodeURIComponent(policyId)}/dry-run`, { method: "POST", body: "{}" });
}

export function executeAdminRetentionPolicy(policyId: string): Promise<{ result: Record<string, unknown> }> {
  return request(`/api/admin/retention/execute/${encodeURIComponent(policyId)}`, { method: "POST", body: "{}" });
}

export function getAdminRetentionExecutions(query: { limit?: number; offset?: number } = {}): Promise<{ executions: Array<Record<string, unknown>> }> {
  return request(`/api/admin/retention/executions${qs({ limit: query.limit, offset: query.offset })}`);
}

export function getAdminRetentionExecutionDetails(id: string): Promise<{
  executionId: string;
  details: Array<{ assignment_id: string; table_name: string; cutoff_at: string | null; records_affected: number; status: string; error_message: string | null }>;
}> {
  return request(`/api/admin/retention/executions/${encodeURIComponent(id)}/details`);
}

export function recordAdminRetentionEvent(body: {
  eventName: string; uid: string; sourceId: string; occurredAt: string;
}): Promise<{ id: string; created: boolean }> {
  return request("/api/admin/retention/events", { method: "POST", body: JSON.stringify(body) });
}

export function getAdminRetentionJurisdictions(uid: string): Promise<{ jurisdictions: Array<Record<string, unknown>> }> {
  return request(`/api/admin/retention/jurisdictions${qs({ uid })}`);
}

export function assignAdminRetentionJurisdiction(body: {
  uid: string; code: string; sourceReference: string; expiresAt?: string;
}): Promise<{ id: string }> {
  return request("/api/admin/retention/jurisdictions", { method: "POST", body: JSON.stringify(body) });
}

export function revokeAdminRetentionJurisdiction(id: string): Promise<{ ok: boolean }> {
  return request(`/api/admin/retention/jurisdictions/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function getAdminLegalHolds(query: { status?: string; limit?: number; offset?: number } = {}): Promise<{ holds: Array<Record<string, unknown>> }> {
  return request(`/api/admin/legal-holds${qs({ status: query.status, limit: query.limit, offset: query.offset })}`);
}

export function createAdminLegalHold(body: {
  name: string;
  description?: string;
  holdType: string;
  scope: Record<string, unknown>;
  authorityReference?: string;
  effectiveUntil?: string;
}): Promise<{ ok: boolean; id: string }> {
  return request("/api/admin/legal-holds", { method: "POST", body: JSON.stringify(body) });
}

export function liftAdminLegalHold(id: string, reason?: string): Promise<{ ok: boolean }> {
  return request(`/api/admin/legal-holds/${encodeURIComponent(id)}/lift`, { method: "POST", body: JSON.stringify({ reason }) });
}

export function getAdminProcessingRegister(query: { status?: string; limit?: number; offset?: number } = {}): Promise<{ entries: Array<Record<string, unknown>> }> {
  return request(`/api/admin/processing-register${qs({ status: query.status, limit: query.limit, offset: query.offset })}`);
}

export function createAdminProcessingActivity(body: {
  activityName: string;
  purpose: string;
  legalBasis: string;
  controller: string;
  processor?: string;
  dataCategories?: string[];
  dataSubjectCategories?: string[];
  recipientCategories?: string[];
  internationalTransfers?: string[];
  retentionPeriodDays?: number;
  securityMeasures?: string[];
  dpiaRequired?: boolean;
  dpiaReference?: string;
}): Promise<{ ok: boolean; id: string }> {
  return request("/api/admin/processing-register", { method: "POST", body: JSON.stringify(body) });
}

export function getAdminComplianceAudit(query: {
  eventType?: string;
  actorUid?: string;
  targetUid?: string;
  resourceType?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<{ entries: Array<Record<string, unknown>>; total: number }> {
  return request(`/api/admin/compliance-audit${qs({
    eventType: query.eventType,
    actorUid: query.actorUid,
    targetUid: query.targetUid,
    resourceType: query.resourceType,
    from: query.from,
    to: query.to,
    limit: query.limit,
    offset: query.offset,
  })}`);
}

export function getAdminExportJobs(query: { status?: string; type?: string; limit?: number; offset?: number } = {}): Promise<{ jobs: Array<Record<string, unknown>> }> {
  return request(`/api/admin/export-jobs${qs({ status: query.status, type: query.type, limit: query.limit, offset: query.offset })}`);
}

export function getAdminUserConsentHistory(uid: string, limit = 100): Promise<{
  history: Array<Record<string, unknown>>;
  preferences: Record<string, unknown> | null;
  records: Array<Record<string, unknown>>;
}> {
  return request(`/api/admin/consent-history/${encodeURIComponent(uid)}${qs({ limit })}`);
}

/* ── Content, Prompts, Questions, Icebreakers, Venues, Couples & Spotlights ── */

export function getAdminPromptAnswers(query: { status?: string; q?: string; limit?: number; offset?: number } = {}): Promise<{ answers: Array<Record<string, unknown>> }> {
  return request(`/api/admin/prompts/answers${qs({ status: query.status, q: query.q, limit: query.limit, offset: query.offset })}`);
}

export function moderateAdminPromptAnswer(id: string, status: "published" | "hidden"): Promise<{ ok: boolean }> {
  return request(`/api/admin/prompts/answers/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ status }) });
}

export function getAdminPromptFlags(query: { status?: string; limit?: number } = {}): Promise<{ flags: Array<Record<string, unknown>> }> {
  return request(`/api/admin/prompts/flags${qs({ status: query.status, limit: query.limit })}`);
}

export function getAdminMatchQuestions(): Promise<{ questions: Array<Record<string, unknown>> }> {
  return request("/api/admin/questions");
}

export function updateAdminMatchQuestion(id: string, body: { isPublic?: boolean; isPremium?: boolean; displayOrder?: number }): Promise<{ updated: boolean }> {
  return request(`/api/admin/questions/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) });
}

export function getAdminIcebreakerStats(): Promise<{
  icebreakers: Array<Record<string, unknown>>;
  totalUses: number;
  totalReplies: number;
  replyRate: number;
}> {
  return request("/api/admin/icebreakers/stats");
}

export function updateAdminIcebreaker(id: string, body: { active?: boolean; weight?: number }): Promise<{ ok: boolean }> {
  return request(`/api/admin/icebreakers/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify(body) });
}

export function getAdminMeetupVenues(status: "pending" | "published" | "hidden" = "pending"): Promise<{ items: Array<Record<string, unknown>> }> {
  return request(`/api/admin/meetup/venues${qs({ status })}`);
}

export function updateAdminMeetupVenue(id: string, body: { status?: "pending" | "published" | "hidden"; verified?: boolean; category?: string }): Promise<Record<string, unknown>> {
  return request(`/api/admin/meetup/venues/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) });
}

export function getAdminCoupleSpaces(query: { status?: string; q?: string; limit?: number } = {}): Promise<{ spaces: Array<Record<string, unknown>> }> {
  return request(`/api/admin/couple/spaces${qs({ status: query.status, q: query.q, limit: query.limit })}`);
}

export function endAdminCoupleSpace(id: string): Promise<{ ok: boolean; status: string }> {
  return request(`/api/admin/couple/spaces/${encodeURIComponent(id)}/end`, { method: "POST", body: "{}" });
}

export function getAdminSpotlightStats(): Promise<{
  days: number;
  totals: { sessions: number; coinsSpent: number; impressions: number; taps: number; tapRate: number; members: number };
  daily: Array<Record<string, unknown>>;
  top: Array<Record<string, unknown>>;
  prices: Array<{ durationMinutes: number; coins: number }>;
}> {
  return request("/api/admin/spotlight/stats");
}

export function grantAdminSpotlight(uid: string, durationMinutes: number): Promise<{ ok: boolean; id: string }> {
  return request("/api/admin/spotlight/grant", { method: "POST", body: JSON.stringify({ uid, durationMinutes }) });
}

/* ── Observability, Health, SLOs, Alerts, Traces & Logs ────────────────────── */

export function getAdminDetailedHealth(): Promise<{ status: string; timestamp: string; checks: Array<Record<string, unknown>> }> {
  return request("/health/detailed");
}

export function getAdminObservabilityHealth(): Promise<{ checks: Array<Record<string, unknown>> }> {
  return request("/api/observability/health");
}

export function getAdminObservabilitySLOs(): Promise<{ slos: Array<Record<string, unknown>> }> {
  return request("/api/observability/slos");
}

export function getAdminObservabilityAlerts(query: { status?: string; severity?: string } = {}): Promise<{ alerts: Array<Record<string, unknown>> }> {
  return request(`/api/observability/alerts${qs({ status: query.status, severity: query.severity })}`);
}

export function acknowledgeAdminObservabilityAlert(id: string): Promise<Record<string, unknown>> {
  return request(`/api/observability/alerts/${encodeURIComponent(id)}/acknowledge`, { method: "POST", body: "{}" });
}

export function getAdminObservabilityAlertRules(): Promise<{ rules: Array<Record<string, unknown>> }> {
  return request("/api/observability/alerts/rules");
}

export function createAdminAlertRule(body: {
  name: string;
  description?: string;
  metric: string;
  condition: "gt" | "lt" | "gte" | "lte" | "eq" | "neq";
  threshold: number;
  duration?: number;
  severity: "info" | "warning" | "critical";
  cooldown?: number;
  enabled?: boolean;
}): Promise<Record<string, unknown>> {
  return request("/api/observability/alerts/rules", { method: "POST", body: JSON.stringify(body) });
}

export function updateAdminAlertRule(id: string, body: { enabled?: boolean; threshold?: number; severity?: string }): Promise<Record<string, unknown>> {
  return request(`/api/observability/alerts/rules/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) });
}

export function deleteAdminAlertRule(id: string): Promise<{ ok: boolean }> {
  return request(`/api/observability/alerts/rules/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function getAdminObservabilityTraces(query: { traceId?: string; service?: string; operation?: string; minDuration?: number; limit?: number } = {}): Promise<{ traces: Array<Record<string, unknown>> }> {
  return request(`/api/observability/traces${qs({ traceId: query.traceId, service: query.service, operation: query.operation, minDuration: query.minDuration, limit: query.limit })}`);
}

export function getAdminObservabilityLogs(query: { level?: string; service?: string; traceId?: string; since?: string; limit?: number } = {}): Promise<{ logs: Array<Record<string, unknown>> }> {
  return request(`/api/observability/logs${qs({ level: query.level, service: query.service, traceId: query.traceId, since: query.since, limit: query.limit })}`);
}

export function getAdminObservabilityMetrics(): Promise<{ metrics: Array<Record<string, unknown>> }> {
  return request("/api/observability/metrics?format=json");
}

export function getAdminObservabilityErrors(
  query: { status?: string; source?: string; level?: string; q?: string; days?: number; limit?: number } = {},
): Promise<AdminObservabilityErrorsPayload> {
  return request<AdminObservabilityErrorsPayload>(
    `/api/observability/errors${qs({
      status: query.status,
      source: query.source,
      level: query.level,
      q: query.q,
      days: query.days,
      limit: query.limit,
    })}`,
  );
}

export function updateAdminObservabilityError(
  id: string,
  body: { status: ErrorEventRow["status"]; resolutionNote?: string },
): Promise<{ ok: boolean }> {
  return request(`/api/observability/errors/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

/* ── Accessibility AT Tests & Training, Segment Members, Economy & Perf Extras */

export function getAdminAccessibilityAtTests(): Promise<{ tests: Array<Record<string, unknown>> }> {
  return request("/api/admin/accessibility/at-tests");
}

export function createAdminAccessibilityAtTest(body: {
  assistiveTechnology: string;
  version?: string;
  platform: string;
  browser?: string;
  testSuite?: string;
  totalTests: number;
  passed: number;
  failed: number;
  skipped?: number;
  criticalFailures?: number;
  reportUrl?: string;
}): Promise<{ test: Record<string, unknown> }> {
  return request("/api/admin/accessibility/at-tests", { method: "POST", body: JSON.stringify(body) });
}

export function getAdminAccessibilityTraining(): Promise<{ training: Array<Record<string, unknown>> }> {
  return request("/api/admin/accessibility/training");
}

export function recordAdminAccessibilityTraining(body: {
  courseId: string;
  courseName: string;
  provider?: string;
  completedAt: string;
  expiresAt?: string;
  score?: number;
  certificateUrl?: string;
}): Promise<{ ok: boolean }> {
  return request("/api/admin/accessibility/training", { method: "POST", body: JSON.stringify(body) });
}

export function getAdminSegmentMembers(segmentId: string, query: { limit?: number; offset?: number } = {}): Promise<{ members: Array<Record<string, unknown>> }> {
  return request(`/api/admin/analytics/segments/${encodeURIComponent(segmentId)}/members${qs({ limit: query.limit, offset: query.offset })}`);
}

export function setAdminStaticSegmentMembers(segmentId: string, uids: string[], replace = false): Promise<{ ok: boolean; memberCount: number }> {
  return request(`/api/admin/analytics/segments/${encodeURIComponent(segmentId)}/members`, {
    method: "POST",
    body: JSON.stringify({ uids, replace }),
  });
}

export function getAdminEconomyAnalytics(uid?: string): Promise<Record<string, unknown>> {
  return request(`/api/admin/economy/analytics${qs({ uid })}`);
}

export function updateAdminEcosystemCurrency(id: string, body: { isActive?: boolean; convertible?: boolean; transferable?: boolean; description?: string }): Promise<{ ok: boolean }> {
  return request(`/api/admin/ecosystem/currencies/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) });
}

export function getAdminPerformanceViewRefreshes(viewName?: string): Promise<{ refreshes: Array<Record<string, unknown>> }> {
  return request(`/api/admin/performance/views/refreshes${qs({ view_name: viewName })}`);
}

export function getAdminPerformanceJobDefinitions(): Promise<{ definitions: Array<Record<string, unknown>> }> {
  return request("/api/admin/performance/job-definitions");
}

export function getAdminPerformanceJobExecutions(limit = 50): Promise<{ executions: Array<Record<string, unknown>> }> {
  return request(`/api/admin/performance/job-executions${qs({ limit })}`);
}

export function getAdminPerformanceEdgeScripts(): Promise<{ scripts: Array<Record<string, unknown>> }> {
  return request("/api/admin/performance/edge-scripts");
}

export function getAdminPerformanceAssets(status?: string): Promise<{ jobs: Array<Record<string, unknown>> }> {
  return request(`/api/admin/performance/assets${qs({ status })}`);
}

export function updateAdminIndexStats(body: { tableName: string; indexName: string; rowsScanned: number; rowsReturned: number; indexSizeBytes?: number }): Promise<{ ok: boolean }> {
  return request("/api/admin/performance/indexes/update", { method: "POST", body: JSON.stringify(body) });
}


/* ── Expanded Ecosystem Operations, Safety Command & User 360 ─────────────── */

export interface AdminEcosystemOverviewPayload {
  generatedAt: string;
  creators: { total: number; verified: number };
  economy: { activeCurrencies: number; activeItems: number; transactions24h: number };
  safety: {
    openIncidents: number;
    criticalIncidents: number;
    activeThreats: number;
    openModSignals: number;
    flaggedPrompts: number;
  };
  governance: {
    openDsars: number;
    overdueDsars: number;
    activeLegalHolds: number;
    activePolicies: number;
  };
  community: {
    activeCoupleSpaces: number;
    activeSpotlights: number;
    activeDatingPauses: number;
    publishedVenues: number;
    pendingVenues: number;
  };
  platform: {
    activeFlags: number;
    runningExperiments: number;
    deadJobs: number;
    queuedJobs: number;
  };
  recentRuns: Array<Record<string, unknown>>;
}

export function getAdminEcosystemOverview(): Promise<AdminEcosystemOverviewPayload> {
  return request("/api/admin/ecosystem/overview");
}

export function getAdminEcosystemCreators(): Promise<{ creators: Array<Record<string, unknown>> }> {
  return request("/api/admin/ecosystem/creators");
}

export function updateAdminCreator(
  uid: string,
  body: { verified?: boolean; isActive?: boolean; verificationTier?: string; reason?: string },
): Promise<{ ok: boolean; uid: string; verified: boolean; isActive: boolean; verificationTier: string }> {
  return request(`/api/admin/ecosystem/creators/${encodeURIComponent(uid)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function getAdminCreatorLedger(uid: string): Promise<{
  creator: Record<string, unknown>;
  revenue: Array<Record<string, unknown>>;
  tiers: Array<Record<string, unknown>>;
  tips: Array<Record<string, unknown>>;
}> {
  return request(`/api/admin/ecosystem/creators/${encodeURIComponent(uid)}/ledger`);
}

export function getAdminEcosystemCurrencies(): Promise<{ currencies: Array<Record<string, unknown>> }> {
  return request("/api/admin/ecosystem/currencies");
}

export function createAdminEcosystemCurrency(body: {
  name: string;
  symbol: string;
  type?: "earned" | "purchased" | "gift";
  description?: string;
  convertible?: boolean;
  transferable?: boolean;
}): Promise<{ currency: Record<string, unknown> }> {
  return request("/api/admin/ecosystem/currencies", { method: "POST", body: JSON.stringify(body) });
}

export function adjustAdminCurrencyBalance(
  currencyId: string,
  body: { uid: string; amount: number; reason?: string },
): Promise<{ ok: boolean; txId: string; delta: number; balanceBefore: number; balanceAfter: number }> {
  return request(`/api/admin/ecosystem/currencies/${encodeURIComponent(currencyId)}/adjust`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function getAdminShopItems(): Promise<{ items: Array<Record<string, unknown>> }> {
  return request("/api/admin/ecosystem/shop-items");
}

export function createAdminShopItem(body: {
  sku: string;
  name: string;
  description?: string;
  category: string;
  currencyId: string;
  price: number;
  inventory?: number;
  maxPerUser?: number | null;
}): Promise<{ ok: boolean; id: string }> {
  return request("/api/admin/ecosystem/shop-items", { method: "POST", body: JSON.stringify(body) });
}

export function updateAdminShopItem(
  id: string,
  body: { isActive?: boolean; price?: number; inventory?: number },
): Promise<{ ok: boolean }> {
  return request(`/api/admin/ecosystem/shop-items/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function runAdminEcosystemWorker(worker: string): Promise<{ ok: boolean; worker: string; processed: number; status: string }> {
  return request("/api/admin/ecosystem/workers/run", { method: "POST", body: JSON.stringify({ worker }) });
}

export function retryAllAdminDurableJobs(): Promise<{ ok: boolean; requeued: number }> {
  return request("/api/admin/ecosystem/reliability/retry-all", { method: "POST", body: "{}" });
}

export interface AdminUser360Payload {
  uid: string;
  trust: Record<string, unknown> | null;
  balances: Array<Record<string, unknown>>;
  spotlight: Array<Record<string, unknown>>;
  datingPause: Array<Record<string, unknown>>;
  creator: Record<string, unknown> | null;
  consent: Record<string, unknown> | null;
  incidents: Array<Record<string, unknown>>;
  dsars: Array<Record<string, unknown>>;
  restrictedSections?: string[];
  unavailableSections?: string[];
}

export function getAdminUser360(uid: string): Promise<AdminUser360Payload> {
  return request(`/api/admin/ecosystem/user-360/${encodeURIComponent(uid)}`);
}

/* ── Safety Command Center & Threat Intelligence ──────────────────────────── */

export function getAdminSafetyDashboard(): Promise<{
  summary: { openIncidents: number; criticalIncidents: number; recentActions24h: number; activeThreats: number };
  trustDistribution: Array<{ tier: string; count: number }>;
  moderationStats: Array<{ type: string; count: number }>;
  timestamp: string;
}> {
  return request("/api/safety/dashboard");
}

export function getAdminSafetyIncidents(query: {
  status?: string;
  severity?: string;
  type?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<{ incidents: Array<Record<string, unknown>> }> {
  return request(`/api/safety/incidents${qs({
    status: query.status,
    severity: query.severity,
    type: query.type,
    limit: query.limit,
    offset: query.offset,
  })}`);
}

export function updateAdminSafetyIncident(
  id: string,
  body: { status?: string; assignedTo?: string; resolution?: string },
): Promise<{ ok?: boolean; incident?: Record<string, unknown> }> {
  return request(`/api/safety/incidents/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) });
}

export function getAdminSafetyThreats(query: { status?: string; type?: string; limit?: number } = {}): Promise<{
  detections: Array<Record<string, unknown>>;
}> {
  return request(`/api/safety/threats${qs({ status: query.status, type: query.type, limit: query.limit })}`);
}

export function runAdminThreatScan(): Promise<{ detections: Array<Record<string, unknown>>; scannedAt?: string }> {
  return request("/api/safety/threats/scan", { method: "POST", body: "{}" });
}

export function mitigateAdminThreat(id: string, body: { action?: string; notes?: string } = {}): Promise<{ ok?: boolean }> {
  return request(`/api/safety/threats/${encodeURIComponent(id)}/mitigate`, { method: "POST", body: JSON.stringify(body) });
}

export function createAdminModerationAction(body: {
  incidentId?: string;
  type: "warning" | "content_removal" | "temp_suspension" | "perm_ban" | "shadow_ban" | "feature_restriction" | "verification_required" | "trust_score_adjustment" | "notification";
  targetUid: string;
  reason: string;
  duration?: number;
  metadata?: Record<string, unknown>;
}): Promise<{ ok?: boolean; action?: Record<string, unknown> }> {
  return request("/api/safety/moderation/actions", { method: "POST", body: JSON.stringify(body) });
}

export function getAdminUserTrustScore(uid: string): Promise<{ trustScore: Record<string, unknown> }> {
  return request(`/api/safety/trust-score${qs({ uid })}`);
}

/* ── Admin API keys ──────────────────────────────────────────────────────── */

export type AdminApiKeyRole = "owner" | "admin" | "manager" | "viewer";

export interface AdminApiKey {
  id: string;
  name: string;
  prefix: string;
  role: AdminApiKeyRole;
  fullAccess: boolean;
  ownerUid: string;
  createdBy: string;
  isActive: boolean;
  revokedAt: string | null;
  revokedBy: string | null;
  expiresAt: string | null;
  lastUsedAt: string | null;
  rateLimitPerMinute: number;
  rateLimitPerDay: number;
  createdAt: string;
  updatedAt: string;
  status: "active" | "expired" | "revoked";
  isExpired: boolean;
}

export interface AdminApiKeysPayload {
  keys: AdminApiKey[];
}

export interface AdminApiKeyCreateInput {
  name: string;
  role?: AdminApiKeyRole;
  fullAccess?: boolean;
  expiresInDays?: number | null;
  rateLimitPerMinute?: number;
  rateLimitPerDay?: number;
}

export interface AdminApiKeyUpdateInput {
  name?: string;
  role?: AdminApiKeyRole;
  fullAccess?: boolean;
  expiresInDays?: number | null;
  rateLimitPerMinute?: number;
  rateLimitPerDay?: number;
}

export interface AdminApiKeySecretPayload {
  key: AdminApiKey;
  rawKey: string;
}

export interface AdminApiKeyUsageEntry {
  date: string;
  method: string;
  path: string;
  statusCode: number;
  requestCount: number;
  lastRequestAt: string;
}

export interface AdminApiKeyUsagePayload {
  keyId: string;
  days: 7 | 30 | 90;
  fromDate: string;
  toDate: string;
  totals: { requests: number; errors: number };
  usage: AdminApiKeyUsageEntry[];
}

export function getAdminApiKeys(): Promise<AdminApiKeysPayload> {
  return request<AdminApiKeysPayload>("/api/admin/api-keys");
}

export function getAdminApiKey(id: string): Promise<{ key: AdminApiKey }> {
  return request(`/api/admin/api-keys/${encodeURIComponent(id)}`);
}

export function createAdminApiKey(body: AdminApiKeyCreateInput): Promise<AdminApiKeySecretPayload> {
  return request("/api/admin/api-keys", { method: "POST", body: JSON.stringify(body) });
}

export function updateAdminApiKey(id: string, body: AdminApiKeyUpdateInput): Promise<{ key: AdminApiKey }> {
  return request(`/api/admin/api-keys/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function revokeAdminApiKey(id: string): Promise<{ key: AdminApiKey }> {
  return request(`/api/admin/api-keys/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function rotateAdminApiKey(id: string): Promise<AdminApiKeySecretPayload> {
  return request(`/api/admin/api-keys/${encodeURIComponent(id)}/rotate`, { method: "POST" });
}

export function getAdminApiKeyUsage(id: string, days: 7 | 30 | 90 = 7): Promise<AdminApiKeyUsagePayload> {
  return request(`/api/admin/api-keys/${encodeURIComponent(id)}/usage${qs({ days })}`);
}
