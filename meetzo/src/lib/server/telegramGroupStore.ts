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
}

export const DEFAULT_GROUP_SETTINGS: GroupSettings = {
  enabled: true,
  links: "strict",
  allowlist: ["meetzo.online", "t.me", "telegram.me"],
  shortenersBlocked: true,
  forwardsBlocked: true,
  filesBlocked: true,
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
  settings: GroupSettings;
}

export async function getGroup(chatId: string, title = ""): Promise<GroupRecord> {
  try {
    const res = await internalFetch(`/api/internal/telegram-group?chatId=${encodeURIComponent(chatId)}`);
    if (!res.ok) return { found: false, settings: { ...DEFAULT_GROUP_SETTINGS } };
    const data = (await res.json()) as { found?: boolean; title?: string; settings?: Partial<GroupSettings> };
    if (!data.found) {
      await internalFetch("/api/internal/telegram-group", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chatId, title }),
      }).catch(() => {});
      return { found: true, title, settings: { ...DEFAULT_GROUP_SETTINGS } };
    }
    return { found: true, title: data.title, settings: { ...DEFAULT_GROUP_SETTINGS, ...(data.settings || {}) } };
  } catch {
    return { found: false, settings: { ...DEFAULT_GROUP_SETTINGS } };
  }
}

export async function saveGroup(chatId: string, patch: Partial<GroupSettings>, title = ""): Promise<GroupSettings> {
  const res = await internalFetch("/api/internal/telegram-group", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chatId, title, patch }),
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
