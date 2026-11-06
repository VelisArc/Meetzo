// ---------------------------------------------------------------------------
// Product events → POST /api/events (the `events` table)
//
// This pipeline existed on the server and was never used: the only caller was a
// Cloudflare-worker helper, so the table stayed empty and the deck model had no
// behavioural signal to learn from. Swipes, sessions and checkout steps are what
// make the mutual-intent ranker smarter over time, so they have to be recorded
// from the app itself.
//
// Kept in step with meetzo-web/src/lib/track.ts — same event names, same shape —
// so the two clients feed one funnel instead of two incompatible ones. The only
// difference is where the bearer token comes from: a WebView has no usable
// session cookie, so it signs its telemetry with the access token from storage.
//
// Rules this file keeps to:
//   • fire-and-forget. Nothing here is awaited by a UI handler, and a failed
//     flush is dropped rather than retried into the user's face.
//   • batched. A 100-swipe session costs a handful of requests, not 100.
//   • no secrets, no message content, no coordinates. Uids are attached by the
//     server from the bearer token — the client never sends one.
// ---------------------------------------------------------------------------

import { useAppStore } from "./store";
import { getAccessToken } from "./session";

const API_URL = (process.env.NEXT_PUBLIC_API_URL || "https://api.meetzo.online").replace(/\/+$/, "");

interface QueuedEvent {
  name: string;
  page?: string;
  locale?: string;
  data?: Record<string, unknown>;
}

const FLUSH_AT = 12;
const FLUSH_MS = 8_000;
const MAX_QUEUE = 120;

const queue: QueuedEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let lifecycleInstalled = false;

function currentPath(): string {
  try {
    return window.location.pathname.slice(0, 120);
  } catch {
    return "";
  }
}

/** The `[locale]` segment of the route, so one endpoint serves every language. */
function currentLocale(): string {
  const first = currentPath().split("/")[1] || "";
  return /^[a-z]{2}(-[a-zA-Z]{2,4})?$/.test(first) ? first : "";
}

function token(): string | null {
  try {
    return getAccessToken() || useAppStore.getState().idToken;
  } catch {
    return null;
  }
}

async function flush(keepalive = false): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (queue.length === 0) return;
  if (typeof window === "undefined") return;

  const events = queue.splice(0, queue.length);
  const bearer = token();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (bearer) headers.Authorization = `Bearer ${bearer}`;

  try {
    await fetch(`${API_URL}/api/events`, {
      method: "POST",
      headers,
      credentials: "include",
      body: JSON.stringify({ events }),
      keepalive,
      // A stuck telemetry call must never hold the page open.
      signal: keepalive ? undefined : AbortSignal.timeout(10_000),
    });
  } catch {
    /* dropped: telemetry is not worth a retry storm */
  }
}

function schedule(): void {
  if (!timer) timer = setTimeout(() => void flush(), FLUSH_MS);
}

/**
 * Records one product event. Safe to call from anywhere, including during
 * render, and a no-op on the server during prerender.
 */
export function track(name: string, data?: Record<string, unknown>): void {
  if (typeof window === "undefined") return;
  if (!name) return;

  queue.push({ name, page: currentPath(), locale: currentLocale() || undefined, data });
  if (queue.length > MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE);
  if (queue.length >= FLUSH_AT) void flush();
  else schedule();

  installLifecycle();
}

/**
 * One event per app load. Gives a denominator for every funnel
 * (sessions → swipes → matches → upgrades) without a component having to
 * remember to report it.
 */
let sessionRecorded = false;
export function trackSessionStart(): void {
  if (typeof window === "undefined" || sessionRecorded) return;
  sessionRecorded = true;
  track("session_start", {
    platform: navigator.userAgent.includes("wv") || navigator.userAgent.includes("Capacitor") ? "native" : "web",
  });
}

/**
 * The last events of a session are the most interesting ones (the swipe that
 * ended a visit), so flush with `keepalive` when the page is going away.
 */
function installLifecycle(): void {
  if (lifecycleInstalled || typeof window === "undefined") return;
  lifecycleInstalled = true;
  const onHide = () => void flush(true);
  window.addEventListener("pagehide", onHide);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") onHide();
  });
}

if (typeof window !== "undefined") {
  // Deferred so the bundle that imports this file never pays for it at import
  // time, and so a module used in tests does not fire a request on load.
  queueMicrotask(() => trackSessionStart());
}
