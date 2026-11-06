/**
 * Web API URL Resolver.
 * Resolves API endpoints to the canonical backend (https://api.meetzo.online),
 * except on localhost, where `next dev` really does serve the src/app/api
 * handlers and a relative path is the point.
 */
function getBaseUrl(): string {
  const envUrl = process.env.NEXT_PUBLIC_API_URL;
  if (envUrl) return envUrl.replace(/\/+$/, "");
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host === "localhost" || host === "127.0.0.1") return "";
  }
  // Anything else — meetzo.online, www, a Pages branch preview on *.pages.dev,
  // a future domain — talks to the API origin. The old rule matched the
  // hostname against "meetzo.online" and fell back to "" (relative) otherwise,
  // so every preview deployment sent /api/auth/token to a static export that
  // has no route handlers, and sign-in failed with an HTML 404 body.
  return "https://api.meetzo.online";
}

export function getApiUrl(path: string): string {
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }

  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  const base = getBaseUrl();
  return base ? `${base}${cleanPath}` : cleanPath;
}
