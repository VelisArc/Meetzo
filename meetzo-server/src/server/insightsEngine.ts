import { Hono, type Context } from "hono";
import crypto from "node:crypto";
import { getDB, json, err, requireInternal, checkRateLimit } from "./env.js";
import { nowIso, parseDbTimestamp, parseJsonArray } from "../shared/common.js";
import type { AppVariables } from "./env.js";

type AppContext = Context<{ Variables: AppVariables }>;

interface MatchPattern {
  pattern: string;
  count: number;
  lastSeen: string;
}

interface RelationshipHealth {
  matchId: string;
  healthScore: number;
  engagementLevel: 'critical' | 'warning' | 'good' | 'excellent';
  lastActivity: string;
  daysSinceLastMessage: number;
  messageCount: number;
  unreadCount: number;
  insights: string[];
  recommendations: string[];
}

/**
 * Insights Engine - Advanced user behavior analysis and personalized recommendations
 * 
 * Provides AI-powered insights about user preferences, dating patterns, and personalized
 * recommendations for improved matching success.
 */

// ---------------------------------------------------------------------------
// Pattern Discovery - Find common dating behaviors in the user base
// ---------------------------------------------------------------------------

export async function discoverMatchingPatterns(limit = 100): Promise<MatchPattern[]> {
  const db = getDB();
  
  const patterns = await db.prepare(`
    SELECT pattern, COUNT(*) as count, MAX(created_at) as last_seen
    FROM (
      SELECT from_uid, to_uid, created_at,
             CASE 
               WHEN from_uid < to_uid 
               THEN printf('%s_%s', from_uid, to_uid)
               ELSE printf('%s_%s', to_uid, from_uid)
             END as pattern
      FROM likes
      WHERE datetime(created_at) > datetime('now', '-30 days')
    )
    GROUP BY pattern
    ORDER BY count DESC
    LIMIT ?
  `).bind(limit).all<MatchPattern>();
  
  return patterns.results || [];
}

// ---------------------------------------------------------------------------
// Personal Insight Generation
// ---------------------------------------------------------------------------

