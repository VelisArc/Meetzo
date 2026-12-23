// Meetzo Mood & Wellness Detection Module
// Real-time mood analysis, wellness check-ins, mental health resources

import { Context } from "hono";
import crypto from "node:crypto";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;

// Wellness assessment categories
export const WELLNESS_CATEGORIES = [
  "emotional",
  "physical", 
  "social",
  "career",
  "relationships",
  "personal_growth",
  "stress",
  "sleep",
  "diet",
  "exercise",
  "mindfulness",
] as const;

type WellnessCategory = typeof WELLNESS_CATEGORIES[number];

// Mood tracking data structures
export interface MoodCheckin {
  id: string;
  uid: string;
  mood: "happy" | "sad" | "anxious" | "energetic" | "tired" | "neutral" | "excited" | "stressed" | "relaxed";
  intensity: number; // 1-10
  category: WellnessCategory;
  note?: string;
  triggers?: string[];
  timestamp: string;
}

export interface MoodTrend {
  period: "daily" | "weekly" | "monthly";
  moods: Array<{ date: string; mood: string; intensity: number; avg: number }>;
  trend: "improving" | "declining" | "stable";
}

export interface WellnessInsight {
  id: string;
  uid: string;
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
  uid: string;
  totalCheckins: number;
  moodDistribution: Record<string, number>;
  avgIntensity: number;
  trend: MoodTrend["trend"];
  streak: number; // consecutive days of checkins
  lastCheckin: string;
}

// Mood mapping
const MOOD_EMOTION_MAP: Record<string, { color: string; emoji: string }> = {
  happy: { color: "#22c55e", emoji: "😊" },
  sad: { color: "#6366f1", emoji: "😢" },
  anxious: { color: "#f97316", emoji: "😰" },
  energetic: { color: "#eab308", emoji: "⚡" },
  tired: { color: "#8b5cf6", emoji: "😪" },
  neutral: { color: "#9ca3af", emoji: "😐" },
  excited: { color: "#ec4899", emoji: "🎉" },
  stressed: { color: "#ef4444", emoji: "😣" },
  relaxed: { color: "#10b981", emoji: "🧘" },
};

