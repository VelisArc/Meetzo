/**
 * Relationship Insights & Compatibility Engine
 * 
 * Advanced relationship analytics including:
 * - Deep compatibility analysis across multiple dimensions
 * - Relationship health scoring and predictions
 * - Communication pattern analysis
 * - Attachment style detection
 * - Love language identification
 * - Conflict resolution style analysis
 * - Relationship milestone tracking
 * - Personalized relationship coaching
 * - Breakup prediction and prevention
 * - Long-term compatibility forecasting
 */

import crypto from "node:crypto";
import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables, type D1DatabaseAdapter } from "./env.js";
import { nowIso, parseDbTimestamp, safeJsonArray, safeJsonObject } from "../shared/common.js";

type AppContext = Context<{ Variables: AppVariables }>;

export interface CompatibilityDimension {
  dimension: string;
  score: number; // 0-100
  weight: number;
  userAScore: number;
  userBScore: number;
  description: string;
  insights: string[];
  recommendations: string[];
}

export interface CompatibilityAnalysis {
  matchId: string;
  userA: string;
  userB: string;
  overallScore: number;
  dimensions: CompatibilityDimension[];
  attachmentStyles: AttachmentStyleAnalysis;
  loveLanguages: LoveLanguageAnalysis;
  communicationPatterns: CommunicationPatternAnalysis;
  conflictStyles: ConflictStyleAnalysis;
  relationshipHealth: RelationshipHealthMetrics;
  predictions: RelationshipPredictions;
  milestones: RelationshipMilestone[];
  coachingTips: CoachingTip[];
  analyzedAt: string;
}

export interface AttachmentStyleAnalysis {
  userA: AttachmentProfile;
  userB: AttachmentProfile;
  compatibility: number;
  dynamic: string;
  challenges: string[];
  strengths: string[];
}

export interface AttachmentProfile {
  primary: "secure" | "anxious" | "avoidant" | "fearful";
  secondary?: "secure" | "anxious" | "avoidant" | "fearful";
  scores: Record<string, number>;
  confidence: number;
  indicators: string[];
}

export interface LoveLanguageAnalysis {
  userA: LoveLanguageProfile;
  userB: LoveLanguageProfile;
  compatibility: number;
  alignment: Record<string, number>;
  recommendations: string[];
}

export interface LoveLanguageProfile {
  primary: "words" | "acts" | "gifts" | "quality_time" | "touch";
  scores: Record<string, number>;
  confidence: number;
}

export interface CommunicationPatternAnalysis {
  userA: CommunicationProfile;
  userB: CommunicationProfile;
  compatibility: number;
  patterns: CommunicationPattern[];
  gaps: string[];
  recommendations: string[];
}

export interface CommunicationProfile {
  style: "direct" | "indirect" | "analytical" | "expressive" | "supportive";
  responseTime: "instant" | "quick" | "moderate" | "slow" | "variable";
  messageLength: "brief" | "moderate" | "detailed" | "extensive";
  emotionalExpression: "low" | "moderate" | "high";
  conflictCommunication: "avoidant" | "confrontational" | "collaborative" | "accommodating";
  listeningScore: number;
  clarityScore: number;
  empathyScore: number;
}

export interface CommunicationPattern {
  pattern: string;
  frequency: number;
  impact: "positive" | "negative" | "neutral";
  examples: string[];
}

export interface ConflictStyleAnalysis {
  userA: ConflictStyle;
  userB: ConflictStyle;
  compatibility: number;
  dynamic: string;
  resolutionEffectiveness: number;
  escalationRisk: number;
  recommendations: string[];
}

export interface ConflictStyle {
  style: "avoiding" | "accommodating" | "competing" | "collaborating" | "compromising";
  triggers: string[];
  resolutionApproach: string[];
  emotionalRegulation: "low" | "moderate" | "high";
}

export interface RelationshipHealthMetrics {
  overallHealth: number;
  trust: number;
  intimacy: number;
  communication: number;
  sharedValues: number;
  conflictResolution: number;
  independence: number;
  growth: number;
  satisfaction: number;
  commitment: number;
  trajectory: "improving" | "stable" | "declining" | "volatile";
  riskFactors: RiskFactor[];
  protectiveFactors: string[];
}

export interface RiskFactor {
  factor: string;
  severity: "low" | "medium" | "high";
  description: string;
  mitigation: string;
}

export interface RelationshipPredictions {
  shortTerm: Prediction; // 1-3 months
  mediumTerm: Prediction; // 3-12 months
  longTerm: Prediction; // 1-5 years
  marriageProbability: number;
  breakupProbability: number;
  keyMilestones: PredictedMilestone[];
  criticalPeriods: CriticalPeriod[];
}

export interface Prediction {
  outlook: "very_positive" | "positive" | "neutral" | "concerning" | "high_risk";
  confidence: number;
  keyFactors: string[];
  recommendedActions: string[];
}

export interface PredictedMilestone {
  milestone: string;
  probability: number;
  estimatedTimeframe: string;
  prerequisites: string[];
}

export interface CriticalPeriod {
  period: string;
  riskLevel: "low" | "medium" | "high";
  triggers: string[];
  preparation: string[];
}

export interface RelationshipMilestone {
  id: string;
  type: "first_message" | "first_date" | "exclusive" | "meet_friends" | "meet_family" | "move_in" | "engagement" | "marriage" | "anniversary" | "custom";
  title: string;
  description: string;
  achievedAt?: string;
  targetDate?: string;
  status: "pending" | "achieved" | "missed" | "celebrated";
  significance: number;
  notes?: string;
}

export interface CoachingTip {
  id: string;
  category: "communication" | "intimacy" | "conflict" | "growth" | "trust" | "balance" | "appreciation" | "planning";
  priority: "high" | "medium" | "low";
  title: string;
  description: string;
  actionItems: string[];
  basedOn: string;
  expiresAt?: string;
}

/**
 * Main compatibility analysis engine
 */
export async function analyzeCompatibility(
  userA: string,
  userB: string,
  db: D1DatabaseAdapter,
  matchId?: string
): Promise<CompatibilityAnalysis> {
  // Get profiles and stats
  const [profileA, profileB, statsA, statsB, messages, matchData] = await Promise.all([
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(userA).first<Record<string, unknown>>(),
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(userB).first<Record<string, unknown>>(),
    db.prepare("SELECT * FROM profile_stats WHERE uid = ?").bind(userA).first<Record<string, unknown>>(),
    db.prepare("SELECT * FROM profile_stats WHERE uid = ?").bind(userB).first<Record<string, unknown>>(),
    db.prepare(`
      SELECT sender_uid, content, timestamp, type AS message_type
      FROM messages
      WHERE match_id = ? OR (sender_uid = ? AND EXISTS (
        SELECT 1 FROM matches m2 
        WHERE m2.id = messages.match_id 
        AND (m2.users LIKE '%' || ? || '%' AND m2.users LIKE '%' || ? || '%')
      ))
      ORDER BY timestamp ASC
      LIMIT 500
    `).bind(matchId || `${[userA, userB].sort().join("_")}`, userA, userA, userB).all<Record<string, unknown>>(),
    matchId ? db.prepare("SELECT * FROM matches WHERE id = ?").bind(matchId).first<Record<string, unknown>>() : null,
  ]);

  if (!profileA || !profileB) {
    throw new Error("One or both profiles not found");
  }

  const matchIdFinal = matchId || `${[userA, userB].sort().join("_")}`;
  const messagesList = messages.results || [];

  // Analyze each dimension
  const dimensions = await analyzeCompatibilityDimensions(profileA, profileB, statsA, statsB, messagesList);
  
  // Analyze attachment styles
  const attachmentStyles = analyzeAttachmentStyles(profileA, profileB, statsA, statsB, messagesList);
  
  // Analyze love languages
  const loveLanguages = analyzeLoveLanguages(profileA, profileB, statsA, statsB, messagesList);
  
  // Analyze communication patterns
  const communicationPatterns = analyzeCommunicationPatterns(profileA, profileB, messagesList);
  
  // Analyze conflict styles
  const conflictStyles = analyzeConflictStyles(profileA, profileB, messagesList);
  
  // Calculate relationship health
  const relationshipHealth = calculateRelationshipHealth(
    dimensions, attachmentStyles, loveLanguages, communicationPatterns, conflictStyles, messagesList
  );
  
  // Generate predictions
  const predictions = generatePredictions(relationshipHealth, dimensions, matchData, messagesList, conflictStyles.escalationRisk);
  
  // Get milestones
  const milestones = await getRelationshipMilestones(matchIdFinal, db);
  
  // Generate coaching tips
  const coachingTips = generateCoachingTips(dimensions, attachmentStyles, loveLanguages, communicationPatterns, conflictStyles, relationshipHealth);

  // Calculate overall score
  const overallScore = calculateOverallCompatibility(dimensions);

  return {
    matchId: matchIdFinal,
    userA,
    userB,
    overallScore,
    dimensions,
    attachmentStyles,
    loveLanguages,
    communicationPatterns,
    conflictStyles,
    relationshipHealth,
    predictions,
    milestones,
    coachingTips,
    analyzedAt: nowIso(),
  };
}

async function analyzeCompatibilityDimensions(
  profileA: Record<string, unknown>,
  profileB: Record<string, unknown>,
  statsA: Record<string, unknown> | null,
  statsB: Record<string, unknown> | null,
  messages: Record<string, unknown>[]
): Promise<CompatibilityDimension[]> {
  const dimensions: CompatibilityDimension[] = [];

  // 1. Values & Life Goals Alignment
  dimensions.push(analyzeValuesAlignment(profileA, profileB));

  // 2. Lifestyle Compatibility
  dimensions.push(analyzeLifestyleCompatibility(profileA, profileB));

  // 3. Communication Compatibility
  dimensions.push(analyzeCommunicationCompatibility(profileA, profileB, statsA, statsB, messages));

  // 4. Emotional Compatibility
  dimensions.push(analyzeEmotionalCompatibility(profileA, profileB, messages));

  // 5. Intellectual Compatibility
  dimensions.push(analyzeIntellectualCompatibility(profileA, profileB, messages));

  // 6. Physical/Attraction Compatibility
  dimensions.push(analyzePhysicalCompatibility(profileA, profileB, messages));

  // 7. Social Compatibility
  dimensions.push(analyzeSocialCompatibility(profileA, profileB, statsA, statsB));

  // 8. Financial Compatibility
  dimensions.push(analyzeFinancialCompatibility(profileA, profileB));

  // 9. Family & Children Alignment
  dimensions.push(analyzeFamilyAlignment(profileA, profileB));

  // 10. Growth & Development Compatibility
  dimensions.push(analyzeGrowthCompatibility(profileA, profileB, statsA, statsB, messages));

  return dimensions;
}

function analyzeValuesAlignment(profileA: Record<string, unknown>, profileB: Record<string, unknown>): CompatibilityDimension {
  const valuesFields = ["religion", "politics", "ethnicity", "zodiac"];
  let matches = 0;
  let total = 0;
  const insights: string[] = [];

  for (const field of valuesFields) {
    const valA = String(profileA[field] || "").toLowerCase();
    const valB = String(profileB[field] || "").toLowerCase();
    if (valA && valB) {
      total++;
      if (valA === valB) {
        matches++;
        insights.push(`Shared ${field}: ${valA}`);
      } else {
        insights.push(`Different ${field}: ${valA} vs ${valB}`);
      }
    }
  }

  // Check interests overlap
  const interestsA = new Set(safeJsonArray(profileA.interests).map(i => i.toLowerCase()));
  const interestsB = new Set(safeJsonArray(profileB.interests).map(i => i.toLowerCase()));
  const sharedInterests = [...interestsA].filter(i => interestsB.has(i));
  insights.push(`${sharedInterests.length} shared interests: ${sharedInterests.slice(0, 5).join(", ")}`);

  const score = total > 0 ? Math.round((matches / total) * 100) : 50;
  const interestBonus = Math.min(20, sharedInterests.length * 3);
  
  return {
    dimension: "values_alignment",
    score: Math.min(100, score + interestBonus),
    weight: 0.2,
    userAScore: 0,
    userBScore: 0,
    description: "Core values, beliefs, and life philosophy alignment",
    insights,
    recommendations: matches / Math.max(1, total) < 0.5 
      ? ["Discuss core values early", "Identify non-negotiables", "Explore compromise areas"]
      : ["Celebrate shared values", "Deepen alignment through shared activities"],
  };
}

