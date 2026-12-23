/**
 * Predictive Analytics Routes
 * Churn prediction, match success, revenue forecasting, engagement, LTV.
 *
 * These endpoints previously only SELECTed from the prediction tables, but
 * nothing in src/ ever wrote to them — every GET permanently 404'd (or
 * returned []) and the revenue-event POST inserted columns that do not
 * exist on revenue_events (source/currency only, missing the NOT NULL
 * type/net_amount/platform_fee), so it always failed too.
 *
 * The routes now compute deterministic, explainable heuristics from real
 * user activity (profiles, swipes, matches, payments, experiment
 * assignments), persist the result with its factors, and return it. This
 * is a transparent rule-based estimator (model_version "heuristic-v1"),
 * not a trained ML model — the factors_json records exactly which signals
 * drove each number.
 */

import { Context } from "hono";
import crypto from "node:crypto";
import { getDB, err, json } from "./env.js";
import { nowIso } from "../shared/common.js";
import { requirePermission } from "./adminAccess.js";

const MODEL_VERSION = "heuristic-v1";
const DAY_MS = 86_400_000;

function requireAuth(c: Context): string | null {
  const user = (c.get as unknown as (key: string) => { uid?: string } | undefined)("user");
  if (!user?.uid) return null;
  return user.uid;
}

const clamp01 = (n: number) => Math.min(0.97, Math.max(0.02, n));
const round2 = (n: number) => Math.round(n * 100) / 100;

/** SQLite stores both ISO strings and `YYYY-MM-DD HH:MM:SS` (UTC). */
function parseDbDate(value: unknown): Date | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value.trim())
    ? `${value.trim().replace(" ", "T")}Z`
    : value.trim();
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

function daysSince(value: unknown, now = Date.now()): number | null {
  const date = parseDbDate(value);
  if (!date) return null;
  return Math.max(0, Math.floor((now - date.getTime()) / DAY_MS));
}

interface UserSignals {
  inactiveDays: number;
  swipesOut30d: number;
  swipesIn30d: number;
  matchesCount: number;
  paidTotalCents: number;
  paidCount: number;
  firstPaidAt: string | null;
  premiumActive: boolean;
  accountAgeDays: number;
}

async function loadUserSignals(uid: string): Promise<UserSignals> {
  const db = getDB();
  const profile = await db.prepare(
    "SELECT last_seen_at, updated_at, created_at, premium_status, premium_expires_at, plan_tier FROM profiles WHERE uid = ?",
  ).bind(uid).first<Record<string, unknown>>();

  const lastActivity = [profile?.last_seen_at, profile?.updated_at, profile?.created_at]
    .map((v) => parseDbDate(v)?.getTime() ?? 0)
    .reduce((max, t) => Math.max(max, t), 0);
  const inactiveDays = lastActivity > 0 ? Math.max(0, Math.floor((Date.now() - lastActivity) / DAY_MS)) : 365;
  const accountAgeDays = daysSince(profile?.created_at) ?? 0;

  const swipesOut = await db.prepare(
    "SELECT COUNT(*) AS n FROM swipes WHERE swiper_uid = ? AND datetime(created_at) >= datetime('now', '-30 days')",
  ).bind(uid).first<{ n: number }>();
  const swipesIn = await db.prepare(
    "SELECT COUNT(*) AS n FROM swipes WHERE target_uid = ? AND datetime(created_at) >= datetime('now', '-30 days')",
  ).bind(uid).first<{ n: number }>();
  const matches = await db.prepare(
    "SELECT COUNT(*) AS n FROM matches WHERE EXISTS (SELECT 1 FROM json_each(matches.users) WHERE value = ?)",
  ).bind(uid).first<{ n: number }>();
  const paid = await db.prepare(
    "SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS n, MIN(created_at) AS first_at FROM payments WHERE uid = ? AND amount > 0 AND status NOT IN ('pending', 'failed', 'created', 'attempted')",
  ).bind(uid).first<{ total: number; n: number; first_at: string | null }>();

  const premiumExpiry = parseDbDate(profile?.premium_expires_at);
  const premiumActive = profile?.premium_status === "active" && (!premiumExpiry || premiumExpiry.getTime() > Date.now());

  return {
    inactiveDays,
    swipesOut30d: Number(swipesOut?.n ?? 0),
    swipesIn30d: Number(swipesIn?.n ?? 0),
    matchesCount: Number(matches?.n ?? 0),
    paidTotalCents: Math.round(Number(paid?.total ?? 0)),
    paidCount: Number(paid?.n ?? 0),
    firstPaidAt: paid?.first_at ?? null,
    premiumActive,
    accountAgeDays,
  };
}

