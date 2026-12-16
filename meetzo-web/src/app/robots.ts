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
        "/*/group-chats",
        "/*/moments",
        "/*/matches",
        "/*/profile",
        "/*/activity",
        "/*/gamification",
        "/*/gifts",
        "/*/accessibility",
        "/*/dates",
        "/*/meetups",
        "/*/notifications",
        "/*/purchases",
        "/*/events",
        "/*/integrations",
        // These pages contain account management or signed-in ecosystem tools.
        "/*/api-gateway",
        "/*/ecosystem",
        "/*/search",
        "/*/couple",
        "/*/saved",
        // Signed-in surface: prompt answers, private albums and Spotlight. The
        // page renders a sign-in gate for anonymous visitors, so there is
        // nothing for a crawler to index.
        "/*/relationship",
        "/*/connection-intelligence",
        "/*/travel",
        "/*/privacy/controls",
        "/*/safety/plan",
        "/*/safety/trusted-contact",
        "/*/support",
      ],
    },
    sitemap: `${BASE_URL}/sitemap.xml`,
  };
}
