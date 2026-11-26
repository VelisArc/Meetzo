// Meetzo Accessibility & Inclusion Module
// Screen reader support, high contrast, font scaling, voice control, sign language, color blind modes, cognitive accessibility

import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { requireAdminAccess } from "./adminAccess.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;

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

  for (const [field, value] of entries) {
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

export async function handleUpdateAccessibilityPreferences(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const updates = Object.entries(body).filter(([field]) => ACCESSIBILITY_PREFERENCE_FIELDS.has(field));
  if (updates.length === 0) return err("No valid updates", 400);

  await saveAccessibilityPreferences(auth.uid, updates);

  return json({ ok: true });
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

  return json({ ok: true, preset: presetKey, appliedSettings });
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

  const audits = await getDB().prepare("SELECT * FROM accessibility_audits ORDER BY started_at DESC LIMIT 50").all<Record<string, unknown>>();

  return json({ audits: (audits.results || []).map(a => ({ ...a, summary: JSON.parse(a.summary_json as string) })) });
}

export async function handleCreateAccessibilityAudit(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);
  return err("Accessibility audits require a configured audit runner or a recorded manual review", 503);
}

export async function handleGetAccessibilityIssues(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const auditId = c.req.query("audit_id");
  const status = c.req.query("status");
  const severity = c.req.query("severity");

  let sql = "SELECT * FROM accessibility_issues WHERE 1=1";
  const params: unknown[] = [];

  if (auditId) { sql += " AND audit_id = ?"; params.push(auditId); }
  if (status) { sql += " AND status = ?"; params.push(status); }
  if (severity) { sql += " AND severity = ?"; params.push(severity); }

  sql += " ORDER BY severity, created_at";

  const issues = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ issues: issues.results || [] });
}

export async function handleUpdateAccessibilityIssue(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const issueId = c.req.param("issueId");
  const body = await c.req.json().catch(() => ({})) as { status?: 'open' | 'in_progress' | 'fixed' | 'wont_fix' | 'false_positive' | 'deferred'; assignedToUid?: string; verificationStatus?: 'pending' | 'verified' | 'failed' };

  const updates: string[] = [];
  const params: unknown[] = [];

  if (body.status !== undefined) { updates.push("status = ?"); params.push(body.status); }
  if (body.assignedToUid !== undefined) { updates.push("assigned_to_uid = ?"); params.push(body.assignedToUid); }
  if (body.verificationStatus !== undefined) { updates.push("verification_status = ?"); params.push(body.verificationStatus); }
  if (body.status === 'fixed') { updates.push("fixed_at = ?"); params.push(nowIso()); updates.push("fixed_by_uid = ?"); params.push(admin.uid); }

  if (updates.length === 0) return err("No updates provided", 400);

  updates.push("updated_at = ?");
  params.push(nowIso());
  params.push(issueId);

  const result = await getDB().prepare(`UPDATE accessibility_issues SET ${updates.join(", ")} WHERE id = ?`).bind(...params).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Issue not found", 404);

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
  app.post("/api/admin/accessibility/audits", handleCreateAccessibilityAudit);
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
