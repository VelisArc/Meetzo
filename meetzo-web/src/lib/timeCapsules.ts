/** Authenticated Time Capsule helpers. */

import { apiFetch } from "./database";

export type CapsulePerson = { uid: string; name: string; photo: string | null };

export type Capsule = {
  id: string;
  title: string;
  theme: string;
  unlockAt: string;
  status: "sealed" | "delivered" | "opened" | "cancelled";
  deliveredAt: string | null;
  openedAt: string | null;
  reaction: string | null;
  reactionAt: string | null;
  createdAt: string;
  updatedAt: string;
  spaceId: string | null;
  sender: CapsulePerson;
  recipient: CapsulePerson;
  isSender: boolean;
  isRecipient: boolean;
  locked: boolean;
  unlockDue: boolean;
  canOpen: boolean;
  canEdit: boolean;
  canCancel: boolean;
  canReact: boolean;
  hasMedia: boolean;
  message?: string;
};

export type CapsuleCounts = {
  sealedSent: number;
  sealedReceived: number;
  awaitingOpen: number;
  opened: number;
};

export type CapsuleList = {
  items: Capsule[];
  total: number;
  nextOffset: number | null;
  counts: CapsuleCounts;
};

export type CapsuleStats = {
  sealedSent: number;
  deliveredSent: number;
  sealedReceived: number;
  awaitingOpen: number;
  openedReceived: number;
  reacted: number;
  nextUnlockAt: string | null;
  nextUnlockTitle: string | null;
};

export type CapsuleIdea = { id: string; category: string; prompt: string };

export type EligibleCapsuleMatch = {
  matchId: string;
  partner: { uid: string; name: string; photo: string | null };
};

export class CapsuleRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "CapsuleRequestError";
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await apiFetch(path, init);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof payload?.error === "string" ? payload.error : "Something went wrong. Please try again.";
    throw new CapsuleRequestError(message, response.status);
  }
  return payload as T;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export function listCapsules(params: { box?: "inbox" | "sent" | "all"; status?: string; limit?: number; offset?: number } = {}): Promise<CapsuleList> {
  const query = new URLSearchParams();
  if (params.box) query.set("box", params.box);
  if (params.status) query.set("status", params.status);
  if (params.limit) query.set("limit", String(params.limit));
  if (params.offset) query.set("offset", String(params.offset));
  const suffix = query.toString();
  return request<CapsuleList>(`/api/capsules${suffix ? `?${suffix}` : ""}`);
}

export function getCapsule(id: string): Promise<{ capsule: Capsule }> {
  return request<{ capsule: Capsule }>(`/api/capsules/${encodeURIComponent(id)}`);
}

export function getCapsuleStats(): Promise<{ stats: CapsuleStats; ideas: CapsuleIdea[]; recent: Array<Record<string, unknown>> }> {
  return request(`/api/capsules/stats`);
}

export function getCapsuleIdeas(category?: string): Promise<{ ideas: CapsuleIdea[]; categories: string[] }> {
  const suffix = category ? `?category=${encodeURIComponent(category)}` : "";
  return request(`/api/capsules/ideas${suffix}`);
}

export function createCapsule(input: {
  matchId?: string;
  recipientUid?: string;
  spaceId?: string;
  title: string;
  message: string;
  unlockAt: string;
  theme: string;
}): Promise<{ capsule: Capsule }> {
  return request(`/api/capsules`, json("POST", input));
}

export function updateCapsule(id: string, input: Partial<{ title: string; message: string; unlockAt: string; theme: string }>): Promise<{ capsule: Capsule }> {
  return request(`/api/capsules/${encodeURIComponent(id)}`, json("PATCH", input));
}

export function cancelCapsule(id: string): Promise<{ ok: boolean; status?: string; archived?: boolean }> {
  return request(`/api/capsules/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function openCapsule(id: string): Promise<{ capsule: Capsule }> {
  return request(`/api/capsules/${encodeURIComponent(id)}/open`, { method: "POST" });
}

export function reactToCapsule(id: string, reaction: string): Promise<{ ok: boolean; reaction: string }> {
  return request(`/api/capsules/${encodeURIComponent(id)}/reaction`, json("POST", { reaction }));
}

export function uploadCapsuleMedia(id: string, file: File): Promise<{ ok: boolean; mediaType: string }> {
  const body = new FormData();
  body.append("file", file);
  return request(`/api/capsules/${encodeURIComponent(id)}/media`, { method: "POST", body });
}

export function removeCapsuleMedia(id: string): Promise<{ ok: boolean }> {
  return request(`/api/capsules/${encodeURIComponent(id)}/media`, { method: "DELETE" });
}

/** Fetch a private capsule photo as an object URL. The caller revokes it. */
export async function fetchCapsuleMedia(id: string): Promise<string> {
  const response = await apiFetch(`/api/capsules/${encodeURIComponent(id)}/media`);
  if (!response.ok) throw new CapsuleRequestError("Photo unavailable.", response.status);
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

export async function getCapsuleMatches(): Promise<EligibleCapsuleMatch[]> {
  const response = await apiFetch("/api/couple/eligible-matches");
  if (!response.ok) return [];
  const payload = await response.json().catch(() => ({}));
  return Array.isArray(payload?.matches) ? payload.matches : [];
}
