// ---------------------------------------------------------------------------
// Product events → POST /api/events
// ---------------------------------------------------------------------------
// Product telemetry is best-effort for the UI, but delivery is durable across
// short offline periods and reloads. Event IDs make retries idempotent at the
// server. Only bounded, non-content metadata is persisted in this outbox.
// ---------------------------------------------------------------------------

import { useAppStore } from "./store";

const API_URL = (process.env.NEXT_PUBLIC_API_URL || "https://api.meetzo.online").replace(/\/+$/, "");
const OUTBOX_KEY = "meetzo:product-event-outbox:v1";
const FLUSH_AT = 12;
const FLUSH_MS = 8_000;
const MAX_QUEUE = 240;
const MAX_BATCH = 20;
const MAX_EVENT_AGE_MS = 7 * 24 * 60 * 60 * 1_000;
const MAX_DATA_BYTES = 1_800;

interface QueuedEvent {
  id: string;
  name: string;
  page?: string;
  locale?: string;
  data: Record<string, unknown>;
  createdAt: number;
  ownerUid: string | null;
}

let timer: ReturnType<typeof setTimeout> | null = null;
let lifecycleInstalled = false;
let flushInFlight = false;
let retryCount = 0;

function createEventId(): string {
  try {
    if (typeof globalThis.crypto?.randomUUID === "function") return globalThis.crypto.randomUUID();
  } catch { /* use the local fallback below */ }
  const bytes = new Uint8Array(16);
  try { globalThis.crypto?.getRandomValues(bytes); } catch {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function sanitizeDataValue(value: unknown, depth: number, budget: { keys: number }): unknown {
  if (depth > 2) return undefined;
  if (typeof value === "string") return value.slice(0, 160);
  if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) return value;
  if (Array.isArray(value)) return value.slice(0, 10).map((item) => sanitizeDataValue(item, depth + 1, budget)).filter((item) => item !== undefined);
  if (!value || typeof value !== "object") return undefined;

  const blockedKey = /(^|[^a-z])(email|phone|mobile|password|secret|token|authorization|cookie|message|content|text|answer|note|bio|address|location|latitude|longitude|coordinates?|query|search|first.?name|last.?name|display.?name|username)([^a-z]|$)/i;
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (budget.keys <= 0) break;
    budget.keys -= 1;
    const cleanKey = key.trim().slice(0, 48);
    const normalizedKey = cleanKey.replace(/([a-z0-9])([A-Z])/g, "$1_$2");
    if (!cleanKey || ["__proto__", "prototype", "constructor"].includes(cleanKey) || blockedKey.test(normalizedKey)) continue;
    const cleanValue = sanitizeDataValue(item, depth + 1, budget);
    if (cleanValue !== undefined) result[cleanKey] = cleanValue;
  }
  return result;
}

