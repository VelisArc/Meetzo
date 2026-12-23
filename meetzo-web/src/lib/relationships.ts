// Meetzo Web - Advanced Relationship System API Client
// Relationship depth, couple space, mentorship, and connection enhancement features

import { apiFetch } from "./database";

export type RelationshipStatus = "none" | "pending" | "accepted" | "blocked";
export type ConnectionDepth = "acquaintance" | "friend" | "close_friend" | "best_friend";

export interface ConnectionDepthRecord {
  uid: string;
  partnerUid: string;
  depth: ConnectionDepth;
  interactionScore: number;
  lastInteractionAt: string;
  mutualCount: number;
  sharedInterests: string[];
  conversationDays: number;
  messagesCount: number;
  createdAt: string;
}

export interface RelationshipInsight {
  connectionDepth: ConnectionDepth;
  sharedInterests: string[];
  mutualMatches: number;
  conversationDays: number;
  messagesCount: number;
  lastInteractionAt: string;
  compatibilityScore: number;
  suggestions: string[];
}

export interface MutualConnection {
  uid: string;
  fullName: string;
  photos: string[];
  verified: boolean;
  commonInterests: string[];
}

export interface RelationshipStrength {
  totalScore: number;
  depth: ConnectionDepth;
  factors: {
    conversations: number;
    sharedInterests: number;
    mutualMatches: number;
    responseRate: number;
    reciprocity: number;
  };
  level: "building" | "growing" | "strong" | "deep";
}

export interface CoupleSpace {
  matchId: string;
  partnerUids: [string, string];
  sharedBucket: string;
  createdAt: string;
  activityAt: string;
  settings: {
    visibility: "private" | "matches" | "public";
    allowComments: boolean;
    allowReactions: boolean;
  };
}

export interface CoupleSpaceEntry {
  id: string;
  coupleSpaceId: string;
  authorUid: string;
  content: string;
  mediaUrl?: string;
  mediaType?: "image" | "video";
  likes: number;
  comments: number;
  createdAt: string;
}

export type RelationshipCoupleStatus = "active" | "paused" | "ended" | "separated";
export type RelationshipCoupleInvitationStatus = "pending" | "accepted" | "declined" | "cancelled";

export interface RelationshipCouple {
  id: string;
  uid_a: string;
  uid_b: string;
  status: RelationshipCoupleStatus;
  started_at: string;
  updated_at: string | null;
}

export interface RelationshipCoupleInvitation {
  id: string;
  requester_uid: string;
  invitee_uid: string;
  other_uid: string;
  direction: "incoming" | "outgoing";
  status: RelationshipCoupleInvitationStatus;
  created_at: string;
  updated_at: string;
  responded_at: string | null;
}

export interface RelationshipHealthAssessment {
  id: string;
  couple_id: string;
  uid: string;
  assessment_date: string;
  communication_score: number;
  trust_score: number;
  intimacy_score: number;
  conflict_resolution_score: number;
  shared_values_score: number;
  support_score: number;
  fun_score: number;
  growth_score: number;
  overall_score: number;
  notes: string | null;
  created_at: string;
}

export type RelationshipGoalCategory =
  | "communication" | "trust" | "intimacy" | "conflict_resolution" | "shared_values"
  | "support" | "fun" | "growth" | "finances";
export type RelationshipGoalStatus = "active" | "completed" | "paused" | "abandoned";

export interface RelationshipGoal {
  id: string;
  couple_id: string;
  created_by: string;
  category: RelationshipGoalCategory;
  title: string;
  description: string | null;
  milestone: string | null;
  status: RelationshipGoalStatus;
  progress: number;
  target_date: string | null;
  created_at: string;
  updated_at: string;
}

async function relationshipRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(path, init);
  const payload = await response.json().catch(() => ({})) as { error?: string } & Partial<T>;
  if (!response.ok) throw new Error(payload.error || "Relationship request failed.");
  return payload as T;
}

export function listRelationshipCouples() {
  return relationshipRequest<RelationshipCouple[]>("/api/relationship/couples");
}

export function listRelationshipCoupleInvitations() {
  return relationshipRequest<{ invitations: RelationshipCoupleInvitation[] }>("/api/relationship/couple-invitations");
}

export function createRelationshipCoupleInvitation(uidB: string) {
  return relationshipRequest<{ id: string; status: "pending"; reused?: boolean }>(
    "/api/relationship/couple",
    { method: "POST", body: JSON.stringify({ uid_b: uidB }) },
  );
}

export function respondToRelationshipCoupleInvitation(id: string, response: "accept" | "decline") {
  return relationshipRequest<{ id: string; status: RelationshipCoupleInvitationStatus; couple?: RelationshipCouple }>(
    `/api/relationship/couple-invitations/${encodeURIComponent(id)}/respond`,
    { method: "POST", body: JSON.stringify({ response }) },
  );
}

export function cancelRelationshipCoupleInvitation(id: string) {
  return relationshipRequest<{ id: string; status: "cancelled" }>(
    `/api/relationship/couple-invitations/${encodeURIComponent(id)}/cancel`,
    { method: "POST", body: "{}" },
  );
}

export function listRelationshipHealth(coupleId: string) {
  return relationshipRequest<RelationshipHealthAssessment[]>(
    `/api/relationship/couple/${encodeURIComponent(coupleId)}/health`,
  );
}

export function submitRelationshipHealthAssessment(request: {
  couple_id: string;
  communication_score: number;
  trust_score: number;
  intimacy_score: number;
  conflict_resolution_score: number;
  shared_values_score: number;
  support_score: number;
  fun_score: number;
  growth_score: number;
  notes?: string;
}) {
  return relationshipRequest<{ id: string; couple_id: string; overall_score: number; assessment_date: string }>(
    "/api/relationship/health-assessment",
    { method: "POST", body: JSON.stringify(request) },
  );
}

export function listRelationshipGoals(coupleId: string) {
  return relationshipRequest<RelationshipGoal[]>(
    `/api/relationship/couple/${encodeURIComponent(coupleId)}/goals`,
  );
}

export function createRelationshipGoal(request: {
  couple_id: string;
  category: RelationshipGoalCategory;
  title: string;
  description?: string;
  target_date?: string;
}) {
  return relationshipRequest<{ id: string; couple_id: string; status: "active"; progress: number }>(
    "/api/relationship/goals",
    { method: "POST", body: JSON.stringify(request) },
  );
}

export function updateRelationshipGoal(id: string, request: {
  progress?: number;
  status?: RelationshipGoalStatus;
  milestone?: string | null;
}) {
  return relationshipRequest<Pick<RelationshipGoal, "id" | "couple_id" | "progress" | "status" | "milestone" | "updated_at">>(
    `/api/relationship/goals/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(request) },
  );
}
