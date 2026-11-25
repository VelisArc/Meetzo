// Meetzo Advanced Matching Module
// Personality assessments, question-based matching, compatibility deep dive, video speed dating, group matching

import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;

// ---------------------------------------------------------------------------
// Personality Assessments
// ---------------------------------------------------------------------------

export async function handleGetPersonalityAssessments(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const assessments = await getDB().prepare("SELECT * FROM personality_assessments WHERE is_active = 1 ORDER BY created_at").all<Record<string, unknown>>();

  // Get user's completed assessments
  const completed = await getDB().prepare("SELECT assessment_id, completed_at, result_type, confidence_score FROM user_personality_results WHERE uid = ?").bind(auth.uid).all<Record<string, unknown>>();
  const completedMap = new Map(completed.results?.map(c => [c.assessment_id, c]) || []);

  return json({
    assessments: (assessments.results || []).map(a => ({
      ...a,
      questions: JSON.parse(a.questions_json as string),
      dimensions: JSON.parse(a.dimensions_json as string),
      scoringAlgorithm: JSON.parse(a.scoring_algorithm_json as string),
      completed: completedMap.has(a.id) ? completedMap.get(a.id) : null
    }))
  });
}

export async function handleSubmitPersonalityAssessment(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const rl = await checkRateLimit(getDB(), `personality:submit:${auth.uid}`, 5, 3600_000);
  if (!rl.allowed) return err("Too many attempts. Try again later.", 429);

  const body = await c.req.json().catch(() => ({})) as { assessmentId?: string; answers?: Record<string, unknown> };
  const { assessmentId, answers } = body;

  if (typeof assessmentId !== "string" || !assessmentId || !answers || typeof answers !== "object" || Array.isArray(answers)) return err("assessmentId and an answers object are required", 400);

  const assessment = await getDB().prepare("SELECT * FROM personality_assessments WHERE id = ? AND is_active = 1").bind(assessmentId).first<Record<string, unknown>>();
  if (!assessment) return err("Assessment not found", 404);

  if (assessment.is_premium) {
    const profile = await getDB().prepare("SELECT premium_status FROM profiles WHERE uid = ?").bind(auth.uid).first<{ premium_status: string }>();
    if (!profile || profile.premium_status !== 'active') return err("Premium required for this assessment", 403);
  }

  // Calculate scores
  let questions: any[];
  let dimensions: any[];
  try {
    questions = JSON.parse(assessment.questions_json as string);
    dimensions = JSON.parse(assessment.dimensions_json as string);
  } catch {
    return err("Assessment configuration is invalid", 500);
  }
  if (!Array.isArray(questions) || questions.length === 0 || !Array.isArray(dimensions) || dimensions.length === 0) return err("Assessment configuration is invalid", 500);
  const questionIds = questions.map((question) => question?.id);
  const dimensionKeys = new Set(dimensions.map((dimension) => dimension?.key));
  if (questionIds.some((id) => typeof id !== "string") || new Set(questionIds).size !== questionIds.length || questions.some((question) => !dimensionKeys.has(question?.dimension))) return err("Assessment configuration is invalid", 500);
  if (Object.keys(answers).length !== questions.length || questionIds.some((id) => !Object.prototype.hasOwnProperty.call(answers, id))) return err("Please answer every assessment question exactly once", 400);

  for (const question of questions) {
    const answer = answers[question.id];
    if (question.type === "likert") {
      const value = Number(answer);
      if (!Number.isInteger(value) || value < 1 || value > 5) return err(`Invalid answer for question ${question.id}`, 400);
    } else if (question.type === "choice") {
      if (!Array.isArray(question.options) || question.options.length < 2 || !question.options.some((option: any) => option.id === answer)
        || question.options.some((option: any) => typeof option.id !== "string" || !Number.isFinite(option.weight ?? 0))) return err(`Invalid answer or assessment options for question ${question.id}`, 400);
    } else if (question.type === "ranking") {
      const optionIds = Array.isArray(question.options) ? question.options.map((option: any) => option.id) : [];
      if (optionIds.length < 2 || optionIds.some((id: unknown) => typeof id !== "string") || new Set(optionIds).size !== optionIds.length
        || question.options.some((option: any) => !Number.isFinite(option.weight ?? 0))
        || !Array.isArray(answer) || new Set(answer).size !== answer.length || answer.length !== optionIds.length || answer.some((id: unknown) => !optionIds.includes(id))) return err(`Invalid ranking for question ${question.id}`, 400);
    } else {
      return err("Assessment configuration contains an unsupported question type", 500);
    }
    if (question.weight !== undefined && (!Number.isFinite(question.weight) || question.weight <= 0 || question.weight > 10)) return err("Assessment configuration contains an invalid question weight", 500);
  }

  const rawScores: Record<string, number> = {};
  const dimensionScores: Record<string, number> = {};

  // Initialize dimension scores
  for (const dim of dimensions) {
    rawScores[dim.key] = 0;
    dimensionScores[dim.key] = 0;
  }

  // Score answers
  for (const question of questions) {
    const answer = answers[question.id];
    if (answer === undefined) continue;

    const dimension = question.dimension;
    const weight = question.weight || 1;
    const reverse = question.reverse_scored || false;

    let score = 0;
    if (question.type === 'likert') {
      // 1-5 scale
      score = Number(answer);
      if (reverse) score = 6 - score;
      // Normalize to 0-100
      score = ((score - 1) / 4) * 100;
    } else if (question.type === 'choice') {
      const options = question.options as Array<{ id: string; weight?: number }>;
      const optionWeights = options.map((option) => Number(option.weight ?? 0));
      const minWeight = Math.min(...optionWeights);
      const maxWeight = Math.max(...optionWeights);
      const selectedWeight = Number(options.find((option) => option.id === answer)?.weight ?? 0);
      score = maxWeight > minWeight ? ((selectedWeight - minWeight) / (maxWeight - minWeight)) * 100 : 50;
      if (reverse) score = 100 - score;
    } else if (question.type === 'ranking') {
      // Blend configured option weights by rank to get a stable 0-100 score.
      const ranking = answer as string[];
      const options = question.options as Array<{ id: string; weight?: number }>;
      const optionWeights = options.map((option) => Number(option.weight ?? 0));
      const minWeight = Math.min(...optionWeights);
      const maxWeight = Math.max(...optionWeights);
      if (maxWeight > minWeight) {
        const totalRankWeight = (ranking.length * (ranking.length + 1)) / 2;
        score = ranking.reduce((total, optionId, index) => {
          const configuredWeight = Number(options.find((option) => option.id === optionId)?.weight ?? 0);
          const normalizedWeight = ((configuredWeight - minWeight) / (maxWeight - minWeight)) * 100;
          return total + normalizedWeight * (ranking.length - index) / totalRankWeight;
        }, 0);
      } else {
        score = 50;
      }
      if (reverse) score = 100 - score;
    }

    rawScores[dimension] = (rawScores[dimension] || 0) + score * weight;
  }

  // Normalize dimension scores
  for (const dim of dimensions) {
    const maxPossible = questions.filter((q: any) => q.dimension === dim.key).reduce((sum: number, q: any) => sum + (q.weight || 1) * 100, 0);
    dimensionScores[dim.key] = maxPossible > 0 ? (rawScores[dim.key] / maxPossible) * 100 : 50;
  }

  // Compare against completed results from other users. Until enough samples
  // exist, omit percentile claims instead of manufacturing a random rank.
  const percentileScores: Record<string, number> = {};
  for (const dim of dimensions) {
    const path = `$.${JSON.stringify(String(dim.key))}`;
    const population = await getDB().prepare(`
      SELECT json_extract(CASE WHEN json_valid(normalized_scores_json) THEN normalized_scores_json ELSE '{}' END, ?) AS score
      FROM user_personality_results
      WHERE assessment_id = ? AND uid <> ?
    `).bind(path, assessmentId, auth.uid).all<{ score: number | null }>();
    const scores = (population.results || []).map((row) => Number(row.score)).filter(Number.isFinite);
    if (scores.length >= 5) {
      const atOrBelow = scores.filter((score) => score <= dimensionScores[dim.key]).length;
      percentileScores[dim.key] = Math.round((atOrBelow / scores.length) * 100);
    }
  }

  // Determine result type (e.g., MBTI type, attachment style)
  let resultType = '';
  let resultDescription = '';
  if (assessment.key === 'mbti') {
    // Simplified MBTI calculation
    const ei = dimensionScores['extraversion'] > 50 ? 'E' : 'I';
    const sn = dimensionScores['sensing'] > 50 ? 'S' : 'N';
    const tf = dimensionScores['thinking'] > 50 ? 'T' : 'F';
    const jp = dimensionScores['judging'] > 50 ? 'J' : 'P';
    resultType = ei + sn + tf + jp;
    resultDescription = getMBTIDescription(resultType);
  } else if (assessment.key === 'attachment_style') {
    const secure = dimensionScores['secure'] || 0;
    const anxious = dimensionScores['anxious'] || 0;
    const avoidant = dimensionScores['avoidant'] || 0;
    if (secure > anxious && secure > avoidant) resultType = 'secure';
    else if (anxious > avoidant) resultType = 'anxious';
    else resultType = 'avoidant';
    resultDescription = getAttachmentDescription(resultType);
  } else if (assessment.key === 'love_languages') {
    // Find highest scoring love language
    let maxScore = 0;
    for (const dim of dimensions) {
      if (dimensionScores[dim.key] > maxScore) {
        maxScore = dimensionScores[dim.key];
        resultType = dim.key;
      }
    }
    resultDescription = getLoveLanguageDescription(resultType);
  }

  const confidenceScore = calculateConfidence(questions, answers);
  const completedAt = nowIso();
  const expiresAt = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString(); // 6 months

  await getDB().prepare(`
    INSERT INTO user_personality_results (uid, assessment_id, answers_json, raw_scores_json, normalized_scores_json, percentile_scores_json, result_type, result_description, confidence_score, completed_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid, assessment_id) DO UPDATE SET
      answers_json = excluded.answers_json,
      raw_scores_json = excluded.raw_scores_json,
      normalized_scores_json = excluded.normalized_scores_json,
      percentile_scores_json = excluded.percentile_scores_json,
      result_type = excluded.result_type,
      result_description = excluded.result_description,
      confidence_score = excluded.confidence_score,
      completed_at = excluded.completed_at,
      expires_at = excluded.expires_at
  `).bind(
    auth.uid, assessmentId, JSON.stringify(answers), JSON.stringify(rawScores),
    JSON.stringify(dimensionScores), JSON.stringify(percentileScores),
    resultType, resultDescription, confidenceScore, completedAt, expiresAt
  ).run();

  return json({
    result: {
      assessmentId,
      resultType,
      resultDescription,
      dimensionScores,
      percentileScores,
      confidenceScore,
      completedAt,
      expiresAt
    }
  });
}

