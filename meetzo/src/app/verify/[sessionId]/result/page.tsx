import { VerificationJourney } from "@/components/verification-journey";

type VerificationResultPageProps = {
  params: Promise<{
    sessionId: string;
  }>;
};

export default async function VerificationResultPage({ params }: VerificationResultPageProps) {
  const { sessionId } = await params;
  return <VerificationJourney sessionId={sessionId} step="result" />;
}
