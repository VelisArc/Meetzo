// Meetzo Web - Advanced Internationalization & Localization Ecosystem
// Multi-language support, locale detection, translation management, and RTL support

// Local formatters and i18n types
export type SupportedLocale = "en" | "es" | "fr" | "de" | "it" | "pt" | "ru" | "zh" | "ja" | "ko" | "ar" | "hi" | "bn" | "ta" | "te" | "ml" | "kn" | "pa" | "gu" | "mr" | "th" | "vi" | "id" | "ms" | "tr" | "pl" | "uk" | "cs" | "hu" | "ro" | "bg" | "hr" | "sk" | "sl" | "lt" | "lv" | "et" | "fi" | "sv" | "da" | "no" | "el" | "he" | "fa" | "ur" | "bn" | "sw" | "zu" | "af";

export type TextDirection = "ltr" | "rtl";

export interface LocaleConfig {
  locale: SupportedLocale;
  direction: TextDirection;
  dateFormat: string;
  timeFormat: string;
  separator: {
    thousand: string;
    decimal: string;
  };
  currency: {
    symbol: string;
    position: "left" | "right";
    space: boolean;
  };
  numberFormat: string;
}

export interface TranslationBundle {
  [key: string]: string | number | boolean | object;
}

export interface TranslationKey {
  key: string;
  defaultValue: string;
  description?: string;
  context?: string;
  locale?: SupportedLocale;
}

export interface LocalizationStats {
  locales: number;
  keys: number;
  translatedKeys: Record<string, number>;
  completion: Record<string, number>; // percentage per locale
  lastUpdated: Record<string, string>;
}

export interface LocaleDetectionResult {
  locale: SupportedLocale;
  confidence: number;
  source: "browser" | "geolocation" | "ip" | "manual";
  fallbackUsed: boolean;
}

export interface DynamicTranslation {
  key: string;
  locale: SupportedLocale;
  value: string;
  context?: string;
  namespace?: string;
}

export interface TranslationJob {
  id: string;
  sourceLocale: SupportedLocale;
  targetLocale: SupportedLocale;
  keys: string[];
  status: "pending" | "in_progress" | "completed" | "failed";
  progress: number;
  startedAt: string;
  completedAt: string | null;
  error?: string;
}

export interface PluralRules {
  [key: string]: {
    one: string;
    other: string;
    few?: string;
    many?: string;
  };
}

export interface GenderedTranslation {
  [gender: string]: string;
}

export interface RichTextTranslation {
  text: string;
  variables?: Record<string, string>;
  links?: Array<{ text: string; url: string }>;
  mentions?: string[];
  highlights?: string[];
}

// Core locale configurations
export const LOCALE_CONFIGS: Record<SupportedLocale, LocaleConfig> = {
  en: {
    locale: "en",
    direction: "ltr",
    dateFormat: "MM/DD/YYYY",
    timeFormat: "h:mm A",
    separator: { thousand: ",", decimal: "." },
    currency: { symbol: "$", position: "left", space: false },
    numberFormat: "en-US",
  },
  es: {
    locale: "es",
    direction: "ltr",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "H:mm",
    separator: { thousand: ".", decimal: "," },
    currency: { symbol: "€", position: "left", space: false },
    numberFormat: "es-ES",
  },
  ar: {
    locale: "ar",
    direction: "rtl",
    dateFormat: "DD/MM/YYYY",
    timeFormat: "h:mm",
    separator: { thousand: ",", decimal: "." },
    currency: { symbol: "£", position: "right", space: true },
    numberFormat: "ar-SA",
  },
  // Additional locales would be configured here
} as unknown as Record<SupportedLocale, LocaleConfig>;