/** Keep event metadata small and exclude fields that commonly contain private user content. */
function sanitizeData(data?: Record<string, unknown>): Record<string, unknown> {
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  const clean = sanitizeDataValue(data, 0, { keys: 40 });
  if (!clean || typeof clean !== "object" || Array.isArray(clean)) return {};
  try {
    const serialized = JSON.stringify(clean);
    return new TextEncoder().encode(serialized).byteLength <= MAX_DATA_BYTES ? clean as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function isValidEvent(value: unknown): value is QueuedEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Partial<QueuedEvent>;
  return typeof event.id === "string" && /^[a-f0-9-]{36}$/i.test(event.id)
    && typeof event.name === "string" && /^[a-z0-9][a-z0-9_.:-]{0,59}$/i.test(event.name)
    && typeof event.createdAt === "number" && Number.isFinite(event.createdAt)
    && event.createdAt <= Date.now() + 30_000 && Date.now() - event.createdAt <= MAX_EVENT_AGE_MS
    && (event.ownerUid === null || (typeof event.ownerUid === "string" && event.ownerUid.length <= 128))
    && Boolean(event.data) && typeof event.data === "object" && !Array.isArray(event.data);
}

function loadOutbox(): QueuedEvent[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(OUTBOX_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter(isValidEvent).slice(-MAX_QUEUE) : [];
  } catch {
    return [];
  }
}

const queue: QueuedEvent[] = loadOutbox();

function persistOutbox(): void {
  if (typeof window === "undefined") return;
  try {
    const cutoff = Date.now() - MAX_EVENT_AGE_MS;
    for (let i = queue.length - 1; i >= 0; i -= 1) {
      if (queue[i].createdAt < cutoff) queue.splice(i, 1);
    }
    window.localStorage.setItem(OUTBOX_KEY, JSON.stringify(queue.slice(-MAX_QUEUE)));
  } catch {
    // Quota or privacy-mode failures leave the in-memory queue available.
  }
}

function currentPath(): string {
  try {
    const path = window.location.pathname;
    if (!path.startsWith("/") || path.startsWith("//") || /[?#\u0000-\u001f]/.test(path)) return "";
    return path.split("/").map((segment) => segment.length >= 24 || segment.includes("@") ? ":id" : segment).join("/").slice(0, 120);
  } catch {
    return "";
  }
}

/** The `[locale]` segment of the route, so one endpoint serves every language. */
function currentLocale(): string {
  const first = currentPath().split("/")[1] || "";
  return /^[a-z]{2}(?:-[a-z]{2,4})?$/i.test(first) ? first.toLowerCase() : "";
}

function token(): string | null {
  try {
    return useAppStore.getState().idToken;
  } catch {
    return null;
  }
}

/** Bind queued events to the account that generated them, without persisting its bearer token. */
function tokenUid(): string | null {
  const bearer = token();
  if (!bearer) return null;
  try {
    const payload = bearer.split(".")[1];
    if (!payload) return null;
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const parsed = JSON.parse(atob(normalized + "=".repeat((4 - normalized.length % 4) % 4))) as { uid?: unknown };
    return typeof parsed.uid === "string" && parsed.uid.length <= 128 ? parsed.uid : null;
  } catch {
    return null;
  }
}

function retryDelay(): number {
  return Math.min(120_000, 5_000 * 2 ** Math.min(retryCount, 5));
}

async function flush(keepalive = false): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (flushInFlight || queue.length === 0 || typeof window === "undefined") return;

  const activeUid = tokenUid();
  const batch = queue.filter((event) => event.ownerUid === activeUid).slice(0, MAX_BATCH);
  if (batch.length === 0) return;

  flushInFlight = true;
  const bearer = activeUid ? token() : null;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (bearer) headers.Authorization = `Bearer ${bearer}`;

  try {
    const response = await fetch(`${API_URL}/api/events`, {
      method: "POST",
      headers,
      credentials: "include",
      body: JSON.stringify({ events: batch.map((event) => ({
        id: event.id, name: event.name, page: event.page, locale: event.locale, data: event.data,
      })) }),
      keepalive,
      // A stuck telemetry call must never hold the page open.
      signal: keepalive ? undefined : AbortSignal.timeout(10_000),
    });
    const result = await response.json().catch(() => ({})) as { ok?: boolean; throttled?: boolean };
    if (!response.ok || result.ok !== true || result.throttled) throw new Error("Telemetry batch was not accepted");

    const sentIds = new Set(batch.map((event) => event.id));
    for (let i = queue.length - 1; i >= 0; i -= 1) {
      if (sentIds.has(queue[i].id)) queue.splice(i, 1);
    }
    retryCount = 0;
    persistOutbox();
  } catch {
    retryCount += 1;
    persistOutbox();
  } finally {
    flushInFlight = false;
    if (queue.some((event) => event.ownerUid === tokenUid())) schedule(retryCount > 0 ? retryDelay() : 25);
  }
}

function schedule(delay = FLUSH_MS): void {
  if (!timer) timer = setTimeout(() => void flush(), delay);
}

/** Records one product event. Safe to call during render; a no-op on the server. */
export function track(name: string, data?: Record<string, unknown>): void {
  if (typeof window === "undefined" || !/^[a-z0-9][a-z0-9_.:-]{0,59}$/i.test(name)) return;

  queue.push({
    id: createEventId(),
    name,
    page: currentPath(),
    locale: currentLocale() || undefined,
    data: sanitizeData(data),
    createdAt: Date.now(),
    ownerUid: tokenUid(),
  });
  if (queue.length > MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE);
  persistOutbox();
  if (queue.length >= FLUSH_AT) void flush();
  else schedule();

  installLifecycle();
}

/** One event per app load supplies a denominator for core conversion funnels. */
let sessionRecorded = false;
export function trackSessionStart(): void {
  if (typeof window === "undefined" || sessionRecorded) return;
  sessionRecorded = true;
  track("session_start", {
    platform: navigator.userAgent.includes("wv") || navigator.userAgent.includes("Capacitor") ? "native" : "web",
  });
}

/** Keep the last events of a session and retry the durable outbox when online. */
function installLifecycle(): void {
  if (lifecycleInstalled || typeof window === "undefined") return;
  lifecycleInstalled = true;
  const onHide = () => void flush(true);
  window.addEventListener("pagehide", onHide);
  window.addEventListener("online", () => void flush());
  useAppStore.subscribe((state, previous) => {
    if (state.idToken !== previous.idToken) void flush();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") onHide();
  });
}

if (typeof window !== "undefined") {
  if (queue.length > 0) schedule(1_000);
  // Deferred so importing the module during prerender cannot emit an event.
  queueMicrotask(() => trackSessionStart());
}
