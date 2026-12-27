/**
 * Data Governance & Compliance Ecosystem
 *
 * Complete regulatory-compliance subsystem covering:
 *  - Consent History Ledger (append-only, every state change audited)
 *  - DSAR Lifecycle (GDPR Art. 15-22: access, rectification, erasure,
 *    restriction, portability, objection, automated decision-making)
 *  - Retention Policies Registry (per-category, legal-basis-aware)
 *  - Legal Hold (preserves data beyond retention for litigation/regulatory)
 *  - Compliance Audit Trail (append-only, who-did-what-when)
 *  - Data Processing Register (GDPR Art. 30)
 *  - Data Export Jobs (user-export, DSAR-portability, admin-export)
 *  - Consent Preferences (denormalized current-state for fast lookup)
 *  - Retention Execution Log (what was deleted/archived when)
 *
 * All admin endpoints use `requireAdminAccess`. All member endpoints use
 * `user(c)` and are ownership-scoped. The module registers itself as a single
 * Hono route set via `registerDataGovernanceRoutes(app)`.
 */

import { Hono } from "hono";
import crypto from "node:crypto";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { getAdminRole, requireAdminAccess } from "./adminAccess.js";
import { isAccountHeld } from "./legalHoldAccess.js";
import { accountExportNames, handleAccountExport } from "./accountExport.js";

type Ctx = import("hono").Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;

// A null expiry denotes a staff verification without a time limit. Malformed
// expirations fail closed so a corrupt timestamp cannot authorize an export.
function hasCurrentVerification(method: string | null, expiresAt: string | null, now = Date.now()): boolean {
  return Boolean(method) && (expiresAt === null || (Number.isFinite(Date.parse(expiresAt)) && Date.parse(expiresAt) > now));
}

