import type { MetadataRoute } from "next";

import { siteConfig } from "@/lib/site";

const pages = [
  "",
  "/account",
  "/privacy",
  "/terms",
  "/billing-policy",
  "/safety",
  "/community-guidelines",
  "/trust-center",
  "/data-requests",
  "/accessibility",
  "/cookies",
] as const;

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date("2026-03-30T00:00:00.000Z");

  return pages.map((path) => ({
    url: `${siteConfig.url}${path}`,
    lastModified,
    changeFrequency: path === "" ? "weekly" : "monthly",
    priority: path === "" ? 1 : path === "/account" ? 0.8 : 0.7,
  }));
}
