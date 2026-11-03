import { localizedMetadata } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  return localizedMetadata(
    locale,
    "/safety",
    "Safety Guidelines - Meetzo",
    "Meetzo Safety Guidelines - Stay safe while dating online"
  );
}

export default function SafetyLayout({ children }: { children: React.ReactNode }) {
  return children;
}