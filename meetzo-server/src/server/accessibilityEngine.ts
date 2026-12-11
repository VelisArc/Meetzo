/**
 * Meetzo Accessibility & Inclusion Engine
 *
 * WCAG 2.1 AA/AAA compliance, screen reader optimization,
 * voice control, cognitive accessibility, motor accessibility,
 * and inclusive design system.
 */

import { Context } from "hono";
import crypto from "node:crypto";
import { getDB, json, err, checkRateLimit, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { isAdminUser } from "./adminAccess.js";

type Ctx = Context<{ Variables: AppVariables }>;

// Accessibility Types
interface AccessibilityProfile {
  uid: string;
  // Visual
  highContrast: boolean;
  largeText: boolean;
  textScaling: number; // 1.0 - 3.0
  reducedMotion: boolean;
  colorBlindMode: "none" | "protanopia" | "deuteranopia" | "tritanopia" | "achromatopsia";
  focusIndicator: "default" | "thick" | "high-contrast";
  // Screen Reader
  screenReaderOptimized: boolean;
  verboseDescriptions: boolean;
  announceNotifications: boolean;
  language: string;
  // Motor
  voiceControl: boolean;
  switchControl: boolean;
  dwellClick: boolean;
  dwellTime: number; // ms
  largeTargets: boolean;
  // Cognitive
  simplifiedUI: boolean;
  reducedClutter: boolean;
  readingGuide: boolean;
  dyslexiaFont: boolean;
  autoPauseAnimations: boolean;
  contentSimplification: "none" | "moderate" | "high";
  // Audio
  captionsEnabled: boolean;
  captionsLanguage: string;
  audioDescriptions: boolean;
  monoAudio: boolean;
  // Custom
  customCSS: string;
  updatedAt: string;
}

interface AccessibilityAudit {
  id: string;
  page: string;
  wcagLevel: "A" | "AA" | "AAA";
  issues: AccessibilityIssue[];
  score: number; // 0-100
  timestamp: string;
  userAgent: string;
}

interface AccessibilityIssue {
  id: string;
  rule: string;
  wcagCriterion: string; // e.g., "1.4.3"
  level: "A" | "AA" | "AAA";
  severity: "critical" | "serious" | "moderate" | "minor";
  description: string;
  element: string;
  selector: string;
  help: string;
  helpUrl: string;
}

interface VoiceCommand {
  id: string;
  phrase: string[];
  action: string;
  params?: Record<string, unknown>;
  context?: string[];
  enabled: boolean;
}

interface AccessibilityMetrics {
  uid: string;
  date: string;
  sessionDuration: number;
  featureUsage: Record<string, number>;
  errors: Array<{ feature: string; error: string; timestamp: string }>;
  satisfaction: number; // 1-5
}

// Default accessibility profile
const DEFAULT_PROFILE: Omit<AccessibilityProfile, "uid" | "updatedAt"> = {
  highContrast: false,
  largeText: false,
  textScaling: 1.0,
  reducedMotion: false,
  colorBlindMode: "none",
  focusIndicator: "default",
  screenReaderOptimized: false,
  verboseDescriptions: false,
  announceNotifications: true,
  language: "en",
  voiceControl: false,
  switchControl: false,
  dwellClick: false,
  dwellTime: 1000,
  largeTargets: false,
  simplifiedUI: false,
  reducedClutter: false,
  readingGuide: false,
  dyslexiaFont: false,
  autoPauseAnimations: true,
  contentSimplification: "none",
  captionsEnabled: false,
  captionsLanguage: "en",
  audioDescriptions: false,
  monoAudio: false,
  customCSS: "",
};

// WCAG Rules Database (simplified)
const WCAG_RULES: Array<{
  id: string;
  criterion: string;
  level: "A" | "AA" | "AAA";
  description: string;
  tags: string[];
  test: string; // JavaScript test function as string
}> = [
  // Perceivable
  { id: "image-alt", criterion: "1.1.1", level: "A", description: "Images must have alt text", tags: ["images", "screen-reader"], test: "document.querySelectorAll('img:not([alt])').length === 0" },
  { id: "video-captions", criterion: "1.2.2", level: "A", description: "Videos must have captions", tags: ["video", "hearing"], test: "document.querySelectorAll('video:not([captions])').length === 0" },
  { id: "audio-description", criterion: "1.2.3", level: "A", description: "Video must have audio description or transcript", tags: ["video", "vision"], test: "true" },
  { id: "contrast-minimum", criterion: "1.4.3", level: "AA", description: "Text contrast ratio >= 4.5:1", tags: ["color", "vision"], test: "checkContrast(4.5)" },
  { id: "contrast-enhanced", criterion: "1.4.6", level: "AAA", description: "Text contrast ratio >= 7:1", tags: ["color", "vision"], test: "checkContrast(7)" },
  { id: "resize-text", criterion: "1.4.4", level: "AA", description: "Text can be resized up to 200%", tags: ["text", "vision"], test: "true" },
  { id: "reflow", criterion: "1.4.10", level: "AA", description: "Content reflows without horizontal scrolling", tags: ["layout", "mobile"], test: "document.documentElement.scrollWidth <= window.innerWidth" },

  // Operable
  { id: "keyboard", criterion: "2.1.1", level: "A", description: "All functionality keyboard accessible", tags: ["keyboard", "motor"], test: "checkKeyboardAccess()" },
  { id: "no-keyboard-trap", criterion: "2.1.2", level: "A", description: "No keyboard traps", tags: ["keyboard", "motor"], test: "true" },
  { id: "focus-order", criterion: "2.4.3", level: "A", description: "Logical focus order", tags: ["focus", "navigation"], test: "checkFocusOrder()" },
  { id: "focus-visible", criterion: "2.4.7", level: "AA", description: "Focus indicator visible", tags: ["focus", "vision"], test: "document.querySelectorAll(':focus-visible').length > 0" },
  { id: "bypass-blocks", criterion: "2.4.1", level: "A", description: "Skip to main content link", tags: ["navigation", "screen-reader"], test: "document.querySelector('a[href=\"#main\"]') !== null" },
  { id: "headings", criterion: "2.4.6", level: "AA", description: "Descriptive headings", tags: ["structure", "screen-reader"], test: "checkHeadings()" },
  { id: "labels", criterion: "2.5.3", level: "A", description: "Labels match accessible name", tags: ["forms", "screen-reader"], test: "checkLabels()" },

  // Understandable
  { id: "language-page", criterion: "3.1.1", level: "A", description: "Page language declared", tags: ["language", "screen-reader"], test: "document.documentElement.lang !== ''" },
  { id: "language-parts", criterion: "3.1.2", level: "AA", description: "Parts language declared", tags: ["language", "screen-reader"], test: "true" },
  { id: "on-focus", criterion: "3.2.1", level: "A", description: "No change on focus", tags: ["behavior", "cognitive"], test: "true" },
  { id: "on-input", criterion: "3.2.2", level: "A", description: "No change on input", tags: ["behavior", "cognitive"], test: "true" },
  { id: "consistent-nav", criterion: "3.2.3", level: "AA", description: "Consistent navigation", tags: ["navigation", "cognitive"], test: "true" },
  { id: "consistent-ids", criterion: "3.2.4", level: "AA", description: "Consistent identification", tags: ["ui", "cognitive"], test: "true" },
  { id: "error-identification", criterion: "3.3.1", level: "A", description: "Error identification", tags: ["forms", "cognitive"], test: "checkErrorIdentification()" },
  { id: "error-suggestion", criterion: "3.3.3", level: "AA", description: "Error suggestion", tags: ["forms", "cognitive"], test: "checkErrorSuggestion()" },

  // Robust
  { id: "parsing", criterion: "4.1.1", level: "A", description: "Valid HTML parsing", tags: ["html", "compatibility"], test: "true" },
  { id: "name-role-value", criterion: "4.1.2", level: "A", description: "Name, role, value for components", tags: ["aria", "screen-reader"], test: "checkARIA()" },
  { id: "status-messages", criterion: "4.1.3", level: "AA", description: "Status messages announced", tags: ["aria", "screen-reader"], test: "checkLiveRegions()" },
];

// Voice commands registry
const VOICE_COMMANDS: VoiceCommand[] = [
  { id: "nav-home", phrase: ["go home", "home page", "main page"], action: "navigate", params: { url: "/" }, context: ["global"], enabled: true },
  { id: "nav-matches", phrase: ["my matches", "show matches", "go to matches"], action: "navigate", params: { url: "/matches" }, context: ["global"], enabled: true },
  { id: "nav-profile", phrase: ["my profile", "edit profile", "profile settings"], action: "navigate", params: { url: "/profile" }, context: ["global"], enabled: true },
  { id: "nav-messages", phrase: ["messages", "chat", "conversations"], action: "navigate", params: { url: "/chat" }, context: ["global"], enabled: true },
  { id: "nav-discover", phrase: ["discover", "find people", "browse profiles"], action: "navigate", params: { url: "/discover" }, context: ["global"], enabled: true },
  { id: "nav-settings", phrase: ["settings", "preferences", "options"], action: "navigate", params: { url: "/settings" }, context: ["global"], enabled: true },
  { id: "action-like", phrase: ["like", "swipe right", "yes"], action: "swipe", params: { direction: "right" }, context: ["discover"], enabled: true },
  { id: "action-pass", phrase: ["pass", "swipe left", "no", "skip"], action: "swipe", params: { direction: "left" }, context: ["discover"], enabled: true },
  { id: "action-superlike", phrase: ["super like", "superlike", "love"], action: "swipe", params: { direction: "super" }, context: ["discover"], enabled: true },
  { id: "action-message", phrase: ["send message", "message", "chat"], action: "focus", params: { selector: "[data-testid='message-input']" }, context: ["chat"], enabled: true },
  { id: "action-back", phrase: ["go back", "back", "previous"], action: "back", context: ["global"], enabled: true },
  { id: "action-close", phrase: ["close", "dismiss", "cancel"], action: "close", context: ["global"], enabled: true },
  { id: "action-search", phrase: ["search", "find"], action: "focus", params: { selector: "[data-testid='search-input']" }, context: ["global"], enabled: true },
  { id: "action-notifications", phrase: ["notifications", "alerts"], action: "navigate", params: { url: "/notifications" }, context: ["global"], enabled: true },
  { id: "action-help", phrase: ["help", "support", "assistance"], action: "navigate", params: { url: "/support" }, context: ["global"], enabled: true },
];

// Get user's accessibility profile
export async function handleGetAccessibilityProfile(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const row = await db.prepare("SELECT * FROM accessibility_profiles WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>();

  if (!row) {
    // Return default profile
    return json(c, { ...DEFAULT_PROFILE, uid: auth.uid, updatedAt: nowIso() });
  }

  const colorBlindMode = String(row.color_blind_mode || "none") as "none" | "protanopia" | "deuteranopia" | "tritanopia" | "achromatopsia";
  const focusIndicator = String(row.focus_indicator || "default") as "default" | "thick" | "high-contrast";
  const contentSimplification = String(row.content_simplification || "none") as "none" | "moderate" | "high";

  return json(c, {
    uid: String(row.uid),
    highContrast: Boolean(row.high_contrast),
    largeText: Boolean(row.large_text),
    textScaling: Number(row.text_scaling || 1.0),
    reducedMotion: Boolean(row.reduced_motion),
    colorBlindMode,
    focusIndicator,
    screenReaderOptimized: Boolean(row.screen_reader_optimized),
    verboseDescriptions: Boolean(row.verbose_descriptions),
    announceNotifications: Boolean(row.announce_notifications),
    language: String(row.language || "en"),
    voiceControl: Boolean(row.voice_control),
    switchControl: Boolean(row.switch_control),
    dwellClick: Boolean(row.dwell_click),
    dwellTime: Number(row.dwell_time || 1000),
    largeTargets: Boolean(row.large_targets),
    simplifiedUI: Boolean(row.simplified_ui),
    reducedClutter: Boolean(row.reduced_clutter),
    readingGuide: Boolean(row.reading_guide),
    dyslexiaFont: Boolean(row.dyslexia_font),
    autoPauseAnimations: Boolean(row.auto_pause_animations),
    contentSimplification,
    captionsEnabled: Boolean(row.captions_enabled),
    captionsLanguage: String(row.captions_language || "en"),
    audioDescriptions: Boolean(row.audio_descriptions),
    monoAudio: Boolean(row.mono_audio),
    customCSS: String(row.custom_css || ""),
    updatedAt: String(row.updated_at),
  });
}

export async function handleUpdateAccessibilityProfile(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => null) as Partial<AccessibilityProfile> | null;
  if (!body) return err("Invalid request body", 400);

  const db = getDB();
  const existing = await db.prepare("SELECT uid FROM accessibility_profiles WHERE uid = ?").bind(auth.uid).first();

  const updates: string[] = [];
  const params: unknown[] = [];

  const fieldMap: Record<string, string> = {
    highContrast: "high_contrast",
    largeText: "large_text",
    textScaling: "text_scaling",
    reducedMotion: "reduced_motion",
    colorBlindMode: "color_blind_mode",
    focusIndicator: "focus_indicator",
    screenReaderOptimized: "screen_reader_optimized",
    verboseDescriptions: "verbose_descriptions",
    announceNotifications: "announce_notifications",
    language: "language",
    voiceControl: "voice_control",
    switchControl: "switch_control",
    dwellClick: "dwell_click",
    dwellTime: "dwell_time",
    largeTargets: "large_targets",
    simplifiedUI: "simplified_ui",
    reducedClutter: "reduced_clutter",
    readingGuide: "reading_guide",
    dyslexiaFont: "dyslexia_font",
    autoPauseAnimations: "auto_pause_animations",
    contentSimplification: "content_simplification",
    captionsEnabled: "captions_enabled",
    captionsLanguage: "captions_language",
    audioDescriptions: "audio_descriptions",
    monoAudio: "mono_audio",
    customCSS: "custom_css",
  };

  for (const [key, dbKey] of Object.entries(fieldMap)) {
    if (body[key as keyof AccessibilityProfile] !== undefined) {
      updates.push(`${dbKey} = ?`);
      params.push(body[key as keyof AccessibilityProfile]);
    }
  }

  if (updates.length === 0) return err("No valid fields to update", 400);

  updates.push("updated_at = ?");
  params.push(nowIso());
  params.push(auth.uid);

  if (existing) {
    await db.prepare(`UPDATE accessibility_profiles SET ${updates.join(", ")} WHERE uid = ?`).bind(...params).run();
  } else {
    // Insert new
    const columns = ["uid", ...updates.map(u => u.split(" = ")[0]).filter(c => c !== "updated_at")];
    const values = [auth.uid, ...params.slice(0, -1)];
    await db.prepare(`INSERT INTO accessibility_profiles (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`).bind(...values).run();
  }

  return json(c, { ok: true });
}

// Accessibility audit
export async function handleRunAccessibilityAudit(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => null) as {
    page: string;
    wcagLevel?: "A" | "AA" | "AAA";
    html?: string;
  } | null;

  if (!body || !body.page) return err("Page URL is required", 400);
  if (!body.html || !body.html.trim()) {
    return err("html is required: the audit runs deterministic checks against the page HTML you submit", 400);
  }

  const level = body.wcagLevel || "AA";
  const issues = await runAutomatedAudit(body.page, body.html, level);

  const criticalCount = issues.filter(i => i.severity === "critical").length;
  const seriousCount = issues.filter(i => i.severity === "serious").length;
  const moderateCount = issues.filter(i => i.severity === "moderate").length;
  const minorCount = issues.filter(i => i.severity === "minor").length;

  // Calculate score (100 - weighted penalties)
  const score = Math.max(0, 100 - criticalCount * 20 - seriousCount * 10 - moderateCount * 5 - minorCount * 1);

  const audit: AccessibilityAudit = {
    id: crypto.randomUUID(),
    page: body.page,
    wcagLevel: level,
    issues,
    score,
    timestamp: nowIso(),
    userAgent: c.req.header("user-agent") || "unknown",
  };

  // Store audit
  const db = getDB();
  await db.prepare(`
    INSERT INTO accessibility_audits (id, page, wcag_level, issues, score, timestamp, user_agent, uid)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(audit.id, audit.page, audit.wcagLevel, JSON.stringify(audit.issues), audit.score, audit.timestamp, audit.userAgent, auth.uid).run();

  return json(c, audit);
}

async function runAutomatedAudit(_page: string, html: string | undefined, level: "A" | "AA" | "AAA"): Promise<AccessibilityIssue[]> {
  // Deterministic static checks over the submitted HTML. This previously
  // failed each rule with Math.random() at an 85% pass rate, so the same page
  // scored differently on every run and stored audits were fiction. Only
  // checks that can be decided from markup alone are reported; contrast and
  // other rendered-style rules are skipped rather than guessed.
  const issues: AccessibilityIssue[] = [];
  const source = html || "";
  const ruleById = new Map(WCAG_RULES.map((r) => [r.id, r]));

  const applicable = (id: string): boolean => {
    const rule = ruleById.get(id);
    if (!rule) return false;
    const levels = ["A", "AA", "AAA"];
    return levels.indexOf(rule.level) <= levels.indexOf(level);
  };

  const flag = (id: string, element: string, selector: string) => {
    const rule = ruleById.get(id);
    if (!rule) return;
    const severity = rule.level === "A" ? "critical" : rule.level === "AA" ? "serious" : "moderate";
    issues.push({
      id: crypto.randomUUID(),
      rule: rule.id,
      wcagCriterion: rule.criterion,
      level: rule.level,
      severity,
      description: rule.description,
      element,
      selector,
      help: `Fix ${rule.id}: ${rule.description}`,
      helpUrl: `https://www.w3.org/WAI/WCAG21/Understanding/${rule.criterion.toLowerCase().replace(".", "-")}`,
    });
  };

  const tags = (name: string): string[] => source.match(new RegExp(`<${name}\\b[^>]*>`, "gi")) || [];

  // 1.1.1 image-alt
  if (applicable("image-alt")) {
    const bad = tags("img").filter((t) => !/\balt\s*=\s*("[^"]*"|'[^']*')/i.test(t) || /\balt\s*=\s*(""|'')/i.test(t));
    if (bad.length > 0) flag("image-alt", bad[0], `img (${bad.length} without alt text)`);
  }

  // 1.2.2 video-captions
  if (applicable("video-captions") && /<video\b/i.test(source)) {
    if (!/<track\b[^>]*kind\s*=\s*["']captions["']/i.test(source)) {
      flag("video-captions", "<video>", "video:not([captions])");
    }
  }

  // 3.1.1 language-page
  if (applicable("language-page")) {
    const htmlTag = (source.match(/<html\b[^>]*>/i) || [""])[0];
    if (!/\blang\s*=\s*("[^"]+"|'[^']+')/i.test(htmlTag)) flag("language-page", htmlTag || "<html>", "html[lang]");
  }

  // 2.4.6 headings (also: missing/empty <title>)
  if (applicable("headings")) {
    const title = (source.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1];
    if (!title || !title.trim()) {
      flag("headings", "<title>", "head > title");
    } else {
      const levels = [...source.matchAll(/<h([1-6])\b/gi)].map((m) => Number(m[1]));
      const skips = levels.some((lv, i) => i > 0 && lv > levels[i - 1] + 1);
      if (!levels.includes(1) || skips) flag("headings", "<h1>", "h1, h2, h3, h4, h5, h6");
    }
  }

  // 2.5.3/4.1.2 labels: text-like inputs need an associated label or aria name
  if (applicable("labels")) {
    const labelFors = new Set([...source.matchAll(/<label\b[^>]*\bfor\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]));
    const textTypes = new Set(["text", "email", "password", "search", "tel", "url", "number", ""]);
    const unlabeled = [...source.matchAll(/<(input|select|textarea)\b([^>]*)>/gi)].filter((m) => {
      const type = ((m[2].match(/\btype\s*=\s*["']([^"']*)["']/i) || [])[1] || "").toLowerCase();
      if (m[1].toLowerCase() === "input" && !textTypes.has(type)) return false;
      if (/\baria-label(ledby)?\s*=/i.test(m[2])) return false;
      const id = (m[2].match(/\bid\s*=\s*["']([^"']+)["']/i) || [])[1];
      return !(id && labelFors.has(id));
    });
    if (unlabeled.length > 0) flag("labels", unlabeled[0][0], `input, select, textarea (${unlabeled.length} unlabeled)`);
  }

  // 4.1.2 name-role-value: icon-only buttons/links need an accessible name
  if (applicable("name-role-value")) {
    const emptyButton = [...source.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)]
      .find((m) => !/\baria-label(ledby)?\s*=/i.test(m[1]) && !m[2].replace(/<[^>]*>/g, "").trim());
    const emptyLink = [...source.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)]
      .find((m) => !/\baria-label(ledby)?\s*=/i.test(m[1]) && !m[2].replace(/<[^>]*>/g, "").trim());
    if (emptyButton) flag("name-role-value", emptyButton[0].slice(0, 120), "button");
    else if (emptyLink) flag("name-role-value", emptyLink[0].slice(0, 120), "a");
  }

  // 2.4.1 bypass-blocks: skip link or a <main> landmark
  if (applicable("bypass-blocks")) {
    const hasSkipLink = /<a\b[^>]*href\s*=\s*["']#(main|main-content|content)["']/i.test(source);
    if (!hasSkipLink && !/<main\b/i.test(source)) flag("bypass-blocks", "<body>", "a[href^='#main']");
  }

  // 2.1.1 keyboard: click handlers on non-interactive elements
  if (applicable("keyboard")) {
    const divClick = [...source.matchAll(/<(div|span|li|p)\b[^>]*\bonclick\s*=/gi)];
    if (divClick.length > 0) flag("keyboard", divClick[0][0], "div[onclick], span[onclick]");
  }

  // 2.4.7 focus-visible: some focus styling must be present somewhere
  if (applicable("focus-visible")) {
    if (!/:focus(-visible)?\b/i.test(source) && !/\boutline\s*:/i.test(source)) {
      flag("focus-visible", "<style>", ":focus-visible");
    }
  }

  // 4.1.1 parsing: duplicate ids break assistive-tech references
  if (applicable("parsing")) {
    const ids = [...source.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]);
    const dup = ids.find((id, i) => ids.indexOf(id) !== i);
    if (dup) flag("parsing", `id="${dup}"`, `#${dup}`);
  }

  return issues;
}

