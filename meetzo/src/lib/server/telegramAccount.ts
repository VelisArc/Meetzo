// Server-only bridge between the Telegram chat bot and the Meetzo backend.
// The bot reuses the exact same Cloudflare Worker API as the web app, so a
// Telegram account and a web account are the same account and data — same
// profiles, same swipes, same matches. Never import from client components.

import { getAdminAuth } from "@/lib/firebaseAdmin";
import { countries } from "@/lib/countries";

const API_URL = () => (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "");
const INTERNAL_SECRET = () => process.env.INTERNAL_SECRET || "";
const FIREBASE_API_KEY = () => process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "";

// ---------------------------------------------------------------------------
// Profile shape (subset the bot reads/writes)
// ---------------------------------------------------------------------------

export interface BotProfile {
  uid: string;
  fullName: string;
  age: number | null;
  gender: string | null;
  lookingFor: string;
  ageMin: number | null;
  ageMax: number | null;
  bio: string;
  location: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  interests: string[];
  languages: string[];
  favorites?: string[];
  height?: number | null;
  smoking?: string;
  drinking?: string;
  exercise?: string;
  diet?: string;
  kids?: string;
  politics?: string;
  religion?: string;
  ethnicity?: string;
  zodiac?: string;
  incognito?: boolean;
  occupation?: string;
  education?: string;
  verified?: string;
  distanceKm?: number | null;
  referralCode?: string | null;
  photos: string[];
  telegramId?: string | null;
  telegramUsername?: string | null;
  telegramVisible?: boolean;
  lastSeenAt?: string | null;
  likesRemaining?: number;
  planTier?: string;
  premiumStatus?: string;
  premiumExpiresAt?: string | null;
  superLikesRemaining?: number | null;
  boostActive?: boolean;
  complimentsRemaining?: number | null;
}

export interface BotFilters {
  gender?: "woman" | "man" | "everyone";
  minAge?: number;
  maxAge?: number;
  maxDistanceKm?: number;
  country?: string;
  verifiedOnly?: boolean;
  education?: string;
}

export function isProfileComplete(p: BotProfile | null): p is BotProfile {
  if (!p) return false;
  return Boolean(
    p.fullName &&
    p.age &&
    p.age >= 18 &&
    p.gender &&
    p.ageMin != null &&
    p.ageMax != null &&
    (p.city || p.location) &&
    isKnownCountry(p.location) &&
    p.photos &&
    p.photos.length > 0 &&
    p.languages &&
    p.languages.length > 0,
  );
}

// Same normalization as the web LocationStep so typed countries always
// match the canonical list (aliases, UK/USA/UAE, substring fallback).
export function matchCountryName(detected: string): string {
  if (!detected) return "";
  const dLower = detected.trim().toLowerCase();
  const exact = countries.find((c) => c.toLowerCase() === dLower);
  if (exact) return exact;
  if (dLower.includes("united states") || dLower === "usa" || dLower === "us") return "United States";
  if (dLower.includes("united kingdom") || dLower === "uk" || dLower === "great britain" || dLower === "england") return "United Kingdom";
  if (dLower.includes("emirates") || dLower === "uae") return "United Arab Emirates";
  if (dLower.includes("russia")) return "Russia";
  if (dLower.includes("vietnam") || dLower.includes("viet nam")) return "Vietnam";
  if (dLower.includes("korea") && !dLower.includes("north")) return "South Korea";
  const partial = countries.find((c) => dLower.includes(c.toLowerCase()) || c.toLowerCase().includes(dLower));
  if (partial) return partial;
  return "";
}

export function isKnownCountry(value: string | undefined | null): boolean {
  if (!value) return false;
  return matchCountryName(value) !== "";
}

