const KEY = "meetzo.logout.pending";

let memoryPending = false;

export function hasPendingLogout(): boolean {
  try {
    return memoryPending || (typeof window !== "undefined" && window.localStorage.getItem(KEY) === "1");
  } catch { return memoryPending; }
}

export function markPendingLogout(): void {
  memoryPending = true;
  try { if (typeof window !== "undefined") window.localStorage.setItem(KEY, "1"); } catch { /* storage blocked */ }
}

export function clearPendingLogout(): void {
  memoryPending = false;
  try { if (typeof window !== "undefined") window.localStorage.removeItem(KEY); } catch { /* storage blocked */ }
}
