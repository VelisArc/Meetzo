/** Authenticated Date Debrief helpers. */

import { apiFetch } from "./database";

export type DebriefPerson = { uid: string; name: string; photo: string | null };

export type DebriefEntry = {
  id: string;
  partner: DebriefPerson;
  dateOn: string;
  datePlanId: string | null;
  mood: number;
  energy: number;
  spark: number;
  comfort: number;
  wouldSeeAgain: "yes" | "maybe" | "no";
  tags: string[];
  note: string;
  shareWithPartner: boolean;
  safetyFlag: boolean;
  createdAt: string;
  updatedAt: string;
};

export type DebriefSharedEntry = {
  dateOn: string;
  mood: number;
  energy: number;
  spark: number;
  wouldSeeAgain: "yes" | "maybe" | "no";
  tags: string[];
};

export type DebriefAlignment = {
  dateOn: string;
  score: number;
  sameVerdict: boolean;
  verdict: "aligned" | "mixed" | "diverging";
  moodDiff: number;
  energyDiff: number;
  sparkDiff: number;
};

export type DebriefPartnerView = {
  partner: DebriefPerson;
  mine: DebriefEntry[];
  theirs: DebriefSharedEntry[];
  alignments: DebriefAlignment[];
  summary: {
    sharedDates: number;
    averageAlignment: number | null;
    verdicts: Record<string, number>;
  };
};

export type DebriefSummary = {
  totalEntries: number;
  lastEntryAt: string | null;
  sharedPending: number;
  mutualDates: number;
  streakWeeks: number;
};

export type DebriefInsights = {
  totals: {
    entries: number;
    last90Days: number;
    averageMood: number | null;
    averageEnergy: number | null;
    averageSpark: number | null;
    wouldSeeAgain: { yes: number; maybe: number; no: number };
    lowComfort: number;
  };
  recent: {
    averageMood: number | null;
    averageEnergy: number | null;
    averageSpark: number | null;
    sparkTrend: number | null;
  };
  streakWeeks: number;
  tags: Array<{ tag: string; count: number; averageMood: number }>;
  notes: string[];
};

export type DebriefPartner = { uid: string; name: string; photo: string | null; matchedAt: string };

export type DebriefPrompt = { id: string; category: string; prompt: string };

export type DebriefPrompts = { prompts: DebriefPrompt[]; categories: string[] };

export class DebriefRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "DebriefRequestError";
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await apiFetch(path, init);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      typeof payload?.error === "string" ? payload.error : "Something went wrong. Please try again.";
    throw new DebriefRequestError(message, response.status);
  }
  return payload as T;
}

function json(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export type DebriefDraft = {
  partnerUid?: string;
  matchId?: string;
  dateOn: string;
  datePlanId?: string | null;
  mood: number;
  energy: number;
  spark: number;
  comfort: number;
  wouldSeeAgain: "yes" | "maybe" | "no";
  tags: string[];
  note?: string;
  shareWithPartner: boolean;
};

export async function listDebriefs(partnerUid?: string, limit = 50, offset = 0): Promise<{ entries: DebriefEntry[]; total: number; nextOffset: number | null }> {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (partnerUid) params.set("partnerUid", partnerUid);
  return request(`/api/debrief?${params.toString()}`);
}

export async function saveDebrief(draft: DebriefDraft): Promise<DebriefEntry> {
  const res = await request<{ entry: DebriefEntry }>("/api/debrief", json("POST", draft));
  return res.entry;
}

export async function deleteDebrief(id: string): Promise<void> {
  await request(`/api/debrief/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function fetchDebriefSummary(): Promise<DebriefSummary> {
  return request("/api/debrief/summary");
}

export async function fetchDebriefInsights(): Promise<DebriefInsights> {
  return request("/api/debrief/insights");
}

export async function fetchDebriefPartner(partnerUid: string): Promise<DebriefPartnerView> {
  return request(`/api/debrief/partner/${encodeURIComponent(partnerUid)}`);
}

export async function fetchDebriefPrompts(category?: string): Promise<DebriefPrompts> {
  const query = category ? `?category=${encodeURIComponent(category)}` : "";
  return request(`/api/debrief/prompts${query}`);
}

export async function fetchDebriefPartners(): Promise<DebriefPartner[]> {
  const payload = await request<{ partners: DebriefPartner[] }>("/api/debrief/partners");
  return Array.isArray(payload.partners) ? payload.partners : [];
}
