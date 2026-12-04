// Wellness & Relationship Health Features
// Support for healthy relationships, date safety, and user wellbeing

import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import crypto from "node:crypto";

type AppContext = Context<{ Variables: AppVariables }>;

interface WellnessPlan {
  id: string;
  title: string;
  description: string;
  safetyFeatures: string[];
  communicationTips: string[];
  durationDays: number;
  isActive: boolean;
}

const WELLNESS_PLANS: WellnessPlan[] = [
  {
    id: "wellness_foundation",
    title: "Foundation Wellness Plan",
    description: "Basics for healthy relationship communication",
    safetyFeatures: ["safe_word_practice", "personal_space_check", "communication_boundary_setup"],
    communicationTips: ["active_listening_exercises", "weekly_checkin_reminders", "appreciation_sharing"],
    durationDays: 30,
    isActive: true
  },
  {
    id: "wellness_plus",
    title: "Wellness Plus",
    description: "Advanced tools for mindful dating",
    safetyFeatures: ["intentionality_tracker", "red_flag_alerts", "privacy_boundary_guardian"],
    communicationTips: ["conflict_resolution_guide", "date_planning_assistant", "gratitude_journal"],
    durationDays: 90,
    isActive: true
  }
];

// Date Safety Features
export async function handleGetDatePlan(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();
  const planId = c.req.query("planId")?.trim();

  if (planId) {
    const plan = await db.prepare(`
      SELECT id, uid, title, description, public_place, venue_url, emergency_contact,
             status, created_at, updated_at, custom_safety_items
      FROM wellness_plans
      WHERE id = ? AND uid = ? AND status = 'active'
    `).bind(planId, uid).first();

    if (!plan) return err("Date plan not found", 404);
    return json(plan);
  }

  // Get user's active plans
  const plans = await db.prepare(`
    SELECT id, uid, title, description, public_place, venue_url, emergency_contact,
           status, created_at, updated_at, custom_safety_items
    FROM wellness_plans
    WHERE uid = ? AND status = 'active'
    ORDER BY created_at DESC
  `).bind(uid).all();

  return json({ plans: plans.results || [] });
}

export async function handleCreateDatePlan(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();

  const rl = await checkRateLimit(db, `date_plan_create:${uid}`, 5, 86_400_000);
  if (!rl.allowed) return err("Date plan creation limit reached", 429);

  const body = await c.req.json().catch(() => ({})) as {
    title?: string;
    description?: string;
    publicPlace?: boolean;
    venueUrl?: string;
    emergencyContact?: string;
    customSafetyItems?: string[];
  };

  const title = (typeof body.title === "string" ? body.title.trim().slice(0, 100) : "") || "My Safety Plan";
  const description = typeof body.description === "string" ? body.description.trim().slice(0, 1000) : "";
  const publicPlace = body.publicPlace === true;
  const rawVenueUrl = typeof body.venueUrl === "string" ? body.venueUrl.trim().slice(0, 500) : "";
  let venueUrl = "";
  if (rawVenueUrl) {
    try {
      const parsedUrl = new URL(rawVenueUrl);
      if (parsedUrl.protocol === "https:" || parsedUrl.protocol === "http:") venueUrl = parsedUrl.toString();
    } catch { /* Ignore malformed venue URLs. */ }
  }
  const emergencyContact = typeof body.emergencyContact === "string" ? body.emergencyContact.trim().slice(0, 200) : "";
  const customSafetyItems = Array.isArray(body.customSafetyItems)
    ? body.customSafetyItems.filter((item): item is string => typeof item === "string").map((item) => item.trim().slice(0, 200)).filter(Boolean).slice(0, 20)
    : [];

  const id = `plan_${crypto.randomUUID().slice(0, 16)}`;
  const now = nowIso();

  await db.prepare(`
    INSERT INTO wellness_plans
    (id, uid, title, description, public_place, venue_url, emergency_contact, 
     status, created_at, updated_at, custom_safety_items)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
  `).bind(
    id, uid, title, description, publicPlace ? 1 : 0, venueUrl, emergencyContact,
    now, now, JSON.stringify(customSafetyItems)
  ).run();

  return json({
    ok: true,
    plan: {
      id,
      title,
      description,
      publicPlace,
      venueUrl,
      emergencyContact: emergencyContact ? true : false,
      status: "active"
    }
  }, 201);
}

