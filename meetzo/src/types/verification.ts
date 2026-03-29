export const verificationSessionStatuses = ["pending", "verified", "failed", "expired", "cancelled"] as const;

export type VerificationSessionStatus = (typeof verificationSessionStatuses)[number];

export type VerificationSessionSnapshot = {
  id: string;
  uid: string;
  token?: string;
  requestedGender: "woman" | "man" | "non_binary" | "prefer_not_to_say";
  status: VerificationSessionStatus;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  completedAt: string | null;
  failureReason: string | null;
  resultMessage: string | null;
  verificationMethod: string | null;
  verificationConfidence: number | null;
  startedFrom: string;
};
