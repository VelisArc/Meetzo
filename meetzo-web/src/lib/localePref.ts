import { routing } from "@/i18n/routing";

// The web app cold-starts at "/" and the root shim used to hard-code English,
// so a visitor who picked हिन्दी yesterday landed back in English today. Keep
// the last locale and restore it before the first navigation, exactly like the
// native shell does.
const LOCALE_STORAGE_KEY = "meetzo.locale";

type Locale = (typeof routing.locales)[number];

function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (routing.locales as readonly string[]).includes(value);
}

export function getSavedLocale(): Locale {
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isLocale(saved)) return saved;
  } catch {
    // Storage blocked — fall through to the device language.
  }
  try {
    const candidates = [navigator.language, ...(navigator.languages || [])];
    for (const tag of candidates) {
      const base = String(tag || "").toLowerCase().split("-")[0];
      if (isLocale(base)) return base;
    }
  } catch {
    // No navigator (SSR/prerender) — use the default.
  }
  return routing.defaultLocale;
}

export function saveLocale(locale: string): void {
  if (!isLocale(locale)) return;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Best-effort preference.
  }
}
