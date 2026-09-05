import { Capacitor } from "@capacitor/core";

/**
 * Returns the fully-qualified API URL for relative endpoints.
 * In native Capacitor apps (which run locally on capacitor://localhost),
 * relative endpoints like '/api/otp/send' must target the live site origin
 * (e.g. https://meetzo.online) rather than localhost.
 */
export function getApiUrl(path: string): string {
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }

  const cleanPath = path.startsWith("/") ? path : `/${path}`;

  // In Capacitor Native or local previews, route through live backend
  if (Capacitor.isNativePlatform() || (typeof window !== "undefined" && window.location.origin.includes("localhost"))) {
    const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online";
    return `${baseUrl.replace(/\/$/, "")}${cleanPath}`;
  }

  // On production web, relative URLs work natively
  return cleanPath;
}
