import { auth } from "./firebase";
import { useAppStore } from "./store";
import { getApiUrl } from "./api";
import { isPremiumActive } from "./plans";
import type { UserProfile } from "@/types/profile";
import type { Match, Like, SwipeAction } from "@/types";

// ---------------------------------------------------------------------------
// Cloudflare Worker API helper
// ---------------------------------------------------------------------------

const API_URL = (process.env.NEXT_PUBLIC_API_URL || "https://meetzo-api.gamermanoj1432.workers.dev").replace(/\/+$/, "");

async function getIdToken(forceRefresh = false): Promise<string | null> {
  try {
    const user = auth?.currentUser;
    if (user) {
      const token = await user.getIdToken(forceRefresh);
      if (token) {
        useAppStore.getState().setIdToken(token);
        return token;
      }
    }
    return useAppStore.getState().idToken || null;
  } catch {
    return useAppStore.getState().idToken || null;
  }
}

async function apiFetch(path: string, init: RequestInit = {}, retries = 5): Promise<Response> {
  let token = await getIdToken();
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> || {}),
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (typeof init.body === "string" && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  // Only replay idempotent requests after a network failure. Retrying a POST
  // (compliment, report, appeal) whose response was lost can charge the same
  // action twice — the server has no idempotency key for those writes.
  const method = (init.method || "GET").toUpperCase();
  const maxNetworkRetries = ["GET", "HEAD", "PUT", "DELETE"].includes(method) ? retries : 0;
  let authRetried = false;

  for (let attempt = 0; ; attempt++) {
    // Caller aborted (deck timeout, unmount): bail out immediately instead of
    // burning all retry attempts against a dead signal.
    if (init.signal?.aborted) break;
    try {
      const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timeoutId = controller ? setTimeout(() => controller.abort(), 25000) : null;

      let res: Response;
      try {
        res = await fetch(`${API_URL}${path}`, {
          ...init,
          headers,
          signal: init.signal || controller?.signal,
        });
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }

      // Token expired: refresh via Firebase and retry once (any method).
      if (res.status === 401 && !authRetried) {
        authRetried = true;
        const user = auth?.currentUser;
        if (user) {
          try {
            token = await user.getIdToken(true);
          } catch {
            token = null;
          }
          if (token) {
            useAppStore.getState().setIdToken(token);
            headers["Authorization"] = `Bearer ${token}`;
            continue;
          }
        }
      }

      return res;
    } catch (err: unknown) {
      const aborted = err instanceof DOMException && err.name === "AbortError";
      if (aborted) break;
      if (attempt < maxNetworkRetries) {
        await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
        continue;
      }
      // Return graceful synthetic offline response without throwing unhandled exceptions
      return new Response(
        JSON.stringify({ error: "network_unavailable", message: String(err) }),
        { status: 503, headers: { "Content-Type": "application/json" } }
      );
    }
  }

  return new Response(JSON.stringify({ error: "network_unavailable" }), { status: 503 });
}

// ---------------------------------------------------------------------------
// Profile CRUD — via Cloudflare Worker API
// ---------------------------------------------------------------------------

// Last-known profile per uid, mirrored into localStorage. A cold start on a
// slow or flaky network renders instantly from this cache instead of falling
// into the "Connection Error" screen; fresh data still arrives via the
// network fetch (getProfile + background refresh) and the listener registry.
const PROFILE_CACHE_PREFIX = "meetzo.profile.";

class PersistentProfileCache extends Map<string, UserProfile> {
  override set(uid: string, profile: UserProfile): this {
    try {
      if (typeof window !== "undefined") {
        window.localStorage.setItem(PROFILE_CACHE_PREFIX + uid, JSON.stringify(profile));
      }
    } catch {
      // Storage full/blocked — keep the in-memory cache only.
    }
    return super.set(uid, profile);
  }

  override get(uid: string): UserProfile | undefined {
    const hit = super.get(uid);
    if (hit) return hit;
    try {
      if (typeof window !== "undefined") {
        const raw = window.localStorage.getItem(PROFILE_CACHE_PREFIX + uid);
        if (raw) {
          const profile = JSON.parse(raw) as UserProfile;
          if (profile && profile.uid === uid) {
            super.set(uid, profile);
            return profile;
          }
        }
      }
    } catch {
      // Corrupt entry — ignore and fall through to the network.
    }
    return undefined;
  }

  override has(uid: string): boolean {
    return super.has(uid) || this.get(uid) !== undefined;
  }
}

const profileCache = new PersistentProfileCache();
type ProfileListener = (profile: UserProfile | null) => void;
type MatchesListener = (matches: Match[]) => void;
const profileListeners = new Map<string, Set<ProfileListener>>();
const matchesListeners = new Map<string, Set<MatchesListener>>();

function notifyProfileListeners(uid: string, profile: UserProfile | null) {
  const listeners = profileListeners.get(uid);
  if (listeners) {
    listeners.forEach((cb) => {
      try { cb(profile); } catch { /* ignore */ }
    });
  }
}

export function _seedProfileCache(profile: UserProfile) {
  if (profile?.uid) {
    profileCache.set(profile.uid, profile);
    notifyProfileListeners(profile.uid, profile);
  }
}

