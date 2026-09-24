// Server-only store for the Telegram Group Manager (dating-independent).
// Per-group config + warns/flood/captcha/modlog via the API worker's
// internal endpoints. Never import from client components.

const API_URL = () => (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "");
const INTERNAL_SECRET = () => process.env.INTERNAL_SECRET || "";

export interface GroupFilter {
  keyword: string;
  reply: string;
}

export interface GroupSettings {
  enabled: boolean;
  links: "strict" | "off";
  allowlist: string[];
  shortenersBlocked: boolean;
  forwardsBlocked: boolean;
  filesBlocked: boolean;
  stickersBlocked: boolean;
  gifsBlocked: boolean;
  voiceBlocked: boolean;
  floodMax: number;
  floodSecs: number;
  floodMuteMin: number;
  words: string[];
  captcha: boolean;
  captchaSecs: number;
  welcome: string;
  rules: string;
  warnMuteAt: number;
  warnBanAt: number;
  nightStart: string;
  nightEnd: string;
  logChannel: string;
  filters: GroupFilter[];
  giveawayActive: string | null;
  giveawayEntries: string[];
  // Anti-raid: join-rate threshold that force-enables the captcha gate.
  raidMax: number;
  raidSecs: number;
  // Federation-lite: shared global-ban list managed by group creators.
  federation: boolean;
}

export const DEFAULT_GROUP_SETTINGS: GroupSettings = {
  enabled: true,
  links: "strict",
  allowlist: ["meetzo.online", "t.me", "telegram.me"],
  shortenersBlocked: true,
  forwardsBlocked: true,
  filesBlocked: true,
  stickersBlocked: false,
  gifsBlocked: false,
  voiceBlocked: false,
  floodMax: 5,
  floodSecs: 10,
  floodMuteMin: 10,
  words: [],
  captcha: true,
  captchaSecs: 120,
  welcome: "Welcome! 👋 Please tap the button below within 2 minutes to prove you're human, then read /rules.",
  rules: "Be kind. No spam, no links, no adult content. 3 warnings = mute.",
  warnMuteAt: 3,
  warnBanAt: 5,
  nightStart: "",
  nightEnd: "",
  logChannel: "",
  filters: [],
  giveawayActive: null,
  giveawayEntries: [],
  raidMax: 20,
  raidSecs: 60,
  federation: true,
};

