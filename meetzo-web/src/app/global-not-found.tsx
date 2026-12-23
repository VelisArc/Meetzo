import type { Metadata } from "next";
import SiteNotFound from "@/components/SiteNotFound";
import en from "../../messages/en.json";
import "./globals.css";
import "./fonts.css";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Page not found | Meetzo",
  description: "We could not find this page. Return to Meetzo to discover meaningful connections.",
  robots: { index: false, follow: false },
  openGraph: {
    title: "Page not found | Meetzo",
    description: "Return to Meetzo to discover meaningful connections.",
    images: [`${SITE_URL}/opengraph-image`],
  },
  twitter: {
    card: "summary_large_image",
    title: "Page not found | Meetzo",
    images: [`${SITE_URL}/twitter-image`],
  },
};

export default function GlobalNotFound() {
  const copy = {
    title: en.notFound.title,
    description: en.notFound.description,
    discover: en.notFound.discover,
  };
  return <html lang="en"><body className="min-h-dvh"><SiteNotFound copy={copy} /></body></html>;
}
