import { routing } from "@/i18n/routing";

// The native shell always cold-starts at "/" (Capacitor appStartPath), so the
// URL alone cannot remember the language. Persist the last locale and restore
// it before the first navigation; push deep links reuse it as well.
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

/** Prefixes an app path with a locale when it does not already carry one. */
export function localizePath(path: string, locale = getSavedLocale()): string {
  const [pathname, suffix = ""] = String(path || "/").split(/(?=[?#])/);
  const first = pathname.split("/").filter(Boolean)[0];
  if (isLocale(first)) return path;
  const normalized = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return `/${locale}${normalized === "/" ? "" : normalized}${suffix}`;
}
