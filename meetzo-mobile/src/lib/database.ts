import { useAppStore } from "./store";
import { track } from "./track";
import { getValidAccessToken, refreshAccessToken } from "./session";
import {
  generateKeyPair,
  publicKeyFromPrivate,
  encryptMessage,
  decryptMessage,
  storePrivateKey,
  getStoredPrivateKey,
  getStoredPrivateKeys,
} from "./crypto";
import { isPremiumActive } from "./plans";
import { getClientPlatform, getDeviceId } from "./device";
import type { UserProfile } from "@/types/profile";
import type { Match, Like, SwipeAction } from "@/types";

// ---------------------------------------------------------------------------
// API helper
// ---------------------------------------------------------------------------

const API_URL = (process.env.NEXT_PUBLIC_API_URL || "https://api.meetzo.online").replace(/\/+$/, "");

export async function apiFetch(path: string, init: RequestInit = {}, retries = 5): Promise<Response> {
  const method = (init.method || "GET").toUpperCase();
  const maxNetworkRetries = ["GET", "HEAD", "PUT", "DELETE"].includes(method) ? retries : 0;

  let authRetried = false;

  for (let attempt = 0; ; attempt++) {
    if (init.signal?.aborted) break;

    // The native WebView has no usable session cookie, so the bearer token
    // from the sign-in response is what authenticates these calls.
    const token = await getValidAccessToken();
    const headers: Record<string, string> = {
      ...(init.headers as Record<string, string> || {}),
    };
    if (token) headers["Authorization"] = `Bearer ${token}`;
    // Which shell is calling, and which install. The server needs both for the
    // app-only referral trial; it ignores them everywhere else. A browser sends
    // "web" and the trial endpoints answer 404, which is exactly the intent.
    headers["x-meetzo-platform"] = getClientPlatform();
    const deviceId = getDeviceId();
    if (deviceId) headers["x-meetzo-device-id"] = deviceId;
    if (typeof init.body === "string" && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }

    try {
      const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timeoutId = controller ? setTimeout(() => controller.abort(), 25000) : null;

      let res: Response;
      try {
        res = await fetch(`${API_URL}${path}`, {
          ...init,
          headers,
          credentials: "include",
          signal: init.signal || controller?.signal,
        });
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }

      // A stored access token can expire mid-session (15 min). Swap it for a
      // fresh one and replay the request once instead of failing silently.
      if (res.status === 401 && !authRetried) {
        authRetried = true;
        const fresh = await refreshAccessToken();
        if (fresh) continue;
      }

      return res;
    } catch (err: unknown) {
      const aborted = err instanceof DOMException && err.name === "AbortError";
      if (aborted) break;
      if (attempt < maxNetworkRetries) {
        await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }

  return new Response(JSON.stringify({ error: "network_unavailable" }), { status: 503 });
}

const FALLBACK_CALL_ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

/** Fetches ephemeral TURN credentials; public STUN keeps calls usable on API failure. */
export async function getCallIceServers(): Promise<RTCIceServer[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5_000);
  try {
    const response = await apiFetch("/api/calls/ice-servers", { signal: controller.signal }, 0);
    if (!response.ok) return FALLBACK_CALL_ICE_SERVERS;
    const data = (await response.json()) as { iceServers?: unknown };
    if (!Array.isArray(data.iceServers)) return FALLBACK_CALL_ICE_SERVERS;
    const servers = data.iceServers.filter((server): server is RTCIceServer => {
      if (!server || typeof server !== "object") return false;
      const urls = (server as RTCIceServer).urls;
      return typeof urls === "string" || (Array.isArray(urls) && urls.every((url) => typeof url === "string"));
    });
    return servers.length > 0 ? servers : FALLBACK_CALL_ICE_SERVERS;
  } catch {
    return FALLBACK_CALL_ICE_SERVERS;
  } finally {
    clearTimeout(timeout);
  }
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
  verifiedOnly?: boolean;
  activeRecently?: boolean;
  heightMin?: number;
  heightMax?: number;
  interests?: string[];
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
    // "Looking for" and the age range are deliberately not sent. /api/discover
    // reads them off the signed-in account (profiles.looking_for, age_min,
    // age_max), so the deck can never disagree with the profile, and a session
    // preference cannot quietly replace a decision the member made on their own
    // profile.
    if (filters.country) params.set("country", filters.country);
    if (filters.verifiedOnly) params.set("verifiedOnly", "true");
    if (filters.activeRecently) params.set("activeRecently", "true");
    if (typeof filters.heightMin === "number") params.set("heightMin", String(filters.heightMin));
    if (typeof filters.heightMax === "number") params.set("heightMax", String(filters.heightMax));
    if (filters.interests && filters.interests.length > 0) params.set("interests", filters.interests.join(","));
    if (filters.education) params.set("education", filters.education);
    if (filters.preferences && filters.preferences.length > 0) params.set("preferences", filters.preferences.join(","));
    if (filters.maxDistanceKm) params.set("maxDistanceKm", String(filters.maxDistanceKm));
    if (filters.countries && filters.countries.length > 0) params.set("countries", filters.countries.join(","));

    const res = await apiFetch(`/api/discover?${params.toString()}`, { signal: (() => { const c = new AbortController(); setTimeout(() => c.abort(), timeoutMs); return c.signal; })() });
    if (!res.ok) {
      lastDiscoverError = `HTTP ${res.status}`;
      return [];
    }
    const data = (await res.json()) as UserProfile[];
    lastDiscoverError = null;
    // An empty deck is the single most common "the app is broken" report and it
    // is almost always the filter combination, not the code. Recording the exact
    // query makes that answerable from the admin console instead of by guessing.
    if (data.length === 0) track("deck_empty", { query: params.toString().slice(0, 300) });
    return data;
  } catch (e) {
    console.error("discoverProfiles API failed:", e);
    lastDiscoverError = e instanceof Error ? e.message : "network";
    return [];
  }
}

