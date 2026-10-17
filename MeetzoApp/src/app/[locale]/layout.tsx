import type { Metadata, Viewport } from "next";
import { Inter, Playfair_Display } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { AuthProvider } from "@/components/AuthProvider";
import { OnboardingProvider } from "@/components/onboarding";
import OnboardingModal from "@/components/onboarding/OnboardingModal";
import OnboardingTrigger from "@/components/onboarding/OnboardingTrigger";
import GlobalFilterSheet from "@/components/GlobalFilterSheet";
import Navigation from "@/components/Navigation";
import TopBar from "@/components/TopBar";
import PwaInstallPrompt from "@/components/PwaInstallPrompt";
import EmailVerifyGate from "@/components/EmailVerifyGate";
import MainLayoutWrapper from "@/components/MainLayoutWrapper";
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

export const viewport: Viewport = {
  themeColor: "#171924",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://meetzo.online";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Meetzo — Find Your Match & Meaningful Connections",
    template: "%s | Meetzo",
  },
  description: "Discover genuine connections, verified profiles, and end-to-end encrypted chats on Meetzo. Swipe, match, and date on the luxury social discovery platform.",
  keywords: [
    "dating app",
    "meet singles",
    "find love",
    "dating online",
    "match and chat",
    "encrypted chat dating",
    "verified dating app",
    "Meetzo",
    "luxury dating",
    "private chat",
  ],
  authors: [{ name: "Meetzo", url: SITE_URL }],
  creator: "Meetzo",
  publisher: "Meetzo",
  applicationName: "Meetzo",
  generator: "Next.js",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icon.png",
    shortcut: "/icon.png",
    apple: "/apple-icon.png",
  },
  appleWebApp: {
    capable: true,
    title: "Meetzo",
    statusBarStyle: "default",
  },
  openGraph: {
    title: "Meetzo — Find Your Match & Meaningful Connections",
    description: "Discover genuine connections, verified profiles, and end-to-end encrypted chats on Meetzo. Swipe, match, and date on the luxury social platform.",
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
    description: "Discover genuine connections, verified profiles, and end-to-end encrypted chats on Meetzo. Swipe, match, and date on the luxury social platform.",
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
  }
  setRequestLocale(locale);

  return (
    <html lang={locale} dir={RTL_LOCALES.has(locale) ? "rtl" : "ltr"} className={`${inter.variable} ${playfair.variable} h-full w-full`}>
      <head>
        <link rel="canonical" href={`${SITE_URL}/${locale}`} />
        {routing.locales.map((l) => (
          <link key={l} rel="alternate" hrefLang={l} href={`${SITE_URL}/${l}`} />
        ))}
        <link rel="alternate" hrefLang="x-default" href={`${SITE_URL}/en`} />
        <link rel="icon" href="/icon.png" />
        <link rel="apple-touch-icon" href="/apple-icon.png" />
        <link rel="manifest" href="/manifest.webmanifest" />
      </head>
      <body className="antialiased overscroll-none overflow-hidden h-full w-full bg-surface">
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
                <div className="flex h-full w-full overflow-hidden relative z-10">
                  <Navigation />
                  <main className="flex-1 flex flex-col min-h-0 min-w-0 w-full max-w-full overflow-x-hidden relative bg-surface">
                    <TopBar />
                    <MainLayoutWrapper>
                      {children}
                    </MainLayoutWrapper>
                  </main>
                </div>
                <OnboardingModal />
                <OnboardingTrigger />
                <GlobalFilterSheet />
                <PwaInstallPrompt />
              </OnboardingProvider>
            </EmailVerifyGate>
          </AuthProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
