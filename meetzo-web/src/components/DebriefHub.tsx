"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpenText, Check, Flame, HandHeart, Heart, Lightbulb, Loader2,
  Lock, NotebookPen, ShieldCheck, Sparkles, Trash2, TrendingUp, Users, X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import {
  deleteDebrief,
  fetchDebriefInsights,
  fetchDebriefPartner,
  fetchDebriefPartners,
  fetchDebriefPrompts,
  fetchDebriefSummary,
  listDebriefs,
  saveDebrief,
  type DebriefEntry,
  type DebriefInsights,
  type DebriefPartner,
  type DebriefPartnerView,
  type DebriefPrompt,
  type DebriefSummary,
} from "@/lib/debrief";

const TAG_VOCABULARY = [
  "great-conversation", "funny", "great-listener", "shared-values", "similar-humor",
  "low-energy", "high-energy", "nervous", "comfortable", "spark", "no-spark",
  "aligned-futures", "different-paces", "common-interests", "different-worlds",
  "punctual", "late", "present", "distracted", "kind", "pushy", "honest",
  "guarded", "romantic", "adventurous", "chill", "ambitious", "family-oriented",
  "career-focused", "needs-space", "too-intense", "second-date-yes",
] as const;

const fieldClass =
  "mt-1.5 w-full rounded-xl border border-primary/10 bg-white px-3 py-2.5 text-sm text-primary outline-none transition focus:border-primary/35 focus:ring-2 focus:ring-primary/10";

const TAB_IDS = ["reflect", "insights", "mutual"] as const;
type Tab = (typeof TAB_IDS)[number];

type ScaleProps = {
  label: string;
  value: number;
  onChange: (value: number) => void;
  lowLabel: string;
  highLabel: string;
};

function Scale({ label, value, onChange, lowLabel, highLabel }: ScaleProps) {
  return (
    <div className="rounded-2xl border border-primary/[0.08] bg-white p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-primary/80">{label}</span>
        <span className="text-sm font-bold text-primary">{value}/5</span>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <span className="w-16 text-right text-[10px] leading-tight text-primary/45">{lowLabel}</span>
        <input
          type="range"
          min={1}
          max={5}
          step={1}
          value={value}
          aria-label={label}
          onChange={(event) => onChange(Number(event.target.value))}
          className="h-2 w-full cursor-pointer accent-rose-500"
        />
        <span className="w-16 text-[10px] leading-tight text-primary/45">{highLabel}</span>
      </div>
    </div>
  );
}

