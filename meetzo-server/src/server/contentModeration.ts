/**
 * Content Moderation Engine
 *
 * Policy-driven moderation: configurable per-category policies, AI/heuristic
 * analysis that can open cases automatically, a human review queue, appeals,
 * transparency statistics and authority reporting.
 *
 * The schema lives in migrations/0106_content_moderation_engine.sql. The
 * CREATE TABLE IF NOT EXISTS statements are kept here as well so databases
 * that predate that migration (or tests running against fresh temp databases)
 * still work.
 */

import type { Context } from "hono";
import crypto from "node:crypto";
import { getDB, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { createNotification } from "./notifications.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export type ModerationPolicy = {
  id: string;
  name: string;
  description: string | null;
  category: string;
  severity: string;
  action: string;
  auto_enforce: number;
  threshold: number;
  languages: string;
  patterns: string;
  keywords: string;
  contexts: string;
  is_active: number;
};

export type ModerationCase = {
  id: string;
  content_id: string;
  content_type: string;
  content_uid: string;
  reporter_uid: string | null;
  policy_id: string;
  status: string;
  priority: string;
  confidence: number;
  matched_patterns: string;
  ai_analysis: string;
  human_decision: string | null;
  appeal: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
};

export type ModerationAction = {
  id: string;
  case_id: string;
  action: string;
  target_uid: string;
  target_content_id: string;
  duration: number | null;
  reasoning: string;
  moderator_uid: string;
  executed_at: string;
  expires_at: string | null;
  is_active: number;
};

// ─────────────────────────────────────────────────────────────────────────────
// Schema bootstrap
// ─────────────────────────────────────────────────────────────────────────────

async function ensureModerationTables(): Promise<void> {
  const db = getDB();
  await db.exec(`
    CREATE TABLE IF NOT EXISTS cm_policies (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, category TEXT NOT NULL,
      severity TEXT NOT NULL, action TEXT NOT NULL, auto_enforce INTEGER NOT NULL,
      threshold INTEGER NOT NULL, languages TEXT NOT NULL, patterns TEXT NOT NULL,
      keywords TEXT NOT NULL, contexts TEXT NOT NULL, created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL, created_by TEXT NOT NULL, is_active INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS cm_cases (
      id TEXT PRIMARY KEY, content_id TEXT NOT NULL, content_type TEXT NOT NULL,
      content_uid TEXT NOT NULL, reporter_uid TEXT, policy_id TEXT NOT NULL,
      status TEXT NOT NULL, priority TEXT NOT NULL, confidence INTEGER NOT NULL,
      matched_patterns TEXT NOT NULL, ai_analysis TEXT NOT NULL, human_decision TEXT,
      appeal TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, resolved_at TEXT
    );
    CREATE TABLE IF NOT EXISTS cm_actions (
      id TEXT PRIMARY KEY, case_id TEXT NOT NULL, action TEXT NOT NULL,
      target_uid TEXT NOT NULL, target_content_id TEXT NOT NULL, duration INTEGER,
      reasoning TEXT NOT NULL, moderator_uid TEXT NOT NULL, executed_at TEXT NOT NULL,
      expires_at TEXT, is_active INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS cm_authority_reports (
      id TEXT PRIMARY KEY, case_id TEXT NOT NULL, action_id TEXT NOT NULL,
      target_uid TEXT NOT NULL, target_content_id TEXT NOT NULL, reported_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'submitted', external_reference TEXT, notes TEXT
    );
  `);
}