export async function handleGetAccessibilityAudits(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  const page = c.req.query("page");
  const limit = Math.min(parseInt(c.req.query("limit") || "50"), 100);

  const db = getDB();
  let sql = "SELECT * FROM accessibility_audits WHERE 1=1";
  const params: unknown[] = [];

  if (!isAdmin) {
    sql += " AND uid = ?";
    params.push(auth.uid);
  }
  if (page) {
    sql += " AND page = ?";
    params.push(page);
  }
  sql += " ORDER BY timestamp DESC LIMIT ?";
  params.push(limit);

  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json(c, {
    audits: (rows.results || []).map(row => ({
      id: String(row.id),
      page: String(row.page),
      wcagLevel: String(row.wcag_level),
      issues: JSON.parse(String(row.issues || "[]")),
      score: Number(row.score),
      timestamp: String(row.timestamp),
      userAgent: String(row.user_agent),
    })),
  });
}

// Voice commands
export async function handleGetVoiceCommands(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const context = c.req.query("context");
  let commands = VOICE_COMMANDS.filter(c => c.enabled);

  if (context) {
    commands = commands.filter(c => c.context?.includes(context) || c.context?.includes("global"));
  }

  return json(c, { commands });
}

export async function handleExecuteVoiceCommand(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => null) as { transcript: string; context?: string } | null;
  if (!body || !body.transcript) return err("Transcript is required", 400);

  const transcript = body.transcript.toLowerCase().trim();
  const context = body.context || "global";

  // Find matching command
  for (const cmd of VOICE_COMMANDS) {
    if (!cmd.enabled) continue;
    if (!cmd.context?.includes(context) && !cmd.context?.includes("global")) continue;

    for (const phrase of cmd.phrase) {
      if (transcript.includes(phrase.toLowerCase())) {
        // Log command execution
        const db = getDB();
        await db.prepare(`
          INSERT INTO voice_command_logs (uid, command_id, transcript, context, executed_at)
          VALUES (?, ?, ?, ?, ?)
        `).bind(auth.uid, cmd.id, transcript, context, nowIso()).run();

        return json(c, {
          executed: true,
          command: cmd.id,
          action: cmd.action,
          params: cmd.params,
        });
      }
    }
  }

  return json(c, { executed: false, message: "No matching command found" });
}

