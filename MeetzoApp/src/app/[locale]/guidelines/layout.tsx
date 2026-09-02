import { localizedMetadata } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  return localizedMetadata(
    locale,
    "/guidelines",
    "Community Guidelines - Meetzo",
    "Meetzo Community Guidelines - Rules for respectful and safe interactions"
  );
}

export default function GuidelinesLayout({ children }: { children: React.ReactNode }) {
  return children;
}