function getMBTIDescription(type: string): string {
  const descriptions: Record<string, string> = {
    'INTJ': 'Strategic, analytical, independent',
    'INTP': 'Logical, curious, objective',
    'ENTJ': 'Bold, leader, organized',
    'ENTP': 'Innovative, debater, energetic',
    'INFJ': 'Insightful, idealistic, caring',
    'INFP': 'Creative, empathetic, authentic',
    'ENFJ': 'Charismatic, inspiring, altruistic',
    'ENFP': 'Enthusiastic, creative, sociable',
    'ISTJ': 'Practical, reliable, dutiful',
    'ISFJ': 'Warm, responsible, loyal',
    'ESTJ': 'Organized, efficient, traditional',
    'ESFJ': 'Caring, social, cooperative',
    'ISTP': 'Observant, practical, spontaneous',
    'ISFP': 'Artistic, sensitive, gentle',
    'ESTP': 'Energetic, perceptive, action-oriented',
    'ESFP': 'Outgoing, friendly, spontaneous'
  };
  return descriptions[type] || 'Unique personality blend';
}

function getAttachmentDescription(type: string): string {
  const descriptions: Record<string, string> = {
    'secure': 'Comfortable with intimacy and independence',
    'anxious': 'Craves closeness, fears abandonment',
    'avoidant': 'Values independence, uncomfortable with closeness',
    'fearful_avoidant': 'Desires closeness but fears getting hurt'
  };
  return descriptions[type] || 'Complex attachment pattern';
}

function getLoveLanguageDescription(type: string): string {
  const descriptions: Record<string, string> = {
    'words_of_affirmation': 'Verbal compliments and encouragement',
    'acts_of_service': 'Helpful actions and practical support',
    'receiving_gifts': 'Thoughtful gifts and gestures',
    'quality_time': 'Undivided attention and shared experiences',
    'physical_touch': 'Physical affection and closeness'
  };
  return descriptions[type] || 'Unique love language';
}

function calculateConfidence(questions: any[], answers: Record<string, unknown>): number {
  const answered = questions.reduce((count, question) => count + (Object.prototype.hasOwnProperty.call(answers, question.id) ? 1 : 0), 0);
  return questions.length > 0 ? Math.round((answered / questions.length) * 100) / 100 : 0;
}

// ---------------------------------------------------------------------------
// Compatibility Analysis
// ---------------------------------------------------------------------------

