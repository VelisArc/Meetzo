const SITE_URL = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online").replace(/\/+$/, "");

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface MeetzoEmailTemplateInput {
  title: string;
  subtitle?: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
  footerNote?: string;
}

/**
 * Wraps transactional Meetzo emails in a responsive card with the official
 * Meetzo logo header so messages look cohesive in Gmail and mobile inboxes.
 */
export function renderMeetzoEmailHtml(input: MeetzoEmailTemplateInput): string {
  const logoUrl = `${SITE_URL}/icon.png?v=2`;
  const title = escapeHtml(input.title);
  const subtitle = input.subtitle ? `<p style="margin:6px 0 0;font-size:13px;color:#64748b;line-height:1.5">${escapeHtml(input.subtitle)}</p>` : "";
  const cta = input.ctaLabel && input.ctaUrl
    ? `<div style="margin:24px 0 8px"><a href="${escapeHtml(input.ctaUrl)}" style="display:inline-block;background:#be123c;color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;padding:12px 22px;border-radius:12px">${escapeHtml(input.ctaLabel)}</a></div>`
    : "";
  const footer = input.footerNote
    ? escapeHtml(input.footerNote)
    : "You received this security or account message from Meetzo.";

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px 12px;background:#fff1f2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #ffe4e6;border-radius:20px;overflow:hidden;box-shadow:0 8px 28px rgba(190,18,60,0.08)">
    <tr>
      <td style="padding:20px 24px;background:linear-gradient(135deg,#9f1239 0%,#be123c 100%);color:#ffffff">
        <table role="presentation" cellspacing="0" cellpadding="0">
          <tr>
            <td style="vertical-align:middle;padding-right:12px">
              <img src="${logoUrl}" alt="Meetzo" width="36" height="36" style="display:block;width:36px;height:36px;border-radius:10px;background:#ffffff;padding:3px;object-fit:contain" />
            </td>
            <td style="vertical-align:middle">
              <div style="font-size:18px;font-weight:800;letter-spacing:-0.02em;color:#ffffff">Meetzo</div>
              <div style="font-size:11px;color:#ffe4e6;letter-spacing:0.04em;text-transform:uppercase">Verified Connections</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:24px">
        <h1 style="margin:0;font-size:20px;font-weight:800;color:#0f172a;line-height:1.3">${title}</h1>
        ${subtitle}
        <div style="margin-top:16px;font-size:14px;line-height:1.65;color:#334155">
          ${input.bodyHtml}
        </div>
        ${cta}
      </td>
    </tr>
    <tr>
      <td style="padding:14px 24px;background:#f8fafc;border-top:1px solid #f1f5f9;font-size:12px;color:#64748b;line-height:1.5">
        ${footer}<br/>
        <span style="color:#94a3b8">© Meetzo · <a href="${SITE_URL}" style="color:#9f1239;text-decoration:none">meetzo.online</a></span>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
