/**
 * Spotlight Analytics System
 * 
 * Audience reach tracking and performance analytics for paid spotlight placements.
 */

import crypto from "node:crypto";
import type { Context } from "hono";
import type { Hono } from "hono";
import { getDB, json, err, type AppVariables, requireInternal, checkRateLimit } from "./env.js";
import { nowIso } from "../shared/common.js";

type AppContext = Context<{ Variables: AppVariables }>;

interface SpotlightPerformance {
  spotlightId: string;
  profileUid: string;
  totalImpressions: number;
  uniqueViewers: number;
  profileViews: number;
  matches: number;
  likesReceived: number;
  messagesReceived: number;
  costPerConversion: number;
  roi: number;
  createdAt: string;
}

interface SpotlightBreakdown {
  hour: number;
  impressions: number;
  profileViews: number;
  matches: number;
}

interface AudienceInsight {
  demographic: string;
  count: number;
  percentage: number;
}

/**
 * Track a spotlight impression
 */
export async function trackSpotlightImpression(
  spotlightId: string,
  profileUid: string,
  viewerUid?: string,
  sessionId?: string
): Promise<void> {
  const db = getDB();
  const id = `sl_imp_${crypto.randomUUID()}`;
  const timestamp = nowIso();

  await db.prepare(`
    INSERT INTO spotlight_analytics
    (id, spotlight_id, profile_uid, viewer_uid, action, session_id, created_at)
    VALUES (?, ?, ?, ?, 'impression', ?, ?)
  `).bind(id, spotlightId, profileUid, viewerUid || null, sessionId || null, timestamp).run();
}

/**
 * Track a spotlight profile view
 */
export async function trackSpotlightProfileView(
  spotlightId: string,
  profileUid: string,
  viewerUid?: string,
  sessionId?: string
): Promise<void> {
  const db = getDB();
  const id = `sl_pv_${crypto.randomUUID()}`;
  const timestamp = nowIso();

  await db.prepare(`
    INSERT INTO spotlight_analytics
    (id, spotlight_id, profile_uid, viewer_uid, action, session_id, created_at)
    VALUES (?, ?, ?, ?, 'profile_view', ?, ?)
  `).bind(id, spotlightId, profileUid, viewerUid || null, sessionId || null, timestamp).run();
}

/**
 * Track a spotlight match
 */
export async function trackSpotlightMatch(
  spotlightId: string,
  profileUid: string,
  viewerUid: string,
  matchId: string
): Promise<void> {
  const db = getDB();
  const id = `sl_mat_${crypto.randomUUID()}`;
  const timestamp = nowIso();

  await db.prepare(`
    INSERT INTO spotlight_analytics
    (id, spotlight_id, profile_uid, viewer_uid, action, created_at)
    VALUES (?, ?, ?, ?, 'match', ?)
  `).bind(id, spotlightId, profileUid, viewerUid, timestamp).run();

  // Update profile's spotlight stats
  await db.prepare(`
    UPDATE profiles 
    SET spotlight_stats = COALESCE(spotlight_stats, '{}') 
    WHERE uid = ?
  `).bind(profileUid).run();
}

/**
 * Get comprehensive spotlight analytics
 */