export async function createProfile(profile: UserProfile): Promise<void> {
  const seeded = { ...profile, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  profileCache.set(profile.uid, seeded);
  notifyProfileListeners(profile.uid, seeded);
  try {
    let body = profile;
    if (profile.photos?.some((p) => typeof p === "string" && p.startsWith("data:"))) {
      body = { ...profile, photos: await migrateBase64Photos(profile.uid, profile.photos) };
    }
    const res = await apiFetch("/api/profile", {
      method: "POST",
      body: JSON.stringify(body),
    });
    if (res.ok) {
      const data = (await res.json()) as UserProfile;
      profileCache.set(profile.uid, data);
      notifyProfileListeners(profile.uid, data);
    }
  } catch {
    // using local cached profile
  }
}

export async function getProfile(uid: string, forceFresh = false): Promise<UserProfile | null> {
  if (!uid) return null;
  const cached = profileCache.get(uid);
  if (cached && !forceFresh) {
    return cached;
  }
  try {
    const res = await apiFetch(`/api/profile?uid=${encodeURIComponent(uid)}`);
    if (res.ok) {
      const data = (await res.json()) as UserProfile;
      if (data && data.uid === uid) {
        profileCache.set(uid, data);
        notifyProfileListeners(uid, data);
        return data;
      }
    }
    if (res.status === 404) return null;
    throw new Error(`Server returned ${res.status}`);
  } catch (err) {
    if (profileCache.has(uid)) {
      return profileCache.get(uid)!;
    }
    throw err;
  }
}

export async function updateProfile(uid: string, updates: Partial<UserProfile>): Promise<void> {
  const current = profileCache.get(uid) || ({} as UserProfile);
  const updated = { ...current, ...updates, updatedAt: new Date().toISOString() };
  // Keep the optimistic local copy so the UI never regresses, then attempt
  // the database write. Throws on failure so callers can react (keep local
  // backup, show an error) instead of silently losing the save.
  profileCache.set(uid, updated);
  notifyProfileListeners(uid, updated);
  let body = updates;
  if (updates.photos?.some((p) => typeof p === "string" && p.startsWith("data:"))) {
    body = { ...updates, photos: await migrateBase64Photos(uid, updates.photos) };
  }
  const res = await apiFetch("/api/profile", {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (res.ok) {
    const data = (await res.json()) as UserProfile;
    profileCache.set(uid, data);
    notifyProfileListeners(uid, data);
    return;
  }
  let message = "Profile save failed";
  try {
    const data = (await res.json()) as { error?: string };
    if (data?.error) message = data.error;
  } catch {
    // ignore malformed error body
  }
  throw new Error(message);
}

export function subscribeToProfile(uid: string, callback: (profile: UserProfile | null) => void) {
  if (!uid) return () => {};
  let set = profileListeners.get(uid);
  if (!set) {
    set = new Set();
    profileListeners.set(uid, set);
  }
  set.add(callback);
  const cached = profileCache.get(uid);
  if (cached) callback(cached);
  return () => {
    set?.delete(callback);
    if (set?.size === 0) profileListeners.delete(uid);
  };
}

// ---------------------------------------------------------------------------
// Discovery
// ---------------------------------------------------------------------------

export interface DiscoverFilters {
  gender?: string;
  minAge?: number;
  maxAge?: number;
  verifiedOnly?: boolean;
  hasPhotos?: boolean;
  heightMin?: number;
  heightMax?: number;
  smoking?: string;
  drinking?: string;
  exercise?: string;
  kids?: string;
  education?: string;
  preferences?: string[];
  maxDistanceKm?: number;
  country?: string;
  countries?: string[];
}

// Last discover failure, surfaced to the deck so an API outage shows a
// retryable error instead of "no more profiles".
let lastDiscoverError: string | null = null;

export function getLastDiscoverError(): string | null {
  return lastDiscoverError;
}

export async function discoverProfiles(
  _currentUid: string,
  filters: DiscoverFilters,
  limitCount: number = 20,
  timeoutMs: number = 12_000
): Promise<UserProfile[]> {
  try {
    const params = new URLSearchParams();
    params.set("limit", String(limitCount));
    if (filters.gender && filters.gender !== "everyone") params.set("gender", filters.gender);
    if (filters.country) params.set("country", filters.country);
    if (filters.minAge) params.set("minAge", String(filters.minAge));
    if (filters.maxAge) params.set("maxAge", String(filters.maxAge));
    if (filters.verifiedOnly) params.set("verifiedOnly", "true");
    if (filters.education) params.set("education", filters.education);
    if (filters.preferences && filters.preferences.length > 0) params.set("preferences", filters.preferences.join(","));
    if (filters.maxDistanceKm) params.set("maxDistanceKm", String(filters.maxDistanceKm));
    if (filters.countries && filters.countries.length > 0) params.set("countries", filters.countries.join(","));

    // AbortController: a dead backend must not hang the discover deck.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await apiFetch(`/api/discover?${params.toString()}`, { signal: controller.signal });
      if (!res.ok) {
        lastDiscoverError = `HTTP ${res.status}`;
        return [];
      }
      const data = (await res.json()) as UserProfile[];
      lastDiscoverError = null;
      return data;
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    console.error("discoverProfiles API failed:", e);
    lastDiscoverError = e instanceof Error ? e.message : "network";
    return [];
  }
}

// ---------------------------------------------------------------------------
// Swipe / Like / Match
// ---------------------------------------------------------------------------

export async function recordSwipe(swipe: SwipeAction): Promise<{ success: boolean; matched: boolean; limited: boolean; likesRemaining?: number; superLikesRemaining?: number; error?: string }> {
  try {
    const res = await apiFetch("/api/swipe", {
      method: "POST",
      body: JSON.stringify({ targetUid: swipe.targetUid, action: swipe.action }),
    });
    if (res.ok) {
      const data = (await res.json()) as { matched: boolean; likesRemaining?: number; superLikesRemaining?: number };
      return { success: true, matched: data.matched, limited: false, likesRemaining: data.likesRemaining, superLikesRemaining: data.superLikesRemaining };
    }
    try {
      const body = (await res.json()) as { error?: string; superLikesRemaining?: number };
      // Limit responses are 403 with a JSON body — surface them as quotable
      // limits (free match cap, daily likes, super-like quota) instead of a
      // silent failure that leaves the swipe card stuck on screen.
      if (/free match limit|out of daily likes|daily likes|super ?like/i.test(body.error || "")) return { success: false, matched: false, limited: true, superLikesRemaining: body.superLikesRemaining, error: body.error };
    } catch {
      // ignore malformed error body
    }
  } catch (e) {
    console.error("recordSwipe API failed:", e);
  }
  return { success: false, matched: false, limited: false };
}

export async function getMatches(_uid?: string): Promise<Match[]> {
  try {
    const res = await apiFetch("/api/matches");
    if (!res.ok) return [];
    const data = (await res.json()) as Array<{
      id: string; users: string[]; createdAt: string;
      lastMessageAt: string | null; lastMessage: string | null;
      unreadBy: string[]; hiddenBy: string[];
    }>;
    return data.map((r) => ({
      id: r.id,
      users: [r.users[0], r.users[1]] as [string, string],
      createdAt: r.createdAt,
      lastMessageAt: r.lastMessageAt,
      lastMessage: r.lastMessage,
      unreadBy: r.unreadBy || [],
      hiddenBy: r.hiddenBy || [],
    }));
  } catch (e) {
    console.error("getMatches API failed:", e);
    return [];
  }
}

export async function unmatchUser(matchId: string): Promise<boolean> {
  try {
    const res = await apiFetch(`/api/match/${encodeURIComponent(matchId)}/unmatch`, { method: "POST" });
    return res.ok;
  } catch (e) {
    console.error("unmatchUser API failed:", e);
    return false;
  }
}

export function subscribeToMatches(uid: string, callback: (matches: Match[]) => void) {
  if (!uid) return () => {};
  let set = matchesListeners.get(uid);
  if (!set) {
    set = new Set();
    matchesListeners.set(uid, set);
  }
  set.add(callback);
  return () => {
    set?.delete(callback);
    if (set?.size === 0) matchesListeners.delete(uid);
  };
}

export function notifyMatchesChanged() {
  const uid = useAppStore.getState().profile?.uid;
  if (!uid) return;
  const listeners = matchesListeners.get(uid);
  if (!listeners || listeners.size === 0) return;
  void getMatches(uid).then((fresh) => {
    const stillThere = matchesListeners.get(uid);
    if (stillThere) {
      stillThere.forEach((cb) => {
        try { cb(fresh); } catch { /* ignore */ }
      });
    }
  });
}

export async function markMessagesRead(matchId: string, _uid?: string): Promise<void> {
  if (!matchId) return;
  try {
    await apiFetch(`/api/match/${encodeURIComponent(matchId)}/read`, { method: "POST" });
  } catch (e) {
    console.error("markMessagesRead API failed:", e);
  }
}

// ---------------------------------------------------------------------------
// Blocks / Unmatch / Rewind / Daily picks
// ---------------------------------------------------------------------------

export interface BlockedUser {
  uid: string;
  fullName: string;
  photo: string | null;
  blockedAt: string;
}

export async function blockUser(targetUid: string): Promise<boolean> {
  try {
    const res = await apiFetch("/api/block", {
      method: "POST",
      body: JSON.stringify({ targetUid }),
    });
    if (res.ok) notifyMatchesChanged();
    return res.ok;
  } catch (e) {
    console.error("blockUser API failed:", e);
    return false;
  }
}

export async function unblockUser(targetUid: string): Promise<boolean> {
  try {
    const res = await apiFetch(`/api/block?targetUid=${encodeURIComponent(targetUid)}`, { method: "DELETE" });
    return res.ok;
  } catch (e) {
    console.error("unblockUser API failed:", e);
    return false;
  }
}

export async function getBlockedUsers(_uid?: string): Promise<BlockedUser[]> {
  try {
    const res = await apiFetch("/api/blocked");
    if (!res.ok) return [];
    return (await res.json()) as BlockedUser[];
  } catch (e) {
    console.error("getBlockedUsers API failed:", e);
    return [];
  }
}

export async function unmatchMatch(matchId: string): Promise<boolean> {
  try {
    const res = await apiFetch(`/api/match/${encodeURIComponent(matchId)}/unmatch`, { method: "POST" });
    if (res.ok) notifyMatchesChanged();
    return res.ok;
  } catch (e) {
    console.error("unmatchMatch API failed:", e);
    return false;
  }
}

export async function getDailyPicks(): Promise<{ date: string; picks: UserProfile[] }> {
  try {
    const res = await apiFetch("/api/discover/daily-picks");
    if (!res.ok) return { date: "", picks: [] };
    return (await res.json()) as { date: string; picks: UserProfile[] };
  } catch (e) {
    console.error("getDailyPicks API failed:", e);
    return { date: "", picks: [] };
  }
}

// ---------------------------------------------------------------------------
// Likes / Activity
// ---------------------------------------------------------------------------

export async function getWhoLikedMe(_uid?: string): Promise<Like[]> {
  try {
    const res = await apiFetch("/api/likes");
    if (!res.ok) return [];
    const data = (await res.json()) as Array<{
      id: number; fromUid: string; toUid: string;
      createdAt: string; isSuperLike: boolean;
    }>;
    return data.map((r) => ({
      id: String(r.id),
      fromUid: r.fromUid,
      toUid: r.toUid,
      createdAt: r.createdAt,
      isSuperLike: r.isSuperLike,
    }));
  } catch (e) {
    console.error("getWhoLikedMe API failed:", e);
    return [];
  }
}

export interface LikeState {
  iLiked: boolean;
  likedMe: boolean;
}

export async function getLikeState(targetUid: string): Promise<LikeState> {
  try {
    const res = await apiFetch(`/api/like-state?targetUid=${encodeURIComponent(targetUid)}`);
    if (!res.ok) return { iLiked: false, likedMe: false };
    const data = (await res.json()) as { iLiked?: boolean; likedMe?: boolean };
    return { iLiked: Boolean(data.iLiked), likedMe: Boolean(data.likedMe) };
  } catch (e) {
    console.error("getLikeState API failed:", e);
    return { iLiked: false, likedMe: false };
  }
}

export interface ProfileView {
  viewerUid: string;
  viewedAt: string;
}

export async function recordProfileView(viewerUid: string, targetUid: string): Promise<void> {
  if (!viewerUid || !targetUid || viewerUid === targetUid) return;
  try {
    await apiFetch("/api/profile-view", {
      method: "POST",
      body: JSON.stringify({ targetUid }),
    });
  } catch (e) {
    console.error("recordProfileView API failed:", e);
  }
}

export async function getProfileViews(_uid?: string): Promise<ProfileView[]> {
  try {
    const res = await apiFetch("/api/profile-views");
    if (!res.ok) return [];
    const data = (await res.json()) as Array<{ viewerUid: string; viewedAt: string }>;
    return data;
  } catch (e) {
    console.error("getProfileViews API failed:", e);
    return [];
  }
}

export async function clearProfileViews(): Promise<boolean> {
  try {
    const res = await apiFetch("/api/profile-views", { method: "DELETE" });
    return res.ok;
  } catch (e) {
    console.error("clearProfileViews API failed:", e);
    return false;
  }
}

export interface ComplimentRecord {
  id: string;
  fromUid: string;
  toUid: string;
  text: string;
  createdAt: string;
  sent: boolean;
}

export async function sendCompliment(targetUid: string, text: string): Promise<{ matched: boolean; id?: string; likesRemaining?: number }> {
  try {
    const res = await apiFetch("/api/compliment", {
      method: "POST",
      body: JSON.stringify({ targetUid, text }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(data?.error || "Compliment failed");
    }
    const data = (await res.json()) as { matched: boolean; id?: string; likesRemaining?: number };
    return data;
  } catch (e) {
    console.error("sendCompliment API failed:", e);
    throw e;
  }
}

export async function getCompliments(): Promise<ComplimentRecord[]> {
  try {
    const res = await apiFetch("/api/compliments");
    if (!res.ok) return [];
    const data = (await res.json()) as ComplimentRecord[];
    return data;
  } catch (e) {
    console.error("getCompliments API failed:", e);
    return [];
  }
}

// ---------------------------------------------------------------------------
// Daily likes — local cache (server-side enforcement on Worker)
// ---------------------------------------------------------------------------

export async function resetDailyLikes(uid: string): Promise<void> {
  const p = profileCache.get(uid);
  if (p) profileCache.set(uid, { ...p, likesRemaining: 10, dailyLikesReset: new Date().toISOString() });
}

export async function ensureDailyLikesReset(uid: string): Promise<void> {
  const p = profileCache.get(uid);
  // Only active subscribers have unlimited likes; an expired subscription must
  // fall back to the free daily allowance instead of skipping the reset.
  if (!p || isPremiumActive(p)) return;
  const resetAt = p.dailyLikesReset ? new Date(p.dailyLikesReset).getTime() : 0;
  if (!resetAt || Date.now() - resetAt >= 24 * 60 * 60 * 1000) {
    await resetDailyLikes(uid);
  }
}

// Backward-compatible aliases
export const resetWeeklyLikes = resetDailyLikes;
export const ensureWeeklyLikesReset = ensureDailyLikesReset;

export async function resetSuperLikes(uid: string, count = 5): Promise<void> {
  const p = profileCache.get(uid);
  if (p) profileCache.set(uid, { ...p, superLikesRemaining: count, superLikesReset: new Date().toISOString() });
}

export async function ensureSuperLikesReset(uid: string): Promise<void> {
  const p = profileCache.get(uid);
  if (!p) return;
  const isPaid = isPremiumActive(p);
  const resetAt = p.superLikesReset ? new Date(p.superLikesReset).getTime() : 0;
  const intervalMs = 7 * 24 * 60 * 60 * 1000;
  const resetCount = isPaid ? 5 : 0;

  if (!resetAt || Date.now() - resetAt >= intervalMs) {
    // Top-up packs are purchasable by free accounts too: a weekly reset may
    // raise the balance but must never wipe paid credits.
    const next = Math.max(p.superLikesRemaining ?? 0, resetCount);
    await resetSuperLikes(uid, next);
  }
}

// ---------------------------------------------------------------------------
// Photo upload — via Cloudflare Worker + R2
// ---------------------------------------------------------------------------

// Downscale/compress images client-side before upload. Phone camera photos
// are 3-8MB; on slow links that means multi-minute uploads and connection
// resets. Compression keeps high visual quality (1920px, JPEG 0.85) while
// cutting the payload to a fraction of the original.
async function compressImage(file: File, maxDim = 1080, quality = 0.75): Promise<File> {
  try {
    if (!file.type.startsWith("image/")) return file;

    // Method 1: Try createImageBitmap if available
    if (typeof createImageBitmap === "function") {
      try {
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
        if (scale >= 1 && file.size <= 500 * 1024) {
          bitmap.close();
          return file;
        }
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          bitmap.close();
          const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
          if (blob && (blob.size < file.size || scale < 1 || file.size > 500 * 1024)) {
            return new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), { type: "image/jpeg" });
          }
        } else {
          bitmap.close();
        }
      } catch {
        // Fallback to HTMLImageElement below for mobile Safari / WKWebView
      }
    }

    // Method 2: HTMLImageElement fallback (reliable on all mobile browsers and iOS WebKit)
    if (typeof window !== "undefined" && typeof Image !== "undefined") {
      const url = URL.createObjectURL(file);
      try {
        const img = new Image();
        img.src = url;
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject();
        });
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        if (scale >= 1 && file.size <= 500 * 1024) {
          return file;
        }
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round((img.width || 1) * scale));
        canvas.height = Math.max(1, Math.round((img.height || 1) * scale));
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
          if (blob && (blob.size < file.size || scale < 1 || file.size > 500 * 1024)) {
            return new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), { type: "image/jpeg" });
          }
        }
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    return file;
  } catch {
    return file;
  }
}