async function analyzeUserPreferences(uid: string): Promise<{
  preferredAgeRange: { min: number; max: number; confidence: number };
  preferredDistance: number;
  commonInterests: string[];
  lifestyleAlignmentScore: number;
  responseTimePattern: string;
}> {
  const db = getDB();
  
  // Age range preferences (derived from liked profiles' actual ages)
  const agePattern = await db.prepare(`
    SELECT MIN(CAST(target.age AS INTEGER)) as avg_min,
           MAX(CAST(target.age AS INTEGER)) as avg_max,
           COUNT(target.age) as total_swipes
    FROM swipes s
    JOIN profiles target ON target.uid = s.target_uid
    WHERE s.swiper_uid = ? AND s.action IN ('like', 'super_like')
      AND target.age BETWEEN 18 AND 60
  `).bind(uid).first<{ avg_min: number | null; avg_max: number | null; total_swipes: number }>();
  
  // Distance preferences
  const distanceRows = await db.prepare(`
    SELECT me.latitude AS my_latitude, me.longitude AS my_longitude,
           target.latitude AS target_latitude, target.longitude AS target_longitude
    FROM swipes s
    JOIN profiles me ON me.uid = s.swiper_uid
    JOIN profiles target ON target.uid = s.target_uid
    WHERE s.swiper_uid = ? AND s.action IN ('like', 'super_like')
      AND me.latitude IS NOT NULL AND me.longitude IS NOT NULL
      AND target.latitude IS NOT NULL AND target.longitude IS NOT NULL
    ORDER BY s.created_at DESC
    LIMIT 500
  `).bind(uid).all<{
    my_latitude: number; my_longitude: number;
    target_latitude: number; target_longitude: number;
  }>();
  const distances = (distanceRows.results || []).map((row) => {
    const radians = Math.PI / 180;
    const dLat = (row.target_latitude - row.my_latitude) * radians;
    const dLon = (row.target_longitude - row.my_longitude) * radians;
    const lat1 = row.my_latitude * radians;
    const lat2 = row.target_latitude * radians;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  });
  const averageDistance = distances.length
    ? distances.reduce((total, distance) => total + distance, 0) / distances.length
    : null;
  
  // Common interests
  const interestsPattern = await db.prepare(`
    SELECT json_group_array(DISTINCT interest) as common_interests,
           COUNT(*) as total_interests
    FROM (
      SELECT json_each.value as interest
      FROM swipes s
      CROSS JOIN json_each(CASE WHEN json_valid((SELECT interests FROM profiles WHERE uid = s.target_uid)) THEN (SELECT interests FROM profiles WHERE uid = s.target_uid) ELSE '[]' END) json_each
      WHERE s.swiper_uid = ? AND s.action IN ('like', 'super_like')
      UNION ALL
      SELECT json_each.value as interest
      FROM likes l
      CROSS JOIN json_each(CASE WHEN json_valid((SELECT interests FROM profiles WHERE uid = l.to_uid)) THEN (SELECT interests FROM profiles WHERE uid = l.to_uid) ELSE '[]' END) json_each
      WHERE l.from_uid = ?
    )
  `).bind(uid, uid).first<{ common_interests: string | null; total_interests: number }>();
  
  // Response time pattern (chat engagement)
  const timePattern = await db.prepare(`
    WITH ordered_messages AS (
      SELECT m.match_id, m.sender_uid, julianday(m.timestamp) AS sent_at,
             LAG(m.sender_uid) OVER (PARTITION BY m.match_id ORDER BY m.timestamp, m.id) AS previous_sender,
             LAG(julianday(m.timestamp)) OVER (PARTITION BY m.match_id ORDER BY m.timestamp, m.id) AS previous_sent_at
      FROM messages m
      JOIN match_participants mp ON mp.match_id = m.match_id
      WHERE mp.uid = ?
    ), response_gaps AS (
      SELECT (sent_at - previous_sent_at) * 86400 AS seconds
      FROM ordered_messages
      WHERE sender_uid = ? AND previous_sender <> ? AND previous_sent_at IS NOT NULL
    )
    SELECT AVG(seconds) AS avg_response_seconds,
           COUNT(*) AS total_conversations,
           SUM(CASE WHEN seconds <= 3600 THEN 1 ELSE 0 END) * 100.0 / NULLIF(COUNT(*), 0) AS quick_response_pct
    FROM response_gaps
  `).bind(uid, uid, uid).first<{ avg_response_seconds: number | null; total_conversations: number; quick_response_pct: number | null }>();
  
  return {
    preferredAgeRange: {
      min: agePattern?.avg_min || 25,
      max: agePattern?.avg_max || 35,
      confidence: Math.min(1, (agePattern?.total_swipes || 0) / 50)
    },
    preferredDistance: averageDistance || 50,
    commonInterests: interestsPattern?.common_interests
      ? parseJsonArray(interestsPattern.common_interests).slice(0, 10)
      : [],
    lifestyleAlignmentScore: 0.75,
    responseTimePattern: timePattern?.quick_response_pct && timePattern.quick_response_pct > 50 
      ? "quick" 
      : timePattern?.quick_response_pct && timePattern.quick_response_pct > 25 
        ? "moderate" 
        : "slow"
  };
}

// ---------------------------------------------------------------------------
// Context-Aware Matching Suggestions
// ---------------------------------------------------------------------------

async function generateContextSuggestions(uid: string, currentMatchId: string | null = null): Promise<{
  suggestions: Array<{
    type: string;
    reason: string;
    confidence: number;
    priority: number;
  }>;
}> {
  const db = getDB();
  
  const suggestions: Array<{
    type: string;
    reason: string;
    confidence: number;
    priority: number;
  }> = [];
  
  // 1. Time-based engagement boost
  const hour = new Date().getHours();
  if (hour >= 19 && hour <= 22) {
    suggestions.push({
      type: "engagement_timing",
      reason: "Peak active hours - respond to messages quickly",
      confidence: 0.85,
      priority: 3
    });
  }
  
  // 2. Activity-based suggestions
  const recentActivity = await db.prepare(`
    SELECT COUNT(*) as messages_today
    FROM messages
    WHERE sender_uid = ? AND DATE(timestamp) = DATE('now')
  `).bind(uid).first<{ messages_today: number }>();
  
  if ((recentActivity?.messages_today || 0) < 5) {
    suggestions.push({
      type: "daily_engagement",
      reason: "Send a few thoughtful messages today to increase visibility",
      confidence: 0.75,
      priority: 2
    });
  }
  
  // 3. Profile completeness
  const profile = await db.prepare(`
    SELECT full_name, bio, interests, photos
    FROM profiles
    WHERE uid = ?
  `).bind(uid).first<{ full_name: string | null; bio: string | null; interests: string | null; photos: string | null }>();
  
  const bioLength = profile?.bio?.length || 0;
  if (bioLength < 50) {
    suggestions.push({
      type: "profile_optimization",
      reason: "Expand your bio to 50+ characters for better matches",
      confidence: 0.9,
      priority: 4
    });
  }
  
  // 4. Likes remaining prompt
  const likesRemaining = await db.prepare(`
    SELECT likes_remaining FROM profiles WHERE uid = ?
  `).bind(uid).first<{ likes_remaining: number | null }>();
  
  if ((likesRemaining?.likes_remaining || 0) > 0 && (likesRemaining?.likes_remaining || 0) <= 3) {
    suggestions.push({
      type: "likes_reminder",
      reason: `You have ${(likesRemaining.likes_remaining || 0)} likes remaining today`,
      confidence: 0.8,
      priority: 1
    });
  }
  
  return { suggestions };
}