function analyzeLifestyleCompatibility(profileA: Record<string, unknown>, profileB: Record<string, unknown>): CompatibilityDimension {
  const lifestyleFields = ["smoking", "drinking", "exercise", "diet", "chronotype", "kids"];
  let matches = 0;
  let total = 0;
  const insights: string[] = [];

  for (const field of lifestyleFields) {
    const valA = String(profileA[field] || "").toLowerCase();
    const valB = String(profileB[field] || "").toLowerCase();
    if (valA && valB) {
      total++;
      if (valA === valB) {
        matches++;
        insights.push(`Aligned ${field}: ${valA}`);
      } else {
        insights.push(`Different ${field}: ${valA} vs ${valB}`);
      }
    }
  }

  // Sleep schedule compatibility
  const chronoA = String(profileA.chronotype || "").toLowerCase();
  const chronoB = String(profileB.chronotype || "").toLowerCase();
  if (chronoA && chronoB) {
    const chronoCompat = getChronotypeCompatibility(chronoA, chronoB);
    insights.push(`Sleep schedule compatibility: ${chronoCompat}%`);
    matches += chronoCompat / 100;
    total += 1;
  }

  const score = total > 0 ? Math.round((matches / total) * 100) : 60;
  
  return {
    dimension: "lifestyle_compatibility",
    score,
    weight: 0.15,
    userAScore: 0,
    userBScore: 0,
    description: "Daily habits, routines, and lifestyle choices alignment",
    insights,
    recommendations: score < 60
      ? ["Discuss lifestyle differences openly", "Find compromise routines", "Respect each other's habits"]
      : ["Enjoy shared lifestyle", "Support each other's wellness goals"],
  };
}

function getChronotypeCompatibility(a: string, b: string): number {
  const chronotypes = ["early_morning", "morning", "neutral", "evening", "night_owl"];
  const idxA = chronotypes.indexOf(a);
  const idxB = chronotypes.indexOf(b);
  if (idxA === -1 || idxB === -1) return 70;
  const diff = Math.abs(idxA - idxB);
  return Math.max(0, 100 - diff * 20);
}

function analyzeCommunicationCompatibility(
  profileA: Record<string, unknown>,
  profileB: Record<string, unknown>,
  statsA: Record<string, unknown> | null,
  statsB: Record<string, unknown> | null,
  messages: Record<string, unknown>[]
): CompatibilityDimension {
  const insights: string[] = [];
  
  // Response rate comparison
  const rrA = Number(statsA?.response_rate_percent || 50);
  const rrB = Number(statsB?.response_rate_percent || 50);
  const rrDiff = Math.abs(rrA - rrB);
  insights.push(`Response rates: ${rrA}% vs ${rrB}% (diff: ${rrDiff}%)`);

  // Message length analysis
  const messagesA = messages.filter(m => m.sender_uid === profileA.uid);
  const messagesB = messages.filter(m => m.sender_uid === profileB.uid);
  const avgLenA = messagesA.length > 0 
    ? messagesA.reduce((sum, m) => sum + String(m.content || "").length, 0) / messagesA.length 
    : 0;
  const avgLenB = messagesB.length > 0 
    ? messagesB.reduce((sum, m) => sum + String(m.content || "").length, 0) / messagesB.length 
    : 0;
  insights.push(`Avg message length: ${Math.round(avgLenA)} vs ${Math.round(avgLenB)} chars`);

  // Initiation balance
  const initiatedA = messagesA.length;
  const initiatedB = messagesB.length;
  const totalMsgs = initiatedA + initiatedB;
  const balance = totalMsgs > 0 ? Math.min(initiatedA, initiatedB) / Math.max(initiatedA, initiatedB) : 0.5;
  insights.push(`Conversation initiation balance: ${Math.round(balance * 100)}%`);

  // Emotional expression
  const emotionalWords = ["feel", "love", "happy", "sad", "excited", "worried", "anxious", "grateful", "appreciate", "miss"];
  const emotionalA = messagesA.filter(m => emotionalWords.some(w => String(m.content || "").toLowerCase().includes(w))).length;
  const emotionalB = messagesB.filter(m => emotionalWords.some(w => String(m.content || "").toLowerCase().includes(w))).length;
  insights.push(`Emotional expression: ${emotionalA}/${initiatedA} vs ${emotionalB}/${initiatedB} messages`);

  // Score based on balance and engagement
  let score = 50;
  score += Math.max(0, 30 - rrDiff * 0.3); // Response rate similarity
  score += balance * 20; // Initiation balance
  score += Math.min(10, (emotionalA + emotionalB) / Math.max(1, totalMsgs) * 100); // Emotional openness

  return {
    dimension: "communication_compatibility",
    score: Math.round(Math.min(100, Math.max(0, score))),
    weight: 0.15,
    userAScore: rrA,
    userBScore: rrB,
    description: "Communication styles, responsiveness, and emotional expression alignment",
    insights,
    recommendations: score < 60
      ? ["Practice active listening", "Set communication expectations", "Schedule regular check-ins"]
      : ["Maintain open communication", "Continue sharing feelings", "Support each other's communication style"],
  };
}

function analyzeEmotionalCompatibility(
  profileA: Record<string, unknown>,
  profileB: Record<string, unknown>,
  messages: Record<string, unknown>[]
): CompatibilityDimension {
  const insights: string[] = [];
  
  // Empathy indicators
  const empathyWords = ["understand", "support", "here for you", "listen", "care", "sorry", "proud", "happy for you"];
  const messagesA = messages.filter(m => m.sender_uid === profileA.uid);
  const messagesB = messages.filter(m => m.sender_uid === profileB.uid);
  
  const empathyA = messagesA.filter(m => empathyWords.some(w => String(m.content || "").toLowerCase().includes(w))).length;
  const empathyB = messagesB.filter(m => empathyWords.some(w => String(m.content || "").toLowerCase().includes(w))).length;
  
  insights.push(`Empathetic responses: ${empathyA} vs ${empathyB}`);

  // Vulnerability sharing
  const vulnerableWords = ["afraid", "scared", "worried", "insecure", "doubt", "struggle", "hard", "difficult", "overwhelmed"];
  const vulnerableA = messagesA.filter(m => vulnerableWords.some(w => String(m.content || "").toLowerCase().includes(w))).length;
  const vulnerableB = messagesB.filter(m => vulnerableWords.some(w => String(m.content || "").toLowerCase().includes(w))).length;
  
  insights.push(`Vulnerability sharing: ${vulnerableA} vs ${vulnerableB}`);

  // Supportiveness
  const supportiveA = messagesA.filter(m => /(how can i help|what can i do|let me know|here if you need|thinking of you)/i.test(String(m.content || ""))).length;
  const supportiveB = messagesB.filter(m => /(how can i help|what can i do|let me know|here if you need|thinking of you)/i.test(String(m.content || ""))).length;
  
  insights.push(`Supportive offers: ${supportiveA} vs ${supportiveB}`);

  // Score
  const totalA = messagesA.length;
  const totalB = messagesB.length;
  const empathyScore = totalA > 0 && totalB > 0 
    ? ((empathyA / totalA + empathyB / totalB) / 2) * 100 
    : 50;
  const vulnerabilityScore = totalA > 0 && totalB > 0
    ? ((vulnerableA / totalA + vulnerableB / totalB) / 2) * 100 * 2 // Weighted higher
    : 50;
  const supportScore = totalA > 0 && totalB > 0
    ? ((supportiveA / totalA + supportiveB / totalB) / 2) * 100 * 1.5
    : 50;

  const score = Math.round((empathyScore + vulnerabilityScore + supportScore) / 3);

  return {
    dimension: "emotional_compatibility",
    score: Math.min(100, Math.max(0, score)),
    weight: 0.15,
    userAScore: 0,
    userBScore: 0,
    description: "Emotional understanding, vulnerability, and mutual support capacity",
    insights,
    recommendations: score < 60
      ? ["Practice emotional check-ins", "Share feelings more openly", "Validate each other's emotions"]
      : ["Deepen emotional intimacy", "Continue being vulnerable", "Celebrate emotional connection"],
  };
}

function analyzeIntellectualCompatibility(
  profileA: Record<string, unknown>,
  profileB: Record<string, unknown>,
  messages: Record<string, unknown>[]
): CompatibilityDimension {
  const insights: string[] = [];
  
  // Education alignment
  const eduA = String(profileA.education || "").toLowerCase();
  const eduB = String(profileB.education || "").toLowerCase();
  if (eduA && eduB) {
    insights.push(`Education: ${eduA} vs ${eduB}`);
  }

  // Occupation alignment
  const occA = String(profileA.occupation || "").toLowerCase();
  const occB = String(profileB.occupation || "").toLowerCase();
  if (occA && occB) {
    insights.push(`Occupation: ${occA} vs ${occB}`);
  }

  // Intellectual curiosity in messages
  const curiousWords = ["why", "how", "think", "wonder", "curious", "learn", "discover", "explore", "question", "perspective"];
  const messagesA = messages.filter(m => m.sender_uid === profileA.uid);
  const messagesB = messages.filter(m => m.sender_uid === profileB.uid);
  
  const curiousA = messagesA.filter(m => curiousWords.some(w => String(m.content || "").toLowerCase().includes(w))).length;
  const curiousB = messagesB.filter(m => curiousWords.some(w => String(m.content || "").toLowerCase().includes(w))).length;
  
  insights.push(`Intellectual curiosity: ${curiousA} vs ${curiousB} messages`);

  // Deep conversation topics
  const deepTopics = ["philosophy", "psychology", "science", "future", "meaning", "purpose", "values", "dreams", "goals", "universe"];
  const deepA = messagesA.filter(m => deepTopics.some(w => String(m.content || "").toLowerCase().includes(w))).length;
  const deepB = messagesB.filter(m => deepTopics.some(w => String(m.content || "").toLowerCase().includes(w))).length;
  
  insights.push(`Deep topic discussions: ${deepA} vs ${deepB}`);

  // Score
  let score = 50;
  if (eduA && eduB) score += eduA === eduB ? 15 : 5;
  if (occA && occB) score += occA === occB ? 10 : 3;
  score += Math.min(20, (curiousA + curiousB) / Math.max(1, messagesA.length + messagesB.length) * 200);
  score += Math.min(15, (deepA + deepB) / Math.max(1, messagesA.length + messagesB.length) * 300);

  return {
    dimension: "intellectual_compatibility",
    score: Math.round(Math.min(100, Math.max(0, score))),
    weight: 0.1,
    userAScore: 0,
    userBScore: 0,
    description: "Intellectual curiosity, conversation depth, and mental stimulation alignment",
    insights,
    recommendations: score < 60
      ? ["Explore new topics together", "Ask thoughtful questions", "Share learning experiences"]
      : ["Continue deep conversations", "Challenge each other intellectually", "Learn together"],
  };
}

function analyzePhysicalCompatibility(
  profileA: Record<string, unknown>,
  profileB: Record<string, unknown>,
  messages: Record<string, unknown>[]
): CompatibilityDimension {
  const insights: string[] = [];
  
  // Height preference
  const heightA = Number(profileA.height || 0);
  const heightB = Number(profileB.height || 0);
  const prefMinA = Number(profileA.height_min || 0);
  const prefMaxA = Number(profileA.height_max || 0);
  const prefMinB = Number(profileB.height_min || 0);
  const prefMaxB = Number(profileB.height_max || 0);
  
  if (heightA && heightB) {
    insights.push(`Heights: ${heightA}cm vs ${heightB}cm`);
  }
  
  let heightCompat = 100;
  if (prefMinA && heightB < prefMinA) heightCompat -= 20;
  if (prefMaxA && heightB > prefMaxA) heightCompat -= 20;
  if (prefMinB && heightA < prefMinB) heightCompat -= 20;
  if (prefMaxB && heightA > prefMaxB) heightCompat -= 20;
  
  insights.push(`Height preference compatibility: ${Math.max(0, heightCompat)}%`);

  // Verified photos (attraction signal)
  const verifiedA = profileA.verified_photo === true || profileA.verified_photo === 1;
  const verifiedB = profileB.verified_photo === true || profileB.verified_photo === 1;
  insights.push(`Verified photos: ${verifiedA ? "Yes" : "No"} vs ${verifiedB ? "Yes" : "No"}`);

  // Physical affection in messages
  const affectionWords = ["hug", "kiss", "cuddle", "touch", "hold", "close", "warm", "beautiful", "handsome", "attractive", "sexy"];
  const messagesA = messages.filter(m => m.sender_uid === profileA.uid);
  const messagesB = messages.filter(m => m.sender_uid === profileB.uid);
  
  const affectionA = messagesA.filter(m => affectionWords.some(w => String(m.content || "").toLowerCase().includes(w))).length;
  const affectionB = messagesB.filter(m => affectionWords.some(w => String(m.content || "").toLowerCase().includes(w))).length;
  
  insights.push(`Physical affection expressions: ${affectionA} vs ${affectionB}`);

  // Score
  let score = Math.max(0, heightCompat);
  score += (verifiedA && verifiedB) ? 10 : 0;
  score += Math.min(20, (affectionA + affectionB) / Math.max(1, messagesA.length + messagesB.length) * 400);

  return {
    dimension: "physical_compatibility",
    score: Math.round(Math.min(100, Math.max(0, score))),
    weight: 0.1,
    userAScore: 0,
    userBScore: 0,
    description: "Physical attraction, affection expression, and intimacy alignment",
    insights,
    recommendations: score < 60
      ? ["Communicate physical needs", "Respect boundaries", "Build intimacy gradually"]
      : ["Enjoy physical connection", "Express affection openly", "Maintain intimacy"],
  };
}

