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
  AppealRow,
  AuditPayload,
  EmailTemplate,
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

export function getAdminFeedback(query: QueueQuery = {}): Promise<FeedbackRow[]> {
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
}): Promise<{ ok: boolean; key: string; enabled: boolean; rolloutPercent: number }> {
  return request("/api/admin/ecosystem/flags", { method: "PUT", body: JSON.stringify(body) });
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
