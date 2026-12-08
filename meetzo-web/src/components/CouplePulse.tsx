"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Activity,
  Check,
  CheckCircle2,
  Heart,
  Loader2,
  Lock,
  MessageCircle,
  RefreshCw,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
} from "lucide-react";

import { getApiUrl } from "@/lib/api";
import { apiFetch } from "@/lib/database";

const DIMENSION_KEYS = [
  "connection",
  "communication",
  "trust",
  "support",
  "fun",
  "growth",
] as const;

type DimensionKey = (typeof DIMENSION_KEYS)[number];
type PulseStatus = "needs_input" | "waiting_partner" | "ready";
type PulseTrend = "new" | "improving" | "steady" | "declining";
type ActionStatus = "open" | "completed";
type DimensionScore = {
  mine: number | null;
  partner: number | null;
  average: number | null;
  gap: number | null;
};

type PulseEntry = {
  id?: string;
  period?: string;
  createdAt?: string;
  shareWithPartner?: boolean;
  dimensions?: Partial<Record<DimensionKey, number | null>>;
  connection?: number | null;
  communication?: number | null;
  trust?: number | null;
  support?: number | null;
  fun?: number | null;
  growth?: number | null;
};

type Reflection = {
  gratitude: string | null;
  concern: string | null;
};

type ConversationStarter = {
  id: string;
  category: string;
  title: string;
  description: string;
  priority: string;
};

type PulseAction = {
  id: string;
  category: string;
  title: string;
  description: string;
  assignedTo: string;
  status: ActionStatus;
  completedAt: string | null;
};

type HistoryItem = {
  period: string;
  score: number | null;
  participantCount: number;
  createdAt: string;
};

type PulseData = {
  period: string;
  status: PulseStatus;
  score: number | null;
  trend: PulseTrend;
  dimensions: Record<DimensionKey, DimensionScore>;
  mine: PulseEntry | null;
  partner: PulseEntry | null;
  reflections: {
    mine: Reflection | null;
    partner: Reflection | null;
  };
  conversationStarters: ConversationStarter[];
  actions: PulseAction[];
  history: HistoryItem[];
};

type CompleteScores = Record<DimensionKey, number>;
type FormState = {
  scores: Record<DimensionKey, number | null>;
  gratitude: string;
  concern: string;
  privateNote: string;
  shareWithPartner: boolean;
};

type CouplePulseProps = {
  spaceId: string;
  readOnly?: boolean;
};

type OwnedPulse = {
  spaceId: string;
  data: PulseData;
};

const EMPTY_DIMENSION: DimensionScore = {
  mine: null,
  partner: null,
  average: null,
  gap: null,
};

const INITIAL_SCORES: Record<DimensionKey, number | null> = {
  connection: null,
  communication: null,
  trust: null,
  support: null,
  fun: null,
  growth: null,
};

const INITIAL_FORM: FormState = {
  scores: { ...INITIAL_SCORES },
  gratitude: "",
  concern: "",
  privateNote: "",
  shareWithPartner: false,
};

function hasCompleteScores(scores: FormState["scores"]): scores is CompleteScores {
  return DIMENSION_KEYS.every((key) => {
    const score = scores[key];
    return typeof score === "number" && score >= 1 && score <= 5;
  });
}

function entryScore(entry: PulseEntry | null, key: DimensionKey): number | null {
  if (!entry) return null;
  const nested = entry.dimensions?.[key];
  if (typeof nested === "number" && nested >= 1 && nested <= 5) return nested;
  const direct = entry[key];
  return typeof direct === "number" && direct >= 1 && direct <= 5 ? direct : null;
}

function normalizePulse(data: PulseData): PulseData {
  const dimensions = {} as Record<DimensionKey, DimensionScore>;
  for (const key of DIMENSION_KEYS) {
    dimensions[key] = data.dimensions?.[key] || EMPTY_DIMENSION;
  }

  return {
    ...data,
    dimensions,
    mine: data.mine || null,
    partner: data.partner || null,
    reflections: {
      mine: data.reflections?.mine || null,
      partner: data.reflections?.partner || null,
    },
    conversationStarters: Array.isArray(data.conversationStarters) ? data.conversationStarters : [],
    actions: Array.isArray(data.actions) ? data.actions : [],
    history: Array.isArray(data.history) ? data.history : [],
  };
}