function analyzeSocialCompatibility(
  profileA: Record<string, unknown>,
  profileB: Record<string, unknown>,
  statsA: Record<string, unknown> | null,
  statsB: Record<string, unknown> | null
): CompatibilityDimension {
  const insights: string[] = [];
  
  // Social activity levels
  const circlesA = Number(statsA?.circles_joined || 0);
  const circlesB = Number(statsB?.circles_joined || 0);
  const eventsA = Number(statsA?.events_attended || 0);
  const eventsB = Number(statsB?.events_attended || 0);
  
  insights.push(`Community involvement: ${circlesA} circles, ${eventsA} events vs ${circlesB} circles, ${eventsB} events`);

  // Friend/family orientation
  const kidsA = String(profileA.kids || "").toLowerCase();
  const kidsB = String(profileB.kids || "").toLowerCase();
  if (kidsA && kidsB) {
    insights.push(`Kids preference: ${kidsA} vs ${kidsB}`);
  }

  // Social energy (extroversion proxy)
  const socialWords = ["party", "friends", "social", "outgoing", "meetup", "gathering", "event", "group", "community"];
  // Would need message analysis for this

  // Score based on social alignment
  let score = 60;
  const socialDiff = Math.abs(circlesA - circlesB) + Math.abs(eventsA - eventsB);
  score -= Math.min(20, socialDiff * 2);
  if (kidsA && kidsB && kidsA === kidsB) score += 15;

  return {
    dimension: "social_compatibility",
    score: Math.round(Math.min(100, Math.max(0, score))),
    weight: 0.05,
    userAScore: 0,
    userBScore: 0,
    description: "Social preferences, community involvement, and family orientation alignment",
    insights,
    recommendations: score < 60
      ? ["Discuss social needs", "Find balance between together/apart time", "Respect different social energies"]
      : ["Enjoy shared social life", "Support each other's communities", "Build joint social circle"],
  };
}

function analyzeFinancialCompatibility(
  profileA: Record<string, unknown>,
  profileB: Record<string, unknown>
): CompatibilityDimension {
  const insights: string[] = [];
  
  // Occupation as proxy for financial situation
  const occA = String(profileA.occupation || "").toLowerCase();
  const occB = String(profileB.occupation || "").toLowerCase();
  if (occA && occB) {
    insights.push(`Careers: ${occA} vs ${occB}`);
  }

  // Premium status as financial commitment signal
  const premiumA = profileA.premium_status === "active";
  const premiumB = profileB.premium_status === "active";
  insights.push(`Premium subscribers: ${premiumA ? "Yes" : "No"} vs ${premiumB ? "Yes" : "No"}`);

  // Financial values would need explicit discussion
  // Placeholder for future financial compatibility questionnaire

  let score = 50; // Neutral default - financial compatibility needs explicit discussion
  if (premiumA && premiumB) score += 10; // Both investing in dating
  if (occA && occB && occA !== occB) score += 5; // Different careers can complement

  return {
    dimension: "financial_compatibility",
    score: Math.round(Math.min(100, Math.max(0, score))),
    weight: 0.05,
    userAScore: 0,
    userBScore: 0,
    description: "Financial values, habits, and goals alignment (requires explicit discussion)",
    insights,
    recommendations: [
      "Have open financial conversations early",
      "Discuss money values and goals",
      "Plan shared expenses transparently",
    ],
  };
}

function analyzeFamilyAlignment(
  profileA: Record<string, unknown>,
  profileB: Record<string, unknown>
): CompatibilityDimension {
  const insights: string[] = [];
  
  // Kids preference
  const kidsA = String(profileA.kids || "").toLowerCase();
  const kidsB = String(profileB.kids || "").toLowerCase();
  if (kidsA && kidsB) {
    const match = kidsA === kidsB;
    insights.push(`Kids alignment: ${match ? "Aligned" : "Different"} (${kidsA} vs ${kidsB})`);
  }

  // Age range (family planning timeline)
  const ageA = Number(profileA.age || 0);
  const ageB = Number(profileB.age || 0);
  if (ageA && ageB) {
    const ageDiff = Math.abs(ageA - ageB);
    insights.push(`Age difference: ${ageDiff} years`);
  }

  // Family values (religion, ethnicity as proxies)
  const religionA = String(profileA.religion || "").toLowerCase();
  const religionB = String(profileB.religion || "").toLowerCase();
  if (religionA && religionB) {
    insights.push(`Religion: ${religionA} vs ${religionB}`);
  }

  let score = 50;
  if (kidsA && kidsB) {
    score += kidsA === kidsB ? 30 : -10;
  }
  if (ageA && ageB) {
    const ageDiff = Math.abs(ageA - ageB);
    if (ageDiff < 5) score += 10;
    else if (ageDiff > 15) score -= 10;
  }
  if (religionA && religionB && religionA === religionB) score += 10;

  return {
    dimension: "family_alignment",
    score: Math.round(Math.min(100, Math.max(0, score))),
    weight: 0.1,
    userAScore: 0,
    userBScore: 0,
    description: "Family planning, children, and family values alignment",
    insights,
    recommendations: score < 60
      ? ["Discuss family timeline openly", "Explore each other's family visions", "Consider counseling for major differences"]
      : ["Align on family planning", "Discuss parenting values", "Build shared family vision"],
  };
}

function analyzeGrowthCompatibility(
  profileA: Record<string, unknown>,
  profileB: Record<string, unknown>,
  statsA: Record<string, unknown> | null,
  statsB: Record<string, unknown> | null,
  messages: Record<string, unknown>[]
): CompatibilityDimension {
  const insights: string[] = [];
  
  // Personal growth indicators
  const growthWords = ["goal", "improve", "learn", "grow", "develop", "progress", "better", "challenge", "aspire", "dream"];
  const messagesA = messages.filter(m => m.sender_uid === profileA.uid);
  const messagesB = messages.filter(m => m.sender_uid === profileB.uid);
  
  const growthA = messagesA.filter(m => growthWords.some(w => String(m.content || "").toLowerCase().includes(w))).length;
  const growthB = messagesB.filter(m => growthWords.some(w => String(m.content || "").toLowerCase().includes(w))).length;
  
  insights.push(`Growth mindset expressions: ${growthA} vs ${growthB}`);

  // Account age (maturity proxy)
  const createdA = profileA.created_at ? Date.parse(String(profileA.created_at)) : 0;
  const createdB = profileB.created_at ? Date.parse(String(profileB.created_at)) : 0;
  if (createdA && createdB) {
    const ageDiffDays = Math.abs(createdA - createdB) / (1000 * 60 * 60 * 24);
    insights.push(`Account age difference: ${Math.round(ageDiffDays)} days`);
  }

  // Engagement with self-improvement features
  // Would need access to wellness, coaching, etc.

  let score = 50;
  score += Math.min(20, (growthA + growthB) / Math.max(1, messagesA.length + messagesB.length) * 400);
  if (createdA && createdB) {
    const ageDiffDays = Math.abs(createdA - createdB) / (1000 * 60 * 60 * 24);
    if (ageDiffDays < 365) score += 5; // Similar platform tenure
  }

  return {
    dimension: "growth_compatibility",
    score: Math.round(Math.min(100, Math.max(0, score))),
    weight: 0.05,
    userAScore: 0,
    userBScore: 0,
    description: "Personal growth orientation, ambition, and development alignment",
    insights,
    recommendations: score < 60
      ? ["Share personal goals", "Support each other's growth", "Try new experiences together"]
      : ["Celebrate growth together", "Set joint goals", "Be accountability partners"],
  };
}

function analyzeAttachmentStyles(
  profileA: Record<string, unknown>,
  profileB: Record<string, unknown>,
  statsA: Record<string, unknown> | null,
  statsB: Record<string, unknown> | null,
  messages: Record<string, unknown>[]
): AttachmentStyleAnalysis {
  const profileA_attach = detectAttachmentStyle(profileA, statsA, messages.filter(m => m.sender_uid === profileA.uid));
  const profileB_attach = detectAttachmentStyle(profileB, statsB, messages.filter(m => m.sender_uid === profileB.uid));

  // Compatibility matrix
  const compatibilityMatrix: Record<string, Record<string, number>> = {
    secure: { secure: 95, anxious: 75, avoidant: 70, fearful: 60 },
    anxious: { secure: 75, anxious: 50, avoidant: 30, fearful: 40 },
    avoidant: { secure: 70, anxious: 30, avoidant: 45, fearful: 35 },
    fearful: { secure: 60, anxious: 40, avoidant: 35, fearful: 40 },
  };

  const compatibility = compatibilityMatrix[profileA_attach.primary]?.[profileB_attach.primary] || 50;

  // Dynamic description
  const dynamic = getAttachmentDynamic(profileA_attach.primary, profileB_attach.primary);
  
  // Challenges and strengths
  const challenges = getAttachmentChallenges(profileA_attach.primary, profileB_attach.primary);
  const strengths = getAttachmentStrengths(profileA_attach.primary, profileB_attach.primary);

  return {
    userA: profileA_attach,
    userB: profileB_attach,
    compatibility,
    dynamic,
    challenges,
    strengths,
  };
}

