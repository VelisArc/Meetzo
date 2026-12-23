import type { Metadata } from "next";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online";

const LOCALES = ["en", "hi", "es", "fr", "de", "pt", "it", "ru", "ar", "zh", "ja", "ko", "tr", "id", "vi", "th", "bn", "ta", "te", "ur"];

/** Builds canonical + hreflang alternates for a localized page. */
export function localizedMetadata(
  locale: string,
  href: string,
  title: string,
  description: string
): Metadata {
  // The locale layout appends the Meetzo brand to page titles. Some legal
  // pages already include it in their source copy, so strip only that trailing
  // brand here to keep exported titles from ending in "Meetzo | Meetzo".
  const pageTitle = title.replace(/\s+(?:\||-|–)\s*Meetzo\s*$/i, "").trim();
  const languages: Record<string, string> = {};
  for (const l of LOCALES) {
    languages[l] = `${SITE_URL}/${l}${href}`;
  }

  return {
    metadataBase: new URL(SITE_URL),
    title: pageTitle,
    description,
    alternates: {
      canonical: `${SITE_URL}/${locale}${href}`,
      languages,
    },
    icons: {
      icon: [
        { url: "/favicon.ico", sizes: "any" },
        { url: "/favicon-48x48.png", sizes: "48x48", type: "image/png" },
        { url: "/favicon-96x96.png", sizes: "96x96", type: "image/png" },
        { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
        { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
        { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
        { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
      ],
      shortcut: "/favicon.ico",
      apple: [
        { url: "/apple-icon.png", sizes: "180x180", type: "image/png" },
        { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
      ],
      other: [
        { rel: "apple-touch-icon-precomposed", url: "/apple-touch-icon-precomposed.png" },
      ],
    },
    openGraph: {
      title,
      description,
      type: "website",
      siteName: "Meetzo",
      url: `${SITE_URL}/${locale}${href}`,
      images: [
        {
          url: "/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Meetzo — Find Your Match",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/twitter-image"],
    },
  };
}
