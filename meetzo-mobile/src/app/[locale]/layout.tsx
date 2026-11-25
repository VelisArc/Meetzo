import { NextIntlClientProvider } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { AuthProvider } from "@/components/AuthProvider";
import AccessibilityRuntime from "@/components/AccessibilityRuntime";
import { OnboardingProvider } from "@/components/onboarding";
import OnboardingModal from "@/components/onboarding/OnboardingModal";
import OnboardingTrigger from "@/components/onboarding/OnboardingTrigger";
import GlobalFilterSheet from "@/components/GlobalFilterSheet";
import TrialCelebration from "@/components/TrialCelebration";
import Navigation from "@/components/Navigation";
import TopBar from "@/components/TopBar";
import PwaInstallPrompt from "@/components/PwaInstallPrompt";
import AnnouncementBanner from "@/components/AnnouncementBanner";
import MainLayoutWrapper from "@/components/MainLayoutWrapper";
import ClientOnly from "@/components/ClientOnly";
import LocaleHtmlAttributes from "@/components/LocaleHtmlAttributes";
import { routing } from "@/i18n/routing";

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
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
    <ClientOnly>
      <LocaleHtmlAttributes locale={locale} />
      <NextIntlClientProvider>
        <AuthProvider>
          <AccessibilityRuntime />
          <OnboardingProvider>
            <div className="flex-1 flex h-full min-h-0 w-full overflow-hidden relative z-10">
              <Navigation />
              <main className="flex-1 flex flex-col min-h-0 min-w-0 w-full max-w-full overflow-x-hidden relative bg-surface">
                <TopBar />
                {/* Admin announcements and maintenance notices were web-only;
                    the app showed nothing at all. Same component, same API. */}
                <AnnouncementBanner />
                <MainLayoutWrapper>
                  {children}
                </MainLayoutWrapper>
              </main>
            </div>
            <OnboardingModal />
            <OnboardingTrigger />
            <GlobalFilterSheet />
            <TrialCelebration />
            <PwaInstallPrompt />
          </OnboardingProvider>
        </AuthProvider>
      </NextIntlClientProvider>
    </ClientOnly>
  );
}
