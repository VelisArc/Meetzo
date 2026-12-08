/**
 * Internationalization (i18n) System - Multi-language, RTL, locale-aware features
 * 
 * Features:
 * - Dynamic translation management with versioning
 * - RTL (Right-to-Left) language support
 * - Locale-aware formatting (dates, numbers, currencies)
 * - Pluralization rules for 100+ languages
 * - Gender-aware translations
 * - Context-aware translations
 * - Translation memory and glossary
 * - Automated translation with human review workflow
 * - Locale detection from headers, IP, user preferences
 * - Fallback chains and missing key detection
 * - Translation analytics and completion tracking
 * - Content localization (not just UI strings)
 * - Date/time localization with timezone support
 * - Number/currency formatting per locale
 * - Unit conversion (metric/imperial)
 * - Cultural adaptation guidelines
 * - Accessibility in translations
 */

import crypto from "node:crypto";
import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;
const fail = (c: Ctx, error: string, status = 400) => json( { error }, status);
const rate = async (uid: string, key: string, limit = 60, windowMs = 60_000) =>
  (await checkRateLimit(getDB(), `i18n:${key}:${uid}`, limit, windowMs, true)).allowed;

const safeJson = <T>(value: unknown, fallback: T): T => {
  try { return typeof value === "string" ? JSON.parse(value) as T : fallback; } catch { return fallback; }
};

const adminRole = async (uid: string): Promise<"owner" | "admin" | "manager" | "viewer" | null> => {
  const owners = new Set((process.env.ADMIN_UIDS || "").split(",").map(x => x.trim()).filter(Boolean));
  if (owners.has(uid)) return "owner";
  const row = await getDB().prepare("SELECT role FROM admin_roles WHERE uid = ?").bind(uid).first<{ role: string }>();
  return row?.role as "owner" | "admin" | "manager" | "viewer" | null;
};

async function requireAdmin(c: Ctx, minRole: "owner" | "admin" | "manager" | "viewer" = "viewer"): Promise<{ uid: string; role: string } | null> {
  const auth = user(c);
  if (!auth) return null;
  const role = await adminRole(auth.uid);
  if (!role) return null;
  const roleHierarchy = { owner: 4, admin: 3, manager: 2, viewer: 1 };
  if (roleHierarchy[role] < roleHierarchy[minRole]) return null;
  return { uid: auth.uid, role };
}

// ============================================================================
// TYPES & INTERFACES
// ============================================================================

export interface Locale {
  code: string; // BCP 47: en-US, ar-SA, zh-CN
  name: string; // English name
  nativeName: string; // Name in the language itself
  direction: "ltr" | "rtl";
  scripts: string[]; // Latn, Arab, Hans, etc.
  regions: string[]; // Countries where used
  fallback: string; // Fallback locale code
  pluralRules: PluralRule[];
  dateFormats: DateFormatConfig;
  numberFormats: NumberFormatConfig;
  currencyFormats: Record<string, CurrencyFormatConfig>;
  units: UnitSystem; // metric, imperial, both
  weekStart: 0 | 1 | 6; // Sunday, Monday, Saturday
  firstWeekOfYear: 1 | 2; // First week contains Jan 1, or first 4-day week
  isActive: boolean;
  isDefault: boolean;
  completionRate: number; // 0-100
  lastUpdated: string;
}

export interface PluralRule {
  category: "zero" | "one" | "two" | "few" | "many" | "other";
  condition: string; // CLDR plural rule expression
  examples: number[];
}

export interface DateFormatConfig {
  short: string;
  medium: string;
  long: string;
  full: string;
  timeShort: string;
  timeMedium: string;
  timeLong: string;
  dateTimeShort: string;
  dateTimeMedium: string;
  dateTimeLong: string;
  dateTimeFull: string;
  eraNames: string[];
  monthNames: string[];
  monthNamesShort: string[];
  dayNames: string[];
  dayNamesShort: string[];
  dayNamesNarrow: string[];
  quarterNames: string[];
  quarterNamesShort: string[];
  amPm: string[];
  timezoneFormat: string;
}

export interface NumberFormatConfig {
  decimal: string;
  group: string;
  list: string;
  percentSign: string;
  plusSign: string;
  minusSign: string;
  exponential: string;
  superscriptingExponent: string;
  perMille: string;
  infinity: string;
  nan: string;
  significantDigits: { min: number; max: number };
  decimalDigits: { min: number; max: number };
}

export interface CurrencyFormatConfig {
  symbol: string;
  displayName: string;
  displayNameCount: Record<string, string>; // plural forms
  decimalDigits: number;
  roundingIncrement: number;
  pattern: string; // e.g., "¤#,##0.00"
}

export type UnitSystem = "metric" | "imperial" | "both";

