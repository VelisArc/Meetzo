// Meetzo Accessibility & Inclusion Module
// Screen reader support, high contrast, font scaling, voice control, sign language, color blind modes, cognitive accessibility

import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import crypto from "node:crypto";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { requireAdminAccess } from "./adminAccess.js";
import { recordAudit } from "./adminEcosystem.js";

type Ctx = Context<{ Variables: AppVariables }>;
type AccessibilityIssueStatus = "open" | "in_progress" | "fixed" | "wont_fix" | "false_positive" | "deferred";
const user = (c: Ctx) => c.get("user") || null;
class AuditInputError extends Error {}

const ACCESSIBILITY_PREFERENCE_FIELDS = new Set([
  "high_contrast_mode", "high_contrast_theme", "color_blind_mode", "font_scale", "font_family",
  "reduced_motion", "reduced_transparency", "focus_indicator_style", "cursor_size",
  "screen_reader_optimized", "screen_reader_verbosity", "announce_notifications", "announce_live_regions",
  "mono_audio", "caption_enabled", "caption_language", "caption_size", "caption_style", "audio_description_enabled",
  "voice_control_enabled", "voice_control_language", "switch_control_enabled", "touch_accommodations",
  "keyboard_navigation_only", "sticky_keys", "slow_keys", "simplified_ui", "reduced_content_density",
  "reading_mode", "text_to_speech_enabled", "text_to_speech_voice", "text_to_speech_rate",
  "text_to_speech_pitch", "distraction_free_mode", "auto_play_media", "sign_language_enabled",
  "preferred_sign_language", "sign_language_avatar_style", "custom_css", "preset_profile",
]);

/** Persist only supported preference fields using the inserted row as the source
 * of truth for both the initial insert and subsequent updates. */
async function saveAccessibilityPreferences(uid: string, entries: Array<[string, unknown]>): Promise<void> {
  const columns: string[] = [];
  const values: unknown[] = [];

  for (const [field, value] of new Map(entries)) {
    if (!ACCESSIBILITY_PREFERENCE_FIELDS.has(field)) continue;
    columns.push(field === "touch_accommodations" ? "touch_accommodations_json" : field);
    values.push(value !== null && typeof value === "object" ? JSON.stringify(value) : value);
  }

  if (!columns.length) throw new Error("No supported accessibility preference fields");

  const updateAssignments = columns.map((column) => `${column} = excluded.${column}`);
  updateAssignments.push("updated_at = excluded.updated_at");
  await getDB().prepare(`
    INSERT INTO user_accessibility_preferences (uid, ${columns.join(", ")}, updated_at)
    VALUES (?, ${columns.map(() => "?").join(", ")}, ?)
    ON CONFLICT(uid) DO UPDATE SET ${updateAssignments.join(", ")}
  `).bind(uid, ...values, nowIso()).run();
}

// ---------------------------------------------------------------------------
// User Accessibility Preferences
// ---------------------------------------------------------------------------