// ---------------------------------------------------------------------------
// Relationship Health Analysis
// ---------------------------------------------------------------------------

export async function analyzeRelationshipHealth(uid: string): Promise<RelationshipHealth[]> {
  const db = getDB();
  const now = new Date();
  
  const matches = await db.prepare(`
    SELECT m.id as match_id,
           m.last_message_at,
           m.last_message,
           m.unread_by,
           COUNT(msg.id) as message_count
    FROM matches m
    LEFT JOIN messages msg ON msg.match_id = m.id
    WHERE (m.users LIKE '%' || ? || '%' OR m.users LIKE '%' || ?)
    GROUP BY m.id, m.last_message_at, m.last_message, m.unread_by
    ORDER BY m.last_message_at DESC NULLS LAST
  `).bind(uid, uid).all<{ 
    match_id: string; 
    last_message_at: string | null; 
    last_message: string | null;
    unread_by: string | null;
    message_count: number;
  }>();
  
  const results: RelationshipHealth[] = [];
  
  for (const match of (matches.results || [])) {
    const lastMessageAt = match.last_message_at ? parseDbTimestamp(match.last_message_at) : 0;
    const daysSince = lastMessageAt ? Math.floor((now.getTime() - lastMessageAt) / (24 * 60 * 60 * 1000)) : 365;
    
    const unreadCount = (() => {
      try {
        const unread = JSON.parse(match.unread_by || '[]');
        return Array.isArray(unread) ? unread.length : 0;
      } catch { return 0; }
    })();
    
    let healthScore = 100;
    let engagementLevel: 'critical' | 'warning' | 'good' | 'excellent' = 'good';
    const insights: string[] = [];
    const recommendations: string[] = [];
    
    // Calculate health score
    if (daysSince > 30) {
      healthScore -= 40;
      engagementLevel = 'critical';
      insights.push('Conversation has been inactive for over 30 days');
      recommendations.push('Consider sending a reconnect message or unmatching if no interest');
    } else if (daysSince > 14) {
      healthScore -= 20;
      engagementLevel = 'warning';
      insights.push('Conversation has been dormant for 2 weeks');
      recommendations.push('Send a message to re-engage or use the "Ask a Question" icebreaker');
    } else if (daysSince > 7) {
      healthScore -= 10;
      engagementLevel = 'warning';
      insights.push('Conversation is slowing down');
      recommendations.push('Try to reply within 24 hours for better connection');
    }
    
    if (match.message_count > 50) {
      healthScore += 10;
      insights.push('Established conversation with active history');
    }
    
    if (unreadCount > 0) {
      healthScore -= 5;
      insights.push(`${unreadCount} unread messages waiting`);
    }
    
    healthScore = Math.max(0, Math.min(100, healthScore));
    
    if (healthScore > 80) engagementLevel = 'excellent';
    else if (healthScore > 60) engagementLevel = 'good';
    else if (healthScore > 30) engagementLevel = 'warning';
    else engagementLevel = 'critical';
    
    results.push({
      matchId: match.match_id,
      healthScore,
      engagementLevel,
      lastActivity: match.last_message_at || 'never',
      daysSinceLastMessage: daysSince,
      messageCount: match.message_count,
      unreadCount,
      insights,
      recommendations
    });
  }
  
  return results;
}

