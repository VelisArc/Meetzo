/**
 * Web API URL Resolver.
 * Resolves API endpoints to the canonical backend (https://api.meetzo.online)
 * or local/relative endpoints when running on the web.
 */
function getBaseUrl(): string {
  const envUrl = process.env.NEXT_PUBLIC_API_URL;
  if (envUrl) return envUrl.replace(/\/+$/, "");
  if (typeof window !== "undefined") {
    const origin = window.location.origin;
    if (origin.includes("meetzo.online")) {
      return "https://api.meetzo.online";
    }
  }
  return "";
}

export function getApiUrl(path: string): string {
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }

  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  const base = getBaseUrl();
  return base ? `${base}${cleanPath}` : cleanPath;
}
