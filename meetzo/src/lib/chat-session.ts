export function normalizeTimestamp(value: unknown, fallback = Date.now()) {
  const timestamp = Number(value);
  return Number.isFinite(timestamp) && timestamp > 0 ? timestamp : fallback;
}

export function getElapsedSeconds(startedAt: number | null, now = Date.now()) {
  if (!startedAt) {
    return 0;
  }

  return Math.max(0, Math.floor((now - startedAt) / 1000));
}

export function formatElapsedTime(totalSeconds: number) {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  const two = (value: number) => String(value).padStart(2, "0");

  return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds)}` : `${minutes}:${two(seconds)}`;
}

export function formatClockTime(timestamp: number | null | undefined) {
  if (!timestamp) {
    return "";
  }

  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp));
}

export function formatWaitTime(waitMs: number | null | undefined) {
  if (!Number.isFinite(Number(waitMs))) {
    return "0:00";
  }

  return formatElapsedTime(Math.floor(Number(waitMs) / 1000));
}
