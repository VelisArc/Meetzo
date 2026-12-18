"use client";

import { Link } from "@/i18n/navigation";
import Image from "next/image";
import ConfirmDialog from "@/components/ConfirmDialog";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Activity, ArrowRight, CalendarDays, Check, CheckCircle2, Clock, Copy, Flag,
  Heart, Link2, Loader2, Lock, Pause, Play, Plus, RefreshCw, Send,
  Settings, Sparkles, Target, Trash2, Trophy, X,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import CouplePulse from "@/components/CouplePulse";
import ProfileImage from "@/components/ProfileImage";
import { apiFetch, compressImage } from "@/lib/database";
import { getApiUrl } from "@/lib/api";

type Stats = {
  daysTogether: number;
  memories: number;
  milestones: number;
  goals: number;
  goalsDone: number;
  checkins: number;
  promptAnswers: number;
  weeklyStreak: number;
  memoriesThisMonth: number;
  lastActivityAt: string | null;
  nextAnniversaryOn: string | null;
  daysUntilAnniversary: number | null;
};
type Partner = { uid: string; name: string; photo: string | null; city: string };
type Space = {
  id: string;
  matchId: string;
  status: "pending" | "active" | "paused" | "ended";
  title: string;
  theme: string;
  timezone: string;
  anniversaryOn: string | null;
  requestedBy: string;
  activatedAt: string | null;
  endedAt: string | null;
  endedBy: string | null;
  createdAt: string;
  updatedAt: string;
  myConsent: string;
  partnerConsent: string | null;
  partner: Partner | null;
  stats: Stats;
};
type Member = { uid: string; consent: string; consentedAt: string | null; lastSeenAt: string | null; name: string; photo: string | null; isMe: boolean };
type Activity = { id: string; actorUid: string | null; action: string; entityType: string; entityId: string; summary: string; createdAt: string; actor?: { uid: string; name: string; photo: string | null } | null };
type Prompt = { id: string; key: string; text: string; category: string; date: string; myAnswer: string | null; partnerAnswered: boolean; partnerAnswer: string | null };
type Checkin = { id: string; uid: string; weekKey: string; mood: string; connectionScore: number; note: string; createdAt: string; updatedAt: string };
type Detail = {
  space: Space;
  members: Member[];
  readOnly: boolean;
  activity: Activity[];
  upcoming: Array<{ type: "milestone" | "goal" | "anniversary"; id: string; title: string; date: string; recurring: boolean }>;
  prompt: Prompt | null;
  checkin: { weekKey: string; mine: Checkin | null; partner: Checkin | null };
};
type Memory = { id: string; title: string; body: string; memoryOn: string; mood: string; place: string; photoUrl: string | null; tags: string[]; createdByUid: string; createdAt: string };
type Milestone = { id: string; title: string; description: string; category: string; happenedOn: string; isAnniversary: boolean; recurrence: string; createdByUid: string; createdAt: string };
type Goal = { id: string; title: string; description: string; category: string; status: string; targetOn: string | null; completedAt: string | null; createdByUid: string; createdAt: string };
type EligibleMatch = { matchId: string; createdAt: string; partner: Partner };