async function pulseRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(getApiUrl(path), init);
  const body = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(body.error || "request_failed");
  return body;
}

export default function CouplePulse({ spaceId, readOnly = false }: CouplePulseProps) {
  const t = useTranslations("couple.pulse");
  const locale = useLocale();
  const [ownedPulse, setOwnedPulse] = useState<OwnedPulse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [actionError, setActionError] = useState(false);
  const [busyKey, setBusyKey] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState<FormState>(INITIAL_FORM);

  const generationRef = useRef(0);
  const requestIdRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);

  const pulse = ownedPulse?.spaceId === spaceId ? ownedPulse.data : null;
  const numberFormatter = useMemo(
    () => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }),
    [locale],
  );
  const dateFormatter = useMemo(
    () => new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric" }),
    [locale],
  );

  const dimensionLabels = useMemo<Record<DimensionKey, string>>(() => ({
    connection: t("dimensions.connection"),
    communication: t("dimensions.communication"),
    trust: t("dimensions.trust"),
    support: t("dimensions.support"),
    fun: t("dimensions.fun"),
    growth: t("dimensions.growth"),
  }), [t]);

  const trendLabels = useMemo<Record<PulseTrend, string>>(() => ({
    new: t("trends.new"),
    improving: t("trends.improving"),
    steady: t("trends.steady"),
    declining: t("trends.declining"),
  }), [t]);

  const priorityLabels = useMemo<Record<string, string>>(() => ({
    high: t("priorities.high"),
    medium: t("priorities.medium"),
    low: t("priorities.low"),
  }), [t]);

  const assignedLabels = useMemo<Record<string, string>>(() => ({
    me: t("assignedTo.mine"),
    mine: t("assignedTo.mine"),
    partner: t("assignedTo.partner"),
    both: t("assignedTo.both"),
    shared: t("assignedTo.both"),
  }), [t]);

  const loadPulse = useCallback(async (silent = false) => {
    const generation = generationRef.current;
    const requestId = ++requestIdRef.current;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    if (!silent) {
      setLoading(true);
      setLoadError(false);
    }

    try {
      const result = await pulseRequest<PulseData>(
        `/api/couple/spaces/${encodeURIComponent(spaceId)}/pulse?periods=8`,
        { signal: controller.signal },
      );
      if (generation !== generationRef.current || requestId !== requestIdRef.current) return;

      const normalized = normalizePulse(result);
      setOwnedPulse({ spaceId, data: normalized });
      setLoadError(false);

      if (normalized.status === "needs_input") {
        const loadedScores = { ...INITIAL_SCORES };
        for (const key of DIMENSION_KEYS) {
          const score = entryScore(normalized.mine, key);
          if (score !== null) loadedScores[key] = score;
        }
        setForm((current) => ({
          ...current,
          scores: loadedScores,
          shareWithPartner: normalized.mine?.shareWithPartner ?? current.shareWithPartner,
        }));
      }
    } catch {
      if (generation !== generationRef.current || requestId !== requestIdRef.current) return;
      if (!silent) setLoadError(true);
    } finally {
      if (generation === generationRef.current && requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [spaceId]);

  useEffect(() => {
    generationRef.current += 1;
    requestIdRef.current += 1;
    controllerRef.current?.abort();
    setOwnedPulse(null);
    setLoadError(false);
    setSaveError(false);
    setActionError(false);
    setBusyKey("");
    setNotice("");
    setForm({ ...INITIAL_FORM, scores: { ...INITIAL_SCORES } });

    if (!spaceId) {
      setLoading(false);
      return;
    }

    void loadPulse();

    return () => {
      generationRef.current += 1;
      requestIdRef.current += 1;
      controllerRef.current?.abort();
    };
  }, [spaceId, loadPulse]);

  const setScore = (key: DimensionKey, score: number) => {
    setForm((current) => ({
      ...current,
      scores: { ...current.scores, [key]: score },
    }));
  };

  const saveCheckIn = async () => {
    if (!pulse || readOnly || busyKey || !hasCompleteScores(form.scores)) return;
    const generation = generationRef.current;
    setBusyKey("save");
    setSaveError(false);

    try {
      const result = await pulseRequest<{ entry: PulseEntry; pulse: PulseData }>(
        `/api/couple/spaces/${encodeURIComponent(spaceId)}/pulse`,
        {
          method: "POST",
          body: JSON.stringify({
            connection: form.scores.connection,
            communication: form.scores.communication,
            trust: form.scores.trust,
            support: form.scores.support,
            fun: form.scores.fun,
            growth: form.scores.growth,
            gratitude: form.gratitude.trim(),
            concern: form.concern.trim(),
            privateNote: form.privateNote.trim(),
            shareWithPartner: form.shareWithPartner,
          }),
        },
      );

      if (generation !== generationRef.current) return;
      setOwnedPulse({ spaceId, data: normalizePulse(result.pulse) });
      setNotice(t("saved"));
      setForm({ ...INITIAL_FORM, scores: { ...INITIAL_SCORES } });
      await loadPulse(true);
    } catch {
      if (generation === generationRef.current) setSaveError(true);
    } finally {
      setBusyKey((current) => current === "save" ? "" : current);
    }
  };

  const toggleAction = async (action: PulseAction) => {
    if (!pulse || readOnly || busyKey) return;
    const generation = generationRef.current;
    const nextStatus: ActionStatus = action.status === "completed" ? "open" : "completed";
    const busy = `action:${action.id}`;
    setBusyKey(busy);
    setActionError(false);

    try {
      await pulseRequest(
        `/api/couple/pulse/actions/${encodeURIComponent(action.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ status: nextStatus }),
        },
      );
      if (generation !== generationRef.current) return;

      setOwnedPulse((current) => {
        if (!current || current.spaceId !== spaceId) return current;
        return {
          ...current,
          data: {
            ...current.data,
            actions: current.data.actions.map((item) => item.id === action.id
              ? {
                ...item,
                status: nextStatus,
                completedAt: nextStatus === "completed" ? new Date().toISOString() : null,
              }
              : item),
          },
        };
      });
      await loadPulse(true);
    } catch {
      if (generation === generationRef.current) setActionError(true);
    } finally {
      setBusyKey((current) => current === busy ? "" : current);
    }
  };

  const formatScore = (value: number | null) => value === null
    ? t("notAvailable")
    : `${numberFormatter.format(value)}/5`;

  const formatDate = (value: string) => {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : dateFormatter.format(parsed);
  };

  if (loading) {
    return (
      <div className="mt-3 flex min-h-48 items-center justify-center rounded-[22px] border border-violet-100 bg-white p-6 shadow-sm" aria-live="polite">
        <span className="inline-flex items-center gap-2 text-sm text-slate-700">
          <Loader2 size={18} className="animate-spin text-rose-500" aria-hidden="true" />
          {t("loading")}
        </span>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mt-3 rounded-[22px] border border-rose-100 bg-white p-6 text-center shadow-sm" role="alert">
        <Activity size={24} className="mx-auto text-rose-500" aria-hidden="true" />
        <p className="mt-2 text-sm font-medium text-primary">{t("loadFailed")}</p>
        <button
          type="button"
          onClick={() => void loadPulse()}
          className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#5338a9] px-4 text-xs font-bold text-white hover:bg-[#442887]"
        >
          <RefreshCw size={14} aria-hidden="true" /> {t("retry")}
        </button>
      </div>
    );
  }

  if (!pulse) {
    return (
      <div className="mt-3 rounded-[22px] border border-violet-100 bg-white p-8 text-center shadow-sm">
        <Sparkles size={24} className="mx-auto text-rose-400" aria-hidden="true" />
        <h2 className="mt-3 text-base font-semibold text-primary">{t("emptyTitle")}</h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-700">{t("emptyBody")}</p>
      </div>
    );
  }

  const ready = pulse.status === "ready";
  const statusLabel = pulse.status === "needs_input"
    ? t("status.needsInput")
    : pulse.status === "waiting_partner"
      ? t("status.waitingPartner")
      : t("status.ready");
  const statusDescription = pulse.status === "needs_input"
    ? t("statusDescription.needsInput")
    : pulse.status === "waiting_partner"
      ? t("statusDescription.waitingPartner")
      : t("statusDescription.ready");
  const ownReflection = pulse.reflections.mine;
  const partnerReflection = ready ? pulse.reflections.partner : null;

  const renderReflection = (reflection: Reflection | null, owner: "mine" | "partner") => (
    <div className="rounded-2xl border border-violet-100 bg-surface p-4">
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-700">
        {owner === "mine" ? t("mine") : t("partner")}
      </p>
      {reflection ? (
        <div className="mt-3 space-y-3">
          <div>
            <p className="text-[11px] font-semibold text-rose-600">{t("gratitude")}</p>
            <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-primary">{reflection.gratitude}</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold text-amber-700">{t("concern")}</p>
            <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-primary">{reflection.concern}</p>
          </div>
        </div>
      ) : (
        <p className="mt-2 text-xs text-slate-700">{owner === "partner" && !ready ? t("waiting") : t("noReflection")}</p>
      )}
    </div>
  );

  return (
    <div className="mt-3 space-y-4" aria-busy={loading || Boolean(busyKey)}>
      <section className="rounded-[22px] border border-violet-100 bg-white p-4 shadow-sm sm:p-5" aria-labelledby="couple-pulse-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="couple-pulse-title" className="flex items-center gap-2 text-lg font-black tracking-tight text-primary">
              <Heart size={19} className="text-rose-500" aria-hidden="true" /> {t("title")}
            </h2>
            <p className="mt-1 text-xs text-slate-700">{t("subtitle")}</p>
          </div>
          <span className="rounded-full bg-violet-50 px-3 py-1 text-[10px] font-bold text-violet-950">
            {t("periodLabel", { period: pulse.period })}
          </span>
        </div>

        <div className={`mt-4 rounded-2xl border p-4 ${pulse.status === "needs_input" ? "border-amber-200 bg-amber-50" : pulse.status === "waiting_partner" ? "border-violet-200 bg-violet-50" : "border-emerald-200 bg-emerald-50"}`}>
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/80 text-primary">
              {pulse.status === "ready" ? <CheckCircle2 size={18} aria-hidden="true" /> : <Lock size={17} aria-hidden="true" />}
            </div>
            <div>
              <h3 className="text-sm font-bold text-primary">{statusLabel}</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-700">{statusDescription}</p>
            </div>
          </div>
        </div>

        {readOnly && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-violet-100 bg-surface px-3 py-2.5" role="note">
            <Lock size={14} className="mt-0.5 shrink-0 text-slate-700" aria-hidden="true" />
            <p className="text-xs text-slate-700">{t("readOnly")}</p>
          </div>
        )}

        {notice && (
          <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700" role="status">{notice}</p>
        )}

        <h3 className="mt-4 text-xs font-bold uppercase tracking-wider text-slate-700">{t("overallTitle")}</h3>
        <div className="mt-2 grid gap-4 sm:grid-cols-[180px_1fr] sm:items-center">
          <div className="rounded-2xl bg-gradient-to-br from-[#652348] via-[#66336f] to-[#3b3277] p-5 text-center text-white">
            <p className="text-[10px] font-bold uppercase tracking-wider text-violet-100">{t("scoreLabel")}</p>
            <p className="mt-2 text-4xl font-black tracking-tight">{ready && pulse.score !== null ? numberFormatter.format(pulse.score) : "—"}</p>
            <p className="mt-1 text-xs text-violet-100">{ready ? "/5" : t("scoreUnavailable")}</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-700">{t("trendLabel")}</p>
            {ready ? (
              <span className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold ${pulse.trend === "improving" ? "bg-emerald-50 text-emerald-700" : pulse.trend === "declining" ? "bg-rose-50 text-rose-700" : "bg-violet-50 text-violet-800"}`}>
                {pulse.trend === "improving" ? <TrendingUp size={14} aria-hidden="true" /> : pulse.trend === "declining" ? <TrendingDown size={14} aria-hidden="true" /> : <Activity size={14} aria-hidden="true" />}
                {trendLabels[pulse.trend]}
              </span>
            ) : (
              <p className="mt-2 text-sm text-slate-700">{t("waiting")}</p>
            )}
          </div>
        </div>
      </section>

      <section className="rounded-[22px] border border-violet-100 bg-white p-4 shadow-sm sm:p-5" aria-labelledby="couple-pulse-dimensions-title">
        <h2 id="couple-pulse-dimensions-title" className="flex items-center gap-2 text-sm font-bold text-primary">
          <Target size={16} className="text-rose-500" aria-hidden="true" /> {t("dimensionsTitle")}
        </h2>
        <p className="mt-1 text-xs text-slate-700">{t("dimensionsDescription")}</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {DIMENSION_KEYS.map((key) => {
            const dimension = pulse.dimensions[key];
            return (
              <article key={key} className="rounded-2xl border border-violet-100 bg-surface p-4">
                <h3 className="text-sm font-bold text-primary">{dimensionLabels[key]}</h3>
                <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                  <div>
                    <dt className="text-slate-700">{t("mine")}</dt>
                    <dd className="mt-0.5 font-bold text-primary">{formatScore(dimension.mine)}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-700">{t("partner")}</dt>
                    <dd className="mt-0.5 font-bold text-primary">{ready ? formatScore(dimension.partner) : t("waiting")}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-700">{t("average")}</dt>
                    <dd className="mt-0.5 font-bold text-primary">{ready ? formatScore(dimension.average) : t("waiting")}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-700">{t("gap")}</dt>
                    <dd className="mt-0.5 font-bold text-primary">{ready ? formatScore(dimension.gap) : t("waiting")}</dd>
                  </div>
                </dl>
              </article>
            );
          })}
        </div>
      </section>

      <section className="rounded-[22px] border border-violet-100 bg-white p-4 shadow-sm sm:p-5" aria-labelledby="couple-pulse-reflections-title">
        <h2 id="couple-pulse-reflections-title" className="flex items-center gap-2 text-sm font-bold text-primary">
          <Sparkles size={16} className="text-rose-500" aria-hidden="true" /> {t("reflectionsTitle")}
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {renderReflection(ownReflection, "mine")}
          {renderReflection(partnerReflection, "partner")}
        </div>
      </section>

      <section className="rounded-[22px] border border-violet-100 bg-white p-4 shadow-sm sm:p-5" aria-labelledby="couple-pulse-starters-title">
        <h2 id="couple-pulse-starters-title" className="flex items-center gap-2 text-sm font-bold text-primary">
          <MessageCircle size={16} className="text-rose-500" aria-hidden="true" /> {t("conversationTitle")}
        </h2>
        {pulse.conversationStarters.length === 0 ? (
          <p className="mt-3 rounded-xl bg-surface px-3 py-4 text-center text-xs text-slate-700">{t("conversationEmpty")}</p>
        ) : (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {pulse.conversationStarters.map((starter) => {
              const priority = priorityLabels[starter.priority];
              return (
                <article key={starter.id} className="rounded-2xl border border-violet-100 bg-surface p-4">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-bold text-primary">{starter.title}</h3>
                    {priority && <span aria-label={`${t("priorityLabel")}: ${priority}`} className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-rose-600">{priority}</span>}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-700">{starter.description}</p>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="rounded-[22px] border border-violet-100 bg-white p-4 shadow-sm sm:p-5" aria-labelledby="couple-pulse-actions-title">
        <h2 id="couple-pulse-actions-title" className="flex items-center gap-2 text-sm font-bold text-primary">
          <CheckCircle2 size={16} className="text-rose-500" aria-hidden="true" /> {t("actionsTitle")}
        </h2>
        <p className="mt-1 text-xs text-slate-700">{t("actionsDescription")}</p>
        {actionError && <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700" role="alert">{t("actionFailed")}</p>}
        {pulse.actions.length === 0 ? (
          <p className="mt-3 rounded-xl bg-surface px-3 py-4 text-center text-xs text-slate-700">{t("actionsEmpty")}</p>
        ) : (
          <div className="mt-3 space-y-3">
            {pulse.actions.map((action) => {
              const assigned = assignedLabels[action.assignedTo];
              const completed = action.status === "completed";
              const actionBusy = busyKey === `action:${action.id}`;
              return (
                <article key={action.id} className={`rounded-2xl border p-4 ${completed ? "border-emerald-100 bg-emerald-50/50" : "border-violet-100 bg-surface"}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className={`text-sm font-bold ${completed ? "text-slate-700 line-through" : "text-primary"}`}>{action.title}</h3>
                        {assigned && <span className="rounded-full bg-white px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-violet-700">{assigned}</span>}
                        <span className="rounded-full bg-white px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-700">{t(completed ? "actionStatus.completed" : "actionStatus.open")}</span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-700">{action.description}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void toggleAction(action)}
                      disabled={readOnly || Boolean(busyKey)}
                      className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50 ${completed ? "border border-violet-200 bg-white text-violet-800" : "bg-rose-700 text-white"}`}
                    >
                      {actionBusy ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : completed ? <RefreshCw size={13} aria-hidden="true" /> : <Check size={13} aria-hidden="true" />}
                      {completed ? t("reopen") : t("markComplete")}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="rounded-[22px] border border-violet-100 bg-white p-4 shadow-sm sm:p-5" aria-labelledby="couple-pulse-history-title">
        <h2 id="couple-pulse-history-title" className="flex items-center gap-2 text-sm font-bold text-primary">
          <Activity size={16} className="text-rose-500" aria-hidden="true" /> {t("historyTitle")}
        </h2>
        {pulse.history.length === 0 ? (
          <p className="mt-3 rounded-xl bg-surface px-3 py-4 text-center text-xs text-slate-700">{t("historyEmpty")}</p>
        ) : (
          <ol className="mt-3 space-y-2">
            {pulse.history.map((item) => (
              <li key={`${item.period}:${item.createdAt}`} className="grid gap-2 rounded-xl bg-surface px-3 py-3 text-xs sm:grid-cols-[1fr_auto_auto_auto] sm:items-center sm:gap-4">
                <span className="font-bold text-primary">{item.period}</span>
                <span className="text-slate-700">{t("scoreLabel")}: <strong className="text-primary">{formatScore(item.score)}</strong></span>
                <span className="text-slate-700">{t("participants", { count: item.participantCount })}</span>
                <time dateTime={item.createdAt} className="text-slate-700">{formatDate(item.createdAt)}</time>
              </li>
            ))}
          </ol>
        )}
      </section>

      {pulse.status === "needs_input" && (
        <section className="rounded-[22px] border border-violet-100 bg-white p-4 shadow-sm sm:p-5" aria-labelledby="couple-pulse-form-title">
          <h2 id="couple-pulse-form-title" className="flex items-center gap-2 text-sm font-bold text-primary">
            <Sparkles size={16} className="text-rose-500" aria-hidden="true" /> {t("formTitle")}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-700">{t("formDescription")}</p>
          {saveError && <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700" role="alert">{t("saveFailed")}</p>}

          <form
            className="mt-4 space-y-5"
            onSubmit={(event) => {
              event.preventDefault();
              void saveCheckIn();
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              {DIMENSION_KEYS.map((key) => (
                <fieldset key={key} className="rounded-2xl border border-violet-100 bg-surface p-3">
                  <legend className="px-1 text-xs font-bold text-primary">{dimensionLabels[key]}</legend>
                  <div className="mt-2 grid grid-cols-5 gap-1.5">
                    {[1, 2, 3, 4, 5].map((score) => (
                      <label key={score} className="cursor-pointer">
                        <input
                          type="radio"
                          name={`pulse-${key}`}
                          value={score}
                          checked={form.scores[key] === score}
                          onChange={() => setScore(key, score)}
                          disabled={readOnly || busyKey === "save"}
                          aria-label={t("scoreOption", { score })}
                          className="peer sr-only"
                        />
                        <span className="flex min-h-10 items-center justify-center rounded-xl border border-violet-100 bg-white text-xs font-bold text-slate-700 peer-checked:border-rose-500 peer-checked:bg-rose-500 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-rose-400 peer-focus-visible:ring-offset-2">
                          {score}
                        </span>
                      </label>
                    ))}
                  </div>
                  <div className="mt-2 flex justify-between text-[9px] font-medium text-slate-700">
                    <span>{t("scaleLow")}</span>
                    <span>{t("scaleHigh")}</span>
                  </div>
                </fieldset>
              ))}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-primary">
                {t("gratitude")}
                <textarea
                  value={form.gratitude}
                  onChange={(event) => setForm((current) => ({ ...current, gratitude: event.target.value }))}
                  maxLength={1000}
                  rows={4}
                  disabled={readOnly || busyKey === "save"}
                  placeholder={t("gratitudePlaceholder")}
                  className="mt-1 w-full rounded-xl border border-primary/15 bg-white px-3 py-2 text-sm font-normal text-primary outline-none focus:border-rose-400 disabled:bg-slate-50"
                />
              </label>
              <label className="block text-xs font-semibold text-primary">
                {t("concern")}
                <textarea
                  value={form.concern}
                  onChange={(event) => setForm((current) => ({ ...current, concern: event.target.value }))}
                  maxLength={1000}
                  rows={4}
                  disabled={readOnly || busyKey === "save"}
                  placeholder={t("concernPlaceholder")}
                  className="mt-1 w-full rounded-xl border border-primary/15 bg-white px-3 py-2 text-sm font-normal text-primary outline-none focus:border-rose-400 disabled:bg-slate-50"
                />
              </label>
            </div>

            <label className="block text-xs font-semibold text-primary">
              {t("privateNoteLabel")}
              <textarea
                value={form.privateNote}
                onChange={(event) => setForm((current) => ({ ...current, privateNote: event.target.value }))}
                maxLength={2000}
                rows={3}
                disabled={readOnly || busyKey === "save"}
                placeholder={t("privateNotePlaceholder")}
                aria-describedby="couple-pulse-private-note-hint"
                className="mt-1 w-full rounded-xl border border-primary/15 bg-white px-3 py-2 text-sm font-normal text-primary outline-none focus:border-rose-400 disabled:bg-slate-50"
              />
              <span id="couple-pulse-private-note-hint" className="mt-1 block text-[10px] font-normal leading-relaxed text-slate-700">{t("privateNoteHint")}</span>
            </label>

            <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-violet-100 bg-violet-50 p-3">
              <input
                type="checkbox"
                checked={form.shareWithPartner}
                onChange={(event) => setForm((current) => ({ ...current, shareWithPartner: event.target.checked }))}
                disabled={readOnly || busyKey === "save"}
                aria-describedby="couple-pulse-share-hint"
                className="mt-0.5 h-4 w-4 rounded border-primary/20 text-rose-500"
              />
              <span>
                <span className="block text-xs font-bold text-primary">{t("shareWithPartnerLabel")}</span>
                <span id="couple-pulse-share-hint" className="mt-1 block text-[10px] leading-relaxed text-slate-700">{t("shareWithPartnerHint")}</span>
              </span>
            </label>

            <div>
              <button
                type="submit"
                disabled={readOnly || busyKey === "save" || !hasCompleteScores(form.scores)}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-rose-700 px-4 py-2.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busyKey === "save" ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
                {busyKey === "save" ? t("saving") : t("submit")}
              </button>
              {!hasCompleteScores(form.scores) && <p className="mt-2 text-[10px] text-slate-700">{t("completeScores")}</p>}
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
