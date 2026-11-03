// Distributed sliding-window rate limiter backed by the API Worker's D1
// database (shared across serverless instances). Falls back to a local
// in-memory limiter when the Worker is unreachable or not configured.

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
const INTERNAL_SECRET = process.env.INTERNAL_SECRET || "";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

// Local fallback store (single instance only).
interface LocalEntry {
  count: number;
  resetAt: number;
}
const localStore = new Map<string, LocalEntry>();
let lastCleanup = Date.now();

function cleanupLocal() {
  const now = Date.now();
  if (now - lastCleanup < 5 * 60 * 1000) return;
  lastCleanup = now;
  for (const [key, entry] of localStore.entries()) {
    if (entry.resetAt <= now) localStore.delete(key);
  }
}

export async function rateLimit(opts: {
  key: string;
  maxRequests: number;
  windowMs: number;
  failClosed?: boolean;
}): Promise<{ allowed: boolean; remaining: number; resetAt: number }> {
  const { key, maxRequests, windowMs, failClosed } = opts;

  if (API_URL && INTERNAL_SECRET) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(`${API_URL}/api/internal/rate-limit`, {
          method: "POST",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            "x-internal-secret": INTERNAL_SECRET,
          },
          body: JSON.stringify({ key, max: maxRequests, windowSeconds: Math.ceil(windowMs / 1000) }),
        });
        if (res.ok) {
          const data = (await res.json()) as RateLimitResult;
          if (typeof data.allowed === "boolean") return data;
        }
      } finally {
        clearTimeout(timer);
      }
    } catch { /* worker unreachable */ }
    // Sensitive routes (OTP, account deletion, billing) must not fail open:
    // a down limiter would otherwise allow unlimited attempts.
    if (failClosed) {
      return { allowed: false, remaining: 0, resetAt: Date.now() + windowMs };
    }
  }

  cleanupLocal();

  const now = Date.now();
  const entry = localStore.get(key);

  if (!entry || entry.resetAt <= now) {
    const resetAt = now + windowMs;
    localStore.set(key, { count: 1, resetAt });
    return { allowed: true, remaining: Math.max(0, maxRequests - 1), resetAt };
  }

  if (entry.count >= maxRequests) {
    return { allowed: false, remaining: 0, resetAt: entry.resetAt };
  }

  entry.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - entry.count),
    resetAt: entry.resetAt,
  };
}