export function registerPredictiveAnalyticsRoutes(app: {
  get: (path: string, handler: (c: Context) => Promise<Response>) => void;
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  const requireAnalyticsPermission = async (c: Context, permission: "analytics.read" | "analytics.write") => {
    const admin = await requirePermission(c as Context<{ Variables: import("./env.js").AppVariables }>, permission);
    return admin;
  };

  app.get("/api/analytics/churn", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));

    const s = await loadUserSignals(uid);
    const inactivityComponent = Math.min(1, s.inactiveDays / 90) * 0.65;
    const silenceComponent = s.swipesOut30d === 0 && s.swipesIn30d === 0 && s.inactiveDays > 7 ? 0.2 : 0;
    const engagementComponent = s.swipesOut30d + s.swipesIn30d >= 20 ? -0.15 : 0;
    const probability = clamp01(inactivityComponent + silenceComponent + engagementComponent);
    const riskLevel = probability < 0.3 ? "low" : probability < 0.55 ? "medium" : probability < 0.8 ? "high" : "critical";
    const factors = [
      { factor: "days_inactive", value: s.inactiveDays },
      { factor: "swipes_last_30d", value: s.swipesOut30d + s.swipesIn30d },
      { factor: "matches_total", value: s.matchesCount },
    ];
    const recommendedActions = riskLevel === "low"
      ? []
      : riskLevel === "medium"
        ? ["Show re-engagement prompts with fresh profiles"]
        : ["Send win-back notification with best matches", "Offer a boost"];

    const now = nowIso();
    await getDB().prepare(`
      INSERT INTO churn_predictions (uid, risk_level, probability, factors_json, recommended_actions_json, predicted_churn_date, model_version, computed_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(uid) DO UPDATE SET
        risk_level = excluded.risk_level, probability = excluded.probability,
        factors_json = excluded.factors_json, recommended_actions_json = excluded.recommended_actions_json,
        predicted_churn_date = excluded.predicted_churn_date, model_version = excluded.model_version,
        computed_at = excluded.computed_at
    `).bind(
      uid, riskLevel, probability, JSON.stringify(factors), JSON.stringify(recommendedActions),
      new Date(Date.now() + Math.max(0, 30 - s.inactiveDays) * DAY_MS).toISOString(),
      MODEL_VERSION, now, now,
    ).run();

    return json({
      uid, risk_level: riskLevel, probability: round2(probability), factors,
      recommended_actions: recommendedActions, model_version: MODEL_VERSION, computed_at: now,
    }, 200, c.req.header("origin"));
  });

  app.get("/api/analytics/match-prediction/:uidB", async (c) => {
    const uidA = requireAuth(c);
    if (!uidA) return err("Authentication required", 401, c.req.header("origin"));
    const uidB = c.req.param("uidB");
    if (!uidB || uidB === uidA) return err("A different matched user is required", 400, c.req.header("origin"));
    const match = await getDB().prepare(`
      SELECT id, created_at, last_message_at FROM matches
      WHERE EXISTS (SELECT 1 FROM json_each(matches.users) WHERE value = ?)
        AND EXISTS (SELECT 1 FROM json_each(matches.users) WHERE value = ?)
      LIMIT 1
    `).bind(uidA, uidB).first<{ id: string; created_at: string | null; last_message_at: string | null }>();
    if (!match) return err("Match prediction is available only for existing matches", 404, c.req.header("origin"));

    const ageDays = daysSince(match.created_at) ?? 0;
    const recencyDays = daysSince(match.last_message_at);
    const conversationProbability = recencyDays === null
      ? 0.1
      : clamp01(1.05 - recencyDays / 45);
    const matchProbability = clamp01(
      0.35
      + (recencyDays !== null && recencyDays <= 7 ? 0.3 : recencyDays !== null && recencyDays <= 30 ? 0.15 : 0)
      + (ageDays <= 7 ? 0.1 : 0)
      + (ageDays > 90 ? 0.05 : 0),
    );
    const dateProbability = clamp01(conversationProbability * 0.75 + (recencyDays !== null && recencyDays <= 3 ? 0.1 : 0));
    const longTermProbability = clamp01(
      0.25 + (ageDays > 30 ? 0.15 : 0) + (recencyDays !== null && recencyDays <= 14 ? 0.15 : 0),
    );
    const factors = [
      { factor: "match_age_days", value: ageDays },
      { factor: "days_since_last_message", value: recencyDays },
    ];
    const recommendedApproach = conversationProbability > 0.6
      ? "Conversation is active — suggest a concrete plan with a time and place."
      : conversationProbability > 0.3
        ? "Conversation is cooling — lead with a specific question about a shared interest."
        : "Conversation is quiet — open with a low-pressure, specific opener.";

    const now = nowIso();
    const expiresAt = new Date(Date.now() + 30 * DAY_MS).toISOString();
    await getDB().prepare(`
      INSERT INTO match_predictions (uid_a, uid_b, match_probability, conversation_probability, date_probability, long_term_probability, factors_json, recommended_approach, model_version, computed_at, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(uid_a, uid_b) DO UPDATE SET
        match_probability = excluded.match_probability, conversation_probability = excluded.conversation_probability,
        date_probability = excluded.date_probability, long_term_probability = excluded.long_term_probability,
        factors_json = excluded.factors_json, recommended_approach = excluded.recommended_approach,
        model_version = excluded.model_version, computed_at = excluded.computed_at, expires_at = excluded.expires_at
    `).bind(
      uidA, uidB, matchProbability, conversationProbability, dateProbability, longTermProbability,
      JSON.stringify(factors), recommendedApproach, MODEL_VERSION, now, expiresAt, now,
    ).run();

    return json({
      uid_a: uidA, uid_b: uidB,
      match_probability: round2(matchProbability),
      conversation_probability: round2(conversationProbability),
      date_probability: round2(dateProbability),
      long_term_probability: round2(longTermProbability),
      factors, recommended_approach: recommendedApproach,
      model_version: MODEL_VERSION, computed_at: now,
    }, 200, c.req.header("origin"));
  });

  app.get("/api/analytics/revenue-forecast", async (c) => {
    const admin = await requireAnalyticsPermission(c, "analytics.read");
    if (!admin) return err("Analytics access required", 403, c.req.header("origin"));
    const periodAliases: Record<string, string> = {
      daily: "week", weekly: "week", monthly: "month", quarterly: "quarter", yearly: "year",
      week: "week", month: "month", quarter: "quarter", year: "year",
    };
    const period = periodAliases[c.req.query("period") || "monthly"];
    if (!period) return err("Invalid forecast period", 400, c.req.header("origin"));

    const db = getDB();
    const recent = await db.prepare(
      "SELECT * FROM revenue_forecasts WHERE period = ? AND datetime(computed_at) >= datetime('now', '-1 day') ORDER BY computed_at DESC LIMIT 1",
    ).bind(period).first();
    if (!recent) {
      // Compute from real payment receipts: trailing buckets per period,
      // forecast = average of the last three completed buckets.
      const payments = await db.prepare(
        "SELECT amount, created_at FROM payments WHERE amount > 0 AND status NOT IN ('pending', 'failed', 'created', 'attempted') AND datetime(created_at) >= datetime('now', '-400 days') ORDER BY created_at ASC LIMIT 10000",
      ).all<{ amount: number; created_at: string }>();

      const bucketStart = (date: Date): string => {
        if (period === "month") return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-01`;
        if (period === "quarter") {
          const qMonth = Math.floor(date.getUTCMonth() / 3) * 3 + 1;
          return `${date.getUTCFullYear()}-${String(qMonth).padStart(2, "0")}-01`;
        }
        if (period === "year") return `${date.getUTCFullYear()}-01-01`;
        const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
        const shift = (d.getUTCDay() + 6) % 7; // Monday start
        d.setUTCDate(d.getUTCDate() - shift);
        return d.toISOString().slice(0, 10);
      };
      const stepBack = (bucket: string): string => {
        const d = new Date(`${bucket}T00:00:00Z`);
        if (period === "month") d.setUTCMonth(d.getUTCMonth() - 1);
        else if (period === "quarter") d.setUTCMonth(d.getUTCMonth() - 3);
        else if (period === "year") d.setUTCFullYear(d.getUTCFullYear() - 1);
        else d.setUTCDate(d.getUTCDate() - 7);
        return bucketStart(d);
      };

      const currentBucket = bucketStart(new Date());
      const buckets: string[] = [];
      let cursor = currentBucket;
      for (let i = 0; i < 12; i++) { buckets.unshift(cursor); cursor = stepBack(cursor); }
      const totals = new Map<string, number>(buckets.map((b) => [b, 0]));
      for (const row of payments.results || []) {
        const date = parseDbDate(row.created_at);
        if (!date) continue;
        const key = bucketStart(date);
        if (totals.has(key)) totals.set(key, (totals.get(key) ?? 0) + Number(row.amount || 0));
      }
      const completed = buckets.slice(0, -1).map((b) => totals.get(b) ?? 0);
      const tail = completed.slice(-3);
      const predicted = Math.round(tail.reduce((sum, v) => sum + v, 0) / Math.max(1, tail.length));
      const breakdown = buckets.map((b) => ({ bucket: b, revenue_cents: Math.round(totals.get(b) ?? 0) }));
      const now = nowIso();
      await db.prepare(`
        INSERT INTO revenue_forecasts (id, period, predicted_revenue, confidence_lower, confidence_upper, breakdown_json, key_drivers_json, model_version, computed_at, forecast_date)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        `revfc_${crypto.randomUUID()}`, period, predicted,
        Math.round(predicted * 0.7), Math.round(predicted * 1.3),
        JSON.stringify(breakdown),
        JSON.stringify([
          { driver: "payment_count_30d", value: (payments.results || []).filter((p) => (daysSince(p.created_at) ?? 999) <= 30).length },
          { driver: "avg_completed_bucket_cents", value: Math.round(completed.reduce((s, v) => s + v, 0) / Math.max(1, completed.length)) },
        ]),
        MODEL_VERSION, now, currentBucket,
      ).run();
    }

    const rows = await db.prepare(`SELECT * FROM revenue_forecasts WHERE period = ? ORDER BY computed_at DESC LIMIT 12`).bind(period).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.get("/api/analytics/engagement", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));

    const s = await loadUserSignals(uid);
    const activity30d = s.swipesOut30d + s.swipesIn30d;
    const predictedDailyActiveDays = activity30d >= 100 ? 6 : activity30d >= 40 ? 5 : activity30d >= 15 ? 4 : activity30d >= 5 ? 3 : activity30d >= 1 ? 2 : 1;
    const predictedSessionLength = Math.min(45, 5 + Math.round(activity30d / 20) * 5 + s.matchesCount * 2);

    const hourRows = await getDB().prepare(
      "SELECT CAST(strftime('%H', created_at) AS INTEGER) AS hour, COUNT(*) AS n FROM swipes WHERE swiper_uid = ? AND datetime(created_at) >= datetime('now', '-30 days') GROUP BY hour ORDER BY n DESC LIMIT 3",
    ).bind(uid).all<{ hour: number; n: number }>();
    const optimalTimes = (hourRows.results || []).map((r) => ({ hour_utc: Number(r.hour), swipes_30d: Number(r.n) }));

    const actions = [
      { action: "swipe", predicted_daily: Math.round(activity30d / 30) },
      { action: "receive_like", predicted_daily: Math.round(s.swipesIn30d / 30) },
    ];
    const recommendations: string[] = [];
    if (s.matchesCount === 0) recommendations.push("Complete your profile prompts to appear in more decks");
    if (activity30d < 5) recommendations.push("Start with a short daily discovery session");
    if (recommendations.length === 0) recommendations.push("Keep your current routine — activity is consistent");

    const now = nowIso();
    const expiresAt = new Date(Date.now() + 30 * DAY_MS).toISOString();
    await getDB().prepare(`
      INSERT INTO engagement_predictions (uid, predicted_daily_active_days, predicted_session_length_minutes, predicted_actions_json, optimal_times_json, content_recommendations_json, model_version, computed_at, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(uid) DO UPDATE SET
        predicted_daily_active_days = excluded.predicted_daily_active_days,
        predicted_session_length_minutes = excluded.predicted_session_length_minutes,
        predicted_actions_json = excluded.predicted_actions_json, optimal_times_json = excluded.optimal_times_json,
        content_recommendations_json = excluded.content_recommendations_json, model_version = excluded.model_version,
        computed_at = excluded.computed_at, expires_at = excluded.expires_at
    `).bind(
      uid, predictedDailyActiveDays, predictedSessionLength, JSON.stringify(actions),
      JSON.stringify(optimalTimes), JSON.stringify(recommendations), MODEL_VERSION, now, expiresAt, now,
    ).run();

    return json({
      uid, predicted_daily_active_days: predictedDailyActiveDays,
      predicted_session_length_minutes: predictedSessionLength,
      predicted_actions: actions, optimal_times: optimalTimes,
      content_recommendations: recommendations, model_version: MODEL_VERSION, computed_at: now,
    }, 200, c.req.header("origin"));
  });

  app.get("/api/analytics/ltv", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));

    const s = await loadUserSignals(uid);
    const payingDays = daysSince(s.firstPaidAt) ?? s.accountAgeDays;
    const months = Math.max(1, payingDays / 30);
    const monthlyAverage = s.paidCount > 0 ? Math.round(s.paidTotalCents / months) : 0;
    const predictedLifespanDays = s.premiumActive ? 365 : s.paidCount > 0 ? 180 : 90;
    const projectedNext12m = monthlyAverage * 12;
    const predictedLtv = s.paidTotalCents + projectedNext12m;
    const segments = [
      { segment: "observed_payments", amount_cents: s.paidTotalCents, payments: s.paidCount },
      { segment: "projected_next_12m", amount_cents: projectedNext12m },
    ];

    const now = nowIso();
    const expiresAt = new Date(Date.now() + 30 * DAY_MS).toISOString();
    await getDB().prepare(`
      INSERT INTO ltv_predictions (uid, predicted_ltv, predicted_lifespan_days, current_value, value_segments_json, model_version, computed_at, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(uid) DO UPDATE SET
        predicted_ltv = excluded.predicted_ltv, predicted_lifespan_days = excluded.predicted_lifespan_days,
        current_value = excluded.current_value, value_segments_json = excluded.value_segments_json,
        model_version = excluded.model_version, computed_at = excluded.computed_at, expires_at = excluded.expires_at
    `).bind(uid, predictedLtv, predictedLifespanDays, s.paidTotalCents, JSON.stringify(segments), MODEL_VERSION, now, expiresAt, now).run();

    return json({
      uid, predicted_ltv: predictedLtv, predicted_lifespan_days: predictedLifespanDays,
      current_value: s.paidTotalCents, value_segments: segments,
      model_version: MODEL_VERSION, computed_at: now,
    }, 200, c.req.header("origin"));
  });

  app.get("/api/analytics/ab-test-predictions/:experimentId", async (c) => {
    const admin = await requireAnalyticsPermission(c, "analytics.read");
    if (!admin) return err("Analytics access required", 403, c.req.header("origin"));
    const experimentId = c.req.param("experimentId");
    const db = getDB();

    const experiment = await db.prepare("SELECT id FROM ab_tests WHERE id = ?").bind(experimentId).first<{ id: string }>();
    if (!experiment) {
      const stored = await db.prepare(`SELECT * FROM ab_test_predictions WHERE experiment_id = ? OR test_id = ? ORDER BY computed_at DESC LIMIT 1`).bind(experimentId, experimentId).first();
      if (!stored) return err("Experiment not found", 404, c.req.header("origin"));
      return json(stored, 200, c.req.header("origin"));
    }

    const assignments = await db.prepare(
      "SELECT variant_key, COUNT(*) AS n FROM ab_test_assignments WHERE test_id = ? GROUP BY variant_key",
    ).bind(experimentId).all<{ variant_key: string; n: number }>();
    const metrics = await db.prepare(
      "SELECT variant_id, AVG(value) AS avg_value, COUNT(*) AS n FROM ab_metrics WHERE test_id = ? GROUP BY variant_id",
    ).bind(experimentId).all<{ variant_id: string; avg_value: number; n: number }>();

    const totalAssignments = (assignments.results || []).reduce((sum, r) => sum + Number(r.n || 0), 0);
    const metricByVariant = new Map((metrics.results || []).map((r) => [r.variant_id, Number(r.avg_value || 0)]));
    let winner = "inconclusive";
    let bestValue = -Infinity;
    for (const row of assignments.results || []) {
      const avg = metricByVariant.get(row.variant_key);
      if (avg !== undefined && avg > bestValue) { bestValue = avg; winner = row.variant_key; }
    }
    const TARGET_SAMPLE = 384;
    const confidence = totalAssignments > 0 ? Math.min(0.95, totalAssignments / (totalAssignments + 100)) : 0;
    const requiredSampleSize = Math.max(0, TARGET_SAMPLE - totalAssignments);
    const velocityRow = await db.prepare(
      "SELECT COUNT(*) AS n FROM ab_test_assignments WHERE test_id = ? AND datetime(assigned_at) >= datetime('now', '-7 days')",
    ).bind(experimentId).first<{ n: number }>();
    const perDay = Number(velocityRow?.n ?? 0) / 7;
    const estimatedDurationDays = perDay > 0 ? Math.max(1, Math.ceil(requiredSampleSize / perDay)) : 30;

    const now = nowIso();
    await db.prepare(`
      INSERT INTO ab_test_predictions (test_id, experiment_id, variant, predicted_winner, confidence, expected_lift, required_sample_size, estimated_duration_days, model_version, computed_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(test_id) DO UPDATE SET
        experiment_id = excluded.experiment_id, variant = excluded.variant,
        predicted_winner = excluded.predicted_winner, confidence = excluded.confidence,
        expected_lift = excluded.expected_lift, required_sample_size = excluded.required_sample_size,
        estimated_duration_days = excluded.estimated_duration_days, model_version = excluded.model_version,
        computed_at = excluded.computed_at
    `).bind(
      experimentId, experimentId, winner === "inconclusive" ? "none" : winner, winner,
      round2(confidence), 0, requiredSampleSize, estimatedDurationDays, MODEL_VERSION, now, now,
    ).run();

    return json({
      test_id: experimentId, experiment_id: experimentId,
      variant: winner === "inconclusive" ? "none" : winner, predicted_winner: winner,
      confidence: round2(confidence), expected_lift: 0,
      required_sample_size: requiredSampleSize, estimated_duration_days: estimatedDurationDays,
      assignments_total: totalAssignments, model_version: MODEL_VERSION, computed_at: now,
    }, 200, c.req.header("origin"));
  });

  app.post("/api/analytics/revenue-event", async (c) => {
    const admin = await requireAnalyticsPermission(c, "analytics.write");
    if (!admin) return err("Analytics write access required", 403, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { source, amount, currency } = body;
    if (typeof source !== "string" || !/^[a-z][a-z0-9_.-]{0,63}$/i.test(source)) return err("A valid source is required", 400, c.req.header("origin"));
    if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 || amount > 1_000_000_000) return err("Amount must be a finite number between 0 and 1000000000", 400, c.req.header("origin"));
    const normalizedCurrency = typeof currency === "string" ? currency.toUpperCase() : "USD";
    if (!/^[A-Z]{3}$/.test(normalizedCurrency)) return err("Currency must be a three-letter code", 400, c.req.header("origin"));
    const id = `rev_event_${crypto.randomUUID()}`;
    // revenue_events requires type (CHECK list) + net_amount + platform_fee;
    // the previous insert named only (source, amount, currency) and always
    // failed those NOT NULL constraints. Map the free-form source onto the
    // canonical type list and record the source/currency alongside.
    const EVENT_TYPES = ["subscription", "tip", "virtual_gift", "boost", "premium", "content", "message", "other"];
    const type = EVENT_TYPES.includes(source.toLowerCase()) ? source.toLowerCase() : "other";
    const amountCents = Math.round(amount);
    await getDB().prepare(`INSERT INTO revenue_events (id, uid, type, amount, net_amount, platform_fee, reference_id, metadata_json, created_at, source, currency) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, admin.uid, type, amountCents, amountCents, 0, null, "{}", nowIso(), source, normalizedCurrency).run();
    return json({ ok: true, id }, 201, c.req.header("origin"));
  });
}
