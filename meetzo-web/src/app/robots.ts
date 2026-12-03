export const dynamic = "force-static";
import type { MetadataRoute } from "next";

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/admin",
        "/api/",
        // Localized private app routes (/en/admin, /hi/chat, …). A bare
        // "/admin" rule does not cover the locale-prefixed variants.
        "/*/admin",
        "/*/chat",
        "/*/moments",
        "/*/matches",
        "/*/profile",
        "/*/activity",
        "/*/gamification",
        "/*/accessibility",
        "/*/dates",
        "/*/meetups",
        "/*/notifications",
        "/*/purchases",
        "/*/events",
        "/*/integrations",
        "/*/couple",
        "/*/saved",
        // Signed-in surface: prompt answers, private albums and Spotlight. The
        // page renders a sign-in gate for anonymous visitors, so there is
        // nothing for a crawler to index.
        "/*/relationship",
        "/*/privacy/controls",
        "/*/safety/plan",
        "/*/safety/trusted-contact",
        "/*/support",
      ],
    },
    sitemap: `${BASE_URL}/sitemap.xml`,
  };
}
