// Matching preferences and discovery-feed tuning.
//
// `advanced_match_preferences` and `discovery_feed_preferences` shipped in
// migration 0048 with no route that could read or write them. Members could
// export and delete rows that nothing ever created. This module gives both
// tables a validated, member-owned API, and question-based matching reads the
// two question thresholds from here.

import type { Context } from "hono";
import type { Hono } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;

const RESPONSE_TIME = ["instant", "hours", "days", "flexible"] as const;
const CHAT_INITIATION = ["always_me", "mostly_me", "balanced", "mostly_them", "always_them"] as const;
const GENDERS = ["woman", "man", "non_binary"] as const;

type AdvancedPreferences = {
  preferredBigFive: Record<string, unknown>;
  preferredMbtiTypes: string[];
  preferredAttachmentStyles: string[];
  preferredLoveLanguages: string[];
  requiredValues: string[];
  preferredValues: string[];
  dealBreakerValues: string[];
  lifestyleCompatibilityWeight: number;
  preferredCommunicationStyles: string[];
  conflictResolutionPreference: string | null;
  relationshipGoals: string[];
  relationshipTimeline: string | null;
  minQuestionMatchPercentage: number;
  maxEnemyPercentage: number;
  requireVerified: boolean;
  requirePhotoCount: number;
  minProfileCompleteness: number;
  responseTimePreference: string;
  chatInitiationPreference: string;
  updatedAt: string | null;
};

type FeedPreferences = {
  weights: {
    mutualIntent: number; compatibility: number; recency: number;
    distance: number; popularity: number; boost: number;
  };
  diversityEnabled: boolean;
  diversityStrength: number;
  explorationRate: number;
  ageRangeMin: number;
  ageRangeMax: number;
  distanceMaxKm: number;
  genders: string[];
  showOnlyVerified: boolean;
  showOnlyPremium: boolean;
  hideIncompleteProfiles: boolean;
  autoLearnPreferences: boolean;
  learnedPreferences: Record<string, unknown>;
  updatedAt: string | null;
};

const ADVANCED_DEFAULTS: Omit<AdvancedPreferences, "updatedAt"> = {
  preferredBigFive: {},
  preferredMbtiTypes: [],
  preferredAttachmentStyles: [],
  preferredLoveLanguages: [],
  requiredValues: [],
  preferredValues: [],
  dealBreakerValues: [],
  lifestyleCompatibilityWeight: 1,
  preferredCommunicationStyles: [],
  conflictResolutionPreference: null,
  relationshipGoals: [],
  relationshipTimeline: null,
  minQuestionMatchPercentage: 0,
  maxEnemyPercentage: 100,
  requireVerified: false,
  requirePhotoCount: 1,
  minProfileCompleteness: 0.5,
  responseTimePreference: "flexible",
  chatInitiationPreference: "balanced",
};

const FEED_DEFAULTS: Omit<FeedPreferences, "updatedAt"> = {
  weights: { mutualIntent: 0.35, compatibility: 0.25, recency: 0.15, distance: 0.10, popularity: 0.05, boost: 0.10 },
  diversityEnabled: true,
  diversityStrength: 0.3,
  explorationRate: 0.15,
  ageRangeMin: 18,
  ageRangeMax: 60,
  distanceMaxKm: 100,
  genders: ["woman", "man", "non_binary"],
  showOnlyVerified: false,
  showOnlyPremium: false,
  hideIncompleteProfiles: true,
  autoLearnPreferences: true,
  learnedPreferences: {},
};

function parseJson<T>(value: unknown, fallback: T): T {
  try {
    return typeof value === "string" ? JSON.parse(value) as T : fallback;
  } catch {
    return fallback;
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** Keep a client-supplied preference map small and primitive-only. */
function boundedRecord(value: unknown, maxKeys = 10): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(asRecord(value)).slice(0, maxKeys)) {
    const cleanKey = key.normalize("NFC").slice(0, 40);
    if (!cleanKey) continue;
    if (typeof item === "string") out[cleanKey] = item.slice(0, 80);
    else if (typeof item === "number" && Number.isFinite(item)) out[cleanKey] = item;
    else if (typeof item === "boolean") out[cleanKey] = item;
    else if (Array.isArray(item)) out[cleanKey] = stringList(item, 10, 40);
  }
  return out;
}

function boundedNumber(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function stringList(value: unknown, cap = 20, maxLength = 80): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const clean = item.normalize("NFC").trim().slice(0, maxLength);
    if (clean) seen.add(clean);
    if (seen.size >= cap) break;
  }
  return [...seen];
}

