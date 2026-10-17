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
    <NextIntlClientProvider>
      <AuthProvider>
        <EmailVerifyGate>
          <OnboardingProvider>
            <div className="flex-1 flex h-full min-h-0 w-full overflow-hidden relative z-10">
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
  );
}
