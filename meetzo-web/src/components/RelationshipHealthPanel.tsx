"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  createRelationshipGoal,
  listRelationshipGoals,
  listRelationshipHealth,
  submitRelationshipHealthAssessment,
  updateRelationshipGoal,
  type RelationshipGoal,
  type RelationshipGoalCategory,
  type RelationshipHealthAssessment,
} from "@/lib/relationships";

const dimensions = [
  ["communication_score", "communication"],
  ["trust_score", "trust"],
  ["intimacy_score", "intimacy"],
  ["conflict_resolution_score", "conflictResolution"],
  ["shared_values_score", "sharedValues"],
  ["support_score", "support"],
  ["fun_score", "fun"],
  ["growth_score", "growth"],
] as const;
type ScoreField = (typeof dimensions)[number][0];
const categories: RelationshipGoalCategory[] = [
  "communication", "trust", "intimacy", "conflict_resolution", "shared_values",
  "support", "fun", "growth", "finances",
];
const emptyScores = (): Record<ScoreField, number> => ({
  communication_score: 50,
  trust_score: 50,
  intimacy_score: 50,
  conflict_resolution_score: 50,
  shared_values_score: 50,
  support_score: 50,
  fun_score: 50,
  growth_score: 50,
});

export default function RelationshipHealthPanel({ coupleId }: { coupleId: string }) {
  const t = useTranslations("relationship.health");
  const tr = useTranslations("relationship");
  const ta = useTranslations("aiCoach");
  const tw = useTranslations("wellness");
  const trc = useTranslations("connectionReadiness");
  const tc = useTranslations("common");
  const [assessments, setAssessments] = useState<RelationshipHealthAssessment[]>([]);
  const [goals, setGoals] = useState<RelationshipGoal[]>([]);
  const [scores, setScores] = useState<Record<ScoreField, number>>(emptyScores);
  const [notes, setNotes] = useState("");
  const [category, setCategory] = useState<RelationshipGoalCategory>("communication");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [goalProgressDrafts, setGoalProgressDrafts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [savingAssessment, setSavingAssessment] = useState(false);
  const [savingGoal, setSavingGoal] = useState(false);
  const [goalBusyId, setGoalBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [healthRows, goalRows] = await Promise.all([
        listRelationshipHealth(coupleId),
        listRelationshipGoals(coupleId),
      ]);
      setAssessments(healthRows);
      setGoals(goalRows);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : tr("couples.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [coupleId, tr]);

  useEffect(() => { void load(); }, [load]);

  async function saveAssessment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingAssessment(true);
    setError("");
    setMessage("");
    try {
      await submitRelationshipHealthAssessment({
        couple_id: coupleId,
        ...scores,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      setNotes("");
      setMessage(t("assessmentSaved"));
      await load();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : tr("couples.actionFailed"));
    } finally {
      setSavingAssessment(false);
    }
  }

  async function saveGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim()) return;
    setSavingGoal(true);
    setError("");
    setMessage("");
    try {
      await createRelationshipGoal({
        couple_id: coupleId,
        category,
        title: title.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(targetDate ? { target_date: targetDate } : {}),
      });
      setTitle("");
      setDescription("");
      setTargetDate("");
      setMessage(t("goalCreated"));
      await load();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : tr("couples.actionFailed"));
    } finally {
      setSavingGoal(false);
    }
  }

  async function updateGoal(goalId: string, update: { progress?: number; status?: RelationshipGoal["status"] }) {
    setGoalBusyId(goalId);
    setError("");
    setMessage("");
    try {
      await updateRelationshipGoal(goalId, update);
      setMessage(tc("saved"));
      await load();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : tr("couples.actionFailed"));
    } finally {
      setGoalBusyId(null);
    }
  }

  const latest = assessments[0];
  const categoryLabels: Record<RelationshipGoalCategory, string> = {
    communication: t("dimensions.communication"),
    trust: t("dimensions.trust"),
    intimacy: t("dimensions.intimacy"),
    conflict_resolution: t("dimensions.conflictResolution"),
    shared_values: t("dimensions.sharedValues"),
    support: t("dimensions.support"),
    fun: t("dimensions.fun"),
    growth: t("dimensions.growth"),
    finances: t("categories.finances"),
  };
  return (
    <section className="space-y-4 rounded-2xl border border-black/[0.07] bg-surface p-4" aria-label={tw("healthScoreTitle")}>
      <div>
        <h3 className="text-sm font-semibold text-primary">{tw("healthScoreTitle")}</h3>
        <p className="mt-1 text-xs text-primary-muted">{trc("description")}</p>
      </div>
      {error ? <p role="alert" className="text-sm text-rose-700">{error}</p> : null}
      {message ? <p role="status" className="text-sm text-emerald-800">{message}</p> : null}
      {latest ? (
        <div className="rounded-xl bg-primary/[0.04] p-3">
          <p className="text-xs font-medium text-primary-muted">{t("historyTitle")}</p>
          <p className="mt-1 text-lg font-semibold text-primary">{tw("scoreLabel", { score: latest.overall_score })}</p>
        </div>
      ) : null}
      {loading ? <p className="text-sm text-primary-muted">{tc("loading")}</p> : null}
      <form className="space-y-3" onSubmit={(event) => void saveAssessment(event)}>
        <h4 className="text-xs font-semibold uppercase tracking-wide text-primary-muted">{t("assessmentTitle")}</h4>
        <div className="grid gap-3 sm:grid-cols-2">
          {dimensions.map(([field, label]) => (
            <label key={field} className="space-y-1 text-xs text-primary">
              <span className="flex justify-between gap-2"><span>{t(`dimensions.${label}`)}</span><span>{scores[field]}</span></span>
              <input
                type="range"
                min="0"
                max="100"
                step="1"
                value={scores[field]}
                onChange={(event) => setScores((current) => ({ ...current, [field]: Number(event.target.value) }))}
                className="w-full accent-primary"
              />
            </label>
          ))}
        </div>
        <label className="block space-y-1 text-xs text-primary">
          <span>{t("notes")}</span>
          <textarea value={notes} onChange={(event) => setNotes(event.target.value.slice(0, 2000))} placeholder={t("notesPlaceholder")} maxLength={2000} rows={2} className="w-full rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-sm" />
        </label>
        <button type="submit" disabled={savingAssessment || loading} className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">
          {savingAssessment ? tc("saving") : t("saveAssessment")}
        </button>
      </form>
      <div className="space-y-2 border-t border-black/[0.07] pt-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-primary-muted">{t("historyTitle")}</h4>
        {assessments.length === 0 && !loading ? <p className="text-xs text-primary-muted">{t("noAssessments")}</p> : null}
        {assessments.slice(0, 5).map((assessment) => (
          <div key={assessment.id} className="flex items-center justify-between gap-2 rounded-xl bg-white p-2 text-xs">
            <time dateTime={assessment.assessment_date}>{assessment.assessment_date.slice(0, 10)}</time>
            <span className="font-semibold text-primary">{tw("scoreLabel", { score: assessment.overall_score })}</span>
          </div>
        ))}
      </div>
      <div className="space-y-3 border-t border-black/[0.07] pt-3">
        <div>
          <h4 className="text-sm font-semibold text-primary">{t("goalsTitle")}</h4>
          <p className="mt-1 text-xs text-primary-muted">{t("goalsSharedNote")}</p>
        </div>
        <form className="grid gap-2 sm:grid-cols-2" onSubmit={(event) => void saveGoal(event)}>
          <label className="space-y-1 text-xs text-primary">
            <span>{t("category")}</span>
            <select value={category} onChange={(event) => setCategory(event.target.value as RelationshipGoalCategory)} className="w-full rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-sm">
              {categories.map((item) => <option key={item} value={item}>{categoryLabels[item]}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-xs text-primary">
            <span>{t("targetDate")}</span>
            <input type="date" value={targetDate} onChange={(event) => setTargetDate(event.target.value)} className="w-full rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-sm" />
          </label>
          <label className="space-y-1 text-xs text-primary sm:col-span-2">
            <span>{t("goalTitle")}</span>
            <input value={title} onChange={(event) => setTitle(event.target.value.slice(0, 120))} maxLength={120} required className="w-full rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-sm" />
          </label>
          <label className="space-y-1 text-xs text-primary sm:col-span-2">
            <span>{t("goalDescription")}</span>
            <textarea value={description} onChange={(event) => setDescription(event.target.value.slice(0, 2000))} maxLength={2000} rows={2} className="w-full rounded-xl border border-black/[0.1] bg-white px-3 py-2 text-sm" />
          </label>
          <button type="submit" disabled={savingGoal} className="w-fit rounded-full border border-primary px-4 py-2 text-xs font-semibold text-primary disabled:opacity-50 sm:col-span-2">
            {savingGoal ? tc("saving") : t("createGoal")}
          </button>
        </form>
        {goals.length === 0 && !loading ? <p className="text-xs text-primary-muted">{t("noGoals")}</p> : null}
        <div className="space-y-2">
          {goals.map((goal) => (
            <article key={goal.id} className="rounded-xl border border-black/[0.07] bg-white p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-primary">{goal.title}</p>
              <p className="text-xs text-primary-muted">{categoryLabels[goal.category]} · {t(`statuses.${goal.status}`)}</p>
                </div>
                {goal.target_date ? <time className="text-xs text-primary-muted" dateTime={goal.target_date}>{goal.target_date}</time> : null}
              </div>
              {goal.description ? <p className="mt-2 text-xs text-primary-muted">{goal.description}</p> : null}
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/[0.07]" aria-label={t("goalProgress", { progress: goal.progress })}>
                <div className="h-full rounded-full bg-primary" style={{ width: `${goal.progress}%` }} />
              </div>
              <label className="mt-2 block space-y-1 text-xs text-primary">
                <span className="flex justify-between">
                  <span>{t("goalProgress", { progress: goalProgressDrafts[goal.id] ?? goal.progress })}</span>
                  <span>{goalProgressDrafts[goal.id] ?? goal.progress}%</span>
                </span>
                <input type="range" min="0" max="100" step="1" value={goalProgressDrafts[goal.id] ?? goal.progress} disabled={goalBusyId === goal.id} onChange={(event) => setGoalProgressDrafts((current) => ({ ...current, [goal.id]: Number(event.target.value) }))} className="w-full accent-primary" />
              </label>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" disabled={goalBusyId === goal.id || (goalProgressDrafts[goal.id] ?? goal.progress) === goal.progress} onClick={() => void updateGoal(goal.id, { progress: goalProgressDrafts[goal.id] ?? goal.progress })} className="rounded-full border border-primary px-3 py-1.5 text-xs font-medium text-primary disabled:opacity-50">{goalBusyId === goal.id ? tc("saving") : tc("save")}</button>
                <select aria-label={ta("status")} value={goal.status} disabled={goalBusyId === goal.id} onChange={(event) => void updateGoal(goal.id, { status: event.target.value as RelationshipGoal["status"] })} className="rounded-full border border-black/[0.1] bg-white px-3 py-1.5 text-xs">
                  {(["active", "paused", "completed", "abandoned"] as const).map((status) => <option key={status} value={status}>{t(`statuses.${status}`)}</option>)}
                </select>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
