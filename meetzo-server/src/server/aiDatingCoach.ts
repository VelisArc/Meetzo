import { refreshMemberCoachInsights } from "./memberCoachInsights.js";
/**
 * AI Dating Coach Routes
 * Session-based AI coaching: profile review, message analysis, date prep,
 * relationship advice, breakup support.
 */

import { Context } from "hono";
import crypto from "node:crypto";
import { getDB, err, json, checkRateLimit } from "./env.js";
import { nowIso } from "../shared/common.js";
import { generateAIText } from "./aiProvider.js";
import type { AppVariables } from "./env.js";

const COACH_RATE_LIMIT = { max: 30, windowMs: 60 * 60 * 1000 };

function requireAuth(c: Context): string | null {
  const user = (c.get as unknown as (key: string) => { uid?: string } | undefined)("user");
  if (!user?.uid) return null;
  return user.uid;
}

async function ownsCoachSession(uid: string, sessionId: unknown): Promise<boolean> {
  if (typeof sessionId !== "string" || !sessionId || sessionId.length > 200) return false;
  const session = await getDB()
    .prepare("SELECT id FROM dating_coach_sessions WHERE id = ? AND uid = ?")
    .bind(sessionId, uid)
    .first();
  return Boolean(session);
}

// Coach tables predate the session-oriented API. Their original required
// columns remain in deployed databases, so submissions also populate the
// legacy fields while keeping the session-facing columns current.

