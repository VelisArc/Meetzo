import { VerificationJourney } from "@/components/verification-journey";

type VerificationClipPageProps = {
  params: Promise<{
    sessionId: string;
  }>;
};

export default async function VerificationClipPage({ params }: VerificationClipPageProps) {
  const { sessionId } = await params;
  return <VerificationJourney sessionId={sessionId} step="clip" />;
}
