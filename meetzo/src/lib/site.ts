export const siteConfig = {
  name: "Meetzo",
  title: "Meetzo | Account-based random chat for text, video, and identity verification.",
  description:
    "Meetzo is an account-based random chat platform with separate text and video lanes, optional identity verification, locked profile photos after successful verification, and cleaner safety controls for adults.",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "https://meetzo.online",
  socketUrl: process.env.NEXT_PUBLIC_SOCKET_URL ?? "https://meetzo-realtime.onrender.com",
  supportEmail: "support@meetzo.online",
  privacyEmail: "privacy@meetzo.online",
  abuseEmail: "abuse@meetzo.online",
  ageRequirement: "18+",
  foundedYear: 2026,
  legalLastUpdated: "March 30, 2026",
} as const;

export const primaryNav = [
  { href: "/#features", label: "Features" },
  { href: "/#flow", label: "How it works" },
  { href: "/#faq", label: "FAQ" },
  { href: "/account", label: "Account" },
  { href: "/safety", label: "Safety" },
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