export async function uploadPhoto(uid: string, file: File): Promise<string | null> {
  try {
    const small = await compressImage(file);
    const ext = small.name.split(".").pop() || "jpg";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 300_000);
    try {
      const res = await apiFetch(`/api/photo?ext=${ext}`, {
        method: "POST",
        headers: { "Content-Type": small.type || "application/octet-stream" },
        body: small,
        signal: controller.signal,
      });
      if (res.ok) {
        const data = (await res.json()) as { url: string; key: string };
        return data.url;
      }
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    console.error("uploadPhoto API failed:", e);
  }
  // Return null — caller decides whether to retry or skip.
  // NEVER fall back to data: URLs as they bloat profile payloads.
  return null;
}

export async function uploadChatImage(_matchId: string, _messageId: string, file: File): Promise<string | null> {
  const uid = auth?.currentUser?.uid || useAppStore.getState().profile?.uid || "";
  if (!uid) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  try {
    const small = await compressImage(file);
    const ext = small.name.split(".").pop() || "jpg";
    const res = await apiFetch(`/api/photo?ext=${ext}`, {
      method: "POST",
      headers: { "Content-Type": small.type || "application/octet-stream" },
      body: small,
      signal: controller.signal,
    });
    if (res.ok) {
      const data = (await res.json()) as { url?: string };
      if (data.url) return data.url;
    }
  } catch (e) {
    console.error("uploadChatImage API failed:", e);
  } finally {
    clearTimeout(timer);
  }
  return null;
}

