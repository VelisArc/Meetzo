"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  AlertTriangle, Check, ChevronRight, HeartHandshake, Loader2, RefreshCw,
  Sparkles, Trash2, Users,
} from "lucide-react";
import {
  IMPORTANCE_LEVELS, QUESTION_CATEGORIES,
  deleteAnswer, fetchCompatibility, fetchPublicAnswers, fetchQuestionSummary,
  fetchQuestions, fetchRankedMatches, saveAnswers, saveQuestionThresholds,
  type AnswerInput, type Compatibility, type Importance, type MatchQuestion,
  type MyAnswer, type PublicAnswer, type QuestionSummary, type QuestionThresholds, type RankedMatch,
} from "@/lib/questions";

type Draft = {
  answerIds: string[];
  importance: Importance;
  acceptableAnswerIds: string[];
  acceptableImportance: Importance;
  explanation: string;
  isPublic: boolean;
};

const EMPTY_DRAFT: Draft = {
  answerIds: [],
  importance: "somewhat",
  acceptableAnswerIds: [],
  acceptableImportance: "somewhat",
  explanation: "",
  isPublic: true,
};

function draftFrom(answer: MyAnswer | null): Draft {
  // An empty acceptable set means "same as my answer"; the save handler fills
  // it in. Pre-selecting the bank's suggestion would silently accept answers
  // the member never chose.
  if (!answer) return { ...EMPTY_DRAFT };
  return {
    answerIds: [...answer.answerIds],
    importance: answer.importance,
    acceptableAnswerIds: [...answer.acceptableAnswerIds],
    acceptableImportance: answer.acceptableImportance,
    explanation: answer.explanation,
    isPublic: answer.isPublic,
  };
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function ScoreBar({ value, tone = "rose" }: { value: number; tone?: "rose" | "emerald" }) {
  const width = Math.max(0, Math.min(100, value));
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-black/[0.06]">
      <div
        className={`h-full rounded-full transition-all ${tone === "emerald" ? "bg-emerald-500" : "bg-rose-500"}`}
        style={{ width: `${width}%` }}
      />
    </div>
  );
}

