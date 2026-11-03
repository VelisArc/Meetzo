import { useAppStore } from "./store";
import { getApiUrl } from "./api";
import {
  decryptMessage,
  encryptMessage,
  generateKeyPair,
  getStoredPrivateKey,
  storePrivateKey,
} from "./crypto";
import { isPremiumActive } from "./plans";
import type { UserProfile } from "@/types/profile";
import type { Match, Like, SwipeAction } from "@/types";

// ---------------------------------------------------------------------------
// Cloudflare Worker API helper
// ---------------------------------------------------------------------------

const API_URL = (process.env.NEXT_PUBLIC_API_URL || "https://api.meetzo.online").replace(/\/+$/, "");

async function apiFetch(path: string, init: RequestInit = {}, retries = 5): Promise<Response> {
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> || {}),
  };
  if (typeof init.body === "string" && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  // Only replay idempotent requests after a network failure. Retrying a POST
  // (compliment, report, appeal) whose response was lost can charge the same
  // action twice — the server has no idempotency key for those writes.
  const method = (init.method || "GET").toUpperCase();
  const maxNetworkRetries = ["GET", "HEAD", "PUT", "DELETE"].includes(method) ? retries : 0;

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
          credentials: "include", // Include cookies for auth
          signal: init.signal || controller?.signal,
        });
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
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
      } catch {
        // Corrupt entry — ignore and fall through to the network.
      }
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
// retry button instead of an empty deck.
let lastDiscoverError: Error | null = null;
export function getLastDiscoverError(): Error | null {
  return lastDiscoverError;
}

export async function discoverProfiles(
  filters: DiscoverFilters,
  limit = 20,
  offset = 0
): Promise<{ profiles: UserProfile[]; error?: Error }> {
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  if (filters.gender) params.set("gender", filters.gender);
  if (filters.minAge) params.set("minAge", String(filters.minAge));
  if (filters.maxAge) params.set("maxAge", String(filters.maxAge));
  if (filters.verifiedOnly) params.set("verifiedOnly", "true");
  if (filters.hasPhotos) params.set("hasPhotos", "true");
  if (filters.heightMin) params.set("heightMin", String(filters.heightMin));
  if (filters.heightMax) params.set("heightMax", String(filters.heightMax));
  if (filters.smoking) params.set("smoking", filters.smoking);
  if (filters.drinking) params.set("drinking", filters.drinking);
  if (filters.exercise) params.set("exercise", filters.exercise);
  if (filters.kids) params.set("kids", filters.kids);
  if (filters.education) params.set("education", filters.education);
  if (filters.preferences) params.set("preferences", filters.preferences.join(","));
  if (filters.maxDistanceKm) params.set("maxDistanceKm", String(filters.maxDistanceKm));
  if (filters.country) params.set("country", filters.country);
  if (filters.countries) params.set("countries", filters.countries.join(","));

  try {
    const res = await apiFetch(`/api/discover?${params}`);
    lastDiscoverError = null;
    if (!res.ok) throw new Error(`Server returned ${res.status}`);
    const data = (await res.json()) as { profiles: UserProfile[] };
    return { profiles: data.profiles || [] };
  } catch (err) {
    lastDiscoverError = err instanceof Error ? err : new Error(String(err));
    return { profiles: [], error: lastDiscoverError };
  }
}