export async function getSpotlightAnalytics(
  profileUid: string,
  spotlightId?: string
): Promise<SpotlightPerformance | null> {
  const db = getDB();

  const sql = spotlightId
    ? `SELECT id FROM spotlight_placements WHERE id = ? AND profile_uid = ?`
    : `SELECT MAX(id) as id FROM spotlight_placements WHERE profile_uid = ?`;

  const spotlight = await db.prepare(sql).bind(spotlightId || profileUid, profileUid).first<{ id: string }>();

  if (!spotlight) return null;

  // Get basic stats
  const stats = await db.prepare(`
    SELECT
      COUNT(CASE WHEN action = 'impression' THEN 1 END) as impressions,
      COUNT(DISTINCT CASE WHEN action = 'impression' THEN viewer_uid END) as unique_viewers,
      COUNT(CASE WHEN action = 'profile_view' THEN 1 END) as profile_views,
      COUNT(CASE WHEN action = 'match' THEN 1 END) as matches,
      COUNT(CASE WHEN action = 'conversation_start' THEN 1 END) as conversations,
      COUNT(CASE WHEN action = 'message' THEN 1 END) as messages_received
    FROM spotlight_analytics
    WHERE spotlight_id = ?
  `).bind(spotlight.id).first<{
    impressions: number;
    unique_viewers: number;
    profile_views: number;
    matches: number;
    conversations: number;
    messages_received: number;
  }>();

  // Get spotlight placement cost
  const placement = await db.prepare(`
    SELECT cost_coins, cost_premium FROM spotlight_placements WHERE id = ?
  `).bind(spotlight.id).first<{ cost_coins: number; cost_premium: number }>();

  const impressions = stats?.impressions || 0;
  const matchesCount = stats?.matches || 0;
  const cost = placement?.cost_coins || placement?.cost_premium || 0;

  return {
    spotlightId: spotlight.id,
    profileUid,
    totalImpressions: impressions,
    uniqueViewers: stats?.unique_viewers || 0,
    profileViews: stats?.profile_views || 0,
    matches: matchesCount,
    likesReceived: 0, // Would need to join with likes table
    messagesReceived: stats?.messages_received || 0,
    costPerConversion: cost > 0 && matchesCount > 0 ? Math.round(cost / matchesCount) : 0,
    roi: impressions > 0 ? Math.round((matchesCount / impressions) * 100) : 0,
    createdAt: nowIso(),
  };
}

/**
 * Get hourly breakdown for a spotlight
 */
export async function getSpotlightBreakdown(
  spotlightId: string,
  hours: number = 24
): Promise<SpotlightBreakdown[]> {
  const db = getDB();
  const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

  const rows = await db.prepare(`
    SELECT 
      CAST(strftime('%H', created_at) AS INTEGER) as hour,
      COUNT(CASE WHEN action = 'impression' THEN 1 END) as impressions,
      COUNT(CASE WHEN action = 'profile_view' THEN 1 END) as profile_views,
      COUNT(CASE WHEN action = 'match' THEN 1 END) as matches
    FROM spotlight_analytics
    WHERE spotlight_id = ? AND created_at >= ?
    GROUP BY hour
    ORDER BY hour
  `).bind(spotlightId, cutoff).all<{
    hour: number;
    impressions: number;
    profile_views: number;
    matches: number;
  }>();

  return (rows.results || []).map((row) => ({
    hour: row.hour,
    impressions: row.impressions,
    profileViews: row.profile_views,
    matches: row.matches,
  }));
}

/**
 * Get audience demographics
 */
export async function getSpeakerlightAudienceInsights(
  spotlightId: string
): Promise<{
  topCities: AudienceInsight[];
  topInterests: AudienceInsight[];
  ageDistribution: AudienceInsight[];
}> {
  const db = getDB();

  // Top cities from viewer profiles
  const cities = await db.prepare(`
    SELECT p.city as demographic, COUNT(*) as count
    FROM spotlight_analytics sa
    JOIN profiles p ON p.uid = sa.viewer_uid
    WHERE sa.spotlight_id = ? AND sa.action = 'impression'
    GROUP BY p.city
    ORDER BY count DESC
    LIMIT 5
  `).bind(spotlightId).all<{ demographic: string; count: number }>();

  // Top interests from viewer profiles
  const interests = await db.prepare(`
    SELECT i.value as demographic, COUNT(*) as count
    FROM spotlight_analytics sa
    JOIN profiles p ON p.uid = sa.viewer_uid
    CROSS JOIN json_each(CASE WHEN json_valid(p.interests) THEN p.interests ELSE '[]' END) i
    WHERE sa.spotlight_id = ? AND sa.action = 'impression'
    GROUP BY i.value
    ORDER BY count DESC
    LIMIT 5
  `).bind(spotlightId).all<{ demographic: string; count: number }>();

  const totalImpressions = ((cities.results || []).reduce((sum, r) => sum + r.count, 0)) || 1;

  return {
    topCities: (cities.results || []).map((c) => ({
      demographic: c.demographic,
      count: c.count,
      percentage: Math.round((c.count / totalImpressions) * 10000) / 100,
    })),
    topInterests: (interests.results || []).map((i) => ({
      demographic: i.demographic,
      count: i.count,
      percentage: Math.round((i.count / totalImpressions) * 10000) / 100,
    })),
    ageDistribution: [], // Would need more complex query
  };
}