// Accessibility metrics
export async function handleRecordAccessibilityMetrics(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => null) as Partial<AccessibilityMetrics> | null;
  if (!body) return err("Invalid request body", 400);

  const db = getDB();
  await db.prepare(`
    INSERT INTO accessibility_metrics (uid, date, session_duration, feature_usage, errors, satisfaction)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid, date) DO UPDATE SET
      session_duration = session_duration + excluded.session_duration,
      feature_usage = json_patch(feature_usage, excluded.feature_usage),
      errors = (SELECT json_group_array(j.value) FROM
        (SELECT value FROM json_each(accessibility_metrics.errors)
         UNION ALL
         SELECT value FROM json_each(excluded.errors)) AS j),
      satisfaction = excluded.satisfaction
  `).bind(
    auth.uid,
    body.date || nowIso().slice(0, 10),
    body.sessionDuration || 0,
    JSON.stringify(body.featureUsage || {}),
    JSON.stringify(body.errors || []),
    body.satisfaction || null
  ).run();

  return json(c, { ok: true });
}

export async function handleGetAccessibilityMetrics(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  const uid = isAdmin && c.req.query("uid") ? c.req.query("uid")! : auth.uid;
  const days = Math.min(parseInt(c.req.query("days") || "30"), 365);

  const db = getDB();
  const rows = await db.prepare(`
    SELECT * FROM accessibility_metrics
    WHERE uid = ? AND date >= date('now', ? || ' days')
    ORDER BY date DESC
  `).bind(uid, `-${days}`).all<Record<string, unknown>>();

  return json(c, {
    metrics: (rows.results || []).map(row => ({
      uid: String(row.uid),
      date: String(row.date),
      sessionDuration: Number(row.session_duration),
      featureUsage: JSON.parse(String(row.feature_usage || "{}")),
      errors: JSON.parse(String(row.errors || "[]")),
      satisfaction: row.satisfaction ? Number(row.satisfaction) : null,
    })),
  });
}

