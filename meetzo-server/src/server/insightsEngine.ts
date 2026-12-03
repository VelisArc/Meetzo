import { Context } from "hono";
import crypto from "node:crypto";
import { getDB, json, err, requireInternal, checkRateLimit } from "./env.js";
import { nowIso, parseDbTimestamp } from "../shared/common.js";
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
      SELECT uid, 
             CASE 
               WHEN from_uid < to_uid 
               THEN printf('%s_%s', from_uid, to_uid)
               ELSE printf('%s_%s', to_uid, from_uid)
             END as pattern
      FROM likes
      WHERE created_at > datetime('now', '-30 days')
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
  
  // Age range preferences
  const agePattern = await db.prepare(`
    SELECT AVG(CAST(target.age_min AS REAL)) as avg_min,
           AVG(CAST(target.age_max AS REAL)) as avg_max,
           COUNT(*) as total_swipes
    FROM swipes s
    JOIN profiles target ON target.uid = s.target_uid
    WHERE s.swiper_uid = ? AND s.action = 'right'
  `).bind(uid).first<{ avg_min: number | null; avg_max: number | null; total_swipes: number }>();
  
  // Distance preferences
  const distancePattern = await db.prepare(`
    SELECT AVG(d) as avg_distance
    FROM (
      SELECT CASE 
        WHEN s1.latitude IS NOT NULL AND s2.latitude IS NOT NULL
        THEN 6371 * acos(cos(radians(s1.latitude)) * cos(radians(s2.latitude)) *
          cos(radians(s2.longitude) - radians(s1.longitude)) + 
          sin(radians(s1.latitude)) * sin(radians(s2.latitude)))
        ELSE NULL
      END as d
      FROM swipes s1
      JOIN swipes s2 ON s1.target_uid = s2.target_uid
      JOIN profiles target ON target.uid = s2.target_uid
      WHERE s1.swiper_uid = ? AND s1.action = 'right'
    ) sub WHERE d IS NOT NULL
  `).bind(uid).first<{ avg_distance: number | null }>();
  
  // Common interests
  const interestsPattern = await db.prepare(`
    SELECT json_group_array(DISTINCT interest) as common_interests,
           COUNT(*) as total_interests
    FROM (
      SELECT json_each.value as interest
      FROM swipes s
      CROSS JOIN json_each((SELECT interests FROM profiles WHERE uid = s.target_uid)) json_each
      WHERE s.swiper_uid = ? AND s.action = 'right'
      UNION ALL
      SELECT json_each.value as interest
      FROM likes l
      CROSS JOIN json_each((SELECT interests FROM profiles WHERE uid = l.to_uid)) json_each
      WHERE l.from_uid = ?
    )
  `).bind(uid, uid).first<{ common_interests: string | null; total_interests: number }>();
  
  // Response time pattern (chat engagement)
  const timePattern = await db.prepare(`
    SELECT AVG(julianday(m.timestamp) - julianday(m2.timestamp)) * 86400 as avg_response_seconds,
           COUNT(*) as total_conversations,
           SUM(CASE WHEN julianday(m.timestamp) - julianday(m2.timestamp) <= 3600 THEN 1 ELSE 0 END) * 100.0 / COUNT(*) as quick_response_pct
    FROM matches m
    JOIN messages m2 ON m2.match_id = m.id
    WHERE (m.users LIKE '%' || ? || '%' OR m.users LIKE '%' || ?)
    AND m.last_message_at IS NOT NULL
  `).bind(uid, uid).first<{ avg_response_seconds: number | null; total_conversations: number; quick_response_pct: number | null }>();
  
  return {
    preferredAgeRange: {
      min: agePattern?.avg_min || 25,
      max: agePattern?.avg_max || 35,
      confidence: Math.min(1, (agePattern?.total_swipes || 0) / 50)
    },
    preferredDistance: distancePattern?.avg_distance || 50,
    commonInterests: interestsPattern?.common_interests 
      ? JSON.parse(interestsPattern.common_interests).slice(0, 10) 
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
    WHERE sender_uid = ? AND DATE(created_at) = DATE('now')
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
  
  if (!body.uid) return c.json({ error: "uid required" }, 400);
  
  const db = getDB();
  const now = nowIso();
  
  // Log the improvement attempt
  await db.prepare(`
    INSERT INTO match_improvements 
    (id, uid, match_id, improvement_type, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).bind(
    `imp_${crypto.randomUUID()}`,
    body.uid,
    body.matchId || null,
    body.improvementType || 'general',
    now
  ).run().catch(() => {});
  
  // For internal analysis, return insights
  const preferences = await analyzeUserPreferences(body.uid);
  
  return c.json({
    ok: true,
    uid: body.uid,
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

import type { Hono } from "hono";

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
    CREATE TABLE IF NOT EXISTS match_improvements (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      match_id TEXT,
      improvement_type TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      INDEX idx_match_imp_uid (uid),
      INDEX idx_match_imp_type (improvement_type)
    )
  `;
}