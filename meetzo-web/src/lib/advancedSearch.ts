/** Authenticated profile search and saved-search helpers. */

import { apiFetch } from "./database";

export interface SearchFilters {
  androidDiscovery?: { activeRecently?: boolean; preferences?: string[]; countries?: string[] };
  countries?: string[];
  preferences?: string[];
  activeRecently?: boolean;
  location?: string;
  radius?: number;
  ageMin?: number;
  ageMax?: number;
  distance?: number;
  interests?: string[];
  lifestyle?: string[];
  heightMin?: number;
  heightMax?: number;
  education?: string[];
  profession?: string[];
  religion?: string[];
  smoking?: boolean;
  drinking?: boolean;
  exercise?: string[];
  diet?: string[];
  politics?: string[];
  verified?: boolean;
  query?: string;
  relationshipGoal?: string[];
  gender?: string[];
  lookingFor?: string[];
  orderBy?: "newest" | "closest" | "most_active" | "likes";
  limit?: number;
  offset?: number;
}


export interface SearchResult {
  uid: string;
  name: string;
  age: number;
  distance: number | null;
  photos: string[];
  interests: string[];
  prompts: Record<string, string>;
  activityScore: number;
  mutualCount: number;
  verified: boolean;
}

export interface SearchResponse {
  results: SearchResult[];
  total: number;
  hasMore: boolean;
  filters: {
    activeLocation: string;
    activeFilters: SearchFilters;
  };
}

export interface SavedSearchFilter {
  id: string;
  name: string;
  filters: SearchFilters;
  createdAt: string;
  updatedAt: string;
}

export class SearchRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "SearchRequestError";
  }
}

function toArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function buildSearchParams(filters: SearchFilters): URLSearchParams {
  const params = new URLSearchParams();
  const scalarKeys = ["location", "query", "orderBy"] as const;
  for (const key of scalarKeys) {
    const value = filters[key];
    if (typeof value === "string" && value.trim()) params.set(key === "query" ? "q" : key, value.trim());
  }
  const numberKeys = ["radius", "distance", "ageMin", "ageMax", "heightMin", "heightMax", "limit", "offset"] as const;
  for (const key of numberKeys) {
    const value = filters[key];
    if (typeof value === "number" && Number.isFinite(value)) params.set(key, String(value));
  }
  const listKeys = ["interests", "education", "profession", "religion", "exercise", "diet", "politics", "gender", "lookingFor", "countries", "preferences"] as const;
  for (const key of listKeys) {
    const values = filters[key];
    if (Array.isArray(values) && values.length) params.set(key, values.slice(0, key === "preferences" ? 40 : 20).join(","));
  }
  if (filters.smoking !== undefined) params.set("smokers", String(filters.smoking));
  if (filters.drinking !== undefined) params.set("drinkers", String(filters.drinking));
  if (filters.verified) params.set("verified", "true");
  if (filters.activeRecently) params.set("activeRecently", "true");
  return params;
}

function normalizeSearchResponse(payload: Record<string, unknown>, filters: SearchFilters): SearchResponse {
  const results: SearchResult[] = (Array.isArray(payload.results) ? payload.results : []).flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const value = row as Record<string, unknown>;
    const uid = String(value.uid || "");
    if (!uid) return [];
    return [{
      uid,
      name: String(value.name || value.fullName || value.full_name || ""),
      age: Number(value.age || 0),
      distance: value.distance === null || value.distance === undefined
        ? null
        : Number(value.distance ?? value.distanceKm ?? 0),
      photos: toArray(value.photos),
      interests: toArray(value.interests),
      prompts: value.prompts && typeof value.prompts === "object" && !Array.isArray(value.prompts)
        ? value.prompts as Record<string, string>
        : {},
      activityScore: Number(value.activityScore || 0),
      mutualCount: Number(value.mutualCount || 0),
      verified: value.verified === true || value.verified === "verified" || value.verified === 1,
    }];
  });
  const filterData = payload.filters && typeof payload.filters === "object"
    ? payload.filters as Record<string, unknown>
    : {};
  return {
    results,
    total: Math.max(0, Number(payload.total ?? results.length)),
    hasMore: Boolean(payload.hasMore),
    filters: {
      activeLocation: typeof filterData.activeLocation === "string" ? filterData.activeLocation : filters.location || "",
      activeFilters: filters,
    },
  };
}

/** Search uses the same auth token and safe retry behavior as the rest of the app. */
export async function searchProfiles(filters: SearchFilters, signal?: AbortSignal): Promise<SearchResponse> {
  const query = buildSearchParams(filters);
  const response = await apiFetch(`/api/search/advanced?${query.toString()}`, { signal }, 2);
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    throw new SearchRequestError(typeof payload.error === "string" ? payload.error : "Search could not be completed.", response.status);
  }
  return normalizeSearchResponse(payload, filters);
}

