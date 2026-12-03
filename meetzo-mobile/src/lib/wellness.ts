// Meetzo Mobile - Wellness & Mood Tracking Client API
// Real-time mood analysis, wellness check-ins, mental health resources

import { apiFetch } from "./database";
import type { Mood, WellnessCategory, MoodCheckin, MoodInsight, MoodAnalytics, DailyMoodStats } from "@/types/wellness";

export { Mood, WellnessCategory, MoodCheckin, MoodInsight, MoodAnalytics, DailyMoodStats };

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

/**
 * Submit a mood checkin
 */
export async function submitMoodCheckin(checkin: MoodCheckin): Promise<{ success: boolean; id?: string }> {
  try {
    const res = await apiFetch("/api/wellness/mood", {
      method: "POST",
      body: JSON.stringify(checkin),
    });
    if (!res.ok) return { success: false };
    const data = await res.json() as { ok: boolean; id?: string; mood?: { color: string; emoji: string } };
    return { success: data.ok, id: data.id };
  } catch {
    return { success: false };
  }
}

/**
 * Get mood analytics
 */
export async function getMoodAnalytics(period: "daily" | "weekly" | "monthly" = "weekly"): Promise<MoodAnalytics> {
  try {
    const res = await apiFetch(`/api/wellness/mood/analytics?period=${period}`, { method: "GET" });
    if (!res.ok) return { totalCheckins: 0, moodDistribution: {}, avgIntensity: 5, trend: "stable", streak: 0 };
    return await res.json() as MoodAnalytics;
  } catch {
    return { totalCheckins: 0, moodDistribution: {}, avgIntensity: 5, trend: "stable", streak: 0 };
  }
}

/**
 * Get wellness insights
 */
export async function getWellnessInsights(includeAcknowledged = false): Promise<MoodInsight[]> {
  try {
    const res = await apiFetch(`/api/wellness/insights?includeAcknowledged=${includeAcknowledged ? "true" : "false"}`, { method: "GET" });
    if (!res.ok) return [];
    const data = await res.json() as { insights: MoodInsight[] };
    return data.insights || [];
  } catch {
    return [];
  }
}

/**
 * Acknowledge an insight
 */
export async function acknowledgeInsight(insightId: string): Promise<boolean> {
  try {
    const res = await apiFetch(`/api/wellness/insights/${insightId}/acknowledge`, { method: "POST" });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Get daily mood stats
 */
export async function getDailyMoodStats(days = 30): Promise<DailyMoodStats[]> {
  try {
    const res = await apiFetch(`/api/wellness/mood/daily?days=${days}`, { method: "GET" });
    if (!res.ok) return [];
    return await res.json() as DailyMoodStats[];
  } catch {
    return [];
  }
}

/**
 * Get wellness category suggestions
 */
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

/**
 * Calculate streak from checkins
 */
export function calculateStreak(dailyStats: DailyMoodStats[]): number {
  if (!dailyStats.length) return 0;
  
  const today = new Date().toISOString().split("T")[0];
  let streak = 0;
  
  for (let i = dailyStats.length - 1; i >= 0; i--) {
    const date = dailyStats[i].date;
    if (date === today || new Date(date).getTime() > Date.now() - 86400000) {
      streak++;
    } else if (streak > 0) {
      break;
    }
  }
  
  return streak;
}