export async function handleGetCompatibilityAnalysis(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const targetUid = c.req.query("target_uid");
  if (!targetUid) return err("target_uid required", 400);
  if (targetUid === auth.uid) return err("Cannot analyze compatibility with yourself", 400);

  const version = "v2.0";
  const cached = await getDB().prepare(`
    SELECT * FROM compatibility_analyses
    WHERE ((uid_a = ? AND uid_b = ?) OR (uid_a = ? AND uid_b = ?))
    AND analysis_version = ?
    AND expires_at > ?
    ORDER BY computed_at DESC LIMIT 1
  `).bind(auth.uid, targetUid, targetUid, auth.uid, version, nowIso()).first<Record<string, unknown>>();

  if (cached) {
    return json({ analysis: cached, cached: true });
  }

  // Compute new analysis
  const analysis = await computeDeepCompatibility(auth.uid, targetUid, version);

  const computedAt = nowIso();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const [uidA, uidB] = [auth.uid, targetUid].sort();

  await getDB().prepare(`
    INSERT INTO compatibility_analyses (uid_a, uid_b, analysis_version, overall_compatibility, dimension_scores_json, strengths_json, growth_areas_json, communication_style_match, conflict_resolution_match, values_alignment, lifestyle_compatibility, emotional_compatibility, intellectual_compatibility, physical_compatibility, long_term_potential, deal_breakers_json, green_flags_json, conversation_starters_json, date_ideas_json, model_version, computed_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    uidA, uidB, version, analysis.overallCompatibility, JSON.stringify(analysis.dimensionScores),
    JSON.stringify(analysis.strengths), JSON.stringify(analysis.growthAreas),
    analysis.communicationStyleMatch, analysis.conflictResolutionMatch, analysis.valuesAlignment,
    analysis.lifestyleCompatibility, analysis.emotionalCompatibility, analysis.intellectualCompatibility,
    analysis.physicalCompatibility, analysis.longTermPotential,
    JSON.stringify(analysis.dealBreakers), JSON.stringify(analysis.greenFlags),
    JSON.stringify(analysis.conversationStarters), JSON.stringify(analysis.dateIdeas),
    "meetzo-compat-deep-v2.0", computedAt, expiresAt
  ).run();

  return json({ analysis: { ...analysis, uidA, uidB, version, computedAt, expiresAt }, cached: false });
}

async function computeDeepCompatibility(uidA: string, uidB: string, version: string): Promise<{
  overallCompatibility: number;
  dimensionScores: Record<string, unknown>;
  strengths: Array<{ dimension: string; description: string; evidence: string }>;
  growthAreas: Array<{ dimension: string; description: string; suggestion: string }>;
  communicationStyleMatch: number;
  conflictResolutionMatch: number;
  valuesAlignment: number;
  lifestyleCompatibility: number;
  emotionalCompatibility: number;
  intellectualCompatibility: number;
  physicalCompatibility: number;
  longTermPotential: number;
  dealBreakers: Array<{ dimension: string; description: string }>;
  greenFlags: Array<{ dimension: string; description: string }>;
  conversationStarters: string[];
  dateIdeas: string[];
}> {
  // Fetch profiles and personality results
  const [profileA, profileB] = await Promise.all([
    getDB().prepare("SELECT * FROM profiles WHERE uid = ?").bind(uidA).first<Record<string, unknown>>(),
    getDB().prepare("SELECT * FROM profiles WHERE uid = ?").bind(uidB).first<Record<string, unknown>>()
  ]);

  const [personalityA, personalityB] = await Promise.all([
    getDB().prepare("SELECT * FROM user_personality_results WHERE uid = ? AND expires_at > ?").bind(uidA, nowIso()).all<Record<string, unknown>>(),
    getDB().prepare("SELECT * FROM user_personality_results WHERE uid = ? AND expires_at > ?").bind(uidB, nowIso()).all<Record<string, unknown>>()
  ]);

  const personalityAMap = new Map<string, Record<string, unknown>>((personalityA.results || []).map(p => [String(p.assessment_id), p] as const));
  const personalityBMap = new Map<string, Record<string, unknown>>((personalityB.results || []).map(p => [String(p.assessment_id), p] as const));

  // Calculate dimension scores
  const dimensionScores: Record<string, unknown> = {};
  const strengths: Array<{ dimension: string; description: string; evidence: string }> = [];
  const growthAreas: Array<{ dimension: string; description: string; suggestion: string }> = [];
  const dealBreakers: Array<{ dimension: string; description: string }> = [];
  const greenFlags: Array<{ dimension: string; description: string }> = [];

  // 1. Personality Compatibility (Big Five, MBTI, etc.)
  let personalityScore = 50;
  if (personalityAMap.has('big_five') && personalityBMap.has('big_five')) {
    const scoresA = JSON.parse(personalityAMap.get('big_five').normalized_scores_json as string);
    const scoresB = JSON.parse(personalityBMap.get('big_five').normalized_scores_json as string);

    const dimensions = ['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism'];
    let totalDiff = 0;
    for (const dim of dimensions) {
      const diff = Math.abs((scoresA[dim] || 50) - (scoresB[dim] || 50));
      totalDiff += diff;
      if (diff < 15) {
        strengths.push({ dimension: 'personality', description: `Similar ${dim}`, evidence: `Both score ${Math.round((scoresA[dim] + scoresB[dim])/2)} on ${dim}` });
      } else if (diff > 40) {
        growthAreas.push({ dimension: 'personality', description: `Different ${dim} levels`, suggestion: `Discuss how you handle ${dim}-related situations` });
      }
    }
    personalityScore = Math.max(0, 100 - totalDiff / dimensions.length);
  }
  dimensionScores.personality = { score: personalityScore };

  // 2. Values Alignment
  let valuesScore = 50;
  const valuesFields = ['religion', 'politics', 'kids', 'diet', 'smoking', 'drinking'];
  let valuesMatches = 0;
  let valuesTotal = 0;
  for (const field of valuesFields) {
    const valA = profileA?.[field] as string;
    const valB = profileB?.[field] as string;
    if (valA && valB && valA !== 'prefer_not_to_say' && valB !== 'prefer_not_to_say') {
      valuesTotal++;
      if (valA === valB) {
        valuesMatches++;
        greenFlags.push({ dimension: 'values', description: `Aligned on ${field}` });
      } else {
        dealBreakers.push({ dimension: 'values', description: `Different ${field} preferences` });
      }
    }
  }
  valuesScore = valuesTotal > 0 ? (valuesMatches / valuesTotal) * 100 : 50;
  dimensionScores.values = { score: valuesScore, matches: valuesMatches, total: valuesTotal };

  // 3. Lifestyle Compatibility
  const lifestyleFields = ['exercise', 'chronotype', 'diet', 'smoking', 'drinking'];
  let lifestyleMatches = 0;
  let lifestyleTotal = 0;
  for (const field of lifestyleFields) {
    const valA = profileA?.[field] as string;
    const valB = profileB?.[field] as string;
    if (valA && valB && valA !== 'prefer_not_to_say' && valB !== 'prefer_not_to_say') {
      lifestyleTotal++;
      if (valA === valB) {
        lifestyleMatches++;
        greenFlags.push({ dimension: 'lifestyle', description: `Similar ${field} habits` });
      }
    }
  }
  const lifestyleScore = lifestyleTotal > 0 ? (lifestyleMatches / lifestyleTotal) * 100 : 50;
  dimensionScores.lifestyle = { score: lifestyleScore, matches: lifestyleMatches, total: lifestyleTotal };

  // 4. Communication Style
  let communicationScore = 60; // Base score
  if (personalityAMap.has('communication_style') && personalityBMap.has('communication_style')) {
    const typeA = personalityAMap.get('communication_style').result_type;
    const typeB = personalityBMap.get('communication_style').result_type;
    if (typeA === typeB) communicationScore = 85;
    else if (areCompatibleCommunicationStyles(typeA as string, typeB as string)) communicationScore = 70;
    else communicationScore = 45;
  }
  dimensionScores.communication = { score: communicationScore };

  // 5. Emotional Compatibility (attachment styles)
  let emotionalScore = 50;
  if (personalityAMap.has('attachment_style') && personalityBMap.has('attachment_style')) {
    const attachA = personalityAMap.get('attachment_style').result_type;
    const attachB = personalityBMap.get('attachment_style').result_type;
    emotionalScore = calculateAttachmentCompatibility(attachA as string, attachB as string);
    if (emotionalScore > 75) {
      greenFlags.push({ dimension: 'emotional', description: 'Compatible attachment styles' });
    } else if (emotionalScore < 40) {
      dealBreakers.push({ dimension: 'emotional', description: 'Potentially challenging attachment dynamic' });
      growthAreas.push({ dimension: 'emotional', description: 'Different attachment needs', suggestion: 'Practice clear communication about emotional needs' });
    }
  }
  dimensionScores.emotional = { score: emotionalScore };

  // 6. Intellectual Compatibility
  const interestsA = JSON.parse(profileA?.interests as string || '[]') as string[];
  const interestsB = JSON.parse(profileB?.interests as string || '[]') as string[];
  const sharedInterests = interestsA.filter(i => interestsB.includes(i));
  const intellectualScore = interestsA.length > 0 ? (sharedInterests.length / Math.max(interestsA.length, interestsB.length)) * 100 : 50;
  if (sharedInterests.length >= 3) {
    strengths.push({ dimension: 'intellectual', description: 'Many shared interests', evidence: `${sharedInterests.length} common interests: ${sharedInterests.slice(0, 3).join(', ')}` });
  }
  dimensionScores.intellectual = { score: intellectualScore, sharedInterests: sharedInterests.length };

  // 7. Physical Compatibility (based on preferences, height, etc.)
  let physicalScore = 60;
  const heightA = profileA?.height as number;
  const heightB = profileB?.height as number;
  const ageA = profileA?.age as number;
  const ageB = profileB?.age as number;
  const lookingForA = profileA?.looking_for as string;
  const lookingForB = profileB?.looking_for as string;
  const genderA = profileA?.gender as string;
  const genderB = profileB?.gender as string;

  // Check gender preference match
  const genderMatch = (lookingForA === 'everyone' || lookingForA === genderB) && (lookingForB === 'everyone' || lookingForB === genderA);
  if (!genderMatch) physicalScore = 20;
  else if (heightA && heightB) {
    const heightDiff = Math.abs(heightA - heightB);
    if (heightDiff < 10) physicalScore += 10;
    else if (heightDiff > 25) physicalScore -= 10;
  }
  dimensionScores.physical = { score: Math.max(0, Math.min(100, physicalScore)), genderMatch };

  // Overall compatibility (weighted)
  const weights = {
    personality: 0.20,
    values: 0.20,
    lifestyle: 0.15,
    communication: 0.15,
    emotional: 0.15,
    intellectual: 0.10,
    physical: 0.05
  };

  const overallCompatibility = Math.round(
    personalityScore * weights.personality +
    valuesScore * weights.values +
    lifestyleScore * weights.lifestyle +
    communicationScore * weights.communication +
    emotionalScore * weights.emotional +
    intellectualScore * weights.intellectual +
    physicalScore * weights.physical
  );

  // Conversation starters based on compatibility
  const conversationStarters = generateConversationStarters(profileA, profileB, dimensionScores, sharedInterests);

  // Date ideas based on shared interests and location
  const dateIdeas = generateDateIdeas(profileA, profileB, sharedInterests);

  return {
    overallCompatibility: Math.max(0, Math.min(100, overallCompatibility)),
    dimensionScores,
    strengths,
    growthAreas,
    communicationStyleMatch: communicationScore,
    conflictResolutionMatch: calculateConflictCompatibility(personalityAMap, personalityBMap),
    valuesAlignment: valuesScore,
    lifestyleCompatibility: lifestyleScore,
    emotionalCompatibility: emotionalScore,
    intellectualCompatibility: intellectualScore,
    physicalCompatibility: physicalScore,
    longTermPotential: Math.round((valuesScore + emotionalScore + lifestyleScore) / 3),
    dealBreakers,
    greenFlags,
    conversationStarters,
    dateIdeas
  };
}

function areCompatibleCommunicationStyles(typeA: string, typeB: string): boolean {
  const compatiblePairs = [
    ['direct', 'analytical'],
    ['indirect', 'intuitive'],
    ['functional', 'analytical'],
    ['personal', 'intuitive']
  ];
  return compatiblePairs.some(([a, b]) => (a === typeA && b === typeB) || (a === typeB && b === typeA));
}

function calculateAttachmentCompatibility(attachA: string, attachB: string): number {
  const matrix: Record<string, Record<string, number>> = {
    'secure': { 'secure': 95, 'anxious': 75, 'avoidant': 70, 'fearful_avoidant': 60 },
    'anxious': { 'secure': 75, 'anxious': 50, 'avoidant': 30, 'fearful_avoidant': 40 },
    'avoidant': { 'secure': 70, 'anxious': 30, 'avoidant': 55, 'fearful_avoidant': 35 },
    'fearful_avoidant': { 'secure': 60, 'anxious': 40, 'avoidant': 35, 'fearful_avoidant': 45 }
  };
  return matrix[attachA]?.[attachB] || 50;
}

function calculateConflictCompatibility(personalityA: Map<string, any>, personalityB: Map<string, any>): number {
  if (personalityA.has('conflict_resolution') && personalityB.has('conflict_resolution')) {
    const typeA = personalityA.get('conflict_resolution').result_type;
    const typeB = personalityB.get('conflict_resolution').result_type;
    if (typeA === typeB) return 85;
    const compatible = [
      ['collaborative', 'compromising'],
      ['collaborative', 'accommodating'],
      ['compromising', 'accommodating']
    ];
    if (compatible.some(([a, b]) => (a === typeA && b === typeB) || (a === typeB && b === typeA))) return 70;
    return 45;
  }
  return 60;
}

function generateConversationStarters(profileA: any, profileB: any, dimensions: any, sharedInterests: string[]): string[] {
  const starters: string[] = [];

  if (sharedInterests.length > 0) {
    starters.push(`You both love ${sharedInterests[0]}! What got you into it?`);
    if (sharedInterests.length > 1) {
      starters.push(`I see you're both into ${sharedInterests[1]} too. Any recommendations?`);
    }
  }

  if (dimensions.values?.score > 70) {
    starters.push("You seem to share similar values. What's most important to you in a relationship?");
  }

  if (dimensions.lifestyle?.score > 70) {
    starters.push("Your lifestyles seem really compatible. What's your ideal weekend look like?");
  }

  if (profileA?.occupation && profileB?.occupation) {
    starters.push(`Interesting that you're a ${profileA.occupation} and they're a ${profileB.occupation}. How did you choose your careers?`);
  }

  return starters.slice(0, 5);
}

