import { redirect } from "next/navigation";

type VerificationIndexPageProps = {
  params: Promise<{
    sessionId: string;
  }>;
  searchParams: Promise<{
    token?: string;
  }>;
};

export default async function VerificationIndexPage({ params, searchParams }: VerificationIndexPageProps) {
  const { sessionId } = await params;
  const { token } = await searchParams;

  redirect(token ? `/verify/${sessionId}/photo?token=${encodeURIComponent(token)}` : `/verify/${sessionId}/photo`);
}