// Same provider strategy as web (BigDataCloud client API, no key).
// Fail-open: returns null when the lookup fails so onboarding never blocks.
export async function reverseGeocodeCountry(lat: number, lon: number): Promise<string | null> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`,
      { signal: ctrl.signal },
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as { countryName?: string };
    return data.countryName || null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Durable conversation state (Cloudflare D1 `telegram_state` table)
// ---------------------------------------------------------------------------

export interface OnboardingDraft {
  fullName?: string;
  age?: number;
  gender?: string;
  lookingFor?: string;
  ageMin?: number | null;
  ageMax?: number | null;
  city?: string;
  location?: string;
  latitude?: number | null;
  longitude?: number | null;
  photos?: string[];
  bio?: string;
  interests?: string[];
  favorites?: string[];
  languages?: string[];
  occupation?: string;
  education?: string;
  telegramVisible?: boolean;
}

export interface BotState {
  step: string;
  // Telegram user id of the chat owner. Always (re)set by the engine on
  // every update — never trust a cached value across accounts.
  tgId?: string;
  chatId?: number;
  uid?: string;
  idToken?: string;
  tokenExp?: number;
  draft?: OnboardingDraft;
  lastSuggestionUid?: string;
  loginEmail?: string;
  loginResendAt?: number;
  regEmail?: string;
  regResendAt?: number;
  // Password chosen during Telegram sign-up, encrypted at rest with the
  // server key. The Firebase account is only created AFTER the email OTP is
  // verified (prevents pre-hijacking of an email the bot user doesn't own).
  regPasswordEnc?: string;
  editField?: string;
  filters?: BotFilters;
  pendingCountry?: string;
  lastUpdateId?: number;
  loggedOut?: boolean;
  // Map-pin points arrive without accuracy: hold them for explicit confirm.
  pendingLat?: number;
  pendingLon?: number;
  // In-Telegram match chat: when set (and step is idle), free text/photos
  // are relayed to the match partner inside this same bot chat.
  activeChatUid?: string;
  activeMatchId?: string;
  chatSentAt?: number[];
  // Bot presence: last time this Telegram user interacted with the bot.
  lastBotSeen?: number;
  lastSeenTouch?: number;
}

const DEFAULT_STATE: BotState = { step: "idle" };

async function internalFetch(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${API_URL()}${path}`, {
    ...init,
    headers: { "x-internal-secret": INTERNAL_SECRET(), ...(init.headers || {}) },
  });
}

export async function getBotState(telegramId: string): Promise<BotState> {
  try {
    const res = await internalFetch(`/api/internal/telegram-state?telegramId=${encodeURIComponent(telegramId)}`);
    if (!res.ok) return { ...DEFAULT_STATE };
    const data = (await res.json()) as { found?: boolean; state?: BotState };
    if (!data.found || !data.state || typeof data.state !== "object") return { ...DEFAULT_STATE };
    return { ...DEFAULT_STATE, ...data.state };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export async function setBotState(telegramId: string, state: BotState): Promise<void> {
  try {
    await internalFetch("/api/internal/telegram-state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ telegramId, state }),
    });
  } catch (err) {
    console.error("Telegram state save failed:", err);
  }
}

// ---------------------------------------------------------------------------
// Identity: Firebase custom token -> ID token (cached in state)
// ---------------------------------------------------------------------------

export async function getOrCreateFirebaseUser(uid: string, displayName: string): Promise<void> {
  const adminAuth = await getAdminAuth("telegram-bot");
  try {
    await adminAuth.getUser(uid);
    await adminAuth.updateUser(uid, { displayName }).catch(() => {});
  } catch {
    await adminAuth.createUser({ uid, displayName });
  }
}

async function exchangeCustomToken(customToken: string): Promise<{ idToken: string; expiresIn: number }> {
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${FIREBASE_API_KEY()}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: customToken, returnSecureToken: true }),
    },
  );
  const data = (await res.json()) as { idToken?: string; expiresIn?: string; error?: { message?: string } };
  if (!res.ok || !data.idToken) {
    throw new Error(`Token exchange failed: ${data.error?.message || res.status}`);
  }
  return { idToken: data.idToken, expiresIn: Number(data.expiresIn || 3600) };
}

// Returns a fresh Firebase ID token for the state's uid, using the cache
// when it is still valid. Set forceRefresh to bypass the cache.
export async function ensureIdToken(state: BotState, forceRefresh = false): Promise<string> {
  if (!state.uid) throw new Error("No linked account");
  if (!forceRefresh && state.idToken && state.tokenExp && state.tokenExp - Date.now() > 120_000) {
    return state.idToken;
  }
  const adminAuth = await getAdminAuth("telegram-bot");
  const customToken = await adminAuth.createCustomToken(state.uid, { via: "telegram-bot" });
  const { idToken, expiresIn } = await exchangeCustomToken(customToken);
  state.idToken = idToken;
  state.tokenExp = Date.now() + Math.max(600, expiresIn - 300) * 1000;
  return idToken;
}

// ---------------------------------------------------------------------------
// Worker API calls (same endpoints the web app uses)
// ---------------------------------------------------------------------------

