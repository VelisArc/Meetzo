// Server-only helpers for calling the API Worker's internal endpoints.
// All calls require the INTERNAL_SECRET shared secret.

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
const INTERNAL_SECRET = process.env.INTERNAL_SECRET || "";

async function internalPost(path: string, body: unknown): Promise<Response | null> {
  if (!API_URL || !INTERNAL_SECRET) return null;
  try {
    return await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-internal-secret": INTERNAL_SECRET,
      },
      body: JSON.stringify(body),
    });
  } catch {
    return null;
  }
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

export async function recordPayment(input: RecordPaymentInput): Promise<boolean> {
  const res = await internalPost("/api/internal/payment", {
    id: `${input.orderId}_${input.rzpPaymentId || "pending"}`,
    ...input,
  });
  return Boolean(res?.ok);
}

export interface TrackEventInput {
  name: string;
  uid?: string | null;
  page?: string;
  locale?: string;
  data?: Record<string, unknown>;
}

export async function trackEvent(input: TrackEventInput): Promise<boolean> {
  const res = await internalPost("/api/events", input);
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

export async function logLogin(input: LoginLogInput): Promise<boolean> {
  const res = await internalPost("/api/login-log", input);
  return Boolean(res?.ok);
}