function detectAttachmentStyle(
  profile: Record<string, unknown>,
  stats: Record<string, unknown> | null,
  messages: Record<string, unknown>[]
): AttachmentProfile {
  // Simplified attachment style detection based on behavior patterns
  let anxiousScore = 0;
  let avoidantScore = 0;
  let secureScore = 0;
  const indicators: string[] = [];

  // Response patterns
  const responseRate = Number(stats?.response_rate_percent || 50);
  if (responseRate > 80) {
    anxiousScore += 20;
    indicators.push("High response rate (possible anxiety)");
  } else if (responseRate < 30) {
    avoidantScore += 20;
    indicators.push("Low response rate (possible avoidance)");
  } else {
    secureScore += 15;
  }

  // Message initiation
  const totalMessages = messages.length;
  const initiated = messages.filter(m => m.sender_uid === profile.uid).length;
  const initiationRate = totalMessages > 0 ? initiated / totalMessages : 0.5;
  
  if (initiationRate > 0.7) {
    anxiousScore += 15;
    indicators.push("High conversation initiation");
  } else if (initiationRate < 0.3) {
    avoidantScore += 15;
    indicators.push("Low conversation initiation");
  } else {
    secureScore += 10;
  }

  // Emotional expression
  const emotionalWords = ["feel", "love", "miss", "worry", "anxious", "scared", "need", "want"];
  const emotionalMsgs = messages.filter(m => emotionalWords.some(w => String(m.content || "").toLowerCase().includes(w))).length;
  const emotionalRate = totalMessages > 0 ? emotionalMsgs / totalMessages : 0;
  
  if (emotionalRate > 0.3) {
    anxiousScore += 15;
    indicators.push("High emotional expression");
  } else if (emotionalRate < 0.1) {
    avoidantScore += 10;
    indicators.push("Low emotional expression");
  } else {
    secureScore += 10;
  }

  // Reassurance seeking
  const reassuranceWords = ["okay", "sure", "really", "promise", "mean it", "sure about"];
  const reassuranceMsgs = messages.filter(m => reassuranceWords.some(w => String(m.content || "").toLowerCase().includes(w))).length;
  if (reassuranceMsgs > 3) {
    anxiousScore += 20;
    indicators.push("Seeks reassurance frequently");
  }

  // Independence indicators
  const independenceWords = ["busy", "work", "space", "alone", "independent", "own thing", "me time"];
  const independenceMsgs = messages.filter(m => independenceWords.some(w => String(m.content || "").toLowerCase().includes(w))).length;
  if (independenceMsgs > 3) {
    avoidantScore += 15;
    indicators.push("Values independence/space");
  } else {
    secureScore += 5;
  }

  // Secure base behaviors
  const supportiveWords = ["support", "proud", "happy for", "congrats", "great job", "well done"];
  const supportiveMsgs = messages.filter(m => supportiveWords.some(w => String(m.content || "").toLowerCase().includes(w))).length;
  if (supportiveMsgs > 2) {
    secureScore += 15;
    indicators.push("Provides secure base support");
  }

  // Determine primary style
  const scores = { anxious: anxiousScore, avoidant: avoidantScore, secure: secureScore, fearful: 0 };
  // Fearful is high anxious + high avoidant
  if (anxiousScore > 25 && avoidantScore > 25) {
    scores.fearful = Math.min(anxiousScore, avoidantScore);
  }

  const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const primary = sorted[0][0] as AttachmentProfile["primary"];
  const secondary = sorted[1][1] > sorted[0][1] * 0.7 ? sorted[1][0] as AttachmentProfile["secondary"] : undefined;

  const total = anxiousScore + avoidantScore + secureScore + scores.fearful;
  const confidence = total > 0 ? Math.min(100, Math.round((sorted[0][1] / total) * 100)) : 50;

  return {
    primary,
    secondary,
    scores: {
      anxious: Math.round((anxiousScore / Math.max(1, total)) * 100),
      avoidant: Math.round((avoidantScore / Math.max(1, total)) * 100),
      secure: Math.round((secureScore / Math.max(1, total)) * 100),
      fearful: Math.round((scores.fearful / Math.max(1, total)) * 100),
    },
    confidence,
    indicators,
  };
}

function getAttachmentDynamic(a: string, b: string): string {
  const dynamics: Record<string, Record<string, string>> = {
    secure: {
      secure: "Mutually secure - stable, trusting relationship with healthy independence",
      anxious: "Secure-anxious - secure partner provides stability, anxious partner learns security",
      avoidant: "Secure-avoidant - secure partner respects space, avoidant partner learns intimacy",
      fearful: "Secure-fearful - secure partner offers safety, fearful partner gradually opens up",
    },
    anxious: {
      secure: "Anxious-secure - anxious partner receives reassurance, secure partner practices patience",
      anxious: "Anxious-anxious - mutual reassurance seeking, potential for escalation cycles",
      avoidant: "Anxious-avoidant (protest polka) - pursuit-distance cycle, high conflict risk",
      fearful: "Anxious-fearful - both seek reassurance but fear rejection, complex dynamic",
    },
    avoidant: {
      secure: "Avoidant-secure - avoidant partner gets space, secure partner maintains connection",
      anxious: "Avoidant-anxious (protest polka) - distance-pursuit cycle, high conflict risk",
      avoidant: "Avoidant-avoidant - mutual distance, risk of emotional disconnection",
      fearful: "Avoidant-fearful - both avoid intimacy differently, potential for misunderstanding",
    },
    fearful: {
      secure: "Fearful-secure - fearful partner finds safety, secure partner provides consistency",
      anxious: "Fearful-anxious - both fear abandonment but express differently",
      avoidant: "Fearful-avoidant - both avoid but for different reasons (fear vs preference)",
      fearful: "Fearful-fearful - mutual fear of intimacy and abandonment, high volatility",
    },
  };
  return dynamics[a]?.[b] || "Unique attachment dynamic requiring conscious navigation";
}

function getAttachmentChallenges(a: string, b: string): string[] {
  const challenges: Record<string, Record<string, string[]>> = {
    anxious: {
      avoidant: ["Pursuit-distance cycle", "Anxious partner feels abandoned", "Avoidant partner feels smothered", "Escalating conflict patterns"],
      anxious: ["Mutual reassurance seeking", "Emotional escalation", "Difficulty self-soothing", "Codependency risk"],
      fearful: ["Conflicting needs for closeness/distance", "Triggering each other's fears", "Trust building challenges"],
    },
    avoidant: {
      avoidant: ["Emotional distance", "Difficulty deepening intimacy", "Conflict avoidance", "Parallel lives risk"],
      fearful: ["Mixed signals", "Trust issues", "Intimacy avoidance", "Communication gaps"],
    },
    secure: {
      anxious: ["Secure partner may feel drained", "Anxious partner may not develop self-regulation"],
      avoidant: ["Secure partner may feel rejected", "Avoidant partner may not stretch comfort zone"],
      fearful: ["Secure partner may struggle with unpredictability", "Fearful partner may test the relationship"],
    },
  };
  return challenges[a]?.[b] || challenges[b]?.[a] || ["Navigate different attachment needs"];
}

function getAttachmentStrengths(a: string, b: string): string[] {
  const strengths: Record<string, Record<string, string[]>> = {
    secure: {
      secure: ["Mutual trust", "Healthy communication", "Balanced independence", "Effective conflict resolution"],
      anxious: ["Secure partner models healthy attachment", "Anxious partner can earn security", "Clear communication patterns"],
      avoidant: ["Secure partner respects boundaries", "Avoidant partner experiences safe intimacy", "Gradual trust building"],
      fearful: ["Secure partner provides consistent safety", "Fearful partner can heal", "Patient trust development"],
    },
    anxious: {
      avoidant: ["High emotional intensity", "Deep capacity for connection", "Motivation to work on relationship"],
    },
  };
  return strengths[a]?.[b] || strengths[b]?.[a] || ["Opportunity for growth and learning"];
}

function analyzeLoveLanguages(
  profileA: Record<string, unknown>,
  profileB: Record<string, unknown>,
  statsA: Record<string, unknown> | null,
  statsB: Record<string, unknown> | null,
  messages: Record<string, unknown>[]
): LoveLanguageAnalysis {
  const profileA_ll = detectLoveLanguage(profileA, messages.filter(m => m.sender_uid === profileA.uid));
  const profileB_ll = detectLoveLanguage(profileB, messages.filter(m => m.sender_uid === profileB.uid));

  // Calculate alignment
  const languages = ["words", "acts", "gifts", "quality_time", "touch"];
  const alignment: Record<string, number> = {};
  for (const lang of languages) {
    alignment[lang] = Math.min(100, profileA_ll.scores[lang] + profileB_ll.scores[lang]);
  }

  // Overall compatibility
  let compatibility = 0;
  for (const lang of languages) {
    // High compatibility when both value same language OR when they complement
    const diff = Math.abs(profileA_ll.scores[lang] - profileB_ll.scores[lang]);
    compatibility += 100 - diff;
  }
  compatibility = Math.round(compatibility / languages.length);

  // Recommendations
  const recommendations = generateLoveLanguageRecommendations(profileA_ll, profileB_ll);

  return {
    userA: profileA_ll,
    userB: profileB_ll,
    compatibility,
    alignment,
    recommendations,
  };
}

function detectLoveLanguage(profile: Record<string, unknown>, messages: Record<string, unknown>[]): LoveLanguageProfile {
  const scores = { words: 0, acts: 0, gifts: 0, quality_time: 0, touch: 0 };
  const indicators: Record<string, string[]> = { words: [], acts: [], gifts: [], quality_time: [], touch: [] };

  // Analyze messages for love language expressions
  for (const msg of messages) {
    const content = String(msg.content || "").toLowerCase();
    
    // Words of affirmation
    if (/(love you|proud of|amazing|great job|beautiful|wonderful|appreciate|thank you|grateful|affirm|encourage|support|believe in)/i.test(content)) {
      scores.words += 2;
      indicators.words.push(content.slice(0, 50));
    }
    
    // Acts of service
    if (/(help you|do for you|take care of|fix|cook|clean|run errand|pick up|drop off|make your life easier)/i.test(content)) {
      scores.acts += 2;
      indicators.acts.push(content.slice(0, 50));
    }
    
    // Receiving gifts
    if (/(gift|present|bought|surprise|thought of you|saw this|reminded me|small thing|token)/i.test(content)) {
      scores.gifts += 2;
      indicators.gifts.push(content.slice(0, 50));
    }
    
    // Quality time
    if (/(spend time|hang out|together|date|weekend|evening|morning|call|video chat|face time|focus on us|just us)/i.test(content)) {
      scores.quality_time += 2;
      indicators.quality_time.push(content.slice(0, 50));
    }
    
    // Physical touch
    if (/(hug|kiss|cuddle|hold|touch|close|near|warm|embrace|snuggle|hand|arm around)/i.test(content)) {
      scores.touch += 2;
      indicators.touch.push(content.slice(0, 50));
    }
  }

  // Profile-based signals
  const occupation = typeof profile.occupation === "string" ? profile.occupation.toLowerCase() : "";
  if (occupation.includes("care") || occupation.includes("service")) {
    scores.acts += 5;
  }
  if (safeJsonArray(profile.interests).some((i: string) => ["cooking", "baking", "diy", "fixing", "helping"].includes(i.toLowerCase()))) {
    scores.acts += 5;
  }
  if (safeJsonArray(profile.interests).some((i: string) => ["shopping", "gifts", "surprises", "crafts"].includes(i.toLowerCase()))) {
    scores.gifts += 5;
  }
  if (safeJsonArray(profile.interests).some((i: string) => ["travel", "dates", "adventures", "experiences"].includes(i.toLowerCase()))) {
    scores.quality_time += 5;
  }
  if (safeJsonArray(profile.interests).some((i: string) => ["dance", "massage", "fitness", "yoga", "touch"].includes(i.toLowerCase()))) {
    scores.touch += 5;
  }

  // Normalize to percentages
  const total = Object.values(scores).reduce((a, b) => a + b, 0) || 1;
  for (const key of Object.keys(scores)) {
    scores[key as keyof typeof scores] = Math.round((scores[key as keyof typeof scores] / total) * 100);
  }

  // Determine primary
  const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const primary = sorted[0][0] as LoveLanguageProfile["primary"];
  const confidence = Math.min(100, sorted[0][1] * 2); // Rough confidence

  return {
    primary,
    scores,
    confidence,
  };
}

function generateLoveLanguageRecommendations(a: LoveLanguageProfile, b: LoveLanguageProfile): string[] {
  const recommendations: string[] = [];
  
  // If primary languages differ, suggest learning each other's
  if (a.primary !== b.primary) {
    recommendations.push(`Learn to express love in ${b.primary} language (their primary)`);
    recommendations.push(`Teach them your ${a.primary} language needs`);
  }
  
  // Check for neglected languages
  const languages = ["words", "acts", "gifts", "quality_time", "touch"] as const;
  for (const lang of languages) {
    if (a.scores[lang] < 10 && b.scores[lang] < 10) {
      recommendations.push(`Consider incorporating ${lang.replace("_", " ")} into your relationship`);
    }
  }
  
  // High alignment languages
  for (const lang of languages) {
    if (a.scores[lang] > 30 && b.scores[lang] > 30) {
      recommendations.push(`Double down on ${lang.replace("_", " ")} - you both value it!`);
    }
  }
  
  return recommendations;
}