function generateDateIdeas(profileA: any, profileB: any, sharedInterests: string[]): string[] {
  const ideas: string[] = [];
  const city = profileA?.city || profileB?.city;

  if (sharedInterests.includes('food') || sharedInterests.includes('cooking')) {
    ideas.push(city ? `Cooking class in ${city}` : 'Cooking class together');
    ideas.push('Food tour of local restaurants');
  }
  if (sharedInterests.includes('hiking') || sharedInterests.includes('nature')) {
    ideas.push(city ? `Hiking near ${city}` : 'Nature hike');
  }
  if (sharedInterests.includes('art') || sharedInterests.includes('museums')) {
    ideas.push('Museum or gallery visit');
  }
  if (sharedInterests.includes('music') || sharedInterests.includes('concerts')) {
    ideas.push('Live music or concert');
  }
  if (sharedInterests.includes('games') || sharedInterests.includes('board games')) {
    ideas.push('Board game cafe');
  }

  // Generic ideas
  ideas.push('Coffee or drinks at a quiet spot');
  ideas.push('Walk in a park or botanical garden');
  ideas.push('Try a new cuisine neither of you has had');

  return ideas.slice(0, 6);
}

// ---------------------------------------------------------------------------
// Match Questions (OkCupid-style)
// ---------------------------------------------------------------------------

