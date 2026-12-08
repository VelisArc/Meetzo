import type { Hono } from "hono";
import { requireUser } from "./auth.js";
import { getDB, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { analyzeProfile, getProfileAnalysis, compareProfile, ProfileAnalysis } from "./aiProfileOptimizer.js";

export function registerAIProfileOptimizerRoutes(app: Hono<{ Variables: AppVariables }>) {
  // Analyze current user's profile
  app.post("/api/ai/profile/analyze", requireUser, async (c) => {
    const uid = c.get("user")!.uid;

    const analysis = await analyzeProfile(uid);
    if (!analysis) {
      return c.json({ error: "Profile not found" }, 404);
    }

    return c.json({ analysis });
  });

  // Get stored profile analysis
  app.get("/api/ai/profile/analysis", requireUser, async (c) => {
    const uid = c.get("user")!.uid;

    const analysis = await getProfileAnalysis(uid);
    if (!analysis) {
      return c.json({ error: "No analysis found. Run analysis first." }, 404);
    }

    return c.json({ analysis });
  });

  // Compare profile to benchmarks
  app.get("/api/ai/profile/compare", requireUser, async (c) => {
    const uid = c.get("user")!.uid;
    const compareTo = c.req.query("compareTo") as 'top_matches' | 'average' | 'premium_users' || 'top_matches';

    const comparison = await compareProfile(uid, compareTo);
    if (!comparison) {
      return c.json({ error: "Insufficient data for comparison" }, 400);
    }

    return c.json({ comparison });
  });

  // Get profile optimization tips (quick endpoint for UI)
  app.get("/api/ai/profile/tips", requireUser, async (c) => {
    const uid = c.get("user")!.uid;

    let analysis = await getProfileAnalysis(uid);
    if (!analysis) {
      analysis = await analyzeProfile(uid);
      if (!analysis) {
        return c.json({ error: "Profile not found" }, 404);
      }
    }

    // Return top 3 actionable tips
    const topTips = analysis.recommendations
      .filter(r => r.priority === 'critical' || r.priority === 'high')
      .slice(0, 3)
      .map(r => ({
        id: r.id,
        title: r.title,
        category: r.category,
        priority: r.priority,
        effort: r.effort,
        impact: r.estimatedImpact,
      }));

    const categoryScores = analysis.categories.map(c => ({
      category: c.category,
      score: c.score,
      status: c.status,
    }));

    return c.json({
      overallScore: analysis.overallScore,
      completeness: analysis.completeness,
      topTips,
      categoryScores,
      strengths: analysis.strengths.slice(0, 3),
      weaknesses: analysis.weaknesses.slice(0, 3),
    });
  });

  // Trigger re-analysis (for after profile updates)
  app.post("/api/ai/profile/reanalyze", requireUser, async (c) => {
    const uid = c.get("user")!.uid;

    // Invalidate old analysis by updating timestamp
    await getDB().prepare(`
      UPDATE profile_analyses SET analyzed_at = ? WHERE uid = ?
    `).bind(nowIso(), uid).run();

    const analysis = await analyzeProfile(uid);
    if (!analysis) {
      return c.json({ error: "Profile not found" }, 404);
    }

    return c.json({ analysis, message: "Profile re-analyzed successfully" });
  });
}