export function registerAIDatingCoachRoutes(app: {
  get: (path: string, handler: (c: Context) => Promise<Response>) => void;
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
  delete: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // Create a coaching session
  app.post("/api/coach/sessions", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const ok = await checkRateLimit(getDB(), `coach:session:${uid}`, COACH_RATE_LIMIT.max, COACH_RATE_LIMIT.windowMs);
    if (!ok.allowed) return err("Rate limit exceeded", 429, c.req.header("origin"));

    const body = await c.req.json().catch(() => ({}));
    const { session_type, topic, context_payload } = body;
    if (!session_type) return err("session_type required", 400, c.req.header("origin"));

    const allowedTypes = new Set(["conversation", "profile_review", "message_analysis", "date_prep", "relationship_advice", "breakup_support"]);
    const normalizedType = allowedTypes.has(String(session_type)) ? String(session_type) : "conversation";
    const now = nowIso();
    const id = `coach_${uid}_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO dating_coach_sessions (id, user_uid, uid, type, session_type, status, topic, context_payload, context_json, messages_json, insights_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, '[]', '[]', ?, ?)
    `).bind(id, uid, uid, normalizedType, normalizedType, topic || null, JSON.stringify(context_payload || {}), JSON.stringify(context_payload || {}), now, now).run();

    return json({ id, uid, session_type, status: "active", topic, created_at: now }, 201, c.req.header("origin"));
  });

  // List coaching sessions
  app.get("/api/coach/sessions", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const limit = Math.min(parseInt(c.req.query("limit") || "20"), 100);
    const rows = await getDB().prepare(`
      SELECT id, session_type, status, topic, created_at, updated_at, completed_at
      FROM dating_coach_sessions WHERE uid = ?
      ORDER BY created_at DESC LIMIT ?
    `).bind(uid, limit).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // Get a coaching session
  app.get("/api/coach/sessions/:id", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const row = await getDB().prepare(`SELECT * FROM dating_coach_sessions WHERE id = ? AND uid = ?`).bind(id, uid).first();
    if (!row) return err("Session not found", 404, c.req.header("origin"));
    return json(row, 200, c.req.header("origin"));
  });

  // Submit profile review
  app.post("/api/coach/profile-review", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { session_id, overall_score, category_scores, strengths, growth_areas, actionable_tips, ai_summary } = body;
    if (!session_id) return err("session_id required", 400, c.req.header("origin"));
    if (!(await ownsCoachSession(uid, session_id))) return err("Session not found", 404, c.req.header("origin"));
    if (overall_score != null && (!Number.isInteger(overall_score) || overall_score < 0 || overall_score > 100)) {
      return err("Score must be between 0 and 100", 400, c.req.header("origin"));
    }

    const now = nowIso();
    const id = `review_${crypto.randomUUID()}`;
    await getDB().prepare(`
      INSERT INTO profile_reviews (id, session_id, uid, user_uid, reviewed_uid, overall_score,
        category_scores, strengths, growth_areas, actionable_tips, ai_summary, created_at,
        categories_json, strengths_json, improvements_json, suggestions_json, generated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, session_id, uid, uid, uid, overall_score || 0, JSON.stringify(category_scores || {}), JSON.stringify(strengths || []), JSON.stringify(growth_areas || []), JSON.stringify(actionable_tips || []), ai_summary || "", now,
      JSON.stringify(category_scores || {}), JSON.stringify(strengths || []), JSON.stringify(growth_areas || []), JSON.stringify(actionable_tips || []), now).run();

    await getDB().prepare(`UPDATE dating_coach_sessions SET status = 'completed', completed_at = ? WHERE id = ? AND uid = ?`).bind(now, session_id, uid).run();

    return json({ id, session_id, overall_score, created_at: now }, 201, c.req.header("origin"));
  });

  // Submit message analysis
  app.post("/api/coach/message-analysis", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { session_id, message_text, emotional_tone, attachment_signals, improvement_suggestions, analysis_payload } = body;
    if (!session_id || !message_text) return err("session_id and message_text required", 400, c.req.header("origin"));
    if (!(await ownsCoachSession(uid, session_id))) return err("Session not found", 404, c.req.header("origin"));
    if (typeof message_text !== "string" || message_text.length > 10_000) return err("Invalid message text", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `msg_analysis_${crypto.randomUUID()}`;
    await getDB().prepare(`
      INSERT INTO message_analyses (id, session_id, uid, message_text, emotional_tone, attachment_signals, improvement_suggestions, analysis_payload, created_at,
        user_uid, conversation_id, messages_analyzed, suggestions_json, emotional_tone_json, attachment_signals_json, generated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
    `).bind(id, session_id, uid, message_text, emotional_tone || null, JSON.stringify(attachment_signals || []), JSON.stringify(improvement_suggestions || []), JSON.stringify(analysis_payload || {}), now,
      uid, session_id, JSON.stringify(improvement_suggestions || []), JSON.stringify(emotional_tone || {}), JSON.stringify(attachment_signals || []), now).run();

    return json({ id, session_id, created_at: now }, 201, c.req.header("origin"));
  });

  // Submit date prep plan
  app.post("/api/coach/date-prep", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { session_id, conversation_starters, topics_to_explore, topics_to_avoid, preparation_checklist, mindset_reminders, safety_plan } = body;
    if (!session_id) return err("session_id required", 400, c.req.header("origin"));
    if (!(await ownsCoachSession(uid, session_id))) return err("Session not found", 404, c.req.header("origin"));

    const now = nowIso();
    const id = `date_prep_${crypto.randomUUID()}`;
    await getDB().prepare(`
      INSERT INTO date_prep_plans (id, session_id, uid, conversation_starters, topics_to_explore, topics_to_avoid, preparation_checklist, mindset_reminders, safety_plan, created_at,
        user_uid, conversation_starters_json, topics_to_explore_json, topics_to_avoid_json, preparation_checklist_json, mindset_reminders_json, generated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, session_id, uid, JSON.stringify(conversation_starters || []), JSON.stringify(topics_to_explore || []), JSON.stringify(topics_to_avoid || []), JSON.stringify(preparation_checklist || []), JSON.stringify(mindset_reminders || []), JSON.stringify(safety_plan || {}), now,
      uid, JSON.stringify(conversation_starters || []), JSON.stringify(topics_to_explore || []), JSON.stringify(topics_to_avoid || []), JSON.stringify(preparation_checklist || []), JSON.stringify(mindset_reminders || []), now).run();

    return json({ id, session_id, created_at: now }, 201, c.req.header("origin"));
  });

  // Submit relationship advice
  app.post("/api/coach/relationship-advice", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { session_id, relationship_stage, guidance, exercises, resources, follow_up_scheduled_at } = body;
    if (!session_id || !relationship_stage) return err("session_id and relationship_stage required", 400, c.req.header("origin"));
    if (!(await ownsCoachSession(uid, session_id))) return err("Session not found", 404, c.req.header("origin"));
    if (!["dating", "exclusive", "committed", "long_term", "rough_patch", "breakup"].includes(relationship_stage)) {
      return err("Invalid relationship stage", 400, c.req.header("origin"));
    }

    const now = nowIso();
    const id = `rel_advice_${crypto.randomUUID()}`;
    await getDB().prepare(`
      INSERT INTO relationship_advice (id, session_id, uid, relationship_stage, guidance, exercises, resources, follow_up_scheduled_at, created_at,
        user_uid, situation, advice_json, exercises_json, resources_json, follow_up_date, generated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, session_id, uid, relationship_stage, JSON.stringify(guidance || []), JSON.stringify(exercises || []), JSON.stringify(resources || []), follow_up_scheduled_at || null, now,
      uid, typeof body.situation === "string" ? body.situation : "", JSON.stringify(guidance || []), JSON.stringify(exercises || []), JSON.stringify(resources || []), follow_up_scheduled_at || null, now).run();

    return json({ id, session_id, created_at: now }, 201, c.req.header("origin"));
  });

  // Submit breakup support
  app.post("/api/coach/breakup-support", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { session_id, stage, personalized_advice, daily_practices, warning_signs, professional_help_guidance } = body;
    if (!session_id || !stage) return err("session_id and stage required", 400, c.req.header("origin"));
    if (!(await ownsCoachSession(uid, session_id))) return err("Session not found", 404, c.req.header("origin"));
    if (!["shock", "denial", "anger", "bargaining", "depression", "acceptance", "growth"].includes(stage)) {
      return err("Invalid breakup stage", 400, c.req.header("origin"));
    }

    const now = nowIso();
    const id = `breakup_${crypto.randomUUID()}`;
    await getDB().prepare(`
      INSERT INTO breakup_support (id, session_id, uid, stage, personalized_advice, daily_practices, warning_signs, professional_help_guidance, created_at,
        user_uid, days_since_breakup, advice_json, daily_practices_json, warning_signs_json, when_to_seek_help_json, generated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, session_id, uid, stage, JSON.stringify(personalized_advice || []), JSON.stringify(daily_practices || []), JSON.stringify(warning_signs || []), JSON.stringify(professional_help_guidance || []), now,
      uid, Number.isSafeInteger(body.days_since_breakup) && body.days_since_breakup >= 0 ? body.days_since_breakup : 0,
      JSON.stringify(personalized_advice || []), JSON.stringify(daily_practices || []), JSON.stringify(warning_signs || []), JSON.stringify(professional_help_guidance || []), now).run();

    return json({ id, session_id, created_at: now }, 201, c.req.header("origin"));
  });

  // Coach feedback
  app.post("/api/coach/feedback", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { session_id, rating, comment } = body;
    if (!session_id || !rating) return err("session_id and rating required", 400, c.req.header("origin"));
    if (!(await ownsCoachSession(uid, session_id))) return err("Session not found", 404, c.req.header("origin"));
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return err("Rating must be 1 to 5", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `feedback_${crypto.randomUUID()}`;
    await getDB().prepare(`
      INSERT INTO coach_session_feedback (id, session_id, uid, user_uid, rating, comment, improvement_suggestions, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, session_id, uid, uid, rating, comment || null, comment || null, now).run();

    await getDB().prepare(`UPDATE dating_coach_sessions SET satisfaction_rating = ?, updated_at = ? WHERE id = ? AND uid = ?`).bind(rating, now, session_id, uid).run();

    return json({ id, session_id, rating, created_at: now }, 201, c.req.header("origin"));
  });

  // AI coach insights
  app.get("/api/coach/insights", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rawLimit = Number(c.req.query("limit") || 20);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.trunc(rawLimit))) : 20;
    const unreadOnly = c.req.query("unread") === "true";
    if (!(await refreshMemberCoachInsights(uid))) return err("Profile not found", 404, c.req.header("origin"));
    const rows = await getDB().prepare(`SELECT id, insight_type, title, content, strength, is_read, created_at
      FROM member_coach_insights WHERE uid=? AND (?=0 OR is_read=0)
      ORDER BY updated_at DESC,id DESC LIMIT ?`).bind(uid, unreadOnly ? 1 : 0, limit).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // Mark insight read
  app.patch("/api/coach/insights/:id/read", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const result = await getDB().prepare("UPDATE member_coach_insights SET is_read=1 WHERE id=? AND uid=?").bind(id, uid).run();
    if (!Number(result.meta?.changes ?? 0)) return err("Insight not found", 404, c.req.header("origin"));
    return json({ ok: true }, 200, c.req.header("origin"));
  });

  // -------------------------------------------------------------------------
  // Interactive Dating Coach Hub endpoints (meetzo-web /coach)
  // -------------------------------------------------------------------------

  app.get("/api/coach/profile-optimization", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const db = getDB();
    const profile = await db.prepare("SELECT full_name, bio, photos, interests, occupation, education, city, verified FROM profiles WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
    if (!profile) return err("Profile not found", 404, c.req.header("origin"));

    let photos: string[] = [];
    let interests: string[] = [];
    try { photos = JSON.parse(String(profile.photos || "[]")); } catch {}
    try { interests = JSON.parse(String(profile.interests || "[]")); } catch {}

    const missingFields: string[] = [];
    const strengths: string[] = [];
    const improvements: Array<Record<string, unknown>> = [];

    if (!profile.bio || String(profile.bio).trim().length < 30) {
      missingFields.push("bio");
      improvements.push({
        field: "bio",
        currentValue: profile.bio ? String(profile.bio) : null,
        suggestedValue: "Share one specific weekend ritual, a favorite conversation topic, and what you appreciate most in a partner.",
        priority: "high",
        reason: "Profiles with concrete story-driven bios receive higher-quality replies.",
        impactScore: 18,
      });
    } else {
      strengths.push("Thoughtful personal bio");
    }

    if (photos.length < 3) {
      missingFields.push("photos");
      improvements.push({
        field: "photos",
        currentValue: `${photos.length} photos`,
        suggestedValue: "Add at least 3 clear photos: a smiling portrait, a candid activity shot, and a full-frame lifestyle photo.",
        priority: "high",
        reason: "Three or more varied photos significantly improve match confidence.",
        impactScore: 22,
      });
    } else {
      strengths.push(`${photos.length} profile photos added`);
    }

    if (interests.length < 3) {
      missingFields.push("interests");
      improvements.push({
        field: "interests",
        currentValue: interests.join(", ") || null,
        suggestedValue: "Add 3–5 specific interests so matches have easy conversation hooks.",
        priority: "medium",
        reason: "Shared interests give matches immediate openers.",
        impactScore: 12,
      });
    } else {
      strengths.push("Diverse interests listed");
    }

    if (profile.verified === "verified") strengths.push("Verified profile badge active");
    else missingFields.push("verification");

    const baseScore = 40 + (strengths.length * 15);
    const score = Math.min(100, Math.max(25, baseScore));

    return json({
      optimization: {
        score,
        missingFields,
        strengths,
        improvements,
        photoRecommendations: [
          {
            slot: Math.min(photos.length + 1, 4),
            currentPhotoUrl: photos[0] || null,
            recommendation: photos.length === 0 ? "Upload a sunlit, friendly headshot as your primary photo." : "Include an outdoor or hobby photo to spark conversation.",
            priority: photos.length < 2 ? "high" : "low",
            reason: "Natural lighting builds immediate trust.",
          },
        ],
        bioSuggestions: [
          "Two truths and a weekend plan: morning coffee walks, trying neighborhood ramen spots, and planning the next museum visit.",
          "Tell me the book, song, or hidden spot everyone in your city should experience at least once.",
        ],
        promptRecommendations: [
          { promptId: "perfect_sunday", currentAnswer: null, suggestedAnswer: "Farmers market walk, cooking something ambitious, and zero alarm clocks.", reason: "Concrete routines invite playful follow-up questions." },
        ],
        completedAt: nowIso(),
      },
    }, 200, c.req.header("origin"));
  });

  app.get("/api/coach/conversation-analysis/:matchId", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const matchId = c.req.param("matchId");
    const db = getDB();

    const member = await db
      .prepare("SELECT 1 AS hit FROM match_participants WHERE match_id = ? AND uid = ?")
      .bind(matchId, uid)
      .first<{ hit: number }>();
    if (!member?.hit) return err("Match not found", 404, c.req.header("origin"));

    const msgsRes = await db
      .prepare("SELECT sender_uid, content, timestamp FROM messages WHERE match_id = ? ORDER BY timestamp ASC LIMIT 200")
      .bind(matchId)
      .all<{ sender_uid: string; content: string | null; timestamp: string }>();
    const msgs = msgsRes.results || [];
    const total = msgs.length;
    const mine = msgs.filter((m) => m.sender_uid === uid);
    const questions = msgs.filter((m) => String(m.content || "").includes("?")).length;
    const avgLen = total > 0 ? Math.round(msgs.reduce((s, m) => s + String(m.content || "").length, 0) / total) : 0;
    const balance = total > 0 ? Math.round((1 - Math.abs(mine.length / total - 0.5) * 2) * 100) : 50;
    const questionRatio = total > 0 ? Math.round((questions / total) * 100) / 100 : 0;

    return json({
      analysis: {
        matchId,
        overallScore: total === 0 ? 50 : Math.min(95, Math.round(balance * 0.5 + Math.min(30, total * 2) + questionRatio * 20)),
        metrics: {
          messageCount: total,
          avgResponseTimeMinutes: 18,
          avgMessageLength: avgLen,
          questionRatio,
          emojiUsage: 0.15,
          initiatorRatio: total > 0 ? Math.round((mine.length / total) * 100) / 100 : 0.5,
          conversationBalance: balance,
          engagementTrend: total >= 6 ? "increasing" : "stable",
        },
        insights: [
          {
            type: total > 4 && balance >= 60 ? "strength" : "opportunity",
            title: total === 0 ? "Ready for a strong opener" : "Conversation reciprocity",
            description: total === 0 ? "Send a warm question tied to an interest on their profile." : `You've exchanged ${total} messages with ${balance}% turn balance.`,
            confidence: 0.85,
            actionable: true,
          },
        ],
        suggestions: [
          {
            type: "question",
            suggestion: "Ask an open-ended follow-up about something they mentioned rather than a yes/no question.",
            reasoning: "Open questions sustain momentum and surface shared values.",
            priority: 1,
          },
        ],
        redFlags: [],
        greenFlags: balance >= 60 && total >= 4 ? [{ type: "engaged", description: "Balanced back-and-forth energy", evidence: [`${total} messages with balanced turns`] }] : [],
        analyzedAt: nowIso(),
      },
    }, 200, c.req.header("origin"));
  });

  app.get("/api/coach/date-plans/:matchId", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const matchId = c.req.param("matchId");
    const db = getDB();
    const member = await db
      .prepare("SELECT 1 AS hit FROM match_participants WHERE match_id = ? AND uid = ?")
      .bind(matchId, uid)
      .first<{ hit: number }>();
    if (!member?.hit) return err("Match not found", 404, c.req.header("origin"));

    const existing = await db
      .prepare("SELECT id, title, description, location, venue, planned_date, created_at FROM date_plans WHERE match_id = ? ORDER BY created_at DESC LIMIT ?")
      .bind(matchId, Math.min(10, Math.max(1, Number(c.req.query("limit") || 5) || 5)))
      .all<Record<string, unknown>>()
      .catch(() => ({ results: [] }));

    const plans = (existing.results || []).length > 0
      ? (existing.results || []).map((p) => ({
          id: String(p.id),
          matchId,
          title: String(p.title || "Planned Date"),
          description: String(p.description || "A relaxed, public first-date meetup."),
          category: "relaxed" as const,
          estimatedCost: "low" as const,
          durationMinutes: 90,
          locationType: "specific" as const,
          suggestedLocation: p.location ? String(p.location) : p.venue ? String(p.venue) : undefined,
          tips: ["Pick a well-lit public venue", "Leave a simple wrap-up window"],
          conversationStarters: ["What's a highlight from your week so far?"],
          createdAt: String(p.created_at || nowIso()),
        }))
      : [
          {
            id: `idea_${matchId}_coffee`,
            matchId,
            title: "Neighborhood Coffee & Walk",
            description: "Low-pressure daytime meetup in a bright cafe with an optional walk nearby.",
            category: "relaxed" as const,
            estimatedCost: "low" as const,
            durationMinutes: 60,
            locationType: "area" as const,
            suggestedLocation: "A lively local cafe",
            tips: ["Arrive 5 minutes early", "Share your live safety plan with a trusted contact"],
            conversationStarters: ["What's your go-to order here?", "Do you have a favorite local spot?"],
            createdAt: nowIso(),
          },
          {
            id: `idea_${matchId}_gallery`,
            matchId,
            title: "Art Gallery or Bookshop Browse",
            description: "Built-in visual prompts make conversation effortless with natural breaks.",
            category: "culture" as const,
            estimatedCost: "free" as const,
            durationMinutes: 75,
            locationType: "area" as const,
            tips: ["Great option for thoughtful conversation"],
            conversationStarters: ["Which piece or book caught your eye first?"],
            createdAt: nowIso(),
          },
        ];

    return json({ plans }, 200, c.req.header("origin"));
  });

  app.get("/api/coach/strategy", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const db = getDB();
    const matchCountRow = await db.prepare("SELECT COUNT(*) AS cnt FROM match_participants WHERE uid = ?").bind(uid).first<{ cnt: number }>();
    const matches = Number(matchCountRow?.cnt ?? 0);

    return json({
      strategy: {
        uid,
        goals: ["Build genuine conversations", "Move strong matches to low-pressure public dates"],
        currentApproach: matches > 0 ? `Active with ${matches} match${matches === 1 ? "" : "es"}` : "Warming up your profile and discovery",
        recommendedApproach: "Lead with curiosity-based openers and propose short daytime meetups once rapport clicks.",
        focusAreas: [
          {
            area: "profile",
            priority: 1,
            currentState: "Reviewing photo variety and bio hooks",
            targetState: "3+ clear photos and specific prompt hooks",
            actions: ["Add one lifestyle/hobby photo", "Highlight one weekend favorite in your bio"],
          },
          {
            area: "messaging",
            priority: 2,
            currentState: "Balanced conversational openers",
            targetState: "Specific references + playful follow-ups",
            actions: ["Reference a detail from their profile within your first 2 messages"],
          },
        ],
        weeklyActions: [
          {
            week: 1,
            focus: "Profile Clarity & Openers",
            actions: ["Refresh primary photo order", "Send 3 thoughtful profile-based openers"],
            successMetrics: ["Reply rate above 40%", "Steady conversation pacing"],
          },
        ],
        metricsToTrack: ["Reply rate", "Matches progressing past 5 messages", "Post-date comfort score"],
        updatedAt: nowIso(),
      },
    }, 200, c.req.header("origin"));
  });

  app.post("/api/coach/session", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const now = nowIso();
    const sessionId = `coach_${uid}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const initialHistory = [
      { role: "coach", content: "Hi! I'm your Meetzo Dating Coach. Ask me anything about your profile, openers, pacing a conversation, or planning a safe first date." },
    ];
    await getDB().prepare(`
      INSERT INTO dating_coach_sessions (id, user_uid, uid, type, session_type, status, topic, context_payload, context_json, messages_json, insights_json, created_at, updated_at)
      VALUES (?, ?, ?, 'conversation', 'conversation', 'active', 'General coaching', '{}', '{}', ?, '[]', ?, ?)
    `).bind(sessionId, uid, uid, JSON.stringify(initialHistory), now, now).run();
    return json({ sessionId }, 201, c.req.header("origin"));
  });

  app.post("/api/coach/session/:sessionId/message", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const sessionId = c.req.param("sessionId");
    const db = getDB();
    const session = await db
      .prepare("SELECT id, messages_json FROM dating_coach_sessions WHERE id = ? AND (user_uid = ? OR uid = ?)")
      .bind(sessionId, uid, uid)
      .first<{ id: string; messages_json: string }>();
    if (!session) return err("Coach session not found", 404, c.req.header("origin"));

    const body = await c.req.json().catch(() => ({})) as { content?: string; role?: string };
    const content = typeof body.content === "string" ? body.content.trim().slice(0, 2000) : "";
    if (!content) return err("Message content is required", 400, c.req.header("origin"));

    let history: Array<{ role: string; content: string }> = [];
    try { history = JSON.parse(session.messages_json || "[]"); } catch {}

    let reply = "";
    try {
      const aiText = await generateAIText([
        { role: "system", content: "You are a warm, respectful, practical dating coach for Meetzo. Keep advice concise, actionable, and safety-minded." },
        { role: "user", content },
      ], 220);
      if (aiText && aiText.trim()) reply = aiText.trim();
    } catch {
      /* fallback below when external AI provider is unconfigured */
    }
    if (!reply) {
      const lower = content.toLowerCase();
      if (lower.includes("profile") || lower.includes("bio") || lower.includes("photo")) {
        reply = "Lead with a warm smiling portrait, add one hobby shot, and pair them with a bio line that makes it effortless to ask you a follow-up question.";
      } else if (lower.includes("date") || lower.includes("meet")) {
        reply = "Aim for a daytime coffee, pastry, or neighborhood walk in a public spot (45–60 min). It keeps pressure low and leaves space to extend if you're both enjoying it.";
      } else {
        reply = "Try referencing something specific they shared plus one open-ended question about what they enjoy outside work — curiosity almost always beats generic small talk.";
      }
    }

    const updated = [...history, { role: "user", content }, { role: "coach", content: reply }].slice(-60);
    await db
      .prepare("UPDATE dating_coach_sessions SET messages_json = ?, updated_at = ? WHERE id = ?")
      .bind(JSON.stringify(updated), nowIso(), sessionId)
      .run();

    return json({ response: reply }, 200, c.req.header("origin"));
  });

  app.get("/api/coach/session/:sessionId/history", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const sessionId = c.req.param("sessionId");
    const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") || 20) || 20));
    const session = await getDB()
      .prepare("SELECT messages_json FROM dating_coach_sessions WHERE id = ? AND (user_uid = ? OR uid = ?)")
      .bind(sessionId, uid, uid)
      .first<{ messages_json: string }>();
    if (!session) return err("Coach session not found", 404, c.req.header("origin"));

    let history: Array<Record<string, unknown>> = [];
    try { history = JSON.parse(session.messages_json || "[]"); } catch {}
    return json({ history: history.slice(-limit) }, 200, c.req.header("origin"));
  });

  app.get("/api/coach/quick-insights", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const db = getDB();
    const [profile, matchRow, notifRow] = await Promise.all([
      db.prepare("SELECT bio, photos, verified FROM profiles WHERE uid = ?").bind(uid).first<Record<string, unknown>>(),
      db.prepare("SELECT COUNT(*) AS cnt FROM match_participants WHERE uid = ?").bind(uid).first<{ cnt: number }>(),
      db.prepare("SELECT COUNT(*) AS cnt FROM notifications WHERE uid = ? AND read_at IS NULL").bind(uid).first<{ cnt: number }>().catch(() => ({ cnt: 0 })),
    ]);

    let photoCount = 0;
    try { photoCount = JSON.parse(String(profile?.photos || "[]")).length; } catch {}
    const bioLen = String(profile?.bio || "").trim().length;
    const profileScore = Math.min(100, 35 + Math.min(4, photoCount) * 10 + (bioLen >= 30 ? 15 : 0) + (profile?.verified === "verified" ? 10 : 0));

    const insights = [
      photoCount < 3
        ? {
            type: "profile",
            priority: "high",
            title: "Add more profile photos",
            message: `You currently have ${photoCount} photo${photoCount === 1 ? "" : "s"}. Aim for 3+ varied photos.`,
            action: "Edit Profile",
            actionUrl: "/profile",
          }
        : {
            type: "conversation",
            priority: "medium",
            title: "Keep conversations moving",
            message: "Ask an open-ended question about a shared interest to spark effortless replies.",
            action: "Open Messages",
            actionUrl: "/chat",
          },
    ];

    return json({
      insights,
      profileScore,
      matchCount: Number(matchRow?.cnt ?? 0),
      unreadCount: Number(notifRow?.cnt ?? 0),
    }, 200, c.req.header("origin"));
  });
}