export async function downloadChatImage(url: string): Promise<Blob> {
  const key = decodeURIComponent(new URL(url).pathname).replace(/^\//, "");
  const response = await apiFetch(`/api/photo?key=${encodeURIComponent(key)}`);
  if (!response.ok) throw new Error(`Photo download failed: ${response.status}`);
  const blob = await response.blob();
  if (!blob.size || !blob.type.startsWith("image/")) throw new Error("Invalid image response");
  return blob;
}

function parseDataUrlToFile(dataUrl: string, filename = "photo.jpg"): File {
  const arr = dataUrl.split(",");
  const mime = arr[0].match(/:(.*?);/)?.[1] || "image/jpeg";
  const bstr = atob(arr[1] || "");
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new File([u8arr], filename, { type: mime });
}

export async function migrateBase64Photos(uid: string, photos: string[]): Promise<string[]> {
  let changed = false;
  const migrated: string[] = [];
  for (const photo of photos) {
    if (typeof photo === "string" && photo.startsWith("data:")) {
      try {
        const file = parseDataUrlToFile(photo, `photo-${Date.now()}.jpg`);
        const url = await uploadPhoto(uid, file);
        if (url && !url.startsWith("blob:")) {
          migrated.push(url);
          changed = true;
          continue;
        }
      } catch { /* keep original on failure */ }
    }
    migrated.push(photo);
  }
  return changed ? migrated : photos;
}

export async function removePhoto(urlOrKey: string): Promise<void> {
  try {
    await apiFetch(`/api/photo?key=${encodeURIComponent(urlOrKey)}`, { method: "DELETE" });
  } catch (e) {
    console.error("removePhoto API failed:", e);
  }
}

// ---------------------------------------------------------------------------
// Account deletion
// ---------------------------------------------------------------------------

export async function deleteAccountData(uid: string): Promise<void> {
  try {
    const res = await apiFetch("/api/account", { method: "DELETE" });
    if (!res.ok) {
      const body = await res.json().catch(() => ({ error: undefined as string | undefined }));
      throw new Error(body.error || "Delete failed");
    }
  } catch (e) {
    console.error("deleteAccountData API failed:", e);
    throw e;
  }
  profileCache.delete(uid);
}

// ---------------------------------------------------------------------------
// Reports / Moderation
// ---------------------------------------------------------------------------

export interface ReportRow {
  id: string;
  reporter_uid: string;
  reported_uid: string;
  reason: string;
  details: string;
  status: "open" | "reviewing" | "resolved" | "dismissed";
  created_at: string;
  resolved_at: string | null;
  resolved_by: string | null;
}

export async function submitReport(input: { reporterUid: string; reportedUid: string; reason: string; details?: string }): Promise<void> {
  try {
    await apiFetch("/api/report", {
      method: "POST",
      body: JSON.stringify(input),
    });
  } catch (e) {
    console.error("submitReport API failed:", e);
  }
}

export async function getReports(status?: string): Promise<ReportRow[]> {
  try {
    const res = await apiFetch(`/api/admin/reports?status=${encodeURIComponent(status || "all")}`);
    if (res.ok) return (await res.json()) as ReportRow[];
  } catch (e) {
    console.error("getReports API failed:", e);
  }
  return [];
}

export async function updateReportStatus(id: string, status: ReportRow["status"], adminUid: string): Promise<void> {
  try {
    await apiFetch(`/api/admin/report/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status, adminUid }),
    });
  } catch (e) {
    console.error("updateReportStatus API failed:", e);
  }
}

export async function setModerationStatus(uid: string, status: UserProfile["moderationStatus"]): Promise<void> {
  try {
    await apiFetch(`/api/admin/user/${uid}`, {
      method: "PATCH",
      body: JSON.stringify({ moderationStatus: status }),
    });
  } catch (e) {
    console.error("setModerationStatus API failed:", e);
  }
}

export async function setVerificationStatus(uid: string, status: UserProfile["verified"]): Promise<void> {
  try {
    await apiFetch(`/api/admin/user/${uid}`, {
      method: "PATCH",
      body: JSON.stringify({ verified: status }),
    });
  } catch (e) {
    console.error("setVerificationStatus API failed:", e);
  }
}

export async function checkAdminAccess(): Promise<boolean> {
  try {
    const res = await apiFetch("/api/admin/check");
    return res.ok;
  } catch (e) {
    console.error("checkAdminAccess API failed:", e);
    return false;
  }
}

export type AdminRole = "owner" | "admin" | "manager" | "viewer";

// Resolves the caller's console role: owner (env-configured), or a granted
// admin / manager / viewer. Returns null when the account has no access.
export async function getAdminRole(): Promise<AdminRole | null> {
  try {
    const res = await apiFetch("/api/admin/check");
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as { admin?: boolean; role?: string } | null;
    if (!data?.admin) return null;
    if (data.role === "owner" || data.role === "admin" || data.role === "manager" || data.role === "viewer") {
      return data.role;
    }
    // Legacy worker that only returns { admin: true }: full console, no team.
    return "admin";
  } catch (e) {
    console.error("getAdminRole API failed:", e);
    return null;
  }
}

export interface AdminTeamMember {
  uid: string;
  role: "admin" | "manager" | "viewer";
  email: string | null;
  granted_by: string | null;
  granted_at: string | null;
  updated_at: string | null;
}

export async function getAdminTeam(): Promise<{ owners: string[]; members: AdminTeamMember[] } | null> {
  try {
    const res = await apiFetch("/api/admin/team");
    if (res.ok) return (await res.json()) as { owners: string[]; members: AdminTeamMember[] };
  } catch (e) {
    console.error("getAdminTeam API failed:", e);
  }
  return null;
}

export async function upsertAdminTeamMember(uid: string, role: "admin" | "manager" | "viewer", email?: string): Promise<boolean> {
  try {
    const res = await apiFetch("/api/admin/team", {
      method: "PUT",
      body: JSON.stringify({ uid, role, email }),
    });
    return res.ok;
  } catch (e) {
    console.error("upsertAdminTeamMember API failed:", e);
    return false;
  }
}

export async function removeAdminTeamMember(uid: string): Promise<boolean> {
  try {
    const res = await apiFetch(`/api/admin/team?uid=${encodeURIComponent(uid)}`, { method: "DELETE" });
    return res.ok;
  } catch (e) {
    console.error("removeAdminTeamMember API failed:", e);
    return false;
  }
}

export async function getPendingVerifications(): Promise<UserProfile[]> {
  try {
    const res = await apiFetch(`/api/admin/profiles?limit=200`);
    if (!res.ok) return [];
    const all = (await res.json()) as UserProfile[];
    return all.filter((p) => p.verified === "pending").slice(0, 50);
  } catch (e) {
    console.error("getPendingVerifications API failed:", e);
  }
  return [];
}

export async function getProfilesForAdmin(limitCount = 100, search = ""): Promise<UserProfile[]> {
  try {
    const q = new URLSearchParams({ limit: String(limitCount) });
    if (search) q.set("search", search);
    const res = await apiFetch(`/api/admin/profiles?${q.toString()}`);
    if (res.ok) return (await res.json()) as UserProfile[];
  } catch (e) {
    console.error("getProfilesForAdmin API failed:", e);
  }
  return [];
}

export interface AdminUserDetail {
  profile: UserProfile | null;
  stats: {
    swipesGiven: number; likesReceived: number; viewsReceived: number;
    matches: number; compliments: number; reportsAgainst: number;
    feedbackCount: number; paymentsCount: number; appealsCount: number;
    messagesSent: number; logins: number;
  };
  recent: {
    swipes: Array<{ action: string; target_uid: string; created_at: string }>;
    likes: Array<{ from_uid: string; is_super_like: number; created_at: string }>;
    views: Array<{ viewer_uid: string; viewed_at: string }>;
    matches: Array<{ users: string; created_at: string }>;
    compliments: Array<{ from_uid: string; to_uid: string; text: string; created_at: string }>;
    reports: Array<{ reporter_uid: string; reason: string; details: string; status: string; created_at: string }>;
    feedback: Array<{ subject: string; message: string; status: string; created_at: string }>;
    payments: Array<{ plan_id: string; plan_name: string; amount: number; status: string; created_at: string; paid_at: string }>;
    appeals: Array<{ reason: string; details: string; status: string; admin_reply: string; action: string; created_at: string }>;
    messages: Array<{ sender_uid: string; timestamp: string }>;
  };
}

export async function getAdminUserDetail(uid: string): Promise<AdminUserDetail | null> {
  try {
    const res = await apiFetch(`/api/admin/user-detail?uid=${encodeURIComponent(uid)}`);
    if (res.ok) return (await res.json()) as AdminUserDetail;
  } catch (e) {
    console.error("getAdminUserDetail API failed:", e);
  }
  return null;
}

export async function getAdminStats(): Promise<{
  users: number; newToday: number; matches: number; messages: number;
  openReports: number; openFeedback: number; totalFeedback: number;
}> {
  try {
    const res = await apiFetch("/api/admin/stats");
    if (res.ok) return (await res.json()) as ReturnType<typeof getAdminStats> extends Promise<infer T> ? T : never;
  } catch (e) {
    console.error("getAdminStats API failed:", e);
  }
  return { users: 0, newToday: 0, matches: 0, messages: 0, openReports: 0, openFeedback: 0, totalFeedback: 0 };
}

// ── Admin: analytics ecosystem ─────────────────────────────────────────────
// Full snapshot for the Analytics tab: traffic, users, engagement, storage
// and connection health. Served by the worker's /api/admin/analytics.

export interface AdminAnalytics {
  generatedAt: string;
  traffic: {
    last24h: number;
    last7d: number;
    last30d: number;
    daily: Array<{ day: string; total: number; errors: number }>;
    hourly: Array<{ hour: string; total: number }>;
    topPaths: Array<{ path: string; count: number }>;
    statusClasses: Record<string, number>;
    countries: Array<{ name: string; count: number }>;
    avgMs: number;
    maxMs: number;
  };
  users: {
    total: number;
    newToday: number;
    new7d: number;
    new30d: number;
    active24h: number;
    active7d: number;
    onlineNow: number;
    premium: number;
    verified: number;
    banned: number;
    byGender: Array<{ name: string; count: number }>;
    byCountry: Array<{ name: string; count: number }>;
  };
  engagement: {
    swipesTotal: number;
    swipes24h: number;
    swipes7d: number;
    superLikes: number;
    matchesTotal: number;
    matches7d: number;
    profileViewsTotal: number;
    profileViews7d: number;
    compliments: number;
    reports: number;
    revenue: number;
    messages: number;
  };
  storage: {
    r2Objects: number;
    r2Bytes: number;
    // Cloudflare API probe — optional because the token may be absent.
    d1Bytes?: number | null;
    d1Tables?: number | null;
    d1Tracked?: boolean;
    limits?: { d1FreeBytes: number; r2FreeBytes: number };
  };
  telegram: {
    configured: boolean;
    botUsername: string | null;
    groups: number;
    linkedUsers: number;
    queued: number;
    undelivered: number;
  };
  connections: Array<{ id: string; name: string; detail: string; connected: boolean }>;
}

export async function getAdminAnalytics(): Promise<AdminAnalytics | null> {
  try {
    const res = await apiFetch("/api/admin/analytics");
    if (res.ok) return (await res.json()) as AdminAnalytics;
  } catch (e) {
    console.error("getAdminAnalytics API failed:", e);
  }
  return null;
}

// ── Admin: integrations probe (site API route, not the worker) ────────────
// Needs server-only keys (firebase-admin, Cloudflare API) so it lives on the
// web app origin: relative on web, absolute (getApiUrl) in the native app.

export interface AdminIntegrations {
  version: string;
  role: string;
  firebase: { users: number | null; projectId: string };
  chat: { ok?: boolean; version?: string; sockets?: number; onlineUsers?: number; maxSockets?: number } | null;
  d1: { fileSize: number | null; numTables: number | null } | null;
  services: Array<{ id: string; name: string; connected: boolean; detail: string }>;
}

export async function getAdminIntegrations(): Promise<AdminIntegrations | null> {
  try {
    const token = await auth?.currentUser?.getIdToken().catch(() => null);
    const res = await fetch(getApiUrl("/api/admin/integrations"), {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      cache: "no-store",
    });
    if (res.ok) return (await res.json()) as AdminIntegrations;
  } catch (e) {
    console.error("getAdminIntegrations API failed:", e);
  }
  return null;
}

export interface PaymentRow {
  id: string;
  uid: string;
  order_id: string;
  plan_id: string;
  amount: number;
  currency: string;
  status: string;
  provider: string;
  provider_ref: string | null;
  created_at: string;
  paid_at: string | null;
}

export async function getAdminPayments(limitCount = 50): Promise<{
  totalRevenue: number; totalPayments: number; monthRevenue: number; monthPayments: number; recent: PaymentRow[];
}> {
  try {
    const res = await apiFetch(`/api/admin/payments?limit=${limitCount}`);
    if (res.ok) return (await res.json()) as ReturnType<typeof getAdminPayments> extends Promise<infer T> ? T : never;
  } catch (e) {
    console.error("getAdminPayments API failed:", e);
  }
  return { totalRevenue: 0, totalPayments: 0, monthRevenue: 0, monthPayments: 0, recent: [] };
}

export interface AppealRow {
  id: string;
  uid: string;
  reason: string;
  details: string | null;
  status: "open" | "resolved" | "dismissed";
  admin_reply: string | null;
  action: string | null;
  created_at: string;
  updated_at: string | null;
  resolved_at: string | null;
}

export async function getAppeals(status?: string): Promise<AppealRow[]> {
  try {
    const res = await apiFetch(`/api/admin/appeals?status=${encodeURIComponent(status || "all")}`);
    if (res.ok) return (await res.json()) as AppealRow[];
  } catch (e) {
    console.error("getAppeals API failed:", e);
  }
  return [];
}

export async function updateAppealStatus(id: string, status: AppealRow["status"], input?: { adminReply?: string; action?: string }): Promise<void> {
  try {
    await apiFetch(`/api/admin/appeal/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status, adminReply: input?.adminReply, action: input?.action }),
    });
  } catch (e) {
    console.error("updateAppealStatus API failed:", e);
  }
}

