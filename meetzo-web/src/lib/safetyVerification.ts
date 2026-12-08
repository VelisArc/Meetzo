/**
 * Safety & Verification API Client
 * 
 * Client for the Safety & Verification backend endpoints
 */

import { getApiUrl } from "./api";
import { apiFetch } from "./database";

export type VerificationType = "identity" | "video" | "phone" | "email" | "social" | "background";
export type VerificationStatus = "pending" | "in_review" | "approved" | "rejected" | "expired" | "revoked";

export interface VerificationRequest {
  id: string;
  uid: string;
  type: VerificationType;
  status: VerificationStatus;
  submittedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  rejectionReason?: string;
  documentsJson: string;
  selfieUrl?: string;
  videoUrl?: string;
  livenessScore?: number;
  metadataJson?: string;
  expiresAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SafetyScore {
  uid: string;
  overallScore: number;
  components: SafetyScoreComponents;
  badges: SafetyBadge[];
  lastCalculated: string;
  flags: SafetyFlag[];
}

export interface SafetyScoreComponents {
  verification: number;
  behavior: number;
  community: number;
  accountability: number;
}

export interface SafetyBadge {
  id: string;
  name: string;
  description: string;
  icon: string;
  color: string;
  earnedAt: string;
  tier: "bronze" | "silver" | "gold" | "platinum";
}

export interface SafetyFlag {
  type: "warning" | "caution" | "risk";
  code: string;
  message: string;
  severity: number;
  since: string;
}

export interface VerificationBadge {
  hasIdentity: boolean;
  hasVideo: boolean;
  badges: string[];
}

export interface TrustedContact {
  id: string;
  uid: string;
  contactUid: string;
  contactName: string;
  contactPhone: string;
  contactEmail?: string;
  relationship: string;
  isPrimary: boolean;
  verified: boolean;
  verifiedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DateSafetyPlan {
  id: string;
  uid: string;
  matchId?: string;
  title: string;
  location: string;
  meetingTime: string;
  estimatedEndTime?: string;
  trustedContactIds: string[];
  checkInTimes: string[];
  emergencyPlan: string;
  transportationDetails?: string;
  notes?: string;
  status: "draft" | "active" | "completed" | "cancelled";
  createdAt: string;
  updatedAt: string;
}

export interface DateCheckIn {
  id: string;
  planId: string;
  uid: string;
  scheduledAt: string;
  checkedInAt?: string;
  status: "pending" | "checked_in" | "missed" | "escalated";
  location?: { lat: number; lng: number; accuracy: number };
  note?: string;
  escalatedAt?: string;
  escalatedTo?: string[];
}

export interface SafetyReport {
  id: string;
  reporterUid: string;
  reportedUid: string;
  matchId?: string;
  category: "harassment" | "inappropriate_content" | "spam" | "fake_profile" | "scam" | "threat" | "violence" | "underage" | "other";
  subcategory?: string;
  description: string;
  evidenceUrls: string[];
  status: "submitted" | "under_review" | "action_taken" | "dismissed" | "escalated";
  assignedTo?: string;
  reviewedAt?: string;
  actionTaken?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmergencyAlert {
  id: string;
  uid: string;
  triggerType: "manual" | "checkin_missed" | "sos_button" | "location_deviation" | "contact_alert";
  location?: { lat: number; lng: number; accuracy: number };
  message?: string;
  contactedUids: string[];
  status: "active" | "resolved" | "cancelled";
  resolvedAt?: string;
  resolvedBy?: string;
  createdAt: string;
}

// Verification
export async function submitVerification(
  type: VerificationType,
  documents: Array<{ documentType: string; fileUrl: string; extractedData?: Record<string, unknown> }>,
  selfieUrl?: string,
  videoUrl?: string
): Promise<VerificationRequest> {
  const response = await apiFetch(getApiUrl(`/api/safety/verify/${type}`), {
    method: "POST",
    body: JSON.stringify({ documents, selfieUrl, videoUrl }),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to submit verification");
  }
  return response.json();
}

export async function getVerifications(): Promise<{ verifications: VerificationRequest[]; badge: VerificationBadge }> {
  const response = await apiFetch(getApiUrl("/api/safety/verifications"));
  if (!response.ok) throw new Error("Failed to fetch verifications");
  return response.json();
}

// Safety Score
export async function getSafetyScore(): Promise<{ score: SafetyScore }> {
  const response = await apiFetch(getApiUrl("/api/safety/score"));
  if (!response.ok) throw new Error("Failed to fetch safety score");
  return response.json();
}

export async function refreshSafetyScore(): Promise<{ score: SafetyScore }> {
  const response = await apiFetch(getApiUrl("/api/safety/score/refresh"), {
    method: "POST",
  });
  if (!response.ok) throw new Error("Failed to refresh safety score");
  return response.json();
}

// Trusted Contacts
export async function addTrustedContact(
  contactName: string,
  contactPhone: string,
  relationship: string,
  contactEmail?: string,
  isPrimary: boolean = false
): Promise<TrustedContact> {
  const response = await apiFetch(getApiUrl("/api/safety/trusted-contacts"), {
    method: "POST",
    body: JSON.stringify({ contactName, contactPhone, relationship, contactEmail, isPrimary }),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to add trusted contact");
  }
  return response.json();
}

export async function getTrustedContacts(): Promise<TrustedContact[]> {
  const response = await apiFetch(getApiUrl("/api/safety/trusted-contacts"));
  if (!response.ok) throw new Error("Failed to fetch trusted contacts");
  return response.json();
}

export async function verifyTrustedContact(contactId: string, code: string): Promise<void> {
  const response = await apiFetch(getApiUrl(`/api/safety/trusted-contacts/${contactId}/verify`), {
    method: "POST",
    body: JSON.stringify({ code }),
  });
  if (!response.ok) throw new Error("Failed to verify trusted contact");
}

// Date Safety Plans (trusted-contact suite: /api/safety/plan-suite)
export async function createDateSafetyPlan(data: Omit<DateSafetyPlan, "id" | "uid" | "status" | "createdAt" | "updatedAt">): Promise<DateSafetyPlan> {
  const response = await apiFetch(getApiUrl("/api/safety/plan-suite"), {
    method: "POST",
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to create date safety plan");
  }
  const payload = await response.json().catch(() => ({}));
  return payload.plan ?? payload;
}

export async function getDateSafetyPlans(): Promise<DateSafetyPlan[]> {
  const response = await apiFetch(getApiUrl("/api/safety/plan-suite"));
  if (!response.ok) throw new Error("Failed to fetch date safety plans");
  const payload = await response.json().catch(() => ({}));
  return Array.isArray(payload) ? payload : (payload.plans ?? []);
}

export async function activateDateSafetyPlan(planId: string): Promise<void> {
  const response = await apiFetch(getApiUrl(`/api/safety/plan-suite/${planId}/activate`), {
    method: "POST",
  });
  if (!response.ok) throw new Error("Failed to activate date safety plan");
}

export async function checkInDateSafetyPlan(
  planId: string,
  location?: { lat: number; lng: number; accuracy: number },
  note?: string
): Promise<void> {
  const response = await apiFetch(getApiUrl(`/api/safety/plan-suite/${planId}/checkin`), {
    method: "POST",
    body: JSON.stringify({ location, note }),
  });
  if (!response.ok) throw new Error("Failed to check in");
}

// Safety Reports
export async function submitSafetyReport(
  reportedUid: string,
  category: SafetyReport["category"],
  description: string,
  evidenceUrls: string[] = [],
  matchId?: string,
  subcategory?: string
): Promise<SafetyReport> {
  const response = await apiFetch(getApiUrl("/api/safety/report"), {
    method: "POST",
    body: JSON.stringify({ reportedUid, category, description, evidenceUrls, matchId, subcategory }),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to submit report");
  }
  return response.json();
}

export async function getSafetyReports(asReporter: boolean = true): Promise<SafetyReport[]> {
  const response = await apiFetch(getApiUrl(`/api/safety/reports?asReporter=${asReporter}`));
  if (!response.ok) throw new Error("Failed to fetch safety reports");
  return response.json();
}

// Emergency Alerts
export async function triggerEmergencyAlert(
  triggerType: EmergencyAlert["triggerType"],
  location?: { lat: number; lng: number; accuracy: number },
  message?: string
): Promise<EmergencyAlert> {
  const response = await apiFetch(getApiUrl("/api/safety/emergency"), {
    method: "POST",
    body: JSON.stringify({ triggerType, location, message }),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to trigger emergency alert");
  }
  return response.json();
}

export async function resolveEmergencyAlert(alertId: string): Promise<void> {
  const response = await apiFetch(getApiUrl(`/api/safety/emergency/${alertId}/resolve`), {
    method: "POST",
  });
  if (!response.ok) throw new Error("Failed to resolve emergency alert");
}