function analyzeCommunicationPatterns(
  profileA: Record<string, unknown>,
  profileB: Record<string, unknown>,
  messages: Record<string, unknown>[]
): CommunicationPatternAnalysis {
  const messagesA = messages.filter(m => m.sender_uid === profileA.uid);
  const messagesB = messages.filter(m => m.sender_uid === profileB.uid);

  const profileA_comm = analyzeCommunicationProfile(messagesA, profileA);
  const profileB_comm = analyzeCommunicationProfile(messagesB, profileB);

  // Compatibility
  let compatibility = 50;
  
  // Style complementarity
  const styleCompat = getStyleCompatibility(profileA_comm.style, profileB_comm.style);
  compatibility += styleCompat;
  
  // Response time alignment
  const rtDiff = Math.abs(responseTimeToNumber(profileA_comm.responseTime) - responseTimeToNumber(profileB_comm.responseTime));
  compatibility += Math.max(0, 20 - rtDiff * 5);
  
  // Message length alignment
  const mlDiff = Math.abs(messageLengthToNumber(profileA_comm.messageLength) - messageLengthToNumber(profileB_comm.messageLength));
  compatibility += Math.max(0, 15 - mlDiff * 3);

  // Patterns
  const patterns = detectCommunicationPatterns(messagesA, messagesB);
  
  // Gaps
  const gaps = identifyCommunicationGaps(profileA_comm, profileB_comm, patterns);
  
  // Recommendations
  const recommendations = generateCommunicationRecommendations(profileA_comm, profileB_comm, gaps);

  return {
    userA: profileA_comm,
    userB: profileB_comm,
    compatibility: Math.round(Math.min(100, Math.max(0, compatibility))),
    patterns,
    gaps,
    recommendations,
  };
}

function analyzeCommunicationProfile(messages: Record<string, unknown>[], profile: Record<string, unknown>): CommunicationProfile {
  if (messages.length === 0) {
    return {
      style: "supportive",
      responseTime: "moderate",
      messageLength: "moderate",
      emotionalExpression: "moderate",
      conflictCommunication: "collaborative",
      listeningScore: 50,
      clarityScore: 50,
      empathyScore: 50,
    };
  }

  // Style detection
  let style: CommunicationProfile["style"] = "supportive";
  const directWords = ["think", "believe", "know", "fact", "clearly", "directly", "honestly", "straight"];
  const indirectWords = ["maybe", "perhaps", "might", "could", "wonder", "feel like", "seems"];
  const analyticalWords = ["analyze", "reason", "logic", "because", "therefore", "thus", "since", "data"];
  const expressiveWords = ["feel", "love", "hate", "amazing", "terrible", "wonderful", "awful", "incredible"];
  const supportiveWords = ["support", "understand", "here for", "listen", "care", "help", "sorry", "proud"];

  const content = messages.map(m => String(m.content || "").toLowerCase()).join(" ");
  
  const scores = {
    direct: countWords(content, directWords),
    indirect: countWords(content, indirectWords),
    analytical: countWords(content, analyticalWords),
    expressive: countWords(content, expressiveWords),
    supportive: countWords(content, supportiveWords),
  };

  const maxStyle = Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0];
  style = maxStyle as CommunicationProfile["style"];

  // Response time
  let responseTime: CommunicationProfile["responseTime"] = "moderate";
  if (messages.length > 1) {
    const intervals: number[] = [];
    for (let i = 1; i < messages.length; i++) {
      const prev = Date.parse(String(messages[i-1].timestamp));
      const curr = Date.parse(String(messages[i].timestamp));
      if (Number.isFinite(prev) && Number.isFinite(curr)) {
        intervals.push((curr - prev) / (1000 * 60)); // minutes
      }
    }
    const avgInterval = intervals.length > 0 ? intervals.reduce((a, b) => a + b, 0) / intervals.length : 60;
    if (avgInterval < 5) responseTime = "instant";
    else if (avgInterval < 30) responseTime = "quick";
    else if (avgInterval < 120) responseTime = "moderate";
    else if (avgInterval < 1440) responseTime = "slow";
    else responseTime = "variable";
  }

  // Message length
  const avgLength = messages.reduce((sum, m) => sum + String(m.content || "").length, 0) / messages.length;
  let messageLength: CommunicationProfile["messageLength"] = "moderate";
  if (avgLength < 30) messageLength = "brief";
  else if (avgLength < 100) messageLength = "moderate";
  else if (avgLength < 300) messageLength = "detailed";
  else messageLength = "extensive";

  // Emotional expression
  const emotionalWords = ["feel", "love", "happy", "sad", "excited", "worried", "anxious", "grateful", "appreciate", "miss", "scared", "afraid"];
  const emotionalCount = messages.filter(m => emotionalWords.some(w => String(m.content || "").toLowerCase().includes(w))).length;
  const emotionalRate = emotionalCount / messages.length;
  let emotionalExpression: CommunicationProfile["emotionalExpression"] = "moderate";
  if (emotionalRate < 0.1) emotionalExpression = "low";
  else if (emotionalRate > 0.3) emotionalExpression = "high";

  // Conflict communication
  const conflictWords = ["disagree", "wrong", "but", "however", "actually", "no", "stop", "enough", "always", "never"];
  const conflictCount = messages.filter(m => conflictWords.some(w => String(m.content || "").includes(w))).length;
  const conflictRate = conflictCount / messages.length;
  let conflictCommunication: CommunicationProfile["conflictCommunication"] = "collaborative";
  if (conflictRate > 0.2) conflictCommunication = "confrontational";
  else if (conflictRate < 0.05) conflictCommunication = "avoidant";
  // Would need more sophisticated analysis for accommodating

  // Listening score (questions asked / responses)
  const questionCount = messages.filter(m => String(m.content || "").includes("?")).length;
  const listeningScore = Math.min(100, (questionCount / Math.max(1, messages.length)) * 200);

  // Clarity score (based on message structure)
  const clarityScore = Math.min(100, 50 + (messages.filter(m => String(m.content || "").length > 20).length / messages.length) * 50);

  // Empathy score
  const empathyWords = ["understand", "feel", "sorry", "support", "care", "here for", "listen"];
  const empathyCount = messages.filter(m => empathyWords.some(w => String(m.content || "").toLowerCase().includes(w))).length;
  const empathyScore = Math.min(100, (empathyCount / Math.max(1, messages.length)) * 200);

  return {
    style,
    responseTime,
    messageLength,
    emotionalExpression,
    conflictCommunication,
    listeningScore: Math.round(listeningScore),
    clarityScore: Math.round(clarityScore),
    empathyScore: Math.round(empathyScore),
  };
}

function countWords(text: string, words: string[]): number {
  return words.reduce((count, word) => count + (text.split(word).length - 1), 0);
}

function responseTimeToNumber(rt: string): number {
  const map = { instant: 1, quick: 2, moderate: 3, slow: 4, variable: 3 };
  return map[rt as keyof typeof map] || 3;
}

function messageLengthToNumber(ml: string): number {
  const map = { brief: 1, moderate: 2, detailed: 3, extensive: 4 };
  return map[ml as keyof typeof map] || 2;
}

function getStyleCompatibility(a: string, b: string): number {
  const matrix: Record<string, Record<string, number>> = {
    direct: { direct: 80, indirect: 60, analytical: 85, expressive: 70, supportive: 75 },
    indirect: { direct: 60, indirect: 70, analytical: 65, expressive: 75, supportive: 80 },
    analytical: { direct: 85, indirect: 65, analytical: 90, expressive: 60, supportive: 70 },
    expressive: { direct: 70, indirect: 75, analytical: 60, expressive: 85, supportive: 90 },
    supportive: { direct: 75, indirect: 80, analytical: 70, expressive: 90, supportive: 95 },
  };
  return matrix[a]?.[b] || 50;
}

function detectCommunicationPatterns(messagesA: Record<string, unknown>[], messagesB: Record<string, unknown>[]): CommunicationPattern[] {
  const patterns: CommunicationPattern[] = [];
  const allMessages = [...messagesA, ...messagesB].sort((a, b) => 
    Date.parse(String(a.timestamp)) - Date.parse(String(b.timestamp))
  );

  // Question-answer pattern
  let qaCount = 0;
  for (let i = 1; i < allMessages.length; i++) {
    if (String(allMessages[i-1].content || "").includes("?") && !String(allMessages[i].content || "").includes("?")) {
      qaCount++;
    }
  }
  if (qaCount > 3) {
    patterns.push({
      pattern: "Question-answer dialogue",
      frequency: qaCount,
      impact: "positive",
      examples: ["Good conversational flow", "Active listening"],
    });
  }

  // Mirroring pattern
  // Simplified - would need NLP for real detection

  // Turn-taking balance
  const turnsA = messagesA.length;
  const turnsB = messagesB.length;
  const balance = turnsA + turnsB > 0 ? Math.min(turnsA, turnsB) / Math.max(turnsA, turnsB) : 0;
  patterns.push({
    pattern: "Turn-taking balance",
    frequency: Math.round(balance * 100),
    impact: balance > 0.4 ? "positive" : "negative",
    examples: balance > 0.4 ? ["Balanced conversation"] : ["One-sided conversation"],
  });

  return patterns;
}

function identifyCommunicationGaps(
  a: CommunicationProfile,
  b: CommunicationProfile,
  patterns: CommunicationPattern[]
): string[] {
  const gaps: string[] = [];
  
  if (a.style === "direct" && b.style === "indirect") {
    gaps.push("Direct vs indirect communication styles may cause misunderstandings");
  }
  if (a.emotionalExpression === "high" && b.emotionalExpression === "low") {
    gaps.push("Emotional expression mismatch - one shares more than the other");
  }
  if (a.conflictCommunication === "confrontational" && b.conflictCommunication === "avoidant") {
    gaps.push("Conflict style clash - pursuit/avoidance pattern risk");
  }
  if (a.listeningScore < 40 || b.listeningScore < 40) {
    gaps.push("Low active listening - few questions asked");
  }
  if (a.empathyScore < 40 || b.empathyScore < 40) {
    gaps.push("Low empathy expression in messages");
  }
  
  return gaps;
}

function generateCommunicationRecommendations(
  a: CommunicationProfile,
  b: CommunicationProfile,
  gaps: string[]
): string[] {
  const recommendations: string[] = [];
  
  for (const gap of gaps) {
    if (gap.includes("Direct vs indirect")) {
      recommendations.push("Practice translating: direct partner softens, indirect partner clarifies");
    }
    if (gap.includes("Emotional expression")) {
      recommendations.push("Schedule emotional check-ins; low-expression partner shares one feeling daily");
    }
    if (gap.includes("Conflict style")) {
      recommendations.push("Establish conflict rules: timeout signals, return agreements, no pursuit during space");
    }
    if (gap.includes("listening")) {
      recommendations.push("Practice 'two questions before responding' rule");
    }
    if (gap.includes("empathy")) {
      recommendations.push("Use validation phrases: 'That makes sense because...', 'I can see why you'd feel...'");
    }
  }
  
  // General recommendations
  recommendations.push("Weekly 15-min communication check-in");
  recommendations.push("Use 'I feel' statements instead of 'You always/never'");
  
  return recommendations;
}

function analyzeConflictStyles(
  profileA: Record<string, unknown>,
  profileB: Record<string, unknown>,
  messages: Record<string, unknown>[]
): ConflictStyleAnalysis {
  const messagesA = messages.filter(m => m.sender_uid === profileA.uid);
  const messagesB = messages.filter(m => m.sender_uid === profileB.uid);

  const styleA = detectConflictStyle(messagesA);
  const styleB = detectConflictStyle(messagesB);

  // Compatibility
  const compatibility = getConflictStyleCompatibility(styleA.style, styleB.style);
  
  // Dynamic
  const dynamic = getConflictDynamic(styleA.style, styleB.style);
  
  // Resolution effectiveness
  const resolutionEffectiveness = calculateResolutionEffectiveness(styleA, styleB, messages);
  
  // Escalation risk
  const escalationRisk = calculateEscalationRisk(styleA, styleB);
  
  // Recommendations
  const recommendations = generateConflictRecommendations(styleA, styleB, escalationRisk);

  return {
    userA: styleA,
    userB: styleB,
    compatibility,
    dynamic,
    resolutionEffectiveness,
    escalationRisk,
    recommendations,
  };
}