export async function handleGetMatchQuestions(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const category = c.req.query("category");
  const includePremium = c.req.query("include_premium") === "true";

  let sql = "SELECT * FROM match_questions WHERE is_public = 1";
  const params: unknown[] = [];

  if (category) { sql += " AND category = ?"; params.push(category); }
  if (!includePremium) { sql += " AND is_premium = 0"; }

  sql += " ORDER BY category, display_order";

  const questions = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  // Get user's answers
  const questionIds = (questions.results || []).map(q => q.id);
  let answersMap = new Map();
  if (questionIds.length > 0) {
    const answers = await getDB().prepare(`SELECT * FROM user_match_answers WHERE uid = ? AND question_id IN (${questionIds.map(() => '?').join(',')})`).bind(auth.uid, ...questionIds).all<Record<string, unknown>>();
    answersMap = new Map(answers.results?.map(a => [a.question_id, a]) || []);
  }

  return json({
    questions: (questions.results || []).map(q => ({
      ...q,
      options: JSON.parse(q.options_json as string),
      acceptableAnswers: JSON.parse(q.acceptable_answers_json as string),
      importanceWeights: JSON.parse(q.importance_weights_json as string),
      userAnswer: answersMap.get(q.id) || null
    }))
  });
}

export async function handleSubmitMatchAnswer(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as { questionId: string; answerIds: string[]; ownImportance: string; acceptableAnswers: string[]; acceptableImportance: string; explanation?: string; isPublic?: boolean };
  const { questionId, answerIds, ownImportance, acceptableAnswers, acceptableImportance, explanation = '', isPublic = true } = body;

  if (!questionId || !answerIds.length || !ownImportance || !acceptableAnswers.length || !acceptableImportance) {
    return err("All fields required", 400);
  }

  const question = await getDB().prepare("SELECT * FROM match_questions WHERE id = ?").bind(questionId).first<Record<string, unknown>>();
  if (!question) return err("Question not found", 404);

  if (question.is_premium) {
    const profile = await getDB().prepare("SELECT premium_status FROM profiles WHERE uid = ?").bind(auth.uid).first<{ premium_status: string }>();
    if (!profile || profile.premium_status !== 'active') return err("Premium required", 403);
  }

  const updatedAt = nowIso();

  await getDB().prepare(`
    INSERT INTO user_match_answers (uid, question_id, answer_ids_json, own_importance, acceptable_answers_json, acceptable_importance, explanation, is_public, answered_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid, question_id) DO UPDATE SET
      answer_ids_json = excluded.answer_ids_json,
      own_importance = excluded.own_importance,
      acceptable_answers_json = excluded.acceptable_answers_json,
      acceptable_importance = excluded.acceptable_importance,
      explanation = excluded.explanation,
      is_public = excluded.is_public,
      updated_at = excluded.updated_at
  `).bind(auth.uid, questionId, JSON.stringify(answerIds), ownImportance, JSON.stringify(acceptableAnswers), acceptableImportance, explanation, isPublic ? 1 : 0, updatedAt, updatedAt).run();

  // Invalidate cached match scores
  await getDB().prepare("DELETE FROM question_match_scores WHERE uid_a = ? OR uid_b = ?").bind(auth.uid, auth.uid).run();

  return json({ ok: true });
}