export async function handleGetAccessibilityPreferences(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const prefs = await getDB().prepare("SELECT * FROM user_accessibility_preferences WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>();

  if (!prefs) {
    return json({ preferences: getDefaultAccessibilityPreferences() });
  }

  return json({
    preferences: {
      ...prefs,
      touchAccommodations: JSON.parse(prefs.touch_accommodations_json as string || '{}')
    }
  });
}

const ACCESSIBILITY_FIELD_ALIASES: Record<string, string> = {
  highContrast: "high_contrast_mode",
  reducedMotion: "reduced_motion",
  screenReaderHints: "screen_reader_optimized",
  captionsAlways: "caption_enabled",
  colorBlindMode: "color_blind_mode",
  fontScale: "font_scale",
};

const BOOLEAN_PREFERENCES = new Set([
  "high_contrast_mode", "reduced_motion", "reduced_transparency", "screen_reader_optimized",
  "announce_notifications", "announce_live_regions", "mono_audio", "caption_enabled",
  "audio_description_enabled", "voice_control_enabled", "switch_control_enabled",
  "keyboard_navigation_only", "sticky_keys", "slow_keys", "simplified_ui",
  "reduced_content_density", "reading_mode", "text_to_speech_enabled",
  "distraction_free_mode", "auto_play_media", "sign_language_enabled",
]);
const NUMERIC_PREFERENCES: Record<string, [number, number]> = {
  font_scale: [0.75, 2.5], text_to_speech_rate: [0.5, 2], text_to_speech_pitch: [0.5, 2],
};
const ENUM_PREFERENCES: Record<string, string[]> = {
  high_contrast_theme: ["dark", "light", "auto"],
  color_blind_mode: ["none", "protanopia", "deuteranopia", "tritanopia", "achromatopsia", "auto"],
  font_family: ["system", "dyslexic_friendly", "high_legibility", "monospace", "custom"],
  focus_indicator_style: ["default", "thick", "high_contrast", "custom"],
  cursor_size: ["default", "large", "extra_large"],
  screen_reader_verbosity: ["minimal", "standard", "verbose"],
  caption_size: ["small", "medium", "large"], caption_style: ["default", "high_contrast", "outlined"],
  preferred_sign_language: ["ASL", "BSL", "ISL", "LSF", "DGS", "LSE", "Libras", "Auslan", "JSL", "KSL", "CSL", "TSL"],
  sign_language_avatar_style: ["realistic", "cartoon", "minimal"],
  preset_profile: ["low_vision", "blind", "motor_impaired", "cognitive", "deaf", "color_blind", "photosensitive", "custom"],
};

function validPreference(field: string, value: unknown): boolean {
  if (BOOLEAN_PREFERENCES.has(field)) return value === true || value === false || value === 0 || value === 1;
  const range = NUMERIC_PREFERENCES[field];
  if (range) return typeof value === "number" && Number.isFinite(value) && value >= range[0] && value <= range[1];
  if (ENUM_PREFERENCES[field]) return typeof value === "string" && ENUM_PREFERENCES[field].includes(value);
  if (field === "touch_accommodations") return typeof value === "object" && value !== null &&
    !Array.isArray(value) && JSON.stringify(value).length <= 2048;
  return typeof value === "string" && value.length <= (field === "custom_css" ? 8192 : 120);
}

export async function handleUpdateAccessibilityPreferences(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const updates: Array<[string, unknown]> = [];
  for (const [rawField, rawValue] of Object.entries(body)) {
    if (rawValue === undefined || rawValue === null) continue;
    if (rawField === "largeText") {
      if (typeof rawValue !== "boolean") return err("Invalid largeText preference", 400);
      updates.push(["font_scale", rawValue ? 1.2 : 1.0]);
      continue;
    }
    const field = ACCESSIBILITY_FIELD_ALIASES[rawField] || rawField;
    if (!ACCESSIBILITY_PREFERENCE_FIELDS.has(field)) continue;
    if (!validPreference(field, rawValue)) return err(`Invalid accessibility preference: ${field}`, 400);
    updates.push([field, typeof rawValue === "boolean" ? (rawValue ? 1 : 0) : rawValue]);
  }
  if (updates.length === 0) return err("No valid updates", 400);

  await saveAccessibilityPreferences(auth.uid, updates);
  const prefs = await getDB().prepare("SELECT * FROM user_accessibility_preferences WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>();

  return json({ ok: true, preferences: prefs || getDefaultAccessibilityPreferences() });
}

export async function handleApplyAccessibilityPreset(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const presetKey = c.req.param("presetKey");

  const preset = await getDB().prepare("SELECT settings_json FROM accessibility_presets WHERE key = ?").bind(presetKey).first<{ settings_json: string }>();
  if (!preset) return err("Preset not found", 404);

  let settings: unknown;
  try {
    settings = JSON.parse(preset.settings_json);
  } catch {
    return err("Preset settings are invalid", 500);
  }
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    return err("Preset settings are invalid", 500);
  }
  const appliedSettings = Object.fromEntries(
    Object.entries(settings as Record<string, unknown>)
      .filter(([field]) => ACCESSIBILITY_PREFERENCE_FIELDS.has(field)),
  );
  if (!Object.keys(appliedSettings).length) return err("Preset has no supported settings", 500);

  await saveAccessibilityPreferences(auth.uid, Object.entries(appliedSettings));
  const prefs = await getDB().prepare("SELECT * FROM user_accessibility_preferences WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>();

  return json({ ok: true, preset: presetKey, appliedSettings, preferences: prefs || appliedSettings });
}

export async function handleGetAccessibilityPresets(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const presets = await getDB().prepare("SELECT * FROM accessibility_presets ORDER BY category, is_default DESC, created_at").all<Record<string, unknown>>();

  return json({ presets: (presets.results || []).map(p => ({ ...p, settings: JSON.parse(p.settings_json as string) })) });
}

// ---------------------------------------------------------------------------
// Content Accessibility Metadata
// ---------------------------------------------------------------------------

export async function handleGetContentAccessibility(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const contentId = c.req.query("content_id");
  const contentType = c.req.query("content_type");

  if (!contentId || !contentType) return err("content_id and content_type required", 400);

  const metadata = await getDB().prepare("SELECT * FROM content_accessibility_metadata WHERE content_id = ? AND content_type = ?").bind(contentId, contentType).first<Record<string, unknown>>();

  if (!metadata) return json({ metadata: null });

  return json({
    metadata: {
      ...metadata,
      issues: JSON.parse(metadata.issues_json as string)
    }
  });
}

export async function handleUpdateContentAccessibility(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  // Only the owner or an authorized manager may edit metadata for this item.
  const contentId = c.req.param("contentId");
  const contentType = c.req.query("content_type");

  if (!contentType) return err("content_type required", 400);

  const isOwner = await verifyContentOwnership(auth.uid, contentId, contentType);
  const isAdmin = await requireAdminAccess(c, "manager");

  if (!isOwner && !isAdmin) return err("Not authorized", 403);

  const body = await c.req.json().catch(() => ({})) as {
    altText?: string;
    transcript?: string;
    captionsUrl?: string;
    audioDescriptionUrl?: string;
    signLanguageVideoUrl?: string;
    wcagLevel?: 'A' | 'AA' | 'AAA';
    accessibilityScore?: number;
    status?: 'pending' | 'auto_processed' | 'human_reviewed' | 'approved' | 'needs_improvement';
  };

  const updates: string[] = [];
  const params: unknown[] = [];

  if (body.altText !== undefined) { updates.push("alt_text = ?"); params.push(body.altText); }
  if (body.transcript !== undefined) { updates.push("transcript = ?"); params.push(body.transcript); }
  if (body.captionsUrl !== undefined) { updates.push("captions_url = ?"); params.push(body.captionsUrl); }
  if (body.audioDescriptionUrl !== undefined) { updates.push("audio_description_url = ?"); params.push(body.audioDescriptionUrl); }
  if (body.signLanguageVideoUrl !== undefined) { updates.push("sign_language_video_url = ?"); params.push(body.signLanguageVideoUrl); }
  if (body.wcagLevel !== undefined) { updates.push("wcag_level = ?"); params.push(body.wcagLevel); }
  if (body.accessibilityScore !== undefined) { updates.push("accessibility_score = ?"); params.push(body.accessibilityScore); }
  if (body.status !== undefined) { updates.push("status = ?"); params.push(body.status); }

  if (updates.length === 0) return err("No updates provided", 400);

  updates.push("updated_at = ?");
  params.push(nowIso());
  params.push(contentId);
  params.push(contentType);

  const result = await getDB().prepare(`UPDATE content_accessibility_metadata SET ${updates.join(", ")} WHERE content_id = ? AND content_type = ?`).bind(...params).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Content metadata not found", 404);

  return json({ ok: true });
}

async function verifyContentOwnership(uid: string, contentId: string, contentType: string): Promise<boolean> {
  switch (contentType) {
    case 'profile_photo':
      {
        const profile = await getDB().prepare("SELECT photos FROM profiles WHERE uid = ?").bind(uid).first<{ photos: string | null }>();
        if (!profile?.photos) return false;
        try {
          const photos = JSON.parse(profile.photos) as unknown;
          return Array.isArray(photos) && photos.includes(contentId);
        } catch {
          return false;
        }
      }
    case 'profile_video':
    case 'video_profile':
      {
        const video = await getDB().prepare("SELECT uid FROM video_profiles WHERE id = ?").bind(contentId).first<{ uid: string }>();
        return video?.uid === uid;
      }
    case 'story_media':
      const story = await getDB().prepare("SELECT uid FROM stories WHERE id = ?").bind(contentId).first<{ uid: string }>();
      return story?.uid === uid;
    case 'chat_image':
    case 'chat_voice':
    case 'chat_video':
      // Check if user sent the message
      const message = await getDB().prepare("SELECT sender_uid FROM messages WHERE id = ?").bind(contentId).first<{ sender_uid: string }>();
      return message?.sender_uid === uid;
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------
// Accessibility Audits (Admin)
// ---------------------------------------------------------------------------

export async function handleGetAccessibilityAudits(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const limitParam = Number(c.req.query("limit"));
  const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(100, Math.trunc(limitParam)) : 50;
  const audits = await getDB().prepare("SELECT * FROM accessibility_audits ORDER BY started_at DESC LIMIT ?")
    .bind(limit).all<Record<string, unknown>>();

  return json({ audits: (audits.results || []).map(a => {
    let summary: unknown = {};
    try { summary = JSON.parse(String(a.summary_json || "{}")); } catch { /* tolerate legacy malformed rows */ }
    return { ...a, summary };
  }) });
}

export async function handleCreateAccessibilityAudit(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const rate = await checkRateLimit(getDB(), `accessibility-audit-create:${admin.uid}`, 10, 60_000, true);
  if (!rate.allowed) return err("Too many audit records. Please try again shortly.", 429);

  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || Array.isArray(body)) return err("A valid audit record is required", 400);

  const scopes = new Set(["full_platform", "web_app", "mobile_app", "api", "specific_feature", "user_flow"]);
  const levels = new Set(["A", "AA", "AAA"]);
  const severities = new Set(["critical", "serious", "moderate", "minor"]);
  const platforms = new Set(["web", "ios", "android", "both"]);
  const scope = typeof body.scope === "string" ? body.scope : "";
  const targetLevel = typeof body.targetLevel === "string" ? body.targetLevel : "AA";
  const wcagVersion = typeof body.wcagVersion === "string" ? body.wcagVersion : "2.2";
  if (!scopes.has(scope)) return err("Choose a supported audit scope", 400);
  if (!levels.has(targetLevel)) return err("Choose a valid WCAG target level", 400);
  if (!/^2\.[012]$/.test(wcagVersion)) return err("WCAG version must be 2.0, 2.1, or 2.2", 400);

  const optionalText = (value: unknown, max: number): string | null =>
    typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
  const countField = (value: unknown, label: string, max = 100_000): number | null => {
    if (value === undefined || value === null || value === "") return null;
    const number = Number(value);
    if (!Number.isSafeInteger(number) || number < 0 || number > max) throw new AuditInputError(`${label} must be a whole number between 0 and ${max}`);
    return number;
  };
  const optionalUrl = (value: unknown, label: string): string | null => {
    const text = optionalText(value, 2048);
    if (!text) return null;
    try {
      const parsed = new URL(text);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new AuditInputError(`${label} must be an HTTP or HTTPS URL`);
      return parsed.toString();
    } catch {
      throw new AuditInputError(`${label} must be an HTTP or HTTPS URL`);
    }
  };

  const rawIssues = body.issues === undefined ? [] : body.issues;
  if (!Array.isArray(rawIssues) || rawIssues.length > 100) return err("An audit can include up to 100 findings", 400);
  const issues: Array<{
    wcagCriterion: string; wcagLevel: string; severity: string; title: string; description: string;
    elementSelector: string | null; pageUrl: string | null; componentName: string | null; platform: string | null;
    codeSnippet: string | null; recommendedFix: string | null; userImpact: string | null;
  }> = [];
  try {
    for (const [index, raw] of rawIssues.entries()) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new AuditInputError(`Finding ${index + 1} is invalid`);
      const issue = raw as Record<string, unknown>;
      const wcagCriterion = optionalText(issue.wcagCriterion, 16);
      const wcagLevel = typeof issue.wcagLevel === "string" ? issue.wcagLevel : "A";
      const severity = typeof issue.severity === "string" ? issue.severity : "moderate";
      const title = optionalText(issue.title, 180);
      const description = optionalText(issue.description, 4000);
      const platform = optionalText(issue.platform, 16);
      if (!wcagCriterion || !/^[1-4]\.\d+\.\d+$/.test(wcagCriterion)) throw new AuditInputError(`Finding ${index + 1} needs a valid WCAG success criterion`);
      if (!levels.has(wcagLevel)) throw new AuditInputError(`Finding ${index + 1} needs a valid WCAG level`);
      if (!severities.has(severity)) throw new AuditInputError(`Finding ${index + 1} needs a valid severity`);
      if (platform && !platforms.has(platform)) throw new AuditInputError(`Finding ${index + 1} has an invalid platform`);
      if (!title || !description) throw new AuditInputError(`Finding ${index + 1} needs a title and description`);
      issues.push({
        wcagCriterion, wcagLevel, severity, title, description,
        elementSelector: optionalText(issue.elementSelector, 500),
        pageUrl: optionalUrl(issue.pageUrl, `Finding ${index + 1} page URL`),
        componentName: optionalText(issue.componentName, 120), platform,
        codeSnippet: optionalText(issue.codeSnippet, 4000),
        recommendedFix: optionalText(issue.recommendedFix, 4000),
        userImpact: optionalText(issue.userImpact, 2000),
      });
    }
    const reportUrl = optionalUrl(body.reportUrl, "Report URL");
    const totalPagesTested = countField(body.totalPagesTested, "Pages tested");
    const passedCriteria = countField(body.passedCriteria, "Passed criteria") ?? 0;
    const failedCriteria = countField(body.failedCriteria, "Failed criteria") ?? issues.length;
    const inapplicableCriteria = countField(body.inapplicableCriteria, "Inapplicable criteria") ?? 0;
    const failedCriterionCount = new Set(issues.map((issue) => issue.wcagCriterion)).size;
    if (failedCriteria < failedCriterionCount) {
      throw new AuditInputError(`Failed criteria cannot be lower than the ${failedCriterionCount} distinct criterion findings`);
    }
    const now = nowIso();
    const auditId = crypto.randomUUID();
    const counts = {
      critical: issues.filter((issue) => issue.severity === "critical").length,
      serious: issues.filter((issue) => issue.severity === "serious").length,
      moderate: issues.filter((issue) => issue.severity === "moderate").length,
      minor: issues.filter((issue) => issue.severity === "minor").length,
    };
    const db = getDB();
    const statements = [db.prepare(`
      INSERT INTO accessibility_audits (
        id, audit_type, scope, feature_area, wcag_version, target_level, total_pages_tested,
        total_issues_found, critical_issues, serious_issues, moderate_issues, minor_issues,
        passed_criteria, failed_criteria, inapplicable_criteria, report_url, summary_json,
        conducted_by_uid, started_at, completed_at, status, created_at
      ) VALUES (?, 'manual', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)
    `).bind(
      auditId, scope, optionalText(body.featureArea, 120), wcagVersion, targetLevel, totalPagesTested,
      issues.length, counts.critical, counts.serious, counts.moderate, counts.minor,
      passedCriteria, failedCriteria, inapplicableCriteria, reportUrl,
      JSON.stringify({ notes: optionalText(body.notes, 4000) }), admin.uid, now, now, now,
    ), ...issues.map((issue) => db.prepare(`
      INSERT INTO accessibility_issues (
        id, audit_id, wcag_criterion, wcag_level, severity, title, description, element_selector,
        page_url, component_name, platform, code_snippet, recommended_fix, user_impact,
        status, verification_status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', 'pending', ?, ?)
    `).bind(
      crypto.randomUUID(), auditId, issue.wcagCriterion, issue.wcagLevel, issue.severity,
      issue.title, issue.description, issue.elementSelector, issue.pageUrl, issue.componentName,
      issue.platform, issue.codeSnippet, issue.recommendedFix, issue.userImpact, now, now,
    ))];
    await db.batch(statements);
    await recordAudit(db, {
      actorUid: admin.uid, actorRole: admin.role, action: "accessibility.audit.create",
      targetType: "accessibility_audit", targetId: auditId,
      detail: `Recorded manual ${scope} audit with ${issues.length} finding(s)`,
    });
    return json({ ok: true, auditId, issueCount: issues.length });
  } catch (error) {
    if (error instanceof AuditInputError) {
      return err(error.message, 400);
    }
    console.error("[accessibility] manual audit creation failed", error instanceof Error ? error.message : error);
    return err("The audit could not be saved. No partial audit was recorded.", 500);
  }
}

export async function handleGetAccessibilityIssues(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const auditId = c.req.query("audit_id");
  const status = c.req.query("status");
  const severity = c.req.query("severity");

  if (status && !["open", "in_progress", "fixed", "wont_fix", "false_positive", "deferred"].includes(status)) {
    return err("Invalid issue status", 400);
  }
  if (severity && !["critical", "serious", "moderate", "minor"].includes(severity)) {
    return err("Invalid issue severity", 400);
  }

  const limitParam = Number(c.req.query("limit"));
  const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(500, Math.trunc(limitParam)) : 100;
  const offsetParam = Number(c.req.query("offset"));
  const offset = Number.isFinite(offsetParam) && offsetParam > 0 ? Math.min(100_000, Math.trunc(offsetParam)) : 0;

  let sql = "SELECT * FROM accessibility_issues WHERE 1=1";
  const params: unknown[] = [];

  if (auditId) { sql += " AND audit_id = ?"; params.push(auditId); }
  if (status) { sql += " AND status = ?"; params.push(status); }
  if (severity) { sql += " AND severity = ?"; params.push(severity); }

  sql += " ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'serious' THEN 1 WHEN 'moderate' THEN 2 ELSE 3 END, created_at LIMIT ? OFFSET ?";
  params.push(limit, offset);

  const issues = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ issues: issues.results || [] });
}