export async function handleShareDatePlan(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();
  const planId = c.req.param("id");

  const plan = await db.prepare(`
    SELECT id, title, status FROM wellness_plans
    WHERE id = ? AND uid = ?
  `).bind(planId, uid).first();

  if (!plan) return err("Plan not found", 404);
  if (plan.status !== "active") return err("This plan can no longer be shared", 409);

  const shareToken = crypto.randomBytes(32).toString("base64url");
  const shareTokenHash = crypto.createHash("sha256").update(shareToken).digest("hex");
  const now = nowIso();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60_000).toISOString();
  await db.prepare(`
    UPDATE wellness_plans SET share_token_hash = ?, share_expires_at = ?, updated_at = ?
    WHERE id = ? AND uid = ? AND status = 'active'
  `).bind(shareTokenHash, expiresAt, now, planId, uid).run();

  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://meetzo.online").replace(/\/+$/, "");
  const shareUrl = `${siteUrl}/en/safety/plan?token=${encodeURIComponent(shareToken)}`;

  return json({ shareUrl, shareToken, expiresAt, title: plan.title });
}

// Relationship Health Insights
export async function handleGetRelationshipHealth(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();
  const partnerUid = c.req.query("partnerUid")?.trim();

  const query = partnerUid
    ? `SELECT * FROM relationship_health WHERE uid = ? AND partner_uid = ?`
    : `SELECT rh.*, p.full_name as partner_name, p.photos as partner_photos
       FROM relationship_health rh
       JOIN profiles p ON p.uid = rh.partner_uid
       WHERE rh.uid = ?
       ORDER BY rh.health_score DESC, rh.updated_at DESC`;

  const health = partnerUid
    ? await db.prepare(query).bind(uid, partnerUid).all()
    : await db.prepare(query).bind(uid).all();

  return json({
    health: health.results || [],
    summary: {
      totalMatches: await calculateMatchCount(uid, db),
      averageHealthScore: await calculateAverageHealthScore(uid, db),
      healthyRelationships: await countHealthyRelationships(uid, db)
    }
  });
}

export async function handleUpdateRelationshipHealth(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();
  const body = await c.req.json().catch(() => ({})) as {
    partnerUid?: string;
    healthScore?: number;
    suggestions?: string[];
  };

  const partnerUid = body.partnerUid?.trim();
  const healthScore = Math.min(100, Math.max(0, body.healthScore ?? 0));
  const suggestions = Array.isArray(body.suggestions) 
    ? body.suggestions.filter((s): s is string => typeof s === "string").slice(0, 10)
    : [];

  if (!partnerUid) return err("partnerUid is required", 400);

  // Verify match exists
  const match = await db.prepare(`
    SELECT m.id FROM matches m
    WHERE EXISTS (
      SELECT 1 FROM match_participants p WHERE p.match_id = m.id AND p.uid = ?
    ) AND EXISTS (
      SELECT 1 FROM match_participants p WHERE p.match_id = m.id AND p.uid = ?
    )
    LIMIT 1
  `).bind(uid, partnerUid).first();

  if (!match) return err("No match with this user", 403);

  const now = nowIso();
  await db.prepare(`
    INSERT INTO relationship_health 
    (uid, partner_uid, health_score, suggestions, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid, partner_uid) DO UPDATE SET
      health_score = excluded.health_score,
      suggestions = excluded.suggestions,
      updated_at = excluded.updated_at
  `).bind(
    uid, partnerUid, healthScore, 
    JSON.stringify(suggestions), now, now
  ).run();

  return json({ ok: true, healthScore, suggestions });
}

// Mental Health & Breakup Support
export async function handleGetBreakupSupport(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();

  const resources = [
    {
      id: "resource_1",
      type: "article",
      title: "Navigating Post-Breakup Emotions",
      url: "/resources/breakup-emotions",
      tags: ["healing", "emotions", "mindfulness"]
    },
    {
      id: "resource_2", 
      type: "tool",
      title: "Digital Detox Guide",
      url: "/resources/digital-detox",
      tags: ["wellbeing", "habits", "focus"]
    },
    {
      id: "resource_3",
      type: "exercise",
      title: "Mindfulness Exercises for Dating",
      url: "/resources/mindfulness-exercises",
      tags: ["meditation", "stress", "relationships"]
    }
  ];

  // Get user's current wellness status
  const [profile, communicationActivity] = await Promise.all([
    db.prepare("SELECT wellness_score FROM profiles WHERE uid = ?")
      .bind(uid).first<{ wellness_score: number | null }>(),
    db.prepare(`
      SELECT COUNT(DISTINCT DATE(m.timestamp)) AS active_days
      FROM messages m
      JOIN match_participants p ON p.match_id = m.match_id
      WHERE p.uid = ? AND datetime(m.timestamp) >= datetime('now', '-30 days')
    `).bind(uid).first<{ active_days: number }>(),
  ]);
  const communicationScore = Math.min(100, Math.round(((communicationActivity?.active_days || 0) / 30) * 100));
  const wellnessProfile = {
    wellness_score: profile?.wellness_score || 0,
    communication_score: communicationScore,
  };

  return json({
    resources,
    userWellness: {
      wellnessScore: wellnessProfile.wellness_score,
      communicationScore: wellnessProfile.communication_score
    },
    recommendations: generateBreakupRecommendations(uid, wellnessProfile, db)
  });
}