function detectConflictStyle(messages: Record<string, unknown>[]): ConflictStyle {
  if (messages.length === 0) {
    return {
      style: "compromising",
      triggers: [],
      resolutionApproach: [],
      emotionalRegulation: "moderate",
    };
  }

  const content = messages.map(m => String(m.content || "").toLowerCase()).join(" ");
  
  // Avoiding indicators
  const avoidWords = ["fine", "whatever", "don't care", "not important", "drop it", "leave it", "never mind", "okay then"];
  const avoidCount = avoidWords.reduce((sum, w) => sum + (content.split(w).length - 1), 0);
  
  // Accommodating indicators
  const accommodateWords = ["you're right", "sorry", "my fault", "i apologize", "you decide", "whatever you want", "up to you"];
  const accommodateCount = accommodateWords.reduce((sum, w) => sum + (content.split(w).length - 1), 0);
  
  // Competing indicators
  const competeWords = ["i'm right", "you're wrong", "no", "never", "always", "must", "have to", "demand", "insist"];
  const competeCount = competeWords.reduce((sum, w) => sum + (content.split(w).length - 1), 0);
  
  // Collaborating indicators
  const collabWords = ["let's", "together", "both", "we can", "solution", "compromise", "middle ground", "understand", "perspective"];
  const collabCount = collabWords.reduce((sum, w) => sum + (content.split(w).length - 1), 0);
  
  // Compromising indicators
  const compromiseWords = ["meet halfway", "give and take", "fair", "trade", "if you... then i", "deal"];
  const compromiseCount = compromiseWords.reduce((sum, w) => sum + (content.split(w).length - 1), 0);

  const scores = {
    avoiding: avoidCount,
    accommodating: accommodateCount,
    competing: competeCount,
    collaborating: collabCount,
    compromising: compromiseCount,
  };

  const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const style = sorted[0][0] as ConflictStyle["style"];

  // Triggers
  const triggers: string[] = [];
  if (content.includes("always") || content.includes("never")) triggers.push("Absolute language (always/never)");
  if (content.includes("you") && content.includes("make me")) triggers.push("Blame attribution");
  if (content.includes("why") && content.includes("?") && content.split("?").length > 3) triggers.push("Interrogation pattern");
  if (content.includes("fine") || content.includes("whatever")) triggers.push("Dismissive responses");

  // Resolution approach
  const resolutionApproach: string[] = [];
  if (collabCount > 0) resolutionApproach.push("Seeks mutual understanding");
  if (compromiseCount > 0) resolutionApproach.push("Willing to compromise");
  if (accommodateCount > 0) resolutionApproach.push("Prioritizes harmony");
  if (competeCount > 0) resolutionApproach.push("Asserts own position");
  if (avoidCount > 0) resolutionApproach.push("Avoids confrontation");

  // Emotional regulation
  const emotionalWords = ["angry", "furious", "hate", "sick of", "done", "over it", "can't take", "fed up"];
  const emotionalCount = emotionalWords.reduce((sum, w) => sum + (content.split(w).length - 1), 0);
  let emotionalRegulation: ConflictStyle["emotionalRegulation"] = "moderate";
  if (emotionalCount === 0) emotionalRegulation = "high";
  else if (emotionalCount > 3) emotionalRegulation = "low";

  return {
    style,
    triggers,
    resolutionApproach,
    emotionalRegulation,
  };
}

function getConflictStyleCompatibility(a: string, b: string): number {
  const matrix: Record<string, Record<string, number>> = {
    avoiding: { avoiding: 40, accommodating: 50, competing: 30, collaborating: 45, compromising: 55 },
    accommodating: { avoiding: 50, accommodating: 60, competing: 40, collaborating: 70, compromising: 75 },
    competing: { avoiding: 30, accommodating: 40, competing: 20, collaborating: 50, compromising: 60 },
    collaborating: { avoiding: 45, accommodating: 70, competing: 50, collaborating: 90, compromising: 85 },
    compromising: { avoiding: 55, accommodating: 75, competing: 60, collaborating: 85, compromising: 80 },
  };
  return matrix[a]?.[b] || 50;
}

function getConflictDynamic(a: string, b: string): string {
  const dynamics: Record<string, Record<string, string>> = {
    avoiding: {
      avoiding: "Mutual avoidance - issues accumulate silently",
      accommodating: "One avoids, one yields - resentment builds",
      competing: "Avoidant withdraws, competitor pursues - escalation",
      collaborating: "Collaborator seeks engagement, avoider withdraws",
      compromising: "Compromiser initiates, avoider may engage",
    },
    accommodating: {
      competing: "Accommodator yields to competitor - imbalance",
      collaborating: "Accommodator supports collaborator's process",
      compromising: "Natural give-and-take flow",
    },
    competing: {
      competing: "Power struggle - high conflict, low resolution",
      collaborating: "Competitor challenged to collaborate",
      compromising: "Competitor may dominate compromise",
    },
    collaborating: {
      collaborating: "Ideal conflict resolution - mutual growth",
      compromising: "Strong problem-solving partnership",
    },
  };
  return dynamics[a]?.[b] || dynamics[b]?.[a] || "Unique conflict dynamic";
}

function calculateResolutionEffectiveness(a: ConflictStyle, b: ConflictStyle, messages: Record<string, unknown>[]): number {
  // Look for resolution patterns in messages
  const resolutionWords = ["resolved", "worked out", "figured out", "understand now", "agreed", "compromise", "better now", "moving on"];
  const content = messages.map(m => String(m.content || "").toLowerCase()).join(" ");
  const resolutionCount = resolutionWords.reduce((sum, w) => sum + (content.split(w).length - 1), 0);
  
  // Base on styles
  let base = 50;
  if (a.style === "collaborating" || b.style === "collaborating") base += 20;
  if (a.style === "compromising" || b.style === "compromising") base += 15;
  if (a.style === "competing" && b.style === "competing") base -= 20;
  if (a.style === "avoiding" && b.style === "avoiding") base -= 15;
  
  base += Math.min(20, resolutionCount * 5);
  
  return Math.max(0, Math.min(100, base));
}

function calculateEscalationRisk(a: ConflictStyle, b: ConflictStyle): number {
  let risk = 20; // Base
  
  // High risk combinations
  if ((a.style === "competing" && b.style === "competing") ||
      (a.style === "competing" && b.style === "avoiding") ||
      (a.style === "avoiding" && b.style === "competing")) {
    risk += 40;
  }
  
  // Emotional regulation
  if (a.emotionalRegulation === "low" || b.emotionalRegulation === "low") risk += 20;
  
  // Triggers
  risk += (a.triggers.length + b.triggers.length) * 3;
  
  return Math.min(100, risk);
}

function generateConflictRecommendations(a: ConflictStyle, b: ConflictStyle, escalationRisk: number): string[] {
  const recommendations: string[] = [];
  
  if (escalationRisk > 60) {
    recommendations.push("HIGH ESCALATION RISK: Establish formal conflict protocol immediately");
    recommendations.push("Use structured timeout: 20-min minimum, agree on return time");
    recommendations.push("Consider couples therapy for conflict pattern restructuring");
  }
  
  if (a.style === "avoiding" || b.style === "avoiding") {
    recommendations.push("Avoider: Practice 'I need time but I'll return at [specific time]'");
    recommendations.push("Partner: Respect the timeout, don't pursue during space");
  }
  
  if (a.style === "competing" || b.style === "competing") {
    recommendations.push("Competitor: Practice 'I hear you, and I also feel...' before asserting");
    recommendations.push("Use 'we' language: 'How can we solve this together?'");
  }
  
  if (a.style === "accommodating" || b.style === "accommodating") {
    recommendations.push("Accommodator: Your needs matter too - practice stating them");
    recommendations.push("Partner: Actively ask 'What do you need?' during conflict");
  }
  
  recommendations.push("Weekly 'state of us' check-in prevents accumulation");
  recommendations.push("Learn repair attempts: humor, affection, 'I'm sorry', 'You're right about...'");
  
  return recommendations;
}

function calculateRelationshipHealth(
  dimensions: CompatibilityDimension[],
  attachment: AttachmentStyleAnalysis,
  loveLanguages: LoveLanguageAnalysis,
  communication: CommunicationPatternAnalysis,
  conflict: ConflictStyleAnalysis,
  messages: Record<string, unknown>[]
): RelationshipHealthMetrics {
  // Weighted combination
  const dimensionScore = dimensions.reduce((sum, d) => sum + d.score * d.weight, 0);
  const attachmentScore = attachment.compatibility;
  const loveLanguageScore = loveLanguages.compatibility;
  const communicationScore = communication.compatibility;
  const conflictScore = conflict.compatibility;
  const resolutionScore = conflict.resolutionEffectiveness;
  
  const overallHealth = Math.round(
    dimensionScore * 0.3 +
    attachmentScore * 0.15 +
    loveLanguageScore * 0.1 +
    communicationScore * 0.15 +
    conflictScore * 0.1 +
    resolutionScore * 0.1 +
    (100 - conflict.escalationRisk) * 0.1
  );

  // Individual metrics
  const trust = Math.round(attachmentScore * 0.6 + resolutionScore * 0.4);
  const intimacy = Math.round(loveLanguageScore * 0.5 + dimensions.find(d => d.dimension === "emotional_compatibility")?.score * 0.5 || 50);
  const communicationHealth = communicationScore;
  const sharedValues = dimensions.find(d => d.dimension === "values_alignment")?.score || 50;
  const conflictResolution = conflictScore;
  const independence = 100 - Math.abs(attachment.userA.scores.avoidant - attachment.userB.scores.avoidant);
  const growth = dimensions.find(d => d.dimension === "growth_compatibility")?.score || 50;
  const satisfaction = Math.round(overallHealth * 0.9 + 10); // Slight optimism bias
  const commitment = Math.min(100, overallHealth + attachmentScore * 0.3);

  // Trajectory
  const recentMessages = messages.slice(-50);
  const positiveWords = ["love", "happy", "great", "wonderful", "amazing", "grateful", "thank", "appreciate", "miss", "excited"];
  const negativeWords = ["fight", "angry", "upset", "hurt", "disappointed", "frustrated", "annoyed", "tired", "done", "over"];
  
  let positiveCount = 0, negativeCount = 0;
  for (const msg of recentMessages) {
    const content = String(msg.content || "").toLowerCase();
    positiveCount += positiveWords.reduce((sum, w) => sum + (content.split(w).length - 1), 0);
    negativeCount += negativeWords.reduce((sum, w) => sum + (content.split(w).length - 1), 0);
  }
  
  let trajectory: RelationshipHealthMetrics["trajectory"] = "stable";
  if (positiveCount > negativeCount * 2) trajectory = "improving";
  else if (negativeCount > positiveCount * 2) trajectory = "declining";
  else if (positiveCount > 0 && negativeCount > 0) trajectory = "volatile";

  // Risk factors
  const riskFactors: RiskFactor[] = [];
  if (conflict.escalationRisk > 60) {
    riskFactors.push({
      factor: "High conflict escalation risk",
      severity: "high",
      description: "Conflict patterns suggest frequent escalation without resolution",
      mitigation: "Implement structured conflict protocol, consider professional support",
    });
  }
  if (attachment.compatibility < 50) {
    riskFactors.push({
      factor: "Attachment style mismatch",
      severity: attachment.compatibility < 30 ? "high" : "medium",
      description: "Different attachment needs may create pursuit-distance cycles",
      mitigation: "Learn each other's attachment languages, practice secure behaviors",
    });
  }
  if (communication.compatibility < 50) {
    riskFactors.push({
      factor: "Communication incompatibility",
      severity: "medium",
      description: "Different communication styles lead to misunderstandings",
      mitigation: "Practice active listening, establish communication agreements",
    });
  }
  if (dimensions.find(d => d.dimension === "values_alignment")?.score < 50) {
    riskFactors.push({
      factor: "Core values misalignment",
      severity: "high",
      description: "Fundamental differences in values and life direction",
      mitigation: "Deep conversations about non-negotiables, assess long-term viability",
    });
  }

  // Protective factors
  const protectiveFactors: string[] = [];
  if (attachment.userA.primary === "secure" || attachment.userB.primary === "secure") {
    protectiveFactors.push("At least one partner has secure attachment");
  }
  if (conflict.resolutionEffectiveness > 70) {
    protectiveFactors.push("Effective conflict resolution skills");
  }
  if (loveLanguages.compatibility > 70) {
    protectiveFactors.push("Strong love language alignment");
  }
  if (dimensions.find(d => d.dimension === "growth_compatibility")?.score > 70) {
    protectiveFactors.push("Shared growth orientation");
  }
  if (trajectory === "improving") {
    protectiveFactors.push("Positive relationship trajectory");
  }

  return {
    overallHealth: Math.max(0, Math.min(100, overallHealth)),
    trust: Math.max(0, Math.min(100, trust)),
    intimacy: Math.max(0, Math.min(100, intimacy)),
    communication: Math.max(0, Math.min(100, communicationHealth)),
    sharedValues: Math.max(0, Math.min(100, sharedValues)),
    conflictResolution: Math.max(0, Math.min(100, conflictResolution)),
    independence: Math.max(0, Math.min(100, independence)),
    growth: Math.max(0, Math.min(100, growth)),
    satisfaction: Math.max(0, Math.min(100, satisfaction)),
    commitment: Math.max(0, Math.min(100, commitment)),
    trajectory,
    riskFactors,
    protectiveFactors,
  };
}