export async function handleUpdateAccessibilityIssue(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const issueId = c.req.param("issueId");
  const parsed = await c.req.json().catch(() => null);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return err("A valid issue update is required", 400);
  const body = parsed as { status?: AccessibilityIssueStatus; assignedToUid?: string | null; verificationStatus?: 'pending' | 'verified' | 'failed' };

  const statuses = new Set(["open", "in_progress", "fixed", "wont_fix", "false_positive", "deferred"]);
  const verificationStatuses = new Set(["pending", "verified", "failed"]);
  if (body.status !== undefined && !statuses.has(body.status)) return err("Invalid issue status", 400);
  if (body.verificationStatus !== undefined && !verificationStatuses.has(body.verificationStatus)) return err("Invalid verification status", 400);
  if (body.assignedToUid !== undefined && body.assignedToUid !== null && (typeof body.assignedToUid !== "string" || body.assignedToUid.length > 128)) {
    return err("Invalid assignee", 400);
  }

  const db = getDB();
  const before = await db.prepare("SELECT status, verification_status FROM accessibility_issues WHERE id = ?")
    .bind(issueId).first<{ status: AccessibilityIssueStatus; verification_status: string | null }>();
  if (!before) return err("Issue not found", 404);
  const nextStatus = body.status ?? before.status;
  if (body.verificationStatus === "verified" && nextStatus !== "fixed") {
    return err("Only fixed findings can be marked verified", 409);
  }

  const updates: string[] = [];
  const params: unknown[] = [];

  if (body.status !== undefined) { updates.push("status = ?"); params.push(body.status); }
  if (body.assignedToUid !== undefined) { updates.push("assigned_to_uid = ?"); params.push(body.assignedToUid); }
  if (body.verificationStatus !== undefined) { updates.push("verification_status = ?"); params.push(body.verificationStatus); }
  if (body.status === "fixed" && before.status !== "fixed") {
    updates.push("fixed_at = ?"); params.push(nowIso());
    updates.push("fixed_by_uid = ?"); params.push(admin.uid);
  } else if (body.status !== undefined && body.status !== "fixed" && before.status === "fixed") {
    updates.push("fixed_at = NULL", "fixed_by_uid = NULL");
    if (body.verificationStatus === undefined) { updates.push("verification_status = 'pending'"); }
  }

  if (updates.length === 0) return err("No updates provided", 400);

  updates.push("updated_at = ?");
  params.push(nowIso());
  params.push(issueId);

  const result = await db.prepare(`UPDATE accessibility_issues SET ${updates.join(", ")} WHERE id = ?`).bind(...params).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Issue not found", 404);

  const changed = [
    body.status !== undefined ? `status ${before.status} → ${body.status}` : "",
    body.verificationStatus !== undefined ? `verification ${before.verification_status || "pending"} → ${body.verificationStatus}` : "",
    body.assignedToUid !== undefined ? "assignee updated" : "",
  ].filter(Boolean).join(", ");
  await recordAudit(db, {
    actorUid: admin.uid, actorRole: admin.role, action: "accessibility.issue.update",
    targetType: "accessibility_issue", targetId: issueId, detail: changed,
  });

  return json({ ok: true });
}

