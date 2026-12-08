import { apiFetch } from "./database";

export type RecommendationSurface = "discover" | "matches" | "community" | "events";

export interface ProfileRecommendationQuery {
  surface?: RecommendationSurface;
  limit?: number;
  offset?: number;
  ageMin?: number;
  ageMax?: number;
  verified?: boolean;
  distance?: number;
  interests?: string[];
}

export interface RankedProfileRecommendation {
  id?: string;
  score?: number;
  reason?: string;
  profile?: Record<string, unknown>;
  [key: string]: unknown;
}

export async function getRankedProfileRecommendations(
  query: ProfileRecommendationQuery = {},
): Promise<RankedProfileRecommendation[]> {
  const params = new URLSearchParams();
  if (query.surface) params.set("surface", query.surface);
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.offset !== undefined) params.set("offset", String(query.offset));
  if (query.ageMin !== undefined) params.set("ageMin", String(query.ageMin));
  if (query.ageMax !== undefined) params.set("ageMax", String(query.ageMax));
  if (query.verified) params.set("verified", "true");
  if (query.distance !== undefined) params.set("distance", String(query.distance));
  if (query.interests?.length) params.set("interests", query.interests.join(","));

  const response = await apiFetch(`/api/recommendations/profiles?${params.toString()}`);
  if (!response.ok) throw new Error(`Could not load profile recommendations (${response.status}).`);
  const payload = (await response.json()) as { recommendations?: RankedProfileRecommendation[] };
  return Array.isArray(payload.recommendations) ? payload.recommendations : [];
}

export async function submitProfileRecommendationFeedback(input: {
  recommendationId: string;
  action: "click" | "dismiss" | "like" | "pass";
  surface?: RecommendationSurface;
}): Promise<void> {
  const response = await apiFetch("/api/recommendations/feedback", {
    method: "POST",
    body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error(`Could not save recommendation feedback (${response.status}).`);
}

export async function explainProfileRecommendation(recommendationId: string): Promise<unknown> {
  const response = await apiFetch(
    `/api/recommendations/explain/${encodeURIComponent(recommendationId)}`,
  );
  if (!response.ok) throw new Error(`Could not load recommendation explanation (${response.status}).`);
  return response.json();
}
