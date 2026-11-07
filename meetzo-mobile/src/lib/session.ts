import { getApiUrl } from "./api";
import { useAppStore } from "./store";

// ---------------------------------------------------------------------------
// Native session tokens.
//
// The WebView in a Capacitor app runs from `capacitor://localhost`, so the
// httpOnly session cookies the API sets are cross-site (SameSite=Lax) and are
// never attached. Every authenticated call would go out anonymous, which is
// why onboarding appeared to finish on the phone while the profile stayed
// empty on the server. The API already returns a JWT pair on sign-in, so the
// native client keeps them here and sends `Authorization: Bearer`.
// ---------------------------------------------------------------------------

// The original constants contained a literal U+2026 ellipsis ("meetzo.acce…oken")
// instead of the full names, so every install stored its session under a
// corrupted-looking key. Rename them, but migrate the old value on first read
// rather than silently signing everyone out.
const ACCESS_KEY = "meetzo.accessToken";
const REFRESH_KEY = "meetzo.refreshToken";
const LEGACY_ACCESS_KEY = "meetzo.acce\u2026oken";
const LEGACY_REFRESH_KEY = "meetzo.refre\u2026oken";

function read(key: string, legacyKey?: string): string | null {
  try {
    if (typeof window === "undefined") return null;
    const value = window.localStorage.getItem(key);
    if (value !== null) return value;
    if (!legacyKey) return null;
    const legacy = window.localStorage.getItem(legacyKey);
    if (legacy === null) return null;
    window.localStorage.setItem(key, legacy);
    window.localStorage.removeItem(legacyKey);
    return legacy;
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}

function remove(key: string): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.removeItem(key);
  } catch {
    /* storage unavailable */
  }
}

export function getAccessToken(): string | null {
  return read(ACCESS_KEY, LEGACY_ACCESS_KEY);
}

export function getRefreshToken(): string | null {
  return read(REFRESH_KEY, LEGACY_REFRESH_KEY);
}

export function hasSession(): boolean {
  return Boolean(getAccessToken() || getRefreshToken());
}

/** Persists a token pair and mirrors the access token into the app store. */
export function saveSession(tokens: { accessToken?: string | null; refreshToken?: string | null }): void {
  if (tokens.accessToken) write(ACCESS_KEY, tokens.accessToken);
  if (tokens.refreshToken) write(REFRESH_KEY, tokens.refreshToken);
  useAppStore.getState().setIdToken(tokens.accessToken ?? null);
}

export function clearSession(): void {
  remove(ACCESS_KEY);
  remove(REFRESH_KEY);
  remove(LEGACY_ACCESS_KEY);
  remove(LEGACY_REFRESH_KEY);
  useAppStore.getState().setIdToken(null);
}

function tokenExpiresAt(token: string): number | null {
  try {
    const payload = token.split(".")[1];
    if (!payload) return null;
    const json = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as { exp?: number };
    return typeof json.exp === "number" ? json.exp * 1000 : null;
  } catch {
    return null;
  }
}

/** True while the stored access token still has >30s of life. */
export function isAccessTokenFresh(): boolean {
  const token = read(ACCESS_KEY, LEGACY_ACCESS_KEY);
  if (!token) return false;
  const exp = tokenExpiresAt(token);
  return exp !== null && exp - Date.now() > 30_000;
}

// Concurrent 401s must not fire a refresh each; they share one request.
let refreshInFlight: Promise<string | null> | null = null;

export function refreshAccessToken(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    const refreshToken = read(REFRESH_KEY, LEGACY_REFRESH_KEY);
    if (!refreshToken) return null;
    try {
      const res = await fetch(getApiUrl("/api/auth/token"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-refresh-token": refreshToken,
        },
        body: JSON.stringify({ refreshToken }),
        credentials: "include",
      });
      if (!res.ok) {
        // A rejected refresh token is not a network hiccup: the session is over
        // (expired, revoked by a password change, or the account is gone). Drop
        // the dead pair so every later call does not replay it, and let the
        // provider take the person to sign-in instead of leaving them in a
        // half-signed-in app where every screen fails with 401.
        if (res.status === 401) {
          clearSession();
          try {
            window.dispatchEvent(new CustomEvent("meetzo:auth-expired"));
          } catch {
            /* non-browser */
          }
        }
        return null;
      }
      const data = (await res.json()) as { accessToken?: string | null; refreshToken?: string | null };
      if (!data.accessToken) return null;
      saveSession(data);
      return data.accessToken;
    } catch {
      return null;
    }
  })().finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
}

/** Access token for the next request, refreshed when it expired. */
export async function getValidAccessToken(): Promise<string> {
  const current = read(ACCESS_KEY, LEGACY_ACCESS_KEY);
  if (current && isAccessTokenFresh()) return current;
  const refreshed = await refreshAccessToken();
  if (refreshed) return refreshed;
  // A 401 refresh clears the dead pair; re-reading storage returns "" instead
  // of replaying the bearer the server just rejected. (On a network failure
  // the stored token is still there and is the right best-effort answer.)
  return read(ACCESS_KEY, LEGACY_ACCESS_KEY) || "";
}
