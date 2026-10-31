import { Capacitor } from "@capacitor/core";

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online";

/** Absolute website URL for a locale policy page, e.g. policyUrl("en", "terms"). */
export function policyUrl(locale: string, page: string): string {
  const safeLocale = /^[a-z]{2}$/.test(locale) ? locale : "en";
  const safePage = page.replace(/[^a-z-]/g, "");
  return `${SITE_URL.replace(/\/$/, "")}/${safeLocale}/${safePage}`;
}

/**
 * Opens an external https URL. In the native app this launches the system
 * browser (so the WebView session is never lost); on web it opens a new tab.
 */
export async function openExternal(url: string): Promise<void> {
  if (!/^https:\/\//.test(url)) return;
  if (Capacitor.isNativePlatform()) {
    try {
      const { Browser } = await import("@capacitor/browser");
      await Browser.open({ url });
      return;
    } catch {
      /* fall through to window.open */
    }
  }
  if (typeof window !== "undefined") {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/** Opens a website policy page for the given locale (terms, privacy, ...). */
export function openPolicy(locale: string, page: string): Promise<void> {
  return openExternal(policyUrl(locale, page));
}