const DEFAULT_POLICIES: Array<Pick<ModerationPolicy, "name" | "description" | "category" | "severity" | "action" | "auto_enforce" | "threshold"> & { keywords: string[] }> = [
  { name: "Violence", description: "Threats or incitement of violence", category: "violence", severity: "high", action: "suspend", auto_enforce: 0, threshold: 60, keywords: ["kill you", "kill him", "kill her", "kill them", "murder", "stab you", "shoot you", "shoot him", "attack you", "beat you up"] },
  { name: "Self-harm", description: "Self-harm or suicide content", category: "self_harm", severity: "critical", action: "warn", auto_enforce: 0, threshold: 60, keywords: ["suicide", "kill myself", "end my life", "self harm", "self-harm", "cut myself", "want to die"] },
  { name: "Spam", description: "Spam or unsolicited promotion", category: "spam", severity: "low", action: "remove", auto_enforce: 1, threshold: 70, keywords: ["buy now", "free money", "click here", "promo code", "act fast", "limited offer", "make money fast"] },
  { name: "Harassment", description: "Harassment or bullying", category: "harassment", severity: "medium", action: "warn", auto_enforce: 0, threshold: 65, keywords: ["loser", "worthless", "pathetic", "shut up", "worthless", "hate you", "stupid idiot"] },
  { name: "Hate speech", description: "Hate or discrimination", category: "hate_speech", severity: "high", action: "remove", auto_enforce: 0, threshold: 65, keywords: ["subhuman", "go back to where you came from", "die please"] },
  { name: "Sexual content", description: "Explicit sexual content", category: "sexual_content", severity: "high", action: "remove", auto_enforce: 0, threshold: 70, keywords: ["nudes", "nude photos", "explicit", "sex tonight", "hook up tonight"] },
  { name: "Scam", description: "Fraud, phishing and financial scams", category: "scam", severity: "high", action: "remove", auto_enforce: 1, threshold: 70, keywords: ["wire transfer", "gift card", "bitcoin doubler", "bank details", "verify your account now", "investment opportunity of a lifetime"] },
];

