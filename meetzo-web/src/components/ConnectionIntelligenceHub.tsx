"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import ConnectionReadiness from "@/components/ConnectionReadiness";
import { apiFetch } from "@/lib/database";
import {
  Activity,
  Brain,
  Check,
  Clock,
  Compass,
  Copy,
  HeartHandshake,
  Loader2,
  MessageCircle,
  RefreshCw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";

type TabId = "overview" | "values" | "personality" | "pulse" | "pacing";

type ValuesQuestion = {
  id: string;
  dimension: "family" | "lifestyle" | "communication" | "ambition" | "affection" | "conflict";
  position: number;
};

type ValuesMePayload = {
  completed: boolean;
  answers?: Record<string, number>;
  dimensions?: Record<string, number>;
  overall?: number;
  archetype?: string;
  updatedAt?: string;
};

type PersonalityQuestion = {
  id: string;
  trait: "openness" | "conscientiousness" | "extraversion" | "agreeableness" | "neuroticism";
  reverse: boolean;
};

type PersonalityCatalog = {
  questions: PersonalityQuestion[];
  attachmentStyles: string[];
  loveLanguages: string[];
  communicationStyles: string[];
  conflictStyles: string[];
};

type PersonalityProfile = {
  extraversion: number;
  agreeableness: number;
  conscientiousness: number;
  neuroticism: number;
  openness: number;
  attachment_style: string;
  love_language_primary: string;
  love_language_secondary: string;
  communication_style: string;
  conflict_style: string;
  mbti_type: string | null;
  completed_at?: string;
};

type PersonalityInsight = {
  id: string;
  insight_type: string;
  title: string;
  content: string;
  strength: string;
  is_read: number;
  created_at: string;
};

type GhostingItem = {
  matchId: string;
  partnerUid: string;
  daysSilent: number;
  lastSender: "me" | "partner";
  myMessages: number;
  theirMessages: number;
  risk: "high" | "elevated" | "watch" | "stable";
  suggestedOpener: string;
};

type PulseInsights = {
  totalMatches: number;
  activeThreads: number;
  balancedThreads: number;
  quietThreads: number;
  avgReciprocity: number;
  overallMomentumScore: number;
  recentNudges30d: number;
  slowDatingActive: boolean;
  topTip: string;
};

type SlowDatingPayload = {
  preferences: {
    enabled: boolean;
    maxNewConversationsPerWeek: number;
    minDaysBetweenNewMatches: number;
    updatedAt: string | null;
  };
  status: {
    newConversationsThisWeek: number;
    remainingThisWeek: number;
    overBudget: boolean;
  };
};

type SummaryPayload = {
  quiz: { completed: boolean; archetype?: string; updatedAt?: string };
  readiness: { latestScore: number; archetype: string; createdAt: string } | null;
  compatibilityReports: number;
  slowDating: SlowDatingPayload;
};

type MatchOption = {
  id: string;
  partnerUid?: string;
  partnerName?: string;
  partner?: string;
  users?: string[];
};

type CompatibilityReport = {
  overall: number;
  valuesAlignment: number | null;
  interestsAlignment: number;
  personalityCompatibility?: {
    score: number;
    bigFiveSimilarity: number;
    attachmentSynergy: number;
    loveLanguageMatch: boolean;
    myMbti: string | null;
    partnerMbti: string | null;
  } | null;
  sharedInterests: string[];
  dimensions: Array<{ dimension: string; alignment: number }>;
  strengths: string[];
  watchouts: string[];
  actionableTips?: string[];
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(path, init);
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "request_failed");
  return data;
}