// ---------------------------------------------------------------------------
// API Handlers
// ---------------------------------------------------------------------------

export async function handleGenerateInsights(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  
  const uid = auth.uid;
  
  try {
    const preferences = await analyzeUserPreferences(uid);
    const suggestions = await generateContextSuggestions(uid);
    const healthAnalysis = await analyzeRelationshipHealth(uid);
    
    return json({
      uid,
      preferences,
      suggestions,
      healthAnalysis,
      generatedAt: nowIso()
    }, 200, c.req.header("origin"));
  } catch (error) {
    console.error("Insights generation failed:", error);
    return err("Failed to generate insights", 500, c.req.header("origin"));
  }
}

export async function handleMatchImprovement(c: AppContext): Promise<Response> {
  if (!requireInternal(c)) return err("Forbidden", 403);
  
  const body = await c.req.json().catch(() => ({})) as {
    uid?: string;
    matchId?: string;
    improvementType?: string;
  };
  
  const uid = typeof body.uid === "string" ? body.uid.trim() : "";
  const matchId = typeof body.matchId === "string" ? body.matchId.trim() : "";
  if (!uid || uid.length > 128) return c.json({ error: "Valid uid required" }, 400);
  
  const db = getDB();
  const now = nowIso();
  
  // A match-linked suggestion is recorded only for a match owned by this
  // account. General insights have no match_id and are returned without
  // inserting an invalid NULL into the required match_improvement_logs column.
  if (matchId) {
    const match = await db.prepare("SELECT 1 AS allowed FROM match_participants WHERE uid=? AND match_id=?")
      .bind(uid, matchId).first<{ allowed: number }>();
    if (!match) return c.json({ error: "Match not found" }, 404);
    const suggestionType = typeof body.improvementType === "string" && body.improvementType.trim()
      ? body.improvementType.trim().slice(0, 80)
      : "general";
    await db.prepare(`
      INSERT INTO match_improvement_logs(id,uid,match_id,suggestion_type,created_at)
      VALUES(?,?,?,?,?)
    `).bind(`imp_${crypto.randomUUID()}`, uid, matchId, suggestionType, now).run();
  }
  
  // For internal analysis, return insights
  const preferences = await analyzeUserPreferences(uid);
  
  return c.json({
    ok: true,
    uid,
    improvementType: body.improvementType,
    confidence: 0.85,
    nextSteps: [
      "Review match compatibility factors",
      "Consider shared interests engagement",
      "Check conversation timing patterns"
    ],
    preferences
  }, 200);
}

export async function handlePatternDiscovery(c: Context): Promise<Response> {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);
  
  const limit = Math.min(Math.max(1, Number(c.req.query("limit") || 100)), 1000);
  const patterns = await discoverMatchingPatterns(limit);
  
  return c.json({
    patterns,
    count: patterns.length,
    generatedAt: nowIso()
  }, 200);
}

export async function handleRelationshipHealth(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  
  const health = await analyzeRelationshipHealth(auth.uid);
  
  return json({
    uid: auth.uid,
    health: health,
    summary: {
      totalMatches: health.length,
      excellent: health.filter(h => h.engagementLevel === 'excellent').length,
      good: health.filter(h => h.engagementLevel === 'good').length,
      warning: health.filter(h => h.engagementLevel === 'warning').length,
      critical: health.filter(h => h.engagementLevel === 'critical').length
    }
  }, 200, c.req.header("origin"));
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export function registerInsightsRoutes(app: Hono<{ Variables: AppVariables }>): void {
  app.get("/api/insights", handleGenerateInsights);
  app.get("/api/insights/health", handleRelationshipHealth);
  app.get("/api/internal/insights/patterns", handlePatternDiscovery);
  app.post("/api/internal/insights/improvement", handleMatchImprovement);
}

// ---------------------------------------------------------------------------
// Migration: Create table for match improvements
// ---------------------------------------------------------------------------

export function getMatchImprovementsSchema(): string {
  return `
    CREATE TABLE IF NOT EXISTS match_improvement_logs (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      match_id TEXT NOT NULL,
      suggestion_type TEXT NOT NULL,
      is_applied INTEGER DEFAULT 0,
      applied_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_improvement_logs_uid ON match_improvement_logs(uid, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_improvement_logs_match ON match_improvement_logs(match_id);
  `;
}
