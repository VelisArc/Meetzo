"use client";
/* eslint-disable @next/next/no-img-element -- venue photos may come from any external host */

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, Check, Clock3, Heart, Loader2, MapPin, Plus, RefreshCw, ShieldCheck, Star, Trash2, Users, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch } from "@/lib/database";

type MatchRow = { id: string; users: string[]; partner?: string; partnerUid?: string };
type Venue = { id: string; name: string; description: string; category: string; address: string; city: string; country: string; website: string | null; photoUrl: string | null; priceLevel: number; rating: number; ratingCount: number; verified: boolean; tags: string[] };
type WindowRow = { weekday: number; startMinute: number; endMinute: number; timezone: string };
type Proposal = { id: string; matchId: string; role: "proposer" | "recipient"; counterpartName: string; counterpartPhoto: string | null; scheduledAt: string; durationMinutes: number; activity: string; note: string; status: string; venue: { id: string | null; label: string; address: string; url: string | null }; safetyPlanId: string | null; feedbackGiven: boolean };
type Ideas = { city: string; partner: { name: string }; hasAvailability: boolean; slots: Array<{ start: string; end: string; minutes: number }>; venues: Venue[] };
type Stats = { total: number; favoriteVenues: number; feedbackGiven: number; averageRatingReceived: number | null };
type Draft = { matchId: string; scheduledAt: string; durationMinutes: number; activity: string; venueId: string; venueLabel: string; venueAddress: string; venueUrl: string; note: string };