// Generate accessibility-optimized CSS
export async function handleGenerateAccessibilityCSS(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const profile = await getAccessibilityProfileFromDB(auth.uid);
  const css = generateAccessibilityCSS(profile);

  return c.text(css, 200, { "Content-Type": "text/css; charset=utf-8" });
}

async function getAccessibilityProfileFromDB(uid: string): Promise<AccessibilityProfile> {
  const db = getDB();
  const row = await db.prepare("SELECT * FROM accessibility_profiles WHERE uid = ?").bind(uid).first<Record<string, unknown>>();

  if (!row) return { ...DEFAULT_PROFILE, uid, updatedAt: nowIso() };

  const colorBlindMode = String(row.color_blind_mode || "none") as AccessibilityProfile["colorBlindMode"];
  const focusIndicator = String(row.focus_indicator || "default") as AccessibilityProfile["focusIndicator"];
  const contentSimplification = String(row.content_simplification || "none") as AccessibilityProfile["contentSimplification"];

  return {
    uid: String(row.uid),
    highContrast: Boolean(row.high_contrast),
    largeText: Boolean(row.large_text),
    textScaling: Number(row.text_scaling || 1.0),
    reducedMotion: Boolean(row.reduced_motion),
    colorBlindMode,
    focusIndicator,
    screenReaderOptimized: Boolean(row.screen_reader_optimized),
    verboseDescriptions: Boolean(row.verbose_descriptions),
    announceNotifications: Boolean(row.announce_notifications),
    language: String(row.language || "en"),
    voiceControl: Boolean(row.voice_control),
    switchControl: Boolean(row.switch_control),
    dwellClick: Boolean(row.dwell_click),
    dwellTime: Number(row.dwell_time || 1000),
    largeTargets: Boolean(row.large_targets),
    simplifiedUI: Boolean(row.simplified_ui),
    reducedClutter: Boolean(row.reduced_clutter),
    readingGuide: Boolean(row.reading_guide),
    dyslexiaFont: Boolean(row.dyslexia_font),
    autoPauseAnimations: Boolean(row.auto_pause_animations),
    contentSimplification,
    captionsEnabled: Boolean(row.captions_enabled),
    captionsLanguage: String(row.captions_language || "en"),
    audioDescriptions: Boolean(row.audio_descriptions),
    monoAudio: Boolean(row.mono_audio),
    customCSS: String(row.custom_css || ""),
    updatedAt: String(row.updated_at),
  };
}

