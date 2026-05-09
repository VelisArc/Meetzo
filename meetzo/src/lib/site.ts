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
  title: "Meetzo | Verified random chat for adults with text chat, video chat, and identity verification.",
  description:
    "Meetzo is a verified random chat platform for adults with account-based text chat, video chat, optional identity verification, premium filters, safer matching lanes, and privacy-focused controls.",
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
  { href: "/#features", label: "Features" },
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#faq", label: "FAQ" },
  { href: "/account", label: "Account" },
  { href: "/safety", label: "Safety" },
  { href: "/friends", label: "Friends" },
  { href: "/chat", label: "Chat" },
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