export async function discoverDailyPicks(limit = 10): Promise<UserProfile[]> {
  try {
    const res = await apiFetch(`/api/discover/daily-picks?limit=${limit}`);
    if (!res.ok) throw new Error(`Server returned ${res.status}`);
    const data = (await res.json()) as { profiles: UserProfile[] };
    return data.profiles || [];
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Swipes / Likes / Matches
// ---------------------------------------------------------------------------

export async function swipe(targetUid: string, action: SwipeAction): Promise<{ match: boolean; matchId: string; spentSuperLike: boolean }> {
  const res = await apiFetch("/api/swipe", {
    method: "POST",
    body: JSON.stringify({ targetUid, action }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "Swipe failed");
  }
  return res.json() as Promise<{ match: boolean; matchId: string; spentSuperLike: boolean }>;
}

export async function sendCompliment(targetUid: string, message: string): Promise<void> {
  const res = await apiFetch("/api/compliment", {
    method: "POST",
    body: JSON.stringify({ targetUid, message }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "Compliment failed");
  }
}

export async function getMatches(): Promise<Match[]> {
  const res = await apiFetch("/api/matches");
  if (!res.ok) throw new Error(`Server returned ${res.status}`);
  const data = (await res.json()) as { matches: Match[] };
  return data.matches || [];
}

export async function unmatch(matchId: string): Promise<void> {
  const res = await apiFetch(`/api/match/${matchId}/unmatch`, { method: "POST" });
  if (!res.ok) throw new Error("Unmatch failed");
}

export function subscribeToMatches(uid: string, callback: (matches: Match[]) => void) {
  if (!uid) return () => {};
  let set = matchesListeners.get(uid);
  if (!set) {
    set = new Set();
    matchesListeners.set(uid, set);
  }
  set.add(callback);
  // Fire immediately with cached matches
  getMatches().then((m) => callback(m)).catch(() => {});
  return () => {
    set?.delete(callback);
    if (set?.size === 0) matchesListeners.delete(uid);
  };
}

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------

export async function blockUser(targetUid: string): Promise<void> {
  const res = await apiFetch("/api/block", {
    method: "POST",
    body: JSON.stringify({ targetUid }),
  });
  if (!res.ok) throw new Error("Block failed");
}

export async function unblockUser(targetUid: string): Promise<void> {
  const res = await apiFetch("/api/block", {
    method: "DELETE",
    body: JSON.stringify({ targetUid }),
  });
  if (!res.ok) throw new Error("Unblock failed");
}

export async function getBlocked(): Promise<UserProfile[]> {
  const res = await apiFetch("/api/blocked");
  if (!res.ok) throw new Error("Failed to load blocked users");
  const data = (await res.json()) as { blocked: UserProfile[] };
  return data.blocked || [];
}

// ---------------------------------------------------------------------------
// Referrals
// ---------------------------------------------------------------------------

export async function applyReferralCode(code: string): Promise<{ bonus: number }> {
  const res = await apiFetch("/api/referral/apply", {
    method: "POST",
    body: JSON.stringify({ code: code.trim().toUpperCase() }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || "Invalid referral code");
  }
  return res.json() as Promise<{ bonus: number }>;
}

export async function getReferralStats(): Promise<{ code: string | null; referrals: number; bonusLikes: number }> {
  const res = await apiFetch("/api/referral/stats");
  if (!res.ok) throw new Error("Failed to load referral stats");
  return res.json() as Promise<{ code: string | null; referrals: number; bonusLikes: number }>;
}

// ---------------------------------------------------------------------------
// Likes
// ---------------------------------------------------------------------------

export async function getLikes(type: "received" | "sent" = "received"): Promise<Like[]> {
  const res = await apiFetch(`/api/likes?type=${type}`);
  if (!res.ok) throw new Error("Failed to load likes");
  const data = (await res.json()) as { likes: Like[] };
  return data.likes || [];
}

export async function getLikeState(targetUid: string): Promise<"none" | "liked" | "super_liked" | "liked_you"> {
  const res = await apiFetch(`/api/like-state?targetUid=${encodeURIComponent(targetUid)}`);
  if (!res.ok) return "none";
  const data = (await res.json()) as { state: string };
  return data.state as "none" | "liked" | "super_liked" | "liked_you";
}

// ---------------------------------------------------------------------------
// Profile Views
// ---------------------------------------------------------------------------

export async function recordProfileView(targetUid: string): Promise<void> {
  await apiFetch("/api/profile-view", {
    method: "POST",
    body: JSON.stringify({ targetUid }),
  }).catch(() => {});
}

export async function getProfileViews(): Promise<{ uid: string; fullName: string; age: number; gender: string; city: string; photos: string[]; verified: string; verifiedPhoto: number; viewedAt: string }[]> {
  const res = await apiFetch("/api/profile-views");
  if (!res.ok) return [];
  const data = (await res.json()) as { views: any[] };
  return data.views || [];
}

export async function clearProfileViews(): Promise<void> {
  await apiFetch("/api/profile-views", { method: "DELETE" }).catch(() => {});
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export async function reportUser(targetUid: string, reason: string, details: string): Promise<void> {
  const res = await apiFetch("/api/report", {
    method: "POST",
    body: JSON.stringify({ targetUid, reason, details }),
  });
  if (!res.ok) throw new Error("Report failed");
}

// ---------------------------------------------------------------------------
// Appeals
// ---------------------------------------------------------------------------

export async function submitAppeal(email: string, reason: string, details: string): Promise<void> {
  const res = await apiFetch("/api/appeal", {
    method: "POST",
    body: JSON.stringify({ email, reason, details }),
  });
  if (!res.ok) throw new Error("Appeal failed");
}

// ---------------------------------------------------------------------------
// Data Export
// ---------------------------------------------------------------------------

export async function exportUserData(): Promise<any> {
  const res = await apiFetch("/api/export");
  if (!res.ok) throw new Error("Export failed");
  return res.json();
}

// ---------------------------------------------------------------------------
// Events / Analytics
// ---------------------------------------------------------------------------

export async function trackEvent(name: string, data?: Record<string, unknown>): Promise<void> {
  await apiFetch("/api/events", {
    method: "POST",
    body: JSON.stringify({ name, data }),
  }).catch(() => {});
}

// ---------------------------------------------------------------------------
// Login Log
// ---------------------------------------------------------------------------

export async function logLogin(device: string): Promise<{ ok: boolean; recent?: any[] }> {
  const res = await apiFetch("/api/login-log", {
    method: "POST",
    body: JSON.stringify({ device }),
  });
  if (!res.ok) return { ok: false };
  return res.json() as Promise<{ ok: boolean; recent?: any[] }>;
}

// ---------------------------------------------------------------------------
// Feedback
// ---------------------------------------------------------------------------

export async function submitFeedback(message: string, category?: string): Promise<void> {
  await apiFetch("/api/feedback", {
    method: "POST",
    body: JSON.stringify({ message, category }),
  }).catch(() => {});
}

// ---------------------------------------------------------------------------
// Photo Upload
// ---------------------------------------------------------------------------

export async function uploadPhoto(file: File): Promise<{ url: string; key: string }> {
  const res = await fetch(`${API_URL}/api/photo`, {
    method: "POST",
    body: file,
    credentials: "include",
  });
  if (!res.ok) throw new Error("Photo upload failed");
  return res.json() as Promise<{ url: string; key: string }>;
}

export async function deletePhoto(key: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/photo?key=${encodeURIComponent(key)}`, {
    method: "DELETE",
    credentials: "include",
  });
  if (!res.ok) throw new Error("Photo delete failed");
}

// ---------------------------------------------------------------------------
// Base64 Photo Migration
// ---------------------------------------------------------------------------

async function migrateBase64Photos(uid: string, photos: string[]): Promise<string[]> {
  const migrated: string[] = [];
  for (const p of photos) {
    if (typeof p === "string" && p.startsWith("data:")) {
      try {
        const res = await fetch(p);
        const blob = await res.blob();
        const file = new File([blob], `photo-${Date.now()}.jpg`, { type: blob.type });
        const { url } = await uploadPhoto(file);
        migrated.push(url);
      } catch {
        migrated.push(p); // Keep original on failure
      }
    } else {
      migrated.push(p);
    }
  }
  return migrated;
}

// ---------------------------------------------------------------------------
// E2EE Key Management (local only, no server changes)
// ---------------------------------------------------------------------------

export async function ensureE2EEKeys(uid: string, existingPublicKey?: string): Promise<{ publicKey: string; privateKey: CryptoKey }> {
  if (existingPublicKey) {
    const privateKey = await getStoredPrivateKey(uid);
    if (privateKey) return { publicKey: existingPublicKey, privateKey };
  }
  const { publicKey, privateKey } = await generateKeyPair();
  await storePrivateKey(uid, privateKey);
  await updateProfile(uid, { publicKey });
  return { publicKey, privateKey };
}

export async function encryptForRecipient(recipientPublicKey: string, content: string): Promise<string> {
  return encryptMessage(recipientPublicKey, content);
}

export async function decryptMessageContent(ciphertext: string, recipientUid: string): Promise<string> {
  const privateKey = await getStoredPrivateKey(recipientUid);
  if (!privateKey) throw new Error("No private key");
  return decryptMessage(privateKey, ciphertext);
}

// ---------------------------------------------------------------------------
// Premium / Billing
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
// Admin
// ---------------------------------------------------------------------------

export async function getAdminStats(): Promise<any> {
  const res = await apiFetch("/api/admin/stats");
  if (!res.ok) throw new Error("Failed to load admin stats");
  return res.json();
}

export async function getAdminProfiles(limit = 100, offset = 0): Promise<any[]> {
  const res = await apiFetch(`/api/admin/profiles?limit=${limit}&offset=${offset}`);
  if (!res.ok) throw new Error("Failed to load profiles");
  const data = (await res.json()) as { profiles: any[] };
  return data.profiles || [];
}

export async function getAdminUserDetail(uid: string): Promise<any> {
  const res = await apiFetch(`/api/admin/user-detail?uid=${encodeURIComponent(uid)}`);
  if (!res.ok) throw new Error("Failed to load user detail");
  return res.json();
}

// ---------------------------------------------------------------------------
// Push Notifications
// ---------------------------------------------------------------------------

export async function registerForPushNotifications(uid: string): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) return;

  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY || ""),
    });

    await apiFetch("/api/profile", {
      method: "POST",
      body: JSON.stringify({ pushSubscription: JSON.stringify(subscription) }),
    });
  } catch {
    // Ignore - push is optional
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}