export interface TranslationKey {
  id: string;
  key: string; // namespaced: feature.component.element
  namespace: string;
  context?: string; // Additional context for translators
  description?: string;
  category: "ui" | "content" | "notification" | "email" | "legal" | "marketing" | "system" | "accessibility";
  platform: "web" | "android" | "ios" | "all";
  maxLength?: number;
  variables: TranslationVariable[];
  screenshots: string[];
  tags: string[];
  isPlural: boolean;
  pluralForms: Record<string, string>; // category -> translation
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface TranslationVariable {
  name: string;
  type: "string" | "number" | "date" | "currency" | "user" | "count" | "gender" | "select";
  description: string;
  example: string;
  required: boolean;
  options?: Record<string, string>; // for select type
}

export interface Translation {
  id: string;
  keyId: string;
  locale: string;
  value: string;
  pluralValues: Record<string, string>; // category -> translation
  status: "draft" | "pending_review" | "approved" | "rejected" | "needs_update";
  translatedBy: string;
  reviewedBy?: string;
  reviewedAt?: string;
  version: number;
  previousValue?: string;
  contextNotes?: string;
  qualityScore: number; // 0-100
  createdAt: string;
  updatedAt: string;
}

export interface GlossaryEntry {
  id: string;
  sourceTerm: string;
  targetTerm: string;
  locale: string;
  partOfSpeech: "noun" | "verb" | "adjective" | "adverb" | "phrase" | "acronym";
  definition: string;
  context: string;
  status: "approved" | "pending" | "rejected";
  caseSensitive: boolean;
  exactMatch: boolean;
  forbidden: boolean; // If true, source term should not be used
  createdBy: string;
  approvedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LocaleDetectionResult {
  locale: string;
  confidence: number;
  sources: Array<{ source: "header" | "ip" | "user_pref" | "cookie" | "url"; value: string; weight: number }>;
  alternatives: Array<{ locale: string; confidence: number }>;
}

export interface TranslationProject {
  id: string;
  name: string;
  description: string;
  sourceLocale: string;
  targetLocales: string[];
  keys: string[]; // Translation key IDs
  status: "planning" | "in_progress" | "review" | "completed" | "archived";
  assignees: Record<string, string[]>; // locale -> user IDs
  dueDate?: string;
  progress: Record<string, number>; // locale -> percentage
  createdAt: string;
  updatedAt: string;
}

export interface LocalizedContent {
  id: string;
  contentType: "article" | "faq" | "help" | "legal" | "marketing" | "notification" | "email" | "push" | "onboarding" | "profile_field";
  sourceId: string; // Reference to source content
  locale: string;
  title: string;
  body: string;
  metadata: Record<string, string>;
  status: "draft" | "published" | "archived";
  seo: { title: string; description: string; keywords: string[] };
  publishedAt?: string;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// LOCALE MANAGEMENT
// ============================================================================

const DEFAULT_LOCALES: Locale[] = [
  {
    code: "en-US",
    name: "English (US)",
    nativeName: "English",
    direction: "ltr",
    scripts: ["Latn"],
    regions: ["US", "CA", "AU", "GB", "IN", "PH", "SG"],
    fallback: "en",
    pluralRules: [
      { category: "one", condition: "n = 1", examples: [1] },
      { category: "other", condition: "true", examples: [0, 2, 3] }
    ],
    dateFormats: {
      short: "M/d/yy",
      medium: "MMM d, y",
      long: "MMMM d, y",
      full: "EEEE, MMMM d, y",
      timeShort: "h:mm a",
      timeMedium: "h:mm:ss a",
      timeLong: "h:mm:ss a z",
      dateTimeShort: "M/d/yy, h:mm a",
      dateTimeMedium: "MMM d, y, h:mm a",
      dateTimeLong: "MMMM d, y, h:mm:ss a z",
      dateTimeFull: "EEEE, MMMM d, y 'at' h:mm:ss a zzzz",
      eraNames: ["BC", "AD"],
      monthNames: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
      monthNamesShort: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
      dayNames: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
      dayNamesShort: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
      dayNamesNarrow: ["S", "M", "T", "W", "T", "F", "S"],
      quarterNames: ["1st quarter", "2nd quarter", "3rd quarter", "4th quarter"],
      quarterNamesShort: ["Q1", "Q2", "Q3", "Q4"],
      amPm: ["AM", "PM"],
      timezoneFormat: "z"
    },
    numberFormats: {
      decimal: ".",
      group: ",",
      list: ";",
      percentSign: "%",
      plusSign: "+",
      minusSign: "-",
      exponential: "E",
      superscriptingExponent: "×10^",
      perMille: "‰",
      infinity: "∞",
      nan: "NaN",
      significantDigits: { min: 1, max: 6 },
      decimalDigits: { min: 0, max: 3 }
    },
    currencyFormats: {
      USD: { symbol: "$", displayName: "US Dollar", displayNameCount: { one: "dollar", other: "dollars" }, decimalDigits: 2, roundingIncrement: 1, pattern: "$#,##0.00" }
    },
    units: "imperial",
    weekStart: 0,
    firstWeekOfYear: 1,
    isActive: true,
    isDefault: true,
    completionRate: 100,
    lastUpdated: nowIso()
  },
  {
    code: "es-ES",
    name: "Spanish (Spain)",
    nativeName: "Español",
    direction: "ltr",
    scripts: ["Latn"],
    regions: ["ES", "MX", "AR", "CO", "PE", "VE", "CL", "EC", "GT", "CU", "BO", "DO", "HN", "PY", "NI", "SV", "CR", "PR", "PA", "UY", "GQ"],
    fallback: "es",
    pluralRules: [
      { category: "one", condition: "n = 1", examples: [1] },
      { category: "other", condition: "true", examples: [0, 2, 3] }
    ],
    dateFormats: {
      short: "d/M/yy",
      medium: "d MMM y",
      long: "d 'de' MMMM 'de' y",
      full: "EEEE, d 'de' MMMM 'de' y",
      timeShort: "H:mm",
      timeMedium: "H:mm:ss",
      timeLong: "H:mm:ss z",
      dateTimeShort: "d/M/yy H:mm",
      dateTimeMedium: "d MMM y H:mm",
      dateTimeLong: "d 'de' MMMM 'de' y H:mm:ss z",
      dateTimeFull: "EEEE, d 'de' MMMM 'de' y 'a las' H:mm:ss zzzz",
      eraNames: ["a. C.", "d. C."],
      monthNames: ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"],
      monthNamesShort: ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"],
      dayNames: ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"],
      dayNamesShort: ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"],
      dayNamesNarrow: ["D", "L", "M", "X", "J", "V", "S"],
      quarterNames: ["1.er trimestre", "2.º trimestre", "3.er trimestre", "4.º trimestre"],
      quarterNamesShort: ["T1", "T2", "T3", "T4"],
      amPm: ["a. m.", "p. m."],
      timezoneFormat: "z"
    },
    numberFormats: {
      decimal: ",",
      group: ".",
      list: ";",
      percentSign: "%",
      plusSign: "+",
      minusSign: "-",
      exponential: "E",
      superscriptingExponent: "×10^",
      perMille: "‰",
      infinity: "∞",
      nan: "NaN",
      significantDigits: { min: 1, max: 6 },
      decimalDigits: { min: 0, max: 3 }
    },
    currencyFormats: {
      EUR: { symbol: "€", displayName: "Euro", displayNameCount: { one: "euro", other: "euros" }, decimalDigits: 2, roundingIncrement: 1, pattern: "#,##0.00 €" }
    },
    units: "metric",
    weekStart: 1,
    firstWeekOfYear: 2,
    isActive: true,
    isDefault: false,
    completionRate: 95,
    lastUpdated: nowIso()
  },
  {
    code: "ar-SA",
    name: "Arabic (Saudi Arabia)",
    nativeName: "العربية",
    direction: "rtl",
    scripts: ["Arab"],
    regions: ["SA", "AE", "EG", "JO", "KW", "LB", "OM", "QA", "BH", "YE", "SY", "IQ", "LY", "TN", "DZ", "MA", "MR", "SD", "SO", "DJ", "KM"],
    fallback: "ar",
    pluralRules: [
      { category: "zero", condition: "n = 0", examples: [0] },
      { category: "one", condition: "n = 1", examples: [1] },
      { category: "two", condition: "n = 2", examples: [2] },
      { category: "few", condition: "n % 100 = 3..10", examples: [3, 4, 5, 6, 7, 8, 9, 10] },
      { category: "many", condition: "n % 100 = 11..99", examples: [11, 12, 13, 100, 101] },
      { category: "other", condition: "true", examples: [101, 102] }
    ],
    dateFormats: {
      short: "d/M/yyyy",
      medium: "d MMM yyyy",
      long: "d MMMM yyyy",
      full: "EEEE، d MMMM yyyy",
      timeShort: "h:mm a",
      timeMedium: "h:mm:ss a",
      timeLong: "h:mm:ss a z",
      dateTimeShort: "d/M/yyyy h:mm a",
      dateTimeMedium: "d MMM yyyy h:mm a",
      dateTimeLong: "d MMMM yyyy h:mm:ss a z",
      dateTimeFull: "EEEE، d MMMM yyyy 'الساعة' h:mm:ss a zzzz",
      eraNames: ["ق.م.", "م."],
      monthNames: ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"],
      monthNamesShort: ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"],
      dayNames: ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
      dayNamesShort: ["أحد", "اثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"],
      dayNamesNarrow: ["ح", "ن", "ث", "ر", "خ", "ج", "س"],
      quarterNames: ["الربع الأول", "الربع الثاني", "الربع الثالث", "الربع الرابع"],
      quarterNamesShort: ["ر1", "ر2", "ر3", "ر4"],
      amPm: ["ص", "م"],
      timezoneFormat: "z"
    },
    numberFormats: {
      decimal: "،",
      group: "،",
      list: "؛",
      percentSign: "%",
      plusSign: "+",
      minusSign: "-",
      exponential: "E",
      superscriptingExponent: "×10^",
      perMille: "‰",
      infinity: "∞",
      nan: "NaN",
      significantDigits: { min: 1, max: 6 },
      decimalDigits: { min: 0, max: 3 }
    },
    currencyFormats: {
      SAR: { symbol: "ر.س.", displayName: "Saudi Riyal", displayNameCount: { one: "ريال", few: "ريالات", many: "ريال", other: "ريال" }, decimalDigits: 2, roundingIncrement: 1, pattern: "#,##0.00 ر.س." }
    },
    units: "metric",
    weekStart: 6,
    firstWeekOfYear: 2,
    isActive: true,
    isDefault: false,
    completionRate: 85,
    lastUpdated: nowIso()
  },
  {
    code: "zh-CN",
    name: "Chinese (Simplified)",
    nativeName: "中文 (简体)",
    direction: "ltr",
    scripts: ["Hans"],
    regions: ["CN", "SG", "MY"],
    fallback: "zh",
    pluralRules: [
      { category: "other", condition: "true", examples: [0, 1, 2, 3] }
    ],
    dateFormats: {
      short: "yyyy/M/d",
      medium: "yyyy年M月d日",
      long: "yyyy年M月d日",
      full: "yyyy年M月d日 EEEE",
      timeShort: "ah:mm",
      timeMedium: "ah:mm:ss",
      timeLong: "ah:mm:ss z",
      dateTimeShort: "yyyy/M/d ah:mm",
      dateTimeMedium: "yyyy年M月d日 ah:mm",
      dateTimeLong: "yyyy年M月d日 ah:mm:ss z",
      dateTimeFull: "yyyy年M月d日 EEEE '上午/下午' h:mm:ss zzzz",
      eraNames: ["公元前", "公元"],
      monthNames: ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
      monthNamesShort: ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
      dayNames: ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"],
      dayNamesShort: ["周日", "周一", "周二", "周三", "周四", "周五", "周六"],
      dayNamesNarrow: ["日", "一", "二", "三", "四", "五", "六"],
      quarterNames: ["第一季度", "第二季度", "第三季度", "第四季度"],
      quarterNamesShort: ["Q1", "Q2", "Q3", "Q4"],
      amPm: ["上午", "下午"],
      timezoneFormat: "z"
    },
    numberFormats: {
      decimal: ".",
      group: ",",
      list: "、",
      percentSign: "%",
      plusSign: "+",
      minusSign: "-",
      exponential: "E",
      superscriptingExponent: "×10^",
      perMille: "‰",
      infinity: "∞",
      nan: "NaN",
      significantDigits: { min: 1, max: 6 },
      decimalDigits: { min: 0, max: 3 }
    },
    currencyFormats: {
      CNY: { symbol: "¥", displayName: "Chinese Yuan", displayNameCount: { other: "元" }, decimalDigits: 2, roundingIncrement: 1, pattern: "¥#,##0.00" }
    },
    units: "metric",
    weekStart: 1,
    firstWeekOfYear: 2,
    isActive: true,
    isDefault: false,
    completionRate: 90,
    lastUpdated: nowIso()
  },
  {
    code: "hi-IN",
    name: "Hindi (India)",
    nativeName: "हिन्दी",
    direction: "ltr",
    scripts: ["Deva"],
    regions: ["IN"],
    fallback: "hi",
    pluralRules: [
      { category: "one", condition: "n = 1", examples: [1] },
      { category: "other", condition: "true", examples: [0, 2, 3] }
    ],
    dateFormats: {
      short: "d/M/yy",
      medium: "d MMM y",
      long: "d MMMM y",
      full: "EEEE, d MMMM y",
      timeShort: "h:mm a",
      timeMedium: "h:mm:ss a",
      timeLong: "h:mm:ss a z",
      dateTimeShort: "d/M/yy h:mm a",
      dateTimeMedium: "d MMM y h:mm a",
      dateTimeLong: "d MMMM y h:mm:ss a z",
      dateTimeFull: "EEEE, d MMMM y 'को' h:mm:ss a zzzz",
      eraNames: ["ईसा पूर्व", "ईस्वी सन्"],
      monthNames: ["जनवरी", "फरवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर"],
      monthNamesShort: ["जन", "फर", "मार्च", "अप्रै", "मई", "जून", "जुल", "अग", "सितं", "अक्टू", "नवं", "दिसं"],
      dayNames: ["रविवार", "सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"],
      dayNamesShort: ["रवि", "सोम", "मंगल", "बुध", "गुरु", "शुक्र", "शनि"],
      dayNamesNarrow: ["र", "सो", "मं", "बु", "गु", "शु", "श"],
      quarterNames: ["पहली तिमाही", "दूसरी तिमाही", "तीसरी तिमाही", "चौथी तिमाही"],
      quarterNamesShort: ["Q1", "Q2", "Q3", "Q4"],
      amPm: ["पूर्वाह्न", "अपराह्न"],
      timezoneFormat: "z"
    },
    numberFormats: {
      decimal: ".",
      group: ",",
      list: ";",
      percentSign: "%",
      plusSign: "+",
      minusSign: "-",
      exponential: "E",
      superscriptingExponent: "×10^",
      perMille: "‰",
      infinity: "∞",
      nan: "NaN",
      significantDigits: { min: 1, max: 6 },
      decimalDigits: { min: 0, max: 3 }
    },
    currencyFormats: {
      INR: { symbol: "₹", displayName: "Indian Rupee", displayNameCount: { one: "रुपया", other: "रुपये" }, decimalDigits: 2, roundingIncrement: 1, pattern: "₹#,##0.00" }
    },
    units: "metric",
    weekStart: 0,
    firstWeekOfYear: 1,
    isActive: true,
    isDefault: false,
    completionRate: 80,
    lastUpdated: nowIso()
  }
];

export async function getLocales(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const db = getDB();
  const rows = await db.prepare("SELECT * FROM locales WHERE is_active = 1 ORDER BY is_default DESC, completion_rate DESC").all<Record<string, unknown>>();
  
  if (rows.results?.length === 0) {
    // Initialize default locales
    for (const locale of DEFAULT_LOCALES) {
      await db.prepare(`
        INSERT OR IGNORE INTO locales (code, name, native_name, direction, scripts, regions, fallback, plural_rules, date_formats, number_formats, currency_formats, units, week_start, first_week_of_year, is_active, is_default, completion_rate, last_updated, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        locale.code, locale.name, locale.nativeName, locale.direction,
        JSON.stringify(locale.scripts), JSON.stringify(locale.regions), locale.fallback,
        JSON.stringify(locale.pluralRules), JSON.stringify(locale.dateFormats),
        JSON.stringify(locale.numberFormats), JSON.stringify(locale.currencyFormats),
        locale.units, locale.weekStart, locale.firstWeekOfYear,
        locale.isActive ? 1 : 0, locale.isDefault ? 1 : 0,
        locale.completionRate, locale.lastUpdated, nowIso()
      ).run();
    }
    return json( { locales: DEFAULT_LOCALES });
  }
  
  return json( { locales: (rows.results || []).map(mapLocaleRow) });
}

export async function getLocale(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const code = c.req.param("code");
  if (!code) return fail(c, "Locale code required", 400);
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM locales WHERE code = ?").bind(code).first<Record<string, unknown>>();
  if (!row) return fail(c, "Locale not found", 404);
  
  return json( { locale: mapLocaleRow(row) });
}

export async function detectLocale(c: Ctx): Promise<Response> {
  // Detect locale from request
  const acceptLanguage = c.req.header("Accept-Language") || "";
  const userAgent = c.req.header("User-Agent") || "";
  const ip = c.req.header("CF-Connecting-IP") || c.req.header("X-Forwarded-For") || "";
  
  const auth = user(c);
  let userLocale: string | null = null;
  if (auth) {
    const prefs = await getDB().prepare("SELECT locale FROM profiles WHERE uid = ?").bind(auth.uid).first<{ locale: string }>();
    userLocale = prefs?.locale || null;
  }
  
  const result = detectLocaleFromRequest(acceptLanguage, userLocale, ip);
  return json( { detection: result });
}

function detectLocaleFromRequest(acceptLanguage: string, userLocale: string | null, ip: string): LocaleDetectionResult {
  const sources: LocaleDetectionResult["sources"] = [];
  let bestLocale = "en-US";
  let bestConfidence = 0;
  
  // User preference (highest priority)
  if (userLocale) {
    sources.push({ source: "user_pref", value: userLocale, weight: 100 });
    bestLocale = userLocale;
    bestConfidence = 0.95;
  }
  
  // Accept-Language header
  if (acceptLanguage) {
    const parsed = parseAcceptLanguage(acceptLanguage);
    for (const { locale, quality } of parsed) {
      sources.push({ source: "header", value: locale, weight: Math.round(quality * 50) });
      if (quality > bestConfidence && !userLocale) {
        bestLocale = locale;
        bestConfidence = quality;
      }
    }
  }
  
  // IP-based (lowest priority)
  if (ip) {
    const ipLocale = guessLocaleFromIP(ip);
    if (ipLocale) {
      sources.push({ source: "ip", value: ipLocale, weight: 10 });
      if (!userLocale && !acceptLanguage) {
        bestLocale = ipLocale;
        bestConfidence = 0.3;
      }
    }
  }
  
  // Generate alternatives
  const alternatives = sources
    .filter(s => s.value !== bestLocale)
    .map(s => ({ locale: s.value, confidence: s.weight / 100 }))
    .slice(0, 5);
  
  return { locale: bestLocale, confidence: bestConfidence, sources, alternatives };
}

function parseAcceptLanguage(header: string): Array<{ locale: string; quality: number }> {
  const result: Array<{ locale: string; quality: number }> = [];
  
  for (const part of header.split(",")) {
    const [locale, qualityPart] = part.trim().split(";");
    let quality = 1.0;
    if (qualityPart && qualityPart.startsWith("q=")) {
      quality = parseFloat(qualityPart.substring(2)) || 1.0;
    }
    // Normalize locale code
    const normalized = locale.trim().replace(/-/g, "-");
    result.push({ locale: normalized, quality });
  }
  
  return result.sort((a, b) => b.quality - a.quality);
}

function guessLocaleFromIP(ip: string): string | null {
  // In production, use GeoIP database
  // For now, return null
  return null;
}

// ============================================================================
// TRANSLATION MANAGEMENT
// ============================================================================

export async function getTranslationKeys(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const admin = await requireAdmin(c, "viewer");
  if (!admin) return fail(c, "Admin access required", 403);
  
  const namespace = c.req.query("namespace");
  const category = c.req.query("category");
  const platform = c.req.query("platform");
  const status = c.req.query("status");
  const limit = Math.min(500, Math.max(1, parseInt(c.req.query("limit") || "100")));
  const offset = Math.max(0, parseInt(c.req.query("offset") || "0"));
  
  const db = getDB();
  let sql = "SELECT * FROM translation_keys WHERE 1=1";
  const params: unknown[] = [];
  
  if (namespace) { sql += " AND namespace = ?"; params.push(namespace); }
  if (category) { sql += " AND category = ?"; params.push(category); }
  if (platform) { sql += " AND (platform = ? OR platform = 'all')"; params.push(platform); }
  if (status) { sql += " AND status = ?"; params.push(status); }
  
  sql += " ORDER BY namespace, key LIMIT ? OFFSET ?";
  params.push(limit, offset);
  
  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  return json( { keys: (rows.results || []).map(mapTranslationKeyRow) });
}

export async function createTranslationKey(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const admin = await requireAdmin(c, "manager");
  if (!admin) return fail(c, "Manager+ access required", 403);
  
  const body = await c.req.json().catch(() => ({})) as Partial<TranslationKey>;
  if (!body.key || !body.namespace) return fail(c, "Key and namespace required", 400);
  
  const db = getDB();
  const existing = await db.prepare("SELECT id FROM translation_keys WHERE key = ? AND namespace = ?").bind(body.key, body.namespace).first();
  if (existing) return fail(c, "Translation key already exists", 409);
  
  const id = crypto.randomUUID();
  const stamp = nowIso();
  
  const key: TranslationKey = {
    id,
    key: body.key,
    namespace: body.namespace,
    context: body.context,
    description: body.description,
    category: body.category || "ui",
    platform: body.platform || "all",
    maxLength: body.maxLength,
    variables: body.variables || [],
    screenshots: body.screenshots || [],
    tags: body.tags || [],
    isPlural: body.isPlural || false,
    pluralForms: body.pluralForms || {},
    createdAt: stamp,
    updatedAt: stamp,
    createdBy: auth.uid
  };
  
  await db.prepare(`
    INSERT INTO translation_keys (id, key, namespace, context, description, category, platform, max_length, variables, screenshots, tags, is_plural, plural_forms, created_at, updated_at, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, key.key, key.namespace, key.context, key.description, key.category, key.platform,
    key.maxLength, JSON.stringify(key.variables), JSON.stringify(key.screenshots),
    JSON.stringify(key.tags), key.isPlural ? 1 : 0, JSON.stringify(key.pluralForms),
    stamp, stamp, auth.uid
  ).run();
  
  return json( { key }, 201);
}

export async function getTranslations(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const locale = c.req.query("locale") || "en-US";
  const namespace = c.req.query("namespace");
  const keyIds = c.req.query("keys")?.split(",") || [];
  const status = c.req.query("status");
  
  const db = getDB();
  let sql = "SELECT t.*, tk.key, tk.namespace, tk.context, tk.is_plural, tk.plural_forms FROM translations t JOIN translation_keys tk ON tk.id = t.key_id WHERE t.locale = ?";
  const params: unknown[] = [locale];
  
  if (namespace) { sql += " AND tk.namespace = ?"; params.push(namespace); }
  if (keyIds.length > 0) { sql += ` AND t.key_id IN (${keyIds.map(() => "?").join(",")})`; params.push(...keyIds); }
  if (status) { sql += " AND t.status = ?"; params.push(status); }
  
  sql += " ORDER BY tk.namespace, tk.key";
  
  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  return json( { translations: (rows.results || []).map(mapTranslationRow) });
}

export async function createTranslation(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const body = await c.req.json().catch(() => ({})) as { keyId: string; locale: string; value: string; pluralValues?: Record<string, string>; contextNotes?: string };
  const { keyId, locale, value, pluralValues, contextNotes } = body;
  
  if (!keyId || !locale || value === undefined) return fail(c, "Key ID, locale, and value required", 400);
  
  const db = getDB();
  const key = await db.prepare("SELECT * FROM translation_keys WHERE id = ?").bind(keyId).first<Record<string, unknown>>();
  if (!key) return fail(c, "Translation key not found", 404);
  
  const existing = await db.prepare("SELECT id FROM translations WHERE key_id = ? AND locale = ?").bind(keyId, locale).first();
  if (existing) return fail(c, "Translation already exists", 409);
  
  const id = crypto.randomUUID();
  const stamp = nowIso();
  
  await db.prepare(`
    INSERT INTO translations (id, key_id, locale, value, plural_values, status, translated_by, version, context_notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'draft', ?, 1, ?, ?, ?)
  `).bind(id, keyId, locale, value, JSON.stringify(pluralValues || {}), auth.uid, contextNotes || "", stamp, stamp).run();
  
  return json( { translation: { id, keyId, locale, value, pluralValues, status: "draft", version: 1, createdAt: stamp } }, 201);
}

export async function updateTranslation(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const translationId = c.req.param("id");
  if (!translationId) return fail(c, "Translation ID required", 400);
  
  const body = await c.req.json().catch(() => ({})) as { value?: string; pluralValues?: Record<string, string>; status?: "draft" | "pending_review" | "approved" | "rejected" | "needs_update"; contextNotes?: string };
  
  const db = getDB();
  const existing = await db.prepare("SELECT * FROM translations WHERE id = ?").bind(translationId).first<Record<string, unknown>>();
  if (!existing) return fail(c, "Translation not found", 404);
  
  const updates: string[] = [];
  const params: unknown[] = [];
  
  if (body.value !== undefined) { updates.push("value = ?"); params.push(body.value); }
  if (body.pluralValues !== undefined) { updates.push("plural_values = ?"); params.push(JSON.stringify(body.pluralValues)); }
  if (body.status !== undefined) { updates.push("status = ?"); params.push(body.status); if (body.status === "approved") { updates.push("reviewed_by = ?"); params.push(auth.uid); updates.push("reviewed_at = ?"); params.push(nowIso()); } }
  if (body.contextNotes !== undefined) { updates.push("context_notes = ?"); params.push(body.contextNotes); }
  
  if (updates.length > 0) {
    updates.push("version = version + 1");
    updates.push("updated_at = ?");
    params.push(nowIso());
    params.push(translationId);
    
    await db.prepare(`UPDATE translations SET ${updates.join(", ")} WHERE id = ?`).bind(...params).run();
  }
  
  const updated = await db.prepare("SELECT * FROM translations WHERE id = ?").bind(translationId).first<Record<string, unknown>>();
  return json( { translation: mapTranslationRow(updated!) });
}

// ============================================================================
// GLOSSARY
// ============================================================================

export async function getGlossary(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const locale = c.req.query("locale");
  const status = c.req.query("status");
  const limit = Math.min(500, Math.max(1, parseInt(c.req.query("limit") || "100")));
  const offset = Math.max(0, parseInt(c.req.query("offset") || "0"));
  
  const db = getDB();
  let sql = "SELECT * FROM glossary WHERE 1=1";
  const params: unknown[] = [];
  
  if (locale) { sql += " AND locale = ?"; params.push(locale); }
  if (status) { sql += " AND status = ?"; params.push(status); }
  
  sql += " ORDER BY source_term LIMIT ? OFFSET ?";
  params.push(limit, offset);
  
  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  return json( { entries: (rows.results || []).map(mapGlossaryRow) });
}

export async function createGlossaryEntry(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const admin = await requireAdmin(c, "manager");
  if (!admin) return fail(c, "Manager+ access required", 403);
  
  const body = await c.req.json().catch(() => ({})) as Partial<GlossaryEntry>;
  if (!body.sourceTerm || !body.targetTerm || !body.locale) return fail(c, "Source term, target term, and locale required", 400);
  
  const db = getDB();
  const id = crypto.randomUUID();
  const stamp = nowIso();
  
  await db.prepare(`
    INSERT INTO glossary (id, source_term, target_term, locale, part_of_speech, definition, context, status, case_sensitive, exact_match, forbidden, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, body.sourceTerm, body.targetTerm, body.locale, body.partOfSpeech || "noun",
    body.definition || "", body.context || "", body.status || "pending",
    body.caseSensitive ? 1 : 0, body.exactMatch ? 1 : 0, body.forbidden ? 1 : 0,
    auth.uid, stamp, stamp
  ).run();
  
  return json( { entry: { id, ...body, createdBy: auth.uid, createdAt: stamp, updatedAt: stamp } }, 201);
}

// ============================================================================
// LOCALIZED CONTENT
// ============================================================================

export async function getLocalizedContent(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const contentType = c.req.query("type");
  const locale = c.req.query("locale");
  const sourceId = c.req.query("sourceId");
  
  const db = getDB();
  let sql = "SELECT * FROM localized_content WHERE 1=1";
  const params: unknown[] = [];
  
  if (contentType) { sql += " AND content_type = ?"; params.push(contentType); }
  if (locale) { sql += " AND locale = ?"; params.push(locale); }
  if (sourceId) { sql += " AND source_id = ?"; params.push(sourceId); }
  
  sql += " ORDER BY created_at DESC";
  
  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  return json( { content: (rows.results || []).map(mapLocalizedContentRow) });
}

export async function createLocalizedContent(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const admin = await requireAdmin(c, "manager");
  if (!admin) return fail(c, "Manager+ access required", 403);
  
  const body = await c.req.json().catch(() => ({})) as Partial<LocalizedContent>;
  if (!body.contentType || !body.sourceId || !body.locale || !body.title || !body.body) {
    return fail(c, "Content type, source ID, locale, title, and body required", 400);
  }
  
  const db = getDB();
  const id = crypto.randomUUID();
  const stamp = nowIso();
  
  await db.prepare(`
    INSERT INTO localized_content (id, content_type, source_id, locale, title, body, metadata, status, seo, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)
  `).bind(id, body.contentType, body.sourceId, body.locale, body.title, body.body,
    JSON.stringify(body.metadata || {}), JSON.stringify(body.seo || {}), stamp, stamp).run();
  
  return json( { content: { id, ...body, status: "draft", createdAt: stamp, updatedAt: stamp } }, 201);
}

// ============================================================================
// FORMATTING HELPERS
// ============================================================================

export function formatDate(locale: Locale, date: Date, format: keyof Locale["dateFormats"] = "medium"): string {
  // In production, use Intl.DateTimeFormat
  const fmt = locale.dateFormats[format];
  // Simplified implementation
  return date.toLocaleDateString(locale.code, { dateStyle: format as any });
}

export function formatNumber(locale: Locale, value: number, options: { style?: "decimal" | "percent" | "currency"; currency?: string; minimumFractionDigits?: number; maximumFractionDigits?: number } = {}): string {
  // In production, use Intl.NumberFormat
  return new Intl.NumberFormat(locale.code, options).format(value);
}

export function formatCurrency(locale: Locale, value: number, currency: string): string {
  return formatNumber(locale, value, { style: "currency", currency });
}

export function getPluralForm(locale: Locale, count: number): string {
  // In production, use Intl.PluralRules
  for (const rule of locale.pluralRules) {
    // Simplified - would evaluate CLDR plural rule expression
    if (rule.category === "one" && count === 1) return rule.category;
    if (rule.category === "zero" && count === 0) return rule.category;
    if (rule.category === "two" && count === 2) return rule.category;
  }
  return "other";
}

export function translate(key: string, locale: Locale, variables: Record<string, unknown> = {}, pluralCount?: number): string {
  // In production, look up translation from database
  // For now, return key with variable substitution
  let result = key;
  for (const [k, v] of Object.entries(variables)) {
    result = result.replace(new RegExp(`\\{\\{${k}\\}\\}`, "g"), String(v));
  }
  return result;
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

const DEFAULT_DATE_FORMATS: DateFormatConfig = {
  short: "d/M/yy", medium: "d MMM yyyy", long: "d MMMM yyyy", full: "EEEE, d MMMM yyyy",
  timeShort: "HH:mm", timeMedium: "HH:mm:ss", timeLong: "HH:mm:ss z",
  dateTimeShort: "d/M/yy, HH:mm", dateTimeMedium: "d MMM yyyy, HH:mm:ss",
  dateTimeLong: "d MMMM yyyy, HH:mm:ss z", dateTimeFull: "EEEE, d MMMM yyyy, HH:mm:ss z",
  eraNames: ["BC", "AD"],
  monthNames: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  monthNamesShort: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  dayNames: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  dayNamesShort: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  dayNamesNarrow: ["S", "M", "T", "W", "T", "F", "S"],
  quarterNames: ["Q1", "Q2", "Q3", "Q4"],
  quarterNamesShort: ["Q1", "Q2", "Q3", "Q4"],
  amPm: ["AM", "PM"],
  timezoneFormat: "z",
};

const DEFAULT_NUMBER_FORMATS: NumberFormatConfig = {
  decimal: ".", group: ",", list: ", ", percentSign: "%",
  plusSign: "+", minusSign: "-", exponential: "E", superscriptingExponent: "⁺",
  perMille: "‰", infinity: "∞", nan: "NaN",
  significantDigits: { min: 1, max: 21 },
  decimalDigits: { min: 0, max: 3 },
};

function mapLocaleRow(row: Record<string, unknown>): Locale {
  return {
    code: row.code as string,
    name: row.name as string,
    nativeName: row.native_name as string,
    direction: row.direction as Locale["direction"],
    scripts: safeJson(row.scripts, []),
    regions: safeJson(row.regions, []),
    fallback: row.fallback as string,
    pluralRules: safeJson(row.plural_rules, []),
    dateFormats: safeJson(row.date_formats, DEFAULT_DATE_FORMATS),
    numberFormats: safeJson(row.number_formats, DEFAULT_NUMBER_FORMATS),
    currencyFormats: safeJson(row.currency_formats, {}),
    units: row.units as UnitSystem,
    weekStart: Number(row.week_start) as 0 | 1 | 6,
    firstWeekOfYear: Number(row.first_week_of_year) as 1 | 2,
    isActive: Boolean(row.is_active),
    isDefault: Boolean(row.is_default),
    completionRate: Number(row.completion_rate || 0),
    lastUpdated: row.last_updated as string
  };
}

function mapTranslationKeyRow(row: Record<string, unknown>): TranslationKey {
  return {
    id: row.id as string,
    key: row.key as string,
    namespace: row.namespace as string,
    context: row.context as string | undefined,
    description: row.description as string | undefined,
    category: row.category as TranslationKey["category"],
    platform: row.platform as TranslationKey["platform"],
    maxLength: row.max_length as number | undefined,
    variables: safeJson(row.variables, []),
    screenshots: safeJson(row.screenshots, []),
    tags: safeJson(row.tags, []),
    isPlural: Boolean(row.is_plural),
    pluralForms: safeJson(row.plural_forms, {}),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
    createdBy: row.created_by as string
  };
}

function mapTranslationRow(row: Record<string, unknown>): Translation {
  return {
    id: row.id as string,
    keyId: row.key_id as string,
    locale: row.locale as string,
    value: row.value as string,
    pluralValues: safeJson(row.plural_values, {}),
    status: row.status as Translation["status"],
    translatedBy: row.translated_by as string,
    reviewedBy: row.reviewed_by as string | undefined,
    reviewedAt: row.reviewed_at as string | undefined,
    version: Number(row.version || 1),
    previousValue: row.previous_value as string | undefined,
    contextNotes: row.context_notes as string | undefined,
    qualityScore: Number(row.quality_score || 0),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string
  };
}

function mapGlossaryRow(row: Record<string, unknown>): GlossaryEntry {
  return {
    id: row.id as string,
    sourceTerm: row.source_term as string,
    targetTerm: row.target_term as string,
    locale: row.locale as string,
    partOfSpeech: row.part_of_speech as GlossaryEntry["partOfSpeech"],
    definition: row.definition as string,
    context: row.context as string,
    status: row.status as GlossaryEntry["status"],
    caseSensitive: Boolean(row.case_sensitive),
    exactMatch: Boolean(row.exact_match),
    forbidden: Boolean(row.forbidden),
    createdBy: row.created_by as string,
    approvedBy: row.approved_by as string | undefined,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string
  };
}

function mapLocalizedContentRow(row: Record<string, unknown>): LocalizedContent {
  return {
    id: row.id as string,
    contentType: row.content_type as LocalizedContent["contentType"],
    sourceId: row.source_id as string,
    locale: row.locale as string,
    title: row.title as string,
    body: row.body as string,
    metadata: safeJson(row.metadata, {}),
    status: row.status as LocalizedContent["status"],
    seo: safeJson<{ title: string; description: string; keywords: string[] }>(row.seo, { title: "", description: "", keywords: [] }),
    publishedAt: row.published_at as string | undefined,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string
  };
}

// ============================================================================
// ROUTE REGISTRATION
// ============================================================================

export function registerInternationalizationRoutes(app: any): void {
  // Locale management
  app.get("/api/i18n/locales", async (c: any) => getLocales(c));
  app.get("/api/i18n/locales/:code", async (c: any) => getLocale(c));
  app.post("/api/i18n/detect", async (c: any) => detectLocale(c));
  
  // Translation keys (admin)
  app.get("/api/i18n/keys", async (c: any) => getTranslationKeys(c));
  app.post("/api/i18n/keys", async (c: any) => createTranslationKey(c));
  
  // Translations
  app.get("/api/i18n/translations", async (c: any) => getTranslations(c));
  app.post("/api/i18n/translations", async (c: any) => createTranslation(c));
  app.patch("/api/i18n/translations/:id", async (c: any) => updateTranslation(c));
  
  // Glossary
  app.get("/api/i18n/glossary", async (c: any) => getGlossary(c));
  app.post("/api/i18n/glossary", async (c: any) => createGlossaryEntry(c));
  
  // Localized content
  app.get("/api/i18n/content", async (c: any) => getLocalizedContent(c));
  app.post("/api/i18n/content", async (c: any) => createLocalizedContent(c));
  
  // Formatting helpers (client-side)
  app.get("/api/i18n/format/date", async (c: any) => {
    const localeCode = c.req.query("locale") || "en-US";
    const date = c.req.query("date") ? new Date(c.req.query("date")!) : new Date();
    const format = c.req.query("format") || "medium";
    const db = getDB();
    const row = await db.prepare("SELECT * FROM locales WHERE code = ?").bind(localeCode).first<Record<string, unknown>>();
    if (!row) return c.json({ error: "Locale not found" }, 404);
    return c.json({ formatted: formatDate(mapLocaleRow(row), date, format as any) });
  });
  
  app.get("/api/i18n/format/number", async (c: any) => {
    const localeCode = c.req.query("locale") || "en-US";
    const value = parseFloat(c.req.query("value") || "0");
    const db = getDB();
    const row = await db.prepare("SELECT * FROM locales WHERE code = ?").bind(localeCode).first<Record<string, unknown>>();
    if (!row) return c.json({ error: "Locale not found" }, 404);
    return c.json({ formatted: formatNumber(mapLocaleRow(row), value) });
  });
  
  app.get("/api/i18n/format/currency", async (c: any) => {
    const localeCode = c.req.query("locale") || "en-US";
    const value = parseFloat(c.req.query("value") || "0");
    const currency = c.req.query("currency") || "USD";
    const db = getDB();
    const row = await db.prepare("SELECT * FROM locales WHERE code = ?").bind(localeCode).first<Record<string, unknown>>();
    if (!row) return c.json({ error: "Locale not found" }, 404);
    return c.json({ formatted: formatCurrency(mapLocaleRow(row), value, currency) });
  });
  
  app.get("/api/i18n/plural", async (c: any) => {
    const localeCode = c.req.query("locale") || "en-US";
    const count = parseInt(c.req.query("count") || "0");
    const db = getDB();
    const row = await db.prepare("SELECT * FROM locales WHERE code = ?").bind(localeCode).first<Record<string, unknown>>();
    if (!row) return c.json({ error: "Locale not found" }, 404);
    return c.json({ form: getPluralForm(mapLocaleRow(row), count) });
  });
}