function optionalString(value: unknown, max = 80): string | null {
  if (typeof value !== "string") return null;
  const clean = value.normalize("NFC").trim().slice(0, max);
  return clean || null;
}

function enumValue<T extends readonly string[]>(values: T, value: unknown, fallback: T[number]): T[number] {
  return typeof value === "string" && (values as readonly string[]).includes(value) ? value as T[number] : fallback;
}

function mapAdvanced(row: Record<string, unknown> | null | undefined): AdvancedPreferences {
  if (!row) return { ...ADVANCED_DEFAULTS, updatedAt: null };
  return {
    preferredBigFive: parseJson<Record<string, unknown>>(row.preferred_big_five_json, {}),
    preferredMbtiTypes: parseJson<string[]>(row.preferred_mbti_types_json, []),
    preferredAttachmentStyles: parseJson<string[]>(row.preferred_attachment_styles_json, []),
    preferredLoveLanguages: parseJson<string[]>(row.preferred_love_languages_json, []),
    requiredValues: parseJson<string[]>(row.required_values_json, []),
    preferredValues: parseJson<string[]>(row.preferred_values_json, []),
    dealBreakerValues: parseJson<string[]>(row.deal_breaker_values_json, []),
    lifestyleCompatibilityWeight: Number(row.lifestyle_compatibility_weight ?? 1),
    preferredCommunicationStyles: parseJson<string[]>(row.preferred_communication_styles_json, []),
    conflictResolutionPreference: row.conflict_resolution_preference ? String(row.conflict_resolution_preference) : null,
    relationshipGoals: parseJson<string[]>(row.relationship_goals_json, []),
    relationshipTimeline: row.relationship_timeline ? String(row.relationship_timeline) : null,
    minQuestionMatchPercentage: Number(row.min_question_match_percentage ?? 0),
    maxEnemyPercentage: Number(row.max_enemy_percentage ?? 100),
    requireVerified: Boolean(row.require_verified),
    requirePhotoCount: Number(row.require_photo_count ?? 1),
    minProfileCompleteness: Number(row.min_profile_completeness ?? 0.5),
    responseTimePreference: String(row.response_time_preference || "flexible"),
    chatInitiationPreference: String(row.chat_initiation_preference || "balanced"),
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  };
}

function mapFeed(row: Record<string, unknown> | null | undefined): FeedPreferences {
  if (!row) return { ...FEED_DEFAULTS, updatedAt: null };
  return {
    weights: {
      mutualIntent: Number(row.weight_mutual_intent ?? 0.35),
      compatibility: Number(row.weight_compatibility ?? 0.25),
      recency: Number(row.weight_recency ?? 0.15),
      distance: Number(row.weight_distance ?? 0.10),
      popularity: Number(row.weight_popularity ?? 0.05),
      boost: Number(row.weight_boost ?? 0.10),
    },
    diversityEnabled: Boolean(row.diversity_enabled),
    diversityStrength: Number(row.diversity_strength ?? 0.3),
    explorationRate: Number(row.exploration_rate ?? 0.15),
    ageRangeMin: Number(row.age_range_min ?? 18),
    ageRangeMax: Number(row.age_range_max ?? 60),
    distanceMaxKm: Number(row.distance_max_km ?? 100),
    genders: parseJson<string[]>(row.genders_json, ["woman", "man", "non_binary"]),
    showOnlyVerified: Boolean(row.show_only_verified),
    showOnlyPremium: Boolean(row.show_only_premium),
    hideIncompleteProfiles: Boolean(row.hide_incomplete_profiles),
    autoLearnPreferences: Boolean(row.auto_learn_preferences),
    learnedPreferences: parseJson<Record<string, unknown>>(row.learned_preferences_json, {}),
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  };
}

async function loadAdvanced(uid: string): Promise<AdvancedPreferences> {
  const row = await getDB().prepare("SELECT * FROM advanced_match_preferences WHERE uid = ?").bind(uid)
    .first<Record<string, unknown>>();
  return mapAdvanced(row);
}

async function loadFeed(uid: string): Promise<FeedPreferences> {
  const row = await getDB().prepare("SELECT * FROM discovery_feed_preferences WHERE uid = ?").bind(uid)
    .first<Record<string, unknown>>();
  return mapFeed(row);
}

