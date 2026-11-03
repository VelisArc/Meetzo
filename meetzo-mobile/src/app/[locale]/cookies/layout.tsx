import { localizedMetadata } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  return localizedMetadata(
    locale,
    "/cookies",
    "Cookie Policy - Meetzo",
    "Meetzo Cookie Policy - How we use cookies and similar technologies"
  );
}

export default function CookiesLayout({ children }: { children: React.ReactNode }) {
  return children;
}