import { localizedMetadata } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  return localizedMetadata(
    locale,
    "/refund",
    "Refund Policy - Meetzo",
    "Meetzo Refund Policy - Subscriptions, refunds and billing terms"
  );
}

export default function RefundLayout({ children }: { children: React.ReactNode }) {
  return children;
}