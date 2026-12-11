"use client";

import { useLocale, useTranslations } from "next-intl";
import { MOOD_COLORS } from "@/hooks/useWellness";

interface DailyMoodCalendarProps {
  dailyStats?: Array<{ date: string; checkins: unknown[] }>;
}

export function DailyMoodCalendar({ dailyStats = [] }: DailyMoodCalendarProps) {
  const t = useTranslations("wellness");
  const locale = useLocale();
  // 2021-01-03 was a Sunday; derive short weekday names for the active locale.
  const weekdayLabels = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2021, 0, 3 + i))),
  );

  if (dailyStats.length === 0) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          {t("calendar.title")}
        </h3>
        <p className="text-gray-600 dark:text-gray-400">
          {t("calendar.noData")}
        </p>
      </div>
    );
  }

  // Get current month data
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  
  // Calculate first day of month and number of days
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  
  // Get checkins for current month
  const currentMonthCheckins = dailyStats.filter(d => {
    const date = new Date(d.date);
    return date.getFullYear() === year && date.getMonth() === month;
  });

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
      <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
        {t("calendar.title")}
      </h3>

      <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4">
        <div className="grid grid-cols-7 gap-px mb-2">
          {weekdayLabels.map((day) => (
            <div key={day} className="text-center text-xs font-medium text-gray-500 dark:text-gray-400 py-2">
              {day}
            </div>
          ))}
        </div>
        
        <div className="grid grid-cols-7 gap-px">
          {/* Empty cells */}
          {Array.from({ length: firstDay }, (_, i) => (
            <div key={`empty-${i}`} className="h-10 bg-gray-50 dark:bg-gray-700"></div>
          ))}
          
          {/* Days with checkins */}
          {Array.from({ length: daysInMonth }, (_, i) => {
            const day = i + 1;
            const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
            const dayData = currentMonthCheckins.find(d => d.date === dateStr);
            const checkins = dayData?.checkins as Array<{ mood: string } | undefined> || [];
            const moodCount: Record<string, number> = {};
            checkins.forEach(c => {
              if (c?.mood) {
                moodCount[c.mood] = (moodCount[c.mood] || 0) + 1;
              }
            });
            
            // Get the dominant mood of the day (most frequent mood wins)
            let maxCount = 0;
            let dominantMood: string | undefined;
            Object.entries(moodCount).forEach(([mood, count]) => {
              if (count > maxCount) {
                maxCount = count;
                dominantMood = mood;
              }
            });
            
            return (
              <div
                key={day}
                className="h-10 m-px rounded"
                style={{
                  backgroundColor: dominantMood && MOOD_COLORS[dominantMood as keyof typeof MOOD_COLORS] ? MOOD_COLORS[dominantMood as keyof typeof MOOD_COLORS] : "transparent",
                }}
                title={t("calendar.checkinsTitle", { day, count: checkins.length })}
              >
                <div className="text-center pt-1 text-sm">
                  {day}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      
      <div className="mt-4 text-xs text-gray-500 dark:text-gray-400">
        <p>{t("calendar.hoverHint")}</p>
      </div>
    </div>
  );
}