export async function handleGetWellnessPlan(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();

  const userPlan = await db.prepare(`
    SELECT wp.*, wpj.completed_items, wpj.next_checkin_at
    FROM user_wellness_plans wp
    LEFT JOIN user_wellness_progress wpj ON wpj.plan_id = wp.plan_id
    WHERE wp.uid = ? ORDER BY wp.started_at DESC LIMIT 1
  `).bind(uid).first();

  if (userPlan) {
    return json({ plan: WELLNESS_PLANS.find(p => p.id === userPlan.plan_id), progress: userPlan });
  }

  // Return available plans
  return json({ availablePlans: WELLNESS_PLANS });
}

export async function handleStartWellnessPlan(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();

  const body = await c.req.json().catch(() => ({})) as { planId?: string };
  const planId = body.planId?.trim();

  if (!planId || !WELLNESS_PLANS.find(p => p.id === planId)) {
    return err("Invalid plan ID", 400);
  }

  const plan = WELLNESS_PLANS.find(p => p.id === planId)!;
  const now = nowIso();
  const nextCheckin = new Date(Date.now() + plan.durationDays * 24 * 60 * 60 * 1000).toISOString();

  await db.prepare(`
    INSERT INTO user_wellness_plans 
    (uid, plan_id, started_at, next_checkin_at, status, completed_items, total_items)
    VALUES (?, ?, ?, ?, 'active', '[]', ?)
  `).bind(uid, planId, now, nextCheckin, plan.safetyFeatures.length).run();

  return json({ ok: true, plan, startedAt: now, nextCheckin });
}

// Helper functions
async function calculateMatchCount(uid: string, db: any): Promise<number> {
  return (await db.prepare(`
    SELECT COUNT(*) FROM matches WHERE users LIKE ?
  `).bind(`%${uid}%`).first())?.count || 0;
}

async function calculateAverageHealthScore(uid: string, db: any): Promise<number> {
  const result = await db.prepare(`
    SELECT AVG(health_score) as avg_score FROM relationship_health WHERE uid = ?
  `).bind(uid).first();
  return result?.avg_score || 0;
}

async function countHealthyRelationships(uid: string, db: any): Promise<number> {
  const result = await db.prepare(`
    SELECT COUNT(*) FROM relationship_health WHERE uid = ? AND health_score >= 70
  `).bind(uid).first();
  return result?.count || 0;
}

function generateBreakupRecommendations(uid: string, profile: any, db: any): any[] {
  const recommendations = [];
  const wellnessScore = profile?.wellness_score || 0;
  const communicationScore = profile?.communication_score || 0;
  const activeMatches = profile ? 1 : 0;

  if (wellnessScore < 30) {
    recommendations.push({
      type: "exercise",
      priority: "high",
      title: "Build Dating Self-Confidence",
      description: "Focus on self-care activities that boost your wellbeing before diving into new connections."
    });
  }

  if (communicationScore < 40) {
    recommendations.push({
      type: "guide",
      priority: "medium",
      title: "Communication Skills Workshop",
      description: "Learn how to express yourself authentically in dating conversations."
    });
  }

  recommendations.push({
    type: "resource",
    priority: "low",
    title: "Digital Minimalism Challenge",
    description: "Take a weekend break from dating apps to reconnect with yourself."
  });

  return recommendations;
}

// Register routes
export function registerWellnessRoutes(app: any): void {
  app.get("/api/wellness/plan", handleGetWellnessPlan);
  app.post("/api/wellness/plan", handleStartWellnessPlan);
  app.get("/api/wellness/breakup-support", handleGetBreakupSupport);
  app.get("/api/wellness/date-plan", handleGetDatePlan);
  app.post("/api/wellness/date-plan", handleCreateDatePlan);
  app.get("/api/wellness/date-plan/share/:id", handleShareDatePlan);
  app.get("/api/wellness/relationship-health", handleGetRelationshipHealth);
  app.post("/api/wellness/relationship-health", handleUpdateRelationshipHealth);
}
