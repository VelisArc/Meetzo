"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive, Clock3, Heart, ImagePlus, Laugh, Loader2, Lock, Mail, Pencil, Send, Smile, Sparkles,
  Trash2, Unlock, X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import {
  cancelCapsule, createCapsule, fetchCapsuleMedia, getCapsule, getCapsuleMatches,
  getCapsuleStats, listCapsules, openCapsule, reactToCapsule, removeCapsuleMedia, updateCapsule,
  uploadCapsuleMedia,
  type Capsule, type CapsuleCounts, type CapsuleIdea, type CapsuleStats, type EligibleCapsuleMatch,
} from "@/lib/timeCapsules";

const THEMES = [
  { id: "rose", className: "from-rose-100 to-pink-50", ring: "ring-rose-300", dot: "bg-rose-400" },
  { id: "sunset", className: "from-orange-100 to-amber-50", ring: "ring-orange-300", dot: "bg-orange-400" },
  { id: "ocean", className: "from-sky-100 to-cyan-50", ring: "ring-sky-300", dot: "bg-sky-400" },
  { id: "forest", className: "from-emerald-100 to-lime-50", ring: "ring-emerald-300", dot: "bg-emerald-400" },
  { id: "midnight", className: "from-indigo-100 to-slate-50", ring: "ring-indigo-300", dot: "bg-indigo-400" },
  { id: "lavender", className: "from-violet-100 to-fuchsia-50", ring: "ring-violet-300", dot: "bg-violet-400" },
] as const;

const REACTIONS = [
  { id: "heart", icon: Heart, label: "Love" },
  { id: "laugh", icon: Laugh, label: "Laughed" },
  { id: "tears", icon: Smile, label: "Moved" },
  { id: "wow", icon: Sparkles, label: "Wow" },
  { id: "hug", icon: Mail, label: "Hug" },
] as const;

const fieldClass = "mt-1.5 h-11 w-full rounded-xl border border-primary/10 bg-white px-3 text-sm text-primary outline-none transition focus:border-primary/35 focus:ring-2 focus:ring-primary/10";

