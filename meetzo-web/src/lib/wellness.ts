// Meetzo Web - Advanced Wellness & Mental Health Ecosystem
// Mood tracking, mindfulness, wellness partnerships, and community support


export type MoodValue = "very_sad" | "sad" | "neutral" | "happy" | "very_happy";
export type MindfulnessType = "meditation" | "breathing" | "gratitude" | "journaling" | "movement";
export type WellnessActivity = "walk" | "exercise" | "yoga" | "reading" | "creative" | "social";

export interface MoodEntry {
  id: string;
  uid: string;
  mood: MoodValue;
  energy: number; // 1-10
  stress: number; // 1-10
  notes: string;
  triggers: string[];
  activitiesTried: string[];
  createdAt: string;
}

export interface MoodTrend {
  period: string; // "7d", "30d", "90d"
  avgMood: number;
  avgEnergy: number;
  avgStress: number;
  streak: number; // consecutive days of mood > 3
  improvementRate: number; // % improvement in mood
}

export interface WellnessCheckin {
  id: string;
  uid: string;
  mood: MoodValue;
  energy: number;
  stress: number;
  wellWatered: boolean;
  movedToday: boolean;
  sleepHours: number;
  createdAt: string;
}

export interface MindfulnessSession {
  id: string;
  uid: string;
  type: MindfulnessType;
  durationMinutes: number;
  completed: boolean;
  notes: string;
  createdAt: string;
}

export interface WellnessPartner {
  uid: string;
  partnerUid: string;
  role: "accountability" | "checkin_buddy" | "activity_partner";
  status: "pending" | "active" | "paused";
  lastCheckinAt: string | null;
  createdAt: string;
}

export interface WellnessInsight {
  moodTrend: MoodTrend;
  patterns: {
    timeOfDay: Record<string, MoodValue>;
    dayOfWeek: Record<string, number>;
    activities: Record<string, number>;
  };
  suggestions: string[];
  resources: string[];
}

export interface SelfCareGoal {
  id: string;
  uid: string;
  type: "daily" | "weekly" | "monthly";
  title: string;
  targetCount: number;
  currentCount: number;
  unit: "times" | "minutes" | "days";
  completed: boolean;
  streak: number;
  createdAt: string;
  completedAt: string | null;
}

export interface WellnessResource {
  id: string;
  title: string;
  description: string;
  type: "article" | "video" | "audio" | "podcast" | "community_thread";
  url: string;
  tags: string[];
  helpfulCount: number;
  createdAt: string;
}
