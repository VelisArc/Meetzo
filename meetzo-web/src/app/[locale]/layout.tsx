import type { Metadata, Viewport } from "next";
import { EB_Garamond, IBM_Plex_Mono, Inter, Playfair_Display, Source_Serif_4 } from "next/font/google";
import SafeAnalytics from "@/components/SafeAnalytics";
import { NextIntlClientProvider } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { AuthProvider } from "@/components/AuthProvider";
import { OnboardingProvider } from "@/components/onboarding";
import OnboardingModal from "@/components/onboarding/OnboardingModal";
import OnboardingTrigger from "@/components/onboarding/OnboardingTrigger";
import GlobalFilterSheet from "@/components/GlobalFilterSheet";
import Navigation from "@/components/Navigation";
import ShellMain from "@/components/ShellMain";
import PwaInstallPrompt from "@/components/PwaInstallPrompt";
import EmailVerifyGate from "@/components/EmailVerifyGate";
import { routing } from "@/i18n/routing";
import "../globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const playfair = Playfair_Display({
  subsets: ["latin"],
  variable: "--font-playfair",
  display: "swap",
});

const monochromeDisplay = EB_Garamond({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-monochrome-display",
  display: "swap",
});

const monochromeText = Source_Serif_4({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-monochrome-text",
  display: "swap",
});

const monochromeMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-monochrome-mono",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: "#FFFFFF",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Meetzo — Find Your Match & Meaningful Connections",
    template: "%s | Meetzo",
  },
  description: "Real accounts, honest ranking: your filters decide who is eligible, profiles are scored on mutual intent, and chat is end-to-end encrypted. Twenty languages.",
  keywords: [
    "dating app",
    "meet singles",
    "find love",
    "dating online",
    "match and chat",
    "encrypted chat dating",
    "verified dating app",
    "Meetzo",
    "mutual intent dating",
    "private chat",
  ],
  authors: [{ name: "Meetzo", url: SITE_URL }],
  creator: "Meetzo",
  publisher: "Meetzo",
  applicationName: "Meetzo",
  generator: "Next.js",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/logo.png", sizes: "512x512", type: "image/png" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/favicon-96x96.png", sizes: "96x96", type: "image/png" },
      { url: "/favicon-48x48.png", sizes: "48x48", type: "image/png" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon.ico", sizes: "any" },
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
  appleWebApp: {
    capable: true,
    title: "Meetzo",
    statusBarStyle: "default",
  },
  openGraph: {
    title: "Meetzo — Find Your Match & Meaningful Connections",
    description: "Meetzo scores every profile on two questions at once: would you like them, and would they like you back. Your filters decide who is eligible — never who paid last. End-to-end encrypted chat, twenty languages, and a free plan that is a real plan.",
    type: "website",
    siteName: "Meetzo",
    url: SITE_URL,
    images: [
      {
        url: "/logo.png",
        width: 512,
        height: 512,
        alt: "Meetzo Logo",
      },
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
    title: "Meetzo — Find Your Match & Meaningful Connections",
    description: "Meetzo scores every profile on two questions at once: would you like them, and would they like you back. Your filters decide who is eligible — never who paid last. End-to-end encrypted chat, twenty languages, and a free plan that is a real plan.",
    images: ["/logo.png", "/twitter-image"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
};

const RTL_LOCALES = new Set(["ar", "ur"]);

const organizationJsonLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "Meetzo",
  url: SITE_URL,
  logo: `${SITE_URL}/logo.png`,
  image: `${SITE_URL}/logo.png`,
  description: "Meetzo is a premier online dating and social discovery platform with end-to-end encrypted conversations.",
  email: "support@meetzo.online",
  sameAs: [],
};

const websiteJsonLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "Meetzo",
  url: SITE_URL,
  potentialAction: {
    "@type": "SearchAction",
    target: `${SITE_URL}/?search={search_term_string}`,
    "query-input": "required name=search_term_string",
  },
  inLanguage: ["en", "hi", "es", "fr", "de", "pt", "it", "ru", "ar", "zh", "ja", "ko", "tr", "id", "vi", "th", "bn", "ta", "te", "ur"],
};

const webAppJsonLd = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "Meetzo",
  url: SITE_URL,
  applicationCategory: "LifestyleApplication",
  operatingSystem: "All",
  browserRequirements: "Requires JavaScript. Requires HTML5.",
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
  },
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function RootLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!routing.locales.includes(locale as (typeof routing.locales)[number])) {
    notFound();
    return;
  }
  setRequestLocale(locale);

  return (
    <html
      lang={locale}
      dir={RTL_LOCALES.has(locale) ? "rtl" : "ltr"}
      className={`${inter.variable} ${playfair.variable} ${monochromeDisplay.variable} ${monochromeText.variable} ${monochromeMono.variable}`}
      style={{ colorScheme: "light" }}
    >
      <head>
        {/* WebView/Capacitor + macOS/Chrome dark-mode fix: pin light Chrome
            so the app never switches to dark surfaces in Android WebViews. */}
        <meta name="color-scheme" content="light only" />
        <meta name="supported-color-schemes" content="light" />
        {/* Canonical + hreflang are page-specific. Emitting the locale root
            here made every page claim to be a duplicate of /{locale}, so the
            per-page metadata (localizedMetadata) owns these tags instead. */}
        <link rel="icon" type="image/png" sizes="512x512" href="/logo.png" />
        <link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png" />
        <link rel="icon" type="image/png" sizes="96x96" href="/favicon-96x96.png" />
        <link rel="icon" type="image/png" sizes="48x48" href="/favicon-48x48.png" />
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
        <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-icon.png" />
        <link rel="apple-touch-icon-precomposed" sizes="180x180" href="/apple-touch-icon-precomposed.png" />
        <link rel="manifest" href="/manifest.webmanifest" />
      </head>
      <body className="antialiased">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteJsonLd) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(webAppJsonLd) }}
        />

        {/* Architectural 4-column visible grid lines */}
        <div className="fixed inset-0 pointer-events-none z-0 hidden lg:block" aria-hidden="true">
          <div className="max-w-[1600px] mx-auto h-full flex justify-between px-16">
            <div className="w-px h-full bg-[#1A1A1A]/5" />
            <div className="w-px h-full bg-[#1A1A1A]/5" />
            <div className="w-px h-full bg-[#1A1A1A]/5" />
            <div className="w-px h-full bg-[#1A1A1A]/5" />
          </div>
        </div>

        <NextIntlClientProvider>
          <AuthProvider>
            <EmailVerifyGate>
              <OnboardingProvider>
                <div className="flex h-[100dvh] w-full overflow-hidden relative z-10">
                  <Navigation />
                  <ShellMain>{children}</ShellMain>
                </div>
                <OnboardingModal />
                <OnboardingTrigger />
                <GlobalFilterSheet />
                <PwaInstallPrompt />
              </OnboardingProvider>
            </EmailVerifyGate>
          </AuthProvider>
        </NextIntlClientProvider>
        <SafeAnalytics />
      </body>
    </html>
  );
}
