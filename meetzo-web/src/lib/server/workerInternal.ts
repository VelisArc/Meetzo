// Server-only helpers for calling the API Worker's internal endpoints.
// All calls require the INTERNAL_SECRET shared secret.

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
const INTERNAL_SECRET = process.env.INTERNAL_SECRET || "";
const INTERNAL_TIMEOUT_MS = 10_000;

async function internalFetch(
  method: "GET" | "POST" | "DELETE",
  path: string,
  body?: unknown
): Promise<Response | null> {
  if (!API_URL || !INTERNAL_SECRET) return null;
  // Serverless handlers have their own time budget — an unresponsive worker
  // must fail fast so the caller can retry instead of hanging the request.
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), INTERNAL_TIMEOUT_MS) : null;
  try {
    return await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        "x-internal-secret": INTERNAL_SECRET,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller?.signal,
    });
  } catch {
    return null;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

async function internalPost(path: string, body: unknown): Promise<Response | null> {
  return internalFetch("POST", path, body);
}

export interface RecordPaymentInput {
  uid: string;
  orderId: string;
  rzpPaymentId?: string;
  amount: number;
  currency?: string;
  planId?: string;
  planName?: string;
  status: string;
}

/**
 * Claims one payment for fulfilment. Returns:
 *   true  — this caller owns the fulfilment and must grant the plan
 *   false — another caller already fulfilled it (skip, never extend again)
 *   null  — ledger unreachable/unknown; caller must decide (never grant blindly)
 */
export async function claimPaymentFulfillment(input: {
  paymentId: string;
  uid: string;
  planId?: string;
}): Promise<boolean | null> {
  const res = await internalPost("/api/internal/payment/claim", input);
  if (!res?.ok) return null;
  const data = (await res.json().catch(() => null)) as { claimed?: unknown } | null;
  return typeof data?.claimed === "boolean" ? data.claimed : null;
}

/** Releases a claim when fulfilment threw, so a webhook retry can try again. */
export async function releasePaymentFulfillment(paymentId: string): Promise<void> {
  if (!API_URL || !INTERNAL_SECRET) return;
  await internalFetch(
    "DELETE",
    `/api/internal/payment/claim?paymentId=${encodeURIComponent(paymentId)}`
  );
}

export async function recordPayment(input: RecordPaymentInput): Promise<boolean> {
  const res = await internalPost("/api/internal/payment", {
    id: `${input.orderId}_${input.rzpPaymentId || "pending"}`,
    ...input,
  });
  return Boolean(res?.ok);
}

export interface SendPushInput {
  uid: string;
  title: string;
  body: string;
  url?: string;
  type?: string;
}

export async function sendPush(input: SendPushInput): Promise<boolean> {
  const res = await internalPost("/api/internal/push-send", input);
  return Boolean(res?.ok);
}

export interface LoginLogInput {
  uid: string;
  device?: string;
  ip?: string;
  country?: string;
}

/**
 * @deprecated The API now records the login itself, at the moment the session is
 * minted (meetzo-server/src/server/observe.ts). Kept only as a device-label
 * refinement, and unreachable from the static export anyway —
 * meetzo.online/api/* is answered by Cloudflare Pages, which has no Node
 * runtime, so this function could never run in production.
 */
export async function logLogin(input: LoginLogInput): Promise<boolean> {
  const res = await internalPost("/api/login-log", input);
  return Boolean(res?.ok);
}

/** Purges all D1/R2 data for a uid. Returns false when the worker refused. */
export async function deleteAccountDataInternal(uid: string): Promise<boolean> {
  if (!uid) return false;
  const res = await internalFetch("DELETE", `/api/internal/account/${encodeURIComponent(uid)}`);
  return Boolean(res?.ok);
}

/** Resolves a display name for a uid (server-side push titles). */
export async function getProfileName(uid: string): Promise<string | null> {
  if (!uid) return null;
  const res = await internalFetch("GET", `/api/internal/profile-name?uid=${encodeURIComponent(uid)}`);
  if (!res?.ok) return null;
  const data = (await res.json().catch(() => null)) as { fullName?: unknown; name?: unknown } | null;
  const value = typeof data?.fullName === "string" ? data.fullName : data?.name;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