function themeOf(id: string) {
  return THEMES.find((theme) => theme.id === id) || THEMES[0];
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function formatCountdown(target: string, now: number): string {
  const ms = Date.parse(target) - now;
  if (!Number.isFinite(ms)) return "Soon";
  if (ms <= 0) return "Ready to open";
  const minutes = Math.ceil(ms / 60_000);
  const days = Math.floor(minutes / 1_440);
  const hours = Math.floor((minutes % 1_440) / 60);
  const rest = minutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${rest}m`;
  return `${rest}m`;
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : "—";
}

function toDateTimeInput(date: Date): string {
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return shifted.toISOString().slice(0, 16);
}

function defaultUnlock(): string {
  return toDateTimeInput(new Date(Date.now() + 24 * 60 * 60_000));
}

function statusTone(status: Capsule["status"]): string {
  switch (status) {
    case "sealed": return "bg-amber-50 text-amber-700";
    case "delivered": return "bg-sky-50 text-sky-700";
    case "opened": return "bg-emerald-50 text-emerald-700";
    default: return "bg-slate-100 text-slate-600";
  }
}

function Avatar({ person }: { person: Capsule["sender"] }) {
  return person.photo
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={person.photo} alt="" className="h-8 w-8 rounded-full object-cover" />
    : <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
        {person.name.slice(0, 1).toUpperCase()}
      </span>;
}

export default function TimeCapsulesHub() {
  const t = useTranslations("capsules");
  const { user, loading: authLoading } = useAuth();
  const [tab, setTab] = useState<"inbox" | "sent">("inbox");
  const [items, setItems] = useState<Capsule[]>([]);
  const [counts, setCounts] = useState<CapsuleCounts>({ sealedSent: 0, sealedReceived: 0, awaitingOpen: 0, opened: 0 });
  const [stats, setStats] = useState<CapsuleStats | null>(null);
  const [ideas, setIdeas] = useState<CapsuleIdea[]>([]);
  const [matches, setMatches] = useState<EligibleCapsuleMatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [composerOpen, setComposerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [recipient, setRecipient] = useState("self");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [theme, setTheme] = useState("rose");
  const [unlockAt, setUnlockAt] = useState(defaultUnlock);
  const [selected, setSelected] = useState<Capsule | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [mediaUrl, setMediaUrl] = useState("");
  const [mediaBusy, setMediaBusy] = useState(false);
  const [acting, setActing] = useState("");
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editMessage, setEditMessage] = useState("");
  const [editUnlock, setEditUnlock] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const fileInput = useRef<HTMLInputElement | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await listCapsules({ box: tab, limit: 50 });
      setItems(data.items);
      setCounts(data.counts);
    } catch (loadError) {
      setError(messageOf(loadError, t("loadError")));
    } finally {
      setLoading(false);
    }
  }, [tab, t]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) { setLoading(false); return; }
    void refresh();
  }, [authLoading, user, refresh]);

  useEffect(() => {
    if (!user) return;
    void getCapsuleStats().then((data) => { setStats(data.stats); setIdeas(data.ideas); }).catch(() => {});
    void getCapsuleMatches().then(setMatches).catch(() => {});
  }, [user]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!user) return;
    const timer = setInterval(() => { void refresh(); }, 90_000);
    return () => clearInterval(timer);
  }, [user, refresh]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const id = new URLSearchParams(window.location.search).get("capsule");
    if (id) void openDetail(id);
    // Deep links are read once on mount; openDetail is stable for this purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  useEffect(() => {
    let objectUrl = "";
    let cancelled = false;
    setMediaUrl("");
    if (!selected?.hasMedia) return;
    void fetchCapsuleMedia(selected.id).then((url) => {
      if (cancelled) { URL.revokeObjectURL(url); return; }
      objectUrl = url;
      setMediaUrl(url);
    }).catch(() => {});
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [selected?.id, selected?.hasMedia]);

  const openDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    setError("");
    try {
      const data = await getCapsule(id);
      setSelected(data.capsule);
      setEditing(false);
      setEditTitle(data.capsule.title);
      setEditMessage(data.capsule.message || "");
      setEditUnlock(toDateTimeInput(new Date(data.capsule.unlockAt)));
    } catch (detailError) {
      setError(messageOf(detailError, t("loadError")));
    } finally {
      setDetailLoading(false);
    }
  }, [t]);

  const closeDetail = () => { setSelected(null); setMediaUrl(""); setEditing(false); };

  const submit = async () => {
    setSaving(true);
    setError("");
    try {
      const matchId = recipient.startsWith("match:") ? recipient.slice(6) : undefined;
      const recipientUid = recipient === "self" ? user?.uid : undefined;
      const parsed = new Date(unlockAt);
      if (!Number.isFinite(parsed.getTime())) throw new Error(t("invalidDate"));
      await createCapsule({ matchId, recipientUid, title, message, theme, unlockAt: parsed.toISOString() });
      setTitle("");
      setMessage("");
      setTheme("rose");
      setUnlockAt(defaultUnlock());
      setComposerOpen(false);
      setNotice(t("sealedNotice"));
      await refresh();
      getCapsuleStats().then((data) => setStats(data.stats)).catch(() => {});
    } catch (saveError) {
      setError(messageOf(saveError, t("saveError")));
    } finally {
      setSaving(false);
    }
  };

  const doOpen = async (capsule: Capsule) => {
    setActing("open");
    setError("");
    try {
      const data = await openCapsule(capsule.id);
      setSelected(data.capsule);
      setNotice(t("openedNotice"));
      await refresh();
    } catch (openError) {
      setError(messageOf(openError, t("actionError")));
    } finally {
      setActing("");
    }
  };

  const doReact = async (capsule: Capsule, reaction: string) => {
    setActing(`react:${reaction}`);
    setError("");
    try {
      await reactToCapsule(capsule.id, reaction);
      await openDetail(capsule.id);
    } catch (reactError) {
      setError(messageOf(reactError, t("actionError")));
    } finally {
      setActing("");
    }
  };

  const doCancel = async (capsule: Capsule) => {
    if (!window.confirm(t("confirmCancel"))) return;
    setActing("cancel");
    setError("");
    try {
      await cancelCapsule(capsule.id);
      closeDetail();
      await refresh();
    } catch (cancelError) {
      setError(messageOf(cancelError, t("actionError")));
    } finally {
      setActing("");
    }
  };

  const doSaveEdit = async (capsule: Capsule) => {
    setActing("edit");
    setError("");
    try {
      const parsed = new Date(editUnlock);
      const data = await updateCapsule(capsule.id, {
        title: editTitle,
        message: editMessage,
        unlockAt: Number.isFinite(parsed.getTime()) ? parsed.toISOString() : undefined,
      });
      setSelected(data.capsule);
      setEditing(false);
      await refresh();
    } catch (editError) {
      setError(messageOf(editError, t("actionError")));
    } finally {
      setActing("");
    }
  };

  const onPickPhoto = async (file: File | undefined) => {
    if (!file || !selected) return;
    setMediaBusy(true);
    setError("");
    try {
      await uploadCapsuleMedia(selected.id, file);
      await openDetail(selected.id);
    } catch (uploadError) {
      setError(messageOf(uploadError, t("actionError")));
    } finally {
      setMediaBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const doRemovePhoto = async () => {
    if (!selected) return;
    setMediaBusy(true);
    try {
      await removeCapsuleMedia(selected.id);
      await openDetail(selected.id);
    } catch (removeError) {
      setError(messageOf(removeError, t("actionError")));
    } finally {
      setMediaBusy(false);
    }
  };

  const ideaChips = useMemo(() => ideas.slice(0, 4), [ideas]);
  const inboxCount = counts.sealedReceived + counts.awaitingOpen;

  if (!authLoading && !user) {
    return <main className="mx-auto w-full max-w-5xl px-4 py-16 text-center">
      <Lock className="mx-auto h-10 w-10 text-primary/40" />
      <h1 className="mt-4 text-xl font-semibold text-primary">{t("title")}</h1>
      <p className="mt-2 text-sm text-primary-muted">{t("signIn")}</p>
    </main>;
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-24 pt-6 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary/50">
            <Mail className="h-4 w-4" /> {t("eyebrow")}
          </p>
          <h1 className="mt-2 text-2xl font-semibold text-primary sm:text-3xl">{t("title")}</h1>
          <p className="mt-2 max-w-2xl text-sm text-primary-muted">{t("subtitle")}</p>
        </div>
        <button type="button" onClick={() => setComposerOpen((open) => !open)}
          className="inline-flex h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-white transition hover:opacity-90">
          {composerOpen ? <X className="h-4 w-4" /> : <Send className="h-4 w-4" />}
          {composerOpen ? t("close") : t("newCapsule")}
        </button>
      </header>

      <section className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: t("stats.sealedSent"), value: stats?.sealedSent ?? counts.sealedSent, icon: Lock },
          { label: t("stats.sealedReceived"), value: stats?.sealedReceived ?? counts.sealedReceived, icon: Mail },
          { label: t("stats.awaitingOpen"), value: stats?.awaitingOpen ?? counts.awaitingOpen, icon: Unlock },
          { label: t("stats.opened"), value: stats?.openedReceived ?? counts.opened, icon: Sparkles },
        ].map((card) => (
          <div key={card.label} className="rounded-2xl border border-primary/[0.07] bg-white p-4 shadow-sm">
            <card.icon className="h-4 w-4 text-primary/45" />
            <p className="mt-2 text-2xl font-semibold text-primary">{card.value}</p>
            <p className="text-xs text-primary-muted">{card.label}</p>
          </div>
        ))}
      </section>

      {stats?.nextUnlockAt ? (
        <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
          <Clock3 className="h-3.5 w-3.5" />
          {t("nextUnlock", { title: stats.nextUnlockTitle || t("aCapsule"), time: formatCountdown(stats.nextUnlockAt, now) })}
        </p>
      ) : null}

      {notice ? <p className="mt-4 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p> : null}
      {error ? <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}

      {composerOpen ? (
        <section className="mt-5 rounded-3xl border border-primary/[0.08] bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-primary">{t("composer.title")}</h2>
          <p className="mt-1 text-sm text-primary-muted">{t("composer.hint")}</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold text-primary/75">
              {t("composer.recipient")}
              <select value={recipient} onChange={(event) => setRecipient(event.target.value)} className={fieldClass}>
                <option value="self">{t("composer.self")}</option>
                {matches.map((match) => (
                  <option key={match.matchId} value={`match:${match.matchId}`}>{match.partner.name}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold text-primary/75">
              {t("composer.unlock")}
              <input type="datetime-local" value={unlockAt} min={toDateTimeInput(new Date(Date.now() + 31 * 60_000))}
                onChange={(event) => setUnlockAt(event.target.value)} className={fieldClass} />
            </label>
          </div>
          <label className="mt-3 block text-xs font-semibold text-primary/75">
            {t("composer.titleLabel")}
            <input value={title} maxLength={90} onChange={(event) => setTitle(event.target.value)}
              placeholder={t("composer.titlePlaceholder")} className={fieldClass} />
          </label>
          <label className="mt-3 block text-xs font-semibold text-primary/75">
            {t("composer.message")}
            <textarea value={message} maxLength={5000} rows={5} onChange={(event) => setMessage(event.target.value)}
              placeholder={t("composer.messagePlaceholder")}
              className="mt-1.5 w-full rounded-xl border border-primary/10 bg-white px-3 py-2.5 text-sm text-primary outline-none transition focus:border-primary/35 focus:ring-2 focus:ring-primary/10" />
            <span className="mt-1 block text-right text-[11px] font-normal text-primary/40">{message.length}/5000</span>
          </label>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-primary/75">{t("composer.theme")}</span>
            {THEMES.map((option) => (
              <button key={option.id} type="button" aria-label={option.id} aria-pressed={theme === option.id}
                onClick={() => setTheme(option.id)}
                className={`h-8 w-8 rounded-full bg-gradient-to-br ${option.className} ring-2 transition ${theme === option.id ? option.ring : "ring-transparent"}`} />
            ))}
          </div>
          {ideaChips.length ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {ideaChips.map((idea) => (
                <button key={idea.id} type="button" onClick={() => { setTitle(idea.prompt.slice(0, 60)); setMessage(idea.prompt); }}
                  className="rounded-full border border-primary/10 bg-surface px-3 py-1 text-left text-[11px] text-primary/70 transition hover:border-primary/30">
                  {idea.category} · {idea.prompt.slice(0, 44)}…
                </button>
              ))}
            </div>
          ) : null}
          <div className="mt-4 flex justify-end">
            <button type="button" disabled={saving || title.trim().length < 2 || !message.trim()} onClick={() => void submit()}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
              {t("composer.seal")}
            </button>
          </div>
        </section>
      ) : null}

      <div className="mt-6 flex items-center gap-1 rounded-full border border-primary/[0.08] bg-white p-1 text-sm font-semibold shadow-sm sm:w-fit">
        {(["inbox", "sent"] as const).map((value) => (
          <button key={value} type="button" onClick={() => setTab(value)}
            className={`flex-1 rounded-full px-5 py-2 transition sm:flex-none ${tab === value ? "bg-primary text-white" : "text-primary/60 hover:text-primary"}`}>
            {t(`tabs.${value}`)}{value === "inbox" && inboxCount > 0 ? ` · ${inboxCount}` : ""}
          </button>
        ))}
      </div>

      <section className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {loading ? (
          <div className="col-span-full flex items-center justify-center gap-2 py-16 text-sm text-primary-muted">
            <Loader2 className="h-4 w-4 animate-spin" /> {t("loading")}
          </div>
        ) : items.length === 0 ? (
          <div className="col-span-full rounded-3xl border border-dashed border-primary/15 bg-white/60 px-6 py-16 text-center">
            <Mail className="mx-auto h-9 w-9 text-primary/30" />
            <p className="mt-3 text-sm font-medium text-primary">{t(`empty.${tab}`)}</p>
            <p className="mt-1 text-xs text-primary-muted">{t("emptyHint")}</p>
          </div>
        ) : items.map((capsule) => {
          const palette = themeOf(capsule.theme);
          return (
            <button key={capsule.id} type="button" onClick={() => void openDetail(capsule.id)}
              className={`group flex h-full flex-col rounded-3xl border border-primary/[0.07] bg-gradient-to-br ${palette.className} p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md`}>
              <div className="flex items-start justify-between gap-2">
                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold uppercase tracking-wide ${statusTone(capsule.status)}`}>
                  {capsule.status === "sealed" ? <Lock className="h-3 w-3" /> : capsule.status === "opened" ? <Unlock className="h-3 w-3" /> : <Clock3 className="h-3 w-3" />}
                  {t(`status.${capsule.status}`)}
                </span>
                <Avatar person={capsule.isSender ? capsule.recipient : capsule.sender} />
              </div>
              <h3 className="mt-3 line-clamp-2 text-base font-semibold text-primary">{capsule.title}</h3>
              <p className="mt-1 text-xs text-primary/60">
                {capsule.isSender ? `${t("to")} ${capsule.recipient.name}` : `${t("from")} ${capsule.sender.name}`}
              </p>
              <p className="mt-auto pt-4 text-xs font-medium text-primary/70">
                {capsule.status === "sealed" ? formatCountdown(capsule.unlockAt, now) : capsule.status === "delivered" ? t("readyToOpen") : formatDate(capsule.openedAt || capsule.deliveredAt)}
              </p>
            </button>
          );
        })}
      </section>

      {selected ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true">
          <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-primary/45">
                  {selected.isSender ? `${t("from")} ${t("you")}` : `${t("from")} ${selected.sender.name}`}
                  {selected.isSender ? ` · ${t("to")} ${selected.recipient.name}` : ""}
                </p>
                <h2 className="mt-1 text-xl font-semibold text-primary">{selected.title}</h2>
              </div>
              <button type="button" onClick={closeDetail} aria-label={t("close")} className="rounded-full p-2 text-primary/50 hover:bg-primary/5">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-primary/60">
              <span className={`rounded-full px-2 py-1 font-bold uppercase ${statusTone(selected.status)}`}>{t(`status.${selected.status}`)}</span>
              <span className="inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5" /> {formatDate(selected.unlockAt)}</span>
              {selected.status === "sealed" ? <span>· {formatCountdown(selected.unlockAt, now)}</span> : null}
            </div>

            {detailLoading ? <div className="py-10 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-primary/40" /></div> : (
              <>
                {selected.locked ? (
                  <div className="mt-4 rounded-2xl border border-dashed border-primary/15 bg-surface px-4 py-10 text-center">
                    <Lock className="mx-auto h-8 w-8 text-primary/30" />
                    <p className="mt-2 text-sm font-medium text-primary">{t("lockedTitle")}</p>
                    <p className="mt-1 text-xs text-primary-muted">{t("lockedHint", { time: formatCountdown(selected.unlockAt, now) })}</p>
                  </div>
                ) : (
                  <p className="mt-4 whitespace-pre-wrap rounded-2xl bg-surface p-4 text-sm leading-relaxed text-primary">{selected.message}</p>
                )}

                {selected.hasMedia ? (
                  <div className="mt-3 overflow-hidden rounded-2xl border border-primary/10">
                    {mediaUrl
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={mediaUrl} alt="" className="max-h-80 w-full object-cover" />
                      : <div className="flex items-center justify-center gap-2 py-10 text-xs text-primary-muted"><Loader2 className="h-4 w-4 animate-spin" /> {t("loadingPhoto")}</div>}
                  </div>
                ) : null}

                {editing ? (
                  <div className="mt-4 space-y-3 rounded-2xl border border-primary/10 p-3">
                    <input value={editTitle} maxLength={90} onChange={(event) => setEditTitle(event.target.value)} className={fieldClass} />
                    <textarea value={editMessage} rows={4} onChange={(event) => setEditMessage(event.target.value)}
                      className="w-full rounded-xl border border-primary/10 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/10" />
                    <input type="datetime-local" value={editUnlock} onChange={(event) => setEditUnlock(event.target.value)} className={fieldClass} />
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setEditing(false)} className="rounded-full px-4 py-2 text-xs font-semibold text-primary/60">{t("cancel")}</button>
                      <button type="button" disabled={acting === "edit"} onClick={() => void doSaveEdit(selected)}
                        className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-white disabled:opacity-40">
                        {acting === "edit" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t("save")}
                      </button>
                    </div>
                  </div>
                ) : null}

                <div className="mt-4 flex flex-wrap gap-2">
                  {selected.canOpen ? (
                    <button type="button" disabled={acting === "open"} onClick={() => void doOpen(selected)}
                      className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-white disabled:opacity-40">
                      {acting === "open" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unlock className="h-4 w-4" />} {t("openNow")}
                    </button>
                  ) : null}
                  {selected.canEdit && !editing ? (
                    <button type="button" onClick={() => setEditing(true)}
                      className="inline-flex h-10 items-center gap-2 rounded-full border border-primary/15 px-4 text-sm font-semibold text-primary/70">
                      <Pencil className="h-4 w-4" /> {t("edit")}
                    </button>
                  ) : null}
                  {selected.canEdit ? (
                    <>
                      <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => void onPickPhoto(event.target.files?.[0])} />
                      <button type="button" disabled={mediaBusy} onClick={() => fileInput.current?.click()}
                        className="inline-flex h-10 items-center gap-2 rounded-full border border-primary/15 px-4 text-sm font-semibold text-primary/70 disabled:opacity-40">
                        {mediaBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />} {t("addPhoto")}
                      </button>
                      {selected.hasMedia ? (
                        <button type="button" disabled={mediaBusy} onClick={() => void doRemovePhoto()}
                          className="inline-flex h-10 items-center gap-2 rounded-full border border-red-200 px-4 text-sm font-semibold text-red-600 disabled:opacity-40">
                          <Trash2 className="h-4 w-4" /> {t("removePhoto")}
                        </button>
                      ) : null}
                    </>
                  ) : null}
                  {selected.canCancel ? (
                    <button type="button" disabled={acting === "cancel"} onClick={() => void doCancel(selected)}
                      className="inline-flex h-10 items-center gap-2 rounded-full border border-red-200 px-4 text-sm font-semibold text-red-600 disabled:opacity-40">
                      {acting === "cancel" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} {t("withdraw")}
                    </button>
                  ) : null}
                  {!selected.canCancel && !selected.canOpen ? (
                    <button type="button" onClick={() => void cancelCapsule(selected.id).then(() => { closeDetail(); void refresh(); })}
                      className="inline-flex h-10 items-center gap-2 rounded-full border border-primary/15 px-4 text-sm font-semibold text-primary/60">
                      <Archive className="h-4 w-4" /> {t("archive")}
                    </button>
                  ) : null}
                </div>

                {selected.status === "opened" ? (
                  <div className="mt-4 rounded-2xl bg-surface p-3">
                    <p className="text-xs font-semibold text-primary/60">{t("howDidItFeel")}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {REACTIONS.map((reaction) => (
                        <button key={reaction.id} type="button" disabled={!selected.canReact || acting === `react:${reaction.id}`}
                          onClick={() => void doReact(selected, reaction.id)}
                          aria-pressed={selected.reaction === reaction.id}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${selected.reaction === reaction.id ? "border-primary bg-primary text-white" : "border-primary/15 bg-white text-primary/70"} disabled:opacity-50`}>
                          <reaction.icon className="h-3.5 w-3.5" /> {reaction.label}
                        </button>
                      ))}
                    </div>
                    {selected.reaction ? <p className="mt-2 text-[11px] text-primary/50">{t("reacted")}</p> : null}
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>
      ) : null}
    </main>
  );
}