// Submit a mood checkin
export async function submitMoodCheckin(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const rl = await checkRateLimit(db, `mood:${auth.uid}`, 3, 3600);
  if (!rl.allowed) return err("Too many checkins. Try again later.", 429);

  const body = await c.req.json() as {
    mood: string;
    intensity: number;
    category: string;
    note?: string;
    triggers?: string[];
  };

  const validMoods = ["happy", "sad", "anxious", "energetic", "tired", "neutral", "excited", "stressed", "relaxed"];
  if (!validMoods.includes(body.mood)) return err("Invalid mood", 400);
  if (!WELLNESS_CATEGORIES.includes(body.category as WellnessCategory)) return err("Invalid category", 400);
  if (body.intensity < 1 || body.intensity > 10) return err("Intensity must be 1-10", 400);

  const id = crypto.randomUUID();
  const stamp = nowIso();

  await db.prepare(`
    INSERT INTO mood_checkins (id, uid, mood, intensity, category, note, triggers, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, auth.uid, body.mood, body.intensity, body.category, body.note || null, body.triggers ? JSON.stringify(body.triggers) : null, stamp).run();

  // Generate insight based on patterns
  const insight = await generateMoodInsight(auth.uid, {
    mood: body.mood,
    intensity: body.intensity,
    category: body.category as WellnessCategory,
  });

  if (insight) {
    await db.prepare(`
      INSERT INTO wellness_insights (id, uid, category, insight_type, title, description, priority, actionable, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(insight.id, auth.uid, insight.category, insight.insightType, insight.title, insight.description, insight.priority, insight.actionable, stamp).run();
  }

  return json({ ok: true, id, mood: MOOD_EMOTION_MAP[body.mood] });
}

// Generate wellness insights based on patterns
async function generateMoodInsight(uid: string, currentCheckin: { mood: string; intensity: number; category: WellnessCategory }): Promise<WellnessInsight | null> {
  const db = getDB();

  // Get recent checkins for this category
  const recent = await db.prepare(`
    SELECT mood, intensity, created_at FROM mood_checkins 
    WHERE uid = ? AND category = ? AND datetime(created_at) > datetime('now', '-7 days')
    ORDER BY created_at ASC
  `).bind(uid, currentCheckin.category).all<Record<string, unknown>>();

  const count = (recent.results?.length || 0);

  // Pattern detection
  if (count >= 3) {
    const moods = (recent.results || []).map(r => r.mood as string);
    const intensities = (recent.results || []).map(r => Number(r.intensity));
    const avgIntensity = intensities.reduce((a, b) => a + b, 0) / intensities.length;

    // Check for declining mood
    const moodCounts: Record<string, number> = {};
    for (const m of moods) {
      moodCounts[m] = (moodCounts[m] || 0) + 1;
    }

    const topMood = Object.entries(moodCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || "";

    if (avgIntensity < 4 && topMood === "sad") {
      return {
        id: crypto.randomUUID(),
        uid,
        category: currentCheckin.category,
        insightType: "suggestion",
        title: "Take a moment for yourself",
        description: "You've noted feeling sad multiple times this week. Would you like to explore some self-care activities?",
        priority: "medium",
        actionable: true,
        createdAt: nowIso(),
        acknowledged: false,
      };
    }

    if (avgIntensity > 7 && topMood === "excited") {
      return {
        id: crypto.randomUUID(),
        uid,
        category: currentCheckin.category,
        insightType: "achievement",
        title: "Feeling great!",
        description: "Your positive mood trend is strong! Keep up the good work.",
        priority: "low",
        actionable: false,
        createdAt: nowIso(),
        acknowledged: false,
      };
    }
  }

  // Category-specific suggestions
  if (currentCheckin.category === "sleep" && currentCheckin.intensity > 6) {
    return {
      id: crypto.randomUUID(),
      uid,
      category: "sleep",
      insightType: "suggestion",
      title: "Better sleep strategies",
      description: "Consider establishing a consistent bedtime routine. Try reducing screen time 1 hour before bed.",
      priority: "medium",
      actionable: true,
      createdAt: nowIso(),
      acknowledged: false,
    };
  }

  if (currentCheckin.category === "stress" && currentCheckin.mood === "stressed") {
    return {
      id: crypto.randomUUID(),
      uid,
      category: "stress",
      insightType: "suggestion",
      title: "Stress relief techniques",
      description: "Try deep breathing exercises or meditation. Even 5 minutes can make a difference.",
      priority: "high",
      actionable: true,
      createdAt: nowIso(),
      acknowledged: false,
    };
  }

  if (currentCheckin.category === "exercise") {
    return {
      id: crypto.randomUUID(),
      uid,
      category: "exercise",
      insightType: "suggestion",
      title: "Movement break",
      description: "Physical activity boosts mood and energy. Even a 10-minute walk can help!",
      priority: "low",
      actionable: true,
      createdAt: nowIso(),
      acknowledged: false,
    };
  }

  return null;
}

// Get mood analytics for a user
export async function getMoodAnalytics(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const period = c.req.query("period") || "weekly";

  const cutoff = period === "monthly" ? "datetime('now', '-30 days')" : 
                 period === "daily" ? "datetime('now', '-7 days')" : 
                 "datetime('now', '-21 days')";

  const result = await db.prepare(`
    SELECT COUNT(*) as total, 
           SUM(CASE WHEN mood = 'happy' THEN 1 ELSE 0 END) as happy,
           SUM(CASE WHEN mood = 'sad' THEN 1 ELSE 0 END) as sad,
           SUM(CASE WHEN mood = 'anxious' THEN 1 ELSE 0 END) as anxious,
           SUM(CASE WHEN mood = 'energetic' THEN 1 ELSE 0 END) as energetic,
           SUM(CASE WHEN mood = 'tired' THEN 1 ELSE 0 END) as tired,
           SUM(CASE WHEN mood = 'neutral' THEN 1 ELSE 0 END) as neutral,
           SUM(CASE WHEN mood = 'excited' THEN 1 ELSE 0 END) as excited,
           SUM(CASE WHEN mood = 'stressed' THEN 1 ELSE 0 END) as stressed,
           SUM(CASE WHEN mood = 'relaxed' THEN 1 ELSE 0 END) as relaxed,
           AVG(intensity) as avg_intensity,
           last_checkin
    FROM (
      SELECT mood, intensity, created_at FROM mood_checkins 
      WHERE uid = ? AND created_at > ${cutoff}
      ORDER BY created_at DESC LIMIT 1
    ) last,
    (
      SELECT mood, intensity, created_at FROM mood_checkins 
      WHERE uid = ? AND created_at > ${cutoff}
    ) all_checkins
  `).bind(auth.uid, auth.uid).first<Record<string, unknown>>();

  const totalCheckins = Number(result?.total || 0);
  const lastCheckin = result?.last_checkin || null;

  // Calculate streak
  const streakResult = await db.prepare(`
    SELECT COUNT(*) as streak FROM (
      SELECT DATE(created_at) as day, COUNT(*) as count
      FROM mood_checkins 
      WHERE uid = ? AND datetime(created_at) > datetime('now', '-7 days')
      GROUP BY day
      HAVING COUNT(*) >= 1
      ORDER BY day DESC
      LIMIT 7
    )
  `).bind(auth.uid).all<Record<string, unknown>>();

  const streak = streakResult.results?.length || 0;

  // Determine trend
  let trend: MoodTrend["trend"] = "stable";
  const moods = ["happy", "excited", "energetic", "relaxed"];
  const negMoods = ["sad", "anxious", "stressed", "tired"];

  let posCount = 0, negCount = 0;
  if (result) {
    for (const mood of moods) {
      posCount += Number(result[mood] || 0);
    }
    for (const mood of negMoods) {
      negCount += Number(result[mood] || 0);
    }
  }

  if (posCount - negCount > 2) trend = "improving";
  else if (negCount - posCount > 2) trend = "declining";

  const moodDistribution: Record<string, number> = {
    happy: Number(result?.happy || 0),
    sad: Number(result?.sad || 0),
    anxious: Number(result?.anxious || 0),
    energetic: Number(result?.energetic || 0),
    tired: Number(result?.tired || 0),
    neutral: Number(result?.neutral || 0),
    excited: Number(result?.excited || 0),
    stressed: Number(result?.stressed || 0),
    relaxed: Number(result?.relaxed || 0),
  };

  return json({
    totalCheckins,
    moodDistribution,
    avgIntensity: Number(result?.avg_intensity || 5),
    trend,
    streak,
    lastCheckin,
  });
}

// Get wellness insights
export async function getWellnessInsights(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const includeAcknowledged = c.req.query("includeAcknowledged") === "true";

  let sql = "SELECT * FROM wellness_insights WHERE uid = ?";
  const params: unknown[] = [auth.uid];

  if (!includeAcknowledged) {
    sql += " AND acknowledged = 0";
  }

  sql += " ORDER BY priority DESC, created_at DESC LIMIT 50";

  const result = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();

  const insights = (result.results || []).map(row => ({
    id: row.id as string,
    uid: row.uid as string,
    category: row.category as WellnessCategory,
    insightType: row.insight_type as "pattern" | "suggestion" | "achievement" | "concern",
    title: row.title as string,
    description: row.description as string,
    priority: row.priority as "high" | "medium" | "low",
    actionable: Boolean(row.actionable),
    createdAt: row.created_at as string,
    acknowledged: Boolean(row.acknowledged),
  }));

  return json({ insights });
}

// Acknowledge an insight
export async function acknowledgeInsight(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const id = c.req.param("id");
  const db = getDB();

  await db.prepare("UPDATE wellness_insights SET acknowledged = 1 WHERE uid = ? AND id = ?")
    .bind(auth.uid, id).run();

  return json({ ok: true });
}

// Get daily mood tracking stats
export async function getDailyMoodStats(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const days = parseInt(c.req.query("days") || "30");
  const limit = Math.min(Math.max(1, days), 90);

  const result = await db.prepare(`
    SELECT DATE(created_at) as date, mood, intensity, category, note
    FROM mood_checkins 
    WHERE uid = ? 
    ORDER BY created_at DESC 
    LIMIT ?
  `).bind(auth.uid, limit * 2).all<Record<string, unknown>>();

  // Group by date
  const dailyMap: Record<string, Record<string, unknown>> = {};
  for (const row of result.results || []) {
    const date = row.date as string;
    if (!dailyMap[date]) {
      dailyMap[date] = { date, checkins: [] };
    }
    (dailyMap[date].checkins as unknown[]).push({
      mood: row.mood,
      intensity: Number(row.intensity),
      category: row.category,
      note: row.note,
    });
  }

  const dailyStats = Object.values(dailyMap).sort((a, b) => 
    (b.date as string).localeCompare(a.date as string)
  );

  return json({ dailyStats });
}