// Locale detection
export function detectLocale(): LocaleDetectionResult {
  // Browser locale detection
  const browserLocale = typeof navigator !== "undefined" ? navigator.language || navigator.languages?.[0] : null;
  
  if (browserLocale) {
    const locale = browserLocale.split("-")[0].toLowerCase() as SupportedLocale;
    if (locale in LOCALE_CONFIGS) {
      return {
        locale,
        confidence: 0.9,
        source: "browser",
        fallbackUsed: false,
      };
    }
  }
  
  // IP-based geolocation fallback
  return {
    locale: "en",
    confidence: 0.5,
    source: "browser",
    fallbackUsed: true,
  };
}

// Local formatters and client helpers
export function getTextDirection(locale: SupportedLocale): TextDirection {
  return LOCALE_CONFIGS[locale]?.direction || "ltr";
}

// Number formatting
export function formatNumber(value: number, locale: SupportedLocale): string {
  const config = LOCALE_CONFIGS[locale] || LOCALE_CONFIGS.en;
  return new Intl.NumberFormat(config.numberFormat).format(value);
}

// Currency formatting
export function formatCurrency(value: number, locale: SupportedLocale, currency?: string): string {
  const config = LOCALE_CONFIGS[locale] || LOCALE_CONFIGS.en;
  const curr = currency || config.currency.symbol;
  const formatted = new Intl.NumberFormat(config.numberFormat, {
    style: "currency",
    currency: curr.replace(/[^\p{Lu}]/gu, ""),
  }).format(value);
  return formatted;
}

// Date formatting
export function formatDate(date: Date, locale: SupportedLocale, options?: Intl.DateTimeFormatOptions): string {
  const config = LOCALE_CONFIGS[locale] || LOCALE_CONFIGS.en;
  return new Intl.DateTimeFormat(config.numberFormat, options).format(date);
}

export function formatRelativeTime(date: Date, locale: SupportedLocale): string {
  const seconds = Math.floor((date.getTime() - Date.now()) / 1000);
  const helper = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const divisors = [31536000, 86400, 3600, 60, 1];
  const periods = ["year", "month", "day", "hour", "minute"];
  
  for (let i = 0; i < divisors.length; i++) {
    const period = divisors[i];
    if (Math.abs(seconds) >= period) {
      const count = Math.floor(seconds / period);
      return helper.format(count, periods[i] as Intl.RelativeTimeFormatUnit);
    }
  }
  return helper.format(seconds, "second");
}

// Pluralization
export function pluralize(key: string, count: number, locale: SupportedLocale, pluralRules?: PluralRules): string {
  const rules = pluralRules || {
    one: { one: key, other: key },
    other: { other: key },
  };
  
  const ruleKey = count === 1 ? "one" : "other";
  const forms = rules[ruleKey] as Record<string, string> | undefined;
  return forms?.[ruleKey] ?? forms?.other ?? key;
}

// Language-specific helpers
export function isRightToLeft(locale: SupportedLocale): boolean {
  return getTextDirection(locale) === "rtl";
}

export function getLocaleDisplayName(locale: SupportedLocale): string {
  // Partial on purpose: new locales are added to the routing table before
  // their display name is translated, and a missing entry falls back to the
  // locale code instead of failing the whole map.
  const names: Partial<Record<SupportedLocale, string>> = {
    en: "English",
    es: "Español",
    fr: "Français",
    de: "Deutsch",
    ar: "العربية",
  };
  return names[locale] || locale.toUpperCase();
}

// Translation key management
export async function getTranslationKeyMetadata(key: string, _locale?: SupportedLocale): Promise<{
  defaultValue: string;
  translations: Partial<Record<SupportedLocale, string>>;
  usageCount: number;
  lastUsed: string;
}> {
  return { defaultValue: key, translations: {}, usageCount: 0, lastUsed: "" };
}

const i18nApi = {
  detectLocale,
  getTextDirection,
  formatNumber,
  formatCurrency,
  formatDate,
  formatRelativeTime,
  pluralize,
  isRightToLeft,
  getLocaleDisplayName,
  getTranslationKeyMetadata,
};

export default i18nApi;