// ---------------------------------------------------------------------------
// Swipe / Like / Match
// ---------------------------------------------------------------------------

export async function recordSwipe(
  swipeOrTarget: SwipeAction | { targetUid: string; action?: "like" | "pass" | "super_like" | "superlike" } | string,
  action?: "like" | "pass" | "super_like" | "superlike"
): Promise<{ success: boolean; matched: boolean; match: boolean; limited: boolean; likesRemaining?: number; superLikesRemaining?: number; error?: string }> {
  const targetUid = typeof swipeOrTarget === "string" ? swipeOrTarget : swipeOrTarget.targetUid;
  const rawAct = typeof swipeOrTarget === "string" ? (action || "like") : (swipeOrTarget.action || "like");
  const act = rawAct === "superlike" ? "super_like" : rawAct;
  try {
    const res = await apiFetch("/api/swipe", {
      method: "POST",
      body: JSON.stringify({ targetUid, action: act }),
    });
    if (res.ok) {
      const data = (await res.json()) as { matched: boolean; likesRemaining?: number; superLikesRemaining?: number };
      // The single most valuable behavioural signal: what the deck offered and
      // what the user did about it. `swipes` already stores the pair; this adds
      // the moment, the surface and the outcome, which the ranker will use for
      // implicit feedback.
      track("swipe", { action: act, matched: Boolean(data.matched) });
      return { success: true, matched: data.matched, match: data.matched, limited: false, likesRemaining: data.likesRemaining, superLikesRemaining: data.superLikesRemaining };
    }
    try {
      // A refused spend comes back as 429 with the live counters: the local
      // copy is optimistic, so hand the authoritative numbers to the caller.
      const body = (await res.json()) as { error?: string; likesRemaining?: number; superLikesRemaining?: number };
      if (/free match limit|out of daily likes|daily likes|super ?like/i.test(body.error || "")) {
        return { success: false, matched: false, match: false, limited: true, likesRemaining: body.likesRemaining, superLikesRemaining: body.superLikesRemaining, error: body.error };
      }
    } catch {
      // ignore malformed error body
    }
  } catch (e) {
    console.error("recordSwipe API failed:", e);
  }
  return { success: false, matched: false, match: false, limited: false };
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

// Outbound likes that are still unanswered. The server answers
// /api/likes?type=sent with the same row shape; before this the endpoint was
// dead capability — a user could never see who they had liked.
export async function getSentLikes(): Promise<Like[]> {
  try {
    const res = await apiFetch("/api/likes?type=sent");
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
    console.error("getSentLikes API failed:", e);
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
  // Alias for backward compatibility
  message: string;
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

/**
 * Uploads a chat attachment (photo OR voice note).
 *
 * `/api/photo` is the profile-image endpoint and rejects anything whose
 * content-type is not `image/*` with a 415, so routing voice notes through it
 * made every recording fail. `/api/chat/upload` is the attachment endpoint: it
 * takes multipart form-data, sniffs WebM/OGG/MP3 and returns the stored URL.
 */
export async function uploadChatImage(_matchId: string, _messageId: string, file: File): Promise<string | null> {
  const uid = useAppStore.getState().profile?.uid || "";
  if (!uid) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  try {
    const small = await compressImage(file);
    const form = new FormData();
    form.append("file", small, small.name || "attachment");
    const res = await apiFetch("/api/chat/upload", {
      method: "POST",
      body: form,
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

export async function getReports(statusOrLimit?: string | number, limitOrOffset?: number, offset?: number): Promise<ReportRow[]> {
  const status = typeof statusOrLimit === "string" ? statusOrLimit : "all";
  const limit = typeof statusOrLimit === "number" ? statusOrLimit : (limitOrOffset ?? 100);
  const off = typeof statusOrLimit === "number" ? (limitOrOffset ?? 0) : (offset ?? 0);
  try {
    const res = await apiFetch(`/api/admin/reports?status=${encodeURIComponent(status)}&limit=${limit}&offset=${off}`);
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
export async function getAdminRole(_uid?: string): Promise<AdminRole | null> {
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
    if (!res.ok) return null;
    const apiData = await res.json() as {
      profile?: Record<string, unknown>;
      matches?: Array<Record<string, unknown>>;
      payments?: Array<Record<string, unknown>>;
      stats?: Partial<AdminUserDetail["stats"]>;
      recent?: Partial<AdminUserDetail["recent"]>;
    };

    // Transform API response to expected format
    const profile = apiData.profile || null;
    const matches = apiData.matches || [];
    const payments = apiData.payments || [];

    // The backend returns real aggregates; older deployments only sent
    // profile/matches/payments, so fall back to local counts.
    const stats: AdminUserDetail["stats"] = {
      swipesGiven: 0,
      likesReceived: 0,
      viewsReceived: 0,
      matches: matches.length,
      compliments: 0,
      reportsAgainst: 0,
      feedbackCount: 0,
      paymentsCount: payments.length,
      appealsCount: 0,
      messagesSent: 0,
      logins: 0,
      ...apiData.stats,
    };

    const recent: AdminUserDetail["recent"] = {
      swipes: [],
      likes: [],
      views: [],
      matches: matches.map((m) => ({ users: m.users as string, created_at: m.created_at as string })),
      compliments: [],
      reports: [],
      feedback: [],
      payments: payments.map((p) => ({
        plan_id: p.plan_id as string,
        plan_name: p.plan_name as string,
        amount: p.amount as number,
        status: p.status as string,
        created_at: p.created_at as string,
        paid_at: p.paid_at as string
      })),
      appeals: [],
      messages: [],
      ...apiData.recent,
    };

    return {
      profile: profile as UserProfile | null,
      stats,
      recent,
    };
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
// and connection health. Served by the API at /api/admin/analytics.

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

// ── Admin: integrations probe ──────────────────────────────────────────────
// The API answers this (it holds the server-only keys). In the web project a
// matching `src/app/api/admin/integrations` handler exists, but it only runs
// under SSR — Cloudflare Pages has no Node runtime and 404s it, so the mobile
// app and the deployed web app both call the API here.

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
    const res = await apiFetch("/api/admin/integrations");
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

export async function getAdminPayments(limitCount = 50, _offset = 0): Promise<{
  totalRevenue: number; totalPayments: number; monthRevenue: number; monthPayments: number; recent: PaymentRow[];
}> {
  try {
    const res = await apiFetch(`/api/admin/payments?limit=${limitCount}&offset=${_offset}`);
    if (res.ok) return (await res.json()) as ReturnType<typeof getAdminPayments> extends Promise<infer T> ? T : never;
  } catch (e) {
    console.error("getAdminPayments API failed:", e);
  }
  return { totalRevenue: 0, totalPayments: 0, monthRevenue: 0, monthPayments: 0, recent: [] };
}

export interface AdminReferralRow {
  id: string;
  referrer_uid: string;
  referred_uid: string;
  code: string;
  status: "pending" | "qualified" | "review" | "rejected" | "legacy";
  reason: string | null;
  risk_score: number;
  risk_flags: string[];
  platform: string | null;
  created_at: string;
  qualified_at: string | null;
  rejected_at: string | null;
  reward_id: string | null;
  referrer_name: string | null;
  referrer_email: string | null;
  invitee_name: string | null;
  invitee_email: string | null;
  reward_expires_at: string | null;
  reward_seen_at: string | null;
}

export interface AdminReferralData {
  total: number;
  counts: Record<string, number>;
  rewards: { granted: number; active: number };
  items: AdminReferralRow[];
}

export async function getAdminReferrals(status = "", limitCount = 200): Promise<AdminReferralData> {
  const empty: AdminReferralData = { total: 0, counts: {}, rewards: { granted: 0, active: 0 }, items: [] };
  try {
    const q = new URLSearchParams({ limit: String(limitCount) });
    if (status) q.set("status", status);
    const res = await apiFetch(`/api/admin/referrals?${q.toString()}`);
    if (res.ok) return (await res.json()) as AdminReferralData;
  } catch (e) {
    console.error("getAdminReferrals API failed:", e);
  }
  return empty;
}

export async function decideAdminReferral(
  id: string,
  decision: "qualified" | "rejected",
  reason?: string,
): Promise<{ ok: boolean; status?: string; rewardGranted?: boolean }> {
  try {
    const res = await apiFetch(`/api/admin/referrals/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ decision, reason }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; status?: string; rewardGranted?: boolean; error?: string };
    if (res.ok) return { ok: true, status: data.status, rewardGranted: Boolean(data.rewardGranted) };
    return { ok: false };
  } catch (e) {
    console.error("decideAdminReferral API failed:", e);
    return { ok: false };
  }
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

export async function getAppeals(statusOrLimit?: string | number, limitOrOffset?: number, offset?: number): Promise<AppealRow[]> {
  const status = typeof statusOrLimit === "string" ? statusOrLimit : "all";
  const limit = typeof statusOrLimit === "number" ? statusOrLimit : (limitOrOffset ?? 100);
  const off = typeof statusOrLimit === "number" ? (limitOrOffset ?? 0) : (offset ?? 0);
  try {
    const res = await apiFetch(`/api/admin/appeals?status=${encodeURIComponent(status)}&limit=${limit}&offset=${off}`);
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

export async function getFeedback(statusOrLimit?: string | number, limitOrOffset?: number, offset?: number): Promise<FeedbackRow[]> {
  const status = typeof statusOrLimit === "string" ? statusOrLimit : "all";
  const limit = typeof statusOrLimit === "number" ? statusOrLimit : (limitOrOffset ?? 100);
  const off = typeof statusOrLimit === "number" ? (limitOrOffset ?? 0) : (offset ?? 0);
  try {
    const res = await apiFetch(`/api/admin/feedback?status=${encodeURIComponent(status)}&limit=${limit}&offset=${off}`);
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

export type ReferralInviteStatus = "pending" | "qualified" | "review" | "rejected" | "legacy";

export interface ReferralInvite {
  id: string;
  name: string | null;
  status: ReferralInviteStatus;
  reason: string | null;
  risk: number;
  flags: string[];
  platform: string | null;
  invitedAt: string;
  qualifiedAt: string | null;
}

export interface ReferralReward {
  granted: boolean;
  active: boolean;
  seen: boolean;
  days: number;
  grantedAt?: string;
  expiresAt?: string;
}

export interface ReferralProgram {
  enabled: boolean;
  code: string | null;
  threshold: number;
  qualified: number;
  pending: number;
  review: number;
  remaining: number;
  invites: ReferralInvite[];
  reward: ReferralReward;
  membership: {
    planTier: string;
    status: string;
    expiresAt: string | null;
  };
}

export interface ReferralApplyResult {
  ok: boolean;
  already?: boolean;
  status: ReferralInviteStatus;
  reason: string | null;
  qualified?: boolean;
  threshold?: number;
  rewardGranted?: boolean;
  bonus?: number;
  legacy?: boolean;
}

/** The trial program is app-only; a 404 (web shell) is a normal "not here". */
export async function getReferralProgram(): Promise<ReferralProgram | null> {
  try {
    const res = await apiFetch("/api/referral/program");
    if (!res.ok) return null;
    return (await res.json()) as ReferralProgram;
  } catch (e) {
    console.error("getReferralProgram API failed:", e);
    return null;
  }
}

export async function applyReferral(_uid: string, code: string): Promise<ReferralApplyResult> {
  const res = await apiFetch("/api/referral/apply", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
  const data = (await res.json().catch(() => ({}))) as ReferralApplyResult & { error?: string };
  if (!res.ok) {
    // Tag the failure so the pending-code consumer can tell a definitive
    // server answer apart from a transport failure.
    const message = data.error || "Failed to apply referral code";
    throw Object.assign(new Error(message), { status: res.status });
  }
  return data;
}

const PENDING_REFERRAL_KEY = "meetzo.pending-referral-code";

/**
 * The invite link (`/referral?code=…`) drops the code into localStorage. It
 * had to wait for the member to open the app, find the card and tap Apply —
 * which nobody does. Apply it once, after the first successful sign-in, and
 * let the server judge it: a definitive answer (accepted, rejected, already
 * applied) consumes the code; a transport failure keeps it for the next
 * sign-in. Never blocks or breaks the auth flow.
 */
export async function consumePendingReferral(uid: string): Promise<void> {
  try {
    if (typeof window === "undefined") return;
    const code = window.localStorage.getItem(PENDING_REFERRAL_KEY)?.trim().toUpperCase() || "";
    if (!code) return;
    if (!/^[A-Z0-9]{4,20}$/.test(code)) {
      window.localStorage.removeItem(PENDING_REFERRAL_KEY);
      return;
    }
    try {
      await applyReferral(uid, code);
      window.localStorage.removeItem(PENDING_REFERRAL_KEY);
    } catch (error) {
      const status = (error as { status?: number } | null)?.status;
      const message = error instanceof Error ? error.message : String(error);
      if (status !== 503 && !/network_unavailable/i.test(message)) {
        window.localStorage.removeItem(PENDING_REFERRAL_KEY);
      }
    }
  } catch {
    /* never block sign-in */
  }
}

/** Marks the congratulations card as seen so it appears exactly once. */
export async function acknowledgeReferralTrial(): Promise<void> {
  try {
    await apiFetch("/api/referral/trial/ack", { method: "POST" });
  } catch (e) {
    console.error("acknowledgeReferralTrial API failed:", e);
  }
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
// Every account owns an RSA-OAEP key pair. Only the public half is published
// to the profile; the private half stays in this browser/WebView. Each message
// uses a fresh AES-GCM-256 key, wrapped for the recipient and for the sender
// so the sender can re-read their own history on this device.

const E2EE_PUBLIC_KEY_PREFIX = "meetzo_public_key";

// Each device keeps its own private key and publishes the public half. A
// profile therefore advertises a JSON array of device keys (legacy rows hold
// a single base64 key). Messages wrap their AES key for every published
// device on both sides, so web + native and reinstalled clients can keep
// reading each other's history instead of showing a locked placeholder.
const E2EE_MAX_DEVICE_KEYS = 4;
export const ENCRYPTED_MESSAGE_PLACEHOLDER = "🔒 Encrypted message";

interface EncryptedEnvelope {
  e2ee: 1;
  c: string;
  k: string | string[] | { keys?: string[]; r?: string; s?: string };
  iv: string;
}

function parsePublicKeys(value?: string | null): string[] {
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

function mergePublicKeys(lists: Array<Array<string | null | undefined> | string | null | undefined>): string[] {
  const keys: string[] = [];
  for (const list of lists) {
    const items = Array.isArray(list) ? list : [list];
    for (const key of items) {
      if (typeof key === "string" && key.length > 0 && !keys.includes(key)) keys.push(key);
    }
  }
  return keys.slice(-E2EE_MAX_DEVICE_KEYS);
}

function serializePublicKeys(keys: string[]): string {
  return keys.length === 1 ? keys[0] : JSON.stringify(keys);
}

function e2eePublicKeyName(uid: string): string {
  return `${E2EE_PUBLIC_KEY_PREFIX}_${uid}`;
}

export function getStoredPublicKey(uid?: string): string | null {
  if (typeof window === "undefined" || !uid) return null;
  try {
    return localStorage.getItem(e2eePublicKeyName(uid));
  } catch {
    return null;
  }
}

/**
 * Ensures this device has a key pair and that the profile advertises its
 * public half alongside other signed-in devices. Safe to call on every login.
 */
const keySetupTasks = new Map<string, Promise<void>>();
export function ensureE2EEKeys(uid: string, serverPublicKey?: string | null): Promise<void> {
  const pending = keySetupTasks.get(uid);
  if (pending) return pending;
  const task = setupE2EEKeys(uid, serverPublicKey).finally(() => keySetupTasks.delete(uid));
  keySetupTasks.set(uid, task);
  return task;
}
async function setupE2EEKeys(uid: string, serverPublicKey?: string | null): Promise<void> {
  if (typeof window === "undefined" || !uid) return;
  try {
    let existingPrivate = getStoredPrivateKey(uid);
    let existingPublic = getStoredPublicKey(uid);
    // Migrate only a legacy key proven to belong to this profile.
    if (!existingPrivate) {
      const legacy = getStoredPrivateKey();
      if (legacy) {
        const legacyPublic = await publicKeyFromPrivate(legacy);
        const profile = await getProfile(uid, true);
        if (parsePublicKeys(profile?.publicKey ?? serverPublicKey).includes(legacyPublic)) {
          storePrivateKey(legacy, uid);
          existingPrivate = legacy;
        }
      }
    }
    if (existingPrivate) {
      const recoveredPublic = await publicKeyFromPrivate(existingPrivate);
      if (existingPublic !== recoveredPublic) {
        existingPublic = recoveredPublic;
        localStorage.setItem(e2eePublicKeyName(uid), recoveredPublic);
      }
    }
    if (existingPrivate && existingPublic) {
      let serverKeys = parsePublicKeys(serverPublicKey ?? profileCache.get(uid)?.publicKey);
      if (!serverKeys.includes(existingPublic)) {
        // Re-read right before writing so two devices registering at the same
        // time do not clobber each other's key.
        try {
          const fresh = await getProfile(uid, true);
          serverKeys = parsePublicKeys(fresh?.publicKey);
        } catch {
          // Keep the list seen at login.
        }
        if (!serverKeys.includes(existingPublic)) {
          await updateProfile(uid, {
            publicKey: serializePublicKeys(mergePublicKeys([serverKeys, existingPublic])),
          });
        }
      }
      return;
    }
    const keyPair = await generateKeyPair();
    storePrivateKey(keyPair.privateKey, uid);
    try {
      localStorage.setItem(e2eePublicKeyName(uid), keyPair.publicKey);
    } catch {
      return;
    }
    let serverKeys = parsePublicKeys(serverPublicKey ?? profileCache.get(uid)?.publicKey);
    try {
      const fresh = await getProfile(uid, true);
      if (fresh) serverKeys = parsePublicKeys(fresh.publicKey);
    } catch {
      // Fall back to the value passed by the caller.
    }
    await updateProfile(uid, {
      publicKey: serializePublicKeys(mergePublicKeys([serverKeys, keyPair.publicKey])),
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

/** Encrypts a plaintext/structured chat payload for one partner. */
export async function encryptMessageContent(
  plaintext: string,
  partnerPublicKey: string | null | undefined,
  uid: string
): Promise<string> {
  if (!partnerPublicKey || !uid) throw new Error("Secure messaging is unavailable. Reopen this conversation and try again.");
  if (isEncryptedContent(plaintext)) return plaintext;
  try {
    const recipientKeys = parsePublicKeys(partnerPublicKey);
    if (recipientKeys.length === 0) throw new Error("The recipient has no valid encryption key.");
    await ensureE2EEKeys(uid);
    const localPublicKey = getStoredPublicKey(uid);
    if (!localPublicKey || !getStoredPrivateKey(uid)) throw new Error("Device encryption key is unavailable.");
    const ownKeys = mergePublicKeys([
      parsePublicKeys(profileCache.get(uid)?.publicKey),
      getStoredPublicKey(uid),
    ]);
    const { encryptedContent, encryptedKey, iv } = await encryptMessage(
      plaintext,
      recipientKeys,
      ownKeys.length ? ownKeys : undefined
    );
    const envelope: EncryptedEnvelope = { e2ee: 1, c: encryptedContent, k: encryptedKey, iv };
    return JSON.stringify(envelope);
  } catch {
    // Fail closed: never send private chat content without encryption.
    throw new Error("Message encryption failed. Your message was not sent. Please try again.");
  }
}

/** Decrypts a stored message; legacy plaintext rows pass through unchanged. */
export async function decryptMessageContent(raw: string, uid: string): Promise<string> {
  if (!isEncryptedContent(raw)) return raw;
  try {
    const envelope = JSON.parse(raw) as EncryptedEnvelope;
    if (!getStoredPrivateKey(uid)) await ensureE2EEKeys(uid);
    const wrapped = typeof envelope.k === "string" ? envelope.k : JSON.stringify(envelope.k);
    for (const privateKey of getStoredPrivateKeys(uid)) {
      try { return await decryptMessage(envelope.c, wrapped, envelope.iv, privateKey); }
      catch { /* Try a key retained before backup restoration. */ }
    }
    return ENCRYPTED_MESSAGE_PLACEHOLDER;
  } catch {
    return ENCRYPTED_MESSAGE_PLACEHOLDER;
  }
}

// ---------------------------------------------------------------------------
// Chat-key backup transport.
//
// The blob is produced and opened by src/lib/keyBackup.ts with a key derived
// from the account password; nothing here can read it, and the API rejects
// anything that is not a well-formed envelope.
// ---------------------------------------------------------------------------

export async function getKeyBackup(): Promise<import("./keyBackup").KeyBackupEnvelope | null> {
  const res = await apiFetch("/api/profile/e2ee-key-backup");
  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as { backup?: import("./keyBackup").KeyBackupEnvelope | null } | null;
  return data?.backup ?? null;
}

export async function putKeyBackup(backup: import("./keyBackup").KeyBackupEnvelope): Promise<boolean> {
  const res = await apiFetch("/api/profile/e2ee-key-backup", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(backup),
  });
  return res.ok;
}

export async function deleteKeyBackup(): Promise<boolean> {
  const res = await apiFetch("/api/profile/e2ee-key-backup", { method: "DELETE" });
  return res.ok;
}

// ---------------------------------------------------------------------------
// Billing (Razorpay Orders, Verification & Coupons)
// ---------------------------------------------------------------------------

export async function createBillingOrder(planId: string, couponCode?: string): Promise<{ orderId: string; amount: number; currency: string }> {
  const res = await apiFetch("/api/billing/create-order", {
    method: "POST",
    body: JSON.stringify({ planId, couponCode }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "Failed to create order");
  }
  return res.json() as Promise<{ orderId: string; amount: number; currency: string }>;
}

export async function verifyBillingPayment(data: {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
  planId: string;
}): Promise<void> {
  const res = await apiFetch("/api/billing/verify-payment", {
    method: "POST",
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || "Payment verification failed");
  }
}

export async function validateCoupon(code: string, planId: string): Promise<{ valid: boolean; discountPercent?: number; error?: string }> {
  const res = await apiFetch("/api/billing/validate-coupon", {
    method: "POST",
    body: JSON.stringify({ code, planId }),
  });
  if (!res.ok) return { valid: false, error: "Validation failed" };
  return res.json() as Promise<{ valid: boolean; discountPercent?: number; error?: string }>;
}

// ---------------------------------------------------------------------------
// Push Notifications
// ---------------------------------------------------------------------------

export async function registerForPushNotifications(_uid: string): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) return;

  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY || "") as unknown as BufferSource,
    });

    await apiFetch("/api/profile", {
      method: "POST",
      body: JSON.stringify({ pushSubscription: JSON.stringify(subscription) }),
    });
  } catch {
    // Ignore - push is optional
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}
