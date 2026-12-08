import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "coach" });
  return {
    title: `${t("title")} | Meetzo`,
    description: t("description"),
  };
}

export default function CoachLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}