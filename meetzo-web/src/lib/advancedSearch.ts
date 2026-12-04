/**
 * Advanced Search System
 * Provides sophisticated search capabilities for profiles and content
 * 
 * NEW MODULE - AGGRESSIVE EXPANSION
 */

import { getApiUrl } from "./api";

export interface SearchFilters {
  location?: string;
  radius?: number; // km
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
  distance: number;
  photos: string[];
  interests: string[];
  prompts: Record<string, string>;
  activityScore: number;
  mutualCount: number;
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

// Advanced profile search
export async function advancedSearch(
  filters: SearchFilters,
  signal?: AbortSignal
): Promise<SearchResponse | null> {
  try {
    const params = new URLSearchParams();
    
    if (filters.location) params.set("location", filters.location);
    if (filters.radius) params.set("radius", filters.radius.toString());
    if (filters.ageMin) params.set("ageMin", filters.ageMin.toString());
    if (filters.ageMax) params.set("ageMax", filters.ageMax.toString());
    if (filters.distance) params.set("distance", filters.distance.toString());
    if (filters.interests && filters.interests.length > 0) {
      params.set("interests", filters.interests.join(","));
    }
    if (filters.lifestyle && filters.lifestyle.length > 0) {
      params.set("lifestyle", filters.lifestyle.join(","));
    }
    if (filters.heightMin) params.set("heightMin", filters.heightMin.toString());
    if (filters.heightMax) params.set("heightMax", filters.heightMax.toString());
    if (filters.education && filters.education.length > 0) {
      params.set("education", filters.education.join(","));
    }
    if (filters.profession && filters.profession.length > 0) {
      params.set("profession", filters.profession.join(","));
    }
    if (filters.religion && filters.religion.length > 0) {
      params.set("religion", filters.religion.join(","));
    }
    if (filters.smoking !== undefined) params.set("smokers", String(filters.smoking));
    if (filters.drinking !== undefined) params.set("drinkers", String(filters.drinking));
    if (filters.exercise?.length) params.set("exercise", filters.exercise.join(","));
    if (filters.diet?.length) params.set("diet", filters.diet.join(","));
    if (filters.politics?.length) params.set("politics", filters.politics.join(","));
    if (filters.verified) params.set("verified", "true");
    if (filters.query) params.set("q", filters.query);
    if (filters.gender && filters.gender.length > 0) {
      params.set("gender", filters.gender.join(","));
    }
    if (filters.lookingFor && filters.lookingFor.length > 0) {
      params.set("lookingFor", filters.lookingFor.join(","));
    }
    if (filters.orderBy) params.set("orderBy", filters.orderBy);
    if (filters.limit) params.set("limit", filters.limit.toString());
    if (filters.offset) params.set("offset", filters.offset.toString());
    
    const response = await fetch(
      `${getApiUrl("/api/search/advanced")}?${params.toString()}`,
      {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        signal,
      }
    );

    if (!response.ok) {
      console.error("Advanced search failed:", response.status);
      return null;
    }

    const payload = await response.json() as {
      results?: Array<Record<string, unknown>>;
      total?: number;
      hasMore?: boolean;
    };
    const toArray = (value: unknown): string[] => {
      if (Array.isArray(value)) return value.map(String);
      if (typeof value !== "string") return [];
      try {
        const parsed: unknown = JSON.parse(value);
        return Array.isArray(parsed) ? parsed.map(String) : [];
      } catch {
        return [];
      }
    };
    const results: SearchResult[] = (payload.results || []).map((row) => ({
      uid: String(row.uid || ""),
      name: String(row.name || row.fullName || row.full_name || ""),
      age: Number(row.age || 0),
      distance: Number(row.distance ?? row.distanceKm ?? 0),
      photos: toArray(row.photos),
      interests: toArray(row.interests),
      prompts: row.prompts && typeof row.prompts === "object" ? row.prompts as Record<string, string> : {},
      activityScore: Number(row.activityScore || 0),
      mutualCount: Number(row.mutualCount || 0),
    }));
    return {
      results,
      total: Number(payload.total ?? results.length),
      hasMore: Boolean(payload.hasMore),
      filters: { activeLocation: filters.location || "", activeFilters: filters },
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      console.warn("Search aborted");
      return null;
    }
    console.error("Error in advanced search:", error);
    return null;
  }
}

// Get search suggestions based on current input
export async function getSearchSuggestions(
  query: string,
  type: "interest" | "location" | "education" | "profession" = "interest"
): Promise<string[]> {
  if (!query || query.length < 2) return [];
  
  try {
    const response = await fetch(
      getApiUrl(`/api/search/suggest?q=${encodeURIComponent(query)}&type=${type}`),
      {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
        },
      }
    );

    if (!response.ok) return [];
    const data = await response.json();
    return data.suggestions || [];
  } catch (error) {
    console.error("Failed to get search suggestions:", error);
    return [];
  }
}

// Save a search filter
export async function saveSearchFilter(name: string, filters: SearchFilters): Promise<boolean> {
  try {
    const response = await fetch(getApiUrl("/api/search/filters"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ name, filters }),
    });

    return response.ok;
  } catch (error) {
    console.error("Failed to save search filter:", error);
    return false;
  }
}

// Get saved search filters
export async function getSavedSearchFilters(): Promise<SearchFilters[]> {
  try {
    const response = await fetch(getApiUrl("/api/search/filters"), {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) return [];
    const data = await response.json();
    return data.filters || [];
  } catch (error) {
    console.error("Failed to get saved filters:", error);
    return [];
  }
}

// Advanced search with voice input support
export async function voiceEnhancedSearch(
  voiceCommand: string,
  currentFilters: SearchFilters
): Promise<SearchFilters> {
  // This would integrate with speech-to-text APIs
  // For now, a simple parsing implementation
  const newFilters = { ...currentFilters };
  
  const locationMatch = voiceCommand.match(/in (\w+(?:\s\w+)*)/i);
  if (locationMatch) {
    newFilters.location = locationMatch[1];
  }
  
  const ageMatch = voiceCommand.match(/(?:age|years old)\s*(?:\d+)\s*(?:to|-)(\d+)/i);
  if (ageMatch) {
    newFilters.ageMax = parseInt(ageMatch[1], 10);
  }
  
  const interestMatch = voiceCommand.match(/(?:interested in|like|love)\s+(\w+)/i);
  if (interestMatch) {
    newFilters.interests = [interestMatch[1]];
  }
  
  return newFilters;
}

const advancedSearchApi = {
  advancedSearch,
  getSearchSuggestions,
  saveSearchFilter,
  getSavedSearchFilters,
  voiceEnhancedSearch,
};

export default advancedSearchApi;
