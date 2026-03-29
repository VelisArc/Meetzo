import type { MetadataRoute } from "next";

import { siteConfig } from "@/lib/site";

const pages = [
  "",
  "/privacy",
  "/terms",
  "/safety",
  "/community-guidelines",
  "/trust-center",
  "/data-requests",
  "/accessibility",
  "/cookies",
  "/chat/text",
  "/chat/video",
] as const;

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date("2026-03-28T00:00:00.000Z");

  return pages.map((path) => ({
    url: `${siteConfig.url}${path}`,
    lastModified,
  }));
}