function generatePredictions(
  health: RelationshipHealthMetrics,
  dimensions: CompatibilityDimension[],
  matchData: Record<string, unknown> | null,
  messages: Record<string, unknown>[],
  conflictEscalationRisk = 0
): RelationshipPredictions {
  const matchAgeDays = matchData?.created_at 
    ? (Date.now() - Date.parse(String(matchData.created_at))) / (1000 * 60 * 60 * 24)
    : 0;

  // Short term (1-3 months)
  const shortTerm = predictShortTerm(health, matchAgeDays);
  
  // Medium term (3-12 months)
  const mediumTerm = predictMediumTerm(health, dimensions, matchAgeDays);
  
  // Long term (1-5 years)
  const longTerm = predictLongTerm(health, dimensions);

  // Marriage probability
  const marriageProbability = calculateMarriageProbability(health, dimensions, matchAgeDays);
  
  // Breakup probability
  const breakupProbability = calculateBreakupProbability(health, dimensions, conflictEscalationRisk);

  // Key milestones
  const keyMilestones = predictMilestones(health, dimensions, matchAgeDays, marriageProbability);
  
  // Critical periods
  const criticalPeriods = identifyCriticalPeriods(health, matchAgeDays);

  return {
    shortTerm,
    mediumTerm,
    longTerm,
    marriageProbability,
    breakupProbability,
    keyMilestones,
    criticalPeriods,
  };
}

function predictShortTerm(health: RelationshipHealthMetrics, matchAgeDays: number): Prediction {
  if (health.overallHealth > 75) {
    return {
      outlook: "very_positive",
      confidence: 85,
      keyFactors: ["Strong foundation", "Good communication", "Mutual interest"],
      recommendedActions: ["Deepen emotional intimacy", "Plan meaningful dates", "Discuss future visions"],
    };
  } else if (health.overallHealth > 60) {
    return {
      outlook: "positive",
      confidence: 75,
      keyFactors: ["Growing connection", "Some alignment areas"],
      recommendedActions: ["Address communication gaps", "Explore shared values", "Build trust gradually"],
    };
  } else if (health.overallHealth > 40) {
    return {
      outlook: "neutral",
      confidence: 65,
      keyFactors: ["Mixed signals", "Areas of concern"],
      recommendedActions: ["Honest conversation about concerns", "Identify dealbreakers", "Consider counseling"],
    };
  } else {
    return {
      outlook: "concerning",
      confidence: 70,
      keyFactors: ["Significant incompatibilities", "Conflict patterns"],
      recommendedActions: ["Evaluate relationship viability", "Address core issues", "Consider professional help"],
    };
  }
}

function predictMediumTerm(health: RelationshipHealthMetrics, dimensions: CompatibilityDimension[], matchAgeDays: number): Prediction {
  const valuesScore = dimensions.find(d => d.dimension === "values_alignment")?.score || 50;
  const familyScore = dimensions.find(d => d.dimension === "family_alignment")?.score || 50;
  const financialScore = dimensions.find(d => d.dimension === "financial_compatibility")?.score || 50;
  
  const longTermScore = (valuesScore + familyScore + financialScore) / 3;
  
  if (longTermScore > 70 && health.overallHealth > 65) {
    return {
      outlook: "positive",
      confidence: 70,
      keyFactors: ["Values alignment", "Family vision compatibility", "Financial harmony"],
      recommendedActions: ["Discuss timeline for milestones", "Plan shared experiences", "Build shared rituals"],
    };
  } else if (longTermScore > 50) {
    return {
      outlook: "neutral",
      confidence: 60,
      keyFactors: ["Some alignment, some gaps", "Need deeper discussions"],
      recommendedActions: ["Schedule values conversations", "Explore compromise areas", "Set relationship check-ins"],
    };
  } else {
    return {
      outlook: "concerning",
      confidence: 65,
      keyFactors: ["Fundamental misalignments", "Long-term viability questions"],
      recommendedActions: ["Serious compatibility assessment", "Define non-negotiables", "Consider relationship counseling"],
    };
  }
}

function predictLongTerm(health: RelationshipHealthMetrics, dimensions: CompatibilityDimension[]): Prediction {
  const growthScore = dimensions.find(d => d.dimension === "growth_compatibility")?.score || 50;
  const attachmentSecure = health.trust > 70;
  const conflictHealthy = health.conflictResolution > 60;
  
  if (growthScore > 65 && attachmentSecure && conflictHealthy) {
    return {
      outlook: "very_positive",
      confidence: 60,
      keyFactors: ["Shared growth mindset", "Secure attachment foundation", "Healthy conflict resolution"],
      recommendedActions: ["Co-create life vision", "Support individual growth", "Build legacy together"],
    };
  } else if (growthScore > 50 && (attachmentSecure || conflictHealthy)) {
    return {
      outlook: "positive",
      confidence: 55,
      keyFactors: ["Growth potential", "Some secure foundations"],
      recommendedActions: ["Invest in attachment security", "Develop conflict skills", "Align on growth goals"],
    };
  } else {
    return {
      outlook: "neutral",
      confidence: 50,
      keyFactors: ["Uncertain long-term trajectory", "Requires ongoing work"],
      recommendedActions: ["Annual relationship reviews", "Continuous skill building", "Stay conscious of patterns"],
    };
  }
}

function calculateMarriageProbability(health: RelationshipHealthMetrics, dimensions: CompatibilityDimension[], matchAgeDays: number): number {
  let prob = 20; // Base
  
  prob += health.overallHealth * 0.3;
  prob += health.commitment * 0.2;
  prob += (dimensions.find(d => d.dimension === "family_alignment")?.score || 50) * 0.15;
  prob += (dimensions.find(d => d.dimension === "values_alignment")?.score || 50) * 0.15;
  prob += (dimensions.find(d => d.dimension === "financial_compatibility")?.score || 50) * 0.1;
  prob += (health.conflictResolution > 70 ? 20 : 0);
  prob += (health.trajectory === "improving" ? 10 : health.trajectory === "declining" ? -10 : 0);
  
  // Age factor
  const avgAge = 30; // Would need actual ages
  if (avgAge > 25 && avgAge < 35) prob += 10; // Prime marriage age
  if (matchAgeDays > 365) prob += 10; // Dated over a year
  
  return Math.max(0, Math.min(100, Math.round(prob)));
}

function calculateBreakupProbability(health: RelationshipHealthMetrics, dimensions: CompatibilityDimension[], escalationRisk: number): number {
  let prob = 10; // Base
  
  prob += (100 - health.overallHealth) * 0.3;
  prob += escalationRisk * 0.2;
  prob += (100 - health.trust) * 0.15;
  prob += (100 - health.conflictResolution) * 0.15;
  prob += (100 - dimensions.find(d => d.dimension === "values_alignment")?.score || 50) * 0.1;
  prob += (health.trajectory === "declining" ? 20 : health.trajectory === "volatile" ? 10 : 0);
  
  return Math.max(0, Math.min(100, Math.round(prob)));
}

function predictMilestones(health: RelationshipHealthMetrics, dimensions: CompatibilityDimension[], matchAgeDays: number, marriageProbability: number): PredictedMilestone[] {
  const milestones: PredictedMilestone[] = [];
  const baseDate = new Date();
  
  // Exclusive
  milestones.push({
    milestone: "Become exclusive",
    probability: health.overallHealth > 60 ? 80 : 40,
    estimatedTimeframe: matchAgeDays < 30 ? "1-2 months" : "Achieved or unlikely",
    prerequisites: ["Mutual interest", "Values discussion", "Trust building"],
  });
  
  // Meet friends
  milestones.push({
    milestone: "Meet friends",
    probability: health.overallHealth > 50 ? 75 : 35,
    estimatedTimeframe: "2-4 months",
    prerequisites: ["Exclusivity", "Comfort level", "Social integration"],
  });
  
  // Meet family
  milestones.push({
    milestone: "Meet family",
    probability: health.overallHealth > 65 && dimensions.find(d => d.dimension === "family_alignment")?.score > 50 ? 70 : 30,
    estimatedTimeframe: "4-8 months",
    prerequisites: ["Serious commitment", "Family alignment", "Relationship stability"],
  });
  
  // Move in together
  milestones.push({
    milestone: "Move in together",
    probability: health.overallHealth > 70 && health.commitment > 70 ? 60 : 20,
    estimatedTimeframe: "12-24 months",
    prerequisites: ["Long-term commitment", "Financial readiness", "Lifestyle compatibility", "Conflict resolution skills"],
  });
  
  // Engagement
  milestones.push({
    milestone: "Engagement",
    probability: marriageProbability > 60 ? 55 : marriageProbability > 40 ? 25 : 10,
    estimatedTimeframe: "18-36 months",
    prerequisites: ["Marriage alignment", "Family blessing", "Financial stability", "Deep trust"],
  });
  
  // Marriage
  milestones.push({
    milestone: "Marriage",
    probability: Math.round(marriageProbability * 0.8),
    estimatedTimeframe: "24-48 months",
    prerequisites: ["Engagement", "Wedding planning", "Legal/financial preparation", "Shared vision"],
  });

  return milestones;
}

function identifyCriticalPeriods(health: RelationshipHealthMetrics, matchAgeDays: number): CriticalPeriod[] {
  const periods: CriticalPeriod[] = [];
  const baseDate = new Date();
  
  // 3-month mark (honeymoon ends)
  if (matchAgeDays < 90) {
    periods.push({
      period: "3-month transition (honeymoon phase ending)",
      riskLevel: health.overallHealth > 70 ? "low" : "medium",
      triggers: ["Idealization fading", "Real conflicts emerging", "Attachment activation"],
      preparation: ["Practice realistic expectations", "Build conflict skills", "Deepen authentic connection"],
    });
  }
  
  // 6-9 month mark (commitment decisions)
  if (matchAgeDays < 270) {
    periods.push({
      period: "6-9 month commitment evaluation",
      riskLevel: health.overallHealth > 60 ? "low" : "high",
      triggers: ["Exclusivity pressure", "Future alignment questions", "Friend/family integration"],
      preparation: ["Honest future conversations", "Define relationship goals", "Assess compatibility honestly"],
    });
  }
  
  // 18-24 month mark (major life decisions)
  periods.push({
    period: "18-24 month major decisions (cohabitation, marriage)",
    riskLevel: health.overallHealth > 70 ? "low" : health.overallHealth > 50 ? "medium" : "high",
    triggers: ["Life timeline pressure", "Financial merging", "Family expectations", "Career decisions"],
    preparation: ["Financial transparency", "Values alignment verification", "Conflict resolution mastery", "Individual therapy if needed"],
  });
  
  // Annual anniversaries
  periods.push({
    period: "Annual relationship reviews",
    riskLevel: "low",
    triggers: ["Complacency risk", "Growth stagnation", "Unspoken resentments"],
    preparation: ["Schedule annual check-in", "Review goals and dreams", "Celebrate growth", "Address concerns early"],
  });

  return periods;
}

async function getRelationshipMilestones(matchId: string, db: D1DatabaseAdapter): Promise<RelationshipMilestone[]> {
  const rows = await db.prepare(`
    SELECT * FROM relationship_milestones WHERE match_id = ? ORDER BY target_date ASC
  `).bind(matchId).all<Record<string, unknown>>();
  
  return (rows.results || []).map(row => ({
    id: String(row.id),
    type: row.type as RelationshipMilestone["type"],
    title: String(row.title),
    description: String(row.description || ""),
    achievedAt: row.achieved_at as string | undefined,
    targetDate: row.target_date as string | undefined,
    status: row.status as RelationshipMilestone["status"],
    significance: Number(row.significance || 50),
    notes: row.notes as string | undefined,
  }));
}

