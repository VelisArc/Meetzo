"use client";

import { useAuth } from "@/components/AuthProvider";
import { getWellnessInsights, getMoodAnalytics, submitMoodCheckin, MOOD_EMOJIS, MOOD_COLORS, type WellnessCategory } from "@/lib/wellness";
import { useState, useEffect } from "react";
import { useRouter } from "@/i18n/navigation";
import { useTranslations } from "next-intl";

type Mood = "happy" | "sad" | "anxious" | "energetic" | "tired" | "neutral" | "excited" | "stressed" | "relaxed";
const WELLNESS_CATEGORIES: WellnessCategory[] = ["emotional", "stress", "sleep", "physical", "relationships", "mindfulness"];

function isWellnessCategory(value: string): value is WellnessCategory {
  return WELLNESS_CATEGORIES.includes(value as WellnessCategory);
}

const MOOD_ORDER: Mood[] = ["happy", "excited", "energetic", "neutral", "relaxed", "tired", "anxious", "stressed", "sad"];

export default function WellnessPage() {
  const { user, loading } = useAuth();
  const isAuthenticated = Boolean(user);
  const router = useRouter();
  const t = useTranslations("wellness");

  const [analytics, setAnalytics] = useState<{
    totalCheckins: number;
    moodDistribution: Record<string, number>;
    avgIntensity: number;
    trend: "improving" | "declining" | "stable";
    streak: number;
  }>({ totalCheckins: 0, moodDistribution: {}, avgIntensity: 5, trend: "stable", streak: 0 });
  
  const [insights, setInsights] = useState<Array<{
    id: string;
    category: string;
    title: string;
    description: string;
    priority: "high" | "medium" | "low";
    actionable: boolean;
  }>>([]);

  const [showMoodSelector, setShowMoodSelector] = useState(false);
  const [selectedMood, setSelectedMood] = useState<Mood>("happy");
  const [intensity, setIntensity] = useState(5);
  const [category, setCategory] = useState<WellnessCategory>("emotional");

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/auth");
      return;
    }
    loadAnalytics();
  }, [loading, user, router]);

  async function loadAnalytics() {
    try {
      const result = await getMoodAnalytics("weekly");
      setAnalytics(result);
    } catch {}

    try {
      setInsights(await getWellnessInsights());
    } catch {}
  }

  async function handleCheckin() {
    try {
      const result = await submitMoodCheckin({ mood: selectedMood, intensity, category });
      if (result.success) {
        setShowMoodSelector(false);
        loadAnalytics();
      }
    } catch {}
  }

  if (loading || !isAuthenticated) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <p>Redirecting to sign in...</p>
      </div>
    );
  }

  return (
    <div className="p-4">
      <h1 className="text-2xl font-bold mb-4">{t("title")}</h1>

      {/* Quick Mood Check */}
      <section className="mb-6">
        <h2 className="text-lg font-semibold mb-2">How are you feeling?</h2>
        <button
          onClick={() => setShowMoodSelector(true)}
          className="w-full p-4 rounded-lg border-2 border-dashed"
        >
          <span className="text-3xl mr-2">😊</span>
          Tap to check in your mood
        </button>
      </section>

      {/* Mood Distribution */}
      <section className="mb-6">
        <h2 className="text-lg font-semibold mb-3">Your Mood Trend</h2>
        <div className="flex items-center gap-2 mb-2">
          <span className="text-sm text-muted-foreground">Trend:</span>
          <span className={`font-medium ${
            analytics.trend === "improving" ? "text-green-500" :
            analytics.trend === "declining" ? "text-red-500" : "text-blue-500"
          }`}>
            {analytics.trend === "improving" ? "↗️ Improving" :
             analytics.trend === "declining" ? "↘️ Declining" :
             "➡️ Stable"}
          </span>
        </div>
        <div className="flex gap-2 mb-2">
          <span className="text-sm text-muted-foreground">Streak: {analytics.streak} days</span>
        </div>
        
        <div className="grid grid-cols-3 gap-2">
          {MOOD_ORDER.map(mood => {
            const count = analytics.moodDistribution[mood] || 0;
            return (
              <div key={mood} className="flex items-center gap-1">
                <span>{MOOD_EMOJIS[mood]}</span>
                <span className="text-xs">{count}</span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Wellness Insights */}
      {insights.length > 0 && (
        <section className="mb-6">
          <h2 className="text-lg font-semibold mb-3">Your Insights</h2>
          {insights.map(insight => (
            <div key={insight.id} className="p-3 rounded-lg border mb-2">
              <div className="flex items-start gap-2">
                <span className="text-lg">{insight.priority === "high" ? "⚠️" : insight.priority === "medium" ? "💡" : "✨"}</span>
                <div>
                  <h3 className="font-medium">{insight.title}</h3>
                  <p className="text-sm text-muted-foreground">{insight.description}</p>
                </div>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Mood Selector Modal */}
      {showMoodSelector && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-background rounded-lg p-4 w-full max-w-sm">
            <h3 className="text-lg font-semibold mb-4">How are you feeling?</h3>
            
            <div className="mb-4">
              <label className="text-sm font-medium mb-2">Mood</label>
              <div className="grid grid-cols-3 gap-2">
                {MOOD_ORDER.map(mood => (
                  <button
                    key={mood}
                    onClick={() => setSelectedMood(mood)}
                    className={`p-2 rounded-lg border-2 ${
                      selectedMood === mood 
                        ? "border-primary bg-primary/10" 
                        : "border-gray-200"
                    }`}
                    style={{ borderColor: selectedMood === mood ? MOOD_COLORS[mood] : undefined }}
                  >
                    <span className="text-2xl">{MOOD_EMOJIS[mood]}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="mb-4">
              <label className="text-sm font-medium mb-2">Intensity (1-10)</label>
              <input
                type="range"
                min="1"
                max="10"
                value={intensity}
                onChange={(e) => setIntensity(Number(e.target.value))}
                className="w-full"
              />
              <div className="flex justify-between text-xs">
                <span>Very mild</span>
                <span>Very strong</span>
              </div>
            </div>

            <div className="mb-4">
              <label className="text-sm font-medium mb-2">Category</label>
              <select
                value={category}
                onChange={(e) => {
                  if (isWellnessCategory(e.target.value)) setCategory(e.target.value);
                }}
                className="w-full p-2 rounded-lg border"
              >
                <option value="emotional">Emotional</option>
                <option value="stress">Stress</option>
                <option value="sleep">Sleep</option>
                <option value="physical">Physical</option>
                <option value="relationships">Relationships</option>
                <option value="mindfulness">Mindfulness</option>
              </select>
            </div>

            <div className="flex gap-2">
              <button
                onClick={() => setShowMoodSelector(false)}
                className="flex-1 p-2 rounded-lg border"
              >
                Cancel
              </button>
              <button
                onClick={handleCheckin}
                className="flex-1 p-2 rounded-lg bg-primary text-primary-foreground"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