function ScoreRing({ score }: { score: number }) {
  const clamped = Math.max(0, Math.min(100, score));
  const radius = 30;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamped / 100);
  return (
    <svg viewBox="0 0 80 80" className="h-20 w-20" role="img" aria-label={`Alignment ${clamped} out of 100`}>
      <circle cx="40" cy="40" r={radius} stroke="currentColor" strokeWidth="8" fill="none" className="text-primary/10" />
      <circle
        cx="40"
        cy="40"
        r={radius}
        stroke="currentColor"
        strokeWidth="8"
        fill="none"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        transform="rotate(-90 40 40)"
        className={clamped >= 70 ? "text-emerald-500" : clamped >= 45 ? "text-amber-500" : "text-rose-400"}
      />
      <text x="40" y="45" textAnchor="middle" className="fill-primary text-base font-bold">{clamped}</text>
    </svg>
  );
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export default function DebriefHub() {
  const t = useTranslations("debrief");
  const { user, loading: authLoading } = useAuth();
  const [tab, setTab] = useState<Tab>("reflect");

  const [partners, setPartners] = useState<DebriefPartner[]>([]);
  const [entries, setEntries] = useState<DebriefEntry[]>([]);
  const [summary, setSummary] = useState<DebriefSummary | null>(null);
  const [insights, setInsights] = useState<DebriefInsights | null>(null);
  const [prompts, setPrompts] = useState<DebriefPrompt[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  // Composer state
  const [partnerUid, setPartnerUid] = useState("");
  const [dateOn, setDateOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [mood, setMood] = useState(4);
  const [energy, setEnergy] = useState(4);
  const [spark, setSpark] = useState(3);
  const [comfort, setComfort] = useState(5);
  const [wouldSeeAgain, setWouldSeeAgain] = useState<"yes" | "maybe" | "no">("yes");
  const [tags, setTags] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [shareWithPartner, setShareWithPartner] = useState(false);

  // Mutual tab state
  const [mutualPartner, setMutualPartner] = useState("");
  const [mutual, setMutual] = useState<DebriefPartnerView | null>(null);
  const [mutualLoading, setMutualLoading] = useState(false);
  const [mutualError, setMutualError] = useState("");

  const refreshAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [list, stats, sums, promptSet] = await Promise.all([
        listDebriefs(undefined, 50, 0),
        fetchDebriefSummary(),
        fetchDebriefInsights().catch(() => null),
        fetchDebriefPrompts().catch(() => ({ prompts: [] as DebriefPrompt[], categories: [] as string[] })),
      ]);
      setEntries(list.entries);
      setSummary(stats);
      setInsights(sums);
      setPrompts(promptSet.prompts);
    } catch (loadError) {
      setError(messageOf(loadError, t("loadError")));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) { setLoading(false); return; }
    void refreshAll();
  }, [authLoading, user, refreshAll]);

  useEffect(() => {
    if (!user) return;
    fetchDebriefPartners()
      .then((list) => {
        setPartners(list);
        setPartnerUid((current) => current || list[0]?.uid || "");
        setMutualPartner((current) => current || list[0]?.uid || "");
      })
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!user || !mutualPartner) { setMutual(null); return; }
    let cancelled = false;
    setMutualLoading(true);
    setMutualError("");
    fetchDebriefPartner(mutualPartner)
      .then((view) => { if (!cancelled) setMutual(view); })
      .catch((err) => { if (!cancelled) setMutualError(messageOf(err, t("mutualError"))); })
      .finally(() => { if (!cancelled) setMutualLoading(false); });
    return () => { cancelled = true; };
  }, [user, mutualPartner, t]);

  const toggleTag = (tag: string) =>
    setTags((current) => (current.includes(tag) ? current.filter((item) => item !== tag) : current.length >= 8 ? current : [...current, tag]));

  const submit = async () => {
    if (!partnerUid) {
      setError(t("pickPartner"));
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await saveDebrief({
        partnerUid,
        dateOn,
        mood,
        energy,
        spark,
        comfort,
        wouldSeeAgain,
        tags,
        note: note.trim() || undefined,
        shareWithPartner,
      });
      setNotice(comfort <= 2 ? t("savedLowComfort") : t("savedNotice"));
      setNote("");
      setTags([]);
      setComfort(5);
      await refreshAll();
    } catch (saveError) {
      setError(messageOf(saveError, t("saveError")));
    } finally {
      setSaving(false);
    }
  };

  const removeEntry = async (id: string) => {
    if (!window.confirm(t("confirmDelete"))) return;
    try {
      await deleteDebrief(id);
      await refreshAll();
    } catch (deleteError) {
      setError(messageOf(deleteError, t("deleteError")));
    }
  };

  const toggleShare = async (entry: DebriefEntry) => {
    try {
      await saveDebrief({
        partnerUid: entry.partner.uid,
        dateOn: entry.dateOn,
        mood: entry.mood,
        energy: entry.energy,
        spark: entry.spark,
        comfort: entry.comfort,
        wouldSeeAgain: entry.wouldSeeAgain,
        tags: entry.tags,
        note: entry.note,
        shareWithPartner: !entry.shareWithPartner,
      });
      await refreshAll();
    } catch (shareError) {
      setError(messageOf(shareError, t("saveError")));
    }
  };

  const featuredPrompts = useMemo(() => prompts.filter((_, index) => index % 3 === 0).slice(0, 4), [prompts]);

  if (!authLoading && !user) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-16 text-center">
        <NotebookPen className="mx-auto h-10 w-10 text-primary/40" />
        <h1 className="mt-4 text-xl font-semibold text-primary">{t("title")}</h1>
        <p className="mt-2 text-sm text-primary-muted">{t("signIn")}</p>
      </main>
    );
  }

  const insightBar = (value: number | null, max = 5) =>
    value === null ? 0 : Math.max(0, Math.min(100, (value / max) * 100));

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-24 pt-6 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary/50">
            <BookOpenText className="h-4 w-4" /> {t("eyebrow")}
          </p>
          <h1 className="mt-2 text-2xl font-semibold text-primary sm:text-3xl">{t("title")}</h1>
          <p className="mt-2 max-w-2xl text-sm text-primary-muted">{t("subtitle")}</p>
        </div>
      </header>

      <section className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { icon: NotebookPen, label: t("stats.total"), value: summary?.totalEntries ?? entries.length },
          { icon: Flame, label: t("stats.streak"), value: summary?.streakWeeks ?? 0 },
          { icon: Users, label: t("stats.mutual"), value: summary?.mutualDates ?? 0 },
          { icon: Sparkles, label: t("stats.sharedPending"), value: summary?.sharedPending ?? 0 },
        ].map((card) => (
          <div key={card.label} className="rounded-2xl border border-primary/[0.07] bg-white p-4 shadow-sm">
            <card.icon className="h-4 w-4 text-primary/45" />
            <p className="mt-2 text-2xl font-semibold text-primary">{card.value}</p>
            <p className="text-xs text-primary-muted">{card.label}</p>
          </div>
        ))}
      </section>

      <div className="mt-6 inline-flex rounded-2xl border border-primary/10 bg-white p-1 shadow-sm">
        {TAB_IDS.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`rounded-xl px-4 py-2 text-sm font-medium transition ${tab === id ? "bg-primary text-white" : "text-primary/70 hover:text-primary"}`}
          >
            {t(`tabs.${id}`)}
          </button>
        ))}
      </div>

      {error ? <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
      {notice ? <p className="mt-4 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p> : null}

      {tab === "reflect" ? (
        <div className="mt-5 grid gap-6 lg:grid-cols-5">
          <section className="rounded-3xl border border-primary/[0.08] bg-white p-5 shadow-sm lg:col-span-3">
            <h2 className="text-lg font-semibold text-primary">{t("form.title")}</h2>
            <p className="mt-1 text-sm text-primary-muted">{t("form.hint")}</p>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-primary/75">
                {t("form.partner")}
                <select value={partnerUid} onChange={(event) => setPartnerUid(event.target.value)} className={fieldClass}>
                  {partners.length === 0 ? <option value="">{t("form.noMatches")}</option> : null}
                  {partners.map((partner) => (
                    <option key={partner.uid} value={partner.uid}>{partner.name}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-primary/75">
                {t("form.date")}
                <input type="date" value={dateOn} max={new Date().toISOString().slice(0, 10)} onChange={(event) => setDateOn(event.target.value)} className={fieldClass} />
              </label>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Scale label={t("form.mood")} value={mood} onChange={setMood} lowLabel={t("form.low")} highLabel={t("form.high")} />
              <Scale label={t("form.energy")} value={energy} onChange={setEnergy} lowLabel={t("form.low")} highLabel={t("form.high")} />
              <Scale label={t("form.spark")} value={spark} onChange={setSpark} lowLabel={t("form.low")} highLabel={t("form.high")} />
              <Scale label={t("form.comfort")} value={comfort} onChange={setComfort} lowLabel={t("form.unsafe")} highLabel={t("form.safe")} />
            </div>

            {comfort <= 2 ? (
              <p className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{t("comfortWarning")} <Link href="/safety" className="font-semibold underline">{t("safetyLink")}</Link></span>
              </p>
            ) : null}

            <div className="mt-4">
              <span className="text-xs font-semibold text-primary/75">{t("form.wouldSeeAgain")}</span>
              <div className="mt-2 flex flex-wrap gap-2">
                {(["yes", "maybe", "no"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setWouldSeeAgain(value)}
                    className={`rounded-full border px-4 py-1.5 text-sm font-medium transition ${
                      wouldSeeAgain === value
                        ? "border-primary bg-primary text-white"
                        : "border-primary/15 bg-white text-primary/75 hover:border-primary/40"
                    }`}
                  >
                    {t(`form.again.${value}`)}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4">
              <span className="text-xs font-semibold text-primary/75">{t("form.tags")}</span>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {TAG_VOCABULARY.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    aria-pressed={tags.includes(tag)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                      tags.includes(tag) ? "bg-primary text-white" : "bg-primary/[0.06] text-primary/75 hover:bg-primary/10"
                    }`}
                  >
                    {tag.replaceAll("-", " ")}
                  </button>
                ))}
              </div>
            </div>

            <label className="mt-4 block text-xs font-semibold text-primary/75">
              {t("form.note")}
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={4}
                maxLength={2000}
                placeholder={t("form.notePlaceholder")}
                className={fieldClass}
              />
              <span className="mt-1 block text-right text-[11px] font-normal text-primary/40">{note.length}/2000</span>
            </label>

            {featuredPrompts.length > 0 ? (
              <div className="mt-2">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-primary/50">
                  <Lightbulb className="h-3.5 w-3.5" /> {t("form.prompts")}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {featuredPrompts.map((prompt) => (
                    <button
                      key={prompt.id}
                      type="button"
                      onClick={() => setNote((current) => (current ? `${current}\n\n${prompt.prompt}` : prompt.prompt))}
                      className="max-w-full rounded-xl border border-primary/10 bg-primary/[0.04] px-2.5 py-1.5 text-left text-[11px] leading-snug text-primary/70 transition hover:border-primary/25"
                    >
                      {prompt.prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-2xl border border-primary/10 bg-primary/[0.03] p-3">
              <input type="checkbox" checked={shareWithPartner} onChange={(event) => setShareWithPartner(event.target.checked)} className="mt-1 h-4 w-4 accent-rose-500" />
              <span>
                <span className="text-sm font-semibold text-primary">{t("form.share")}</span>
                <span className="mt-0.5 block text-xs text-primary-muted">{t("form.shareHint")}</span>
              </span>
            </label>

            <button
              type="button"
              onClick={() => void submit()}
              disabled={saving || !partnerUid}
              className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              {saving ? t("form.saving") : t("form.submit")}
            </button>
          </section>

          <aside className="rounded-3xl border border-primary/[0.08] bg-white p-5 shadow-sm lg:col-span-2">
            <h2 className="text-base font-semibold text-primary">{t("history.title")}</h2>
            <p className="mt-1 text-xs text-primary-muted">{t("history.hint")}</p>
            <ul className="mt-3 max-h-[34rem] space-y-3 overflow-y-auto pr-1">
              {entries.length === 0 && !loading ? (
                <li className="rounded-2xl border border-dashed border-primary/15 p-4 text-center text-sm text-primary-muted">{t("history.empty")}</li>
              ) : null}
              {entries.map((entry) => (
                <li key={entry.id} className="rounded-2xl border border-primary/[0.08] bg-white p-3 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {entry.partner.photo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={entry.partner.photo} alt="" className="h-8 w-8 rounded-full object-cover" />
                      ) : (
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">{entry.partner.name.slice(0, 1).toUpperCase()}</span>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-primary">{entry.partner.name}</p>
                        <p className="text-[11px] text-primary-muted">{new Date(`${entry.dateOn}T00:00:00`).toLocaleDateString(undefined, { dateStyle: "medium" })}</p>
                      </div>
                    </div>
                    <button type="button" onClick={() => void removeEntry(entry.id)} aria-label={t("history.delete")} className="rounded-full p-1.5 text-primary/40 transition hover:bg-red-50 hover:text-red-500">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-primary/75">
                    <span className="rounded-full bg-primary/[0.06] px-2 py-0.5">{t("meta.mood", { value: entry.mood })}</span>
                    <span className="rounded-full bg-primary/[0.06] px-2 py-0.5">{t("meta.energy", { value: entry.energy })}</span>
                    <span className="rounded-full bg-primary/[0.06] px-2 py-0.5">{t("meta.spark", { value: entry.spark })}</span>
                    <span className={`rounded-full px-2 py-0.5 ${entry.wouldSeeAgain === "yes" ? "bg-emerald-50 text-emerald-700" : entry.wouldSeeAgain === "maybe" ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700"}`}>
                      {t(`form.again.${entry.wouldSeeAgain}`)}
                    </span>
                    {entry.safetyFlag ? (
                      <span className="rounded-full bg-rose-100 px-2 py-0.5 font-semibold text-rose-700">{t("meta.safetyFlag")}</span>
                    ) : null}
                  </div>
                  {entry.note ? <p className="mt-2 line-clamp-3 text-xs text-primary/80">{entry.note}</p> : null}
                  <button
                    type="button"
                    onClick={() => void toggleShare(entry)}
                    className={`mt-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                      entry.shareWithPartner ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-primary/15 text-primary/60 hover:border-primary/35"
                    }`}
                  >
                    {entry.shareWithPartner ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                    {entry.shareWithPartner ? t("history.shared") : t("history.share")}
                  </button>
                </li>
              ))}
            </ul>
          </aside>
        </div>
      ) : null}

      {tab === "insights" ? (
        <section className="mt-5 grid gap-4 md:grid-cols-2">
          <div className="rounded-3xl border border-primary/[0.08] bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-base font-semibold text-primary"><TrendingUp className="h-4 w-4" /> {t("insights.averages")}</h2>
            {insights ? (
              <div className="mt-4 space-y-3">
                {([
                  [t("form.mood"), insights.totals.averageMood],
                  [t("form.energy"), insights.totals.averageEnergy],
                  [t("form.spark"), insights.totals.averageSpark],
                ] as const).map(([label, value]) => (
                  <div key={label}>
                    <div className="flex items-center justify-between text-xs font-medium text-primary/70"><span>{label}</span><span>{value === null ? "—" : `${value.toFixed(1)} / 5`}</span></div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-primary/10">
                      <div className="h-full rounded-full bg-gradient-to-r from-rose-400 to-amber-400" style={{ width: `${insightBar(value)}%` }} />
                    </div>
                  </div>
                ))}
                <p className="text-xs text-primary-muted">
                  {insights.recent.sparkTrend === null
                    ? t("insights.trendNotEnough")
                    : insights.recent.sparkTrend >= 0
                      ? t("insights.trendUp", { value: insights.recent.sparkTrend.toFixed(1) })
                      : t("insights.trendDown", { value: Math.abs(insights.recent.sparkTrend).toFixed(1) })}
                </p>
              </div>
            ) : <p className="mt-4 text-sm text-primary-muted">{t("loading")}</p>}
          </div>

          <div className="rounded-3xl border border-primary/[0.08] bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-base font-semibold text-primary"><Heart className="h-4 w-4" /> {t("insights.verdicts")}</h2>
            {insights ? (
              <div className="mt-4">
                {(["yes", "maybe", "no"] as const).map((key) => {
                  const total = Math.max(1, insights.totals.wouldSeeAgain.yes + insights.totals.wouldSeeAgain.maybe + insights.totals.wouldSeeAgain.no);
                  const value = insights.totals.wouldSeeAgain[key];
                  return (
                    <div key={key} className="mb-3">
                      <div className="flex items-center justify-between text-xs font-medium text-primary/70">
                        <span>{t(`form.again.${key}`)}</span><span>{value}</span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-primary/10">
                        <div className={`h-full rounded-full ${key === "yes" ? "bg-emerald-400" : key === "maybe" ? "bg-amber-400" : "bg-rose-400"}`} style={{ width: `${(value / total) * 100}%` }} />
                      </div>
                    </div>
                  );
                })}
                <p className="mt-2 text-[11px] text-primary-muted">{t("insights.lowComfort", { count: insights.totals.lowComfort })}</p>
              </div>
            ) : null}
          </div>

          <div className="rounded-3xl border border-primary/[0.08] bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-base font-semibold text-primary"><Sparkles className="h-4 w-4" /> {t("insights.tags")}</h2>
            {insights && insights.tags.length > 0 ? (
              <ul className="mt-3 space-y-2">
                {insights.tags.slice(0, 8).map((tag) => (
                  <li key={tag.tag} className="flex items-center justify-between gap-3 text-sm">
                    <span className="rounded-full bg-primary/[0.06] px-2.5 py-0.5 text-xs text-primary/80">{tag.tag.replaceAll("-", " ")}</span>
                    <span className="text-xs text-primary-muted">{t("insights.tagStat", { count: tag.count, mood: tag.averageMood.toFixed(1) })}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-primary-muted">{t("insights.noTags")}</p>
            )}
          </div>

          <div className="rounded-3xl border border-primary/[0.08] bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-base font-semibold text-primary"><NotebookPen className="h-4 w-4" /> {t("insights.notes")}</h2>
            {insights && insights.notes.length > 0 ? (
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-primary/85">
                {insights.notes.map((note, index) => <li key={index}>{note}</li>)}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-primary-muted">{t("insights.noNotes")}</p>
            )}
          </div>
        </section>
      ) : null}

      {tab === "mutual" ? (
        <section className="mt-5 grid gap-6 lg:grid-cols-5">
          <div className="rounded-3xl border border-primary/[0.08] bg-white p-5 shadow-sm lg:col-span-2">
            <h2 className="flex items-center gap-2 text-base font-semibold text-primary"><HandHeart className="h-4 w-4" /> {t("mutual.title")}</h2>
            <p className="mt-1 text-sm text-primary-muted">{t("mutual.hint")}</p>
            <label className="mt-4 block text-xs font-semibold text-primary/75">
              {t("mutual.pick")}
              <select value={mutualPartner} onChange={(event) => setMutualPartner(event.target.value)} className={fieldClass}>
                {partners.length === 0 ? <option value="">{t("form.noMatches")}</option> : null}
                {partners.map((partner) => (
                  <option key={partner.uid} value={partner.uid}>{partner.name}</option>
                ))}
              </select>
            </label>
            {mutual ? (
              <div className="mt-4 rounded-2xl border border-primary/[0.08] bg-primary/[0.03] p-4">
                <div className="flex items-center gap-3">
                  <ScoreRing score={mutual.summary.averageAlignment ?? 0} />
                  <div>
                    <p className="text-sm font-semibold text-primary">{t("mutual.average", { value: mutual.summary.averageAlignment ?? 0 })}</p>
                    <p className="text-xs text-primary-muted">{t("mutual.sharedDates", { count: mutual.summary.sharedDates })}</p>
                  </div>
                </div>
                <p className="mt-3 flex items-start gap-2 text-[11px] leading-snug text-primary/60">
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {t("mutual.privacy")}
                </p>
              </div>
            ) : null}
          </div>
          <div className="lg:col-span-3">
            {mutualLoading ? <p className="rounded-2xl border border-primary/[0.08] bg-white p-6 text-center text-sm text-primary-muted">{t("loading")}</p> : null}
            {mutualError ? <p className="rounded-2xl border border-rose-100 bg-rose-50 p-4 text-sm text-rose-700">{mutualError}</p> : null}
            {mutual && mutual.alignments.length === 0 && !mutualLoading ? (
              <div className="rounded-3xl border border-dashed border-primary/15 bg-white p-8 text-center">
                <Heart className="mx-auto h-8 w-8 text-primary/30" />
                <p className="mt-3 font-medium text-primary">{t("mutual.emptyTitle")}</p>
                <p className="mt-1 text-sm text-primary-muted">{t("mutual.emptyHint")}</p>
              </div>
            ) : null}
            <div className="space-y-3">
              {mutual?.alignments.map((alignment) => (
                <div key={alignment.dateOn} className="flex items-center gap-4 rounded-2xl border border-primary/[0.08] bg-white p-4 shadow-sm">
                  <ScoreRing score={alignment.score} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-primary">{new Date(`${alignment.dateOn}T00:00:00`).toLocaleDateString(undefined, { dateStyle: "long" })}</p>
                    <p className={`mt-0.5 inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${alignment.verdict === "aligned" ? "bg-emerald-50 text-emerald-700" : alignment.verdict === "mixed" ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700"}`}>
                      {t(`verdict.${alignment.verdict}`)}
                    </p>
                    <p className="mt-1 text-[11px] text-primary/60">{t("mutual.deltas", { mood: alignment.moodDiff, energy: alignment.energyDiff, spark: alignment.sparkDiff })}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}
    </main>
  );
}
