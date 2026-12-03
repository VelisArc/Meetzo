// Meetzo Web - Wellness & Mood Tracking API Client
// Real-time mood analysis, wellness check-ins, mental health resources

import { getApiUrl } from "./api";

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
  id?: string;
  category?: string;
  insightType?: "pattern" | "suggestion" | "achievement" | "concern";
  title?: string;
  description?: string;
  priority?: "high" | "medium" | "low";
  actionable?: boolean;
  createdAt?: string;
  acknowledged?: boolean;
}

export interface MoodAnalytics {
  totalCheckins?: number;
  moodDistribution?: Record<string, number>;
  avgIntensity?: number;
  trend?: "improving" | "declining" | "stable";
  streak?: number;
  lastCheckin?: string;
}

export interface DailyMoodStats {
  date?: string;
  checkins?: Array<{
    mood?: string;
    intensity?: number;
    category?: string;
    note?: string;
  }>;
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

/**
 * Submit a mood checkin
 */
export async function submitMoodCheckin(checkin: MoodCheckin): Promise<{ success: boolean; id?: string }> {
  const res = await fetch(getApiUrl("/api/wellness/mood"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(checkin),
    credentials: "include"
  });
  if (!res.ok) return { success: false };
  const data = await res.json() as Promise<{ ok: boolean; id?: string; mood?: { color: string; emoji: string } }>;
  return { success: data.ok, id: data.id };
}

/**
 * Get mood analytics
 */
export async function getMoodAnalytics(period: "daily" | "weekly" | "monthly" = "weekly"): Promise<MoodAnalytics> {
  const res = await fetch(getApiUrl(`/api/wellness/mood/analytics?period=${period}`), {
    method: "GET",
    credentials: "include"
  });
  if (!res.ok) return { totalCheckins: 0, moodDistribution: {}, avgIntensity: 5, trend: "stable", streak: 0 };
  return res.json() as Promise<MoodAnalytics>;
}

/**
 * Get wellness insights
 */
export async function getWellnessInsights(includeAcknowledged = false): Promise<MoodInsight[]> {
  const res = await fetch(getApiUrl(`/api/wellness/insights?includeAcknowledged=${includeAcknowledged ? "true" : "false"}`), {
    method: "GET",
    credentials: "include"
  });
  if (!res.ok) return [];
  const data = await res.json() as Promise<{ insights: MoodInsight[] }>;
  return data.insights || [];
}

/**
 * Acknowledge an insight
 */
export async function acknowledgeInsight(insightId: string): Promise<boolean> {
  const res = await fetch(getApiUrl(`/api/wellness/insights/${insightId}/acknowledge`), {
    method: "POST",
    credentials: "include"
  });
  return res.ok;
}

/**
 * Get daily mood stats
 */
export async function getDailyMoodStats(days = 30): Promise<DailyMoodStats[]> {
  const res = await fetch(getApiUrl(`/api/wellness/mood/daily?days=${days}`), {
    method: "GET",
    credentials: "include"
  });
  if (!res.ok) return [];
  return res.json() as Promise<DailyMoodStats[]>;
}

/**
 * Get wellness category suggestions based on mood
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
 * Calculate streak from daily stats
 */
export function calculateStreak(dailyStats: DailyMoodStats[]): number {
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

/**
 * Analyze mood trends
 */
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