const CATEGORIES = ["cafe", "restaurant", "bar", "park", "museum", "gallery", "cinema", "bookstore", "market", "walk", "activity", "other"];
const ACTIVITIES = ["coffee", "meal", "drinks", "walk", "museum", "movie", "other"];
const initialDate = () => { const date = new Date(Date.now() + 2 * 60 * 60_000); date.setMinutes(Math.ceil(date.getMinutes() / 15) * 15, 0, 0); date.setMinutes(date.getMinutes() - date.getTimezoneOffset()); return date.toISOString().slice(0, 16); };
const toInputDate = (value: string) => { const date = new Date(value); if (!Number.isFinite(date.getTime())) return initialDate(); date.setMinutes(date.getMinutes() - date.getTimezoneOffset()); return date.toISOString().slice(0, 16); };
const toMinutes = (value: string) => { const [hour, minute] = value.split(":").map(Number); return hour * 60 + minute; };
const toTime = (value: number) => `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(path, init);
  const body = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(body.error || "request_failed");
  return body;
}

export default function MeetupConcierge() {
  const t = useTranslations("meetupConcierge");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [tab, setTab] = useState<"plans" | "venues" | "availability" | "calendar">("plans");
  const [nowMs, setNowMs] = useState(0);
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [matchNames, setMatchNames] = useState<Record<string, string>>({});
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [stats, setStats] = useState<Stats>({ total: 0, favoriteVenues: 0, feedbackGiven: 0, averageRatingReceived: null });
  const [venues, setVenues] = useState<Venue[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [windows, setWindows] = useState<WindowRow[]>([]);
  const [ideas, setIdeas] = useState<Ideas | null>(null);
  const [selectedMatchId, setSelectedMatchId] = useState("");
  const [proposalView, setProposalView] = useState<"all" | "pending" | "upcoming" | "history">("all");
  const [focusedProposalId, setFocusedProposalId] = useState("");
  const [draft, setDraft] = useState<Draft>({ matchId: "", scheduledAt: initialDate(), durationMinutes: 90, activity: "coffee", venueId: "", venueLabel: "", venueAddress: "", venueUrl: "", note: "" });
  const [counterId, setCounterId] = useState("");
  const [search, setSearch] = useState("");
  const [city, setCity] = useState("");
  const [availabilityDraft, setAvailabilityDraft] = useState({ weekday: 6, start: "18:00", end: "21:00" });
  const [calendarEnabled, setCalendarEnabled] = useState(false);
  const [feedUrl, setFeedUrl] = useState("");
  const [venueDraft, setVenueDraft] = useState({ name: "", city: "", country: "", address: "", category: "cafe", description: "", priceLevel: 2 });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadProposals = useCallback(async (view = proposalView) => {
    const result = await request<{ items: Proposal[] }>(`/api/meetup/proposals?view=${view}`);
    setProposals(Array.isArray(result.items) ? result.items : []);
  }, [proposalView]);

  const refreshStats = useCallback(async () => {
    try { setStats(await request<Stats>("/api/meetup/stats")); }
    catch { /* Keep the last successful snapshot visible when only stats refresh fails. */ }
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [matchRows, planRows, availability, favoriteRows, calendar, summary] = await Promise.all([
        request<MatchRow[]>("/api/matches"),
        request<{ items: Proposal[] }>("/api/meetup/proposals?view=all"),
        request<{ windows: WindowRow[] }>("/api/meetup/availability"),
        request<{ items: Venue[] }>("/api/meetup/venues/favorites"),
        request<{ enabled: boolean }>("/api/meetup/calendar-token"),
        request<Stats>("/api/meetup/stats"),
      ]);
      const safeMatches = Array.isArray(matchRows) ? matchRows : [];
      setMatches(safeMatches);
      setProposals(Array.isArray(planRows.items) ? planRows.items : []);
      setWindows(Array.isArray(availability.windows) ? availability.windows : []);
      setFavorites((favoriteRows.items || []).map((venue) => venue.id));
      setStats(summary);
      setCalendarEnabled(Boolean(calendar.enabled));
      const first = safeMatches[0]?.id || "";
      setSelectedMatchId((current) => safeMatches.some((match) => match.id === current) ? current : first);
      setLoading(false);
    } catch {
      setLoading(false); setError(t("loadFailed"));
    }
  }, [t]);

  useEffect(() => {
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!user) { router.replace("/auth"); return; }
    void load();
  }, [authLoading, user, user?.uid, router, load]);

  useEffect(() => {
    if (!selectedMatchId || !user) { setIdeas(null); return; }
    let active = true;
    void request<Ideas>(`/api/meetup/ideas?matchId=${encodeURIComponent(selectedMatchId)}`)
      .then((result) => { if (active) { setIdeas(result); setMatchNames((current) => ({ ...current, [selectedMatchId]: result.partner.name })); if (result.city) setCity((current) => current || result.city); } })
      .catch(() => { if (active) setIdeas(null); });
    return () => { active = false; };
  }, [selectedMatchId, user, user?.uid]);

  useEffect(() => {
    const proposalId = new URLSearchParams(window.location.search).get("proposal") || "";
    if (!proposalId) return;
    setFocusedProposalId(proposalId);
    setTab("plans");
    setProposalView("all");
    if (!proposals.some((proposal) => proposal.id === proposalId)) return;
    requestAnimationFrame(() => {
      const target = document.getElementById(`meetup-proposal-${proposalId}`);
      target?.scrollIntoView({ behavior: "smooth", block: "center" });
      target?.focus({ preventScroll: true });
    });
  }, [proposals]);

  const loadVenues = useCallback(async () => {
    setBusy("venues"); setError("");
    try {
      const params = new URLSearchParams({ limit: "40" });
      if (search.trim()) params.set("q", search.trim());
      if (city.trim()) params.set("city", city.trim());
      const result = await request<{ items: Venue[] }>(`/api/meetup/venues?${params}`);
      setVenues(result.items || []);
    } catch { setError(t("actionFailed")); }
    finally { setBusy(""); }
  }, [search, city, t]);

  useEffect(() => { if (tab === "venues" && user) void loadVenues(); }, [tab, user, user?.uid, loadVenues]);

  const dayNames = useMemo(() => Array.from({ length: 7 }, (_, index) => new Intl.DateTimeFormat(locale, { weekday: "long" }).format(new Date(Date.UTC(2024, 0, 7 + index)))), [locale]);
  const dateFormatter = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }), [locale]);

  const updateDraft = (key: keyof Draft, value: string | number) => setDraft((current) => ({ ...current, [key]: value }));
  const chooseVenue = (venue: Venue) => {
    setDraft((current) => ({ ...current, venueId: venue.id, venueLabel: venue.name, venueAddress: [venue.address, venue.city, venue.country].filter(Boolean).join(", "), venueUrl: venue.website || "" }));
    setTab("plans");
    setNotice(t("chooseVenue"));
  };

  const submitProposal = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedMatchId) return;
    setBusy("proposal"); setError(""); setNotice("");
    try {
      const payload = { matchId: selectedMatchId, scheduledAt: new Date(draft.scheduledAt).toISOString(), durationMinutes: draft.durationMinutes, activity: draft.activity, venueId: draft.venueId || null, venueLabel: draft.venueLabel, venueAddress: draft.venueAddress, venueUrl: draft.venueUrl || null, note: draft.note };
      await request(counterId ? `/api/meetup/proposals/${encodeURIComponent(counterId)}/counter` : "/api/meetup/proposals", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      setCounterId(""); setDraft((current) => ({ ...current, scheduledAt: initialDate(), venueId: "", venueLabel: "", venueAddress: "", venueUrl: "", note: "" }));
      setProposalView("all");
      await Promise.all([loadProposals("all"), refreshStats()]); setNotice(t("planSent"));
    } catch { setError(t("actionFailed")); }
    finally { setBusy(""); }
  };

  const runProposalAction = async (proposal: Proposal, action: string, body: Record<string, unknown> = {}) => {
    setBusy(`${action}:${proposal.id}`); setError(""); setNotice("");
    try {
      const result = await request<{ safetyPlanId?: string }>(`/api/meetup/proposals/${encodeURIComponent(proposal.id)}/${action}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      await Promise.all([loadProposals(proposalView), refreshStats()]);
      if (action === "safety-plan" && result.safetyPlanId) setNotice(t("safetyPlanReady"));
      else setNotice(t("updated"));
    } catch { setError(t("actionFailed")); }
    finally { setBusy(""); }
  };

  const saveAvailability = async () => {
    setBusy("availability"); setError(""); setNotice("");
    try {
      await request("/api/meetup/availability", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", windows }) });
      setNotice(t("updated"));
      if (selectedMatchId) {
        const next = await request<Ideas>(`/api/meetup/ideas?matchId=${encodeURIComponent(selectedMatchId)}`);
        setIdeas(next);
      }
    } catch { setError(t("actionFailed")); }
    finally { setBusy(""); }
  };

  const toggleFavorite = async (venue: Venue) => {
    const isFavorite = favorites.includes(venue.id);
    setBusy(`favorite:${venue.id}`);
    try {
      if (isFavorite) await request(`/api/meetup/venues/${encodeURIComponent(venue.id)}/favorite`, { method: "DELETE" });
      else await request(`/api/meetup/venues/${encodeURIComponent(venue.id)}/favorite`, { method: "POST" });
      setFavorites((current) => isFavorite ? current.filter((id) => id !== venue.id) : [...current, venue.id]);
      await refreshStats();
    } catch { setError(t("actionFailed")); }
    finally { setBusy(""); }
  };

  const suggestVenue = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy("suggest"); setError(""); setNotice("");
    try {
      await request("/api/meetup/venues", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(venueDraft) });
      setVenueDraft({ name: "", city: city || "", country: "", address: "", category: "cafe", description: "", priceLevel: 2 });
      setNotice(t("suggestionSent"));
    } catch { setError(t("actionFailed")); }
    finally { setBusy(""); }
  };

  const saveCalendar = async (revoke = false) => {
    setBusy("calendar"); setError(""); setNotice(""); setFeedUrl("");
    try {
      if (revoke) {
        await request("/api/meetup/calendar-token", { method: "DELETE" });
        setCalendarEnabled(false); setNotice(t("calendarRevoked"));
      } else {
        const result = await request<{ feedUrl: string }>("/api/meetup/calendar-token", { method: "POST", body: "{}" });
        setCalendarEnabled(true); setFeedUrl(result.feedUrl); setNotice(t("calendarCreated"));
      }
    } catch { setError(t("actionFailed")); }
    finally { setBusy(""); }
  };

  const startCounter = (proposal: Proposal) => {
    setSelectedMatchId(proposal.matchId); setCounterId(proposal.id);
    setDraft({ matchId: proposal.matchId, scheduledAt: toInputDate(proposal.scheduledAt), durationMinutes: proposal.durationMinutes, activity: ACTIVITIES.includes(proposal.activity) ? proposal.activity : "coffee", venueId: proposal.venue.id || "", venueLabel: proposal.venue.label, venueAddress: proposal.venue.address, venueUrl: proposal.venue.url || "", note: proposal.note });
    setTab("plans");
  };

  if (authLoading || loading) return <main className="mx-auto flex min-h-[55vh] max-w-5xl items-center justify-center px-4"><Loader2 className="animate-spin text-primary" size={26} /><span className="sr-only">{tc("loading")}</span></main>;

  const card = "rounded-3xl border border-primary/10 bg-white p-5 shadow-sm sm:p-6";
  const tabs = [{ id: "plans", label: t("plans") }, { id: "venues", label: t("venues") }, { id: "availability", label: t("availability") }, { id: "calendar", label: t("calendar") }] as const;
  const statuses: Record<string, string> = { pending: t("statusPending"), accepted: t("statusAccepted"), declined: t("statusDeclined"), cancelled: t("statusCancelled"), completed: t("statusCompleted"), no_show: t("statusNoShow"), expired: t("statusExpired") };

  return <main className="mx-auto max-w-5xl space-y-5 px-4 py-6 pb-28 sm:py-10">
    <header className="flex items-start gap-3"><div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary/5 text-primary"><CalendarDays size={24} /></div><div className="min-w-0 flex-1"><p className="text-xs font-bold uppercase tracking-[.16em] text-primary/60">{t("eyebrow")}</p><h1 className="mt-1 text-3xl font-bold text-primary">{t("title")}</h1><p className="mt-2 text-sm leading-relaxed text-gray-600">{t("intro")}</p></div><button aria-label={tc("refresh")} onClick={() => void load()} className="grid h-10 w-10 shrink-0 place-items-center rounded-full border bg-white text-primary"><RefreshCw size={16} /></button></header>
    {(error || notice) && <p role={error ? "alert" : "status"} className={`rounded-2xl px-4 py-3 text-sm ${error ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"}`}>{error || notice}</p>}
    <section className="grid grid-cols-3 gap-2 sm:gap-3" aria-label={t("statsTitle")}><article className={`${card} p-3 sm:p-4`}><p className="text-xl font-bold text-primary">{stats.total}</p><p className="mt-1 text-[11px] text-gray-600">{t("plans")}</p></article><article className={`${card} p-3 sm:p-4`}><p className="text-xl font-bold text-primary">{stats.favoriteVenues}</p><p className="mt-1 text-[11px] text-gray-600">{t("favoritePlaces")}</p></article><article className={`${card} p-3 sm:p-4`}><p className="text-xl font-bold text-primary">{stats.averageRatingReceived?.toFixed(1) ?? "—"}</p><p className="mt-1 text-[11px] text-gray-600">{t("ratingReceived")}</p></article></section>
    <nav className="flex flex-wrap gap-2" aria-label={t("title")}>{tabs.map(({ id, label }) => <button key={id} type="button" onClick={() => setTab(id)} aria-current={tab === id ? "page" : undefined} className={`min-h-10 rounded-full px-4 text-sm font-semibold ${tab === id ? "bg-primary text-white" : "border bg-white text-primary"}`}>{label}</button>)}</nav>

    {tab === "plans" && <div className="space-y-5">
      <section className={card}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-bold text-gray-900">{counterId ? t("counterTitle") : t("createPlan")}</h2><p className="mt-1 text-xs text-gray-500">{t("chooseMatch")}</p></div>{counterId && <button type="button" onClick={() => setCounterId("")} className="inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-xs font-semibold"><X size={14} />{tc("cancel")}</button>}</div>
        {matches.length === 0 ? <div className="rounded-2xl bg-gray-50 p-4"><p className="text-sm text-gray-600">{t("noMatches")}</p><button type="button" onClick={() => router.push("/matches")} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white"><Users size={15} />{t("openMatches")}</button></div> : <>
          <label className="mb-4 block text-xs font-semibold text-gray-600">{t("match")}<select value={selectedMatchId} onChange={(event) => { setSelectedMatchId(event.target.value); updateDraft("venueId", ""); }} className="mt-1 min-h-11 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm"><option value="">{t("chooseMatch")}</option>{matches.map((match) => <option key={match.id} value={match.id}>{matchNames[match.id] || match.partner || match.partnerUid || match.id}</option>)}</select></label>
          {ideas?.slots?.length ? <div className="mb-4 rounded-2xl bg-primary/[0.04] p-4"><p className="mb-2 text-xs font-bold text-primary">{t("suggestedTimes", { name: ideas.partner.name })}</p><div className="flex flex-wrap gap-2">{ideas.slots.slice(0, 4).map((slot) => <button key={slot.start} type="button" onClick={() => updateDraft("scheduledAt", toInputDate(slot.start))} className="min-h-9 rounded-full border border-primary/20 bg-white px-3 text-xs font-semibold text-primary">{dateFormatter.format(new Date(slot.start))}</button>)}</div></div> : selectedMatchId && <p className="mb-4 rounded-2xl bg-amber-50 p-3 text-xs text-amber-800">{t("availabilityHint")}</p>}
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={submitProposal}>
            <label className="text-xs font-semibold text-gray-600">{t("dateTime")}<input required type="datetime-local" value={draft.scheduledAt} onChange={(event) => updateDraft("scheduledAt", event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border px-3 text-sm text-gray-900" /></label>
            <label className="text-xs font-semibold text-gray-600">{t("duration")}<select value={draft.durationMinutes} onChange={(event) => updateDraft("durationMinutes", Number(event.target.value))} className="mt-1 min-h-11 w-full rounded-xl border bg-white px-3 text-sm text-gray-900"><option value={45}>45 min</option><option value={60}>1 hour</option><option value={90}>90 min</option><option value={120}>2 hours</option></select></label>
            <label className="text-xs font-semibold text-gray-600">{t("activity")}<select value={draft.activity} onChange={(event) => updateDraft("activity", event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border bg-white px-3 text-sm text-gray-900">{ACTIVITIES.map((activity) => <option key={activity} value={activity}>{activity[0].toUpperCase() + activity.slice(1)}</option>)}</select></label>
            <label className="text-xs font-semibold text-gray-600">{t("venue")}<div className="mt-1 flex gap-2"><input required value={draft.venueLabel} onChange={(event) => setDraft((current) => ({ ...current, venueId: "", venueLabel: event.target.value }))} placeholder={t("venuePlaceholder")} className="min-h-11 min-w-0 flex-1 rounded-xl border px-3 text-sm text-gray-900" /><button type="button" onClick={() => setTab("venues")} className="shrink-0 rounded-xl border px-3 text-xs font-semibold text-primary">{t("browse")}</button></div></label>
            <label className="text-xs font-semibold text-gray-600 sm:col-span-2">{t("address")}<input value={draft.venueAddress} onChange={(event) => updateDraft("venueAddress", event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border px-3 text-sm text-gray-900" /></label>
            <label className="text-xs font-semibold text-gray-600 sm:col-span-2">{t("note")}<textarea value={draft.note} onChange={(event) => updateDraft("note", event.target.value)} maxLength={500} rows={3} className="mt-1 w-full rounded-xl border px-3 py-2 text-sm text-gray-900" /></label>
            <button type="submit" disabled={!selectedMatchId || Boolean(busy)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-bold text-white disabled:opacity-50 sm:col-span-2">{busy === "proposal" ? <Loader2 size={16} className="animate-spin" /> : <CalendarDays size={16} />}{t("send")}</button>
          </form>
        </>}
      </section>

      <section className={card}><div className="mb-4 flex flex-wrap items-center gap-2"><h2 className="mr-auto text-lg font-bold text-gray-900">{t("plans")}</h2>{(["all", "pending", "upcoming", "history"] as const).map((view) => <button key={view} type="button" onClick={() => { setProposalView(view); void loadProposals(view); }} aria-pressed={proposalView === view} className={`min-h-9 rounded-full px-3 text-xs font-semibold ${proposalView === view ? "bg-primary text-white" : "border text-gray-600"}`}>{t(view as never)}</button>)}</div>
        {proposals.length === 0 ? <p className="rounded-2xl bg-gray-50 p-6 text-center text-sm text-gray-500">{t("emptyPlans")}</p> : <div className="space-y-3">{proposals.map((proposal) => <article id={`meetup-proposal-${proposal.id}`} tabIndex={-1} key={proposal.id} className={`rounded-2xl border p-4 outline-none ${focusedProposalId === proposal.id ? "border-primary/50 ring-2 ring-primary/15" : "border-gray-100"}`}><div className="flex flex-wrap items-start gap-3"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="font-bold text-gray-900">{proposal.venue.label}</h3><span className="rounded-full bg-gray-100 px-2 py-1 text-[10px] font-semibold text-gray-600">{statuses[proposal.status] || proposal.status}</span></div><p className="mt-1 text-xs text-gray-600">{proposal.counterpartName} · {dateFormatter.format(new Date(proposal.scheduledAt))} · {proposal.durationMinutes} min</p>{proposal.venue.address && <p className="mt-1 inline-flex items-center gap-1 text-xs text-gray-500"><MapPin size={12} />{proposal.venue.address}</p>}{proposal.note && <p className="mt-2 whitespace-pre-wrap text-sm text-gray-700">{proposal.note}</p>}</div><span className="rounded-xl bg-primary/5 p-2 text-primary"><Clock3 size={18} /></span></div>
            <div className="mt-3 flex flex-wrap gap-2">{proposal.status === "pending" && proposal.role === "recipient" && <><button type="button" onClick={() => void runProposalAction(proposal, "accept")} disabled={Boolean(busy)} className="inline-flex min-h-9 items-center gap-1 rounded-full bg-emerald-600 px-3 text-xs font-bold text-white"><Check size={13} />{t("accept")}</button><button type="button" onClick={() => void runProposalAction(proposal, "decline")} disabled={Boolean(busy)} className="inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-xs font-semibold text-gray-700"><X size={13} />{t("decline")}</button></>}{["pending", "accepted"].includes(proposal.status) && <><button type="button" onClick={() => startCounter(proposal)} className="inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-xs font-semibold text-primary">{t("counter")}</button><button type="button" onClick={() => void runProposalAction(proposal, "cancel")} disabled={Boolean(busy)} className="inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-xs font-semibold text-gray-600">{t("cancelPlan")}</button></>}{proposal.status === "accepted" && <><button type="button" onClick={() => void runProposalAction(proposal, "safety-plan")} disabled={Boolean(busy) || Boolean(proposal.safetyPlanId)} className="inline-flex min-h-9 items-center gap-1 rounded-full border border-emerald-200 px-3 text-xs font-semibold text-emerald-700"><ShieldCheck size={13} />{t("safetyPlan")}</button><button type="button" onClick={() => void runProposalAction(proposal, "complete")} disabled={Boolean(busy)} className="inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-xs font-semibold text-gray-600">{t("complete")}</button>{Date.parse(proposal.scheduledAt) <= nowMs && <button type="button" onClick={() => void runProposalAction(proposal, "no-show")} disabled={Boolean(busy)} className="inline-flex min-h-9 items-center gap-1 rounded-full border border-rose-200 px-3 text-xs font-semibold text-rose-700"><X size={13} />{t("statusNoShow")}</button>}</>}{["completed", "no_show"].includes(proposal.status) && !proposal.feedbackGiven && <FeedbackForm proposal={proposal} busy={busy} onSubmit={(body) => void runProposalAction(proposal, "feedback", body)} t={t} />}</div>
          </article>)}</div>}
      </section>
    </div>}

    {tab === "venues" && <div className="space-y-5"><section className={card}><div className="mb-4 flex flex-wrap gap-2"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("searchVenues")} className="min-h-11 min-w-0 flex-1 rounded-xl border px-3 text-sm" /><input value={city} onChange={(event) => setCity(event.target.value)} placeholder={t("city")} className="min-h-11 w-36 rounded-xl border px-3 text-sm" /><button type="button" onClick={() => void loadVenues()} disabled={busy === "venues"} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-white"><RefreshCw size={14} />{tc("search")}</button></div><div className="grid gap-3 sm:grid-cols-2">{venues.length === 0 ? <p className="rounded-2xl bg-gray-50 p-5 text-sm text-gray-500 sm:col-span-2">{t("emptyVenues")}</p> : venues.map((venue) => <article key={venue.id} className="rounded-2xl border border-gray-100 p-4">{venue.photoUrl && <img src={venue.photoUrl} alt="" className="mb-3 h-32 w-full rounded-xl object-cover" loading="lazy" />}<div className="flex items-start gap-2"><div className="min-w-0 flex-1"><h3 className="font-bold text-gray-900">{venue.name} {venue.verified && <span title={t("verified")} className="inline-flex align-middle text-emerald-600"><Check size={14} /></span>}</h3><p className="mt-1 text-xs text-gray-500">{[venue.address, venue.city, venue.country].filter(Boolean).join(", ")}</p><p className="mt-1 text-xs text-gray-500">{venue.category[0].toUpperCase() + venue.category.slice(1)} · {"$".repeat(Math.max(1, Math.min(4, venue.priceLevel)))} · {venue.rating ? `★ ${venue.rating.toFixed(1)} (${venue.ratingCount})` : t("newVenue")}</p></div><button type="button" onClick={() => void toggleFavorite(venue)} aria-label={favorites.includes(venue.id) ? t("unfavorite") : t("favorite")} className="grid h-9 w-9 shrink-0 place-items-center rounded-full border text-rose-500"><Heart size={16} fill={favorites.includes(venue.id) ? "currentColor" : "none"} /></button></div><button type="button" onClick={() => chooseVenue(venue)} className="mt-3 min-h-9 w-full rounded-full bg-primary/5 text-xs font-bold text-primary">{t("chooseVenue")}</button></article>)}</div></section>
      <section className={card}><h2 className="text-lg font-bold text-gray-900">{t("suggestVenue")}</h2><p className="mt-1 text-xs text-gray-500">{t("suggestionInfo")}</p><form onSubmit={suggestVenue} className="mt-4 grid gap-3 sm:grid-cols-2"><input required minLength={2} maxLength={120} value={venueDraft.name} onChange={(event) => setVenueDraft((draft) => ({ ...draft, name: event.target.value }))} placeholder={t("venueName")} className="min-h-11 rounded-xl border px-3 text-sm" /><input required value={venueDraft.city} onChange={(event) => setVenueDraft((draft) => ({ ...draft, city: event.target.value }))} placeholder={t("city")} className="min-h-11 rounded-xl border px-3 text-sm" /><input value={venueDraft.country} onChange={(event) => setVenueDraft((draft) => ({ ...draft, country: event.target.value }))} placeholder={t("country")} className="min-h-11 rounded-xl border px-3 text-sm" /><input value={venueDraft.address} onChange={(event) => setVenueDraft((draft) => ({ ...draft, address: event.target.value }))} placeholder={t("address")} className="min-h-11 rounded-xl border px-3 text-sm" /><select value={venueDraft.category} onChange={(event) => setVenueDraft((draft) => ({ ...draft, category: event.target.value }))} className="min-h-11 rounded-xl border bg-white px-3 text-sm">{CATEGORIES.map((category) => <option key={category} value={category}>{t(category as never)}</option>)}</select><select value={venueDraft.priceLevel} onChange={(event) => setVenueDraft((draft) => ({ ...draft, priceLevel: Number(event.target.value) }))} className="min-h-11 rounded-xl border bg-white px-3 text-sm"><option value={1}>{t("priceLevel", { count: 1 })}</option><option value={2}>{t("priceLevel", { count: 2 })}</option><option value={3}>{t("priceLevel", { count: 3 })}</option><option value={4}>{t("priceLevel", { count: 4 })}</option></select><textarea maxLength={1000} value={venueDraft.description} onChange={(event) => setVenueDraft((draft) => ({ ...draft, description: event.target.value }))} placeholder={t("description")} rows={3} className="rounded-xl border px-3 py-2 text-sm sm:col-span-2" /><button type="submit" disabled={Boolean(busy)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-bold text-white disabled:opacity-50 sm:col-span-2">{busy === "suggest" ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}{t("submitSuggestion")}</button></form></section></div>}

    {tab === "availability" && <section className={card}><h2 className="text-lg font-bold text-gray-900">{t("availability")}</h2><p className="mt-1 text-sm text-gray-600">{t("availabilityInfo")}</p><div className="mt-4 grid gap-2 rounded-2xl bg-primary/[0.035] p-4 sm:grid-cols-[1fr_1fr_1fr_auto]"><select value={availabilityDraft.weekday} onChange={(event) => setAvailabilityDraft((draft) => ({ ...draft, weekday: Number(event.target.value) }))} className="min-h-10 rounded-xl border bg-white px-3 text-sm">{dayNames.map((day, index) => <option key={index} value={index}>{day}</option>)}</select><label className="text-xs font-semibold text-gray-600">{t("start")}<input type="time" value={availabilityDraft.start} onChange={(event) => setAvailabilityDraft((draft) => ({ ...draft, start: event.target.value }))} className="mt-1 min-h-10 w-full rounded-xl border px-2 text-sm" /></label><label className="text-xs font-semibold text-gray-600">{t("end")}<input type="time" value={availabilityDraft.end} onChange={(event) => setAvailabilityDraft((draft) => ({ ...draft, end: event.target.value }))} className="mt-1 min-h-10 w-full rounded-xl border px-2 text-sm" /></label><button type="button" onClick={() => { if (toMinutes(availabilityDraft.start) >= toMinutes(availabilityDraft.end)) { setError(t("invalidWindow")); return; } setWindows((current) => [...current, { weekday: availabilityDraft.weekday, startMinute: toMinutes(availabilityDraft.start), endMinute: toMinutes(availabilityDraft.end), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" }].sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute)); setError(""); }} className="inline-flex min-h-10 items-center justify-center gap-1 rounded-xl bg-primary px-3 text-xs font-bold text-white"><Plus size={14} />{t("addWindow")}</button></div><div className="mt-4 space-y-2">{windows.length === 0 ? <p className="rounded-2xl bg-gray-50 p-4 text-sm text-gray-500">{t("emptyAvailability")}</p> : windows.map((window, index) => <div key={`${window.weekday}:${window.startMinute}:${index}`} className="flex items-center gap-3 rounded-xl border border-gray-100 px-4 py-3"><span className="min-w-0 flex-1 text-sm font-semibold text-gray-800">{dayNames[window.weekday]} · {toTime(window.startMinute)}–{toTime(window.endMinute)}</span><span className="hidden text-[10px] text-gray-500 sm:block">{window.timezone}</span><button type="button" onClick={() => setWindows((current) => current.filter((_, itemIndex) => itemIndex !== index))} aria-label={tc("delete")} className="grid h-8 w-8 place-items-center rounded-full border text-gray-500"><Trash2 size={14} /></button></div>)}</div><button type="button" onClick={() => void saveAvailability()} disabled={Boolean(busy)} className="mt-4 inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-bold text-white disabled:opacity-50">{busy === "availability" ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}{t("saveAvailability")}</button>{ideas?.slots?.length ? <div className="mt-6 rounded-2xl bg-emerald-50 p-4"><h3 className="text-sm font-bold text-emerald-900">{t("matchOverlaps", { name: ideas.partner.name })}</h3><ul className="mt-2 space-y-1 text-xs text-emerald-800">{ideas.slots.map((slot) => <li key={slot.start}>{dateFormatter.format(new Date(slot.start))} – {dateFormatter.format(new Date(slot.end))}</li>)}</ul></div> : null}</section>}

    {tab === "calendar" && <section className={card}><div className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/5 text-primary"><CalendarDays size={23} /></div><h2 className="mt-4 text-lg font-bold text-gray-900">{t("calendar")}</h2><p className="mt-2 text-sm leading-relaxed text-gray-600">{t("calendarInfo")}</p><p className="mt-4 inline-flex items-center gap-2 rounded-full bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-700">{calendarEnabled ? <Check className="text-emerald-600" size={14} /> : <X className="text-gray-400" size={14} />}{calendarEnabled ? t("calendarEnabled") : t("calendarDisabled")}</p><div className="mt-4 flex flex-wrap gap-2"><button type="button" onClick={() => void saveCalendar(false)} disabled={Boolean(busy)} className="min-h-11 rounded-full bg-primary px-5 text-sm font-bold text-white disabled:opacity-50">{busy === "calendar" ? <Loader2 size={15} className="animate-spin" /> : calendarEnabled ? t("regenerateCalendar") : t("enableCalendar")}</button>{calendarEnabled && <button type="button" onClick={() => void saveCalendar(true)} disabled={Boolean(busy)} className="min-h-11 rounded-full border px-5 text-sm font-semibold text-gray-700 disabled:opacity-50">{t("revokeCalendar")}</button>}</div>{feedUrl && <div className="mt-4 break-all rounded-2xl border border-primary/10 bg-primary/[0.025] p-4"><p className="text-xs font-semibold text-gray-700">{t("copyCalendarUrl")}</p><code className="mt-2 block text-xs text-primary">{feedUrl}</code><button type="button" onClick={() => void navigator.clipboard.writeText(feedUrl).then(() => setNotice(tc("copied"))).catch(() => setError(t("actionFailed")))} className="mt-3 inline-flex min-h-9 items-center gap-2 rounded-full border bg-white px-4 text-xs font-bold text-primary">{tc("copy")}</button></div>}</section>}
  </main>;
}

function FeedbackForm({ proposal, busy, onSubmit, t }: { proposal: Proposal; busy: string; onSubmit: (body: Record<string, unknown>) => void; t: ReturnType<typeof useTranslations> }) {
  const [rating, setRating] = useState(5);
  const [wouldMeetAgain, setWouldMeetAgain] = useState(true);
  const [note, setNote] = useState("");
  return <form className="flex flex-wrap items-center gap-2 rounded-xl bg-gray-50 p-2" onSubmit={(event) => { event.preventDefault(); onSubmit({ rating, wouldMeetAgain, note }); }}><label className="text-[11px] font-semibold text-gray-600">{t("rating")}<select value={rating} onChange={(event) => setRating(Number(event.target.value))} className="ml-2 min-h-8 rounded-lg border bg-white px-2">{[5, 4, 3, 2, 1].map((value) => <option key={value} value={value}>{value} ★</option>)}</select></label><label className="flex items-center gap-1 text-[11px] text-gray-600"><input type="checkbox" checked={wouldMeetAgain} onChange={(event) => setWouldMeetAgain(event.target.checked)} />{t("wouldMeetAgain")}</label><input maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder={t("privateFeedback")} className="min-h-8 min-w-32 flex-1 rounded-lg border px-2 text-xs" /><button type="submit" disabled={Boolean(busy)} className="inline-flex min-h-8 items-center gap-1 rounded-full bg-primary px-3 text-[11px] font-bold text-white">{busy === `feedback:${proposal.id}` ? <Loader2 size={12} className="animate-spin" /> : <Star size={12} />}{t("submitFeedback")}</button></form>;
}