function exportScopeNames(scope: unknown): string[] | undefined {
  if (!scope || typeof scope !== "object" || Array.isArray(scope) ||
      Object.keys(scope).some((key) => key !== "categories")) throw new Error("Invalid export scope");
  const categories = (scope as { categories?: unknown }).categories;
  if (categories === undefined) return undefined;
  const allowed = new Set(accountExportNames());
  if (!Array.isArray(categories) || !categories.length || categories.length > allowed.size ||
      categories.some((name) => typeof name !== "string" || !allowed.has(name))) throw new Error("Invalid export categories");
  return [...new Set(categories as string[])];
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ConsentHistoryEntry {
  id: string;
  uid: string;
  consent_type: string;
  previous_status: string | null;
  new_status: string;
  version: string;
  change_reason: string;
  changed_by: string;
  metadata_json: string;
  created_at: string;
}

export interface DsarRequest {
  id: string;
  uid: string;
  request_type: DsarRequestType;
  status: DsarStatus;
  priority: DsarPriority;
  jurisdiction: string | null;
  verification_method: string | null;
  verification_expires_at: string | null;
  requested_scope_json: string;
  response_data_json: string | null;
  response_format: string;
  assigned_to: string | null;
  sla_deadline: string;
  completed_at: string | null;
  rejection_reason: string | null;
  admin_notes: string | null;
  metadata_json: string;
  created_at: string;
  updated_at: string;
}

export type DsarRequestType =
  | "access"
  | "rectification"
  | "erasure"
  | "restriction"
  | "portability"
  | "objection"
  | "automated_decision";

export type DsarStatus =
  | "submitted"
  | "verified"
  | "in_progress"
  | "completed"
  | "rejected"
  | "withdrawn"
  | "escalated";

export type DsarPriority = "low" | "normal" | "high" | "urgent";

export interface RetentionPolicy {
  id: string;
  name: string;
  description: string | null;
  category: RetentionCategory;
  scope_json: string;
  retention_days: number;
  retention_type: RetentionType;
  event_trigger: string | null;
  legal_basis: string | null;
  applies_to_regions: string;
  is_active: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type RetentionCategory =
  | "messages"
  | "chat_media"
  | "call_recordings"
  | "analytics"
  | "logs"
  | "audit"
  | "billing"
  | "verification"
  | "safety"
  | "marketing"
  | "legal"
  | "custom";

export type RetentionType = "fixed" | "event_based" | "consent_based" | "legal_hold_aware";

export interface LegalHold {
  id: string;
  name: string;
  description: string | null;
  hold_type: LegalHoldType;
  scope_json: string;
  status: LegalHoldStatus;
  issued_by: string;
  authority_reference: string | null;
  effective_from: string;
  effective_until: string | null;
  lifted_by: string | null;
  lifted_at: string | null;
  lift_reason: string | null;
  metadata_json: string;
  created_at: string;
  updated_at: string;
}

export type LegalHoldType = "litigation" | "regulatory" | "investigation" | "audit" | "custom";
export type LegalHoldStatus = "active" | "lifted" | "expired";

export interface ProcessingRegisterEntry {
  id: string;
  activity_name: string;
  purpose: string;
  legal_basis: string;
  controller: string;
  processor: string | null;
  data_categories_json: string;
  data_subject_categories_json: string;
  recipient_categories_json: string;
  international_transfers_json: string;
  retention_period_days: number | null;
  security_measures_json: string;
  dpia_required: number;
  dpia_reference: string | null;
  status: ProcessingStatus;
  owner_uid: string | null;
  created_at: string;
  updated_at: string;
}

export type ProcessingStatus = "active" | "archived" | "under_review";

export interface ComplianceAuditEntry {
  id: string;
  event_type: string;
  actor_uid: string | null;
  actor_role: string | null;
  target_uid: string | null;
  resource_type: string | null;
  resource_id: string | null;
  action: string;
  before_json: string | null;
  after_json: string | null;
  legal_basis: string | null;
  ip_address: string | null;
  user_agent: string | null;
  metadata_json: string;
  created_at: string;
}

export interface DataExportJob {
  id: string;
  uid: string;
  request_type: ExportRequestType;
  dsar_id: string | null;
  scope_json: string;
  format: ExportFormat;
  status: ExportStatus;
  file_path: string | null;
  file_size_bytes: number | null;
  expires_at: string | null;
  error_message: string | null;
  requested_by: string;
  processed_by: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export type ExportRequestType = "user_export" | "dsar_portability" | "dsar_access" | "admin_export";
export type ExportFormat = "json" | "csv" | "pdf" | "html";
export type ExportStatus = "queued" | "processing" | "completed" | "failed" | "expired";

// ---------------------------------------------------------------------------
// Consent Types (single source of truth — mirrors safetyEnhancements.ts)
// ---------------------------------------------------------------------------

export const CONSENT_TYPES = [
  "data_processing",
  "marketing_emails",
  "push_notifications",
  "location_tracking",
  "analytics",
  "ai_profiling",
  "chat_recording",
  "video_call_recording",
  "photo_analysis",
  "third_party_sharing",
  "research_participation",
  "matchmaking",
  "safety_features",
  "emergency_contacts",
] as const;

export type ConsentType = typeof CONSENT_TYPES[number];

// ---------------------------------------------------------------------------
// SLA defaults per request type (GDPR: 30 days, CCPA: 45 days, urgent: 72h)
// ---------------------------------------------------------------------------

const DSAR_SLA_DAYS: Record<DsarRequestType, number> = {
  access: 30,
  rectification: 30,
  erasure: 30,
  restriction: 30,
  portability: 30,
  objection: 30,
  automated_decision: 30,
};

const DSAR_PRIORITY_SLA_DAYS: Record<DsarPriority, number | null> = {
  low: null,
  normal: null,
  high: null,
  urgent: 3,
};

// ---------------------------------------------------------------------------
// Compliance Audit Helper
// ---------------------------------------------------------------------------

async function logComplianceAudit(entry: {
  event_type: string;
  actor_uid?: string | null;
  actor_role?: string | null;
  target_uid?: string | null;
  resource_type?: string | null;
  resource_id?: string | null;
  action: string;
  before_json?: unknown;
  after_json?: unknown;
  legal_basis?: string | null;
  ip_address?: string | null;
  user_agent?: string | null;
  metadata_json?: unknown;
}): Promise<void> {
  const db = getDB();
  await db.prepare(`
    INSERT INTO compliance_audit_log (
      id, event_type, actor_uid, actor_role, target_uid, resource_type, resource_id,
      action, before_json, after_json, legal_basis, ip_address, user_agent, metadata_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(),
    entry.event_type,
    entry.actor_uid || null,
    entry.actor_role || null,
    entry.target_uid || null,
    entry.resource_type || null,
    entry.resource_id || null,
    entry.action,
    entry.before_json !== undefined ? JSON.stringify(entry.before_json) : null,
    entry.after_json !== undefined ? JSON.stringify(entry.after_json) : null,
    entry.legal_basis || null,
    entry.ip_address || null,
    entry.user_agent || null,
    JSON.stringify(entry.metadata_json || {}),
    nowIso(),
  ).run();
}

// ---------------------------------------------------------------------------
// Consent History Ledger (append-only)
// ---------------------------------------------------------------------------

export async function appendConsentHistory(
  uid: string,
  consentType: string,
  previousStatus: string | null,
  newStatus: string,
  version: string,
  changeReason: string,
  changedBy: string,
  metadata?: Record<string, unknown>,
): Promise<void> {
  const db = getDB();
  await db.prepare(`
    INSERT INTO consent_history (
      id, uid, consent_type, previous_status, new_status, version,
      change_reason, changed_by, metadata_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(),
    uid,
    consentType,
    previousStatus,
    newStatus,
    version,
    changeReason,
    changedBy,
    JSON.stringify(metadata || {}),
    nowIso(),
  ).run();

  // Also update the denormalized consent_preferences table
  await upsertConsentPreference(uid, consentType, newStatus, version);
}

/** consent_type → consent_preferences column. The column name is a fixed
 *  identifier from CONSENT_TYPES, never caller input. */
const CONSENT_PREFERENCE_COLUMNS: Record<string, string> = {
  data_processing: "data_processing",
  marketing_emails: "marketing_emails",
  push_notifications: "push_notifications",
  location_tracking: "location_tracking",
  analytics: "analytics",
  ai_profiling: "ai_profiling",
  chat_recording: "chat_recording",
  video_call_recording: "video_call_recording",
  photo_analysis: "photo_analysis",
  third_party_sharing: "third_party_sharing",
  research_participation: "research_participation",
  matchmaking: "matchmaking",
  safety_features: "safety_features",
  emergency_contacts: "emergency_contacts",
};

async function upsertConsentPreference(
  uid: string,
  consentType: string,
  status: string,
  version: string,
): Promise<void> {
  const db = getDB();
  const column = CONSENT_PREFERENCE_COLUMNS[consentType];
  if (!column) return;
  const now = nowIso();
  const value = status === "granted" ? 1 : 0;

  // One row per member; create it at the documented defaults on first write.
  await db.prepare(`
    INSERT INTO consent_preferences (uid, data_processing, marketing_emails, push_notifications,
      location_tracking, analytics, ai_profiling, chat_recording, video_call_recording,
      photo_analysis, third_party_sharing, research_participation, matchmaking,
      safety_features, emergency_contacts, version, updated_at, jurisdiction)
    VALUES (?, 1, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 1, 1, 1, ?, ?, 'global')
    ON CONFLICT(uid) DO UPDATE SET version = excluded.version, updated_at = excluded.updated_at
  `).bind(uid, version, now).run();

  await db.prepare(`UPDATE consent_preferences SET ${column} = ?, updated_at = ? WHERE uid = ?`)
    .bind(value, now, uid).run();
}

// ---------------------------------------------------------------------------
// Legal Hold Check
// ---------------------------------------------------------------------------

export async function isUnderLegalHold(uid: string): Promise<boolean> {
  return isAccountHeld(uid);
}

function tableHeldAt(tableName: string, now: string): boolean {
  const db = getDB().raw;
  const entityHold = db.prepare(`SELECT 1 FROM legal_hold_entities e JOIN legal_holds h ON h.id=e.hold_id
    WHERE h.status='active' AND (julianday(h.effective_from) IS NULL OR julianday(h.effective_from)<=julianday(?))
      AND (julianday(h.effective_until) IS NULL OR julianday(h.effective_until)>=julianday(?))
      AND (e.entity_type='user' OR lower(e.table_name)=lower(?) OR (e.entity_type='table' AND lower(e.entity_id)=lower(?))) LIMIT 1`)
    .get(now, now, tableName, tableName);
  if (entityHold) return true;
  const holds = db.prepare(`SELECT scope_json FROM legal_holds WHERE status='active'
    AND (julianday(effective_from) IS NULL OR julianday(effective_from)<=julianday(?))
    AND (julianday(effective_until) IS NULL OR julianday(effective_until)>=julianday(?))`)
    .all(now, now) as { scope_json: string }[];
  return holds.some(({ scope_json }) => {
    try {
      const scope = JSON.parse(scope_json) as { tables?: unknown };
      // A user-only, unrecognized or malformed scope may cover this table.
      if (!scope || (scope as { global?: unknown }).global || !Array.isArray(scope.tables) || !scope.tables.length ||
          scope.tables.some((name) => typeof name !== "string")) return true;
      return scope.tables.some((name: string) => name === "*" || name.toLowerCase() === tableName.toLowerCase());
    } catch { return true; }
  });
}

export async function isTableUnderLegalHold(tableName: string): Promise<boolean> {
  return tableHeldAt(tableName, nowIso());
}

/** Validate every identifier and filter before constructing a deletion query.
 * Governance records and system tables are never retention targets. */
function retentionTarget(table: unknown, column: unknown, condition: unknown): {
  table: string; column: string; filters: Array<[string, string | number | null]>;
} {
  const identifier = /^[A-Za-z][A-Za-z0-9_]{0,62}$/;
  const protectedTable = /^(?:sqlite_|_cf_|legal_hold|retention_|compliance_|consent_|dsar_|data_export_|auth_|session|profiles$|payments$|payment_fulfillments$)/i;
  if (typeof table !== "string" || !identifier.test(table) || protectedTable.test(table))
    throw new Error("Unsupported retention table");
  const db = getDB().raw;
  const entry = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(table) as { sql: string } | undefined;
  if (!entry || /CREATE\s+VIRTUAL\s+TABLE|WITHOUT\s+ROWID/i.test(entry.sql)) throw new Error("Unsupported retention table");
  const columns = new Set((db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[]).map((item) => item.name));
  const dateColumn = column || "created_at";
  if (typeof dateColumn !== "string" || !identifier.test(dateColumn) ||
      !/(?:_at|^timestamp|^date)$/i.test(dateColumn) || !columns.has(dateColumn))
    throw new Error("Invalid retention date column");
  const filters: Array<[string, string | number | null]> = [];
  if (condition != null) {
    const parsed: unknown = typeof condition === "string" ? JSON.parse(condition) : condition;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid retention filters");
    for (const [key, value] of Object.entries(parsed)) {
      if (!identifier.test(key) || !columns.has(key) ||
          !(value === null || typeof value === "string" || (typeof value === "number" && Number.isFinite(value))) ||
          (typeof value === "string" && value.includes("$"))) throw new Error("Invalid retention filters");
      filters.push([key, value]);
    }
  }
  return { table, column: dateColumn, filters };
}

/** Apply policy-wide restrictions as well as assignment filters. Unknown scope
 * rules must fail closed before any table is modified. */
function policyRetentionTarget(policy: RetentionPolicy, assignment: Record<string, unknown>): ReturnType<typeof retentionTarget> {
  const scope: unknown = JSON.parse(policy.scope_json || "{}");
  if (!scope || typeof scope !== "object" || Array.isArray(scope) ||
      Object.keys(scope).some((key) => key !== "tables" && key !== "conditions")) throw new Error("Invalid retention scope");
  const { tables, conditions } = scope as { tables?: unknown; conditions?: unknown };
  if (tables !== undefined && (!Array.isArray(tables) || tables.some((t) => typeof t !== "string") ||
      (tables.length > 0 && !tables.some((t: string) => t.toLowerCase() === String(assignment.table_name).toLowerCase())))) {
    throw new Error("Assignment is outside the retention policy scope");
  }
  const parseFilters = (value: unknown): Record<string, unknown> => {
    const parsed: unknown = typeof value === "string" ? JSON.parse(value) : value;
    if (parsed == null) return {};
    if (typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid retention filters");
    return parsed as Record<string, unknown>;
  };
  const globalFilters = parseFilters(conditions);
  const localFilters = parseFilters(assignment.condition_json);
  for (const [key, value] of Object.entries(globalFilters)) {
    if (Object.hasOwn(localFilters, key) && localFilters[key] !== value) throw new Error("Conflicting retention filters");
  }
  return retentionTarget(assignment.table_name, assignment.column_name, { ...globalFilters, ...localFilters });
}

const JURISDICTION_CODE = /^[A-Z]{2,3}(?:-[A-Z0-9]{1,3})?$/;

function policyRegions(policy: RetentionPolicy): string[] {
  const raw = (policy.applies_to_regions || "global").trim();
  if (raw.toLowerCase() === "global") return [];
  const codes = raw.split(",").map((code) => code.trim().toUpperCase());
  if (!codes.length || codes.some((code) => !JURISDICTION_CODE.test(code))) throw new Error("Invalid retention regions");
  return [...new Set(codes)];
}

function retentionUidColumn(table: string): string {
  const columns = new Set((getDB().raw.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[]).map((c) => c.name));
  const column = columns.has("uid") ? "uid" : columns.has("user_id") ? "user_id" : null;
  if (!column) throw new Error("Subject-scoped retention requires a user-owned table");
  return column;
}

function retentionTrigger(policy: RetentionPolicy, table: string): { uidColumn: string; kind: "consent" | "event"; name: string } | null {
  if (policy.retention_type !== "consent_based" && policy.retention_type !== "event_based") return null;
  const kind = policy.retention_type === "consent_based" ? "consent" : "event";
  const prefix = kind === "consent" ? "consent_withdrawn:" : "event:";
  const name = policy.event_trigger?.startsWith(prefix) ? policy.event_trigger.slice(prefix.length) : "";
  if (kind === "consent" ? !(CONSENT_TYPES as readonly string[]).includes(name) : !/^[a-z][a-z0-9_.-]{0,79}$/.test(name)) {
    throw new Error("Invalid retention trigger");
  }
  return { uidColumn: retentionUidColumn(table), kind, name };
}

// ---------------------------------------------------------------------------
// Retention Policy Execution Engine
// ---------------------------------------------------------------------------

interface RetentionExecutionResult {
  executionId: string | null;
  policyId: string;
  tableName: string;
  recordsAffected: number;
  status: "completed" | "partial" | "failed" | "skipped_hold";
  errorMessage: string | null;
  dryRun: boolean;
  details: RetentionExecutionDetail[];
}

interface RetentionExecutionDetail {
  assignmentId: string;
  tableName: string;
  cutoffAt: string | null;
  recordsAffected: number;
  status: RetentionExecutionResult["status"];
  errorMessage: string | null;
}

export async function executeRetentionPolicy(
  requestedPolicy: RetentionPolicy,
  dryRun: boolean,
  actorUid = "system",
  automatic = false,
): Promise<RetentionExecutionResult> {
  const db = getDB();
  const run = db.raw.transaction(() => {
    const startedAt = Date.now();
    const policy = db.raw.prepare("SELECT * FROM retention_policies WHERE id=?").get(requestedPolicy.id) as RetentionPolicy | undefined;
    if (!policy || !Number.isSafeInteger(policy.retention_days) || policy.retention_days < 1 || policy.retention_days > 1_000_000)
      throw new Error("Invalid retention policy");
    if (automatic && (!policy.is_active || !["legal_hold_aware", "consent_based", "event_based"].includes(policy.retention_type))) {
      return { executionId: null, policyId: policy.id, tableName: "unknown", recordsAffected: 0,
        status: "completed" as const, errorMessage: null, dryRun, details: [] };
    }
    const now = nowIso();
    const assignments = db.raw.prepare(`
      SELECT * FROM retention_assignments WHERE policy_id = ? ORDER BY priority DESC
    `).all(policy.id) as Record<string, unknown>[];

    let totalAffected = 0;
    let lastError: string | null = null;
    let overallStatus: RetentionExecutionResult["status"] = "completed";
    const details: RetentionExecutionDetail[] = [];
    const cutoff = new Date(Date.now() - policy.retention_days * 86_400_000).toISOString();

    // Validate the entire policy before deleting from any of its tables.
    for (const assignment of assignments) {
      try {
        const target = policyRetentionTarget(policy, assignment);
        retentionTrigger(policy, target.table);
        if (policyRegions(policy).length) retentionUidColumn(target.table);
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
        overallStatus = "failed";
        break;
      }
    }
    for (const assignment of overallStatus === "failed" ? [] : assignments) {
      const tableName = assignment.table_name as string;
      const detail: RetentionExecutionDetail = {
        assignmentId: String(assignment.id), tableName, cutoffAt: cutoff,
        recordsAffected: 0, status: "completed", errorMessage: null,
      };
      details.push(detail);

      try {
        const execute = db.raw.transaction(() => {
          const target = policyRetentionTarget(policy, assignment);
          const trigger = retentionTrigger(policy, target.table);
          if (tableHeldAt(target.table, now)) return { held: true, count: 0 };
          const clauses = trigger?.kind === "consent" ? [
            `EXISTS (SELECT 1 FROM consent_records cr WHERE cr.uid=t."${trigger.uidColumn}"
              AND cr.consent_type=? AND cr.status='withdrawn' AND cr.withdrawn_at IS NOT NULL
              AND julianday(cr.withdrawn_at) <= julianday(?)
              AND julianday(t."${target.column}") <= julianday(cr.withdrawn_at))`,
          ] : trigger?.kind === "event" ? [
            `EXISTS (SELECT 1 FROM retention_trigger_events e WHERE e.uid=t."${trigger.uidColumn}"
              AND e.event_name=? AND julianday(e.occurred_at) <= julianday(?)
              AND julianday(t."${target.column}") <= julianday(e.occurred_at))`,
          ] : [`t."${target.column}" <= ? AND julianday(t."${target.column}") <= julianday(?)`];
          const params: Array<string | number> = trigger ? [trigger.name, cutoff] : [cutoff, cutoff];
          for (const [key, value] of target.filters) {
            clauses.push(value === null ? `t."${key}" IS NULL` : `t."${key}" = ?`);
            if (value !== null) params.push(value);
          }
          const regions = policyRegions(policy);
          if (regions.length) {
            const uidColumn = retentionUidColumn(target.table);
            clauses.push(`EXISTS (SELECT 1 FROM retention_jurisdictions j WHERE j.uid=t."${uidColumn}"
              AND j.code IN (${regions.map(() => "?").join(",")}) AND j.revoked_at IS NULL
              AND julianday(j.effective_at) <= julianday(?)
              AND (j.expires_at IS NULL OR julianday(j.expires_at) > julianday(?)))`);
            params.push(...regions, now, now);
          }
          const where = clauses.join(" AND ");
          if (dryRun) {
            const row = db.raw.prepare(`SELECT COUNT(*) AS count FROM "${target.table}" AS t WHERE ${where}`)
              .get(...params) as { count: number };
            return { held: false, count: row.count };
          }
          const deleted = db.raw.prepare(`DELETE FROM "${target.table}" WHERE rowid IN
            (SELECT t.rowid FROM "${target.table}" AS t WHERE ${where} LIMIT 1000)`).run(...params);
          return { held: false, count: Number(deleted.changes) };
        });
        const result = dryRun ? execute.deferred() : execute.immediate();
        totalAffected += result.count;
        detail.recordsAffected = result.count;
        if (result.held) detail.status = "skipped_hold";
        else if (!dryRun && result.count === 1000) detail.status = "partial";
        if (result.held && overallStatus === "completed") overallStatus = "skipped_hold";
        if (!dryRun && result.count === 1000 && overallStatus !== "failed") overallStatus = "partial";
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
        detail.status = "failed";
        detail.errorMessage = lastError;
        overallStatus = "failed";
      }
    }

    // Log the execution
    const executionId = crypto.randomUUID();
    db.raw.prepare(`
      INSERT INTO retention_executions (
        id, policy_id, table_name, records_affected, bytes_freed,
        execution_time_ms, status, error_message, dry_run, executed_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      executionId,
      policy.id,
      assignments[0]?.table_name as string || "unknown",
      totalAffected,
      0, // bytes not tracked at SQLite level
      Date.now() - startedAt,
      overallStatus,
      lastError,
      dryRun ? 1 : 0,
      actorUid,
      now,
    );
    const insertDetail = db.raw.prepare(`INSERT INTO retention_execution_details
      (execution_id, assignment_id, table_name, cutoff_at, records_affected, status, error_message)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    for (const detail of details) insertDetail.run(executionId, detail.assignmentId, detail.tableName,
      detail.cutoffAt, detail.recordsAffected, detail.status, detail.errorMessage);

    return {
      executionId,
      policyId: policy.id,
      tableName: assignments[0]?.table_name as string || "unknown",
      recordsAffected: totalAffected,
      status: overallStatus,
      errorMessage: lastError,
      dryRun,
      details,
    };
  });
  return run.immediate();
}

// ---------------------------------------------------------------------------
// Route Registration
// ---------------------------------------------------------------------------

export function registerDataGovernanceRoutes(app: Hono<{ Variables: AppVariables }>): void {
  // =========================================================================
  // MEMBER-FACING ENDPOINTS
  // =========================================================================

  // --- Consent Preferences (fast current-state lookup) ---
  app.get("/api/privacy/consent", async (c) => {
    const auth = user(c);
    if (!auth) return err("Unauthorized", 401);

    const db = getDB();
    const prefs = await db.prepare("SELECT * FROM consent_preferences WHERE uid = ?")
      .bind(auth.uid).first<Record<string, unknown>>();

    if (!prefs) {
      // Return defaults
      return json(c, {
        preferences: {
          data_processing: 1,
          marketing_emails: 0,
          push_notifications: 1,
          location_tracking: 1,
          analytics: 1,
          ai_profiling: 1,
          chat_recording: 0,
          video_call_recording: 0,
          photo_analysis: 0,
          third_party_sharing: 0,
          research_participation: 0,
          matchmaking: 1,
          safety_features: 1,
          emergency_contacts: 1,
          version: "1.0",
          updated_at: nowIso(),
        },
      });
    }

    return json(c, { preferences: prefs });
  });

  // --- Consent History (member can see their own audit trail) ---
  app.get("/api/privacy/consent/history", async (c) => {
    const auth = user(c);
    if (!auth) return err("Unauthorized", 401);

    const db = getDB();
    const consentType = c.req.query("consent_type");
    const limit = Math.min(Number(c.req.query("limit") || 50), 200);
    const offset = Math.max(Number(c.req.query("offset") || 0), 0);

    let sql = "SELECT * FROM consent_history WHERE uid = ?";
    const params: unknown[] = [auth.uid];

    if (consentType) {
      sql += " AND consent_type = ?";
      params.push(consentType);
    }

    sql += " ORDER BY created_at DESC LIMIT ? OFFSET ?";
    params.push(limit, offset);

    const rows = await db.prepare(sql).bind(...params).all<ConsentHistoryEntry>();
    const count = await db.prepare("SELECT COUNT(*) as c FROM consent_history WHERE uid = ?" + (consentType ? " AND consent_type = ?" : ""))
      .bind(...(consentType ? [auth.uid, consentType] : [auth.uid])).first<{ c: number }>();

    return json(c, {
      history: rows.results || [],
      total: Number(count?.c || 0),
      limit,
      offset,
    });
  });

  // --- DSAR: Submit a request ---
  app.get("/api/privacy/export-categories", (c) => {
    if (!user(c)) return err("Unauthorized", 401);
    return json(c, { categories: accountExportNames() });
  });

  app.post("/api/privacy/dsar", async (c) => {
    const auth = user(c);
    if (!auth) return err("Unauthorized", 401);

    const db = getDB();
    const rate = await checkRateLimit(db, `dsar:${auth.uid}`, 5, 3_600_000);
    if (!rate.allowed) return err("Too many DSAR requests — try again later", 429);

    const body = await c.req.json().catch(() => ({})) as {
      requestType?: string;
      jurisdiction?: string;
      scope?: Record<string, unknown>;
      format?: string;
    };

    const requestType = body.requestType as DsarRequestType;
    if (!requestType || !Object.prototype.hasOwnProperty.call(DSAR_SLA_DAYS, requestType)) {
      return err("Invalid requestType. Valid types: " + Object.keys(DSAR_SLA_DAYS).join(", "), 400);
    }

    const jurisdiction = typeof body.jurisdiction === "string" ? body.jurisdiction.slice(0, 40) : null;
    if (body.scope !== undefined && (!body.scope || typeof body.scope !== "object" || Array.isArray(body.scope)))
      return err("Invalid request scope", 400);
    const scope = body.scope && typeof body.scope === "object" && !Array.isArray(body.scope) ? body.scope : {};
    const format = ["json", "csv", "pdf", "html"].includes(body.format || "") ? body.format : "json";
    if (requestType === "access" || requestType === "portability") {
      if (body.format !== undefined && body.format !== "json" && body.format !== "csv") return err("Exports support JSON and CSV", 400);
      try { exportScopeNames(scope); } catch { return err("Invalid export categories", 400); }
    }

    // Check for existing open request of the same type
    const existing = await db.prepare(
      "SELECT id FROM dsar_requests WHERE uid = ? AND request_type = ? AND status NOT IN ('completed', 'rejected', 'withdrawn')"
    ).bind(auth.uid, requestType).first<{ id: string }>();
    if (existing) {
      return err("An open request of this type already exists", 409);
    }

    // SLA calculation
    const priority: DsarPriority = "normal";
    const slaDays = DSAR_PRIORITY_SLA_DAYS[priority] || DSAR_SLA_DAYS[requestType];
    const slaDeadline = new Date(Date.now() + slaDays * 86_400_000).toISOString();

    const id = crypto.randomUUID();
    const now = nowIso();

    const statements = [db.prepare(`
      INSERT INTO dsar_requests (
        id, uid, request_type, status, priority, jurisdiction,
        requested_scope_json, response_format, sla_deadline,
        metadata_json, created_at, updated_at
      ) SELECT ?, ?, ?, 'submitted', ?, ?, ?, ?, ?, '{}', ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM dsar_requests WHERE uid=? AND request_type=?
        AND status NOT IN ('completed','rejected','withdrawn'))
    `).bind(
      id, auth.uid, requestType, priority, jurisdiction,
      JSON.stringify(scope), format, slaDeadline, now, now, auth.uid, requestType,
    )];

    // Create an export job for access/portability requests
    if (requestType === "access" || requestType === "portability") {
      statements.push(db.prepare(`
        INSERT INTO data_export_jobs (
          id, uid, request_type, dsar_id, scope_json, format, status,
          requested_by, created_at, updated_at
        ) SELECT ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ? WHERE changes()=1
      `).bind(
        crypto.randomUUID(), auth.uid,
        requestType === "access" ? "dsar_access" : "dsar_portability",
        id, JSON.stringify(scope), format, auth.uid, now, now,
      ));
    }
    const inserted = await db.batch(statements);
    if (!inserted[0]?.meta?.changes) return err("An open request of this type already exists", 409);

    // Audit log
    await logComplianceAudit({
      event_type: "dsar_submitted",
      actor_uid: auth.uid,
      actor_role: "user",
      target_uid: auth.uid,
      resource_type: "dsar",
      resource_id: id,
      action: "created",
      after_json: { requestType, jurisdiction, format },
      legal_basis: jurisdiction || "GDPR",
    });

    // Notify the member
    await db.prepare(`
      INSERT INTO notifications (id, uid, category, kind, title, body, url, created_at)
      VALUES (?, ?, 'system', 'dsar_submitted', ?, ?, ?, ?)
    `).bind(
      crypto.randomUUID(), auth.uid,
      "Data request submitted",
      `Your ${requestType} request has been received. We will respond within ${slaDays} days.`,
      "/privacy/controls",
      now,
    ).run();

    return json(c, {
      id,
      requestType,
      status: "submitted",
      slaDeadline,
      slaDays,
    }, 201);
  });

  // --- DSAR: List own requests ---
  app.get("/api/privacy/dsar", async (c) => {
    const auth = user(c);
    if (!auth) return err("Unauthorized", 401);

    const db = getDB();
    const status = c.req.query("status");
    const limit = Math.min(Number(c.req.query("limit") || 20), 50);
    const offset = Math.max(Number(c.req.query("offset") || 0), 0);

    let sql = `SELECT id, request_type, status, priority, jurisdiction, response_format, sla_deadline, completed_at,
      rejection_reason, created_at, updated_at,
      CASE WHEN COALESCE(verification_method,'') != '' AND
        (verification_expires_at IS NULL OR julianday(verification_expires_at) > julianday('now'))
        AND status IN ('verified','in_progress','completed','escalated')
        AND request_type IN ('access','portability') AND response_format IN ('json','csv') THEN 1 ELSE 0 END AS download_ready
      FROM dsar_requests WHERE uid = ?`;
    const params: unknown[] = [auth.uid];

    if (status) {
      sql += " AND status = ?";
      params.push(status);
    }

    sql += " ORDER BY created_at DESC LIMIT ? OFFSET ?";
    params.push(limit, offset);

    const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
    const count = await db.prepare("SELECT COUNT(*) as c FROM dsar_requests WHERE uid = ?" + (status ? " AND status = ?" : ""))
      .bind(...(status ? [auth.uid, status] : [auth.uid])).first<{ c: number }>();

    return json(c, {
      requests: rows.results || [],
      total: Number(count?.c || 0),
      limit,
      offset,
    });
  });

  // --- DSAR: Withdraw own request ---
  app.post("/api/privacy/dsar/:id/withdraw", async (c) => {
    const auth = user(c);
    if (!auth) return err("Unauthorized", 401);

    const db = getDB();
    const id = c.req.param("id");
    const request = await db.prepare("SELECT * FROM dsar_requests WHERE id = ? AND uid = ?")
      .bind(id, auth.uid).first<DsarRequest>();
    if (!request) return err("Request not found", 404);
    if (request.status === "completed" || request.status === "rejected" || request.status === "withdrawn") {
      return err("Request is already closed", 409);
    }

    const now = nowIso();
    const withdrawn = await db.batch([
      db.prepare(`UPDATE dsar_requests SET status='withdrawn',updated_at=?
        WHERE id=? AND uid=? AND status NOT IN ('completed','rejected','withdrawn')`).bind(now, id, auth.uid),
      db.prepare(`UPDATE data_export_jobs SET status='expired',updated_at=?
        WHERE dsar_id=? AND uid=? AND status IN ('queued','completed') AND changes()=1`).bind(now, id, auth.uid),
    ]);
    if (!withdrawn[0]?.meta?.changes) return err("Request is already closed", 409);

    await logComplianceAudit({
      event_type: "dsar_withdrawn",
      actor_uid: auth.uid,
      actor_role: "user",
      target_uid: auth.uid,
      resource_type: "dsar",
      resource_id: id,
      action: "withdrawn",
    });

    return json(c, { ok: true });
  });

  // --- DSAR: Get own request detail ---
  app.get("/api/privacy/dsar/:id", async (c) => {
    const auth = user(c);
    if (!auth) return err("Unauthorized", 401);

    const db = getDB();
    const id = c.req.param("id");
    const request = await db.prepare(
      "SELECT id, request_type, status, priority, jurisdiction, requested_scope_json, response_format, sla_deadline, completed_at, rejection_reason, created_at, updated_at FROM dsar_requests WHERE id = ? AND uid = ?"
    ).bind(id, auth.uid).first<Record<string, unknown>>();
    if (!request) return err("Request not found", 404);

    // Include communications
    const comms = await db.prepare(
      "SELECT id, direction, channel, subject, body, created_at FROM dsar_communications WHERE dsar_id = ? ORDER BY created_at ASC"
    ).bind(id).all<Record<string, unknown>>();

    return json(c, { request, communications: comms.results || [] });
  });

  // Stream only to the authenticated requester after explicit verification.
  // No personal-data files or public object URLs are created.
  app.get("/api/privacy/dsar/:id/download", async (c) => {
    const auth = user(c);
    if (!auth) return err("Unauthorized", 401);
    const db = getDB();
    const job = await db.prepare(`SELECT j.id,j.format,j.scope_json,d.status,d.verification_method,d.verification_expires_at
      FROM data_export_jobs j JOIN dsar_requests d ON d.id=j.dsar_id AND d.uid=j.uid
      WHERE d.id=? AND d.uid=? AND j.request_type IN ('dsar_access','dsar_portability')
        AND j.status IN ('queued','completed')`).bind(c.req.param("id"), auth.uid)
      .first<{ id: string; format: string; scope_json: string; status: string; verification_method: string | null; verification_expires_at: string | null }>();
    if (!job) return err("Export request not found", 404);
    if (!hasCurrentVerification(job.verification_method, job.verification_expires_at) || !["verified", "in_progress", "completed", "escalated"].includes(job.status))
      return err("Request verification is required", 409);
    if (job.format !== "json" && job.format !== "csv") return err("This export format is unavailable", 409);
    let names: string[] | undefined;
    try { names = exportScopeNames(JSON.parse(job.scope_json)); }
    catch { return err("This export scope requires review", 409); }
    const response = await handleAccountExport(c, { complete: true, format: job.format, names });
    if (!response.ok || !response.body) return response;
    let size = 0;
    const stream = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) { size += chunk.byteLength; controller.enqueue(chunk); },
      async flush() {
        const stamp = nowIso();
        await db.batch([
          db.prepare(`UPDATE data_export_jobs SET status='completed',file_size_bytes=?,completed_at=?,
            processed_by='system',updated_at=? WHERE id=? AND uid=? AND status IN ('queued','completed')`)
            .bind(size, stamp, stamp, job.id, auth.uid),
          db.prepare(`INSERT INTO compliance_audit_log
            (id,event_type,actor_uid,actor_role,target_uid,resource_type,resource_id,action,metadata_json,created_at)
            SELECT ?,'export_generated',?,'user',?,'dsar',?,'generated',?,? WHERE changes()=1`)
            .bind(crypto.randomUUID(), auth.uid, auth.uid, c.req.param("id"), JSON.stringify({ bytes: size, format: job.format }), stamp),
        ]);
      },
    }));
    return new Response(stream, { status: response.status, headers: response.headers });
  });

  // --- Data Export Jobs: List own exports ---
  app.get("/api/privacy/exports", async (c) => {
    const auth = user(c);
    if (!auth) return err("Unauthorized", 401);

    const db = getDB();
    const limit = Math.min(Number(c.req.query("limit") || 20), 50);
    const offset = Math.max(Number(c.req.query("offset") || 0), 0);

    const rows = await db.prepare(
      "SELECT id, request_type, format, status, file_size_bytes, expires_at, error_message, created_at, completed_at FROM data_export_jobs WHERE uid = ? ORDER BY created_at DESC LIMIT ? OFFSET ?"
    ).bind(auth.uid, limit, offset).all<Record<string, unknown>>();

    const count = await db.prepare("SELECT COUNT(*) as c FROM data_export_jobs WHERE uid = ?")
      .bind(auth.uid).first<{ c: number }>();

    return json(c, {
      exports: rows.results || [],
      total: Number(count?.c || 0),
      limit,
      offset,
    });
  });

  // =========================================================================
  // ADMIN ENDPOINTS
  // =========================================================================

  // --- DSAR Queue: List all requests ---
  app.get("/api/admin/dsar", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);

    const db = getDB();
    const status = c.req.query("status");
    const type = c.req.query("type");
    const priority = c.req.query("priority");
    const assignedTo = c.req.query("assignedTo");
    const overdue = c.req.query("overdue");
    const limit = Math.min(Number(c.req.query("limit") || 50), 200);
    const offset = Math.max(Number(c.req.query("offset") || 0), 0);

    let sql = `SELECT d.*, p.full_name as requester_name, p.email as requester_email
      FROM dsar_requests d
      LEFT JOIN profiles p ON p.uid = d.uid
      WHERE 1=1`;
    const params: unknown[] = [];

    if (status) { sql += " AND d.status = ?"; params.push(status); }
    if (type) { sql += " AND d.request_type = ?"; params.push(type); }
    if (priority) { sql += " AND d.priority = ?"; params.push(priority); }
    if (assignedTo) { sql += " AND d.assigned_to = ?"; params.push(assignedTo); }
    if (overdue === "true") {
      sql += " AND d.sla_deadline < ? AND d.status NOT IN ('completed', 'rejected', 'withdrawn')";
      params.push(nowIso());
    }

    sql += " ORDER BY CASE d.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, d.sla_deadline ASC LIMIT ? OFFSET ?";
    params.push(limit, offset);

    const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
    const countSql = "SELECT COUNT(*) as c FROM dsar_requests WHERE 1=1" +
      (status ? " AND status = ?" : "") +
      (type ? " AND request_type = ?" : "") +
      (priority ? " AND priority = ?" : "") +
      (assignedTo ? " AND assigned_to = ?" : "");
    const countParams: unknown[] = [];
    if (status) countParams.push(status);
    if (type) countParams.push(type);
    if (priority) countParams.push(priority);
    if (assignedTo) countParams.push(assignedTo);
    const count = await db.prepare(countSql).bind(...countParams).first<{ c: number }>();

    // Stats
    const stats = await db.prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'submitted' THEN 1 ELSE 0 END) as submitted,
        SUM(CASE WHEN status = 'verified' THEN 1 ELSE 0 END) as verified,
        SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) as inProgress,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed,
        SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejected,
        SUM(CASE WHEN status = 'escalated' THEN 1 ELSE 0 END) as escalated,
        SUM(CASE WHEN sla_deadline < ? AND status NOT IN ('completed','rejected','withdrawn') THEN 1 ELSE 0 END) as overdue
      FROM dsar_requests
    `).bind(nowIso()).first<Record<string, number>>();

    return json(c, {
      requests: rows.results || [],
      total: Number(count?.c || 0),
      stats: stats || {},
      limit,
      offset,
    });
  });

  // --- DSAR: Update status ---
  app.patch("/api/admin/dsar/:id", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);

    const db = getDB();
    const id = c.req.param("id");
    const body = await c.req.json().catch(() => ({})) as {
      status?: string;
      priority?: string;
      assignedTo?: string;
      adminNotes?: string;
      rejectionReason?: string;
    };

    const request = await db.prepare("SELECT * FROM dsar_requests WHERE id = ?").bind(id).first<DsarRequest>();
    if (!request) return err("Request not found", 404);

    const now = nowIso();
    const updates: string[] = [];
    const params: unknown[] = [];

    if (body.status) {
      const validStatuses: DsarStatus[] = ["submitted", "verified", "in_progress", "completed", "rejected", "withdrawn", "escalated"];
      if (!validStatuses.includes(body.status as DsarStatus)) return err("Invalid status", 400);
      if (["completed", "rejected", "withdrawn"].includes(request.status) && body.status !== request.status)
        return err("Request is already closed", 409);
      if (["in_progress", "completed"].includes(body.status) && !hasCurrentVerification(request.verification_method, request.verification_expires_at))
        return err("Verify the requester before processing this request", 409);
      if (body.status === "verified" && !hasCurrentVerification(request.verification_method, request.verification_expires_at)) {
        updates.push("verification_method = 'admin_override'", "verification_expires_at = NULL", "verification_token_hash = NULL");
      }
      updates.push("status = ?");
      params.push(body.status);
      if (body.status === "completed") {
        updates.push("completed_at = ?");
        params.push(now);
      }
    }

    if (body.priority) {
      const validPriorities: DsarPriority[] = ["low", "normal", "high", "urgent"];
      if (!validPriorities.includes(body.priority as DsarPriority)) return err("Invalid priority", 400);
      updates.push("priority = ?");
      params.push(body.priority);
      // A priority change may shorten the deadline. It must never restart
      // the request's original response clock.
      const slaDays = DSAR_PRIORITY_SLA_DAYS[body.priority as DsarPriority] || DSAR_SLA_DAYS[request.request_type];
      const originalDeadline = Date.parse(request.sla_deadline);
      const submittedAt = Date.parse(request.created_at);
      if (!Number.isFinite(originalDeadline) || !Number.isFinite(submittedAt)) return err("Invalid request deadline", 409);
      const priorityDeadline = submittedAt + slaDays * 86_400_000;
      updates.push("sla_deadline = ?");
      params.push(new Date(Math.min(originalDeadline, priorityDeadline)).toISOString());
    }

    if (body.assignedTo !== undefined) {
      if (body.assignedTo !== null && typeof body.assignedTo !== "string") return err("Invalid assignee", 400);
      const assignee = body.assignedTo === "self" ? admin.uid : body.assignedTo;
      if (assignee && !(await getAdminRole(assignee))) return err("Assignee must be an administrator", 400);
      updates.push("assigned_to = ?");
      params.push(assignee || null);
    }

    if (body.adminNotes !== undefined) {
      updates.push("admin_notes = ?");
      params.push(body.adminNotes?.slice(0, 5000) || null);
    }

    if (body.rejectionReason !== undefined) {
      updates.push("rejection_reason = ?");
      params.push(body.rejectionReason?.slice(0, 2000) || null);
    }

    if (updates.length === 0) return err("No updates provided", 400);

    updates.push("updated_at = ?");
    params.push(now, id, request.status);

    const updated = await db.prepare(`UPDATE dsar_requests SET ${updates.join(", ")} WHERE id=? AND status=?`).bind(...params).run();
    if (!updated.meta?.changes) return err("Request changed. Refresh and retry.", 409);

    // Audit
    await logComplianceAudit({
      event_type: "dsar_updated",
      actor_uid: admin.uid,
      actor_role: admin.role,
      target_uid: request.uid,
      resource_type: "dsar",
      resource_id: id,
      action: "updated",
      after_json: body,
    });

    // Notify the requester
    const statusMessages: Record<string, string> = {
      verified: "Your data request has been verified and is now being processed.",
      in_progress: "Your data request is actively being prepared.",
      completed: "Your data request has been completed. You can download your data from the privacy controls page.",
      rejected: "Your data request could not be fulfilled. Please contact support for details.",
      escalated: "Your data request has been escalated for priority handling.",
    };

    if (body.status && statusMessages[body.status]) {
      await db.prepare(`
        INSERT INTO notifications (id, uid, category, kind, title, body, url, created_at)
        VALUES (?, ?, 'system', 'dsar_update', ?, ?, ?, ?)
      `).bind(
        crypto.randomUUID(), request.uid,
        "Data request update",
        statusMessages[body.status],
        "/privacy/controls",
        now,
      ).run();
    }

    return json(c, { ok: true });
  });

  // --- DSAR: Assign to admin ---
  app.post("/api/admin/dsar/:id/assign", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);

    const db = getDB();
    const id = c.req.param("id");
    const body = await c.req.json().catch(() => ({})) as { assignedTo?: string };
    if (body.assignedTo !== undefined && typeof body.assignedTo !== "string") return err("Invalid assignee", 400);
    const assignee = !body.assignedTo || body.assignedTo === "self" ? admin.uid : body.assignedTo;
    if (!(await getAdminRole(assignee))) return err("Assignee must be an administrator", 400);

    const request = await db.prepare("SELECT * FROM dsar_requests WHERE id = ?").bind(id).first<DsarRequest>();
    if (!request) return err("Request not found", 404);

    const now = nowIso();
    await db.prepare("UPDATE dsar_requests SET assigned_to = ?, updated_at = ? WHERE id = ?")
      .bind(assignee, now, id).run();

    await logComplianceAudit({
      event_type: "dsar_assigned",
      actor_uid: admin.uid,
      actor_role: admin.role,
      target_uid: request.uid,
      resource_type: "dsar",
      resource_id: id,
      action: "assigned",
      after_json: { assignedTo: assignee },
    });

    return json(c, { ok: true });
  });

  // --- Retention Policies: List ---
  app.get("/api/admin/retention/policies", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);

    const db = getDB();
    const category = c.req.query("category");
    const active = c.req.query("active");

    let sql = "SELECT * FROM retention_policies WHERE 1=1";
    const params: unknown[] = [];
    if (category) { sql += " AND category = ?"; params.push(category); }
    if (active !== undefined) { sql += " AND is_active = ?"; params.push(active === "true" ? 1 : 0); }
    sql += " ORDER BY category, name";

    const rows = await db.prepare(sql).bind(...params).all<RetentionPolicy>();

    // Include assignment counts
    const assignments = await db.prepare("SELECT policy_id, COUNT(*) as count FROM retention_assignments GROUP BY policy_id").all<{ policy_id: string; count: number }>();
    const assignmentMap: Record<string, number> = {};
    for (const a of assignments.results || []) assignmentMap[a.policy_id] = Number(a.count);

    return json(c, {
      policies: (rows.results || []).map((p) => ({ ...p, assignmentCount: assignmentMap[p.id] || 0 })),
    });
  });

  // --- Retention Policies: Create ---
  app.post("/api/admin/retention/policies", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);

    const db = getDB();
    const body = await c.req.json().catch(() => ({})) as {
      name?: string;
      description?: string;
      category?: string;
      scope?: Record<string, unknown>;
      retentionDays?: number;
      retentionType?: string;
      eventTrigger?: string;
      legalBasis?: string;
      appliesToRegions?: string;
    };

    if (!body.name || typeof body.name !== "string") return err("name is required", 400);
    if (!body.category || !["messages", "chat_media", "call_recordings", "analytics", "logs", "audit", "billing", "verification", "safety", "marketing", "legal", "custom"].includes(body.category)) {
      return err("Invalid category", 400);
    }
    if (typeof body.retentionDays !== "number" || !Number.isSafeInteger(body.retentionDays) || body.retentionDays < 1 || body.retentionDays > 1_000_000) {
      return err("retentionDays must be an integer between 1 and 1000000", 400);
    }

    const validRetentionTypes = ["fixed", "event_based", "consent_based", "legal_hold_aware"];
    if (body.retentionType && !validRetentionTypes.includes(body.retentionType)) return err("Invalid retentionType", 400);

    const id = crypto.randomUUID();
    const now = nowIso();

    // Check name uniqueness
    const existing = await db.prepare("SELECT id FROM retention_policies WHERE name = ?").bind(body.name.trim()).first<{ id: string }>();
    if (existing) return err("A policy with this name already exists", 409);

    await db.prepare(`
      INSERT INTO retention_policies (
        id, name, description, category, scope_json, retention_days,
        retention_type, event_trigger, legal_basis, applies_to_regions,
        is_active, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    `).bind(
      id, body.name.trim(), body.description?.slice(0, 2000) || null,
      body.category, JSON.stringify(body.scope || {}),
      Math.floor(body.retentionDays),
      body.retentionType || "fixed",
      body.eventTrigger?.slice(0, 200) || null,
      body.legalBasis?.slice(0, 200) || null,
      body.appliesToRegions?.slice(0, 500) || "global",
      admin.uid, now, now,
    ).run();

    await logComplianceAudit({
      event_type: "retention_policy_created",
      actor_uid: admin.uid,
      actor_role: admin.role,
      resource_type: "retention_policy",
      resource_id: id,
      action: "created",
      after_json: { name: body.name, category: body.category, retentionDays: body.retentionDays },
    });

    return json(c, { ok: true, id }, 201);
  });

  // --- Retention Policies: Update ---
  app.patch("/api/admin/retention/policies/:id", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);

    const db = getDB();
    const id = c.req.param("id");
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;

    const policy = await db.prepare("SELECT * FROM retention_policies WHERE id = ?").bind(id).first<RetentionPolicy>();
    if (!policy) return err("Policy not found", 404);

    const updates: string[] = [];
    const params: unknown[] = [];

    if (body.retentionDays !== undefined && (typeof body.retentionDays !== "number" ||
      !Number.isSafeInteger(body.retentionDays) || body.retentionDays < 1 || body.retentionDays > 1_000_000)) {
      return err("retentionDays must be an integer between 1 and 1000000", 400);
    }
    if (typeof body.retentionDays === "number") {
      updates.push("retention_days = ?");
      params.push(Math.floor(body.retentionDays));
    }
    if (typeof body.description === "string") {
      updates.push("description = ?");
      params.push(body.description.slice(0, 2000));
    }
    if (typeof body.isActive === "boolean") {
      updates.push("is_active = ?");
      params.push(body.isActive ? 1 : 0);
    }
    if (typeof body.legalBasis === "string") {
      updates.push("legal_basis = ?");
      params.push(body.legalBasis.slice(0, 200));
    }

    if (updates.length === 0) return err("No updates provided", 400);

    updates.push("updated_at = ?");
    params.push(nowIso(), id);

    await db.prepare(`UPDATE retention_policies SET ${updates.join(", ")} WHERE id = ?`).bind(...params).run();

    await logComplianceAudit({
      event_type: "retention_policy_updated",
      actor_uid: admin.uid,
      actor_role: admin.role,
      resource_type: "retention_policy",
      resource_id: id,
      action: "updated",
      after_json: body,
    });

    return json(c, { ok: true });
  });

  // --- Retention Policies: Delete ---
  app.delete("/api/admin/retention/policies/:id", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);

    const db = getDB();
    const id = c.req.param("id");
    const policy = await db.prepare("SELECT * FROM retention_policies WHERE id = ?").bind(id).first<RetentionPolicy>();
    if (!policy) return err("Policy not found", 404);

    // Check for active assignments
    const assignments = await db.prepare("SELECT COUNT(*) as c FROM retention_assignments WHERE policy_id = ?").bind(id).first<{ c: number }>();
    if (Number(assignments?.c || 0) > 0) {
      return err("Cannot delete: policy has active table assignments. Remove assignments first.", 409);
    }

    await db.prepare("DELETE FROM retention_policies WHERE id = ?").bind(id).run();

    await logComplianceAudit({
      event_type: "retention_policy_deleted",
      actor_uid: admin.uid,
      actor_role: admin.role,
      resource_type: "retention_policy",
      resource_id: id,
      action: "deleted",
      before_json: { name: policy.name, category: policy.category },
    });

    return json(c, { ok: true });
  });

  // --- Retention Assignments: Create ---
  app.get("/api/admin/retention/policies/:id/assignments", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);
    const rows = await getDB().prepare("SELECT * FROM retention_assignments WHERE policy_id=? ORDER BY priority DESC,id")
      .bind(c.req.param("id")).all<Record<string, unknown>>();
    return json(c, { assignments: rows.results || [] });
  });

  app.delete("/api/admin/retention/assignments/:id", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);
    const id = c.req.param("id");
    const result = await getDB().prepare("DELETE FROM retention_assignments WHERE id=?").bind(id).run();
    if (!result.meta?.changes) return err("Assignment not found", 404);
    await logComplianceAudit({
      event_type: "retention_policy_updated", actor_uid: admin.uid, actor_role: admin.role,
      resource_type: "retention_assignment", resource_id: id, action: "deleted",
    });
    return json(c, { ok: true });
  });

  app.post("/api/admin/retention/assignments", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);

    const db = getDB();
    const body = await c.req.json().catch(() => ({})) as {
      policyId?: string;
      tableName?: string;
      columnName?: string;
      condition?: Record<string, unknown>;
      priority?: number;
    };

    if (!body.policyId || !body.tableName) return err("policyId and tableName are required", 400);
    try {
      retentionTarget(body.tableName, body.columnName, body.condition);
    } catch {
      return err("Invalid retention target, date column or filters", 400);
    }

    const policy = await db.prepare("SELECT id FROM retention_policies WHERE id = ?").bind(body.policyId).first<{ id: string }>();
    if (!policy) return err("Policy not found", 404);

    const id = crypto.randomUUID();
    await db.prepare(`
      INSERT INTO retention_assignments (id, policy_id, table_name, column_name, condition_json, priority, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id, body.policyId, body.tableName,
      body.columnName?.slice(0, 100) || null,
      body.condition ? JSON.stringify(body.condition) : null,
      body.priority ?? 0,
      nowIso(),
    ).run();

    await logComplianceAudit({
      event_type: "retention_policy_updated", actor_uid: admin.uid, actor_role: admin.role,
      resource_type: "retention_assignment", resource_id: id, action: "created",
      after_json: { policyId: body.policyId, tableName: body.tableName },
    });

    return json(c, { ok: true, id }, 201);
  });

  // --- Retention: Dry run ---
  app.post("/api/admin/retention/execute/:policyId/dry-run", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);

    const db = getDB();
    const policyId = c.req.param("policyId");
    const policy = await db.prepare("SELECT * FROM retention_policies WHERE id = ?").bind(policyId).first<RetentionPolicy>();
    if (!policy) return err("Policy not found", 404);

    const result = await executeRetentionPolicy(policy, true, admin.uid);
    return json(c, { result });
  });

  // --- Retention: Execute ---
  app.post("/api/admin/retention/execute/:policyId", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);

    const db = getDB();
    const policyId = c.req.param("policyId");
    const policy = await db.prepare("SELECT * FROM retention_policies WHERE id = ?").bind(policyId).first<RetentionPolicy>();
    if (!policy) return err("Policy not found", 404);

    const result = await executeRetentionPolicy(policy, false, admin.uid);

    await logComplianceAudit({
      event_type: "retention_executed",
      actor_uid: admin.uid,
      actor_role: admin.role,
      resource_type: "retention_policy",
      resource_id: policyId,
      action: "executed",
      after_json: result,
    });

    return json(c, { result });
  });

  // --- Retention: Execution history ---
  app.get("/api/admin/retention/jurisdictions", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);
    const uid = c.req.query("uid");
    if (!uid || uid.length > 128) return err("uid is required", 400);
    const rows = await getDB().prepare(`SELECT id, code, source_reference, assigned_by, effective_at, expires_at,
      revoked_at, revoked_by, created_at FROM retention_jurisdictions WHERE uid=? ORDER BY created_at DESC LIMIT 200`)
      .bind(uid).all();
    return json(c, { jurisdictions: rows.results || [] });
  });

  app.post("/api/admin/retention/jurisdictions", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);
    const body = await c.req.json().catch(() => null) as {
      uid?: unknown; code?: unknown; sourceReference?: unknown; expiresAt?: unknown;
    } | null;
    if (!body || typeof body.uid !== "string" || !body.uid.trim() || body.uid.length > 128 ||
        typeof body.code !== "string" || !JURISDICTION_CODE.test(body.code) ||
        typeof body.sourceReference !== "string" || !body.sourceReference.trim() || body.sourceReference.length > 200 ||
        (body.expiresAt != null && typeof body.expiresAt !== "string")) return err("Invalid jurisdiction assignment", 400);
    const expiry = typeof body.expiresAt === "string" ? Date.parse(body.expiresAt) : null;
    if (expiry !== null && (!Number.isFinite(expiry) || expiry <= Date.now())) return err("Invalid expiry", 400);
    const { uid, code, sourceReference } = body;
    const db = getDB().raw;
    const stamp = nowIso();
    const id = crypto.randomUUID();
    const outcome = db.transaction(() => {
      if (!db.prepare("SELECT 1 FROM profiles WHERE uid=?").get(uid)) return "missing";
      db.prepare(`UPDATE retention_jurisdictions SET revoked_at=?,revoked_by=? WHERE uid=? AND code=?
        AND revoked_at IS NULL AND expires_at IS NOT NULL AND julianday(expires_at)<=julianday(?)`)
        .run(stamp, admin.uid, uid, code, stamp);
      if (db.prepare("SELECT 1 FROM retention_jurisdictions WHERE uid=? AND code=? AND revoked_at IS NULL").get(uid, code)) return "exists";
      db.prepare(`INSERT INTO retention_jurisdictions
        (id,uid,code,source_reference,assigned_by,effective_at,expires_at,created_at) VALUES (?,?,?,?,?,?,?,?)`)
        .run(id, uid, code, sourceReference, admin.uid, stamp, expiry === null ? null : new Date(expiry).toISOString(), stamp);
      return "created";
    }).immediate();
    if (outcome === "missing") return err("Account not found", 404);
    if (outcome === "exists") return err("Jurisdiction is already active", 409);
    await logComplianceAudit({ event_type: "retention_jurisdiction_assigned", actor_uid: admin.uid, actor_role: admin.role,
      target_uid: uid, resource_type: "retention_jurisdiction", resource_id: id, action: "created", after_json: { code } });
    return json(c, { id }, 201);
  });

  app.delete("/api/admin/retention/jurisdictions/:id", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);
    const id = c.req.param("id");
    const db = getDB().raw;
    const result = db.prepare("UPDATE retention_jurisdictions SET revoked_at=?,revoked_by=? WHERE id=? AND revoked_at IS NULL")
      .run(nowIso(), admin.uid, id);
    if (!result.changes) return err("Active jurisdiction not found", 404);
    await logComplianceAudit({ event_type: "retention_jurisdiction_revoked", actor_uid: admin.uid, actor_role: admin.role,
      resource_type: "retention_jurisdiction", resource_id: id, action: "revoked" });
    return json(c, { ok: true });
  });

  app.post("/api/admin/retention/events", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);
    const body = await c.req.json().catch(() => null) as {
      eventName?: unknown; uid?: unknown; sourceId?: unknown; occurredAt?: unknown;
    } | null;
    if (!body || typeof body.eventName !== "string" || !/^[a-z][a-z0-9_.-]{0,79}$/.test(body.eventName) ||
        typeof body.uid !== "string" || !body.uid.trim() || body.uid.length > 128 ||
        typeof body.sourceId !== "string" || !body.sourceId.trim() || body.sourceId.length > 200 ||
        typeof body.occurredAt !== "string") return err("Invalid retention event", 400);
    const time = Date.parse(body.occurredAt);
    if (!Number.isFinite(time) || time > Date.now()) return err("Invalid event time", 400);
    const { eventName, uid, sourceId } = body;
    const occurredAt = new Date(time).toISOString();
    const db = getDB().raw;
    const result = db.transaction(() => {
      const existing = db.prepare(`SELECT id,occurred_at FROM retention_trigger_events
        WHERE event_name=? AND uid=? AND source_id=?`).get(eventName, uid, sourceId) as { id: string; occurred_at: string } | undefined;
      if (existing) return { ...existing, created: false };
      const id = crypto.randomUUID();
      db.prepare(`INSERT INTO retention_trigger_events (id,event_name,uid,source_id,occurred_at,recorded_by,created_at)
        VALUES (?,?,?,?,?,?,?)`).run(id, eventName, uid, sourceId, occurredAt, admin.uid, nowIso());
      return { id, occurred_at: occurredAt, created: true };
    }).immediate();
    if (result.occurred_at !== occurredAt) return err("Source event already exists with a different time", 409);
    if (result.created) await logComplianceAudit({ event_type: "retention_event_recorded", actor_uid: admin.uid,
      actor_role: admin.role, target_uid: body.uid, resource_type: "retention_event", resource_id: result.id, action: "created" });
    return json(c, { id: result.id, created: result.created }, result.created ? 201 : 200);
  });

  app.get("/api/admin/retention/executions", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);

    const db = getDB();
    const limit = Math.min(Number(c.req.query("limit") || 50), 200);
    const offset = Math.max(Number(c.req.query("offset") || 0), 0);

    const rows = await db.prepare(`
      SELECT re.*, rp.name as policy_name, rp.category
      FROM retention_executions re
      LEFT JOIN retention_policies rp ON rp.id = re.policy_id
      ORDER BY re.created_at DESC LIMIT ? OFFSET ?
    `).bind(limit, offset).all<Record<string, unknown>>();

    return json(c, { executions: rows.results || [], limit, offset });
  });

  app.get("/api/admin/retention/executions/:id/details", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);
    const db = getDB();
    const id = c.req.param("id");
    const execution = await db.prepare("SELECT id FROM retention_executions WHERE id = ?").bind(id).first();
    if (!execution) return err("Execution not found", 404);
    const details = await db.prepare(`SELECT assignment_id, table_name, cutoff_at, records_affected, status, error_message
      FROM retention_execution_details WHERE execution_id = ? ORDER BY table_name, assignment_id`).bind(id).all();
    return json(c, { executionId: id, details: details.results || [] });
  });

  // --- Legal Holds: List ---
  app.get("/api/admin/legal-holds", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);

    const db = getDB();
    const status = c.req.query("status");
    const limit = Math.min(Number(c.req.query("limit") || 50), 200);
    const offset = Math.max(Number(c.req.query("offset") || 0), 0);

    let sql = "SELECT * FROM legal_holds WHERE 1=1";
    const params: unknown[] = [];
    if (status) { sql += " AND status = ?"; params.push(status); }
    sql += " ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'expired' THEN 1 ELSE 2 END, created_at DESC LIMIT ? OFFSET ?";
    params.push(limit, offset);

    const rows = await db.prepare(sql).bind(...params).all<LegalHold>();
    return json(c, { holds: rows.results || [], limit, offset });
  });

  // --- Legal Holds: Create ---
  app.post("/api/admin/legal-holds", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);

    const db = getDB();
    const body = await c.req.json().catch(() => ({})) as {
      name?: string;
      description?: string;
      holdType?: string;
      scope?: Record<string, unknown>;
      authorityReference?: string;
      effectiveUntil?: string;
    };

    if (!body.name || typeof body.name !== "string") return err("name is required", 400);
    if (!body.holdType || !["litigation", "regulatory", "investigation", "audit", "custom"].includes(body.holdType)) {
      return err("Invalid holdType", 400);
    }
    if (!body.scope || typeof body.scope !== "object") return err("scope is required", 400);
    if (Array.isArray(body.scope)) return err("Invalid scope", 400);
    const until = body.effectiveUntil ? Date.parse(body.effectiveUntil) : null;
    if (until !== null && (!Number.isFinite(until) || until <= Date.now())) return err("Invalid effectiveUntil", 400);

    const id = crypto.randomUUID();
    const now = nowIso();

    await db.prepare(`
      INSERT INTO legal_holds (
        id, name, description, hold_type, scope_json, status,
        issued_by, authority_reference, effective_from, effective_until,
        metadata_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, '{}', ?, ?)
    `).bind(
      id, body.name.trim(), body.description?.slice(0, 2000) || null,
      body.holdType, JSON.stringify(body.scope),
      admin.uid, body.authorityReference?.slice(0, 500) || null,
      now, until === null ? null : new Date(until).toISOString(),
      now, now,
    ).run();

    await logComplianceAudit({
      event_type: "legal_hold_placed",
      actor_uid: admin.uid,
      actor_role: admin.role,
      resource_type: "legal_hold",
      resource_id: id,
      action: "created",
      after_json: { name: body.name, holdType: body.holdType },
    });

    return json(c, { ok: true, id }, 201);
  });

  // --- Legal Holds: Lift ---
  app.post("/api/admin/legal-holds/:id/lift", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);

    const db = getDB();
    const id = c.req.param("id");
    const body = await c.req.json().catch(() => ({})) as { reason?: string };

    const hold = await db.prepare("SELECT * FROM legal_holds WHERE id = ?").bind(id).first<LegalHold>();
    if (!hold) return err("Hold not found", 404);
    if (hold.status !== "active") return err("Hold is not active", 409);

    const now = nowIso();
    await db.prepare("UPDATE legal_holds SET status = 'lifted', lifted_by = ?, lifted_at = ?, lift_reason = ?, updated_at = ? WHERE id = ?")
      .bind(admin.uid, now, body.reason?.slice(0, 2000) || null, now, id).run();

    await logComplianceAudit({
      event_type: "legal_hold_lifted",
      actor_uid: admin.uid,
      actor_role: admin.role,
      resource_type: "legal_hold",
      resource_id: id,
      action: "lifted",
      after_json: { reason: body.reason },
    });

    return json(c, { ok: true });
  });

  // --- Processing Register (Art. 30): List ---
  app.get("/api/admin/processing-register", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);

    const db = getDB();
    const status = c.req.query("status");
    const limit = Math.min(Number(c.req.query("limit") || 100), 500);
    const offset = Math.max(Number(c.req.query("offset") || 0), 0);

    let sql = "SELECT * FROM processing_register WHERE 1=1";
    const params: unknown[] = [];
    if (status) { sql += " AND status = ?"; params.push(status); }
    sql += " ORDER BY activity_name LIMIT ? OFFSET ?";
    params.push(limit, offset);

    const rows = await db.prepare(sql).bind(...params).all<ProcessingRegisterEntry>();
    return json(c, { entries: rows.results || [], limit, offset });
  });

  // --- Processing Register: Create ---
  app.post("/api/admin/processing-register", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);

    const db = getDB();
    const body = await c.req.json().catch(() => ({})) as {
      activityName?: string;
      purpose?: string;
      legalBasis?: string;
      controller?: string;
      processor?: string;
      dataCategories?: string[];
      dataSubjectCategories?: string[];
      recipientCategories?: string[];
      internationalTransfers?: string[];
      retentionPeriodDays?: number;
      securityMeasures?: string[];
      dpiaRequired?: boolean;
      dpiaReference?: string;
    };

    if (!body.activityName || !body.purpose || !body.legalBasis || !body.controller) {
      return err("activityName, purpose, legalBasis, and controller are required", 400);
    }

    const id = crypto.randomUUID();
    const now = nowIso();

    await db.prepare(`
      INSERT INTO processing_register (
        id, activity_name, purpose, legal_basis, controller, processor,
        data_categories_json, data_subject_categories_json, recipient_categories_json,
        international_transfers_json, retention_period_days, security_measures_json,
        dpia_required, dpia_reference, status, owner_uid, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
    `).bind(
      id, body.activityName.slice(0, 500), body.purpose.slice(0, 2000),
      body.legalBasis.slice(0, 200), body.controller.slice(0, 500),
      body.processor?.slice(0, 500) || null,
      JSON.stringify(body.dataCategories || []),
      JSON.stringify(body.dataSubjectCategories || []),
      JSON.stringify(body.recipientCategories || []),
      JSON.stringify(body.internationalTransfers || []),
      body.retentionPeriodDays || null,
      JSON.stringify(body.securityMeasures || []),
      body.dpiaRequired ? 1 : 0,
      body.dpiaReference?.slice(0, 500) || null,
      admin.uid, now, now,
    ).run();

    await logComplianceAudit({
      event_type: "processing_activity_created",
      actor_uid: admin.uid,
      actor_role: admin.role,
      resource_type: "processing_activity",
      resource_id: id,
      action: "created",
      after_json: { activityName: body.activityName },
    });

    return json(c, { ok: true, id }, 201);
  });

  // --- Compliance Audit Log: List ---
  app.get("/api/admin/compliance-audit", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);

    const db = getDB();
    const eventType = c.req.query("eventType");
    const actorUid = c.req.query("actorUid");
    const targetUid = c.req.query("targetUid");
    const resourceType = c.req.query("resourceType");
    const from = c.req.query("from");
    const to = c.req.query("to");
    const limit = Math.min(Number(c.req.query("limit") || 100), 500);
    const offset = Math.max(Number(c.req.query("offset") || 0), 0);

    let sql = `SELECT ca.*, p.full_name as actor_name, t.full_name as target_name
      FROM compliance_audit_log ca
      LEFT JOIN profiles p ON p.uid = ca.actor_uid
      LEFT JOIN profiles t ON t.uid = ca.target_uid
      WHERE 1=1`;
    const params: unknown[] = [];
    if (eventType) { sql += " AND ca.event_type = ?"; params.push(eventType); }
    if (actorUid) { sql += " AND ca.actor_uid = ?"; params.push(actorUid); }
    if (targetUid) { sql += " AND ca.target_uid = ?"; params.push(targetUid); }
    if (resourceType) { sql += " AND ca.resource_type = ?"; params.push(resourceType); }
    if (from) { sql += " AND ca.created_at >= ?"; params.push(from); }
    if (to) { sql += " AND ca.created_at <= ?"; params.push(to); }
    sql += " ORDER BY ca.created_at DESC LIMIT ? OFFSET ?";
    params.push(limit, offset);

    const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
    const count = await db.prepare("SELECT COUNT(*) as c FROM compliance_audit_log WHERE 1=1" +
      (eventType ? " AND event_type = ?" : "") +
      (actorUid ? " AND actor_uid = ?" : "") +
      (targetUid ? " AND target_uid = ?" : "") +
      (resourceType ? " AND resource_type = ?" : "") +
      (from ? " AND created_at >= ?" : "") +
      (to ? " AND created_at <= ?" : "")
    ).bind(...(
      [eventType, actorUid, targetUid, resourceType, from, to].filter(Boolean)
    )).first<{ c: number }>();

    return json(c, {
      entries: rows.results || [],
      total: Number(count?.c || 0),
      limit,
      offset,
    });
  });

  // --- Data Export Jobs: Admin list ---
  app.get("/api/admin/export-jobs", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);

    const db = getDB();
    const status = c.req.query("status");
    const type = c.req.query("type");
    const limit = Math.min(Number(c.req.query("limit") || 50), 200);
    const offset = Math.max(Number(c.req.query("offset") || 0), 0);

    let sql = `SELECT ej.*, p.full_name as requester_name
      FROM data_export_jobs ej
      LEFT JOIN profiles p ON p.uid = ej.uid
      WHERE 1=1`;
    const params: unknown[] = [];
    if (status) { sql += " AND ej.status = ?"; params.push(status); }
    if (type) { sql += " AND ej.request_type = ?"; params.push(type); }
    sql += " ORDER BY ej.created_at DESC LIMIT ? OFFSET ?";
    params.push(limit, offset);

    const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
    return json(c, { jobs: rows.results || [], limit, offset });
  });

  // --- Consent History: Admin view for a specific user ---
  app.get("/api/admin/consent-history/:uid", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);

    const db = getDB();
    const targetUid = c.req.param("uid");
    const limit = Math.min(Number(c.req.query("limit") || 100), 500);

    const history = await db.prepare(
      "SELECT * FROM consent_history WHERE uid = ? ORDER BY created_at DESC LIMIT ?"
    ).bind(targetUid, limit).all<ConsentHistoryEntry>();

    const prefs = await db.prepare("SELECT * FROM consent_preferences WHERE uid = ?")
      .bind(targetUid).first<Record<string, unknown>>();

    const records = await db.prepare("SELECT * FROM consent_records WHERE uid = ? ORDER BY consent_type, updated_at DESC")
      .bind(targetUid).all<Record<string, unknown>>();

    return json(c, {
      history: history.results || [],
      preferences: prefs || null,
      records: records.results || [],
    });
  });

  // --- Governance Dashboard: Summary stats ---
  app.get("/api/admin/governance/dashboard", async (c) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403);

    const db = getDB();

    const [dsarStats, retentionStats, holdStats, auditStats, exportStats, consentStats] = await Promise.all([
      db.prepare(`
        SELECT
          COUNT(*) as total,
          SUM(CASE WHEN status IN ('submitted','verified','in_progress') THEN 1 ELSE 0 END) as open,
          SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed,
          SUM(CASE WHEN sla_deadline < ? AND status NOT IN ('completed','rejected','withdrawn') THEN 1 ELSE 0 END) as overdue
        FROM dsar_requests
      `).bind(nowIso()).first<Record<string, number>>(),

      db.prepare(`
        SELECT
          COUNT(*) as totalPolicies,
          SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) as activePolicies
        FROM retention_policies
      `).first<Record<string, number>>(),

      db.prepare(`
        SELECT
          COUNT(*) as totalHolds,
          SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as activeHolds
        FROM legal_holds
      `).first<Record<string, number>>(),

      db.prepare("SELECT COUNT(*) as total FROM compliance_audit_log").first<{ total: number }>(),

      db.prepare(`
        SELECT
          COUNT(*) as total,
          SUM(CASE WHEN status = 'queued' THEN 1 ELSE 0 END) as queued,
          SUM(CASE WHEN status = 'processing' THEN 1 ELSE 0 END) as processing,
          SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed
        FROM data_export_jobs
      `).first<Record<string, number>>(),

      db.prepare(`
        SELECT COUNT(DISTINCT uid) as usersWithConsent
        FROM consent_preferences
      `).first<Record<string, number>>(),
    ]);

    return json(c, {
      dsar: dsarStats || {},
      retention: retentionStats || {},
      legalHolds: holdStats || {},
      audit: auditStats || {},
      exports: exportStats || {},
      consent: consentStats || {},
    });
  });
}

