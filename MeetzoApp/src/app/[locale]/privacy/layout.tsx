import { localizedMetadata } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  return localizedMetadata(
    locale,
    "/privacy",
    "Privacy Policy - Meetzo",
    "Meetzo Privacy Policy - How we collect, use, and protect your data"
  );
}

export default function PrivacyLayout({ children }: { children: React.ReactNode }) {
  return children;
}