export default function ConnectionIntelligenceHub() {
  const t = useTranslations("connectionIntelligence");
  const tc = useTranslations("common");
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [tab, setTab] = useState<TabId>("overview");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [summary, setSummary] = useState<SummaryPayload | null>(null);
  const [pulseInsights, setPulseInsights] = useState<PulseInsights | null>(null);

  const [valuesQuestions, setValuesQuestions] = useState<ValuesQuestion[]>([]);
  const [valuesMe, setValuesMe] = useState<ValuesMePayload | null>(null);
  const [valuesDraft, setValuesDraft] = useState<Record<string, number>>({});

  const [personalityCatalog, setPersonalityCatalog] = useState<PersonalityCatalog | null>(null);
  const [personalityProfile, setPersonalityProfile] = useState<PersonalityProfile | null>(null);
  const [personalityInsights, setPersonalityInsights] = useState<PersonalityInsight[]>([]);
  const [personalityAnswers, setPersonalityAnswers] = useState<Record<string, number>>({});
  const [attachmentStyle, setAttachmentStyle] = useState("secure");
  const [lovePrimary, setLovePrimary] = useState("quality_time");
  const [loveSecondary, setLoveSecondary] = useState("words_of_affirmation");
  const [commStyle, setCommStyle] = useState("direct");
  const [conflictStyle, setConflictStyle] = useState("collaborative");

  const [ghostingItems, setGhostingItems] = useState<GhostingItem[]>([]);
  const [stableCount, setStableCount] = useState(0);
  const [copiedMatchId, setCopiedMatchId] = useState("");

  const [slowPrefs, setSlowPrefs] = useState({
    enabled: false,
    maxNewConversationsPerWeek: 3,
    minDaysBetweenNewMatches: 2,
  });
  const [slowStatus, setSlowStatus] = useState<SlowDatingPayload["status"] | null>(null);

  const [matches, setMatches] = useState<MatchOption[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState("");
  const [compatReport, setCompatReport] = useState<CompatibilityReport | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [
        summaryRes,
        pulseRes,
        vqRes,
        vMeRes,
        pCatRes,
        pInsightsRes,
        ghostRes,
        slowRes,
        matchesRes,
      ] = await Promise.all([
        request<SummaryPayload>("/api/connection/summary"),
        request<PulseInsights>("/api/connection/pulse-insights"),
        request<{ questions: ValuesQuestion[] }>("/api/connection/values-quiz/questions"),
        request<ValuesMePayload>("/api/connection/values-quiz/me"),
        request<PersonalityCatalog>("/api/personality/questions"),
        request<PersonalityInsight[]>("/api/personality/insights?limit=12"),
        request<{ conversations: GhostingItem[]; stableCount: number }>("/api/connection/ghosting"),
        request<SlowDatingPayload>("/api/connection/slow-dating"),
        request<MatchOption[]>("/api/matches"),
      ]);

      setSummary(summaryRes);
      setPulseInsights(pulseRes);
      setValuesQuestions(vqRes.questions || []);
      setValuesMe(vMeRes);
      if (vMeRes.answers) setValuesDraft(vMeRes.answers);

      setPersonalityCatalog(pCatRes);
      setPersonalityInsights(Array.isArray(pInsightsRes) ? pInsightsRes : []);

      // Load existing personality assessment separately because 404 means not taken yet
      const pMeRes = await apiFetch("/api/personality/me");
      if (pMeRes.ok) {
        const pData = (await pMeRes.json()) as PersonalityProfile;
        setPersonalityProfile(pData);
        if (pData.attachment_style) setAttachmentStyle(pData.attachment_style);
        if (pData.love_language_primary) setLovePrimary(pData.love_language_primary);
        if (pData.love_language_secondary) setLoveSecondary(pData.love_language_secondary);
        if (pData.communication_style) setCommStyle(pData.communication_style);
        if (pData.conflict_style) setConflictStyle(pData.conflict_style);
      } else {
        setPersonalityProfile(null);
      }

      setGhostingItems(ghostRes.conversations || []);
      setStableCount(Number(ghostRes.stableCount || 0));

      setSlowPrefs({
        enabled: Boolean(slowRes.preferences.enabled),
        maxNewConversationsPerWeek: slowRes.preferences.maxNewConversationsPerWeek,
        minDaysBetweenNewMatches: slowRes.preferences.minDaysBetweenNewMatches,
      });
      setSlowStatus(slowRes.status);

      const safeMatches = Array.isArray(matchesRes) ? matchesRes : [];
      setMatches(safeMatches);
      if (safeMatches.length > 0 && !selectedMatchId) {
        setSelectedMatchId(safeMatches[0].id);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : t("loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [selectedMatchId, t]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace("/auth?returnUrl=/connection-intelligence");
      return;
    }
    void loadAll();
  }, [authLoading, user, router, loadAll]);

  const submitValuesQuiz = async () => {
    if (valuesQuestions.length === 0) return;
    const answers = valuesQuestions.map((q) => ({ id: q.id, value: valuesDraft[q.id] || 0 }));
    if (answers.some((a) => a.value < 1 || a.value > 4)) {
      setError(t("valuesIncomplete"));
      return;
    }
    setBusy("values");
    setError("");
    setNotice("");
    try {
      await request("/api/connection/values-quiz", {
        method: "PUT",
        body: JSON.stringify({ answers }),
      });
      setNotice(t("valuesSaved"));
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("saveFailed"));
    } finally {
      setBusy("");
    }
  };

  const submitPersonality = async () => {
    if (!personalityCatalog) return;
    setBusy("personality");
    setError("");
    setNotice("");
    try {
      const answeredCount = Object.keys(personalityAnswers).length;
      const payload =
        answeredCount === personalityCatalog.questions.length
          ? {
              answers: personalityAnswers,
              attachment_style: attachmentStyle,
              love_language_primary: lovePrimary,
              love_language_secondary: loveSecondary,
              communication_style: commStyle,
              conflict_style: conflictStyle,
            }
          : {
              extraversion: personalityProfile?.extraversion ?? 60,
              agreeableness: personalityProfile?.agreeableness ?? 70,
              conscientiousness: personalityProfile?.conscientiousness ?? 65,
              neuroticism: personalityProfile?.neuroticism ?? 35,
              openness: personalityProfile?.openness ?? 75,
              attachment_style: attachmentStyle,
              love_language_primary: lovePrimary,
              love_language_secondary: loveSecondary,
              communication_style: commStyle,
              conflict_style: conflictStyle,
            };

      await request("/api/personality/assessment", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setNotice(t("personalitySaved"));
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("saveFailed"));
    } finally {
      setBusy("");
    }
  };

  const markInsightRead = async (id: string) => {
    try {
      await request(`/api/personality/insights/${encodeURIComponent(id)}/read`, {
        method: "PATCH",
        body: "{}",
      });
      setPersonalityInsights((prev) =>
        prev.map((item) => (item.id === id ? { ...item, is_read: 1 } : item)),
      );
    } catch {
      /* ignore silent read mark errors */
    }
  };

  const sendNudge = async (item: GhostingItem) => {
    setBusy(`nudge:${item.matchId}`);
    setError("");
    setNotice("");
    try {
      const res = await request<{ ok: boolean; message: string }>(
        `/api/connection/ghosting/${encodeURIComponent(item.matchId)}/nudge`,
        { method: "POST", body: "{}" },
      );
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(res.message || item.suggestedOpener).catch(() => {});
      }
      setCopiedMatchId(item.matchId);
      setNotice(t("nudgeRecorded"));
    } catch (e) {
      setError(e instanceof Error ? e.message : t("saveFailed"));
    } finally {
      setBusy("");
    }
  };

  const saveSlowDating = async () => {
    setBusy("slow");
    setError("");
    setNotice("");
    try {
      const res = await request<SlowDatingPayload>("/api/connection/slow-dating", {
        method: "PUT",
        body: JSON.stringify(slowPrefs),
      });
      setSlowStatus(res.status);
      setNotice(t("slowSaved"));
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("saveFailed"));
    } finally {
      setBusy("");
    }
  };

  const loadCompatibility = async (matchId: string) => {
    if (!matchId) return;
    setBusy("compat");
    setError("");
    try {
      const report = await request<CompatibilityReport>(
        `/api/connection/compatibility/${encodeURIComponent(matchId)}`,
      );
      setCompatReport(report);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("loadFailed"));
    } finally {
      setBusy("");
    }
  };

  const tabs: Array<{ id: TabId; label: string; icon: typeof Compass }> = [
    { id: "overview", label: t("tabs.overview"), icon: Compass },
    { id: "values", label: t("tabs.values"), icon: HeartHandshake },
    { id: "personality", label: t("tabs.personality"), icon: Brain },
    { id: "pulse", label: t("tabs.pulse"), icon: Activity },
    { id: "pacing", label: t("tabs.pacing"), icon: SlidersHorizontal },
  ];

  if (authLoading || loading) {
    return (
      <main className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 pb-28 pt-6 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary/50">{t("eyebrow")}</p>
          <h1 className="mt-1 text-2xl font-bold text-primary sm:text-3xl">{t("title")}</h1>
          <p className="mt-1 max-w-2xl text-sm text-primary-muted">{t("subtitle")}</p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex min-h-10 items-center gap-2 rounded-full border border-black/10 bg-surface px-4 text-sm font-semibold text-primary hover:bg-black/5"
        >
          <RefreshCw size={15} />
          {tc("retry")}
        </button>
      </header>

      {error ? (
        <p role="alert" className="rounded-2xl bg-rose-50 p-3.5 text-sm text-rose-800">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-2xl bg-emerald-50 p-3.5 text-sm text-emerald-800">
          {notice}
        </p>
      ) : null}

      <nav className="flex gap-2 overflow-x-auto pb-1" aria-label={t("title")}>
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors ${
              tab === id
                ? "bg-primary text-white shadow-xs"
                : "border border-black/10 bg-surface text-primary hover:bg-black/5"
            }`}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </nav>

      {tab === "overview" && (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-black/[0.07] bg-surface p-4">
              <p className="text-xs text-primary-muted">{t("cards.valuesArchetype")}</p>
              <p className="mt-1 text-lg font-bold text-primary">
                {summary?.quiz.completed && summary.quiz.archetype
                  ? t(`dimensions.${summary.quiz.archetype}`)
                  : t("cards.notStarted")}
              </p>
            </div>
            <div className="rounded-2xl border border-black/[0.07] bg-surface p-4">
              <p className="text-xs text-primary-muted">{t("cards.momentumScore")}</p>
              <p className="mt-1 text-lg font-bold text-primary">
                {pulseInsights ? `${pulseInsights.overallMomentumScore}%` : "0%"}
              </p>
            </div>
            <div className="rounded-2xl border border-black/[0.07] bg-surface p-4">
              <p className="text-xs text-primary-muted">{t("cards.readinessScore")}</p>
              <p className="mt-1 text-lg font-bold text-primary">
                {summary?.readiness ? `${summary.readiness.latestScore}%` : t("cards.notStarted")}
              </p>
            </div>
            <div className="rounded-2xl border border-black/[0.07] bg-surface p-4">
              <p className="text-xs text-primary-muted">{t("cards.weeklyBudget")}</p>
              <p className="mt-1 text-lg font-bold text-primary">
                {slowStatus
                  ? `${slowStatus.newConversationsThisWeek}/${slowPrefs.maxNewConversationsPerWeek}`
                  : "0/3"}
              </p>
            </div>
          </div>

          {pulseInsights && (
            <div className="rounded-2xl border border-amber-200/70 bg-amber-50/70 p-4">
              <div className="flex items-start gap-3">
                <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                <div>
                  <h2 className="text-sm font-bold text-primary">{t("pulseTipHeading")}</h2>
                  <p className="mt-1 text-sm text-primary-muted">{pulseInsights.topTip}</p>
                </div>
              </div>
            </div>
          )}

          <ConnectionReadiness />
        </div>
      )}

      {tab === "values" && (
        <section className="space-y-5 rounded-2xl border border-black/[0.07] bg-surface p-5">
          <div>
            <h2 className="text-lg font-bold text-primary">{t("valuesHeading")}</h2>
            <p className="mt-1 text-sm text-primary-muted">{t("valuesDesc")}</p>
          </div>

          {valuesMe?.completed && valuesMe.dimensions && (
            <div className="space-y-3 rounded-2xl bg-primary/5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-bold text-primary">
                  {t("valuesArchetypeLabel", {
                    archetype: valuesMe.archetype ? t(`dimensions.${valuesMe.archetype}`) : "",
                  })}
                </p>
                <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-primary">
                  {valuesMe.overall ?? 0}%
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {Object.entries(valuesMe.dimensions).map(([dim, score]) => (
                  <div key={dim} className="space-y-1">
                    <div className="flex justify-between text-xs font-medium text-primary">
                      <span>{t(`dimensions.${dim}`)}</span>
                      <span>{score}%</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-black/10">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${score}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="text-xs text-primary-muted">{t("valuesScaleHint")}</p>
          <ol className="space-y-4">
            {valuesQuestions.map((q) => (
              <li key={q.id} className="rounded-xl border border-black/[0.06] p-3.5">
                <p className="text-sm font-medium text-primary">{t(`valuesQuestions.${q.id}`)}</p>
                <div className="mt-2.5 flex items-center gap-2">
                  {([1, 2, 3, 4] as const).map((score) => (
                    <button
                      key={score}
                      type="button"
                      onClick={() => setValuesDraft((prev) => ({ ...prev, [q.id]: score }))}
                      className={`min-h-10 min-w-10 rounded-full border text-sm font-semibold transition-colors ${
                        valuesDraft[q.id] === score
                          ? "border-primary bg-primary text-white"
                          : "border-black/15 text-primary hover:bg-black/5"
                      }`}
                    >
                      {score}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ol>

          <button
            type="button"
            disabled={busy === "values"}
            onClick={() => void submitValuesQuiz()}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy === "values" ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
            {t("saveValues")}
          </button>
        </section>
      )}

      {tab === "personality" && (
        <div className="space-y-5">
          {personalityProfile && (
            <section className="space-y-4 rounded-2xl border border-black/[0.07] bg-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-primary">{t("personalityProfileHeading")}</h2>
                  <p className="text-xs text-primary-muted">
                    {t("mbtiLabel", { mbti: personalityProfile.mbti_type || "ENFJ" })}
                  </p>
                </div>
                <span className="rounded-full bg-purple-100 px-3 py-1 text-xs font-bold text-purple-800">
                  {personalityProfile.mbti_type || "ENFJ"}
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  { key: "openness", val: personalityProfile.openness },
                  { key: "conscientiousness", val: personalityProfile.conscientiousness },
                  { key: "extraversion", val: personalityProfile.extraversion },
                  { key: "agreeableness", val: personalityProfile.agreeableness },
                  { key: "neuroticism", val: personalityProfile.neuroticism },
                ].map((item) => (
                  <div key={item.key} className="rounded-xl border border-black/[0.06] p-3">
                    <div className="flex justify-between text-xs font-semibold text-primary">
                      <span>{t(`traits.${item.key}`)}</span>
                      <span>{Math.round(item.val)}/100</span>
                    </div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-black/10">
                      <div className="h-full rounded-full bg-purple-600" style={{ width: `${item.val}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {personalityInsights.length > 0 && (
            <section className="space-y-3 rounded-2xl border border-black/[0.07] bg-surface p-5">
              <h2 className="text-base font-bold text-primary">{t("insightsHeading")}</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {personalityInsights.map((insight) => (
                  <article
                    key={insight.id}
                    className={`rounded-xl border p-3.5 ${
                      insight.is_read ? "border-black/[0.06] bg-black/[0.02]" : "border-purple-200 bg-purple-50/50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-bold text-primary">{insight.title}</h3>
                      {!insight.is_read && (
                        <button
                          type="button"
                          onClick={() => void markInsightRead(insight.id)}
                          className="shrink-0 rounded-full border border-black/10 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-primary"
                        >
                          {t("markRead")}
                        </button>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-primary-muted">{insight.content}</p>
                  </article>
                ))}
              </div>
            </section>
          )}

          {personalityCatalog && (
            <section className="space-y-4 rounded-2xl border border-black/[0.07] bg-surface p-5">
              <div>
                <h2 className="text-lg font-bold text-primary">{t("personalityAssessmentHeading")}</h2>
                <p className="mt-1 text-sm text-primary-muted">{t("personalityAssessmentDesc")}</p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold text-primary">
                  {t("attachmentLabel")}
                  <select
                    value={attachmentStyle}
                    onChange={(e) => setAttachmentStyle(e.target.value)}
                    className="mt-1 min-h-10 w-full rounded-xl border border-black/10 bg-surface px-3 text-sm"
                  >
                    {personalityCatalog.attachmentStyles.map((item) => (
                      <option key={item} value={item}>{t(`enums.${item}`)}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-semibold text-primary">
                  {t("lovePrimaryLabel")}
                  <select
                    value={lovePrimary}
                    onChange={(e) => setLovePrimary(e.target.value)}
                    className="mt-1 min-h-10 w-full rounded-xl border border-black/10 bg-surface px-3 text-sm"
                  >
                    {personalityCatalog.loveLanguages.map((item) => (
                      <option key={item} value={item}>{t(`enums.${item}`)}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-semibold text-primary">
                  {t("loveSecondaryLabel")}
                  <select
                    value={loveSecondary}
                    onChange={(e) => setLoveSecondary(e.target.value)}
                    className="mt-1 min-h-10 w-full rounded-xl border border-black/10 bg-surface px-3 text-sm"
                  >
                    {personalityCatalog.loveLanguages.map((item) => (
                      <option key={item} value={item}>{t(`enums.${item}`)}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-semibold text-primary">
                  {t("conflictLabel")}
                  <select
                    value={conflictStyle}
                    onChange={(e) => setConflictStyle(e.target.value)}
                    className="mt-1 min-h-10 w-full rounded-xl border border-black/10 bg-surface px-3 text-sm"
                  >
                    {personalityCatalog.conflictStyles.map((item) => (
                      <option key={item} value={item}>{t(`enums.${item}`)}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="space-y-3">
                {personalityCatalog.questions.map((q) => (
                  <div key={q.id} className="rounded-xl border border-black/[0.06] p-3">
                    <p className="text-sm font-medium text-primary">{t(`personalityQuestions.${q.id}`)}</p>
                    <div className="mt-2 flex gap-2">
                      {([1, 2, 3, 4, 5] as const).map((score) => (
                        <button
                          key={score}
                          type="button"
                          onClick={() => setPersonalityAnswers((prev) => ({ ...prev, [q.id]: score }))}
                          className={`min-h-9 min-w-9 rounded-full border text-xs font-bold ${
                            personalityAnswers[q.id] === score
                              ? "border-primary bg-primary text-white"
                              : "border-black/15 text-primary hover:bg-black/5"
                          }`}
                        >
                          {score}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="button"
                disabled={busy === "personality"}
                onClick={() => void submitPersonality()}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy === "personality" ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
                {t("savePersonality")}
              </button>
            </section>
          )}
        </div>
      )}

      {tab === "pulse" && (
        <div className="space-y-5">
          {pulseInsights && (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-black/[0.07] bg-surface p-4">
                <p className="text-xs text-primary-muted">{t("pulseMetrics.activeThreads")}</p>
                <p className="mt-1 text-xl font-bold text-primary">
                  {pulseInsights.activeThreads} / {pulseInsights.totalMatches}
                </p>
              </div>
              <div className="rounded-2xl border border-black/[0.07] bg-surface p-4">
                <p className="text-xs text-primary-muted">{t("pulseMetrics.reciprocity")}</p>
                <p className="mt-1 text-xl font-bold text-primary">{pulseInsights.avgReciprocity}%</p>
              </div>
              <div className="rounded-2xl border border-black/[0.07] bg-surface p-4">
                <p className="text-xs text-primary-muted">{t("pulseMetrics.stableThreads")}</p>
                <p className="mt-1 text-xl font-bold text-primary">{stableCount}</p>
              </div>
            </div>
          )}

          <section className="space-y-4 rounded-2xl border border-black/[0.07] bg-surface p-5">
            <div>
              <h2 className="text-lg font-bold text-primary">{t("ghostingHeading")}</h2>
              <p className="mt-1 text-sm text-primary-muted">{t("ghostingDesc")}</p>
            </div>

            {ghostingItems.length === 0 ? (
              <div className="rounded-xl bg-emerald-50/70 p-4 text-sm text-emerald-900">
                {t("ghostingEmpty")}
              </div>
            ) : (
              <div className="space-y-3">
                {ghostingItems.map((item) => (
                  <article key={item.matchId} className="space-y-2 rounded-xl border border-black/[0.07] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Clock size={15} className="text-primary-muted" />
                        <span className="text-sm font-bold text-primary">
                          {t("silentDays", { days: item.daysSilent })}
                        </span>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          item.risk === "high"
                            ? "bg-rose-100 text-rose-800"
                            : item.risk === "elevated"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-sky-100 text-sky-800"
                        }`}
                      >
                        {t(`risk.${item.risk}`)}
                      </span>
                    </div>
                    <p className="rounded-lg bg-black/[0.03] p-2.5 text-xs text-primary">
                      {item.suggestedOpener}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy === `nudge:${item.matchId}`}
                        onClick={() => void sendNudge(item)}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {copiedMatchId === item.matchId ? <Copy size={13} /> : <Send size={13} />}
                        {t("copyNudge")}
                      </button>
                      <button
                        type="button"
                        onClick={() => router.push(`/chat?matchId=${encodeURIComponent(item.matchId)}` as never)}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-black/15 px-4 text-xs font-semibold text-primary"
                      >
                        <MessageCircle size={13} />
                        {t("openChat")}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === "pacing" && (
        <div className="space-y-5">
          <section className="space-y-4 rounded-2xl border border-black/[0.07] bg-surface p-5">
            <div>
              <h2 className="text-lg font-bold text-primary">{t("slowHeading")}</h2>
              <p className="mt-1 text-sm text-primary-muted">{t("slowDesc")}</p>
            </div>
            <label className="flex items-center gap-3 text-sm font-semibold text-primary">
              <input
                type="checkbox"
                checked={slowPrefs.enabled}
                onChange={(e) => setSlowPrefs((p) => ({ ...p, enabled: e.target.checked }))}
                className="h-4 w-4 accent-primary"
              />
              {t("slowToggle")}
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-xs font-semibold text-primary">
                {t("slowMaxWeek", { count: slowPrefs.maxNewConversationsPerWeek })}
                <input
                  type="range"
                  min={1}
                  max={21}
                  value={slowPrefs.maxNewConversationsPerWeek}
                  onChange={(e) =>
                    setSlowPrefs((p) => ({ ...p, maxNewConversationsPerWeek: Number(e.target.value) }))
                  }
                  className="mt-2 block w-full accent-primary"
                />
              </label>
              <label className="text-xs font-semibold text-primary">
                {t("slowMinDays", { days: slowPrefs.minDaysBetweenNewMatches })}
                <input
                  type="range"
                  min={0}
                  max={14}
                  value={slowPrefs.minDaysBetweenNewMatches}
                  onChange={(e) =>
                    setSlowPrefs((p) => ({ ...p, minDaysBetweenNewMatches: Number(e.target.value) }))
                  }
                  className="mt-2 block w-full accent-primary"
                />
              </label>
            </div>
            <button
              type="button"
              disabled={busy === "slow"}
              onClick={() => void saveSlowDating()}
              className="inline-flex min-h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {busy === "slow" ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
              {t("saveSlow")}
            </button>
          </section>

          <section className="space-y-4 rounded-2xl border border-black/[0.07] bg-surface p-5">
            <div>
              <h2 className="text-lg font-bold text-primary">{t("compatHeading")}</h2>
              <p className="mt-1 text-sm text-primary-muted">{t("compatDesc")}</p>
            </div>

            {matches.length === 0 ? (
              <p className="text-sm text-primary-muted">{t("noMatches")}</p>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={selectedMatchId}
                  onChange={(e) => setSelectedMatchId(e.target.value)}
                  className="min-h-10 flex-1 rounded-xl border border-black/15 bg-surface px-3 text-sm text-primary"
                >
                  {matches.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.partnerName || m.partner || m.id}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busy === "compat" || !selectedMatchId}
                  onClick={() => void loadCompatibility(selectedMatchId)}
                  className="inline-flex min-h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {busy === "compat" ? <Loader2 size={15} className="animate-spin" /> : <ShieldCheck size={15} />}
                  {t("runCompatibility")}
                </button>
              </div>
            )}

            {compatReport && (
              <div className="space-y-4 rounded-2xl bg-primary/5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-base font-bold text-primary">{t("overallCompatibility")}</p>
                  <span className="rounded-full bg-primary px-3.5 py-1 text-sm font-bold text-white">
                    {compatReport.overall}%
                  </span>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-xl bg-white p-3">
                    <p className="text-xs text-primary-muted">{t("interestsMatch")}</p>
                    <p className="text-base font-bold text-primary">{compatReport.interestsAlignment}%</p>
                  </div>
                  <div className="rounded-xl bg-white p-3">
                    <p className="text-xs text-primary-muted">{t("valuesMatch")}</p>
                    <p className="text-base font-bold text-primary">
                      {compatReport.valuesAlignment !== null ? `${compatReport.valuesAlignment}%` : t("cards.notStarted")}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white p-3">
                    <p className="text-xs text-primary-muted">{t("personalityMatch")}</p>
                    <p className="text-base font-bold text-primary">
                      {compatReport.personalityCompatibility ? `${compatReport.personalityCompatibility.score}%` : t("cards.notStarted")}
                    </p>
                  </div>
                </div>
                {compatReport.actionableTips && compatReport.actionableTips.length > 0 && (
                  <ul className="list-disc space-y-1 pl-5 text-xs text-primary">
                    {compatReport.actionableTips.map((tip, idx) => (
                      <li key={idx}>{tip}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