/** Seed the default moderation policies. Idempotent. */
export async function initializeModerationPolicies(): Promise<void> {
  await ensureModerationTables();
  const db = getDB();
  const row = await db.prepare("SELECT COUNT(*) AS n FROM cm_policies").first<{ n: number }>();
  if (Number(row?.n ?? 0) > 0) return;
  const now = nowIso();
  for (const policy of DEFAULT_POLICIES) {
    await db.prepare(`
      INSERT INTO cm_policies (id, name, description, category, severity, action, auto_enforce, threshold, languages, patterns, keywords, contexts, created_at, updated_at, created_by, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, '["en"]', '[]', ?, '["message","bio","profile","comment","post"]', ?, ?, 'system', 1)
    `).bind(
      crypto.randomUUID(),
      policy.name,
      policy.description,
      policy.category,
      policy.severity,
      policy.action,
      policy.auto_enforce,
      policy.threshold,
      JSON.stringify(policy.keywords),
      now,
      now,
    ).run();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Authorization helpers
// ─────────────────────────────────────────────────────────────────────────────

type ModeratorRole = "admin" | "manager" | null;

async function moderatorRole(uid: string): Promise<ModeratorRole> {
  const envAdmins = (process.env.ADMIN_UIDS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (envAdmins.includes(uid)) return "admin";
  const row = await getDB()
    .prepare("SELECT role FROM admin_roles WHERE uid = ?")
    .bind(uid)
    .first<{ role: string }>();
  if (!row) return null;
  const role = String(row.role).toLowerCase();
  if (role === "admin" || role === "owner") return "admin";
  if (role === "manager" || role === "moderator") return "manager";
  return null;
}

const isModerator = async (uid: string): Promise<boolean> => (await moderatorRole(uid)) !== null;
const isAdmin = async (uid: string): Promise<boolean> => (await moderatorRole(uid)) === "admin";

// ─────────────────────────────────────────────────────────────────────────────
// Case creation (shared by HTTP handlers and direct callers)
// ─────────────────────────────────────────────────────────────────────────────

export async function createModerationCase(
  contentId: string,
  contentType: string,
  contentUid: string,
  reporterUid: string | null,
  policyId: string,
  confidence: number,
  matchedPatterns: string[],
  aiAnalysis: Record<string, unknown> = {},
): Promise<ModerationCase> {
  await ensureModerationTables();
  const db = getDB();
  const now = nowIso();
  const policy = await db.prepare("SELECT severity FROM cm_policies WHERE id = ?").bind(policyId).first<{ severity: string }>();
  const severity = policy?.severity ?? "medium";
  const priority = confidence >= 90 ? "critical" : confidence >= 75 || severity === "critical" ? "high" : "medium";
  const id = crypto.randomUUID();
  await db.prepare(`
    INSERT INTO cm_cases (id, content_id, content_type, content_uid, reporter_uid, policy_id, status, priority, confidence, matched_patterns, ai_analysis, human_decision, appeal, created_at, updated_at, resolved_at)
    VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, NULL, NULL, ?, ?, NULL)
  `).bind(id, contentId, contentType, contentUid, reporterUid, policyId, priority, Math.round(confidence), JSON.stringify(matchedPatterns), JSON.stringify(aiAnalysis), now, now).run();
  const created = await db.prepare("SELECT * FROM cm_cases WHERE id = ?").bind(id).first<ModerationCase>();
  return created!;
}

type AnalyzeInput = { content: string; contentType?: string; context?: string };
type Violation = { category: string; policyId: string; confidence: number; matchedPatterns: string[] };

async function analyzeContent(input: AnalyzeInput): Promise<Violation[]> {
  await ensureModerationTables();
  const text = input.content.toLowerCase();
  const rows = await getDB()
    .prepare("SELECT * FROM cm_policies WHERE is_active = 1")
    .all<ModerationPolicy>();
  const violations: Violation[] = [];
  for (const policy of rows.results || []) {
    const keywords = safeStringArray(policy.keywords);
    const matched = keywords.filter((keyword) => keyword && text.includes(keyword.toLowerCase()));
    if (!matched.length) continue;
    const confidence = Math.min(99, 50 + matched.length * 20);
    if (confidence >= policy.threshold) {
      violations.push({ category: policy.category, policyId: policy.id, confidence, matchedPatterns: matched });
    }
  }
  violations.sort((a, b) => b.confidence - a.confidence);
  return violations;
}

function safeStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((v): v is string => typeof v === "string");
  if (typeof raw !== "string") return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return raw.split(",").map((s) => s.trim()).filter(Boolean);
  }
}

function safeJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string") return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function serializeCase(row: ModerationCase) {
  return {
    ...row,
    confidence: Number(row.confidence),
    matchedPatterns: safeStringArray(row.matched_patterns),
    matched_patterns: safeStringArray(row.matched_patterns),
    aiAnalysis: safeJson<Record<string, unknown>>(row.ai_analysis, {}),
    appeal: safeJson<Record<string, unknown> | null>(row.appeal, null),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// HTTP handlers
// ─────────────────────────────────────────────────────────────────────────────

export async function handleModerationAnalyze(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as { content?: unknown; contentType?: unknown; context?: unknown; createCase?: unknown };
  const content = typeof body.content === "string" ? body.content.trim() : "";
  if (!content) return err("content is required", 400);
  if (content.length > 20_000) return err("content is too long", 400);
  const contentType = typeof body.contentType === "string" && body.contentType ? body.contentType : "text";
  const createCase = body.createCase === true;

  const violations = await analyzeContent({ content, contentType, context: typeof body.context === "string" ? body.context : undefined });

  let created: ModerationCase | null = null;
  if (createCase && violations.length) {
    const top = violations[0];
    created = await createModerationCase(
      `case-${crypto.randomUUID()}`,
      contentType,
      auth.uid,
      auth.uid,
      top.policyId,
      top.confidence,
      top.matchedPatterns,
      { contentPreview: content.slice(0, 200), violations },
    );
  }

  return json({
    violations: violations.map((v) => ({ category: v.category, confidence: v.confidence, policyId: v.policyId, matchedPatterns: v.matchedPatterns })),
    caseId: created?.id ?? null,
    case: created ? { id: created.id, status: created.status } : null,
  });
}

export async function handleModerationResult(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  await ensureModerationTables();

  const id = c.req.param("id");
  const db = getDB();
  const row = await db.prepare("SELECT * FROM cm_cases WHERE id = ?").bind(id).first<ModerationCase>();
  if (!row) return err("Case not found", 404);

  const canView = row.content_uid === auth.uid || row.reporter_uid === auth.uid || (await isModerator(auth.uid));
  if (!canView) return err("You do not have access to this case", 403);

  const actions = await db.prepare("SELECT * FROM cm_actions WHERE case_id = ? ORDER BY executed_at ASC").bind(id).all<ModerationAction>();
  return json({ case: serializeCase(row), actions: actions.results || [] });
}

export async function handleModerationQueue(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  if (!(await isModerator(auth.uid))) return err("Moderator access required", 403);

  const status = c.req.query("status") || "pending";
  await ensureModerationTables();
  const rows = await getDB().prepare(
    `SELECT * FROM cm_cases WHERE status = ?
     ORDER BY CASE priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, created_at ASC
     LIMIT 200`
  ).bind(status).all<ModerationCase>();
  return json({ queue: (rows.results || []).map(serializeCase) });
}

const APPEALABLE_STATUSES = new Set(["pending", "resolved"]);

export async function handleModerationAppeal(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  await ensureModerationTables();

  const body = await c.req.json().catch(() => ({})) as { caseId?: unknown; reason?: unknown };
  const caseId = typeof body.caseId === "string" ? body.caseId : "";
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 4000) : "";
  if (!caseId) return err("caseId is required", 400);
  if (!reason) return err("reason is required", 400);

  const db = getDB();
  const row = await db.prepare("SELECT * FROM cm_cases WHERE id = ?").bind(caseId).first<ModerationCase>();
  // A case that is not the caller's own is indistinguishable from a missing one.
  if (!row || row.content_uid !== auth.uid) return err("Case not found", 404);
  if (!APPEALABLE_STATUSES.has(row.status) && row.status !== "appealed") {
    return err("This case can no longer be appealed", 409);
  }

  const appeal = { reason, appealed_by: auth.uid, appealed_at: nowIso(), decision: null as string | null };
  await db.prepare("UPDATE cm_cases SET status = 'appealed', appeal = ?, updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(appeal), nowIso(), caseId).run();

  return json({ ok: true, caseId, status: "appealed" });
}

export async function handleModerationReview(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  if (!(await isModerator(auth.uid))) return err("Moderator access required", 403);
  await ensureModerationTables();

  const body = await c.req.json().catch(() => ({})) as { caseId?: unknown; action?: unknown; decision?: unknown; reasoning?: unknown; duration?: unknown };
  const caseId = typeof body.caseId === "string" ? body.caseId : "";
  if (!caseId) return err("caseId is required", 400);

  const db = getDB();
  const row = await db.prepare("SELECT * FROM cm_cases WHERE id = ?").bind(caseId).first<ModerationCase>();
  if (!row) return err("Case not found", 404);

  const decision = typeof body.decision === "string" ? body.decision : null;
  const reasoning = typeof body.reasoning === "string" ? body.reasoning.slice(0, 4000) : "";

  if (decision === "dismiss") {
    await db.prepare("UPDATE cm_cases SET status = 'dismissed', human_decision = ?, updated_at = ?, resolved_at = ? WHERE id = ?")
      .bind(JSON.stringify({ decision: "dismiss", reasoning, moderator: auth.uid }), nowIso(), nowIso(), caseId).run();
    return json({ ok: true, caseId, status: "dismissed" });
  }

  const action = typeof body.action === "string" ? body.action : null;
  if (!action) return err("action or decision is required", 400);
  const allowed = new Set(["warn", "remove", "suspend", "ban"]);
  if (!allowed.has(action)) return err("Unsupported action. Allowed: warn, remove, suspend, ban, or decision=dismiss", 400);
  if (!reasoning) return err("reasoning is required for enforcement actions", 400);

  const durationRaw = Number(body.duration);
  const duration = Number.isFinite(durationRaw) && durationRaw > 0 ? Math.floor(durationRaw) : null;
  const now = nowIso();
  const expiresAt = duration ? new Date(Date.now() + duration).toISOString() : null;

  await db.prepare(`
    INSERT INTO cm_actions (id, case_id, action, target_uid, target_content_id, duration, reasoning, moderator_uid, executed_at, expires_at, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `).bind(crypto.randomUUID(), caseId, action, row.content_uid, row.content_id, duration, reasoning, auth.uid, now, expiresAt).run();

  const profileStatus = action === "ban" ? "banned" : action === "suspend" ? "suspended" : action === "remove" ? "flagged" : "flagged";
  await db.prepare("UPDATE profiles SET moderation_status = ? WHERE uid = ?").bind(profileStatus, row.content_uid).run();
  await db.prepare("UPDATE cm_cases SET status = 'resolved', human_decision = ?, updated_at = ?, resolved_at = ? WHERE id = ?")
    .bind(JSON.stringify({ decision: action, reasoning, moderator: auth.uid, duration }), now, now, caseId).run();

  await createNotification({
    uid: row.content_uid,
    category: "safety",
    kind: "moderation_action",
    title: "Account action taken",
    body: reasoning,
    actorUid: auth.uid,
    entityType: "moderation_case",
    entityId: caseId,
    priority: 4,
  });

  return json({ ok: true, caseId, status: "resolved", action });
}

export async function handleGetModerationRules(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  if (!(await isModerator(auth.uid))) return err("Moderator access required", 403);
  await ensureModerationTables();

  const rows = await getDB().prepare("SELECT * FROM cm_policies ORDER BY category ASC").all<ModerationPolicy>();
  return json({
    policies: (rows.results || []).map((policy) => ({
      id: policy.id,
      name: policy.name,
      description: policy.description,
      category: policy.category,
      severity: policy.severity,
      action: policy.action,
      autoEnforce: !!policy.auto_enforce,
      threshold: Number(policy.threshold),
      keywords: safeStringArray(policy.keywords),
      isActive: !!policy.is_active,
    })),
  });
}

export async function handleUpdateModerationRule(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  if (!(await isAdmin(auth.uid))) return err("Admin access required", 403);
  await ensureModerationTables();

  const body = await c.req.json().catch(() => ({})) as { id?: unknown; threshold?: unknown; isActive?: unknown; autoEnforce?: unknown; keywords?: unknown; action?: unknown; severity?: unknown };
  const id = typeof body.id === "string" ? body.id : "";
  if (!id) return err("id is required", 400);

  const updates: string[] = [];
  const params: unknown[] = [];
  if (body.threshold !== undefined) {
    const threshold = Number(body.threshold);
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) return err("threshold must be between 0 and 100", 400);
    updates.push("threshold = ?"); params.push(Math.round(threshold));
  }
  if (typeof body.isActive === "boolean") { updates.push("is_active = ?"); params.push(body.isActive ? 1 : 0); }
  if (typeof body.autoEnforce === "boolean") { updates.push("auto_enforce = ?"); params.push(body.autoEnforce ? 1 : 0); }
  if (Array.isArray(body.keywords)) {
    const keywords = body.keywords.filter((k): k is string => typeof k === "string" && k.trim().length > 0);
    updates.push("keywords = ?"); params.push(JSON.stringify(keywords));
  }
  if (typeof body.action === "string" && body.action.trim()) { updates.push("action = ?"); params.push(body.action.trim()); }
  if (typeof body.severity === "string" && body.severity.trim()) { updates.push("severity = ?"); params.push(body.severity.trim()); }
  if (!updates.length) return err("No updatable fields provided", 400);

  updates.push("updated_at = ?");
  params.push(nowIso(), id);
  const result = await getDB().prepare(`UPDATE cm_policies SET ${updates.join(", ")} WHERE id = ?`).bind(...params).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Policy not found", 404);
  return json({ ok: true });
}

export async function handleModerationStats(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  if (!(await isModerator(auth.uid))) return err("Moderator access required", 403);
  await ensureModerationTables();

  const db = getDB();
  const byStatusRows = await db.prepare("SELECT status, COUNT(*) AS n FROM cm_cases GROUP BY status").all<{ status: string; n: number }>();
  const byStatus: Record<string, number> = {};
  for (const row of byStatusRows.results || []) byStatus[row.status] = Number(row.n);

  const appealRow = await db.prepare(
    "SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'appealed' THEN 1 ELSE 0 END) AS pending FROM cm_cases WHERE appeal IS NOT NULL"
  ).first<{ total: number; pending: number | null }>();
  const policiesRow = await db.prepare("SELECT COUNT(*) AS n FROM cm_policies WHERE is_active = 1").first<{ n: number }>();

  return json({
    cases: { byStatus, total: Object.values(byStatus).reduce((a, b) => a + b, 0) },
    appeals: { pending: Number(appealRow?.pending ?? 0), total: Number(appealRow?.total ?? 0) },
    policiesActive: Number(policiesRow?.n ?? 0),
  });
}

export async function handleResolveModerationAppeal(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  if (!(await isAdmin(auth.uid))) return err("Admin access required", 403);
  await ensureModerationTables();

  const caseId = c.req.param("caseId");
  const body = await c.req.json().catch(() => ({})) as { decision?: unknown; reasoning?: unknown };
  const decision = typeof body.decision === "string" ? body.decision : "";
  if (decision !== "overturned" && decision !== "upheld") return err("decision must be 'overturned' or 'upheld'", 400);
  const reasoning = typeof body.reasoning === "string" ? body.reasoning.slice(0, 4000) : "";

  const db = getDB();
  const row = await db.prepare("SELECT * FROM cm_cases WHERE id = ?").bind(caseId).first<ModerationCase>();
  if (!row) return err("Case not found", 404);
  if (row.status !== "appealed") return err("Case has no pending appeal", 409);

  const now = nowIso();
  const existingAppeal = safeJson<Record<string, unknown>>(row.appeal, {});
  const appeal = { ...existingAppeal, decision, reasoning, resolved_by: auth.uid, resolved_at: now };

  if (decision === "overturned") {
    await db.prepare("UPDATE cm_cases SET status = 'dismissed', appeal = ?, updated_at = ?, resolved_at = ? WHERE id = ?")
      .bind(JSON.stringify(appeal), now, now, caseId).run();
    await db.prepare("UPDATE cm_actions SET is_active = 0 WHERE case_id = ?").bind(caseId).run();
    await db.prepare("UPDATE profiles SET moderation_status = 'clear' WHERE uid = ?").bind(row.content_uid).run();
  } else {
    await db.prepare("UPDATE cm_cases SET status = 'resolved', appeal = ?, updated_at = ? WHERE id = ?")
      .bind(JSON.stringify(appeal), now, caseId).run();
  }

  await db.prepare(`
    INSERT INTO cm_actions (id, case_id, action, target_uid, target_content_id, duration, reasoning, moderator_uid, executed_at, expires_at, is_active)
    VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, NULL, 1)
  `).bind(crypto.randomUUID(), caseId, decision === "overturned" ? "appeal_overturned" : "appeal_upheld", row.content_uid, row.content_id, reasoning || `Appeal ${decision}`, auth.uid, now).run();

  return json({ ok: true, caseId, status: decision === "overturned" ? "dismissed" : "resolved" });
}

export async function handleListAuthorityReports(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  if (!(await isAdmin(auth.uid))) return err("Admin access required", 403);
  await ensureModerationTables();

  const rows = await getDB().prepare(
    "SELECT id, case_id, action_id, target_uid, target_content_id, reported_at, status, external_reference, notes FROM cm_authority_reports ORDER BY reported_at DESC LIMIT 100"
  ).all<Record<string, unknown>>();
  return json({ reports: rows.results || [] });
}