/**
 * Get all spotlights for a user with aggregated stats
 */
export async function getUserSpotlights(
  uid: string,
  limit: number = 20
): Promise<Array<{
  spotlightId: string;
  performance: SpotlightPerformance;
  breakdown: SpotlightBreakdown[];
  insights: {
    topCities: AudienceInsight[];
    topInterests: AudienceInsight[];
  };
}>> {
  const db = getDB();

  const result = await db.prepare(`
    SELECT id FROM spotlight_placements 
    WHERE profile_uid = ? 
    ORDER BY created_at DESC 
    LIMIT ?
  `).bind(uid, limit).all<{ id: string }>();

  const spotlights = [];

  for (const row of result.results || []) {
    const [performance, breakdown, insights] = await Promise.allSettled([
      getSpotlightAnalytics(uid, row.id),
      getSpotlightBreakdown(row.id),
      getSpeakerlightAudienceInsights(row.id),
    ]);

    if (performance.status === "fulfilled" && performance.value) {
      spotlights.push({
        spotlightId: row.id,
        performance: performance.value,
        breakdown: breakdown.status === "fulfilled" ? breakdown.value : [],
        insights: {
          topCities: insights.status === "fulfilled" ? insights.value.topCities : [],
          topInterests: insights.status === "fulfilled" ? insights.value.topInterests : [],
        },
      });
    }
  }

  return spotlights;
}

// ---------------------------------------------------------------------------
// API Handlers
// ---------------------------------------------------------------------------

export async function handleGetSpotlightAnalytics(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));

  try {
    const analytics = await getSpotlightAnalytics(auth.uid);
    return json({ analytics }, 200, c.req.header("origin"));
  } catch (error) {
    console.error("Failed to get spotlight analytics:", error);
    return err("Failed to get spotlight analytics", 500, c.req.header("origin"));
  }
}

export async function handleGetUserSpotlights(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));

  const limit = Math.min(Number(c.req.query("limit") || 20), 50);

  try {
    const spotlights = await getUserSpotlights(auth.uid, limit);
    return json({ spotlights, total: spotlights.length }, 200, c.req.header("origin"));
  } catch (error) {
    console.error("Failed to get user spotlights:", error);
    return err("Failed to get user spotlights", 500, c.req.header("origin"));
  }
}

export async function handleGetSpotlightBreakdown(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));

  const spotlightId = c.req.param("spotlightId");
  if (!spotlightId) return err("spotlightId is required", 400, c.req.header("origin"));

  const hours = Math.min(Number(c.req.query("hours") || 24), 168);

  try {
    const breakdown = await getSpotlightBreakdown(spotlightId, hours);
    const insights = await getSpeakerlightAudienceInsights(spotlightId);

    return json({
      spotlightId,
      breakdown,
      insights,
    }, 200, c.req.header("origin"));
  } catch (error) {
    console.error("Failed to get spotlight breakdown:", error);
    return err("Failed to get spotlight breakdown", 500, c.req.header("origin"));
  }
}

export async function handleGetInternalSpotlightAnalytics(c: Context): Promise<Response> {
  if (!requireInternal(c)) return err("Forbidden", 403);

  const spotlightId = c.req.query("spotlightId");

  try {
    const analytics = spotlightId
      ? await getSpotlightAnalytics("", spotlightId)
      : await getDB().prepare(`
        SELECT profile_uid, COUNT(*) as total_impressions
        FROM spotlight_analytics
        GROUP BY profile_uid
        ORDER BY total_impressions DESC
        LIMIT 50
      `).all();

    return c.json({ analytics }, 200);
  } catch (error) {
    console.error("Failed to get internal spotlight analytics:", error);
    return c.json({ error: "Failed to get analytics", analytics: null }, 500);
  }
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export function registerSpotlightAnalyticsRoutes(app: Hono<{ Variables: AppVariables }>): void {
  // `/api/me/spotlight-analytics` is owned by mobileEcosystem.ts (mounted earlier).
  app.get("/api/me/spotlights", handleGetUserSpotlights);
  app.get("/api/me/spotlights/:spotlightId/analytics", handleGetSpotlightBreakdown);
  app.get("/internal/analytics/spotlight", handleGetInternalSpotlightAnalytics);
}