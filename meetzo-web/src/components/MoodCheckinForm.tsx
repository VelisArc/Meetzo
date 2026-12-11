"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { MOOD_EMOJIS, MOOD_COLORS, type Mood, type WellnessCategory } from "@/hooks/useWellness";
import { Send, Smile as _Smile, CloudLightning as _CloudLightning, RefreshCw } from "lucide-react";

interface MoodCheckinFormProps {
  onSubmit: (checkin: { mood: Mood; intensity: number; category: WellnessCategory; note?: string; triggers?: string[] }) => void;
  isSubmitting?: boolean;
}

const WELLNESS_CATEGORIES: WellnessCategory[] = [
  "emotional", "physical", "social", "career", "relationships",
  "personal_growth", "stress", "sleep", "diet", "exercise", "mindfulness"
];

export function MoodCheckinForm({ onSubmit, isSubmitting = false }: MoodCheckinFormProps) {
  const t = useTranslations("wellness");
  const [mood, setMood] = useState<Mood | "">("");
  const [intensity, setIntensity] = useState(5);
  const [category, setCategory] = useState<WellnessCategory>("emotional");
  const [note, setNote] = useState("");

  const handleSubmit = () => {
    if (!mood) return;
    onSubmit({
      mood,
      intensity,
      category,
      note: note.trim() || undefined,
    });
    // Reset form
    setMood("");
    setIntensity(5);
    setNote("");
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
      <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
        {t("checkin.todayHeading")}
      </h3>

      <div className="space-y-6">
        {/* Mood Selection */}
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            {t("checkin.moodLabel")}
          </label>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(MOOD_EMOJIS) as Mood[]).map((m) => (
              <button
                key={m}
                onClick={() => setMood(m)}
                className={`w-12 h-12 text-2xl rounded-lg transition-all ${
                  mood === m
                    ? "ring-2 ring-blue-500 scale-110"
                    : "hover:scale-110 hover:ring-1 hover:ring-gray-300"
                }`}
                title={t(`moods.${m}`)}
              >
                {MOOD_EMOJIS[m]}
              </button>
            ))}
          </div>
        </div>

        {/* Intensity Slider */}
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            {t("checkin.intensity")}: {intensity}/10 {mood && <span style={{ color: MOOD_COLORS[mood] }}>({MOOD_EMOJIS[mood]})</span>}
          </label>
          <input
            type="range"
            min="1"
            max="10"
            value={intensity}
            onChange={(e) => setIntensity(Number(e.target.value))}
            className="w-full"
          />
          <div className="flex justify-between text-xs text-gray-500 dark:text-gray-400">
            <span>{t("checkin.veryLow")}</span>
            <span>{t("checkin.veryHigh")}</span>
          </div>
        </div>

        {/* Category Selection */}
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            {t("checkin.category")}
          </label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as WellnessCategory)}
            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 focus:ring-2 focus:ring-blue-500"
          >
            {WELLNESS_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t.has(`categories.${c}`) ? t(`categories.${c}`) : c.replace("_", " ").replace(/\b\w/g, l => l.toUpperCase())}
              </option>
            ))}
          </select>
        </div>

        {/* Note */}
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            {t("checkin.note")}
          </label>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("checkin.notePlaceholder")}
            className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 focus:ring-2 focus:ring-blue-500"
            rows={3}
            maxLength={200}
          />
        </div>

        {/* Submit Button */}
        <button
          onClick={handleSubmit}
          disabled={!mood || isSubmitting}
          className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {isSubmitting ? (
            <RefreshCw className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
          {isSubmitting ? t("checkin.sending") : t("checkin.send")}
        </button>
      </div>
    </div>
  );
}