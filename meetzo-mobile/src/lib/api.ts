import { Capacitor } from "@capacitor/core";

/**
 * Returns the fully-qualified API URL for relative endpoints.
 * In native Capacitor apps (which run locally on capacitor://localhost),
 * relative endpoints like '/api/otp/send' must target the live site origin
 * (e.g. https://meetzo.online) rather than localhost.
 */
/**
 * Vercel 308-redirects meetzo.online → www.meetzo.online at the edge. A CORS
 * preflight cannot follow a redirect, so native calls to the apex host fail
 * before the request is sent. Always resolve the API origin to the canonical
 * www host.
 */
function siteOrigin(): string {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online").replace(/\/+$/, "");
  return raw.replace(/^https?:\/\/(?:www\.)?meetzo\.online$/i, "https://www.meetzo.online");
}

export function getApiUrl(path: string): string {
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }

  const cleanPath = path.startsWith("/") ? path : `/${path}`;

  // In Capacitor Native or local previews, route through live backend
  if (Capacitor.isNativePlatform() || (typeof window !== "undefined" && window.location.origin.includes("localhost"))) {
    return `${siteOrigin()}${cleanPath}`;
  }

  // On production web, relative URLs work natively
  return cleanPath;
}
