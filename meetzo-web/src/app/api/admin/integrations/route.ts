import { NextResponse } from "next/server";
import { verifyAccessToken } from "@/lib/auth";
import { corsPreflight } from "@/lib/server/cors";
import { APP_VERSION } from "@/lib/version";

export async function OPTIONS() {
  return corsPreflight("GET, OPTIONS");
}

// Read-only ecosystem probe for the admin Analytics tab. Sits on Vercel
// (Node runtime) because it needs server-only env vars that
// never belong in the edge worker. Every probe is best-effort: a missing
// secret shows as "not configured" instead of failing the whole snapshot.

const API_URL = (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, "");
const INTERNAL_SECRET = process.env.INTERNAL_SECRET || "";
const SOCKET_URL = (process.env.NEXT_PUBLIC_SOCKET_URL || "").replace(/\/+$/, "");
// Public identifiers from cloudflare/api/wrangler.toml (not secrets).
const CF_ACCOUNT_ID = "d8d855fbcdc9d4ffb4d0b7ba22c03fd1";
const D1_DATABASE_ID = "e350751c-e5e5-4ae8-9ede-532674e66174";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ChatStats {
  ok?: boolean;
  version?: string;
  sockets?: number;
  onlineUsers?: number;
  maxSockets?: number;
}

export async function GET(req: Request) {
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const payload = await verifyAccessToken(token);
  if (!payload) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const uid = payload.uid;

  // Role gate — the API worker is the single source of truth for console
  // access. Any role (viewer+) may read analytics; fails CLOSED when the
  // worker can't confirm the role and the uid isn't in the env allowlist.
  let role: string | null = null;
  if (API_URL) {
    try {
      const checkRes = await fetch(`${API_URL}/api/admin/check`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (checkRes.ok) {
        const checkData = (await checkRes.json().catch(() => null)) as { admin?: boolean; role?: string } | null;
        if (checkData?.admin) role = checkData.role || "admin";
      }
    } catch {
      // Worker unreachable — fall through to the env allowlist fallback.
    }
  }
  if (!role) {
    const configuredAdmins = (process.env.ADMIN_UIDS || process.env.NEXT_PUBLIC_ADMIN_UIDS || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (configuredAdmins.includes(uid)) role = "owner";
  }
  if (!role) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // ── User count from backend API ──────────────────────────────────────────
  let backendUsers: number | null = null;
  try {
    const res = await fetch(`${API_URL}/api/admin/stats`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const data = await res.json();
      backendUsers = data.usersTotal || null;
    }
  } catch {
    backendUsers = null;
  }

  // ── Chat edge: live sockets / online users (internal secret only) ────────
  let chat: ChatStats | null = null;
  if (SOCKET_URL && INTERNAL_SECRET) {
    try {
      const base = SOCKET_URL.replace(/^ws/, "http").replace(/\/chat\/?$/, "");
      const res = await fetch(`${base}/internal/stats`, {
        headers: { "x-internal-secret": INTERNAL_SECRET },
        signal: AbortSignal.timeout(6000),
        cache: "no-store",
      });
      if (res.ok) chat = (await res.json().catch(() => null)) as ChatStats | null;
    } catch {
      chat = null;
    }
  }

  // ── D1: database file size / table count from the Cloudflare API ─────────
  let d1: { fileSize: number | null; numTables: number | null } | null = null;
  const cfToken = process.env.CLOUDFLARE_API_TOKEN || "";
  if (cfToken) {
    try {
      const res = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/d1/database/${D1_DATABASE_ID}`,
        { headers: { Authorization: `Bearer ${cfToken}` }, signal: AbortSignal.timeout(8000), cache: "no-store" },
      );
      const body = (await res.json().catch(() => null)) as { success?: boolean; result?: { file_size?: number; num_tables?: number } } | null;
      if (res.ok && body?.success && body.result) {
        d1 = { fileSize: body.result.file_size ?? null, numTables: body.result.num_tables ?? null };
      }
    } catch {
      d1 = null;
    }
  }

  const services = [
    {
      id: "resend",
      name: "Resend (email / OTP)",
      connected: Boolean(process.env.RESEND_API_KEY),
      detail: process.env.RESEND_FROM || "not configured",
    },
    {
      id: "razorpay",
      name: "Razorpay payments",
      connected: Boolean(process.env.RAZORPAY_KEY_SECRET && process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID),
      detail: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "not configured",
    },
    {
      id: "razorpay_webhook",
      name: "Razorpay webhook",
      connected: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET),
      detail: "server-side payment verification",
    },
    {
      id: "revenuecat",
      name: "RevenueCat webhook",
      connected: Boolean(process.env.REVENUECAT_WEBHOOK_SECRET),
      detail: "Play Store / App Store billing",
    },
    {
      id: "telegram_webhook",
      name: "Telegram webhook",
      connected: Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_WEBHOOK_SECRET),
      detail: "bot updates",
    },
    {
      id: "push",
      name: "Web Push (VAPID)",
      connected: Boolean(process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY && process.env.WEB_PUSH_PRIVATE_KEY),
      detail: process.env.VAPID_SUBJECT || "browser notifications",
    },
    {
      id: "chat",
      name: "Chat edge (Durable Objects)",
      connected: Boolean(chat?.ok),
      detail: chat?.ok
        ? `${chat.sockets ?? 0} live sockets · ${chat.onlineUsers ?? 0} online`
        : (SOCKET_URL ? "unreachable" : "not configured"),
    },
  ];

  return NextResponse.json({
    version: APP_VERSION,
    role,
    users: backendUsers,
    chat,
    d1,
    services,
  });
}