// ---------------------------------------------------------------------------
// Inclusive Language
// ---------------------------------------------------------------------------

export async function handleGetInclusiveLanguageRules(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const language = c.req.query("language") || "en";
  const category = c.req.query("category");

  let sql = "SELECT * FROM inclusive_language_rules WHERE is_active = 1 AND language = ?";
  const params = [language];

  if (category) { sql += " AND category = ?"; params.push(category); }

  sql += " ORDER BY severity, category";

  const rules = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ rules: (rules.results || []).map(r => ({ ...r, contextExceptions: JSON.parse(r.context_exceptions_json as string) })) });
}

export async function handleCheckInclusiveLanguage(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as { text: string; language?: string; context?: string };
  const { text, language = "en", context } = body;

  if (!text) return err("text required", 400);

  const rules = await getDB().prepare("SELECT * FROM inclusive_language_rules WHERE is_active = 1 AND language = ?").bind(language).all<Record<string, unknown>>();

  const flags: Array<{ ruleId: string; pattern: string; flaggedText: string; replacement: string; category: string; severity: string; explanation: string }> = [];

  for (const rule of rules.results || []) {
    const pattern = rule.pattern as string;
    const regex = new RegExp(pattern, 'gi');
    let match;
    while ((match = regex.exec(text)) !== null) {
      // Check context exceptions
      const exceptions = JSON.parse(rule.context_exceptions_json as string || '[]');
      const inException = exceptions.some((exc: string) => text.toLowerCase().includes(exc.toLowerCase()));
      if (inException) continue;

      flags.push({
        ruleId: rule.id as string,
        pattern,
        flaggedText: match[0],
        replacement: rule.replacement as string,
        category: rule.category as string,
        severity: rule.severity as string,
        explanation: rule.explanation as string
      });
    }
  }

  return json({ flags });
}

