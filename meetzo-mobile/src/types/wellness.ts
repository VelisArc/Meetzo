// Wellness and mood detection types for mobile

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

export interface DailyMoodStats {
  date: string;
  checkins: Array<{
    mood: string;
    intensity: number;
    category: string;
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