function generateCoachingTips(
  dimensions: CompatibilityDimension[],
  attachment: AttachmentStyleAnalysis,
  loveLanguages: LoveLanguageAnalysis,
  communication: CommunicationPatternAnalysis,
  conflict: ConflictStyleAnalysis,
  health: RelationshipHealthMetrics
): CoachingTip[] {
  const tips: CoachingTip[] = [];
  let tipId = 0;
  
  // Attachment-based tips
  if (attachment.userA.primary === "anxious" || attachment.userB.primary === "anxious") {
    tips.push({
      id: `tip_${++tipId}`,
      category: "trust",
      priority: "high",
      title: "Build Secure Attachment",
      description: "Anxious attachment needs consistent reassurance and predictable responsiveness",
      actionItems: [
        "Send good morning/good night messages consistently",
        "Communicate schedule changes proactively",
        "Practice self-soothing techniques when anxious",
        "Partner: Provide reassurance before it's asked for",
      ],
      basedOn: `Attachment styles: ${attachment.userA.primary}/${attachment.userB.primary}`,
    });
  }
  
  if (attachment.userA.primary === "avoidant" || attachment.userB.primary === "avoidant") {
    tips.push({
      id: `tip_${++tipId}`,
      category: "balance",
      priority: "high",
      title: "Respect Autonomy While Building Intimacy",
      description: "Avoidant attachment needs space to regulate; pursuit creates distance",
      actionItems: [
        "Agree on 'alone time' schedules",
        "Use 'I need space but I'll return at [time]' language",
        "Partner: Don't pursue during requested space",
        "Create reunion rituals after separation",
      ],
      basedOn: `Attachment styles: ${attachment.userA.primary}/${attachment.userB.primary}`,
    });
  }
  
  // Love language tips
  if (loveLanguages.userA.primary !== loveLanguages.userB.primary) {
    tips.push({
      id: `tip_${++tipId}`,
      category: "appreciation",
      priority: "medium",
      title: "Learn Each Other's Love Languages",
      description: `You express love differently (${loveLanguages.userA.primary} vs ${loveLanguages.userB.primary})`,
      actionItems: [
        `Practice ${loveLanguages.userB.primary} expressions daily`,
        `Teach partner your ${loveLanguages.userA.primary} needs explicitly`,
        "Notice and acknowledge when partner tries your language",
        "Weekly: 'What made you feel loved this week?'",
      ],
      basedOn: `Love languages: ${loveLanguages.userA.primary}/${loveLanguages.userB.primary}`,
    });
  }
  
  // Communication tips
  if (communication.compatibility < 60) {
    tips.push({
      id: `tip_${++tipId}`,
      category: "communication",
      priority: "high",
      title: "Bridge Communication Gaps",
      description: `Communication compatibility is ${communication.compatibility}% - active work needed`,
      actionItems: [
        "Daily 10-min uninterrupted conversation",
        "Practice reflective listening: 'What I heard was...'",
        "Use 'I feel... when... because...' format",
        "Weekly communication check-in",
      ],
      basedOn: `Communication analysis: ${communication.gaps.join(", ")}`,
    });
  }
  
  // Conflict tips
  if (conflict.escalationRisk > 50) {
    tips.push({
      id: `tip_${++tipId}`,
      category: "conflict",
      priority: "high",
      title: "De-escalate Conflict Patterns",
      description: `Escalation risk is ${conflict.escalationRisk}% - implement safety protocols`,
      actionItems: [
        "Agree on timeout word/gesture (20-min minimum)",
        "Write conflict rules together (no name-calling, no threats, etc.)",
        "Practice repair attempts during conflict",
        "Post-conflict: 20-min reconciliation conversation",
      ],
      basedOn: `Conflict styles: ${conflict.userA.style}/${conflict.userB.style}, escalation risk: ${conflict.escalationRisk}%`,
    });
  }
  
  // Dimension-specific tips
  const lowDimensions = dimensions.filter(d => d.score < 50).slice(0, 3);
  for (const dim of lowDimensions) {
    tips.push({
      id: `tip_${++tipId}`,
      category: dim.dimension.includes("communication") ? "communication" : 
                dim.dimension.includes("conflict") ? "conflict" :
                dim.dimension.includes("growth") ? "growth" :
                dim.dimension.includes("values") ? "communication" : "planning",
      priority: "medium",
      title: `Improve ${dim.dimension.replace(/_/g, " ")}`,
      description: `Compatibility score: ${dim.score}% - ${dim.description}`,
      actionItems: dim.recommendations.slice(0, 3),
      basedOn: `Dimension analysis: ${dim.insights.slice(0, 2).join("; ")}`,
    });
  }
  
  // Growth tip
  if (health.growth > 60) {
    tips.push({
      id: `tip_${++tipId}`,
      category: "growth",
      priority: "low",
      title: "Co-Create Growth Journey",
      description: "You both value growth - make it a shared adventure",
      actionItems: [
        "Set quarterly individual and shared goals",
        "Monthly 'growth date' - learn something new together",
        "Be accountability partners for personal goals",
        "Celebrate growth milestones together",
      ],
      basedOn: `Growth compatibility: ${health.growth}%`,
    });
  }
  
  // Appreciation tip (always valuable)
  tips.push({
    id: `tip_${++tipId}`,
    category: "appreciation",
    priority: "low",
    title: "Daily Appreciation Practice",
    description: "Consistent appreciation is the #1 predictor of relationship longevity",
    actionItems: [
      "Daily: Share 1 specific thing you appreciated",
      "Weekly: Write a gratitude note to each other",
      "Monthly: 'State of us' celebration conversation",
      "Notice and verbalize small things daily",
    ],
    basedOn: "Relationship science: Gottman 5:1 ratio, appreciation buffers conflict",
  });

  return tips;
}

function calculateOverallCompatibility(dimensions: CompatibilityDimension[]): number {
  let weightedSum = 0;
  let totalWeight = 0;
  
  for (const dim of dimensions) {
    weightedSum += dim.score * dim.weight;
    totalWeight += dim.weight;
  }
  
  return totalWeight > 0 ? Math.round(weightedSum / totalWeight) : 50;
}

/**
 * API Handlers
 */

export async function handleGetCompatibilityAnalysis(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();
  
  const targetUid = c.req.query("target_uid");
  const matchId = c.req.query("match_id");

  if (!targetUid && !matchId) return err("Missing target_uid or match_id", 400);

  let otherUid = targetUid;
  if (!otherUid && matchId) {
    const match = await db.prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
    if (match) {
      const users = JSON.parse(match.users) as string[];
      otherUid = users.find(u => u !== uid);
    }
  }

  if (!otherUid) return err("Could not determine other user", 400);

  // Rate limit
  const rl = await checkRateLimit(db, `compatibility:${uid}`, 10, 3600_000);
  if (!rl.allowed) return err("Rate limit exceeded", 429);

  try {
    const analysis = await analyzeCompatibility(uid, otherUid, db, matchId || undefined);
    return json(analysis);
  } catch (error) {
    return err(`Analysis failed: ${error instanceof Error ? error.message : "Unknown error"}`, 500);
  }
}

export async function handleGetRelationshipHealth(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();
  
  const matchId = c.req.query("match_id");
  if (!matchId) return err("Missing match_id", 400);

  const match = await db.prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
  if (!match) return err("Match not found", 404);
  
  const users = JSON.parse(match.users) as string[];
  if (!users.includes(uid)) return err("Not part of this match", 403);
  
  const otherUid = users.find(u => u !== uid);
  if (!otherUid) return err("Invalid match", 400);

  const analysis = await analyzeCompatibility(uid, otherUid, db, matchId);
  
  // Return focused health metrics
  return json({
    matchId,
    overallHealth: analysis.relationshipHealth.overallHealth,
    metrics: {
      trust: analysis.relationshipHealth.trust,
      intimacy: analysis.relationshipHealth.intimacy,
      communication: analysis.relationshipHealth.communication,
      sharedValues: analysis.relationshipHealth.sharedValues,
      conflictResolution: analysis.relationshipHealth.conflictResolution,
      independence: analysis.relationshipHealth.independence,
      growth: analysis.relationshipHealth.growth,
      satisfaction: analysis.relationshipHealth.satisfaction,
      commitment: analysis.relationshipHealth.commitment,
    },
    trajectory: analysis.relationshipHealth.trajectory,
    riskFactors: analysis.relationshipHealth.riskFactors,
    protectiveFactors: analysis.relationshipHealth.protectiveFactors,
    predictions: {
      marriageProbability: analysis.predictions.marriageProbability,
      breakupProbability: analysis.predictions.breakupProbability,
      shortTerm: analysis.predictions.shortTerm.outlook,
      mediumTerm: analysis.predictions.mediumTerm.outlook,
      longTerm: analysis.predictions.longTerm.outlook,
    },
    keyMilestones: analysis.predictions.keyMilestones,
    criticalPeriods: analysis.predictions.criticalPeriods,
    analyzedAt: analysis.analyzedAt,
  });
}

export async function handleGetCoachingTips(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();
  
  const matchId = c.req.query("match_id");
  if (!matchId) return err("Missing match_id", 400);

  const match = await db.prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
  if (!match) return err("Match not found", 404);
  
  const users = JSON.parse(match.users) as string[];
  if (!users.includes(uid)) return err("Not part of this match", 403);
  
  const otherUid = users.find(u => u !== uid);
  if (!otherUid) return err("Invalid match", 400);

  const analysis = await analyzeCompatibility(uid, otherUid, db, matchId);
  
  return json({
    matchId,
    coachingTips: analysis.coachingTips,
    prioritySummary: {
      high: analysis.coachingTips.filter(t => t.priority === "high").length,
      medium: analysis.coachingTips.filter(t => t.priority === "medium").length,
      low: analysis.coachingTips.filter(t => t.priority === "low").length,
    },
    categorySummary: {
      communication: analysis.coachingTips.filter(t => t.category === "communication").length,
      intimacy: analysis.coachingTips.filter(t => t.category === "intimacy").length,
      conflict: analysis.coachingTips.filter(t => t.category === "conflict").length,
      growth: analysis.coachingTips.filter(t => t.category === "growth").length,
      trust: analysis.coachingTips.filter(t => t.category === "trust").length,
      balance: analysis.coachingTips.filter(t => t.category === "balance").length,
      appreciation: analysis.coachingTips.filter(t => t.category === "appreciation").length,
      planning: analysis.coachingTips.filter(t => t.category === "planning").length,
    },
  });
}

export async function handleCreateMilestone(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();
  const body = await c.req.json().catch(() => ({})) as any;

  const { matchId, type, title, description, targetDate, significance } = body;
  if (!matchId || !type || !title) return err("Missing required fields", 400);

  // Verify match membership
  const match = await db.prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
  if (!match) return err("Match not found", 404);
  
  const users = JSON.parse(match.users) as string[];
  if (!users.includes(uid)) return err("Not part of this match", 403);

  const milestoneId = crypto.randomUUID();
  const now = nowIso();

  await db.prepare(`
    INSERT INTO relationship_milestones (id, match_id, type, title, description, target_date, significance, status, created_at, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
  `).bind(milestoneId, matchId, type, title, description || "", targetDate || null, significance || 50, now, uid).run();

  return json({ ok: true, milestoneId, createdAt: now });
}

export async function handleUpdateMilestone(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();
  const milestoneId = c.req.param("id");
  const body = await c.req.json().catch(() => ({})) as any;

  const { status, achievedAt, notes } = body;
  if (!milestoneId) return err("Missing milestone ID", 400);

  // Verify ownership
  const milestone = await db.prepare(`
    SELECT rm.*, m.users 
    FROM relationship_milestones rm
    JOIN matches m ON m.id = rm.match_id
    WHERE rm.id = ?
  `).bind(milestoneId).first<Record<string, unknown>>();
  
  if (!milestone) return err("Milestone not found", 404);
  
  const users = JSON.parse(String(milestone.users)) as string[];
  if (!users.includes(uid)) return err("Not authorized", 403);

  const updates: string[] = [];
  const params: unknown[] = [];

  if (status) {
    updates.push("status = ?");
    params.push(status);
  }
  if (achievedAt) {
    updates.push("achieved_at = ?");
    params.push(achievedAt);
  } else if (status === "achieved" || status === "celebrated") {
    updates.push("achieved_at = ?");
    params.push(nowIso());
  }
  if (notes !== undefined) {
    updates.push("notes = ?");
    params.push(notes);
  }

  if (updates.length > 0) {
    params.push(milestoneId);
    await db.prepare(`UPDATE relationship_milestones SET ${updates.join(", ")} WHERE id = ?`).bind(...params).run();
  }

  return json({ ok: true });
}