async function authedFetch(state: BotState, path: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const token = await ensureIdToken(state);
  let res = await fetch(`${API_URL()}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) },
  });
  if (res.status === 401 && retry) {
    const fresh = await ensureIdToken(state, true);
    res = await fetch(`${API_URL()}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${fresh}`, ...(init.headers || {}) },
    });
  }
  return res;
}

export async function apiGet<T>(state: BotState, path: string): Promise<T> {
  const res = await authedFetch(state, path);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export async function apiPost<T>(state: BotState, path: string, body: unknown, contentType = "application/json"): Promise<T> {
  const isJson = contentType === "application/json";
  const res = await authedFetch(
    state,
    path,
    {
      method: "POST",
      headers: { "Content-Type": contentType },
      body: isJson ? JSON.stringify(body) : (body as BodyInit),
    },
  );
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export async function apiDelete<T>(state: BotState, path: string): Promise<T> {
  const res = await authedFetch(state, path, { method: "DELETE" });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

// Upload raw image bytes to R2 via the worker. Returns the public URL.
export async function uploadPhotoBytes(state: BotState, bytes: ArrayBuffer, ext: string): Promise<string> {
  const data = await apiPost<{ ok?: boolean; url?: string }>(
    state,
    `/api/photo?ext=${encodeURIComponent(ext)}`,
    bytes,
    "image/jpeg",
  );
  if (!data.url) throw new Error("Photo upload failed");
  return data.url;
}

// Resolve the Meetzo profile already linked to this Telegram id (if any).
export async function getLinkedProfile(telegramId: string): Promise<BotProfile | null> {
  try {
    const res = await internalFetch(`/api/internal/telegram-profile?telegramId=${encodeURIComponent(telegramId)}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { found?: boolean; profile?: BotProfile };
    if (!data.found || !data.profile) return null;
    return data.profile;
  } catch {
    return null;
  }
}

export interface TelegramContact {
  found: boolean;
  telegramId?: string;
  telegramUsername?: string | null;
  visible?: boolean;
  displayName?: string;
}

// Look up a match partner's Telegram contact. Call ONLY after confirming a
// mutual match — the worker never exposes this to strangers.
export async function getMatchContact(uid: string): Promise<TelegramContact> {
  try {
    const res = await internalFetch(`/api/internal/telegram-contact?uid=${encodeURIComponent(uid)}`);
    if (!res.ok) return { found: false };
    return (await res.json()) as TelegramContact;
  } catch {
    return { found: false };
  }
}

export function contactLink(contact: TelegramContact): string | null {
  if (!contact.found || !contact.visible || !contact.telegramUsername) return null;
  return `https://t.me/${contact.telegramUsername}`;
}

export interface QueuedChatMessage {
  id: number;
  matchId: string;
  senderUid: string;
  senderName: string;
  senderChatId: number | null;
  messageId: number | null;
  text: string;
  hasPhoto: boolean;
  createdAt: string;
}

// Store a chat message for a partner who hasn't opened the bot yet.
export async function queueChatMessage(input: {
  matchId: string; senderUid: string; senderName: string; recipientUid: string;
  senderChatId: number; messageId: number; text: string; hasPhoto: boolean;
}): Promise<void> {
  const res = await internalFetch("/api/internal/telegram-queue", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(data?.error || `Queue failed (${res.status})`);
  }
}

export async function getPendingMessages(uid: string): Promise<QueuedChatMessage[]> {
  try {
    const res = await internalFetch(`/api/internal/telegram-pending?uid=${encodeURIComponent(uid)}`);
    if (!res.ok) return [];
    return (await res.json()) as QueuedChatMessage[];
  } catch {
    return [];
  }
}

export async function markMessagesDelivered(ids: number[]): Promise<void> {
  if (!ids.length) return;
  try {
    await internalFetch("/api/internal/telegram-pending/delivered", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    });
  } catch (err) {
    console.error("Mark delivered failed:", err);
  }
}

// Move a Telegram link off any stale account so the current uid can claim
// it. Safe: the caller just proved email ownership (OTP) of the new
// account, and the telegram id itself proves the chat owner.
export async function unlinkStaleTelegram(telegramId: string, exceptUid: string): Promise<void> {
  const res = await internalFetch("/api/internal/telegram-unlink", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ telegramId, exceptUid }),
  });
  if (!res.ok) throw new Error(`Unlink failed (${res.status})`);
}

// Fully unlink a Telegram chat from its Meetzo account (bot /logout). The
// match + chat notification workers resolve their target chat from
// profiles.telegram_id, so a session-only logout would keep paging the chat
// with "it's a match" / "sent you a message" until the link is cleared here.
export async function disconnectTelegram(telegramId: string): Promise<void> {
  const res = await internalFetch("/api/internal/telegram-unlink", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ telegramId }),
  });
  if (!res.ok) throw new Error(`Disconnect failed (${res.status})`);
}
