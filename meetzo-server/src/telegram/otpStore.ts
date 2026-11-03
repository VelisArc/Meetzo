// Server-only OTP storage backed by the Cloudflare worker's D1 `otps` table.
// Never import this from client components — it reads INTERNAL_SECRET.
// The internal endpoints are guarded by x-internal-secret (see worker.ts).

import { config } from "../config.js";

const WORKER_API_URL = config.internalApiUrl;
const INTERNAL_SECRET = config.internalSecret;
const OTP_TIMEOUT_MS = 8_000;

interface OtpRecord {
  code_hash: string;
  expires_at: string;
  attempts: number;
}

async function internalFetch(path: string, init: RequestInit = {}): Promise<Response> {
  // A hung worker must not stall the webhook/serverless request until the
  // platform kills it; fail fast and let the caller report a retry.
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), OTP_TIMEOUT_MS) : null;
  try {
    return await fetch(`${WORKER_API_URL}${path}`, {
      ...init,
      headers: { "x-internal-secret": INTERNAL_SECRET, ...(init.headers || {}) },
      signal: controller?.signal,
    });
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export async function saveOtp(email: string, codeHash: string, expiresAt: string): Promise<void> {
  const res = await internalFetch("/api/internal/otp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, codeHash, expiresAt }),
  });
  if (!res.ok) throw new Error(`OTP store save failed (${res.status})`);
}

export async function getOtp(email: string): Promise<OtpRecord | null> {
  try {
    const res = await internalFetch(`/api/internal/otp?email=${encodeURIComponent(email)}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { found: boolean; codeHash?: string; expiresAt?: string; attempts?: number };
    if (!data.found || !data.codeHash || !data.expiresAt) return null;
    return { code_hash: data.codeHash, expires_at: data.expiresAt, attempts: data.attempts ?? 0 };
  } catch {
    return null;
  }
}

export async function incrementOtpAttempts(email: string): Promise<void> {
  await internalFetch(`/api/internal/otp/attempts?email=${encodeURIComponent(email)}`, { method: "POST" }).catch(() => {});
}

export async function deleteOtp(email: string): Promise<void> {
  await internalFetch(`/api/internal/otp?email=${encodeURIComponent(email)}`, { method: "DELETE" }).catch(() => {});
}