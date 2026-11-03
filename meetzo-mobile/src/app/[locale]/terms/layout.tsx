import { localizedMetadata } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  return localizedMetadata(
    locale,
    "/terms",
    "Terms of Service - Meetzo",
    "Meetzo Terms of Service and User Agreement"
  );
}

export default function TermsLayout({ children }: { children: React.ReactNode }) {
  return children;
}