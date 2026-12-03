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
        "/*/couple",
        "/*/support",
      ],
    },
    sitemap: `${BASE_URL}/sitemap.xml`,
  };
}
