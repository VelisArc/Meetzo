import { NextResponse } from "next/server";
import { verifyFirebaseToken } from "@/lib/server/verifyToken";
import { rateLimit } from "@/lib/server/rateLimit";
import { corsPreflight } from "@/lib/server/cors";

export async function OPTIONS() {
  return corsPreflight("POST, OPTIONS");
}

const FIREBASE_PROJECT_ID = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "";
const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
const RESEND_FROM = process.env.RESEND_FROM || "Meetzo <no-reply@meetzo.online>";

export async function POST(req: Request) {
  if (!FIREBASE_PROJECT_ID) return NextResponse.json({ error: "Authentication is not configured." }, { status: 503 });
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const uid = await verifyFirebaseToken(token, FIREBASE_PROJECT_ID);
  if (!uid) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Role gate — the API worker is the single source of truth for console
  // access (owner / admin / manager / viewer). Broadcasting is allowed for
  // owner + admin only; manager and viewer must never send mail. Fails
  // CLOSED when the worker cannot confirm the role.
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
  if (role !== "owner" && role !== "admin") {
    return NextResponse.json({ error: "Your access level cannot send broadcast emails." }, { status: 403 });
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const sendLimit = await rateLimit({ key: `admin_email_${uid}_${ip}`, maxRequests: 10, windowMs: 3600000 });
  if (!sendLimit.allowed) {
    return NextResponse.json({ error: "Too many broadcasts. Try again later." }, { status: 429 });
  }

  let body: { uids?: string[]; emails?: string[]; subject?: string; message?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const uids = Array.isArray(body.uids) ? body.uids.filter(Boolean) : [];
  const customEmails = Array.isArray(body.emails)
    ? body.emails
        .map((e) => (e || "").trim().toLowerCase())
        .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
    : [];
  const subject = (body.subject || "").trim().slice(0, 200);
  const message = (body.message || "").trim().slice(0, 10000);
  if ((uids.length === 0 && customEmails.length === 0) || !subject || !message) {
    return NextResponse.json({ error: "uids or emails, subject and message required" }, { status: 400 });
  }
  if (!RESEND_API_KEY) {
    return NextResponse.json({ error: "Resend not configured (RESEND_API_KEY missing)" }, { status: 500 });
  }

  // Pull recipient emails from the API worker (server-side, admin-gated) for
  // selected users, and merge with any custom emails provided directly.
  let emails: string[] = [...customEmails];
  if (uids.length > 0) {
    // Page through the directory — a single limit=1000 request silently
    // missed every selected user past the first 1000 accounts.
    const wanted = new Set(uids);
    const resolved = new Map<string, string>();
    const PAGE = 1000;
    const MAX_PAGES = 50;
    for (let page = 0; page < MAX_PAGES; page++) {
      const profilesRes = await fetch(`${API_URL}/api/admin/profiles?limit=${PAGE}&offset=${page * PAGE}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!profilesRes.ok) {
        return NextResponse.json({ error: "Failed to load users" }, { status: 502 });
      }
      const profiles = (await profilesRes.json()) as Array<{ uid: string; email: string | null }>;
      if (!Array.isArray(profiles) || profiles.length === 0) break;
      for (const p of profiles) {
        if (wanted.has(p.uid) && p.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) {
          resolved.set(p.uid, p.email);
        }
      }
      if (resolved.size === wanted.size || profiles.length < PAGE) break;
    }
    if (resolved.size === 0 && customEmails.length === 0) {
      return NextResponse.json(
        { error: "None of the selected users have a stored email address yet" },
        { status: 400 }
      );
    }
    emails = [...emails, ...resolved.values()];
  }
  emails = Array.from(new Set(emails));

  if (emails.length === 0) {
    return NextResponse.json({ error: "No valid recipient emails found (selected users may not have an email stored yet)" }, { status: 400 });
  }

  const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;background:#fff8f0;border-radius:16px">
    <h2 style="color:#e11d48;margin:0 0 12px">${escapeHtml(subject)}</h2>
    <p style="color:#333;line-height:1.6;white-space:pre-wrap">${escapeHtml(message)}</p>
    <hr style="border:none;border-top:1px solid #eee;margin:24px 0" />
    <p style="color:#999;font-size:12px;margin:0">— Meetzo Team</p>
  </div>`;

  // PRIVACY FIX: NEVER put multiple recipients into a single email's 'to' field.
  // Instead, send isolated individual emails per user via Resend's batch endpoint
  // (chunks of max 100 emails per request) so each user only sees their own email address.
  const BATCH_SIZE = 100;
  let totalSent = 0;
  const errors: string[] = [];

  for (let i = 0; i < emails.length; i += BATCH_SIZE) {
    const chunk = emails.slice(i, i + BATCH_SIZE);

    if (chunk.length === 1) {
      // Single email request
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${RESEND_API_KEY}`,
        },
        signal: AbortSignal.timeout(15_000),
        body: JSON.stringify({
          from: RESEND_FROM,
          to: chunk[0],
          subject,
          html,
        }),
      });

      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        errors.push(`Failed to send to ${chunk[0]}: ${detail.slice(0, 150)}`);
      } else {
        totalSent += 1;
      }
    } else {
      // Batch emails request (each item has its own separate isolated 'to')
      const batchPayload = chunk.map((toEmail) => ({
        from: RESEND_FROM,
        to: toEmail,
        subject,
        html,
      }));

      const res = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${RESEND_API_KEY}`,
        },
        signal: AbortSignal.timeout(15_000),
        body: JSON.stringify(batchPayload),
      });

      if (!res.ok) {
        // If batch endpoint returns an error, fallback to individual concurrent requests
        const detail = await res.text().catch(() => "");
        console.warn("Resend batch API failed, falling back to individual sends:", detail);

        const individualResults = await Promise.allSettled(
          chunk.map(async (toEmail) => {
            const singleRes = await fetch("https://api.resend.com/emails", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${RESEND_API_KEY}`,
              },
              signal: AbortSignal.timeout(15_000),
              body: JSON.stringify({
                from: RESEND_FROM,
                to: toEmail,
                subject,
                html,
              }),
            });
            if (!singleRes.ok) {
              const errTxt = await singleRes.text().catch(() => "");
              throw new Error(`${toEmail}: ${errTxt.slice(0, 100)}`);
            }
            return true;
          })
        );

        individualResults.forEach((r) => {
          if (r.status === "fulfilled") totalSent += 1;
          else errors.push(r.reason instanceof Error ? r.reason.message : "Failed single send");
        });
      } else {
        totalSent += chunk.length;
      }
    }
  }

  if (totalSent === 0 && errors.length > 0) {
    return NextResponse.json({ error: `Failed to send emails: ${errors[0]}` }, { status: 502 });
  }

  return NextResponse.json({
    ok: true,
    sent: totalSent,
    total: emails.length,
    failed: errors.length > 0 ? errors.length : undefined,
  });
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}