/** Question matching honours the saved thresholds without importing this module. */
export async function loadQuestionThresholds(uid: string): Promise<{ minMatch: number; maxEnemy: number } | null> {
  try {
    const row = await getDB().prepare(
      "SELECT min_question_match_percentage, max_enemy_percentage FROM advanced_match_preferences WHERE uid = ?",
    ).bind(uid).first<{ min_question_match_percentage: number; max_enemy_percentage: number }>();
    if (!row) return null;
    return {
      minMatch: Math.min(100, Math.max(0, Number(row.min_question_match_percentage) || 0)),
      maxEnemy: Math.min(100, Math.max(0, Number(row.max_enemy_percentage) || 0)),
    };
  } catch {
    return null;
  }
}

async function handleGetPreferences(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const preferences = await loadAdvanced(auth.uid);
  return json({ preferences, saved: preferences.updatedAt !== null });
}

async function handleSavePreferences(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const limit = await checkRateLimit(getDB(), `match-prefs:${auth.uid}`, 30, 60 * 60_000);
  if (!limit.allowed) return err("Too many preference changes. Try again later.", 429);

  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return err("Invalid preferences.", 400);

  const current = await loadAdvanced(auth.uid);
  const source = asRecord(body.preferences ?? body);

  const next: Omit<AdvancedPreferences, "updatedAt"> = {
    preferredBigFive: source.preferredBigFive !== undefined ? boundedRecord(source.preferredBigFive) : current.preferredBigFive,
    preferredMbtiTypes: source.preferredMbtiTypes !== undefined ? stringList(source.preferredMbtiTypes) : current.preferredMbtiTypes,
    preferredAttachmentStyles: source.preferredAttachmentStyles !== undefined ? stringList(source.preferredAttachmentStyles) : current.preferredAttachmentStyles,
    preferredLoveLanguages: source.preferredLoveLanguages !== undefined ? stringList(source.preferredLoveLanguages) : current.preferredLoveLanguages,
    requiredValues: source.requiredValues !== undefined ? stringList(source.requiredValues) : current.requiredValues,
    preferredValues: source.preferredValues !== undefined ? stringList(source.preferredValues) : current.preferredValues,
    dealBreakerValues: source.dealBreakerValues !== undefined ? stringList(source.dealBreakerValues) : current.dealBreakerValues,
    lifestyleCompatibilityWeight: boundedNumber(source.lifestyleCompatibilityWeight, 0, 5, current.lifestyleCompatibilityWeight),
    preferredCommunicationStyles: source.preferredCommunicationStyles !== undefined ? stringList(source.preferredCommunicationStyles) : current.preferredCommunicationStyles,
    conflictResolutionPreference: source.conflictResolutionPreference !== undefined ? optionalString(source.conflictResolutionPreference) : current.conflictResolutionPreference,
    relationshipGoals: source.relationshipGoals !== undefined ? stringList(source.relationshipGoals) : current.relationshipGoals,
    relationshipTimeline: source.relationshipTimeline !== undefined ? optionalString(source.relationshipTimeline) : current.relationshipTimeline,
    minQuestionMatchPercentage: Math.round(boundedNumber(source.minQuestionMatchPercentage, 0, 100, current.minQuestionMatchPercentage)),
    maxEnemyPercentage: Math.round(boundedNumber(source.maxEnemyPercentage, 0, 100, current.maxEnemyPercentage)),
    requireVerified: source.requireVerified !== undefined ? Boolean(source.requireVerified) : current.requireVerified,
    requirePhotoCount: Math.round(boundedNumber(source.requirePhotoCount, 0, 10, current.requirePhotoCount)),
    minProfileCompleteness: boundedNumber(source.minProfileCompleteness, 0, 1, current.minProfileCompleteness),
    responseTimePreference: enumValue(RESPONSE_TIME, source.responseTimePreference, current.responseTimePreference as typeof RESPONSE_TIME[number]),
    chatInitiationPreference: enumValue(CHAT_INITIATION, source.chatInitiationPreference, current.chatInitiationPreference as typeof CHAT_INITIATION[number]),
  };

  const stamp = nowIso();
  await getDB().prepare(`
    INSERT INTO advanced_match_preferences
      (uid, preferred_big_five_json, preferred_mbti_types_json, preferred_attachment_styles_json,
       preferred_love_languages_json, required_values_json, preferred_values_json, deal_breaker_values_json,
       lifestyle_compatibility_weight, preferred_communication_styles_json, conflict_resolution_preference,
       relationship_goals_json, relationship_timeline, min_question_match_percentage, max_enemy_percentage,
       require_verified, require_photo_count, min_profile_completeness, response_time_preference,
       chat_initiation_preference, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      preferred_big_five_json = excluded.preferred_big_five_json,
      preferred_mbti_types_json = excluded.preferred_mbti_types_json,
      preferred_attachment_styles_json = excluded.preferred_attachment_styles_json,
      preferred_love_languages_json = excluded.preferred_love_languages_json,
      required_values_json = excluded.required_values_json,
      preferred_values_json = excluded.preferred_values_json,
      deal_breaker_values_json = excluded.deal_breaker_values_json,
      lifestyle_compatibility_weight = excluded.lifestyle_compatibility_weight,
      preferred_communication_styles_json = excluded.preferred_communication_styles_json,
      conflict_resolution_preference = excluded.conflict_resolution_preference,
      relationship_goals_json = excluded.relationship_goals_json,
      relationship_timeline = excluded.relationship_timeline,
      min_question_match_percentage = excluded.min_question_match_percentage,
      max_enemy_percentage = excluded.max_enemy_percentage,
      require_verified = excluded.require_verified,
      require_photo_count = excluded.require_photo_count,
      min_profile_completeness = excluded.min_profile_completeness,
      response_time_preference = excluded.response_time_preference,
      chat_initiation_preference = excluded.chat_initiation_preference,
      updated_at = excluded.updated_at
  `).bind(
    auth.uid, JSON.stringify(next.preferredBigFive), JSON.stringify(next.preferredMbtiTypes),
    JSON.stringify(next.preferredAttachmentStyles), JSON.stringify(next.preferredLoveLanguages),
    JSON.stringify(next.requiredValues), JSON.stringify(next.preferredValues), JSON.stringify(next.dealBreakerValues),
    next.lifestyleCompatibilityWeight, JSON.stringify(next.preferredCommunicationStyles),
    next.conflictResolutionPreference, JSON.stringify(next.relationshipGoals), next.relationshipTimeline,
    next.minQuestionMatchPercentage, next.maxEnemyPercentage, next.requireVerified ? 1 : 0,
    next.requirePhotoCount, next.minProfileCompleteness, next.responseTimePreference,
    next.chatInitiationPreference, stamp,
  ).run();

  return json({ preferences: { ...next, updatedAt: stamp }, saved: true });
}

