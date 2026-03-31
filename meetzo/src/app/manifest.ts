import type { MetadataRoute } from "next";

import { siteConfig } from "@/lib/site";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: siteConfig.name,
    short_name: siteConfig.name,
    description: siteConfig.description,
    start_url: "/",
    display: "standalone",
    background_color: "#f6f2eb",
    theme_color: "#ffffff",
    icons: [
      {
        src: "/brand/meetzo-mark.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
