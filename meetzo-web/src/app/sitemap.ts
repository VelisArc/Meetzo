export const dynamic = "force-static";
import type { MetadataRoute } from "next";

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online";

const LOCALES = ["en", "hi", "es", "fr", "de", "pt", "it", "ru", "ar", "zh", "ja", "ko", "tr", "id", "vi", "th", "bn", "ta", "te", "ur"];

// Public routes (SEO-relevant). Private app routes (chat, matches, profile,
// activity, admin) are auth-gated and excluded from the sitemap.
const PUBLIC_ROUTES = [
  { path: "", changeFrequency: "daily" as const, priority: 1 },
  { path: "/welcome", changeFrequency: "weekly" as const, priority: 0.9 },
  { path: "/download", changeFrequency: "monthly" as const, priority: 0.7 },
  { path: "/auth", changeFrequency: "monthly" as const, priority: 0.6 },
  { path: "/premium", changeFrequency: "monthly" as const, priority: 0.7 },
  { path: "/referral", changeFrequency: "monthly" as const, priority: 0.5 },
  { path: "/privacy", changeFrequency: "yearly" as const, priority: 0.3 },
  { path: "/terms", changeFrequency: "yearly" as const, priority: 0.3 },
  { path: "/safety", changeFrequency: "yearly" as const, priority: 0.3 },
  { path: "/cookies", changeFrequency: "yearly" as const, priority: 0.2 },
  { path: "/guidelines", changeFrequency: "yearly" as const, priority: 0.2 },
  { path: "/data-deletion", changeFrequency: "yearly" as const, priority: 0.2 },
  { path: "/refund", changeFrequency: "yearly" as const, priority: 0.2 },
  { path: "/appeal", changeFrequency: "monthly" as const, priority: 0.3 },
  { path: "/child-safety", changeFrequency: "yearly" as const, priority: 0.4 },
  { path: "/ai-coach", changeFrequency: "weekly" as const, priority: 0.8 },
  { path: "/ecosystem-demo", changeFrequency: "monthly" as const, priority: 0.5 },
  { path: "/virtual-events", changeFrequency: "daily" as const, priority: 0.9 },
  { path: "/social-proof", changeFrequency: "monthly" as const, priority: 0.6 },
  { path: "/gamification", changeFrequency: "weekly" as const, priority: 0.8 },
  { path: "/wellness", changeFrequency: "weekly" as const, priority: 0.7 },
  { path: "/profile-optimizer", changeFrequency: "monthly" as const, priority: 0.6 },
  { path: "/questions", changeFrequency: "monthly" as const, priority: 0.5 },
  { path: "/loyalty", changeFrequency: "monthly" as const, priority: 0.5 },
  { path: "/capsules", changeFrequency: "weekly" as const, priority: 0.7 },
  { path: "/group-chats", changeFrequency: "weekly" as const, priority: 0.7 },
  { path: "/groups", changeFrequency: "weekly" as const, priority: 0.7 },
  { path: "/wallet", changeFrequency: "monthly" as const, priority: 0.6 },
  { path: "/calls", changeFrequency: "monthly" as const, priority: 0.5 },
  { path: "/debrief", changeFrequency: "monthly" as const, priority: 0.4 },
  { path: "/coach", changeFrequency: "monthly" as const, priority: 0.5 },
  { path: "/settings", changeFrequency: "monthly" as const, priority: 0.4 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();

  return LOCALES.flatMap((locale) =>
    PUBLIC_ROUTES.map((route) => ({
      url: `${BASE_URL}/${locale}${route.path}`,
      lastModified,
      changeFrequency: route.changeFrequency,
      priority: route.priority,
      alternates: {
        languages: Object.fromEntries(
          LOCALES.map((l) => [l, `${BASE_URL}/${l}${route.path}`])
        ),
      },
    }))
  );
}