async function internalFetch(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${API_URL()}${path}`, {
    ...init,
    headers: { "x-internal-secret": INTERNAL_SECRET(), ...(init.headers || {}) },
  });
}

export interface GroupRecord {
  found: boolean;
  title?: string;
  ownerId?: string;
  gtype?: string;
  memberCount?: number;
  settings: GroupSettings;
}

export async function getGroup(chatId: string, title = ""): Promise<GroupRecord> {
  try {
    const res = await internalFetch(`/api/internal/telegram-group?chatId=${encodeURIComponent(chatId)}`);
    if (!res.ok) return { found: false, settings: { ...DEFAULT_GROUP_SETTINGS } };
    const data = (await res.json()) as { found?: boolean; title?: string; ownerId?: string; gtype?: string; memberCount?: number; settings?: Partial<GroupSettings> };
    if (!data.found) {
      await internalFetch("/api/internal/telegram-group", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chatId, title }),
      }).catch(() => {});
      return { found: true, title, settings: { ...DEFAULT_GROUP_SETTINGS } };
    }
    return { found: true, title: data.title, ownerId: data.ownerId, gtype: data.gtype, memberCount: data.memberCount, settings: { ...DEFAULT_GROUP_SETTINGS, ...(data.settings || {}) } };
  } catch {
    return { found: false, settings: { ...DEFAULT_GROUP_SETTINGS } };
  }
}

export async function saveGroup(chatId: string, patch: Partial<GroupSettings>, title = "", meta?: { ownerId?: string; gtype?: string; memberCount?: number }): Promise<GroupSettings> {
  const res = await internalFetch("/api/internal/telegram-group", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chatId, title, patch, ...(meta || {}) }),
  });
  if (!res.ok) throw new Error(`Group save failed (${res.status})`);
  const data = (await res.json()) as { settings?: Partial<GroupSettings> };
  return { ...DEFAULT_GROUP_SETTINGS, ...(data.settings || {}) };
}

export interface WarnRow {
  id: number;
  reason: string;
  by_uid: string;
  created_at: string;
}

export async function getWarns(chatId: string, userId: string): Promise<{ warns: WarnRow[]; count: number }> {
  try {
    const res = await internalFetch(`/api/internal/telegram-warns?chatId=${encodeURIComponent(chatId)}&userId=${encodeURIComponent(userId)}`);
    if (!res.ok) return { warns: [], count: 0 };
    return (await res.json()) as { warns: WarnRow[]; count: number };
  } catch {
    return { warns: [], count: 0 };
  }
}

export async function addWarn(chatId: string, userId: string, reason: string, byUid: string): Promise<number> {
  const res = await internalFetch("/api/internal/telegram-warns", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chatId, userId, reason, byUid }),
  });
  if (!res.ok) throw new Error(`Warn failed (${res.status})`);
  const data = (await res.json()) as { count?: number };
  return data.count || 0;
}

export async function clearWarns(chatId: string, userId: string): Promise<void> {
  await internalFetch(`/api/internal/telegram-warns?chatId=${encodeURIComponent(chatId)}&userId=${encodeURIComponent(userId)}`, {
    method: "DELETE",
  }).catch(() => {});
}

export async function getFloodHits(chatId: string, userId: string): Promise<number[]> {
  try {
    const res = await internalFetch(`/api/internal/telegram-flood?chatId=${encodeURIComponent(chatId)}&userId=${encodeURIComponent(userId)}`);
    if (!res.ok) return [];
    const data = (await res.json()) as { hits?: number[] };
    return Array.isArray(data.hits) ? data.hits : [];
  } catch {
    return [];
  }
}

export async function setFloodHits(chatId: string, userId: string, hits: number[]): Promise<void> {
  await internalFetch("/api/internal/telegram-flood", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chatId, userId, hits }),
  }).catch(() => {});
}

export async function setCaptcha(chatId: string, userId: string, msgId: number | null, expiresAt: string): Promise<void> {
  await internalFetch("/api/internal/telegram-captcha", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chatId, userId, msgId, expiresAt }),
  }).catch(() => {});
}

export async function clearCaptcha(chatId: string, userId: string): Promise<void> {
  await internalFetch(`/api/internal/telegram-captcha?chatId=${encodeURIComponent(chatId)}&userId=${encodeURIComponent(userId)}`, {
    method: "DELETE",
  }).catch(() => {});
}

export async function logMod(chatId: string, action: string, targetUid = "", byUid = "", detail = ""): Promise<void> {
  await internalFetch("/api/internal/telegram-modlog", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chatId, action, targetUid, byUid, detail }),
  }).catch(() => {});
}

export interface ModRow {
  action: string;
  target_uid: string;
  by_uid: string;
  detail: string;
  created_at: string;
}

export async function getModLog(chatId: string, limit = 10): Promise<ModRow[]> {
  try {
    const res = await internalFetch(`/api/internal/telegram-modlog?chatId=${encodeURIComponent(chatId)}&limit=${limit}`);
    if (!res.ok) return [];
    return (await res.json()) as ModRow[];
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Multi-group / multi-account scale layer
// ---------------------------------------------------------------------------

export interface GroupSummary {
  chatId: string;
  title: string;
  type: string;
  memberCount: number;
  enabled: boolean;
  role: string;
}

/** Groups where this Telegram user is owner or a listed admin (DB-only). */
export async function listMyGroups(userId: string, cursor = "", limit = 8): Promise<{ groups: GroupSummary[]; nextCursor: string }> {
  try {
    const params = new URLSearchParams({ userId, limit: String(limit) });
    if (cursor) params.set("cursor", cursor);
    const res = await internalFetch(`/api/internal/telegram-group/list?${params.toString()}`);
    if (!res.ok) return { groups: [], nextCursor: "" };
    return (await res.json()) as { groups: GroupSummary[]; nextCursor: string };
  } catch {
    return { groups: [], nextCursor: "" };
  }
}

export interface AdminRosterEntry {
  id: number;
  status: string;
  firstName: string;
  username: string;
}

/** Sync the cached roster. mode="replace" = full snapshot, "merge" = upsert only. */
export async function syncGroupAdmins(chatId: string, admins: AdminRosterEntry[], mode: "merge" | "replace" = "merge"): Promise<number> {
  try {
    const res = await internalFetch("/api/internal/telegram-group/admins", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chatId, admins, mode }),
    });
    if (!res.ok) return 0;
    const data = (await res.json()) as { count?: number };
    return data.count || 0;
  } catch {
    return 0;
  }
}

/** Remove one user from the cached roster (demote / leave / kick). */
export async function removeGroupAdmin(chatId: string, userId: string): Promise<void> {
  await internalFetch(`/api/internal/telegram-group/admins?chatId=${encodeURIComponent(chatId)}&userId=${encodeURIComponent(userId)}`, {
    method: "DELETE",
  }).catch(() => {});
}

export async function getGroupAdmins(chatId: string): Promise<{ admins: AdminRosterEntry[]; syncedAt: number }> {
  try {
    const res = await internalFetch(`/api/internal/telegram-group/admins?chatId=${encodeURIComponent(chatId)}`);
    if (!res.ok) return { admins: [], syncedAt: 0 };
    return (await res.json()) as { admins: AdminRosterEntry[]; syncedAt: number };
  } catch {
    return { admins: [], syncedAt: 0 };
  }
}

export async function isCachedGroupAdmin(chatId: string, userId: string): Promise<{ admin: boolean; status: string; syncedAt: number }> {
  try {
    const res = await internalFetch(`/api/internal/telegram-admin-check?chatId=${encodeURIComponent(chatId)}&userId=${encodeURIComponent(userId)}`);
    if (!res.ok) return { admin: false, status: "", syncedAt: 0 };
    const data = (await res.json()) as { admin?: boolean; status?: string; syncedAt?: number };
    return { admin: Boolean(data.admin), status: data.status || "", syncedAt: data.syncedAt || 0 };
  } catch {
    return { admin: false, status: "", syncedAt: 0 };
  }
}

/** true = this update was already processed (Telegram retry). Fail-open. */
export async function markUpdateSeen(updateId: number, chatId = ""): Promise<boolean> {
  try {
    const res = await internalFetch("/api/internal/telegram-dedupe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ updateId, chatId }),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { duplicate?: boolean };
    return Boolean(data.duplicate);
  } catch {
    return false;
  }
}

/** One atomic counter increment per processed update. */
export async function bumpGroupStats(chatId: string, inc: Record<string, number>): Promise<void> {
  try {
    await internalFetch("/api/internal/telegram-stats", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chatId, inc }),
    });
  } catch {
    /* counters are best-effort */
  }
}

export interface GroupStats {
  joins: number; leaves: number; messages: number; commands: number;
  spam_blocked: number; flood_mutes: number; captchas_passed: number;
  captchas_kicked: number; warns: number; bans: number;
}

export async function getGroupStats(chatId: string): Promise<GroupStats | null> {
  try {
    const res = await internalFetch(`/api/internal/telegram-stats?chatId=${encodeURIComponent(chatId)}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { found?: boolean; stats?: GroupStats };
    return data.found ? (data.stats || null) : null;
  } catch {
    return null;
  }
}