// ---------------------------------------------------------------------------
// Feedback
// ---------------------------------------------------------------------------

export interface FeedbackRow {
  id: string;
  uid: string;
  email: string | null;
  subject: string;
  message: string;
  image_url: string | null;
  status: "open" | "replied" | "dismissed";
  admin_reply: string | null;
  created_at: string;
  updated_at: string | null;
}

export async function submitFeedback(input: { subject: string; message: string; imageUrl?: string }): Promise<boolean> {
  try {
    const res = await apiFetch("/api/feedback", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return res.ok;
  } catch (e) {
    console.error("submitFeedback API failed:", e);
  }
  return false;
}

export async function getFeedback(status?: string): Promise<FeedbackRow[]> {
  try {
    const res = await apiFetch(`/api/admin/feedback?status=${encodeURIComponent(status || "all")}`);
    if (res.ok) return (await res.json()) as FeedbackRow[];
  } catch (e) {
    console.error("getFeedback API failed:", e);
  }
  return [];
}

export async function updateFeedbackStatus(id: string, status: FeedbackRow["status"], adminReply?: string): Promise<void> {
  try {
    await apiFetch(`/api/admin/feedback/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status, adminReply }),
    });
  } catch (e) {
    console.error("updateFeedbackStatus API failed:", e);
  }
}

// ---------------------------------------------------------------------------
// Referrals
// ---------------------------------------------------------------------------

export function generateReferralCode(uid: string): string {
  return uid.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase() || "MEETZO";
}

export async function applyReferral(_uid: string, code: string): Promise<void> {
  const res = await apiFetch("/api/referral/apply", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "Failed to apply referral code");
  }
}

export async function ensureReferralCode(uid: string): Promise<string> {
  const cached = profileCache.get(uid);
  if (cached?.referralCode) return cached.referralCode;
  const profile = await getProfile(uid);
  if (profile?.referralCode) return profile.referralCode;
  const code = generateReferralCode(uid);
  await updateProfile(uid, { referralCode: code });
  return code;
}

export interface ReferralStats {
  referralsCount: number;
  likesEarned: number;
}

export async function getReferralStats(_uid?: string): Promise<ReferralStats> {
  try {
    const res = await apiFetch("/api/referral/stats");
    if (res.ok) {
      return (await res.json()) as ReferralStats;
    }
  } catch (e) {
    console.error("getReferralStats API failed:", e);
  }
  return { referralsCount: 0, likesEarned: 0 };
}

export async function submitAppeal(input: { reason: string; details: string }): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await apiFetch("/api/appeal", {
      method: "POST",
      body: JSON.stringify(input),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    return { ok: res.ok && data.ok !== false, error: data.error };
  } catch (e) {
    console.error("submitAppeal API failed:", e);
    return { ok: false, error: "Network error" };
  }
}

// ---------------------------------------------------------------------------
// End-to-end encryption (1:1 chat)
// ---------------------------------------------------------------------------
// Self-contained Web Crypto implementation: RSA-OAEP key pair per account
// (public half on the profile, private half only in this WebView) and a fresh
// AES-GCM-256 key per message, wrapped for recipient and sender.

const E2EE_PUBLIC_KEY_PREFIX = "meetzo_public_key";

// Each device keeps its own private key and publishes the public half. A
// profile therefore advertises a JSON array of device keys (legacy rows hold
// a single base64 key). Messages wrap their AES key for every published
// device on both sides, so web + native and reinstalled clients can keep
// reading each other's history instead of showing a locked placeholder.
const E2EE_MAX_DEVICE_KEYS = 4;
const E2EE_PRIVATE_KEY = "meetzo_private_key";
const E2EE_RSA = "RSA-OAEP";
const E2EE_HASH = "SHA-256";
const E2EE_AES = "AES-GCM";
const E2EE_AES_BITS = 256;
export const ENCRYPTED_MESSAGE_PLACEHOLDER = "🔒 Encrypted message";

interface EncryptedEnvelope {
  e2ee: 1;
  c: string;
  k: string | string[] | { keys?: string[]; r?: string; s?: string };
  iv: string;
}

function e2eeB64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const buf = new ArrayBuffer(bin.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function e2eeBytesToB64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

async function e2eeGenerateKeyPair(): Promise<{ publicKey: string; privateKey: string }> {
  const pair = await crypto.subtle.generateKey(
    { name: E2EE_RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: E2EE_HASH },
    true,
    ["encrypt", "decrypt"]
  );
  const pub = await crypto.subtle.exportKey("spki", pair.publicKey);
  const priv = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
  return {
    publicKey: e2eeBytesToB64(new Uint8Array(pub)),
    privateKey: e2eeBytesToB64(new Uint8Array(priv)),
  };
}

async function e2eeEncrypt(
  plaintext: string,
  recipientPublicKey: string | string[],
  senderPublicKey?: string | string[]
): Promise<{ c: string; k: string; iv: string }> {
  const aesKey = await crypto.subtle.generateKey(
    { name: E2EE_AES, length: E2EE_AES_BITS },
    true,
    ["encrypt", "decrypt"]
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: E2EE_AES, iv },
    aesKey,
    new TextEncoder().encode(plaintext)
  );
  const rawKey = await crypto.subtle.exportKey("raw", aesKey);

  const wrapFor = async (spkiB64: string): Promise<string> => {
    const key = await crypto.subtle.importKey(
      "spki",
      e2eeB64ToBytes(spkiB64),
      { name: E2EE_RSA, hash: E2EE_HASH },
      false,
      ["encrypt"]
    );
    const wrapped = await crypto.subtle.encrypt({ name: E2EE_RSA }, key, rawKey);
    return e2eeBytesToB64(new Uint8Array(wrapped));
  };

  const toList = (value: string | string[] | undefined): string[] =>
    (value ? (Array.isArray(value) ? value : [value]) : []).filter(
      (key): key is string => typeof key === "string" && key.length > 0
    );

  const recipientKeys = Array.from(new Set(toList(recipientPublicKey)));
  const senderKeys = Array.from(new Set(toList(senderPublicKey))).filter(
    (key) => !recipientKeys.includes(key)
  );
  if (recipientKeys.length === 0) throw new Error("No recipient public key");

  const recipientWrapped: string[] = [];
  for (const key of recipientKeys) recipientWrapped.push(await wrapFor(key));

  const senderWrapped: string[] = [];
  for (const key of senderKeys) {
    try {
      senderWrapped.push(await wrapFor(key));
    } catch {
      // Skip a corrupt sibling-device key instead of losing the message.
    }
  }

  let keyField: string;
  if (recipientWrapped.length === 1 && senderWrapped.length === 0) {
    keyField = recipientWrapped[0];
  } else if (recipientWrapped.length === 1 && senderWrapped.length === 1) {
    // Legacy shape: older clients can still decrypt the common single-device
    // conversation.
    keyField = JSON.stringify({ r: recipientWrapped[0], s: senderWrapped[0] });
  } else {
    keyField = JSON.stringify({ keys: [...recipientWrapped, ...senderWrapped] });
  }

  return {
    c: e2eeBytesToB64(new Uint8Array(ciphertext)),
    k: keyField,
    iv: e2eeBytesToB64(iv),
  };
}

async function e2eeDecrypt(
  encryptedContent: string,
  encryptedKey: string,
  ivB64: string,
  privateKeyB64: string
): Promise<string> {
  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    e2eeB64ToBytes(privateKeyB64),
    { name: E2EE_RSA, hash: E2EE_HASH },
    false,
    ["decrypt"]
  );

  let candidates: string[];
  try {
    const parsed = JSON.parse(encryptedKey) as {
      r?: string;
      s?: string;
      keys?: unknown;
    };
    if (parsed && Array.isArray(parsed.keys)) {
      candidates = parsed.keys.filter((v): v is string => typeof v === "string" && v.length > 0);
    } else if (parsed && (parsed.r || parsed.s)) {
      candidates = [parsed.r, parsed.s].filter((v): v is string => Boolean(v));
    } else {
      candidates = [encryptedKey];
    }
  } catch {
    candidates = [encryptedKey];
  }

  let aesKey: CryptoKey | null = null;
  let lastError: unknown = null;
  for (const candidate of candidates) {
    try {
      const raw = await crypto.subtle.decrypt(
        { name: E2EE_RSA },
        privateKey,
        e2eeB64ToBytes(candidate)
      );
      aesKey = await crypto.subtle.importKey(
        "raw",
        raw,
        { name: E2EE_AES, length: E2EE_AES_BITS },
        false,
        ["decrypt"]
      );
      break;
    } catch (e) {
      lastError = e;
    }
  }
  if (!aesKey) throw lastError || new Error("Failed to decrypt key");

  const plain = await crypto.subtle.decrypt(
    { name: E2EE_AES, iv: e2eeB64ToBytes(ivB64) },
    aesKey,
    e2eeB64ToBytes(encryptedContent)
  );
  return new TextDecoder().decode(plain);
}

function e2eePublicKeyName(uid: string): string {
  return `${E2EE_PUBLIC_KEY_PREFIX}_${uid}`;
}

function e2eeParsePublicKeys(value?: string | null): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter((v): v is string => typeof v === "string" && v.length > 0);
    }
    if (parsed && typeof parsed === "object") {
      const keys = (parsed as { keys?: unknown }).keys;
      if (Array.isArray(keys)) {
        return keys.filter((v): v is string => typeof v === "string" && v.length > 0);
      }
    }
  } catch {
    // Legacy single-key value: base64 never parses as JSON.
  }
  return [value];
}

function e2eeMergePublicKeys(lists: Array<Array<string | null | undefined> | string | null | undefined>): string[] {
  const keys: string[] = [];
  for (const list of lists) {
    const items = Array.isArray(list) ? list : [list];
    for (const key of items) {
      if (typeof key === "string" && key.length > 0 && !keys.includes(key)) keys.push(key);
    }
  }
  return keys.slice(-E2EE_MAX_DEVICE_KEYS);
}

function e2eeSerializePublicKeys(keys: string[]): string {
  return keys.length === 1 ? keys[0] : JSON.stringify(keys);
}

export function getStoredPublicKey(uid?: string): string | null {
  if (typeof window === "undefined" || !uid) return null;
  try {
    return localStorage.getItem(e2eePublicKeyName(uid));
  } catch {
    return null;
  }
}

function getStoredPrivateKey(uid?: string): string | null {
  if (typeof window === "undefined" || !uid) return null;
  try {
    // Scoped lookup only: the global slot may belong to a different account
    // signed in earlier on this device.
    return localStorage.getItem(`${E2EE_PRIVATE_KEY}_${uid}`);
  } catch {
    return null;
  }
}

/**
 * Ensures this device has a key pair and that the profile advertises its
 * public half alongside other signed-in devices. Safe to call on every login.
 */
export async function ensureE2EEKeys(uid: string, serverPublicKey?: string | null): Promise<void> {
  if (typeof window === "undefined" || !uid) return;
  try {
    const existingPrivate = getStoredPrivateKey(uid);
    const existingPublic = getStoredPublicKey(uid);
    if (existingPrivate && existingPublic) {
      let serverKeys = e2eeParsePublicKeys(serverPublicKey ?? profileCache.get(uid)?.publicKey);
      if (!serverKeys.includes(existingPublic)) {
        // Re-read right before writing so two devices registering at the same
        // time do not clobber each other's key.
        try {
          const fresh = await getProfile(uid, true);
          serverKeys = e2eeParsePublicKeys(fresh?.publicKey);
        } catch {
          // Keep the list seen at login.
        }
        if (!serverKeys.includes(existingPublic)) {
          await updateProfile(uid, {
            publicKey: e2eeSerializePublicKeys(e2eeMergePublicKeys([serverKeys, existingPublic])),
          });
        }
      }
      return;
    }
    const keyPair = await e2eeGenerateKeyPair();
    localStorage.setItem(`${E2EE_PRIVATE_KEY}_${uid}`, keyPair.privateKey);
    localStorage.setItem(e2eePublicKeyName(uid), keyPair.publicKey);
    let serverKeys = e2eeParsePublicKeys(serverPublicKey ?? profileCache.get(uid)?.publicKey);
    try {
      const fresh = await getProfile(uid, true);
      if (fresh) serverKeys = e2eeParsePublicKeys(fresh.publicKey);
    } catch {
      // Fall back to the value passed by the caller.
    }
    await updateProfile(uid, {
      publicKey: e2eeSerializePublicKeys(e2eeMergePublicKeys([serverKeys, keyPair.publicKey])),
    });
  } catch (err) {
    console.warn("[e2ee] key setup failed:", err instanceof Error ? err.message : err);
  }
}

export function isEncryptedContent(raw?: string | null): boolean {
  if (!raw || raw.charCodeAt(0) !== 123 /* { */) return false;
  try {
    const parsed = JSON.parse(raw) as Partial<EncryptedEnvelope>;
    return parsed?.e2ee === 1
      && typeof parsed.c === "string"
      && typeof parsed.iv === "string"
      && parsed.k !== undefined
      && parsed.k !== null;
  } catch {
    return false;
  }
}

/** Encrypts a chat payload for one partner (falls back to plaintext on error). */
export async function encryptMessageContent(
  plaintext: string,
  partnerPublicKey: string | null | undefined,
  uid: string
): Promise<string> {
  if (!partnerPublicKey || !uid) return plaintext;
  if (isEncryptedContent(plaintext)) return plaintext;
  try {
    const recipientKeys = e2eeParsePublicKeys(partnerPublicKey);
    if (recipientKeys.length === 0) return plaintext;
    if (!getStoredPublicKey(uid)) await ensureE2EEKeys(uid);
    const ownKeys = e2eeMergePublicKeys([
      e2eeParsePublicKeys(profileCache.get(uid)?.publicKey),
      getStoredPublicKey(uid),
    ]);
    const envelope = await e2eeEncrypt(
      plaintext,
      recipientKeys,
      ownKeys.length ? ownKeys : undefined
    );
    return JSON.stringify({ e2ee: 1, ...envelope } as EncryptedEnvelope);
  } catch {
    return plaintext;
  }
}

/** Decrypts a stored message; legacy plaintext rows pass through unchanged. */
export async function decryptMessageContent(raw: string, uid: string): Promise<string> {
  if (!isEncryptedContent(raw)) return raw;
  try {
    const envelope = JSON.parse(raw) as EncryptedEnvelope;
    const privateKey = getStoredPrivateKey(uid);
    if (!privateKey) return ENCRYPTED_MESSAGE_PLACEHOLDER;
    const wrapped = typeof envelope.k === "string" ? envelope.k : JSON.stringify(envelope.k);
    return await e2eeDecrypt(envelope.c, wrapped, envelope.iv, privateKey);
  } catch {
    return ENCRYPTED_MESSAGE_PLACEHOLDER;
  }
}
