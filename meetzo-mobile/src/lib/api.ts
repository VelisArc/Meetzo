import { Capacitor } from "@capacitor/core";

/**
 * Mobile Native API URL Resolver.
 * Because native Capacitor apps execute from capacitor://localhost,
 * all endpoints must resolve to the live backend server:
 * https://api.meetzo.online
 */
function apiOrigin(): string {
  const envUrl = process.env.NEXT_PUBLIC_API_URL;
  if (envUrl) return envUrl.replace(/\/+$/, "");
  return "https://api.meetzo.online";
}

export function getApiUrl(path: string): string {
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }

  const cleanPath = path.startsWith("/") ? path : `/${path}`;

  // Always resolve to backend on native platforms or dev
  return `${apiOrigin()}${cleanPath}`;
}