export async function handleGetQuestionMatchScore(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const targetUid = c.req.query("target_uid");
  if (!targetUid) return err("target_uid required", 400);
  if (targetUid === auth.uid) return err("Cannot match with yourself", 400);

  const cached = await getDB().prepare(`
    SELECT * FROM question_match_scores
    WHERE ((uid_a = ? AND uid_b = ?) OR (uid_a = ? AND uid_b = ?))
    AND expires_at > ?
    ORDER BY computed_at DESC LIMIT 1
  `).bind(auth.uid, targetUid, targetUid, auth.uid, nowIso()).first<Record<string, unknown>>();

  if (cached) {
    return json({ matchScore: cached, cached: true });
  }

  // Compute match score
  const score = await computeQuestionMatchScore(auth.uid, targetUid);

  const computedAt = nowIso();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const [uidA, uidB] = [auth.uid, targetUid].sort();

  await getDB().prepare(`
    INSERT INTO question_match_scores (uid_a, uid_b, total_questions_compared, match_percentage, enemy_percentage, dimension_scores_json, top_aligned_questions_json, top_conflicting_questions_json, computed_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(uidA, uidB, score.totalCompared, score.matchPercentage, score.enemyPercentage, JSON.stringify(score.dimensionScores), JSON.stringify(score.topAligned), JSON.stringify(score.topConflicting), computedAt, expiresAt).run();

  return json({ matchScore: { ...score, uidA, uidB, computedAt, expiresAt }, cached: false });
}

async function computeQuestionMatchScore(uidA: string, uidB: string): Promise<{
  totalCompared: number;
  matchPercentage: number;
  enemyPercentage: number;
  dimensionScores: Record<string, unknown>;
  topAligned: Array<{ questionId: string; question: string; alignment: number }>;
  topConflicting: Array<{ questionId: string; question: string; conflict: number }>;
}> {
  // Get both users' answers
  const answersA = await getDB().prepare("SELECT * FROM user_match_answers WHERE uid = ?").bind(uidA).all<Record<string, unknown>>();
  const answersB = await getDB().prepare("SELECT * FROM user_match_answers WHERE uid = ?").bind(uidB).all<Record<string, unknown>>();

  const answersAMap = new Map<string, Record<string, unknown>>((answersA.results || []).map(a => [String(a.question_id), a] as const));
  const answersBMap = new Map<string, Record<string, unknown>>((answersB.results || []).map(a => [String(a.question_id), a] as const));

  // Get question details for all answered questions
  const allQuestionIds = [...new Set<string>([...answersAMap.keys(), ...answersBMap.keys()])];
  if (allQuestionIds.length === 0) {
    return { totalCompared: 0, matchPercentage: 0, enemyPercentage: 0, dimensionScores: {}, topAligned: [], topConflicting: [] };
  }

  const questions = await getDB().prepare(`SELECT * FROM match_questions WHERE id IN (${allQuestionIds.map(() => '?').join(',')})`).bind(...allQuestionIds).all<Record<string, unknown>>();
  const questionsMap = new Map<string, Record<string, unknown>>((questions.results || []).map(q => [String(q.id), q] as const));

  let totalCompared = 0;
  let matchPoints = 0;
  let enemyPoints = 0;
  const dimensionScores: Record<string, { matches: number; total: number }> = {};
  const aligned: Array<{ questionId: string; question: string; alignment: number }> = [];
  const conflicting: Array<{ questionId: string; question: string; conflict: number }> = [];

  for (const questionId of allQuestionIds) {
    const answerA = answersAMap.get(questionId);
    const answerB = answersBMap.get(questionId);
    const question = questionsMap.get(questionId);

    if (!answerA || !answerB || !question) continue;

    totalCompared++;
    const category = question.category as string;
    if (!dimensionScores[category]) dimensionScores[category] = { matches: 0, total: 0 };
    dimensionScores[category].total++;

    // Calculate compatibility for this question
    const answerIdsA = JSON.parse(answerA.answer_ids_json as string) as string[];
    const answerIdsB = JSON.parse(answerB.answer_ids_json as string) as string[];
    const acceptableA = JSON.parse(answerA.acceptable_answers_json as string) as string[];
    const acceptableB = JSON.parse(answerB.acceptable_answers_json as string) as string[];
    const importanceA = answerA.own_importance as string;
    const importanceB = answerB.acceptable_importance as string; // What A considers acceptable importance from B

    // Check if B's answer is acceptable to A
    const aAcceptsB = acceptableA.some(a => answerIdsB.includes(a));
    // Check if A's answer is acceptable to B
    const bAcceptsA = acceptableB.some(a => answerIdsA.includes(a));

    let alignment = 0;
    if (aAcceptsB && bAcceptsA) {
      alignment = 1;
      matchPoints++;
      dimensionScores[category].matches++;
    } else if (!aAcceptsB && !bAcceptsA) {
      alignment = -1;
      enemyPoints++;
    } else {
      alignment = 0.5; // One-sided match
      matchPoints += 0.5;
    }

    if (alignment > 0.7) {
      aligned.push({ questionId, question: String(question.question_text || ""), alignment });
    } else if (alignment < -0.5) {
      conflicting.push({ questionId, question: String(question.question_text || ""), conflict: -alignment });
    }
  }

  const matchPercentage = totalCompared > 0 ? Math.round((matchPoints / totalCompared) * 100) : 0;
  const enemyPercentage = totalCompared > 0 ? Math.round((enemyPoints / totalCompared) * 100) : 0;

  // Convert dimension scores to percentages
  const finalDimensionScores: Record<string, unknown> = {};
  for (const [cat, scores] of Object.entries(dimensionScores)) {
    finalDimensionScores[cat] = { percentage: scores.total > 0 ? Math.round((scores.matches / scores.total) * 100) : 0, compared: scores.total };
  }

  // Sort and take top 5
  aligned.sort((a, b) => b.alignment - a.alignment);
  conflicting.sort((a, b) => b.conflict - a.conflict);

  return {
    totalCompared,
    matchPercentage,
    enemyPercentage,
    dimensionScores: finalDimensionScores,
    topAligned: aligned.slice(0, 5),
    topConflicting: conflicting.slice(0, 5)
  };
}

// ---------------------------------------------------------------------------
// Video Speed Dating
// ---------------------------------------------------------------------------

export async function handleGetVideoSpeedDatingEvents(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const status = c.req.query("status");
  const category = c.req.query("category");
  const limit = parseInt(c.req.query("limit") || "20");
  const offset = parseInt(c.req.query("offset") || "0");

  let sql = `
    SELECT vsde.*, p.full_name as host_name
    FROM video_speed_dating_events vsde
    JOIN profiles p ON p.uid = vsde.host_uid
    WHERE vsde.status IN ('scheduled', 'registration_open', 'registration_closed', 'lobby', 'in_progress')
  `;
  const params: unknown[] = [];

  if (status) { sql += " AND vsde.status = ?"; params.push(status); }
  if (category) { sql += " AND vsde.category = ?"; params.push(category); }

  // Filter by eligibility
  const profile = await getDB().prepare("SELECT age, gender, looking_for, premium_status FROM profiles WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>();
  if (profile) {
    sql += " AND (vsde.age_min IS NULL OR vsde.age_min <= ?) AND (vsde.age_max IS NULL OR vsde.age_max >= ?)";
    params.push(profile.age, profile.age);

    if (profile.gender && profile.looking_for) {
      sql += " AND (vsde.gender_filter IS NULL OR vsde.gender_filter = 'everyone' OR vsde.gender_filter = ?)";
      params.push(profile.gender);
    }
  }

  sql += " ORDER BY vsde.scheduled_at LIMIT ? OFFSET ?";
  params.push(limit, offset);

  const events = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  // Check registration status for each event
  const eventIds = (events.results || []).map(e => e.id);
  let registrations = new Map();
  if (eventIds.length > 0) {
    const regs = await getDB().prepare(`SELECT event_id, status FROM video_speed_dating_participants WHERE event_id IN (${eventIds.map(() => '?').join(',')}) AND uid = ?`).bind(...eventIds, auth.uid).all<{ event_id: string; status: string }>();
    registrations = new Map(regs.results?.map(r => [r.event_id, r.status]) || []);
  }

  return json({
    events: (events.results || []).map(e => ({
      ...e,
      tags: JSON.parse(e.tags_json as string),
      registrationStatus: registrations.get(e.id) || 'not_registered'
    }))
  });
}

export async function handleRegisterForVideoSpeedDating(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const eventId = c.req.param("eventId");

  const event = await getDB().prepare("SELECT * FROM video_speed_dating_events WHERE id = ?").bind(eventId).first<Record<string, unknown>>();
  if (!event) return err("Event not found", 404);
  if (event.status !== 'registration_open') return err("Registration not open", 400);
  if (event.is_premium_only) {
    const profile = await getDB().prepare("SELECT premium_status FROM profiles WHERE uid = ?").bind(auth.uid).first<{ premium_status: string }>();
    if (!profile || profile.premium_status !== 'active') return err("Premium required", 403);
  }

  // Check eligibility
  const profile = await getDB().prepare("SELECT age, gender, looking_for FROM profiles WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>();
  if (!profile) return err("Complete your profile first", 400);

  if (event.age_min && profile.age < event.age_min) return err("Too young for this event", 400);
  if (event.age_max && profile.age > event.age_max) return err("Too old for this event", 400);
  if (event.gender_filter && event.gender_filter !== 'everyone' && event.gender_filter !== profile.gender) return err("Gender filter mismatch", 400);
  if (event.looking_for_filter && event.looking_for_filter !== 'everyone' && event.looking_for_filter !== profile.looking_for) return err("Looking for filter mismatch", 400);

  // Check capacity
  const currentCount = await getDB().prepare("SELECT COUNT(*) as cnt FROM video_speed_dating_participants WHERE event_id = ? AND status IN ('registered', 'confirmed', 'checked_in')").bind(eventId).first<{ cnt: number }>();
  if ((currentCount?.cnt || 0) >= (event.max_participants as number)) return err("Event full", 429);

  // Check entry fee
  if (Number(event.entry_fee_coins || 0) > 0) {
    const wallet = await getDB().prepare("SELECT coins_balance FROM user_wallets WHERE uid = ?").bind(auth.uid).first<{ coins_balance: number }>();
    if (!wallet || (wallet.coins_balance || 0) < (event.entry_fee_coins as number)) return err("Insufficient coins for entry fee", 402);

    await getDB().prepare("UPDATE user_wallets SET coins_balance = coins_balance - ?, total_coins_spent = total_coins_spent + ? WHERE uid = ?").bind(event.entry_fee_coins, event.entry_fee_coins, auth.uid).run();
  }

  const joinedAt = nowIso();
  await getDB().prepare(`
    INSERT INTO video_speed_dating_participants (event_id, uid, status, joined_at, updated_at)
    VALUES (?, ?, 'registered', ?, ?)
  `).bind(eventId, auth.uid, joinedAt, joinedAt).run();

  return json({ ok: true, status: 'registered' });
}

export async function handleGetVideoSpeedDatingEvent(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const eventId = c.req.param("eventId");

  const event = await getDB().prepare("SELECT * FROM video_speed_dating_events WHERE id = ?").bind(eventId).first<Record<string, unknown>>();
  if (!event) return err("Event not found", 404);

  const participant = await getDB().prepare("SELECT * FROM video_speed_dating_participants WHERE event_id = ? AND uid = ?").bind(eventId, auth.uid).first<Record<string, unknown>>();

  // Get rounds if event is in progress
  let rounds: any[] = [];
  if (['lobby', 'in_progress'].includes(event.status as string)) {
    rounds = (await getDB().prepare("SELECT * FROM video_speed_dating_rounds WHERE event_id = ? ORDER BY round_number").bind(eventId).all<Record<string, unknown>>()).results || [];
  }

  return json({
    event: { ...event, tags: JSON.parse(event.tags_json as string) },
    participant,
    rounds
  });
}

// ---------------------------------------------------------------------------
// Group Matching
// ---------------------------------------------------------------------------

export async function handleCreateGroupMatch(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as {
    name?: string;
    type: 'double_date' | 'group_date' | 'friend_group' | 'activity_group';
    memberUids: string[];
    plannedActivity?: string;
    plannedLocation?: string;
    plannedAt?: string;
    budgetPerPersonCents?: number;
  };

  const { name, type, memberUids, plannedActivity, plannedLocation, plannedAt, budgetPerPersonCents } = body;

  if (!memberUids.length || memberUids.length < 1 || memberUids.length > 7) return err("2-8 members required (including yourself)", 400);
  if (memberUids.includes(auth.uid)) return err("Don't include yourself in memberUids", 400);

  // Verify all members exist and are matches with initiator
  for (const uid of memberUids) {
    const match = await getDB().prepare("SELECT id FROM matches WHERE users LIKE ? AND users LIKE ?").bind(`%${auth.uid}%`, `%${uid}%`).first<{ id: string }>();
    if (!match) return err(`Not matched with ${uid}`, 400);
  }

  // Create group chat match
  const allUids = [auth.uid, ...memberUids].sort();
  const matchId = allUids.join('_');
  const stamp = nowIso();

  await getDB().batch([
    getDB().prepare("INSERT OR IGNORE INTO matches(id, users, created_at, unread_by, hidden_by) VALUES(?,?,?,'[]','[]')").bind(matchId, JSON.stringify(allUids), stamp),
    ...allUids.map(uid => getDB().prepare("INSERT OR IGNORE INTO match_participants(uid, match_id) VALUES(?,?)").bind(uid, matchId))
  ]);

  const id = crypto.randomUUID();
  const createdAt = nowIso();

  await getDB().prepare(`
    INSERT INTO group_matches (id, name, type, initiator_uid, member_uids_json, status, planned_activity, planned_location, planned_at, budget_per_person_cents, group_chat_match_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'inviting', ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, name || null, type, auth.uid, JSON.stringify(memberUids), plannedActivity || null, plannedLocation || null, plannedAt || null, budgetPerPersonCents || null, matchId, createdAt, createdAt).run();

  // Send invitations
  for (const uid of memberUids) {
    const inviteId = crypto.randomUUID();
    await getDB().prepare(`
      INSERT INTO group_match_invitations (id, group_match_id, inviter_uid, invitee_uid, role, status, invited_at, expires_at)
      VALUES (?, ?, ?, ?, 'member', 'pending', ?, ?)
    `).bind(inviteId, id, auth.uid, uid, createdAt, new Date(Date.now() + 7 * 86400000).toISOString()).run();
  }

  return json({ groupMatch: { id, name, type, matchId, status: 'inviting', createdAt } });
}

export async function handleGetGroupMatches(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const status = c.req.query("status");

  let sql = `
    SELECT gm.*, p.full_name as initiator_name
    FROM group_matches gm
    JOIN profiles p ON p.uid = gm.initiator_uid
    WHERE gm.initiator_uid = ? OR gm.member_uids_json LIKE ?
  `;
  const params = [auth.uid, `%${auth.uid}%`];

  if (status) { sql += " AND gm.status = ?"; params.push(status); }

  sql += " ORDER BY gm.created_at DESC";

  const groupMatches = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ groupMatches: (groupMatches.results || []).map(gm => ({
    ...gm,
    memberUids: JSON.parse(gm.member_uids_json as string)
  })) });
}

