export const dynamic = "force-static";
import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Meetzo - Find Your Match",
    short_name: "Meetzo",
    description: "Discover meaningful connections on Meetzo. Swipe, match, and chat with people who share your interests.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#FFFFFF",
    theme_color: "#FFFFFF",
    lang: "en",
    dir: "ltr",
    categories: ["lifestyle", "social"],
    icons: [
      {
        src: "/logo.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/badge-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "monochrome",
      },
      {
        src: "/badge-192x192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "monochrome",
      },
      {
        src: "/badge-96x96.png",
        sizes: "96x96",
        type: "image/png",
        purpose: "monochrome",
      },
      {
        src: "/badge.png",
        sizes: "96x96",
        type: "image/png",
        purpose: "monochrome",
      },
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/favicon-96x96.png",
        sizes: "96x96",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/favicon-48x48.png",
        sizes: "48x48",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/apple-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
    shortcuts: [
      {
        name: "Discover",
        short_name: "Discover",
        url: "/",
        icons: [{ src: "/icon-192.png", sizes: "192x192" }],
      },
      {
        name: "Matches",
        short_name: "Matches",
        url: "/matches",
        icons: [{ src: "/icon-192.png", sizes: "192x192" }],
      },
      {
        name: "Profile",
        short_name: "Profile",
        url: "/profile",
        icons: [{ src: "/icon-192.png", sizes: "192x192" }],
      },
    ],
    prefer_related_applications: false,
  };
}

