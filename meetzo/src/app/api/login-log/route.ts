import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth } from "@/lib/firebaseAdmin";
import { rateLimit } from "@/lib/server/rateLimit";
import { corsPreflight } from "@/lib/server/cors";

export const runtime = "nodejs";

export async function OPTIONS() {
  return corsPreflight("POST, OPTIONS");
}

const APP_NAME = "login-log";
const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
const RESEND_FROM = process.env.RESEND_FROM || "Meetzo <no-reply@meetzo.online>";
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://meetzo.online";

interface RecentEntry {
  device?: string | null;
  ip?: string | null;
  country?: string | null;
  created_at?: string | null;
}

const LOCALE_SUBJECTS: Record<string, string> = {
  hi: "नया डिवाइस साइन-इन — Meetzo",
  ta: "புதிய சாதன உள்நுழைவு — Meetzo",
  te: "కొత్త పరికర సైన్-ఇన్ — Meetzo",
  bn: "নতুন ডিভাইস সাইন-ইন — Meetzo",
  mr: "नवीन डिव्हाइस साइन-इन — Meetzo",
  gu: "નવો ડિવાઇસ સાઇન-ઇન — Meetzo",
  kn: "ಹೊಸ ಸಾಧನ ಸೈನ್-ಇನ್ — Meetzo",
  ml: "പുതിയ ഉപകരണ സൈൻ-ഇൻ — Meetzo",
  pa: "ਨਵਾਂ ਡਿਵਾਈਸ ਸਾਈન-ઇਨ — Meetzo",
  ar: "تسجيل دخول من جهاز جديد — Meetzo",
  ur: "نئے ڈیوائس سائن ان — Meetzo",
  es: "Inicio de sesión en un dispositivo nuevo — Meetzo",
  pt: "Novo dispositivo conectado — Meetzo",
  fr: "Connexion depuis un nouvel appareil — Meetzo",
  de: "Anmeldung von einem neuen Gerät — Meetzo",
  ru: "Вход с нового устройства — Meetzo",
  zh: "新设备登录 — Meetzo",
  ja: "新しいデバイスでのサインイン — Meetzo",
  ko: "새 기기 로그인 — Meetzo",
};

const DEFAULT_SUBJECT = "New device sign-in — Meetzo";

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const ipLimit = await rateLimit({ key: `loginlog_${ip}`, maxRequests: 30, windowMs: 3600000 });
  if (!ipLimit.allowed) return NextResponse.json({ error: "Too many requests" }, { status: 429 });

  const authHeader = req.headers.get("authorization") || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!idToken) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const adminAuth = await getAdminAuth(APP_NAME);
    await adminAuth.verifyIdToken(idToken);
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as { device?: unknown };
  const device = typeof body.device === "string" ? body.device.slice(0, 200) : "Unknown device";
  const country = req.headers.get("x-vercel-ip-country") || req.headers.get("cf-ipcountry") || "";

  if (!API_URL) return NextResponse.json({ error: "Backend not configured" }, { status: 503 });

  let recent: RecentEntry[] = [];
  let locale: string | null = null;
  let email: string | null = null;
  try {
    const res = await fetch(`${API_URL}/api/login-log`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ device, ip, country }),
    });
    if (res.ok) {
      const data = (await res.json()) as { ok?: boolean; locale?: string | null; email?: string | null; recent?: RecentEntry[] };
      recent = Array.isArray(data.recent) ? data.recent : [];
      locale = data.locale || null;
      email = data.email || null;
    }
  } catch {
    return NextResponse.json({ error: "Could not log login" }, { status: 500 });
  }

  // New-device alert: there is a previous login AND the most recent two
  // entries differ in device or IP.
  const current = recent[0];
  const previous = recent[1];
  if (current && previous && email && RESEND_API_KEY) {
    const sameDevice = current.device === previous.device;
    const sameIp = current.ip === previous.ip;
    if (!sameDevice || !sameIp) {
      const subject = LOCALE_SUBJECTS[locale || ""] || DEFAULT_SUBJECT;
      const deviceLine = current.device ? `<p><strong>Device:</strong> ${current.device}</p>` : "";
      const ipLine = current.ip ? `<p><strong>IP:</strong> ${current.ip}</p>` : "";
      const countryLine = current.country ? `<p><strong>Country:</strong> ${current.country}</p>` : "";
      const timeLine = `<p><strong>Time:</strong> ${new Date().toISOString()}</p>`;
      void fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: RESEND_FROM,
          to: [email],
          subject,
          html: `<p>We noticed a new sign-in to your Meetzo account.</p>${deviceLine}${ipLine}${countryLine}${timeLine}<p>If this was you, you can ignore this email. If not, <a href="${APP_URL}/${locale || "en"}/auth?reset=1&email=${encodeURIComponent(email)}">reset your password</a> and contact support.</p>`,
        }),
      }).catch(() => {});
    }
  }

  return NextResponse.json({ ok: true, recent });
}