export default function QuestionMatchHub() {
  const t = useTranslations("questions");
  const tc = useTranslations("common");

  const [tab, setTab] = useState<"answer" | "matches">("answer");
  const [category, setCategory] = useState<string>("");
  const [questions, setQuestions] = useState<MatchQuestion[]>([]);
  const [summary, setSummary] = useState<QuestionSummary | null>(null);
  const [selectedId, setSelectedId] = useState<string>("");
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  const [matches, setMatches] = useState<RankedMatch[]>([]);
  const [thresholds, setThresholds] = useState<QuestionThresholds>({ minMatch: 0, maxEnemy: 100 });
  const [thresholdDraft, setThresholdDraft] = useState<QuestionThresholds>({ minMatch: 0, maxEnemy: 100 });
  const [savingThresholds, setSavingThresholds] = useState(false);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [matchError, setMatchError] = useState("");
  const [activeMatch, setActiveMatch] = useState<RankedMatch | null>(null);
  const [compatibility, setCompatibility] = useState<Compatibility | null>(null);
  const [compatibilityLoading, setCompatibilityLoading] = useState(false);
  const [compatibilityError, setCompatibilityError] = useState("");
  const [publicAnswers, setPublicAnswers] = useState<PublicAnswer[]>([]);

  const selected = useMemo(
    () => questions.find((question) => question.id === selectedId) || null,
    [questions, selectedId],
  );

  const loadQuestions = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [list, stats] = await Promise.all([
        fetchQuestions({ category: category || undefined, limit: 100 }),
        fetchQuestionSummary(),
      ]);
      setQuestions(list.questions);
      setSummary(stats);
      setSelectedId((current) => {
        if (current && list.questions.some((question) => question.id === current)) return current;
        return list.questions[0]?.id || "";
      });
    } catch (loadError) {
      setError(messageOf(loadError, t("loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [category, t]);

  useEffect(() => { void loadQuestions(); }, [loadQuestions]);

  useEffect(() => {
    if (!selected) return;
    setDraft(draftFrom(selected.myAnswer));
    setSaved(false);
  }, [selected]);

  const toggle = (key: "answerIds" | "acceptableAnswerIds", optionId: string) => {
    setDraft((current) => {
      const values = current[key];
      const next = values.includes(optionId)
        ? values.filter((value) => value !== optionId)
        : [...values, optionId];
      return { ...current, [key]: next };
    });
    setSaved(false);
  };

  const chooseAnswer = (optionId: string) => {
    if (!selected) return;
    setDraft((current) => {
      const multiple = selected.type === "multiple_choice" || selected.type === "ranking";
      const next = multiple
        ? current.answerIds.includes(optionId)
          ? current.answerIds.filter((value) => value !== optionId)
          : [...current.answerIds, optionId]
        : [optionId];
      // By default you accept the same answer you gave. Once you have edited
      // the acceptable set, choosing an answer no longer overwrites it.
      const acceptableUntouched = current.acceptableAnswerIds.length === 0;
      return {
        ...current,
        answerIds: next,
        acceptableAnswerIds: acceptableUntouched ? next : current.acceptableAnswerIds,
      };
    });
    setSaved(false);
  };

  const save = async () => {
    if (!selected || draft.answerIds.length === 0) return;
    setSaving(true);
    setError("");
    try {
      const input: AnswerInput = {
        questionId: selected.id,
        answerIds: draft.answerIds,
        importance: draft.importance,
        acceptableAnswerIds: draft.acceptableAnswerIds.length ? draft.acceptableAnswerIds : draft.answerIds,
        acceptableImportance: draft.acceptableImportance,
        explanation: draft.explanation,
        isPublic: draft.isPublic,
      };
      await saveAnswers([input]);
      setSaved(true);
      setMatches([]);
      setCompatibility(null);
      await loadQuestions();
    } catch (saveError) {
      setError(messageOf(saveError, t("saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!selected) return;
    setSaving(true);
    setError("");
    try {
      await deleteAnswer(selected.id);
      setDraft({ ...EMPTY_DRAFT });
      setSaved(false);
      setMatches([]);
      setCompatibility(null);
      await loadQuestions();
    } catch (removeError) {
      setError(messageOf(removeError, t("saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  const loadMatches = useCallback(async () => {
    setMatchesLoading(true);
    setMatchError("");
    try {
      const payload = await fetchRankedMatches(10);
      setMatches(payload.matches);
      setThresholds(payload.thresholds);
      setThresholdDraft(payload.thresholds);
    } catch (loadError) {
      setMatchError(messageOf(loadError, t("loadFailed")));
    } finally {
      setMatchesLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (tab === "matches" && matches.length === 0) void loadMatches();
  }, [tab, matches.length, loadMatches]);

  const saveThresholds = async () => {
    setSavingThresholds(true);
    setMatchError("");
    try {
      await saveQuestionThresholds(thresholdDraft);
      await loadMatches();
    } catch (saveError) {
      setMatchError(messageOf(saveError, t("saveFailed")));
    } finally {
      setSavingThresholds(false);
    }
  };

  const openMatch = async (match: RankedMatch, refresh = false) => {
    setActiveMatch(match);
    setCompatibilityLoading(true);
    setCompatibilityError("");
    try {
      const [score, answers] = await Promise.all([
        fetchCompatibility(match.uid, refresh),
        fetchPublicAnswers(match.uid).catch(() => ({ uid: match.uid, answers: [] as PublicAnswer[] })),
      ]);
      setCompatibility(score);
      setPublicAnswers(answers.answers);
    } catch (loadError) {
      setCompatibility(null);
      setPublicAnswers([]);
      setCompatibilityError(messageOf(loadError, t("loadFailed")));
    } finally {
      setCompatibilityLoading(false);
    }
  };

  const dimensions = Object.entries(compatibility?.dimensionScores || {}).sort((a, b) => b[1].compared - a[1].compared);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6">
      <header className="mb-6">
        <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-rose-500">
          <HeartHandshake size={14} /> {t("title")}
        </div>
        <h1 className="mt-2 font-serif text-3xl text-primary sm:text-4xl">{t("title")}</h1>
        <p className="mt-2 max-w-2xl text-sm text-primary-muted">{t("intro")}</p>
        {summary && (
          <div className="mt-4 max-w-md">
            <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-primary-muted">
              <span>{t("progress", { answered: summary.answered, total: summary.total })}</span>
              <span>{summary.completion}%</span>
            </div>
            <ScoreBar value={summary.completion} />
          </div>
        )}
      </header>

      <div className="mb-5 inline-flex rounded-full bg-black/[0.04] p-1">
        {(["answer", "matches"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className={`min-h-9 rounded-full px-4 text-xs font-bold transition ${tab === value ? "bg-white text-primary shadow-sm" : "text-primary-muted"}`}
          >
            {t(`tabs.${value}`)}
          </button>
        ))}
      </div>

      {error && <p className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}

      {tab === "answer" ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <section className="rounded-2xl border border-black/[0.06] bg-white p-4">
            <div className="mb-3 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setCategory("")}
                className={`rounded-full px-3 py-1.5 text-[11px] font-semibold ${category === "" ? "bg-primary text-white" : "bg-black/[0.04] text-primary-muted"}`}
              >
                {t("category.all")}
              </button>
              {QUESTION_CATEGORIES.map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setCategory(value)}
                  className={`rounded-full px-3 py-1.5 text-[11px] font-semibold ${category === value ? "bg-primary text-white" : "bg-black/[0.04] text-primary-muted"}`}
                >
                  {t(`category.${value}`)}
                </button>
              ))}
            </div>

            {loading ? (
              <div className="flex items-center gap-2 p-6 text-sm text-primary-muted"><Loader2 size={16} className="animate-spin" /> {tc("loading")}</div>
            ) : questions.length === 0 ? (
              <p className="p-6 text-sm text-primary-muted">{t("noQuestions")}</p>
            ) : (
              <ul className="max-h-[32rem] space-y-1 overflow-y-auto pr-1">
                {questions.map((question) => (
                  <li key={question.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(question.id)}
                      className={`flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left transition ${selectedId === question.id ? "bg-rose-50" : "hover:bg-black/[0.03]"}`}
                    >
                      <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border ${question.myAnswer ? "border-emerald-500 bg-emerald-500 text-white" : "border-black/15 text-transparent"}`}>
                        <Check size={12} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold text-primary">{question.text}</span>
                        <span className="block text-[10px] uppercase tracking-wide text-primary-muted">{t(`category.${question.category}`)}</span>
                      </span>
                      <ChevronRight size={14} className="shrink-0 text-primary-muted" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-black/[0.06] bg-white p-5">
            {!selected ? (
              <p className="text-sm text-primary-muted">{t("selectQuestion")}</p>
            ) : (
              <div className="space-y-5">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-rose-500">{t(`category.${selected.category}`)}</p>
                  <h2 className="mt-1 text-lg font-bold text-primary">{selected.text}</h2>
                </div>

                <div>
                  <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-primary-muted">{t("yourAnswer")}</p>
                  <div className="flex flex-wrap gap-2">
                    {selected.options.map((option) => {
                      const active = draft.answerIds.includes(option.id);
                      return (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => chooseAnswer(option.id)}
                          className={`min-h-10 rounded-xl border px-3 text-sm font-medium transition ${active ? "border-rose-500 bg-rose-50 text-rose-700" : "border-black/10 text-primary hover:border-black/25"}`}
                        >
                          {option.text}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-primary-muted">{t("yourWeight")}</span>
                    <select
                      value={draft.importance}
                      onChange={(event) => { setDraft((current) => ({ ...current, importance: event.target.value as Importance })); setSaved(false); }}
                      className="min-h-10 w-full rounded-xl border border-black/10 bg-white px-3 text-sm"
                    >
                      {IMPORTANCE_LEVELS.map((level) => <option key={level} value={level}>{t(`levels.${level}`)}</option>)}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-primary-muted">{t("acceptableImportance")}</span>
                    <select
                      value={draft.acceptableImportance}
                      onChange={(event) => { setDraft((current) => ({ ...current, acceptableImportance: event.target.value as Importance })); setSaved(false); }}
                      className="min-h-10 w-full rounded-xl border border-black/10 bg-white px-3 text-sm"
                    >
                      {IMPORTANCE_LEVELS.map((level) => <option key={level} value={level}>{t(`levels.${level}`)}</option>)}
                    </select>
                  </label>
                </div>

                <div>
                  <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-primary-muted">{t("acceptable")}</p>
                  <p className="mb-2 text-[11px] text-primary-muted">{t("acceptableHint")}</p>
                  <div className="flex flex-wrap gap-2">
                    {selected.options.map((option) => {
                      const active = draft.acceptableAnswerIds.includes(option.id);
                      return (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => toggle("acceptableAnswerIds", option.id)}
                          className={`min-h-9 rounded-full border px-3 text-xs font-semibold transition ${active ? "border-emerald-500 bg-emerald-50 text-emerald-700" : "border-black/10 text-primary-muted hover:border-black/25"}`}
                        >
                          {option.text}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="block">
                  <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-primary-muted">{t("explain")}</span>
                  <textarea
                    value={draft.explanation}
                    onChange={(event) => { setDraft((current) => ({ ...current, explanation: event.target.value.slice(0, 500) })); setSaved(false); }}
                    rows={2}
                    placeholder={t("explainHint")}
                    className="w-full rounded-xl border border-black/10 p-3 text-sm outline-none focus:border-rose-400"
                  />
                </label>

                <label className="flex items-center gap-2 text-sm text-primary">
                  <input
                    type="checkbox"
                    checked={draft.isPublic}
                    onChange={(event) => { setDraft((current) => ({ ...current, isPublic: event.target.checked })); setSaved(false); }}
                    className="h-4 w-4 accent-rose-500"
                  />
                  <span>{t("public")}</span>
                  <span className="text-[11px] text-primary-muted">({t("publicHint")})</span>
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void save()}
                    disabled={saving || draft.answerIds.length === 0}
                    className="inline-flex min-h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-bold text-white disabled:opacity-40"
                  >
                    {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                    {saved ? t("saved") : tc("save")}
                  </button>
                  {selected.myAnswer && (
                    <button
                      type="button"
                      onClick={() => void remove()}
                      disabled={saving}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-black/10 px-4 text-xs font-semibold text-primary-muted disabled:opacity-40"
                    >
                      <Trash2 size={13} /> {t("remove")}
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.3fr)]">
          <section className="rounded-2xl border border-black/[0.06] bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-primary">{t("tabs.matches")}</h2>
              <button type="button" onClick={() => void loadMatches()} className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary-muted">
                <RefreshCw size={12} className={matchesLoading ? "animate-spin" : ""} /> {tc("refresh")}
              </button>
            </div>
            <div className="mb-3 flex flex-wrap items-end gap-2 rounded-xl bg-black/[0.03] p-2.5">
              <label className="min-w-0 flex-1 text-[10px] font-bold uppercase tracking-wide text-primary-muted">
                {t("minMatch")}
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={thresholdDraft.minMatch}
                  onChange={(event) => setThresholdDraft((current) => ({ ...current, minMatch: Math.max(0, Math.min(100, Number(event.target.value) || 0)) }))}
                  className="mt-1 min-h-9 w-full rounded-lg border border-black/10 bg-white px-2 text-sm font-semibold text-primary"
                />
              </label>
              <label className="min-w-0 flex-1 text-[10px] font-bold uppercase tracking-wide text-primary-muted">
                {t("maxTension")}
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={thresholdDraft.maxEnemy}
                  onChange={(event) => setThresholdDraft((current) => ({ ...current, maxEnemy: Math.max(0, Math.min(100, Number(event.target.value) || 0)) }))}
                  className="mt-1 min-h-9 w-full rounded-lg border border-black/10 bg-white px-2 text-sm font-semibold text-primary"
                />
              </label>
              <button
                type="button"
                onClick={() => void saveThresholds()}
                disabled={savingThresholds || (thresholdDraft.minMatch === thresholds.minMatch && thresholdDraft.maxEnemy === thresholds.maxEnemy)}
                className="min-h-9 rounded-lg bg-primary px-3 text-[11px] font-bold text-white disabled:opacity-40"
              >
                {savingThresholds ? tc("saving") : tc("apply")}
              </button>
            </div>
            {matchError && <p className="mb-2 rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{matchError}</p>}
            {matchesLoading && matches.length === 0 ? (
              <div className="flex items-center gap-2 p-5 text-sm text-primary-muted"><Loader2 size={16} className="animate-spin" /> {tc("loading")}</div>
            ) : matches.length === 0 ? (
              <p className="p-5 text-sm text-primary-muted">{t("noMatches")}</p>
            ) : (
              <ul className="space-y-1">
                {matches.map((match) => (
                  <li key={match.uid}>
                    <button
                      type="button"
                      onClick={() => void openMatch(match)}
                      className={`flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition ${activeMatch?.uid === match.uid ? "bg-rose-50" : "hover:bg-black/[0.03]"}`}
                    >
                      <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-black/[0.05] text-xs font-bold text-primary-muted">
                        {/* Photos come from arbitrary member storage hosts, so next/image cannot allowlist them. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {match.photo ? <img src={match.photo} alt="" className="h-full w-full object-cover" /> : match.name.slice(0, 1)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-primary">{match.name}</span>
                        <span className="mt-1 block"><ScoreBar value={match.matchPercentage} /></span>
                      </span>
                      <span className="shrink-0 text-xs font-bold text-rose-600">{match.matchPercentage}%</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-black/[0.06] bg-white p-5">
            {!activeMatch ? (
              <div className="flex items-center gap-2 p-6 text-sm text-primary-muted"><Users size={16} /> {t("chooseMatch")}</div>
            ) : compatibilityLoading ? (
              <div className="flex items-center gap-2 p-6 text-sm text-primary-muted"><Loader2 size={16} className="animate-spin" /> {tc("loading")}</div>
            ) : compatibilityError ? (
              <p className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{compatibilityError}</p>
            ) : compatibility ? (
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-rose-500">{t("compatibility")}</p>
                    <h2 className="mt-1 text-xl font-bold text-primary">{activeMatch.name}</h2>
                    <p className="mt-1 text-xs text-primary-muted">{t("compared", { count: compatibility.compared })}</p>
                  </div>
                  <button type="button" onClick={() => void openMatch(activeMatch, true)} className="grid h-8 w-8 place-items-center rounded-full border border-black/10 text-primary-muted">
                    <RefreshCw size={13} />
                  </button>
                </div>

                <div className="rounded-2xl bg-rose-50 p-4">
                  <div className="flex items-end justify-between">
                    <span className="text-3xl font-black text-rose-600">{compatibility.matchPercentage}%</span>
                    <span className="text-[11px] font-semibold text-rose-700/70">{t("matchScore", { percent: compatibility.matchPercentage })}</span>
                  </div>
                  <div className="mt-2"><ScoreBar value={compatibility.matchPercentage} /></div>
                  <div className="mt-3 flex items-center gap-2 text-[11px] font-semibold text-rose-700/70">
                    <AlertTriangle size={12} /> {t("tension")}: {compatibility.enemyPercentage}%
                  </div>
                </div>

                {dimensions.length > 0 && (
                  <div>
                    <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-primary-muted">{t("breakdown")}</p>
                    <div className="space-y-2">
                      {dimensions.map(([name, score]) => (
                        <div key={name}>
                          <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-primary">
                            <span>{t(`category.${name}` as never)}</span>
                            <span>{score.matchPercentage}%</span>
                          </div>
                          <ScoreBar value={score.matchPercentage} tone="emerald" />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {[["aligned", compatibility.topAligned], ["tension", compatibility.topConflicting]].map(([label, rows]) => {
                  const items = rows as Compatibility["topAligned"];
                  if (!items.length) return null;
                  return (
                    <div key={label as string}>
                      <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-primary-muted">{t(label as never)}</p>
                      <ul className="space-y-2">
                        {items.map((item) => (
                          <li key={item.questionId} className="rounded-xl border border-black/[0.06] p-3">
                            <p className="text-xs font-semibold text-primary">{item.questionText}</p>
                            <div className="mt-1.5 grid gap-1 text-[11px] text-primary-muted sm:grid-cols-2">
                              <span><b className="text-primary">{t("you")}:</b> {item.myAnswer.join(", ") || "â€”"}</span>
                              <span><b className="text-primary">{t("them")}:</b> {item.theirAnswer.join(", ") || "â€”"}</span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}

                {compatibility.pending.length > 0 && (
                  <p className="rounded-xl bg-amber-50 p-3 text-[11px] text-amber-800">{t("pending")}</p>
                )}

                {publicAnswers.length > 0 && (
                  <div>
                    <p className="mb-2 flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-primary-muted"><Sparkles size={12} /> {t("publicAnswers")}</p>
                    <ul className="space-y-1.5">
                      {publicAnswers.slice(0, 8).map((answer) => (
                        <li key={answer.questionId} className="rounded-lg bg-black/[0.03] px-3 py-2 text-[11px]">
                          <span className="font-semibold text-primary">{answer.questionText}</span>
                          <span className="mt-0.5 block text-primary-muted">{answer.answerTexts.join(", ")}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : null}
          </section>
        </div>
      )}
    </div>
  );
}