export async function handleSubmitInclusiveLanguageFeedback(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as { contentType: string; contentId: string; flaggedText: string; ruleId: string; suggestedReplacement: string; userAction: 'accepted' | 'dismissed' | 'ignored' | 'reported_false_positive' };
  const { contentType, contentId, flaggedText, ruleId, suggestedReplacement, userAction } = body;

  if (!contentType || !contentId || !flaggedText || !ruleId || !suggestedReplacement || !userAction) return err("All fields required", 400);

  await getDB().prepare(`
    INSERT INTO user_inclusive_language_feedback (id, uid, content_type, content_id, flagged_text, rule_id, suggested_replacement, user_action, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(crypto.randomUUID(), auth.uid, contentType, contentId, flaggedText, ruleId, suggestedReplacement, userAction, nowIso()).run();

  return json({ ok: true });
}

// ---------------------------------------------------------------------------
// Locale Accessibility Config
// ---------------------------------------------------------------------------

export async function handleGetLocaleAccessibilityConfig(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const locale = c.req.query("locale") || "en";

  const config = await getDB().prepare("SELECT * FROM locale_accessibility_config WHERE locale = ?").bind(locale).first<Record<string, unknown>>();

  if (!config) {
    return json({ config: getDefaultLocaleConfig(locale) });
  }

  return json({
    config: {
      ...config,
      fallbackFontFamilies: JSON.parse(config.fallback_font_families_json as string)
    }
  });
}

// ---------------------------------------------------------------------------
// AT Compatibility Tests (Admin)
// ---------------------------------------------------------------------------

export async function handleGetATCompatibilityTests(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const tests = await getDB().prepare("SELECT * FROM at_compatibility_tests ORDER BY tested_at DESC LIMIT 50").all<Record<string, unknown>>();

  return json({ tests: tests.results || [] });
}

export async function handleCreateATCompatibilityTest(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const body = await c.req.json().catch(() => ({})) as { assistiveTechnology: string; version: string; platform: 'windows' | 'macos' | 'ios' | 'android' | 'linux'; browser?: string; testSuite: string; totalTests: number; passed: number; failed: number; skipped: number; criticalFailures?: number; reportUrl?: string };
  const { assistiveTechnology, version, platform, browser, testSuite, totalTests, passed, failed, skipped, criticalFailures = 0, reportUrl } = body;

  const id = crypto.randomUUID();
  const testedAt = nowIso();

  await getDB().prepare(`
    INSERT INTO at_compatibility_tests (id, assistive_technology, version, platform, browser, test_suite, total_tests, passed, failed, skipped, critical_failures, report_url, tested_by_uid, tested_at, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed')
  `).bind(id, assistiveTechnology, version, platform, browser || null, testSuite, totalTests, passed, failed, skipped, criticalFailures, reportUrl || null, admin.uid, testedAt).run();

  return json({ test: { id, assistiveTechnology, version, platform, browser, testSuite, totalTests, passed, failed, skipped, criticalFailures, reportUrl, testedBy: admin.uid, testedAt } });
}

// ---------------------------------------------------------------------------
// Accessibility Training (Admin)
// ---------------------------------------------------------------------------

export async function handleGetAccessibilityTraining(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const training = await getDB().prepare("SELECT * FROM accessibility_training_records ORDER BY completed_at DESC").all<Record<string, unknown>>();

  return json({ training: training.results || [] });
}

export async function handleRecordAccessibilityTraining(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const body = await c.req.json().catch(() => ({})) as { courseId: string; courseName: string; provider?: string; completedAt: string; expiresAt?: string; score?: number; certificateUrl?: string };
  const { courseId, courseName, provider, completedAt, expiresAt, score, certificateUrl } = body;

  if (!courseId || !courseName || !completedAt) return err("courseId, courseName, and completedAt required", 400);

  await getDB().prepare(`
    INSERT INTO accessibility_training_records (uid, course_id, course_name, provider, completed_at, expires_at, score, certificate_url)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid, course_id) DO UPDATE SET
      course_name = excluded.course_name,
      provider = excluded.provider,
      completed_at = excluded.completed_at,
      expires_at = excluded.expires_at,
      score = excluded.score,
      certificate_url = excluded.certificate_url
  `).bind(admin.uid, courseId, courseName, provider || null, completedAt, expiresAt || null, score || null, certificateUrl || null).run();

  return json({ ok: true });
}

// ---------------------------------------------------------------------------
// Helper Functions
// ---------------------------------------------------------------------------

async function requireAdminAuth(c: Ctx): Promise<{ uid: string; role: string } | null> {
  return requireAdminAccess(c, c.req.method === "GET" ? "viewer" : "manager");
}

function getDefaultAccessibilityPreferences(): Record<string, unknown> {
  return {
    high_contrast_mode: 0,
    high_contrast_theme: 'auto',
    color_blind_mode: 'none',
    font_scale: 1.0,
    font_family: 'system',
    reduced_motion: 0,
    reduced_transparency: 0,
    focus_indicator_style: 'default',
    cursor_size: 'default',
    screen_reader_optimized: 0,
    screen_reader_verbosity: 'standard',
    announce_notifications: 1,
    announce_live_regions: 1,
    mono_audio: 0,
    caption_enabled: 0,
    caption_language: 'en',
    caption_size: 'medium',
    caption_style: 'default',
    audio_description_enabled: 0,
    voice_control_enabled: 0,
    voice_control_language: 'en',
    switch_control_enabled: 0,
    touch_accommodations: {},
    keyboard_navigation_only: 0,
    sticky_keys: 0,
    slow_keys: 0,
    simplified_ui: 0,
    reduced_content_density: 0,
    reading_mode: 0,
    text_to_speech_enabled: 0,
    text_to_speech_voice: null,
    text_to_speech_rate: 1.0,
    text_to_speech_pitch: 1.0,
    distraction_free_mode: 0,
    auto_play_media: 1,
    sign_language_enabled: 0,
    preferred_sign_language: null,
    sign_language_avatar_style: 'realistic',
    custom_css: null,
    preset_profile: 'custom'
  };
}

function getDefaultLocaleConfig(locale: string): Record<string, unknown> {
  const rtlLocales = ['ar', 'he', 'fa', 'ur'];
  const complexScriptLocales = ['hi', 'bn', 'ta', 'te', 'kn', 'ml', 'gu', 'or', 'pa', 'ar', 'fa', 'ur', 'he', 'th', 'km', 'lo', 'my'];

  return {
    locale,
    rtl: rtlLocales.includes(locale) ? 1 : 0,
    complex_script: complexScriptLocales.includes(locale) ? 1 : 0,
    requires_shaping: complexScriptLocales.includes(locale) ? 1 : 0,
    default_font_family: 'system',
    fallback_font_families: ['system', 'Noto Sans'],
    line_height_multiplier: 1.5,
    letter_spacing_multiplier: 1.0,
    word_spacing_multiplier: 1.0,
    supports_vertical_text: ['ja', 'zh', 'ko'].includes(locale) ? 1 : 0,
    number_system: 'latn',
    calendar_system: 'gregory',
    first_day_of_week: 0
  };
}

// ---------------------------------------------------------------------------
// Register Routes
// ---------------------------------------------------------------------------

export function registerAccessibilityRoutes(app: any): void {
  // User Preferences
  app.get("/api/accessibility/preferences", handleGetAccessibilityPreferences);
  app.put("/api/accessibility/preferences", handleUpdateAccessibilityPreferences);
  app.post("/api/accessibility/presets/:presetKey/apply", handleApplyAccessibilityPreset);
  app.get("/api/accessibility/presets", handleGetAccessibilityPresets);

  // Content Accessibility
  app.get("/api/accessibility/content", handleGetContentAccessibility);
  app.put("/api/accessibility/content/:contentId", handleUpdateContentAccessibility);

  // Audits (Admin)
  app.get("/api/admin/accessibility/audits", handleGetAccessibilityAudits);
  app.post("/api/admin/accessibility/audits", bodyLimit({
    maxSize: 8 * 1024 * 1024,
    onError: (c) => c.json({ error: "Accessibility audit request is too large." }, 413),
  }), handleCreateAccessibilityAudit);
  app.get("/api/admin/accessibility/issues", handleGetAccessibilityIssues);
  app.put("/api/admin/accessibility/issues/:issueId", handleUpdateAccessibilityIssue);

  // Inclusive Language
  app.get("/api/accessibility/inclusive-language/rules", handleGetInclusiveLanguageRules);
  app.post("/api/accessibility/inclusive-language/check", handleCheckInclusiveLanguage);
  app.post("/api/accessibility/inclusive-language/feedback", handleSubmitInclusiveLanguageFeedback);

  // Locale Config
  app.get("/api/accessibility/locale-config", handleGetLocaleAccessibilityConfig);

  // AT Compatibility (Admin)
  app.get("/api/admin/accessibility/at-tests", handleGetATCompatibilityTests);
  app.post("/api/admin/accessibility/at-tests", handleCreateATCompatibilityTest);

  // Training (Admin)
  app.get("/api/admin/accessibility/training", handleGetAccessibilityTraining);
  app.post("/api/admin/accessibility/training", handleRecordAccessibilityTraining);
}