export async function handleRespondToGroupInvitation(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const invitationId = c.req.param("invitationId");
  const body = await c.req.json().catch(() => ({})) as { accept: boolean };
  const { accept } = body;

  const invitation = await getDB().prepare("SELECT * FROM group_match_invitations WHERE id = ? AND invitee_uid = ? AND status = 'pending'").bind(invitationId, auth.uid).first<Record<string, unknown>>();
  if (!invitation) return err("Invitation not found or already responded", 404);

  const newStatus = accept ? 'accepted' : 'declined';
  const respondedAt = nowIso();

  await getDB().prepare("UPDATE group_match_invitations SET status = ?, responded_at = ? WHERE id = ?").bind(newStatus, respondedAt, invitationId).run();

  if (accept) {
    // Update group match status if all accepted
    const groupMatch = await getDB().prepare("SELECT * FROM group_matches WHERE id = ?").bind(invitation.group_match_id).first<Record<string, unknown>>();
    if (groupMatch) {
      const pending = await getDB().prepare("SELECT COUNT(*) as cnt FROM group_match_invitations WHERE group_match_id = ? AND status = 'pending'").bind(groupMatch.id).first<{ cnt: number }>();
      if ((pending?.cnt || 0) === 0) {
        await getDB().prepare("UPDATE group_matches SET status = 'confirmed', updated_at = ? WHERE id = ?").bind(respondedAt, groupMatch.id).run();
      }
    }
  }

  return json({ ok: true, status: newStatus });
}

// ---------------------------------------------------------------------------
// Advanced Match Preferences
// ---------------------------------------------------------------------------

