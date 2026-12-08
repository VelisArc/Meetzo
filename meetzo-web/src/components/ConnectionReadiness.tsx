"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { apiFetch } from "@/lib/database";

type ReadinessResult = {
  id: string;
  score: number;
  archetype: string;
  tips: string[];
  createdAt: string;
};
type ReadinessPayload = {
  questions?: string[];
  latest?: ReadinessResult | null;
  attempts?: number;
  error?: string;
};
type SubmissionPayload = ReadinessResult & { ok?: boolean; error?: string };

const QUESTIONS = [
  ["rq_past_peace", "I have made peace with important parts of my past relationship history."],
  ["rq_knowing_self", "I have a clear sense of who I am and what I want in a relationship."],
  ["rq_life_stability", "My current life feels stable enough to make space for a relationship."],
  ["rq_emotional_availability", "I feel emotionally available to get to know someone new."],
  ["rq_calm_disagreement", "I can work through disagreements calmly and respectfully."],
  ["rq_time_energy", "I have the time and energy to invest in dating."],
  ["rq_trust_judgment", "I trust my judgment when getting to know a new person."],
  ["rq_needs_communication", "I can communicate my needs and boundaries clearly."],
] as const;

function messageFrom(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Could not load your readiness check-in.";
}

export default function ConnectionReadiness() {
  const [answers, setAnswers] = useState<number[]>(() => Array(QUESTIONS.length).fill(0));
  const [latest, setLatest] = useState<ReadinessResult | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const response = await apiFetch("/api/connection/readiness", { signal });
      const payload = await response.json() as ReadinessPayload;
      if (!response.ok) throw new Error(payload.error || "Could not load your readiness check-in.");
      const questionIds = payload.questions ?? [];
      if (questionIds.length !== QUESTIONS.length || questionIds.some((id, i) => id !== QUESTIONS[i][0])) {
        throw new Error("This assessment needs an app update before it can be completed. Please try again later.");
      }
      setLatest(payload.latest ?? null);
      setAttempts(payload.attempts ?? 0);
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === "AbortError")) setError(messageFrom(cause));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function submit() {
    if (answers.some((value) => value < 1 || value > 5) || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await apiFetch("/api/connection/readiness", {
        method: "POST",
        body: JSON.stringify({ answers }),
      });
      const payload = await response.json() as SubmissionPayload;
      if (!response.ok || !payload.ok) throw new Error(payload.error || "Could not save your check-in.");
      setLatest(payload);
      setAttempts((count) => count + 1);
      setNotice("Your private check-in has been saved.");
    } catch (cause) {
      setError(messageFrom(cause));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="connection-readiness-title" className="space-y-4 rounded-2xl border border-black/[0.07] bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="connection-readiness-title" className="text-base font-semibold text-primary">Connection readiness</h2>
          <p className="mt-1 text-sm text-primary-muted">A private reflection to help you notice what feels ready and what may need more time. Your answers are not shared with matches.</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} aria-label="Refresh readiness check-in" className="rounded-full p-2 text-primary-muted hover:bg-black/5 disabled:opacity-50">
          {loading ? <Loader2 size={18} className="animate-spin" /> : <RefreshCw size={18} />}
        </button>
      </div>

      {error ? <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p> : null}
      {notice ? <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p> : null}
      {latest ? (
        <div className="rounded-xl bg-primary/5 p-3">
          <p className="text-sm font-semibold text-primary">Latest reflection: {latest.score}% · {latest.archetype.replace(/^./, (letter) => letter.toUpperCase())}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-primary-muted">{latest.tips.map((tip, index) => <li key={`${index}-${tip}`}>{tip}</li>)}</ul>
        </div>
      ) : null}

      <p className="text-xs text-primary-muted">Choose one answer for each statement. 1 = Not at all · 5 = Very much</p>
      <ol className="space-y-4">
        {QUESTIONS.map(([id, question], index) => (
          <li key={id}>
            <fieldset>
              <legend className="text-sm font-medium text-primary">{question}</legend>
              <div className="mt-2 flex items-center justify-between gap-2" role="radiogroup" aria-label={question}>
                {([1, 2, 3, 4, 5] as const).map((score) => (
                  <label key={score} className={`flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1 rounded-full border text-sm ${answers[index] === score ? "border-primary bg-primary/10 text-primary" : "border-black/[0.12] text-primary-muted"}`}>
                    <input
                      type="radio"
                      name={id}
                      value={score}
                      checked={answers[index] === score}
                      onChange={() => setAnswers((current) => current.map((value, answerIndex) => answerIndex === index ? score : value))}
                      className="sr-only"
                    />
                    <span aria-hidden="true">{score}</span>
                    <span className="sr-only">{score} of 5</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-primary-muted">Check-ins completed: {attempts}</p>
        <button type="button" onClick={() => void submit()} disabled={loading || saving || answers.some((value) => value === 0)} className="rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
          {saving ? <span className="inline-flex items-center gap-2"><Loader2 size={16} className="animate-spin" />Saving…</span> : "Save private check-in"}
        </button>
      </div>
    </section>
  );
}
