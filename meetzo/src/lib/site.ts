export const siteConfig = {
  name: "Meetzo",
  title: "Meetzo | Verified random chat with premium identity controls.",
  description:
    "Meetzo is a premium-feeling random chat platform with Firebase accounts, identity-locked profile photos, cloud verification sessions, verified and pending matching lanes, and self-selected gender filters for text and video chat.",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "https://meetzo.online",
  socketUrl: process.env.NEXT_PUBLIC_SOCKET_URL ?? "https://meetzo-realtime.onrender.com",
  supportEmail: "support@meetzo.app",
  privacyEmail: "privacy@meetzo.app",
  abuseEmail: "abuse@meetzo.app",
  ageRequirement: "18+",
  foundedYear: 2026,
  legalLastUpdated: "March 28, 2026",
} as const;

export const primaryNav = [
  { href: "/#features", label: "Features" },
  { href: "/#verification", label: "Verification" },
  { href: "/#filters", label: "Filters" },
  { href: "/#faq", label: "FAQ" },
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
] as const;