/** Backward-compatible nullable wrapper for callers that prefer empty-state handling. */
export async function advancedSearch(filters: SearchFilters, signal?: AbortSignal): Promise<SearchResponse | null> {
  try {
    return await searchProfiles(filters, signal);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return null;
    console.error("Error in advanced search:", error);
    return null;
  }
}

export async function getSearchSuggestions(
  query: string,
  type: "interest" | "location" | "education" | "profession" = "interest",
): Promise<string[]> {
  if (query.trim().length < 2) return [];
  const params = new URLSearchParams({ q: query.trim().slice(0, 80), type });
  const response = await apiFetch(`/api/search/suggest?${params.toString()}`, {}, 1);
  if (!response.ok) return [];
  const data = await response.json().catch(() => ({})) as { suggestions?: unknown };
  return Array.isArray(data.suggestions) ? data.suggestions.filter((item): item is string => typeof item === "string") : [];
}

export async function createSavedSearchFilter(name: string, filters: SearchFilters): Promise<SavedSearchFilter> {
  const criteria = { ...filters };
  delete criteria.limit;
  delete criteria.offset;
  const response = await apiFetch("/api/search/filters", {
    method: "POST",
    body: JSON.stringify({ name, filters: criteria }),
  });
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    throw new SearchRequestError(typeof payload.error === "string" ? payload.error : "Search could not be saved.", response.status);
  }
  return {
    id: String(payload.id || ""),
    name: String(payload.name || name),
    filters: payload.filters && typeof payload.filters === "object" ? payload.filters as SearchFilters : criteria,
    createdAt: String(payload.createdAt || ""),
    updatedAt: String(payload.updatedAt || ""),
  };
}

/** Legacy boolean API retained for any older client-side callers. */
export async function saveSearchFilter(name: string, filters: SearchFilters): Promise<boolean> {
  try {
    await createSavedSearchFilter(name, filters);
    return true;
  } catch {
    return false;
  }
}

export async function getSavedSearchFilters(): Promise<SavedSearchFilter[]> {
  const response = await apiFetch("/api/search/filters", {}, 2);
  const payload = await response.json().catch(() => ({})) as { filters?: unknown; error?: string };
  if (!response.ok) throw new SearchRequestError(payload.error || "Saved searches could not be loaded.", response.status);
  if (!Array.isArray(payload.filters)) return [];
  return payload.filters.flatMap((raw): SavedSearchFilter[] => {
    if (!raw || typeof raw !== "object") return [];
    const item = raw as Partial<SavedSearchFilter>;
    if (typeof item.id !== "string" || typeof item.name !== "string" || !item.filters || typeof item.filters !== "object") return [];
    return [{
      id: item.id,
      name: item.name,
      filters: item.filters,
      createdAt: typeof item.createdAt === "string" ? item.createdAt : "",
      updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : "",
    }];
  });
}

export async function deleteSavedSearchFilter(name: string): Promise<void> {
  const response = await apiFetch(`/api/search/filters/${encodeURIComponent(name)}`, { method: "DELETE" });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({})) as { error?: string };
    throw new SearchRequestError(payload.error || "Saved search could not be deleted.", response.status);
  }
}

/** Turn a short voice transcript into explicit filters without calling a third-party service. */
export async function voiceEnhancedSearch(voiceCommand: string, currentFilters: SearchFilters): Promise<SearchFilters> {
  const next = { ...currentFilters };
  const locationMatch = voiceCommand.match(/\bin\s+([\p{L}][\p{L}\s'-]{1,50})/iu);
  if (locationMatch) next.location = locationMatch[1].trim();
  const ageMatch = voiceCommand.match(/\b(?:age(?:d)?\s*)?(\d{2})\s*(?:to|through|[-–])\s*(\d{2})\b/i);
  if (ageMatch) {
    next.ageMin = Math.max(18, Math.min(60, Number(ageMatch[1])));
    next.ageMax = Math.max(next.ageMin, Math.min(60, Number(ageMatch[2])));
  }
  const distanceMatch = voiceCommand.match(/\b(?:within|under|less than)\s+(\d{1,5})\s*(?:km|kilometers?)\b/i);
  if (distanceMatch) next.distance = Math.max(1, Math.min(20_000, Number(distanceMatch[1])));
  const interestMatch = voiceCommand.match(/\b(?:interested in|like|love)\s+([\p{L}][\p{L}\s'-]{1,50})/iu);
  if (interestMatch) next.interests = [interestMatch[1].trim()];
  if (/\bverified\b/i.test(voiceCommand)) next.verified = true;
  return next;
}

const advancedSearchApi = {
  advancedSearch,
  searchProfiles,
  getSearchSuggestions,
  saveSearchFilter,
  createSavedSearchFilter,
  deleteSavedSearchFilter,
  getSavedSearchFilters,
  voiceEnhancedSearch,
};

export default advancedSearchApi;
