import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const nav = await getTranslations({ locale, namespace: "nav" });
  const calls = await getTranslations({ locale, namespace: "calls" });
  return {
    title: nav("calls"),
    description: calls("description"),
  };
}

export default function CallsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
