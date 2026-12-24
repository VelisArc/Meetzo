"use client";

// "Last seen 2 hours ago" support for the chat header. Time parts are
// formatted per-locale; the sentence around them comes from i18n keys
// (chat.lastSeenJustNow / lastSeenMinutesAgo / lastSeenHoursAgo /
// lastSeenYesterday / lastSeenDate).

export const ONLINE_GRACE_MS = 90_000; // last_seen fresher than this ⇒ online
export const ACTIVE_RECENT_WINDOW_MS = 24 * 60 * 60 * 1000; // show active status only up to 24h

export type RecentActiveStatus =
  | { kind: "online" }
  | { kind: "justNow" }
  | { kind: "minutes"; count: number }
  | { kind: "hours"; count: number };

/**
 * Returns active/last-seen status only for users active within the last 24 hours.
 * Users offline longer than 24 hours (or without a valid timestamp) return null.
 */
export function getRecentActiveStatus(
  lastSeenAt: string | null | undefined,
  now = Date.now()
): RecentActiveStatus | null {
  if (!lastSeenAt) return null;
  const ms = new Date(lastSeenAt).getTime();
  if (Number.isNaN(ms)) return null;
  const elapsed = now - ms;
  if (elapsed > ACTIVE_RECENT_WINDOW_MS) return null;
  if (elapsed < ONLINE_GRACE_MS) return { kind: "online" };
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 60) return { kind: "minutes", count: Math.max(1, minutes) };
  return { kind: "hours", count: Math.min(24, Math.floor(minutes / 60)) };
}

export type LastSeenParts =
  | { kind: "justNow" }
  | { kind: "minutes"; count: number }
  | { kind: "hours"; count: number }
  | { kind: "yesterday"; time: string }
  | { kind: "date"; date: string; time: string };

// last_seen fresher than the grace window means the user's app is open and in
// the foreground (heartbeat every 45 s) — used as the online fallback when the
// realtime worker cannot confirm the socket directly.
export function isRecentlySeen(lastSeenAt: string | null | undefined, now = Date.now()): boolean {
  if (!lastSeenAt) return false;
  const ms = new Date(lastSeenAt).getTime();
  if (Number.isNaN(ms)) return false;
  return now - ms < ONLINE_GRACE_MS;
}

export function formatLastSeenParts(lastSeenAt: string | null | undefined, locale: string): LastSeenParts | null {
  if (!lastSeenAt) return null;
  const then = new Date(lastSeenAt);
  if (Number.isNaN(then.getTime())) return null;
  const now = new Date();
  const elapsed = now.getTime() - then.getTime();
  if (elapsed < 0) return { kind: "justNow" };

  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.floor((startOfDay(now) - startOfDay(then)) / (24 * 60 * 60 * 1000));

  if (dayDiff <= 0) {
    const minutes = Math.floor(elapsed / 60_000);
    if (minutes < 1) return { kind: "justNow" };
    if (minutes < 60) return { kind: "minutes", count: minutes };
    return { kind: "hours", count: Math.floor(minutes / 60) };
  }
  const time = then.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  if (dayDiff === 1) return { kind: "yesterday", time };
  return { kind: "date", date: then.toLocaleDateString(locale, { day: "numeric", month: "short" }), time };
}