// ---------------------------------------------------------------------------
// Worker Integration: Called from ecosystemWorkers.ts
// ---------------------------------------------------------------------------

export async function processExpiredLegalHolds(now: number): Promise<{ count: number; degraded: boolean }> {
  const db = getDB().raw;
  const current = new Date(now).toISOString();
  const expire = db.transaction(() => {
    const holds = db.prepare(`SELECT id FROM legal_holds WHERE status='active'
      AND julianday(effective_until)<julianday(?) ORDER BY effective_until LIMIT 100`)
      .all(current) as { id: string }[];
    const update = db.prepare("UPDATE legal_holds SET status='expired',updated_at=? WHERE id=? AND status='active'");
    const audit = db.prepare(`INSERT INTO compliance_audit_log
      (id,event_type,actor_role,resource_type,resource_id,action,created_at)
      VALUES(?,'legal_hold_expired','system','legal_hold',?,'expired',?)`);
    let count = 0;
    for (const hold of holds) {
      if (!update.run(current, hold.id).changes) continue;
      audit.run(crypto.randomUUID(), hold.id, current);
      count++;
    }
    return count;
  });
  return { count: expire.immediate(), degraded: false };
}

export async function processDsarSlas(now: number): Promise<{ count: number; degraded: boolean }> {
  const db = getDB();
  const current = new Date(now).toISOString();
  let count = 0;

  // Escalate overdue DSARs
  const overdue = await db.prepare(`
    UPDATE dsar_requests SET priority = 'urgent', status = 'escalated', updated_at = ?
    WHERE julianday(sla_deadline) < julianday(?) AND status IN ('submitted','verified','in_progress','escalated')
      AND (priority != 'urgent' OR status != 'escalated')
  `).bind(nowIso(), current).run();
  count += Number(overdue.meta?.changes ?? 0);

  return { count, degraded: false };
}

export async function processRetentionPolicies(now: number): Promise<{ count: number; degraded: boolean }> {
  const db = getDB();
  let count = 0;
  let degraded = false;

  // Triggered policies are subject-scoped; fixed policies remain manual.
  const recent = new Date(now - 60 * 60_000).toISOString();
  const policies = await db.prepare(`SELECT p.* FROM retention_policies p
    WHERE p.is_active=1 AND p.retention_type IN ('legal_hold_aware','consent_based','event_based')
      AND NOT EXISTS (SELECT 1 FROM retention_executions e WHERE e.policy_id=p.id
        AND e.dry_run=0 AND e.created_at>=? AND e.status!='partial')`).bind(recent).all<RetentionPolicy>();

  for (const policy of policies.results || []) {
    try {
      const result = await executeRetentionPolicy(policy, false, "system", true);
      count += result.recordsAffected;
      if (result.status === "failed") degraded = true;
    } catch {
      degraded = true;
    }
  }

  return { count, degraded };
}
