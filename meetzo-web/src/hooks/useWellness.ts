import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/database";

// Types
export type Mood = "happy" | "sad" | "anxious" | "energetic" | "tired" | "neutral" | "excited" | "stressed" | "relaxed";

export type WellnessCategory = 
  | "emotional"
  | "physical"
  | "social"
  | "career"
  | "relationships"
  | "personal_growth"
  | "stress"
  | "sleep"
  | "diet"
  | "exercise"
  | "mindfulness";

export interface MoodCheckin {
  id?: string;
  mood: Mood;
  intensity: number;
  category: WellnessCategory;
  note?: string;
  triggers?: string[];
  timestamp?: string;
}

export interface MoodInsight {
  id: string;
  category: WellnessCategory;
  insightType: "pattern" | "suggestion" | "achievement" | "concern";
  title: string;
  description: string;
  priority: "high" | "medium" | "low";
  actionable: boolean;
  createdAt: string;
  acknowledged: boolean;
}

export interface MoodAnalytics {
  totalCheckins: number;
  moodDistribution: Record<string, number>;
  avgIntensity: number;
  trend: "improving" | "declining" | "stable";
  streak: number;
  lastCheckin?: string;
}

// Mood emoji mapping
export const MOOD_EMOJIS: Record<Mood, string> = {
  happy: "😊",
  sad: "😢",
  anxious: "😰",
  energetic: "⚡",
  tired: "😪",
  neutral: "😐",
  excited: "🎉",
  stressed: "😣",
  relaxed: "🧘",
};

// Mood colors
export const MOOD_COLORS: Record<Mood, string> = {
  happy: "#22c55e",
  sad: "#6366f1",
  anxious: "#f97316",
  energetic: "#eab308",
  tired: "#8b5cf6",
  neutral: "#9ca3af",
  excited: "#ec4899",
  stressed: "#ef4444",
  relaxed: "#10b981",
};

// API Functions
const submitMoodCheckinApi = async (checkin: MoodCheckin): Promise<{ success: boolean; id?: string }> => {
  const response = await apiFetch("/api/wellness/mood", {
    method: "POST",
    body: JSON.stringify({
      mood: checkin.mood,
      intensity: checkin.intensity,
      category: checkin.category,
      note: checkin.note,
      triggers: checkin.triggers,
    }),
  });
  if (!response.ok) return { success: false };
  const data = (await response.json()) as { ok: boolean; id?: string; mood?: { color: string; emoji: string } };
  return { success: data.ok, id: data.id };
};

const getMoodAnalyticsApi = async (period: "daily" | "weekly" | "monthly" = "weekly"): Promise<MoodAnalytics> => {
  const response = await apiFetch(`/api/wellness/mood/analytics?period=${period}`);
  if (!response.ok) return { totalCheckins: 0, moodDistribution: {}, avgIntensity: 5, trend: "stable", streak: 0 };
  return response.json();
};

const getWellnessInsightsApi = async (includeAcknowledged = false): Promise<MoodInsight[]> => {
  const response = await apiFetch(`/api/wellness/insights?includeAcknowledged=${includeAcknowledged ? "true" : "false"}`);
  if (!response.ok) return [];
  const data = (await response.json()) as { insights: MoodInsight[] };
  return data.insights || [];
};

const getDailyMoodStatsApi = async (days = 30): Promise<Array<{ date: string; checkins: unknown[] }>> => {
  const response = await apiFetch(`/api/wellness/mood/daily?days=${days}`);
  if (!response.ok) return [];
  return response.json();
};

const acknowledgeInsightApi = async (insightId: string): Promise<boolean> => {
  const response = await apiFetch(`/api/wellness/insights/${insightId}/acknowledge`, {
    method: "POST",
  });
  return response.ok;
};

// Hooks
export function useMoodCheckin() {
  return useMutation({
    mutationFn: submitMoodCheckinApi,
  });
}

export function useMoodAnalytics(period: "daily" | "weekly" | "monthly" = "weekly") {
  return useQuery({
    queryKey: ["mood-analytics", period],
    queryFn: () => getMoodAnalyticsApi(period),
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}

export function useWellnessInsights(includeAcknowledged = false) {
  return useQuery({
    queryKey: ["wellness-insights", includeAcknowledged],
    queryFn: () => getWellnessInsightsApi(includeAcknowledged),
    staleTime: 60 * 1000, // 1 minute
  });
}

export function useDailyMoodStats(days = 30) {
  return useQuery({
    queryKey: ["daily-mood-stats", days],
    queryFn: () => getDailyMoodStatsApi(days),
    staleTime: 60 * 1000, // 1 minute
  });
}

export function useAcknowledgeInsight() {
  const queryClient = useQueryClient();
  
  return useMutation({
    mutationFn: acknowledgeInsightApi,
    onSuccess: (_, _insightId) => {
      queryClient.invalidateQueries({ queryKey: ["wellness-insights"] });
    },
  });
}

// Helper functions
export function getSuggestedCategories(mood: Mood): WellnessCategory[] {
  const moodCategoryMap: Partial<Record<Mood, WellnessCategory[]>> = {
    happy: ["physical", "social", "relationships", "personal_growth"],
    sad: ["emotional", "relationships", "career", "personal_growth"],
    anxious: ["stress", "mindfulness", "sleep", "exercise"],
    energetic: ["exercise", "physical", "career"],
    tired: ["sleep", "stress", "mindfulness"],
    neutral: ["personal_growth", "mindfulness"],
    excited: ["social", "career", "relationships"],
    stressed: ["stress", "sleep", "mindfulness"],
    relaxed: ["mindfulness", "sleep", "stress"],
  };
  return moodCategoryMap[mood] || ["emotional", "personal_growth"];
}

export function calculateStreak(dailyStats: Array<{ date: string; checkins: unknown[] }>): number {
  if (!dailyStats.length) return 0;
  
  const today = new Date().toISOString().split("T")[0];
  let streak = 0;
  
  for (let i = dailyStats.length - 1; i >= 0; i--) {
    const date = dailyStats[i]?.date;
    if (date === today || new Date(date || "").getTime() > Date.now() - 86400000) {
      streak++;
    } else if (streak > 0) {
      break;
    }
  }
  
  return streak;
}

export function analyzeMoodTrends(moodDistribution: Record<string, number> = {}): { 
  dominant: Mood | null; 
  sentiment: "positive" | "negative" | "neutral";
  pattern: string;
} {
  const moods = Object.entries(moodDistribution).sort((a, b) => b[1] - a[1]);
  const dominant = moods[0]?.[0] as Mood | null;
  const total = Object.values(moodDistribution).reduce((a, b) => a + b, 0);
  
  const positiveMoods: Mood[] = ["happy", "excited", "energetic", "relaxed"];
  const negMoods: Mood[] = ["sad", "anxious", "stressed", "tired"];
  
  let posCount = 0, negCount = 0;
  if (moodDistribution) {
    for (const mood of positiveMoods) posCount += moodDistribution[mood] || 0;
    for (const mood of negMoods) negCount += moodDistribution[mood] || 0;
  }
  
  let sentiment: "positive" | "negative" | "neutral" = "neutral";
  if (posCount - negCount > total * 0.2) sentiment = "positive";
  else if (negCount - posCount > total * 0.2) sentiment = "negative";
  
  let pattern = "Balanced";
  if (sentiment === "positive") pattern = "Great! You're feeling positive most of the time";
  else if (sentiment === "negative") pattern = "You seem to be going through a challenging period";
  
  return { dominant, sentiment, pattern };
}