function generateAccessibilityCSS(profile: AccessibilityProfile): string {
  const rules: string[] = [
    "/* Meetzo Accessibility Styles */",
    "/* Auto-generated based on user preferences */",
    "",
  ];

  // Text scaling
  if (profile.textScaling !== 1.0) {
    rules.push(`html { font-size: ${profile.textScaling * 100}% !important; }`);
  }

  // High contrast
  if (profile.highContrast) {
    rules.push(`
:root {
  --color-bg: #000000 !important;
  --color-text: #ffffff !important;
  --color-primary: #ffff00 !important;
  --color-secondary: #00ffff !important;
  --color-border: #ffffff !important;
  --color-focus: #ffff00 !important;
}
*, *::before, *::after {
  background-color: var(--color-bg) !important;
  color: var(--color-text) !important;
  border-color: var(--color-border) !important;
}
a { color: var(--color-primary) !important; }
button, [role="button"] { background: var(--color-primary) !important; color: var(--color-bg) !important; }
`);
  }

  // Color blind modes
  if (profile.colorBlindMode !== "none") {
    const filters: Record<string, string> = {
      protanopia: "url(#protanopia)",
      deuteranopia: "url(#deuteranopia)",
      tritanopia: "url(#tritanopia)",
      achromatopsia: "grayscale(100%)",
    };
    rules.push(`html { filter: ${filters[profile.colorBlindMode]}; }`);
  }

  // Reduced motion
  if (profile.reducedMotion || profile.autoPauseAnimations) {
    rules.push(`
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
`);
  }

  // Focus indicator
  if (profile.focusIndicator !== "default") {
    const focusStyles = {
      thick: "outline: 4px solid var(--color-focus, #0066cc) !important; outline-offset: 2px !important;",
      "high-contrast": "outline: 4px solid #ffff00 !important; outline-offset: 2px !important; box-shadow: 0 0 0 6px #000 !important;",
    };
    rules.push(`:focus-visible { ${focusStyles[profile.focusIndicator as keyof typeof focusStyles]} }`);
  }

  // Large targets
  if (profile.largeTargets) {
    rules.push(`
button, [role="button"], a, input, select, textarea, [tabindex="0"] {
  min-height: 48px !important;
  min-width: 48px !important;
  padding: 12px 16px !important;
}
`);
  }

  // Dyslexia font
  if (profile.dyslexiaFont) {
    rules.push(`
@font-face {
  font-family: 'OpenDyslexic';
  src: url('/fonts/OpenDyslexic-Regular.woff2') format('woff2');
}
body { font-family: 'OpenDyslexic', sans-serif !important; }
`);
  }

  // Reading guide
  if (profile.readingGuide) {
    rules.push(`
.reading-guide {
  position: fixed;
  top: 0; left: 0; right: 0;
  height: 2.5em;
  background: rgba(255, 255, 0, 0.15);
  pointer-events: none;
  z-index: 9999;
  transition: top 0.1s ease;
}
`);
  }

  // Simplified UI
  if (profile.simplifiedUI || profile.reducedClutter) {
    rules.push(`
/* Hide decorative elements */
[aria-hidden="true"], .decorative, .ad-banner, .promo-banner { display: none !important; }
/* Simplify layouts */
.card, .profile-card { box-shadow: none !important; border: 1px solid var(--color-border) !important; }
`);
  }

  // Custom CSS
  if (profile.customCSS) {
    rules.push(`\n/* Custom User CSS */\n${profile.customCSS}`);
  }

  return rules.join("\n");
}

// Register routes
export function registerAccessibilityEngineRoutes(app: any): void {
  // Profile
  app.get("/api/accessibility/profile", handleGetAccessibilityProfile);
  app.patch("/api/accessibility/profile", handleUpdateAccessibilityProfile);

  // Audits
  app.post("/api/accessibility/audit", handleRunAccessibilityAudit);
  app.get("/api/accessibility/audits", handleGetAccessibilityAudits);

  // Voice Commands
  app.get("/api/accessibility/voice-commands", handleGetVoiceCommands);
  app.post("/api/accessibility/voice-commands/execute", handleExecuteVoiceCommand);

  // Metrics
  app.post("/api/accessibility/metrics", handleRecordAccessibilityMetrics);
  app.get("/api/accessibility/metrics", handleGetAccessibilityMetrics);

  // CSS Generation
  app.get("/api/accessibility/css", handleGenerateAccessibilityCSS);

  // WCAG Rules Reference
  app.get("/api/accessibility/wcag-rules", (c: Ctx) => json(c, { rules: WCAG_RULES }));
}

export type { AccessibilityProfile, AccessibilityAudit, AccessibilityIssue, VoiceCommand, AccessibilityMetrics };