function MemoryPhoto({ path, alt }: { path: string; alt: string }) {
  const common = useTranslations("common");
  const anchor = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const protectedPhoto = path.startsWith("/api/couple/memories/");

  useEffect(() => {
    const node = anchor.current;
    if (!node || visible || !protectedPhoto) return;
    if (typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "200px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible, protectedPhoto]);

  useEffect(() => {
    if (!visible || !protectedPhoto) return;
    const controller = new AbortController();
    let objectUrl = "";
    void apiFetch(path, { signal: controller.signal }, 0).then(async (response) => {
      if (!response.ok) throw new Error("photo_unavailable");
      const photo = await response.blob();
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(photo);
      setSrc(objectUrl);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path, protectedPhoto, retry, visible]);

  const image = protectedPhoto ? src : path;
  return <div ref={anchor} className="relative mt-3 aspect-[4/3] overflow-hidden rounded-2xl bg-violet-50">
    {failed ? <button type="button" onClick={() => { setSrc(""); setFailed(false); setRetry((value) => value + 1); }} className="grid size-full place-items-center text-sm font-semibold text-primary">
      {common("retry")}
    </button> : image ? <Image src={image} alt={alt} fill unoptimized sizes="(min-width: 640px) 50vw, 100vw" onError={() => setFailed(true)} className="object-cover" /> : null}
  </div>;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(getApiUrl(path), init);
  const body = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(body.error || "request_failed");
  return body;
}
async function optionalRequest<T>(path: string, fallback: T): Promise<T> {
  try { return await request<T>(path); } catch { return fallback; }
}
const today = () => {
  const now = new Date();
  const localDay = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return localDay.toISOString().slice(0, 10);
};
const themeGradient: Record<string, string> = {
  rose: "from-[#652348] via-[#66336f] to-[#3b3277]",
  sunset: "from-[#853c24] via-[#813333] to-[#78244c]",
  ocean: "from-[#075275] via-[#135575] to-[#2e397b]",
  forest: "from-[#115541] via-[#1d573a] to-[#234a63]",
  midnight: "from-indigo-600 via-violet-600 to-slate-800",
  lavender: "from-[#4e338c] via-[#623a98] to-[#762765]",
};

export default function CoupleSpace() {
  const t = useTranslations("couple");
  const tc = useTranslations("common");
  const ranking = useTranslations("coupleRanking");
  const chat = useTranslations("chat");
  const pulse = useTranslations("couple.pulse");
  const moments = useTranslations("moments");
  const [confirmation, setConfirmation] = useState<{
    title: string;
    label: string;
    run: () => Promise<void>;
  } | null>(null);
  const locale = useLocale();
  const { user, loading: authLoading } = useAuth();
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [timeline, setTimeline] = useState<Activity[]>([]);
  const [tab, setTab] = useState<"home" | "pulse" | "memories" | "milestones" | "goals" | "timeline">("home");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const detailRequestId = useRef(0);
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [eligible, setEligible] = useState<EligibleMatch[]>([]);
  const [eligibleLoading, setEligibleLoading] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [memoryPhoto, setMemoryPhoto] = useState<File | null>(null);
  const [milestoneOpen, setMilestoneOpen] = useState(false);
  const [goalOpen, setGoalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarEnabled, setCalendarEnabled] = useState(false);
  const [calendarFeedUrl, setCalendarFeedUrl] = useState("");
  const [memoryForm, setMemoryForm] = useState({ title: "", body: "", memoryOn: today(), place: "" });
  const [milestoneForm, setMilestoneForm] = useState({ title: "", happenedOn: today(), description: "", repeatYearly: false });
  const [goalForm, setGoalForm] = useState({ title: "", targetOn: "" });
  const [promptDraft, setPromptDraft] = useState("");
  const [checkinMood, setCheckinMood] = useState("good");
  const [checkinScore, setCheckinScore] = useState(4);
  const [checkinNote, setCheckinNote] = useState("");
  const [spaceTitle, setSpaceTitle] = useState("");
  const [spaceTheme, setSpaceTheme] = useState("rose");
  const [spaceTimezone, setSpaceTimezone] = useState("UTC");
  const [anniversaryOn, setAnniversaryOn] = useState("");

  const selectedSpace = useMemo(
    () => (detail?.space.id === selectedId ? detail.space : spaces.find((space) => space.id === selectedId) || null),
    [spaces, selectedId, detail],
  );

  const loadSpaces = useCallback(async () => {
    setError(false);
    try {
      const result = await request<{ spaces: Space[] }>("/api/couple/spaces");
      const list = result.spaces || [];
      setSpaces(list);
      setSelectedId((current) => (current && list.some((space) => space.id === current) ? current : list[0]?.id || ""));
      if (!list.length) {
        setDetail(null);
        setLoading(false);
      }
    } catch {
      setError(true);
      setLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async (spaceId: string) => {
    const requestId = ++detailRequestId.current;
    setLoading(true);
    setError(false);
    try {
      const [result, memoryResult, milestoneResult, goalResult, timelineResult, calendarResult] = await Promise.all([
        request<Detail>(`/api/couple/spaces/${spaceId}`),
        optionalRequest<{ memories: Memory[] }>(`/api/couple/spaces/${spaceId}/memories?limit=100`, { memories: [] }),
        optionalRequest<{ milestones: Milestone[] }>(`/api/couple/spaces/${spaceId}/milestones?limit=100`, { milestones: [] }),
        optionalRequest<{ goals: Goal[] }>(`/api/couple/spaces/${spaceId}/goals`, { goals: [] }),
        optionalRequest<{ items: Activity[] }>(`/api/couple/spaces/${spaceId}/timeline?limit=50`, { items: [] }),
        optionalRequest<{ enabled: boolean }>("/api/couple/calendar-token", { enabled: false }),
      ]);
      if (requestId !== detailRequestId.current) return;
      setDetail(result);
      setMemories(memoryResult.memories || []);
      setMilestones(milestoneResult.milestones || []);
      setGoals(goalResult.goals || []);
      setTimeline(timelineResult.items || []);
      setCalendarEnabled(Boolean(calendarResult.enabled));
      setPromptDraft(result.prompt?.myAnswer || "");
      setCheckinMood(result.checkin.mine?.mood || "good");
      setCheckinScore(result.checkin.mine?.connectionScore || 4);
      setCheckinNote(result.checkin.mine?.note || "");
      setSpaceTitle(result.space.title || "");
      setSpaceTheme(result.space.theme || "rose");
      setSpaceTimezone(result.space.timezone || "UTC");
      setAnniversaryOn(result.space.anniversaryOn || "");
    } catch {
      if (requestId === detailRequestId.current) {
        setDetail(null);
        setMemories([]);
        setMilestones([]);
        setGoals([]);
        setTimeline([]);
        setError(true);
      }
    } finally {
      if (requestId === detailRequestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    void loadSpaces();
  }, [user, loadSpaces]);

  useEffect(() => {
    if (!user || !selectedId) return;
    void loadDetail(selectedId);
    return () => { detailRequestId.current += 1; };
  }, [user, selectedId, loadDetail]);

  useEffect(() => {
    if (!createOpen) return;
    let cancelled = false;
    setEligibleLoading(true);
    void request<{ matches: EligibleMatch[] }>("/api/couple/eligible-matches")
      .then((result) => { if (!cancelled) setEligible(result.matches || []); })
      .catch(() => { if (!cancelled) setEligible([]); })
      .finally(() => { if (!cancelled) setEligibleLoading(false); });
    return () => { cancelled = true; };
  }, [createOpen]);

  const refresh = useCallback(async () => {
    if (!selectedId) return;
    await Promise.all([loadSpaces(), loadDetail(selectedId)]);
  }, [selectedId, loadSpaces, loadDetail]);

  const flash = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 2600);
  };
  const action = async (key: string, run: () => Promise<void>, success = tc("done")) => {
    setBusy(key);
    try {
      await run();
      flash(success);
    } catch (error) {
      flash(error instanceof Error && error.message !== "request_failed" ? error.message : tc("error"));
    } finally {
      setBusy("");
    }
  };

  const createSpace = async (matchId: string) => {
    await action("create", async () => {
      const result = await request<{ space: Space }>("/api/couple/spaces", {
        method: "POST",
        body: JSON.stringify({ matchId }),
      });
      setCreateOpen(false);
      await loadSpaces();
      setSelectedId(result.space.id);
    });
  };

  const respond = async (decision: "accept" | "decline") => {
    if (!selectedId) return;
    await action(`consent:${decision}`, async () => {
      await request(`/api/couple/spaces/${selectedId}/consent`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      await refresh();
    });
  };

  const addMemory = async () => {
    if (!selectedId || !memoryForm.title.trim()) return;
    await action("memory", async () => {
      let body: FormData | string = JSON.stringify(memoryForm);
      if (memoryPhoto) {
        const resized = await compressImage(memoryPhoto, 1440, 0.82);
        const form = new FormData();
        Object.entries(memoryForm).forEach(([key, value]) => form.set(key, value));
        form.set("file", resized, resized.name);
        body = form;
      }
      await request(`/api/couple/spaces/${selectedId}/memories`, { method: "POST", body });
      setMemoryForm({ title: "", body: "", memoryOn: today(), place: "" });
      setMemoryPhoto(null);
      setMemoryOpen(false);
      await loadDetail(selectedId);
    });
  };

  const addMilestone = async () => {
    if (!selectedId || !milestoneForm.title.trim()) return;
    await action("milestone", async () => {
      await request(`/api/couple/spaces/${selectedId}/milestones`, {
        method: "POST",
        body: JSON.stringify({
          title: milestoneForm.title,
          happenedOn: milestoneForm.happenedOn,
          description: milestoneForm.description,
          category: "other",
          recurrence: milestoneForm.repeatYearly ? "yearly" : "none",
          isAnniversary: milestoneForm.repeatYearly,
        }),
      });
      setMilestoneForm({ title: "", happenedOn: today(), description: "", repeatYearly: false });
      setMilestoneOpen(false);
      await loadDetail(selectedId);
    });
  };

  const addGoal = async () => {
    if (!selectedId || !goalForm.title.trim()) return;
    await action("goal", async () => {
      await request(`/api/couple/spaces/${selectedId}/goals`, {
        method: "POST",
        body: JSON.stringify({
          title: goalForm.title,
          targetOn: goalForm.targetOn || null,
          category: "bucket_list",
          status: "idea",
        }),
      });
      setGoalForm({ title: "", targetOn: "" });
      setGoalOpen(false);
      await loadDetail(selectedId);
    });
  };

  const updateGoal = async (goal: Goal, status: string) => {
    if (!selectedId) return;
    await action(`goal:${goal.id}`, async () => {
      await request(`/api/couple/goals/${goal.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await loadDetail(selectedId);
    });
  };

  const removeEntity = async (kind: "memories" | "milestones" | "goals", id: string, confirmed = false) => {
    if (!selectedId) return;
    if (!confirmed) {
      setConfirmation({ title: t("deleteConfirm"), label: tc("delete"), run: () => removeEntity(kind, id, true) });
      return;
    }
    await action(`delete:${id}`, async () => {
      await request(`/api/couple/${kind}/${id}`, { method: "DELETE" });
      await loadDetail(selectedId);
    });
  };

  const savePrompt = async () => {
    if (!selectedId || !detail?.prompt || !promptDraft.trim()) return;
    await action("prompt", async () => {
      await request(`/api/couple/spaces/${selectedId}/prompts/${detail.prompt!.id}/answer`, {
        method: "POST",
        body: JSON.stringify({ answer: promptDraft }),
      });
      await loadDetail(selectedId);
    });
  };

  const saveCheckin = async () => {
    if (!selectedId) return;
    await action("checkin", async () => {
      await request(`/api/couple/spaces/${selectedId}/checkins`, {
        method: "POST",
        body: JSON.stringify({ mood: checkinMood, connectionScore: checkinScore, note: checkinNote }),
      });
      await loadDetail(selectedId);
    }, tc("done"));
  };

  const saveSettings = async () => {
    if (!selectedId) return;
    await action("settings", async () => {
      await request(`/api/couple/spaces/${selectedId}`, {
        method: "PATCH",
        body: JSON.stringify({ title: spaceTitle, theme: spaceTheme, timezone: spaceTimezone, anniversaryOn: anniversaryOn || null }),
      });
      setSettingsOpen(false);
      await refresh();
    });
  };

  const changeStatus = async (next: "pause" | "resume") => {
    if (!selectedId) return;
    await action(next, async () => {
      await request(`/api/couple/spaces/${selectedId}/${next}`, { method: "POST" });
      await refresh();
    });
  };

  const endSpace = async (confirmed = false) => {
    if (!selectedId) return;
    if (!confirmed) {
      setConfirmation({ title: t("endConfirm"), label: t("endSpace"), run: () => endSpace(true) });
      return;
    }
    await action("end", async () => {
      await request(`/api/couple/spaces/${selectedId}`, { method: "DELETE" });
      await refresh();
    });
  };

  const toggleCalendar = async () => {
    await action("calendar", async () => {
      if (calendarEnabled) {
        await request("/api/couple/calendar-token", { method: "DELETE" });
        setCalendarEnabled(false);
        setCalendarFeedUrl("");
      } else {
        const result = await request<{ feedUrl: string }>("/api/couple/calendar-token", { method: "POST", body: "{}" });
        setCalendarEnabled(true);
        setCalendarFeedUrl(result.feedUrl);
      }
    });
  };

  const copyCalendar = async () => {
    if (!calendarFeedUrl) return;
    try {
      await navigator.clipboard.writeText(calendarFeedUrl);
      flash(tc("copied"));
    } catch {
      flash(tc("error"));
    }
  };

  const statusLabel = (status: string) => {
    if (status === "active") return t("activeBadge");
    if (status === "pending") return t("pendingBadge");
    if (status === "paused") return t("pausedBadge");
    return t("endedBadge");
  };
  const goalStatusLabel = (status: string) => status.replace(/_/g, " ");
  const promptText = (prompt: Prompt) => {
    const map: Record<string, string> = {
      gratitude: t("prompts.gratitude"),
      memory: t("prompts.memory"),
      dream_trip: t("prompts.dream_trip"),
      small_joy: t("prompts.small_joy"),
      proud: t("prompts.proud"),
      ideal_day: t("prompts.ideal_day"),
      challenge: t("prompts.challenge"),
      future: t("prompts.future"),
    };
    return map[prompt.key] || prompt.text;
  };
  const themeLabel = (theme: string) => theme.charAt(0).toUpperCase() + theme.slice(1);
  const dateLabel = (value: string | null) => {
    if (!value) return "";
    const parsed = new Date(`${value.slice(0, 10)}T00:00:00`);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString(locale, { month: "short", day: "numeric", year: "numeric" });
  };
  const timeLabel = (value: string) => {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString(locale, { month: "short", day: "numeric" });
  };
  const activityLabel = (item: Activity) => {
    const detail = item.summary.includes(": ") ? item.summary.slice(item.summary.indexOf(": ") + 2) : "";
    const labels: Record<string, string> = {
      memory_added: t("memories"),
      memory_updated: t("memories"),
      memory_deleted: t("memories"),
      milestone_added: t("milestones"),
      milestone_updated: t("milestones"),
      milestone_deleted: t("milestones"),
      goal_added: t("goals"),
      goal_updated: t("goals"),
      goal_deleted: t("goals"),
      checkin_completed: t("checkinTitle"),
      checkin_pair_complete: t("checkinTitle"),
      prompt_answered: t("promptTitle"),
      space_activated: t("activeBadge"),
      space_paused: t("pausedBadge"),
      space_resumed: t("resume"),
      space_ended: t("endedBadge"),
      space_updated: t("spaceSettings"),
      invitation_accepted: t("accept"),
      invitation_declined: t("decline"),
      space_ended_by_admin: t("endedBadge"),
    };
    const label = labels[item.action] || t("title");
    return detail ? `${label}: ${detail}` : label;
  };

  if (authLoading) {
    return <div className="flex h-[calc(100vh-8rem)] items-center justify-center"><Loader2 size={24} className="animate-spin text-primary" /></div>;
  }
  if (!user) return null;

  if (loading && !detail && !spaces.length) {
    return <div className="flex h-[calc(100vh-8rem)] items-center justify-center"><Loader2 size={26} className="animate-spin text-primary" /></div>;
  }

  if (error && !spaces.length) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto bg-surface">
        <div className="max-w-3xl mx-auto px-4 py-16 text-center">
          <Heart size={30} className="mx-auto text-rose-400" />
          <p className="mt-3 text-sm text-slate-700">{tc("error")}</p>
          <button onClick={() => void loadSpaces()} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white">
            <RefreshCw size={14} /> {tc("retry")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-[#f8f6fb] pb-20 lg:pb-6">
      {confirmation && (
        <ConfirmDialog
          title={confirmation.title}
          confirmLabel={confirmation.label}
          cancelLabel={tc("cancel")}
          onConfirm={confirmation.run}
          onClose={() => setConfirmation(null)}
        />
      )}
      <div className="mx-auto w-full min-w-0 max-w-5xl px-4 py-5 sm:px-8">
        <header className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-violet-100 pb-4">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-black tracking-tight text-[#211732] sm:text-3xl">
              <Heart size={24} className="text-rose-500" /> {t("title")}
            </h1>
            <p className="text-sm text-slate-700 mt-1">{t("subtitle")}</p>
          </div>
          <button
            onClick={() => { setCreateOpen((open) => !open); setNotice(""); }}
            className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-[#5338a9] px-4 text-sm font-bold text-white hover:bg-[#442887]"
          >
            <Plus size={14} /> {t("createButton")}
          </button>
        </header>

        {notice && <div className="mb-3 rounded-xl bg-primary/5 px-3 py-2 text-xs font-medium text-primary">{notice}</div>}

        {createOpen && (
          <div className="mb-4 rounded-2xl border border-rose-100 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-semibold text-primary">{t("createTitle")}</h2>
            <p className="mt-1 text-xs text-slate-700">{t("createBody")}</p>
            {eligibleLoading ? (
              <div className="mt-4 flex items-center gap-2 text-xs text-slate-700"><Loader2 size={14} className="animate-spin" /> {tc("loading")}</div>
            ) : eligible.length === 0 ? (
              <p className="mt-4 rounded-xl bg-surface px-3 py-3 text-xs text-slate-700">{t("chooseMatch")}</p>
            ) : (
              <div className="mt-3 space-y-2">
                {eligible.map((match) => (
                  <div key={match.matchId} className="flex items-center gap-3 rounded-xl border border-primary/10 px-3 py-2.5">
                    <ProfileImage
                      src={match.partner.photo}
                      alt=""
                      width={36}
                      height={36}
                      className="h-9 w-9 rounded-full object-cover"
                      fallbackText={match.partner.name}
                      fallbackClassName="flex h-9 w-9 items-center justify-center rounded-full bg-rose-100 text-xs font-bold text-rose-600"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-primary">{match.partner.name}</p>
                      <p className="truncate text-[11px] text-slate-700">{match.partner.city || dateLabel(match.createdAt)}</p>
                    </div>
                    <button
                      onClick={() => void createSpace(match.matchId)}
                      disabled={busy === "create"}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-700 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
                    >
                      {busy === "create" ? <Loader2 size={12} className="animate-spin" /> : <ArrowRight size={12} />}
                      {t("createButton")}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {spaces.length === 0 ? (
          <div className="space-y-4"><div className="rounded-[28px] border border-violet-100 bg-white px-6 py-12 text-center shadow-sm">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-rose-50 text-rose-500"><Heart size={24} /></div>
            <h2 className="mt-4 text-base font-semibold text-primary">{t("emptyTitle")}</h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-slate-700">{t("emptyBody")}</p>
            <button onClick={() => setCreateOpen(true)} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white">
              <Plus size={16} /> {t("createButton")}
            </button>
          </div><Link href="/couple/rankings" className="flex min-h-11 items-center gap-2 rounded-2xl border border-violet-200 bg-white px-4 font-bold text-violet-950"><Trophy size={18} />{ranking("title")}</Link></div>
        ) : (
          <>
            {spaces.length > 1 && (
              <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
                {spaces.map((space) => (
                  <button
                    key={space.id}
                    onClick={() => { setSelectedId(space.id); setTab("home"); setSettingsOpen(false); setCalendarOpen(false); }}
                    aria-pressed={space.id === selectedId}
                    className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold ${space.id === selectedId ? "border-rose-700 bg-rose-700 text-white" : "border-primary/15 bg-white text-slate-700"}`}
                  >
                    {space.partner?.name || t("title")}
                  </button>
                ))}
              </div>
            )}

            {selectedSpace && (
              <>
                <div className={`relative overflow-hidden rounded-[28px] bg-gradient-to-br ${themeGradient[selectedSpace.theme] || themeGradient.rose} px-5 py-6 text-white shadow-md sm:px-7`}>
                  <div className="absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/10" />
                  <div className="absolute -bottom-12 -left-6 h-32 w-32 rounded-full bg-white/10" />
                  <div className="relative flex items-start justify-between gap-3">
                    {selectedSpace.partner?.uid ? (
                      <Link
                        href={{ pathname: "/", query: { profile: selectedSpace.partner.uid } }}
                        className="flex min-w-0 items-center gap-3 group"
                      >
                        <ProfileImage
                          src={selectedSpace.partner?.photo}
                          alt={selectedSpace.partner.name}
                          width={56}
                          height={56}
                          className="h-14 w-14 shrink-0 rounded-full border-2 border-white/70 object-cover transition-transform group-hover:scale-105"
                          fallbackText={selectedSpace.partner?.name || "Meetzo"}
                          fallbackClassName="flex h-14 w-14 items-center justify-center rounded-full border-2 border-white/60 bg-white/20 text-sm font-bold"
                        />
                        <div className="min-w-0">
                          <h2 className="break-words text-xl font-black tracking-tight">{selectedSpace.title || selectedSpace.partner?.name || t("title")}</h2>
                          {selectedSpace.partner?.name && (
                            <p className="mt-1 truncate text-sm text-violet-50 underline-offset-2 group-hover:underline">
                              {selectedSpace.partner.name}
                              {selectedSpace.partner.city ? ` · ${selectedSpace.partner.city}` : ""}
                            </p>
                          )}
                        </div>
                      </Link>
                    ) : (
                      <div className="flex min-w-0 items-center gap-3">
                        <ProfileImage
                          src={selectedSpace.partner?.photo}
                          alt=""
                          width={56}
                          height={56}
                          className="h-14 w-14 shrink-0 rounded-full border-2 border-white/70 object-cover"
                          fallbackText={selectedSpace.partner?.name || "Meetzo"}
                          fallbackClassName="flex h-14 w-14 items-center justify-center rounded-full border-2 border-white/60 bg-white/20 text-sm font-bold"
                        />
                        <div className="min-w-0">
                          <h2 className="break-words text-xl font-black tracking-tight">{selectedSpace.title || selectedSpace.partner?.name || t("title")}</h2>
                          {selectedSpace.title && selectedSpace.partner?.name && <p className="mt-1 truncate text-sm text-violet-50">{selectedSpace.partner.name}</p>}
                        </div>
                      </div>
                    )}
                    <span className="shrink-0 rounded-full bg-black/55 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider">{statusLabel(selectedSpace.status)}</span>
                  </div>
                  <div className="relative mt-5 flex flex-wrap gap-x-5 gap-y-2 border-t border-white/25 pt-4 text-xs">
                    <span className="inline-flex items-center gap-1.5"><CalendarDays size={14} /> {selectedSpace.stats.daysTogether} {t("daysTogether")}</span>
                    <span className="inline-flex items-center gap-1.5"><Sparkles size={14} /> {selectedSpace.stats.weeklyStreak} {t("weeklyStreak")}</span>
                    {selectedSpace.partner?.uid && <Link href={{ pathname: "/", query: { profile: selectedSpace.partner.uid } }}
                      className="inline-flex min-h-8 items-center rounded-xl border border-white/40 px-3 text-xs font-bold text-white">{ranking("profile")}</Link>}
                    {selectedSpace.status === "active" && <Link href={"/chat?match=" + encodeURIComponent(selectedSpace.matchId)} className="inline-flex min-h-8 items-center rounded-xl bg-white px-3 text-xs font-bold text-violet-950"><ArrowRight size={14} className="mr-1.5" />{chat("title")}</Link>}
                  </div>
                </div>

                <nav aria-label={t("title")} className="my-4 grid grid-cols-3 gap-1 rounded-[24px] border border-violet-100 bg-white p-2 shadow-sm sm:grid-cols-7">
                  {([
                    ["home", Heart, t("home")],
                    ["pulse", Activity, pulse("tabLabel")],
                    ["memories", Sparkles, t("memories")],
                    ["milestones", Flag, t("milestones")],
                    ["goals", Target, t("goals")],
                    ["timeline", Clock, t("timeline")],
                  ] as const).map(([id, Icon, label]) => (
                    <button
                      key={id}
                      aria-pressed={tab === id}
                      onClick={() => { setTab(id); setSettingsOpen(false); setCalendarOpen(false); }}
                      className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-1 py-2 text-center text-[11px] font-bold sm:text-xs ${tab === id ? "bg-[#5338a9] text-white" : "text-slate-700 hover:bg-violet-50"}`}
                    >
                      <Icon size={17} aria-hidden="true" /> {label}
                    </button>
                  ))}
                  <Link href="/couple/rankings" className="flex min-h-12 flex-col items-center justify-center gap-1 rounded-2xl px-1 text-center text-[11px] font-bold text-violet-950 hover:bg-violet-50 sm:text-xs"><Trophy size={17} />{ranking("shortTitle")}</Link>
                </nav>

                {selectedSpace.status === "pending" && (
                  <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
                    {selectedSpace.myConsent === "pending" ? (
                      <>
                        <h3 className="text-sm font-semibold text-amber-900">{t("invitePendingTitle")}</h3>
                        <p className="mt-1 text-xs text-amber-800">{t("invitePendingBody")}</p>
                        <div className="mt-3 flex gap-2">
                          <button onClick={() => void respond("accept")} disabled={Boolean(busy)} className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                            {busy === "consent:accept" ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} {t("accept")}
                          </button>
                          <button onClick={() => void respond("decline")} disabled={Boolean(busy)} className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 px-3 py-2 text-xs font-semibold text-amber-800 disabled:opacity-50">
                            <X size={13} /> {t("decline")}
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <h3 className="text-sm font-semibold text-amber-900">{t("inviteWaitingTitle")}</h3>
                        <p className="mt-1 text-xs text-amber-800">{t("inviteWaitingBody")}</p>
                      </>
                    )}
                  </div>
                )}

                {tab === "home" && <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-violet-100 bg-white p-2">
                  {selectedSpace.status === "active" && (
                    <button onClick={() => setConfirmation({ title: t("pause") + "?", label: t("pause"), run: () => changeStatus("pause") })} disabled={Boolean(busy)} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-violet-100 bg-violet-50 px-3 text-xs font-semibold text-violet-950 disabled:opacity-50">
                      <Pause size={12} /> {t("pause")}
                    </button>
                  )}
                  {selectedSpace.status === "paused" && (
                    <button onClick={() => void changeStatus("resume")} disabled={Boolean(busy)} className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-700 disabled:opacity-50">
                      <Play size={12} /> {t("resume")}
                    </button>
                  )}
                  {selectedSpace.status !== "ended" && (
                    <button onClick={() => setSettingsOpen((open) => !open)} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-violet-100 bg-violet-50 px-3 text-xs font-semibold text-violet-950">
                      <Settings size={12} /> {t("spaceSettings")}
                    </button>
                  )}
                  <button onClick={() => setCalendarOpen((open) => !open)} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-violet-100 bg-violet-50 px-3 text-xs font-semibold text-violet-950">
                    <CalendarDays size={12} /> {t("calendarTitle")}
                  </button>
                  {selectedSpace.status !== "ended" && (
                    <button onClick={() => void endSpace()} disabled={Boolean(busy)} className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-rose-600 disabled:opacity-50">
                      <Lock size={12} /> {t("endSpace")}
                    </button>
                  )}
                </div>}

                {selectedSpace.status !== "active" && selectedSpace.status !== "pending" && (
                  <p className="mt-2 rounded-xl bg-primary/5 px-3 py-2 text-[11px] font-medium text-slate-700">{t("readOnly")}</p>
                )}

                {settingsOpen && selectedSpace.status !== "ended" && (
                  <div className="mt-3 rounded-2xl border border-primary/10 bg-white p-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block text-xs font-medium text-slate-700">
                        {t("spaceTitle")}
                        <input value={spaceTitle} onChange={(event) => setSpaceTitle(event.target.value)} maxLength={120} className="mt-1 w-full rounded-xl border border-primary/15 px-3 py-2 text-sm text-primary outline-none focus:border-rose-400" />
                      </label>
                      <label className="block text-xs font-medium text-slate-700">
                        {t("spaceTheme")}
                        <select value={spaceTheme} onChange={(event) => setSpaceTheme(event.target.value)} className="mt-1 w-full rounded-xl border border-primary/15 px-3 py-2 text-sm text-primary outline-none focus:border-rose-400">
                          {["rose", "sunset", "ocean", "forest", "midnight", "lavender"].map((theme) => <option key={theme} value={theme}>{themeLabel(theme)}</option>)}
                        </select>
                      </label>
                      <label className="block text-xs font-medium text-slate-700">
                        {t("timeZone")}
                        <select value={spaceTimezone} onChange={(event) => setSpaceTimezone(event.target.value)} className="mt-1 w-full rounded-xl border border-primary/15 px-3 py-2 text-sm text-primary">
                          {[...new Set(["UTC", spaceTimezone, ...(typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [Intl.DateTimeFormat().resolvedOptions().timeZone])])].map((zone) => <option key={zone} value={zone}>{zone}</option>)}
                        </select>
                      </label>
                      <label className="block text-xs font-medium text-slate-700">
                        {t("anniversary")}
                        <input type="date" value={anniversaryOn} onChange={(event) => setAnniversaryOn(event.target.value)} className="mt-1 w-full rounded-xl border border-primary/15 px-3 py-2 text-sm text-primary outline-none focus:border-rose-400" />
                      </label>
                    </div>
                    <div className="mt-3 flex gap-2">
                      <button onClick={() => void saveSettings()} disabled={Boolean(busy)} className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                        {busy === "settings" ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} {tc("save")}
                      </button>
                      <button onClick={() => setSettingsOpen(false)} className="rounded-xl border border-primary/15 px-3 py-2 text-xs font-semibold text-slate-700">{tc("cancel")}</button>
                    </div>
                  </div>
                )}

                {calendarOpen && (
                  <div className="mt-3 rounded-2xl border border-primary/10 bg-white p-4">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-primary"><CalendarDays size={15} className="text-rose-500" /> {t("calendarTitle")}</h3>
                    <p className="mt-1 text-xs text-slate-700">{t("calendarBody")}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button onClick={() => void toggleCalendar()} disabled={Boolean(busy)} className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                        {busy === "calendar" ? <Loader2 size={13} className="animate-spin" /> : <Link2 size={13} />}
                        {calendarEnabled ? t("calendarDisable") : t("calendarEnable")}
                      </button>
                      {calendarFeedUrl && (
                        <button onClick={() => void copyCalendar()} className="inline-flex items-center gap-1.5 rounded-xl border border-primary/15 px-3 py-2 text-xs font-semibold text-primary">
                          <Copy size={13} /> {tc("copy")}
                        </button>
                      )}
                    </div>
                    {calendarFeedUrl && <p className="mt-2 break-all rounded-xl bg-surface px-3 py-2 text-[11px] text-slate-700">{calendarFeedUrl}</p>}
                  </div>
                )}

                {tab !== "home" && tab !== "pulse" && <h2 className="mt-5 text-xl font-black tracking-tight text-[#211732]">{t(tab)}</h2>}

                {tab === "pulse" && (
                  <CouplePulse
                    key={selectedSpace.id}
                    spaceId={selectedSpace.id}
                    readOnly={selectedSpace.status !== "active" || detail?.readOnly === true}
                  />
                )}

                {tab === "home" && detail && (
                  <div className="mt-3 space-y-3">
                    <div className="rounded-[22px] border border-violet-100 bg-white p-4 shadow-sm sm:p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="flex items-center gap-2 text-sm font-semibold text-primary"><Sparkles size={15} className="text-rose-500" /> {t("promptTitle")}</h3>
                          <p className="mt-1 text-sm text-primary">{detail.prompt ? promptText(detail.prompt) : t("promptWaiting")}</p>
                        </div>
                      </div>
                      {detail.prompt && (
                        <div className="mt-3">
                          {detail.prompt.myAnswer ? (
                            <div className="rounded-xl bg-rose-50 px-3 py-2.5">
                              <p className="text-[10px] font-bold uppercase tracking-wider text-rose-500">{t("promptYou")}</p>
                              <p className="mt-1 text-sm text-primary">{detail.prompt.myAnswer}</p>
                            </div>
                          ) : (
                            <textarea
                              value={promptDraft}
                              onChange={(event) => setPromptDraft(event.target.value)}
                              maxLength={2000}
                              rows={3}
                              placeholder={t("promptAnswerPlaceholder")}
                              className="w-full rounded-xl border border-primary/15 px-3 py-2 text-sm text-primary outline-none focus:border-rose-400"
                            />
                          )}
                          {!detail.prompt.myAnswer && (
                            <button onClick={() => void savePrompt()} disabled={Boolean(busy) || !promptDraft.trim()} className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                              {busy === "prompt" ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} {tc("save")}
                            </button>
                          )}
                          <div className="mt-2">
                            {detail.prompt.partnerAnswer ? (
                              <div className="rounded-xl bg-primary/5 px-3 py-2.5">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-700">{t("promptPartner")}</p>
                                <p className="mt-1 text-sm text-primary">{detail.prompt.partnerAnswer}</p>
                              </div>
                            ) : (
                              <p className="text-[11px] text-slate-700">{detail.prompt.partnerAnswered ? t("promptReveal") : t("promptWaiting")}</p>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="rounded-[22px] border border-violet-100 bg-white p-4 shadow-sm sm:p-5">
                      <h3 className="flex items-center gap-2 text-sm font-semibold text-primary"><CheckCircle2 size={15} className="text-rose-500" /> {t("checkinTitle")}</h3>
                      <p className="mt-1 text-xs text-slate-700">{t("checkinBody")}</p>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {["great", "good", "okay", "low", "hard"].map((mood) => {
                          const emoji: Record<string, string> = { great: "😄", good: "🙂", okay: "😐", low: "😔", hard: "😞" };
                          return (
                            <button key={mood} onClick={() => setCheckinMood(mood)} aria-label={mood} className={`rounded-full px-3 py-1.5 text-base ${checkinMood === mood ? "bg-rose-500" : "bg-rose-50"}`}>{emoji[mood]}</button>
                          );
                        })}
                      </div>
                      <div className="mt-3 flex items-center gap-2">
                        <span className="text-[11px] font-medium text-slate-700">{t("checkinScore")}</span>
                        {[1, 2, 3, 4, 5].map((score) => (
                          <button key={score} onClick={() => setCheckinScore(score)} className={`h-7 w-7 rounded-full text-[11px] font-bold ${checkinScore === score ? "bg-rose-500 text-white" : "bg-rose-50 text-rose-600"}`}>{score}</button>
                        ))}
                      </div>
                      <textarea value={checkinNote} onChange={(event) => setCheckinNote(event.target.value)} maxLength={2000} rows={2} placeholder={t("checkinNote")} className="mt-3 w-full rounded-xl border border-primary/15 px-3 py-2 text-sm text-primary outline-none focus:border-rose-400" />
                      <button onClick={() => void saveCheckin()} disabled={Boolean(busy)} className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                        {busy === "checkin" ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} {tc("submit")}
                      </button>
                      {detail.checkin.mine && <p className="mt-2 text-[11px] font-medium text-emerald-600">{tc("done")}</p>}
                      {detail.checkin.mine && detail.checkin.partner && <p className="mt-1 text-[11px] font-medium text-emerald-600">{t("checkinBoth")}</p>}
                    </div>

                    <div className="rounded-[22px] border border-violet-100 bg-white p-4 shadow-sm sm:p-5">
                      <h3 className="text-sm font-semibold text-primary">{t("upcomingTitle")}</h3>
                      {detail.upcoming.length === 0 ? (
                        <p className="mt-2 text-xs text-slate-700">{t("upcomingEmpty")}</p>
                      ) : (
                        <div className="mt-2 space-y-2">
                          {detail.upcoming.map((item) => (
                            <div key={`${item.type}:${item.id}`} className="flex items-center gap-3 rounded-xl bg-surface px-3 py-2">
                              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-rose-100 text-rose-600">
                                {item.type === "goal" ? <Target size={14} /> : item.type === "anniversary" ? <Heart size={14} /> : <Flag size={14} />}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-semibold text-primary">{item.type === "anniversary" ? t("anniversary") : item.title}</p>
                                <p className="text-[10px] text-slate-700">{dateLabel(item.date)}</p>
                              </div>
                              {item.recurring && <span className="rounded-full bg-white px-2 py-0.5 text-[9px] font-semibold text-slate-700">{t("repeatYearly")}</span>}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {tab === "memories" && (
                  <div className="mt-3 space-y-3">
                    <button onClick={() => setMemoryOpen((open) => !open)} className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-3 py-2 text-xs font-semibold text-white"><Plus size={13} /> {t("addMemory")}</button>
                    {memoryOpen && (
                      <div className="rounded-[22px] border border-violet-100 bg-white p-4 shadow-sm sm:p-5">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <input value={memoryForm.title} onChange={(event) => setMemoryForm({ ...memoryForm, title: event.target.value })} maxLength={120} placeholder={t("memoryTitle")} className="rounded-xl border border-primary/15 px-3 py-2 text-sm text-primary outline-none focus:border-rose-400" />
                          <input type="date" value={memoryForm.memoryOn} onChange={(event) => setMemoryForm({ ...memoryForm, memoryOn: event.target.value })} className="rounded-xl border border-primary/15 px-3 py-2 text-sm text-primary outline-none focus:border-rose-400" />
                          <input value={memoryForm.place} onChange={(event) => setMemoryForm({ ...memoryForm, place: event.target.value })} maxLength={160} placeholder={t("memoryPlace")} className="rounded-xl border border-primary/15 px-3 py-2 text-sm text-primary outline-none focus:border-rose-400 sm:col-span-2" />
                          <textarea value={memoryForm.body} onChange={(event) => setMemoryForm({ ...memoryForm, body: event.target.value })} maxLength={4000} rows={3} placeholder={t("memoryStory")} className="rounded-xl border border-primary/15 px-3 py-2 text-sm text-primary outline-none focus:border-rose-400 sm:col-span-2" />
                          <label className="flex flex-wrap items-center gap-2 text-sm font-semibold text-primary sm:col-span-2">
                            {moments("addPhoto")}
                            <input type="file" accept="image/jpeg,image/png,image/webp" disabled={Boolean(busy)}
                              onChange={(event) => setMemoryPhoto(event.target.files?.[0] ?? null)} className="max-w-full text-sm font-normal" />
                          </label>
                        </div>
                        <button onClick={() => void addMemory()} disabled={Boolean(busy) || !memoryForm.title.trim()} className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                          {busy === "memory" ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} {tc("save")}
                        </button>
                      </div>
                    )}
                    {memories.length === 0 ? <p className="rounded-2xl bg-white px-4 py-8 text-center text-xs text-slate-700">{t("noMemories")}</p> : memories.map((memory) => (
                      <div key={memory.id} className="rounded-[22px] border border-violet-100 bg-white p-4 shadow-sm sm:p-5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-semibold text-primary">{memory.title}</h3>
                            <p className="mt-0.5 text-[11px] text-slate-700">{dateLabel(memory.memoryOn)}{memory.place ? ` · ${memory.place}` : ""}</p>
                          </div>
                          <button disabled={selectedSpace.status !== "active" || Boolean(busy)} onClick={() => void removeEntity("memories", memory.id)} className="rounded-lg p-1.5 text-slate-700 hover:bg-rose-50 hover:text-rose-600" aria-label={tc("delete")}><Trash2 size={14} /></button>
                        </div>
                        {memory.photoUrl && <MemoryPhoto path={memory.photoUrl} alt={memory.title} />}
                        {memory.body && <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-primary">{memory.body}</p>}
                        {memory.tags.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{memory.tags.map((tag) => <span key={tag} className="rounded-full bg-rose-50 px-2 py-0.5 text-[9px] font-semibold text-rose-600">{tag}</span>)}</div>}
                      </div>
                    ))}
                  </div>
                )}

                {tab === "milestones" && (
                  <div className="mt-3 space-y-3">
                    <button onClick={() => setMilestoneOpen((open) => !open)} className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-3 py-2 text-xs font-semibold text-white"><Plus size={13} /> {t("addMilestone")}</button>
                    {milestoneOpen && (
                      <div className="rounded-[22px] border border-violet-100 bg-white p-4 shadow-sm sm:p-5">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <input value={milestoneForm.title} onChange={(event) => setMilestoneForm({ ...milestoneForm, title: event.target.value })} maxLength={120} placeholder={t("milestoneTitle")} className="rounded-xl border border-primary/15 px-3 py-2 text-sm text-primary outline-none focus:border-rose-400" />
                          <input type="date" value={milestoneForm.happenedOn} onChange={(event) => setMilestoneForm({ ...milestoneForm, happenedOn: event.target.value })} className="rounded-xl border border-primary/15 px-3 py-2 text-sm text-primary outline-none focus:border-rose-400" />
                          <textarea value={milestoneForm.description} onChange={(event) => setMilestoneForm({ ...milestoneForm, description: event.target.value })} maxLength={2000} rows={2} placeholder={t("milestoneDescription")} className="rounded-xl border border-primary/15 px-3 py-2 text-sm text-primary outline-none focus:border-rose-400 sm:col-span-2" />
                          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 sm:col-span-2">
                            <input type="checkbox" checked={milestoneForm.repeatYearly} onChange={(event) => setMilestoneForm({ ...milestoneForm, repeatYearly: event.target.checked })} className="h-4 w-4 rounded border-primary/20 text-rose-500" />
                            {t("repeatYearly")}
                          </label>
                        </div>
                        <button onClick={() => void addMilestone()} disabled={Boolean(busy) || !milestoneForm.title.trim()} className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                          {busy === "milestone" ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} {tc("save")}
                        </button>
                      </div>
                    )}
                    {milestones.length === 0 ? <p className="rounded-2xl bg-white px-4 py-8 text-center text-xs text-slate-700">{t("noMilestones")}</p> : milestones.map((milestone) => (
                      <div key={milestone.id} className="flex items-start gap-3 rounded-[22px] border border-violet-100 bg-white p-4 shadow-sm sm:p-5">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-500"><Flag size={16} /></div>
                        <div className="min-w-0 flex-1">
                          <h3 className="text-sm font-semibold text-primary">{milestone.title}</h3>
                          <p className="mt-0.5 text-[11px] text-slate-700">{dateLabel(milestone.happenedOn)}{milestone.recurrence !== "none" ? ` · ${t("repeatYearly")}` : ""}</p>
                          {milestone.description && <p className="mt-1 text-xs text-primary">{milestone.description}</p>}
                        </div>
                        <button onClick={() => void removeEntity("milestones", milestone.id)} className="rounded-lg p-1.5 text-slate-700 hover:bg-rose-50 hover:text-rose-600" aria-label={tc("delete")}><Trash2 size={14} /></button>
                      </div>
                    ))}
                  </div>
                )}

                {tab === "goals" && (
                  <div className="mt-3 space-y-3">
                    <button onClick={() => setGoalOpen((open) => !open)} className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-3 py-2 text-xs font-semibold text-white"><Plus size={13} /> {t("addGoal")}</button>
                    {goalOpen && (
                      <div className="rounded-[22px] border border-violet-100 bg-white p-4 shadow-sm sm:p-5">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <input value={goalForm.title} onChange={(event) => setGoalForm({ ...goalForm, title: event.target.value })} maxLength={120} placeholder={t("goalTitle")} className="rounded-xl border border-primary/15 px-3 py-2 text-sm text-primary outline-none focus:border-rose-400" />
                          <input type="date" value={goalForm.targetOn} onChange={(event) => setGoalForm({ ...goalForm, targetOn: event.target.value })} className="rounded-xl border border-primary/15 px-3 py-2 text-sm text-primary outline-none focus:border-rose-400" />
                        </div>
                        <button onClick={() => void addGoal()} disabled={Boolean(busy) || !goalForm.title.trim()} className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                          {busy === "goal" ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} {tc("save")}
                        </button>
                      </div>
                    )}
                    {goals.length === 0 ? <p className="rounded-2xl bg-white px-4 py-8 text-center text-xs text-slate-700">{t("noGoals")}</p> : goals.map((goal) => (
                      <div key={goal.id} className="rounded-[22px] border border-violet-100 bg-white p-4 shadow-sm sm:p-5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className={`text-sm font-semibold ${goal.status === "done" ? "text-slate-700 line-through" : "text-primary"}`}>{goal.title}</h3>
                            <p className="mt-0.5 text-[11px] text-slate-700">{goal.targetOn ? dateLabel(goal.targetOn) : goalStatusLabel(goal.status)}</p>
                          </div>
                          <div className="flex items-center gap-1">
                            {goal.status !== "done" && (
                              <button onClick={() => void updateGoal(goal, "done")} className="rounded-lg bg-emerald-50 p-1.5 text-emerald-600" aria-label={tc("done")}><Check size={14} /></button>
                            )}
                            <button onClick={() => void removeEntity("goals", goal.id)} className="rounded-lg p-1.5 text-slate-700 hover:bg-rose-50 hover:text-rose-600" aria-label={tc("delete")}><Trash2 size={14} /></button>
                          </div>
                        </div>
                        <div className="mt-2 flex items-center gap-2">
                          <select value={goal.status} onChange={(event) => void updateGoal(goal, event.target.value)} className="rounded-lg border border-primary/15 bg-white px-2 py-1 text-[11px] font-medium text-slate-700">
                            {["idea", "planned", "in_progress", "done", "dropped"].map((status) => <option key={status} value={status}>{goalStatusLabel(status)}</option>)}
                          </select>
                          <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${goal.status === "done" ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600"}`}>{goalStatusLabel(goal.status)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {tab === "timeline" && (
                  <div className="mt-3 rounded-[22px] border border-violet-100 bg-white p-4 shadow-sm sm:p-5">
                    {timeline.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-700">{t("timelineEmpty")}</p>
                    ) : (
                      <div className="space-y-3">
                        {timeline.map((item) => (
                          <div key={item.id} className="flex items-start gap-3">
                            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-500">
                              {item.entityType === "memory" ? <Sparkles size={14} /> : item.entityType === "goal" ? <Target size={14} /> : item.entityType === "milestone" ? <Flag size={14} /> : item.entityType === "checkin" ? <CheckCircle2 size={14} /> : <Heart size={14} />}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-primary">{item.actor?.name || t("title")}</p>
                              <p className="text-[11px] text-slate-700">{activityLabel(item)}</p>
                            </div>
                            <span className="shrink-0 text-[10px] text-slate-700">{timeLabel(item.createdAt)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
