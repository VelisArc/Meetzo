import { redirect } from "next/navigation";

export default async function ChatMatchRedirectPage({
  params,
}: {
  params: Promise<{ locale: string; matchId: string }>;
}) {
  const { locale, matchId } = await params;
  redirect(`/${locale}/chat?match=${encodeURIComponent(matchId)}`);
}
