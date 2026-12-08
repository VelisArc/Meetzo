// Question-based matching API client.
//
// The server owns the question bank and every rule that decides a score. This
// module only shapes the requests and the response types so the UI cannot
// invent an option, an importance level, or a compatibility number.

import { apiFetch } from "@/lib/database";

export const QUESTION_CATEGORIES = [
  "values", "lifestyle", "relationship", "personality",
  "preferences", "deal_breakers", "fun", "deep",
] as const;
export type QuestionCategory = typeof QUESTION_CATEGORIES[number];

export const IMPORTANCE_LEVELS = ["irrelevant", "little", "somewhat", "very", "mandatory"] as const;
export type Importance = typeof IMPORTANCE_LEVELS[number];

export interface QuestionOption { id: string; text: string }

export interface MyAnswer {
  answerIds: string[];
  importance: Importance;
  acceptableAnswerIds: string[];
  acceptableImportance: Importance;
  explanation: string;
  isPublic: boolean;
  answeredAt: string;
  updatedAt: string;
}

export interface MatchQuestion {
  id: string;
  key: string;
  text: string;
  category: QuestionCategory;
  type: string;
  options: QuestionOption[];
  suggestedAcceptableAnswerIds: string[];
  isPremium: boolean;
  displayOrder: number;
  myAnswer: MyAnswer | null;
}

export interface QuestionList {
  questions: MatchQuestion[];
  total: number;
  answeredCount: number;
  bankSize: number;
  error?: string;
}

export interface QuestionSummary {
  total: number;
  answered: number;
  publicAnswers: number;
  completion: number;
  categories: Array<{ category: QuestionCategory; total: number; answered: number }>;
  error?: string;
}

export interface AnswerInput {
  questionId: string;
  answerIds: string[];
  importance: Importance;
  acceptableAnswerIds: string[];
  acceptableImportance: Importance;
  explanation: string;
  isPublic: boolean;
}

export interface DimensionScore {
  compared: number;
  matchPercentage: number;
  enemyPercentage: number;
}

export interface AlignedQuestion {
  questionId: string;
  questionText: string;
  category: string;
  weight: number;
  myAnswer: string[];
  theirAnswer: string[];
}

export interface Compatibility {
  targetUid: string;
  compared: number;
  matchPercentage: number;
  enemyPercentage: number;
  dimensionScores: Record<string, DimensionScore>;
  topAligned: AlignedQuestion[];
  topConflicting: AlignedQuestion[];
  pending: string[];
  answeredByMe: number | null;
  answeredByThem: number | null;
  computedAt: string;
  expiresAt: string;
  cached: boolean;
  error?: string;
}

export interface RankedMatch {
  uid: string;
  name: string;
  photo: string | null;
  matchPercentage: number;
  enemyPercentage: number;
  compared: number;
  computedAt: string;
  cached: boolean;
}

export interface PublicAnswer {
  questionId: string;
  questionText: string;
  category: string;
  answerTexts: string[];
  importance: string;
  updatedAt: string;
}

async function read<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error || "request_failed");
  return payload;
}

export async function fetchQuestions(params: { category?: string; status?: string; limit?: number; offset?: number } = {}): Promise<QuestionList> {
  const query = new URLSearchParams();
  if (params.category) query.set("category", params.category);
  if (params.status) query.set("status", params.status);
  if (params.limit) query.set("limit", String(params.limit));
  if (params.offset) query.set("offset", String(params.offset));
  const suffix = query.toString();
  return read<QuestionList>(await apiFetch(`/api/questions${suffix ? `?${suffix}` : ""}`));
}

export async function fetchQuestionSummary(): Promise<QuestionSummary> {
  return read<QuestionSummary>(await apiFetch("/api/questions/summary"));
}

export async function saveAnswers(answers: AnswerInput[]): Promise<{ saved: number; updatedAt: string }> {
  return read(await apiFetch("/api/questions/answers", {
    method: "PUT",
    body: JSON.stringify({ answers }),
  }));
}

export async function deleteAnswer(questionId: string): Promise<{ deleted: boolean }> {
  return read(await apiFetch(`/api/questions/answers/${encodeURIComponent(questionId)}`, { method: "DELETE" }));
}

export async function fetchCompatibility(uid: string, refresh = false): Promise<Compatibility> {
  return read<Compatibility>(await apiFetch(`/api/questions/compatibility/${encodeURIComponent(uid)}${refresh ? "?refresh=1" : ""}`));
}

export interface QuestionThresholds { minMatch: number; maxEnemy: number }

export async function fetchRankedMatches(limit = 10): Promise<{ matches: RankedMatch[]; thresholds: QuestionThresholds }> {
  return read(await apiFetch(`/api/questions/matches?limit=${limit}`));
}

/** Persist the two question thresholds that filter the ranked match list. */
export async function saveQuestionThresholds(thresholds: QuestionThresholds): Promise<{ preferences: Record<string, unknown> }> {
  return read(await apiFetch("/api/matching/preferences", {
    method: "PUT",
    body: JSON.stringify({
      preferences: {
        minQuestionMatchPercentage: thresholds.minMatch,
        maxEnemyPercentage: thresholds.maxEnemy,
      },
    }),
  }));
}

export async function fetchPublicAnswers(uid: string): Promise<{ uid: string; answers: PublicAnswer[] }> {
  return read(await apiFetch(`/api/questions/public/${encodeURIComponent(uid)}`));
}