export async function handleGetMatchPreferences(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const prefs = await getDB().prepare("SELECT * FROM advanced_match_preferences WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>();

  if (!prefs) {
    return json({ preferences: getDefaultMatchPreferences() });
  }

  return json({
    preferences: {
      ...prefs,
      preferredBigFive: JSON.parse(prefs.preferred_big_five_json as string),
      preferredMbtiTypes: JSON.parse(prefs.preferred_mbti_types_json as string),
      preferredAttachmentStyles: JSON.parse(prefs.preferred_attachment_styles_json as string),
      preferredLoveLanguages: JSON.parse(prefs.preferred_love_languages_json as string),
      requiredValues: JSON.parse(prefs.required_values_json as string),
      preferredValues: JSON.parse(prefs.preferred_values_json as string),
      dealBreakerValues: JSON.parse(prefs.deal_breaker_values_json as string),
      relationshipGoals: JSON.parse(prefs.relationship_goals_json as string),
      learnedPreferences: JSON.parse(prefs.learned_preferences_json as string),
      genders: JSON.parse(prefs.genders_json as string)
    }
  });
}

export async function handleUpdateMatchPreferences(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const updatedAt = nowIso();

  const updates: string[] = [];
  const params: unknown[] = [];

  const allowedFields = [
    'preferred_big_five_json', 'preferred_mbti_types_json', 'preferred_attachment_styles_json',
    'preferred_love_languages_json', 'required_values_json', 'preferred_values_json',
    'deal_breaker_values_json', 'lifestyle_compatibility_weight', 'relationship_goals_json',
    'relationship_timeline', 'min_question_match_percentage', 'max_enemy_percentage',
    'require_verified', 'require_photo_count', 'min_profile_completeness',
    'response_time_preference', 'chat_initiation_preference', 'genders_json',
    'age_range_min', 'age_range_max', 'distance_max_km',
    'show_only_verified', 'show_only_premium', 'hide_incomplete_profiles',
    'auto_learn_preferences', 'learned_preferences_json'
  ];

  for (const field of allowedFields) {
    if (body[field] !== undefined) {
      updates.push(`${field} = ?`);
      params.push(typeof body[field] === 'object' ? JSON.stringify(body[field]) : body[field]);
    }
  }

  if (updates.length === 0) return err("No valid updates", 400);

  updates.push("updated_at = ?");
  params.push(updatedAt);
  params.push(auth.uid);

  await getDB().prepare(`
    INSERT INTO advanced_match_preferences (uid, ${updates.slice(0, -1).map(u => u.split(' = ')[0]).join(', ')}, updated_at)
    VALUES (?, ${updates.slice(0, -1).map(() => '?').join(', ')}, ?)
    ON CONFLICT(uid) DO UPDATE SET ${updates.join(', ')}
  `).bind(auth.uid, ...params).run();

  return json({ ok: true });
}

function getDefaultMatchPreferences(): Record<string, unknown> {
  return {
    preferred_big_five: {},
    preferred_mbti_types: [],
    preferred_attachment_styles: [],
    preferred_love_languages: [],
    required_values: [],
    preferred_values: [],
    deal_breaker_values: [],
    lifestyle_compatibility_weight: 1.0,
    relationship_goals: ['long_term'],
    relationship_timeline: 'flexible',
    min_question_match_percentage: 0,
    max_enemy_percentage: 100,
    require_verified: 0,
    require_photo_count: 1,
    min_profile_completeness: 0.5,
    response_time_preference: 'flexible',
    chat_initiation_preference: 'balanced',
    genders: ['woman', 'man', 'non_binary'],
    age_range_min: 18,
    age_range_max: 60,
    distance_max_km: 100,
    show_only_verified: 0,
    show_only_premium: 0,
    hide_incomplete_profiles: 1,
    auto_learn_preferences: 1,
    learned_preferences: {}
  };
}

// ---------------------------------------------------------------------------
// Discovery Feed Preferences
// ---------------------------------------------------------------------------

export async function handleGetDiscoveryPreferences(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const prefs = await getDB().prepare("SELECT * FROM discovery_feed_preferences WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>();

  if (!prefs) {
    return json({ preferences: getDefaultDiscoveryPreferences() });
  }

  return json({
    preferences: {
      ...prefs,
      genders: JSON.parse(prefs.genders_json as string),
      learnedPreferences: JSON.parse(prefs.learned_preferences_json as string)
    }
  });
}

export async function handleUpdateDiscoveryPreferences(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const updatedAt = nowIso();

  const updates: string[] = [];
  const params: unknown[] = [];

  const allowedFields = [
    'weight_mutual_intent', 'weight_compatibility', 'weight_recency', 'weight_distance',
    'weight_popularity', 'weight_boost', 'diversity_enabled', 'diversity_strength',
    'exploration_rate', 'age_range_min', 'age_range_max', 'distance_max_km',
    'genders_json', 'show_only_verified', 'show_only_premium', 'hide_incomplete_profiles',
    'auto_learn_preferences', 'learned_preferences_json'
  ];

  for (const field of allowedFields) {
    if (body[field] !== undefined) {
      updates.push(`${field} = ?`);
      params.push(typeof body[field] === 'object' ? JSON.stringify(body[field]) : body[field]);
    }
  }

  if (updates.length === 0) return err("No valid updates", 400);

  updates.push("updated_at = ?");
  params.push(updatedAt);
  params.push(auth.uid);

  await getDB().prepare(`
    INSERT INTO discovery_feed_preferences (uid, ${updates.slice(0, -1).map(u => u.split(' = ')[0]).join(', ')}, updated_at)
    VALUES (?, ${updates.slice(0, -1).map(() => '?').join(', ')}, ?)
    ON CONFLICT(uid) DO UPDATE SET ${updates.join(', ')}
  `).bind(auth.uid, ...params).run();

  return json({ ok: true });
}

function getDefaultDiscoveryPreferences(): Record<string, unknown> {
  return {
    weight_mutual_intent: 0.35,
    weight_compatibility: 0.25,
    weight_recency: 0.15,
    weight_distance: 0.10,
    weight_popularity: 0.05,
    weight_boost: 0.10,
    diversity_enabled: 1,
    diversity_strength: 0.3,
    exploration_rate: 0.15,
    age_range_min: 18,
    age_range_max: 60,
    distance_max_km: 100,
    genders: ['woman', 'man', 'non_binary'],
    show_only_verified: 0,
    show_only_premium: 0,
    hide_incomplete_profiles: 1,
    auto_learn_preferences: 1,
    learned_preferences: {}
  };
}

// ---------------------------------------------------------------------------
// Register Routes
// ---------------------------------------------------------------------------

export function registerAdvancedMatchingRoutes(app: any): void {
  // Personality Assessments
  app.get("/api/matching/personality-assessments", handleGetPersonalityAssessments);
  app.post("/api/matching/personality-assessments/submit", handleSubmitPersonalityAssessment);

  // Compatibility Analysis
  app.get("/api/matching/compatibility", handleGetCompatibilityAnalysis);

  // Match Questions
  app.get("/api/matching/questions", handleGetMatchQuestions);
  app.post("/api/matching/questions/answer", handleSubmitMatchAnswer);
  app.get("/api/matching/questions/score", handleGetQuestionMatchScore);

  // Video Speed Dating
  app.get("/api/matching/video-speed-dating", handleGetVideoSpeedDatingEvents);
  app.post("/api/matching/video-speed-dating/:eventId/register", handleRegisterForVideoSpeedDating);
  app.get("/api/matching/video-speed-dating/:eventId", handleGetVideoSpeedDatingEvent);

  // Group Matching
  app.post("/api/matching/group", handleCreateGroupMatch);
  app.get("/api/matching/group", handleGetGroupMatches);
  app.post("/api/matching/group/invitations/:invitationId/respond", handleRespondToGroupInvitation);

  // Preferences
  app.get("/api/matching/preferences", handleGetMatchPreferences);
  app.put("/api/matching/preferences", handleUpdateMatchPreferences);
  app.get("/api/matching/discovery-preferences", handleGetDiscoveryPreferences);
  app.put("/api/matching/discovery-preferences", handleUpdateDiscoveryPreferences);
}
