import { localizedMetadata } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  return localizedMetadata(
    locale,
    "/data-deletion",
    "Data Deletion Policy - Meetzo",
    "Meetzo Data Deletion Policy - How to delete your account and personal data"
  );
}

export default function DataDeletionLayout({ children }: { children: React.ReactNode }) {
  return children;
}