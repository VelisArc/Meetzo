function normalizeSiteUrl(rawUrl: string): string {
  const url = new URL(rawUrl);

  if (url.hostname === "meetzo.online") {
    url.hostname = "www.meetzo.online";
  }

  url.pathname = url.pathname.replace(/\/+$/, "");

  return url.toString().replace(/\/$/, "");
}

export const siteConfig = {
  name: "Meetzo",
  title: "Meetzo | Account-based text and video chat for adults.",
  description:
    "Meetzo is an account-based real-time chat platform for adults with text chat, video chat, optional identity verification, premium filters, reporting, and privacy-focused controls.",
  url: normalizeSiteUrl(process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.meetzo.online"),
  socketUrl: process.env.NEXT_PUBLIC_SOCKET_URL ?? "wss://ws.meetzo.online/realtime",
  supportEmail: "support@meetzo.online",
  privacyEmail: "privacy@meetzo.online",
  abuseEmail: "abuse@meetzo.online",
  ageRequirement: "18+",
  foundedYear: 2026,
  legalLastUpdated: "April 9, 2026",
} as const;

export const primaryNav = [
  { href: "/#experience", label: "Experience" },
  { href: "/#safety-model", label: "Safety" },
  { href: "/#plans", label: "Premium" },
  { href: "/chat", label: "Chat" },
  { href: "/account", label: "Account" },
] as const;

export const policyNav = [
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/safety", label: "Safety" },
  { href: "/community-guidelines", label: "Guidelines" },
  { href: "/trust-center", label: "Trust" },
  { href: "/data-requests", label: "Data requests" },
  { href: "/accessibility", label: "Accessibility" },
  { href: "/cookies", label: "Cookies" },
  { href: "/billing-policy", label: "Billing policy" },
] as const;
