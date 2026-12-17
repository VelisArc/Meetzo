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
import { requireAdminAccess } from "./adminAccess.js";

type Ctx = import("hono").Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;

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
  const db = getDB();
  const now = nowIso();
  const holds = await db.prepare(`
    SELECT id FROM legal_holds
    WHERE status = 'active'
      AND effective_from <= ?
      AND (effective_until IS NULL OR effective_until >= ?)
      AND scope_json LIKE ?
  `).bind(now, now, `%"${uid}"%`).all<{ id: string }>();
  return (holds.results || []).length > 0;
}

export async function isTableUnderLegalHold(tableName: string): Promise<boolean> {
  const db = getDB();
  const now = nowIso();
  const holds = await db.prepare(`
    SELECT id FROM legal_holds
    WHERE status = 'active'
      AND effective_from <= ?
      AND (effective_until IS NULL OR effective_until >= ?)
      AND scope_json LIKE ?
  `).bind(now, now, `%${tableName}%`).all<{ id: string }>();
  return (holds.results || []).length > 0;
}

// ---------------------------------------------------------------------------
// Retention Policy Execution Engine
// ---------------------------------------------------------------------------

interface RetentionExecutionResult {
  policyId: string;
  tableName: string;
  recordsAffected: number;
  status: "completed" | "partial" | "failed" | "skipped_hold";
  errorMessage: string | null;
  dryRun: boolean;
}