async function handleResetPreferences(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  await getDB().prepare("DELETE FROM advanced_match_preferences WHERE uid = ?").bind(auth.uid).run();
  return json({ preferences: { ...ADVANCED_DEFAULTS, updatedAt: null }, saved: false });
}

async function handleGetFeed(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const preferences = await loadFeed(auth.uid);
  return json({ preferences, saved: preferences.updatedAt !== null });
}

async function handleSaveFeed(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const limit = await checkRateLimit(getDB(), `feed-prefs:${auth.uid}`, 30, 60 * 60_000);
  if (!limit.allowed) return err("Too many preference changes. Try again later.", 429);

  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return err("Invalid preferences.", 400);

  const current = await loadFeed(auth.uid);
  const source = asRecord(body.preferences ?? body);
  const rawWeights = asRecord(source.weights);
  const weights = {
    mutualIntent: boundedNumber(rawWeights.mutualIntent, 0, 1, current.weights.mutualIntent),
    compatibility: boundedNumber(rawWeights.compatibility, 0, 1, current.weights.compatibility),
    recency: boundedNumber(rawWeights.recency, 0, 1, current.weights.recency),
    distance: boundedNumber(rawWeights.distance, 0, 1, current.weights.distance),
    popularity: boundedNumber(rawWeights.popularity, 0, 1, current.weights.popularity),
    boost: boundedNumber(rawWeights.boost, 0, 1, current.weights.boost),
  };
  const sum = Object.values(weights).reduce((total, value) => total + value, 0);
  if (sum < 0.99 || sum > 1.01) return err("Feed weights must add up to 1.", 400);

  const ageMin = Math.round(boundedNumber(source.ageRangeMin, 18, 100, current.ageRangeMin));
  const ageMax = Math.round(boundedNumber(source.ageRangeMax, 18, 100, current.ageRangeMax));
  if (ageMin > ageMax) return err("Minimum age cannot exceed maximum age.", 400);

  const genders = source.genders !== undefined
    ? stringList(source.genders, 3).filter((value) => (GENDERS as readonly string[]).includes(value))
    : current.genders;
  if (genders.length === 0) return err("Choose at least one gender to discover.", 400);

  const next: Omit<FeedPreferences, "updatedAt"> = {
    weights,
    diversityEnabled: source.diversityEnabled !== undefined ? Boolean(source.diversityEnabled) : current.diversityEnabled,
    diversityStrength: boundedNumber(source.diversityStrength, 0, 1, current.diversityStrength),
    explorationRate: boundedNumber(source.explorationRate, 0, 1, current.explorationRate),
    ageRangeMin: ageMin,
    ageRangeMax: ageMax,
    distanceMaxKm: Math.round(boundedNumber(source.distanceMaxKm, 1, 20000, current.distanceMaxKm)),
    genders,
    showOnlyVerified: source.showOnlyVerified !== undefined ? Boolean(source.showOnlyVerified) : current.showOnlyVerified,
    showOnlyPremium: source.showOnlyPremium !== undefined ? Boolean(source.showOnlyPremium) : current.showOnlyPremium,
    hideIncompleteProfiles: source.hideIncompleteProfiles !== undefined ? Boolean(source.hideIncompleteProfiles) : current.hideIncompleteProfiles,
    autoLearnPreferences: source.autoLearnPreferences !== undefined ? Boolean(source.autoLearnPreferences) : current.autoLearnPreferences,
    // Learned signals are server-derived; a client cannot write them.
    learnedPreferences: current.learnedPreferences,
  };

  const stamp = nowIso();
  await getDB().prepare(`
    INSERT INTO discovery_feed_preferences
      (uid, weight_mutual_intent, weight_compatibility, weight_recency, weight_distance,
       weight_popularity, weight_boost, diversity_enabled, diversity_strength, exploration_rate,
       age_range_min, age_range_max, distance_max_km, genders_json, show_only_verified,
       show_only_premium, hide_incomplete_profiles, auto_learn_preferences,
       learned_preferences_json, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      weight_mutual_intent = excluded.weight_mutual_intent,
      weight_compatibility = excluded.weight_compatibility,
      weight_recency = excluded.weight_recency,
      weight_distance = excluded.weight_distance,
      weight_popularity = excluded.weight_popularity,
      weight_boost = excluded.weight_boost,
      diversity_enabled = excluded.diversity_enabled,
      diversity_strength = excluded.diversity_strength,
      exploration_rate = excluded.exploration_rate,
      age_range_min = excluded.age_range_min,
      age_range_max = excluded.age_range_max,
      distance_max_km = excluded.distance_max_km,
      genders_json = excluded.genders_json,
      show_only_verified = excluded.show_only_verified,
      show_only_premium = excluded.show_only_premium,
      hide_incomplete_profiles = excluded.hide_incomplete_profiles,
      auto_learn_preferences = excluded.auto_learn_preferences,
      learned_preferences_json = excluded.learned_preferences_json,
      updated_at = excluded.updated_at
  `).bind(
    auth.uid, weights.mutualIntent, weights.compatibility, weights.recency, weights.distance,
    weights.popularity, weights.boost, next.diversityEnabled ? 1 : 0, next.diversityStrength,
    next.explorationRate, next.ageRangeMin, next.ageRangeMax, next.distanceMaxKm,
    JSON.stringify(next.genders), next.showOnlyVerified ? 1 : 0, next.showOnlyPremium ? 1 : 0,
    next.hideIncompleteProfiles ? 1 : 0, next.autoLearnPreferences ? 1 : 0,
    JSON.stringify(next.learnedPreferences), stamp,
  ).run();

  return json({ preferences: { ...next, updatedAt: stamp }, saved: true });
}

async function handleResetFeed(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  await getDB().prepare("DELETE FROM discovery_feed_preferences WHERE uid = ?").bind(auth.uid).run();
  return json({ preferences: { ...FEED_DEFAULTS, updatedAt: null }, saved: false });
}

async function handleOverview(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const [matching, feed] = await Promise.all([loadAdvanced(auth.uid), loadFeed(auth.uid)]);
  return json({
    matching,
    feed,
    effective: {
      minQuestionMatchPercentage: matching.minQuestionMatchPercentage,
      maxEnemyPercentage: matching.maxEnemyPercentage,
      feedWeights: feed.weights,
    },
  });
}

export function registerMatchPreferenceRoutes(app: Hono<{ Variables: AppVariables }>): void {
  app.get("/api/matching/preferences", handleGetPreferences);
  app.put("/api/matching/preferences", handleSavePreferences);
  app.delete("/api/matching/preferences", handleResetPreferences);
  app.get("/api/matching/discovery-feed", handleGetFeed);
  app.put("/api/matching/discovery-feed", handleSaveFeed);
  app.delete("/api/matching/discovery-feed", handleResetFeed);
  app.get("/api/matching/overview", handleOverview);
}