/** Record joins and return the rolling-window count (anti-raid input). */
export async function recordJoins(chatId: string, userIds: string[], windowSecs = 60): Promise<number> {
  try {
    const res = await internalFetch("/api/internal/telegram-group/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chatId, userIds, windowSecs }),
    });
    if (!res.ok) return 0;
    const data = (await res.json()) as { recent?: number };
    return data.recent || 0;
  } catch {
    return 0;
  }
}

// ── Local bans (per group) ──────────────────────────────────────────────────

export interface BanRow {
  user_id: string;
  reason: string;
  by_uid: string;
  until: number | null;
  created_at: number;
}

export async function banUser(chatId: string, userId: string, reason = "", byUid = "", until?: number | null): Promise<void> {
  await internalFetch("/api/internal/telegram-bans", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chatId, userId, reason, byUid, until: until ?? null }),
  }).catch(() => {});
}

export async function unbanUser(chatId: string, userId: string): Promise<void> {
  await internalFetch(`/api/internal/telegram-bans?chatId=${encodeURIComponent(chatId)}&userId=${encodeURIComponent(userId)}`, {
    method: "DELETE",
  }).catch(() => {});
}

export async function isUserBanned(chatId: string, userId: string): Promise<{ banned: boolean; reason: string; until: number | null }> {
  try {
    const res = await internalFetch(`/api/internal/telegram-bans?chatId=${encodeURIComponent(chatId)}&userId=${encodeURIComponent(userId)}`);
    if (!res.ok) return { banned: false, reason: "", until: null };
    const data = (await res.json()) as { banned?: boolean; reason?: string; until?: number | null };
    return { banned: Boolean(data.banned), reason: data.reason || "", until: data.until ?? null };
  } catch {
    return { banned: false, reason: "", until: null };
  }
}

export async function listBans(chatId: string, limit = 10): Promise<BanRow[]> {
  try {
    const res = await internalFetch(`/api/internal/telegram-bans/list?chatId=${encodeURIComponent(chatId)}&limit=${limit}`);
    if (!res.ok) return [];
    return (await res.json()) as BanRow[];
  } catch {
    return [];
  }
}

// ── Global bans (federation-lite, creator-managed) ──────────────────────────

export async function gbanUser(userId: string, reason = "", byUid = ""): Promise<void> {
  await internalFetch("/api/internal/telegram-gban", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId, reason, byUid }),
  }).catch(() => {});
}

export async function ungbanUser(userId: string): Promise<void> {
  await internalFetch(`/api/internal/telegram-gban?userId=${encodeURIComponent(userId)}`, {
    method: "DELETE",
  }).catch(() => {});
}

export async function isUserGbanned(userId: string): Promise<{ banned: boolean; reason: string }> {
  try {
    const res = await internalFetch(`/api/internal/telegram-gban?userId=${encodeURIComponent(userId)}`);
    if (!res.ok) return { banned: false, reason: "" };
    const data = (await res.json()) as { banned?: boolean; reason?: string };
    return { banned: Boolean(data.banned), reason: data.reason || "" };
  } catch {
    return { banned: false, reason: "" };
  }
}

export interface GbanRow {
  user_id: string;
  reason: string;
  by_uid: string;
  created_at: number;
}

export async function listGbans(limit = 20): Promise<GbanRow[]> {
  try {
    const res = await internalFetch(`/api/internal/telegram-gban/list?limit=${limit}`);
    if (!res.ok) return [];
    return (await res.json()) as GbanRow[];
  } catch {
    return [];
  }
}
