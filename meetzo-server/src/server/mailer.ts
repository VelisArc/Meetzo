// Transactional email through Resend.
//
// The OTP flow has its own inline copies of this fetch; this module is the
// shared one for admin-triggered messages (refund decisions, moderation
// notes, …). It must never throw: the admin action it trails has already
// succeeded by the time we email, and a mailer outage must not turn a
// completed refund into an error page.

const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
const RESEND_FROM = process.env.RESEND_FROM || process.env.OTP_FROM_EMAIL || "Meetzo <no-reply@meetzo.online>";

export interface TransactionalEmailInput {
  to: string;
  subject: string;
  heading: string;
  /** Simple paragraphs; escaped minimally (no HTML from user input). */
  paragraphs: string[];
  /** Optional pre-rendered HTML body; when set, paragraphs are ignored. */
  html?: string;
  /** Stable provider idempotency key for retryable deliveries. */
  idempotencyKey?: string;
}

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function sendTransactionalEmail(input: TransactionalEmailInput): Promise<boolean> {
  const to = String(input.to || "").trim();
  if (!RESEND_API_KEY || !to || !to.includes("@")) return false;
  const bodyHtml = input.html ?? input.paragraphs
    .filter(Boolean)
    .map((p) => `<p style="color:#555;margin:0 0 12px">${escapeHtml(p)}</p>`)
    .join("");
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px">
    <h2 style="margin:0 0 12px;color:#17362d">${escapeHtml(input.heading)}</h2>
    ${bodyHtml}
    <p style="color:#999;font-size:12px;margin-top:16px">Meetzo · automated message, please do not reply</p>
  </div>`;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
        ...(input.idempotencyKey ? { "Idempotency-Key": input.idempotencyKey } : {}),
      },
      body: JSON.stringify({ from: RESEND_FROM, to: [to], subject: input.subject, html }),
    });
    if (!res.ok) {
      console.warn("[mailer] resend rejected mail:", res.status);
      return false;
    }
    return true;
  } catch (e) {
    console.warn("[mailer] send failed:", e instanceof Error ? e.message : e);
    return false;
  }
}