async function executeRetentionPolicy(
  policy: RetentionPolicy,
  dryRun: boolean,
): Promise<RetentionExecutionResult> {
  const db = getDB();
  const now = nowIso();
  const assignments = await db.prepare(`
    SELECT * FROM retention_assignments WHERE policy_id = ? ORDER BY priority DESC
  `).bind(policy.id).all<Record<string, unknown>>();

  let totalAffected = 0;
  let lastError: string | null = null;
  let overallStatus: RetentionExecutionResult["status"] = "completed";

  for (const assignment of assignments.results || []) {
    const tableName = assignment.table_name as string;
    const columnName = assignment.column_name as string | null;
    const conditionJson = assignment.condition_json as string | null;

    // Check legal hold
    if (await isTableUnderLegalHold(tableName)) {
      overallStatus = "skipped_hold";
      continue;
    }

    if (dryRun) continue;

    try {
      const cutoff = new Date(Date.now() - policy.retention_days * 86_400_000).toISOString();
      let sql = `DELETE FROM ${tableName} WHERE `;
      const params: unknown[] = [];

      if (columnName) {
        sql += `${columnName} <= ?`;
        params.push(cutoff);
      } else {
        sql += `created_at <= ?`;
        params.push(cutoff);
      }

      if (conditionJson) {
        try {
          const conditions = JSON.parse(conditionJson) as Record<string, unknown>;
          for (const [key, value] of Object.entries(conditions)) {
            if (typeof value === "string" && value.includes("$")) {
              // Template variable — skip for safety
              continue;
            }
            sql += ` AND ${key} = ?`;
            params.push(value);
          }
        } catch {
          // Malformed condition JSON — skip additional filters
        }
      }

      // Batch deletes (max 1000 per pass)
      let deleted = 0;
      while (true) {
        const result = await db.prepare(`${sql} LIMIT 1000`).bind(...params).run();
        const changes = Number(result.meta?.changes ?? 0);
        deleted += changes;
        if (changes < 1000) break;
      }

      totalAffected += deleted;
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      overallStatus = "failed";
    }
  }

  // Log the execution
  await db.prepare(`
    INSERT INTO retention_executions (
      id, policy_id, table_name, records_affected, bytes_freed,
      execution_time_ms, status, error_message, dry_run, executed_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(),
    policy.id,
    (assignments.results || [])[0]?.table_name as string || "unknown",
    totalAffected,
    0, // bytes not tracked at SQLite level
    0, // execution time not tracked
    overallStatus,
    lastError,
    dryRun ? 1 : 0,
    "system",
    now,
  ).run();

  return {
    policyId: policy.id,
    tableName: (assignments.results || [])[0]?.table_name as string || "unknown",
    recordsAffected: totalAffected,
    status: overallStatus,
    errorMessage: lastError,
    dryRun,
  };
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
    if (!requestType || !DSAR_SLA_DAYS[requestType]) {
      return err("Invalid requestType. Valid types: " + Object.keys(DSAR_SLA_DAYS).join(", "), 400);
    }

    const jurisdiction = typeof body.jurisdiction === "string" ? body.jurisdiction.slice(0, 40) : null;
    const scope = body.scope && typeof body.scope === "object" && !Array.isArray(body.scope) ? body.scope : {};
    const format = ["json", "csv", "pdf", "html"].includes(body.format || "") ? body.format : "json";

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

    await db.prepare(`
      INSERT INTO dsar_requests (
        id, uid, request_type, status, priority, jurisdiction,
        requested_scope_json, response_format, sla_deadline,
        metadata_json, created_at, updated_at
      ) VALUES (?, ?, ?, 'submitted', ?, ?, ?, ?, ?, '{}', ?, ?)
    `).bind(
      id, auth.uid, requestType, priority, jurisdiction,
      JSON.stringify(scope), format, slaDeadline, now, now,
    ).run();

    // Create an export job for access/portability requests
    if (requestType === "access" || requestType === "portability") {
      await db.prepare(`
        INSERT INTO data_export_jobs (
          id, uid, request_type, dsar_id, scope_json, format, status,
          requested_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?)
      `).bind(
        crypto.randomUUID(), auth.uid,
        requestType === "access" ? "dsar_access" : "dsar_portability",
        id, JSON.stringify(scope), format, auth.uid, now, now,
      ).run();
    }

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

    let sql = "SELECT id, request_type, status, priority, jurisdiction, sla_deadline, completed_at, rejection_reason, created_at, updated_at FROM dsar_requests WHERE uid = ?";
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
    await db.prepare("UPDATE dsar_requests SET status = 'withdrawn', updated_at = ? WHERE id = ?")
      .bind(now, id).run();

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
      // Recalculate SLA
      const slaDays = DSAR_PRIORITY_SLA_DAYS[body.priority as DsarPriority] || DSAR_SLA_DAYS[request.request_type];
      updates.push("sla_deadline = ?");
      params.push(new Date(Date.now() + slaDays * 86_400_000).toISOString());
    }

    if (body.assignedTo !== undefined) {
      updates.push("assigned_to = ?");
      params.push(body.assignedTo || null);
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
    params.push(now, id);

    await db.prepare(`UPDATE dsar_requests SET ${updates.join(", ")} WHERE id = ?`).bind(...params).run();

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

    const request = await db.prepare("SELECT * FROM dsar_requests WHERE id = ?").bind(id).first<DsarRequest>();
    if (!request) return err("Request not found", 404);

    const now = nowIso();
    await db.prepare("UPDATE dsar_requests SET assigned_to = ?, status = CASE WHEN status = 'submitted' THEN 'verified' ELSE status END, updated_at = ? WHERE id = ?")
      .bind(body.assignedTo || admin.uid, now, id).run();

    await logComplianceAudit({
      event_type: "dsar_assigned",
      actor_uid: admin.uid,
      actor_role: admin.role,
      target_uid: request.uid,
      resource_type: "dsar",
      resource_id: id,
      action: "assigned",
      after_json: { assignedTo: body.assignedTo || admin.uid },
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
    if (!body.retentionDays || typeof body.retentionDays !== "number" || body.retentionDays < 1) {
      return err("retentionDays must be a positive number", 400);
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

    if (typeof body.retentionDays === "number" && body.retentionDays >= 1) {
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

    const result = await executeRetentionPolicy(policy, true);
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

    const result = await executeRetentionPolicy(policy, false);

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
      now, body.effectiveUntil?.slice(0, 40) || null,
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
  const db = getDB();
  const current = new Date(now).toISOString();
  let count = 0;

  // Expire holds past their effective_until
  const expired = await db.prepare(
    "UPDATE legal_holds SET status = 'expired', updated_at = ? WHERE status = 'active' AND effective_until IS NOT NULL AND effective_until < ?"
  ).bind(nowIso(), current).run();
  count += Number(expired.meta?.changes ?? 0);

  return { count, degraded: false };
}

export async function processDsarSlas(now: number): Promise<{ count: number; degraded: boolean }> {
  const db = getDB();
  const current = new Date(now).toISOString();
  let count = 0;

  // Escalate overdue DSARs
  const overdue = await db.prepare(`
    UPDATE dsar_requests SET priority = 'high', status = CASE WHEN status = 'submitted' THEN 'verified' ELSE status END, updated_at = ?
    WHERE sla_deadline < ? AND status NOT IN ('completed', 'rejected', 'withdrawn') AND priority != 'urgent'
  `).bind(nowIso(), current).run();
  count += Number(overdue.meta?.changes ?? 0);

  return { count, degraded: false };
}

export async function processRetentionPolicies(now: number): Promise<{ count: number; degraded: boolean }> {
  const db = getDB();
  let count = 0;
  let degraded = false;

  // Only run legal_hold_aware policies — fixed/event_based/consent_based are manual
  const policies = await db.prepare(
    "SELECT * FROM retention_policies WHERE is_active = 1 AND retention_type = 'legal_hold_aware'"
  ).all<RetentionPolicy>();

  for (const policy of policies.results || []) {
    try {
      const result = await executeRetentionPolicy(policy, false);
      count += result.recordsAffected;
      if (result.status === "failed") degraded = true;
    } catch {
      degraded = true;
    }
  }

  return { count, degraded };
}