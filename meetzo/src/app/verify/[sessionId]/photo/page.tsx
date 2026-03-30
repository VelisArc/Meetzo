import { VerificationJourney } from "@/components/verification-journey";

type VerificationPhotoPageProps = {
  params: Promise<{
    sessionId: string;
  }>;
};

export default async function VerificationPhotoPage({ params }: VerificationPhotoPageProps) {
  const { sessionId } = await params;
  return <VerificationJourney sessionId={sessionId} step="photo" />;
}
