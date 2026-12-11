"use client";

import ConfirmDialog from "@/components/ConfirmDialog";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CalendarDays, Users, MapPin, Loader2, Plus, Heart, MessageCircle, Video, Ticket, QrCode, Check, X, Send, Shield, RefreshCw, Compass, Search } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { apiFetch } from "@/lib/database";
import { describeApiFailure } from "@/lib/apiErrors";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { getChatSocket } from "@/lib/socket";
import { recordProductMetric } from "@/lib/productMetrics";
import CallWindow from "@/components/CallWindow";

type Circle = { id: string; name: string; topic: string; description: string; visibility: string; member_count: number; my_status: string | null; my_role?: string | null };
type PendingMember = { uid: string; full_name: string; photos: string[]; joined_at: string };
type EventRow = {
  id: string; circle_id: string | null; host_uid: string; title: string; description: string; starts_at: string; ends_at: string;
  timezone: string; venue_type: string; venue_label: string; venue_url: string; ticket_url: string; capacity: number; speed_session_status?: string | null;
  going_count: number; my_rsvp: string | null; circle_name?: string; speed_session_id?: string | null; my_waitlist_position?: number | null;
};
type EventPage = { items: EventRow[]; total: number; hasMore: boolean; nextCursor: string | null };
type Attendee = { uid: string; full_name: string; age: number | null; city: string; location?: string; verified: string; photos: string[]; interests: string[] };
type ChatLine = { id: string; sender_uid: string; content: string; created_at: string; full_name?: string };
type Round = { round_no: number; uid_a: string; uid_b: string; starts_at: string; ends_at: string; call_match_id: string; name_a?: string; name_b?: string; photos_a?: string; photos_b?: string };
type SpeedState = { session: { id: string; eventId: string; roundSeconds: number; status: string }; rounds: Round[] };

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online").replace(/\/+$/, "");
const localInput = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const errorText = async (res: Response, fallback: string) => (await res.json().catch(() => ({})) as { error?: string }).error || fallback;
const icsEscape = (value: string) => value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
const icsDate = (value: string) => new Date(value).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");

function downloadCalendar(event: EventRow, labels: { fallback: string; online: string; reminder: string }) {
  const content = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Meetzo//Community Events//EN", "CALSCALE:GREGORIAN", "BEGIN:VEVENT",
    `UID:${event.id}@meetzo.online`, `DTSTAMP:${icsDate(new Date().toISOString())}`, `DTSTART:${icsDate(event.starts_at)}`, `DTEND:${icsDate(event.ends_at)}`,
    `SUMMARY:${icsEscape(event.title)}`, `DESCRIPTION:${icsEscape(event.description || labels.fallback)}`,
    `LOCATION:${icsEscape(event.venue_label || labels.online)}`, `URL:${event.venue_url || "https://meetzo.online"}`,
    "BEGIN:VALARM", "TRIGGER:-PT15M", "ACTION:DISPLAY", `DESCRIPTION:${icsEscape(labels.reminder)}`, "END:VALARM", "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([content], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = `${event.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "meetzo-event"}.ics`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function EventsHub() {
  const { user } = useAuth();
  const locale = useLocale();
  const t = useTranslations("eventsHub");
  const tc = useTranslations("common");
  const [confirmation, setConfirmation] = useState<{
    title: string;
    label: string;
    run: () => Promise<void>;
  } | null>(null);
  const uid = user?.uid || "";
  const [circles, setCircles] = useState<Circle[]>([]);
  const [pendingMembers, setPendingMembers] = useState<Record<string, PendingMember[]>>({});
  const [events, setEvents] = useState<EventRow[]>([]);
  const [attendees, setAttendees] = useState<Record<string, Attendee[]>>({});
  const [chats, setChats] = useState<Record<string, ChatLine[]>>({});
  const [chatDrafts, setChatDrafts] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [speed, setSpeed] = useState<Record<string, SpeedState>>({});
  const [activeCall, setActiveCall] = useState<{ matchId: string; uid: string; name: string; image?: string; incoming: boolean } | null>(null);
  const [qr, setQr] = useState<{ eventId: string; url: string } | null>(null);
  const [checkinCode, setCheckinCode] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [circleLoadError, setCircleLoadError] = useState("");
  const [eventLoadError, setEventLoadError] = useState("");
  const [eventQuery, setEventQuery] = useState("");
  const [eventMode, setEventMode] = useState("all");
  const [eventCircle, setEventCircle] = useState("all");
  const [eventCursor, setEventCursor] = useState<string | null>(null);
  const [eventTotal, setEventTotal] = useState(0);
  const [hasMoreEvents, setHasMoreEvents] = useState(false);
  const [eventLoading, setEventLoading] = useState(true);
  const [loadingMoreEvents, setLoadingMoreEvents] = useState(false);
  const eventFilters = useRef({ query: "", mode: "all", circle: "" });
  const eventRequestId = useRef(0);
  const [showCircleForm, setShowCircleForm] = useState(false);
  const [showEventForm, setShowEventForm] = useState(false);
  const [circleForm, setCircleForm] = useState({ name: "", topic: "", description: "", visibility: "public" });
  const [eventForm, setEventForm] = useState({ title: "", description: "", startsAt: localInput(new Date(Date.now() + 86_400_000)), endsAt: localInput(new Date(Date.now() + 90_000_000)), venueLabel: "", venueUrl: "", ticketUrl: "", capacity: 50, circleId: "" });
  const [now, setNow] = useState(Date.now());
  const [editingCircleId, setEditingCircleId] = useState<string | null>(null);
  const [circleDraft, setCircleDraft] = useState({ name: "", topic: "", description: "", visibility: "public", memberLimit: 500 });
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [eventDraft, setEventDraft] = useState({ title: "", startsAt: "", endsAt: "", venueLabel: "", venueUrl: "", ticketUrl: "", capacity: 50 });

  const loadEvents = useCallback(async (query: string, mode: string, circle: string) => {
    const requestId = ++eventRequestId.current;
    eventFilters.current = { query, mode, circle };
    setEventLoading(true);
    setLoadingMoreEvents(false);
    setEventLoadError("");
    const params = new URLSearchParams({ limit: "20", mode });
    if (query.trim()) params.set("q", query.trim());
    if (circle) params.set("circle", circle);
    try {
      const response = await apiFetch(`/api/community/events/discover?${params.toString()}`);
      const page = await response.json().catch(() => null) as EventPage | null;
      if (!response.ok) throw new Error(page && "error" in page ? String(page.error) : t("eventLoadFailed"));
      if (!page || !Array.isArray(page.items) || typeof page.hasMore !== "boolean") throw new Error(t("eventReadFailed"));
      if (requestId !== eventRequestId.current) return;
      setEvents(page.items);
      setEventTotal(Number(page.total) || 0);
      setEventCursor(page.nextCursor || null);
      setHasMoreEvents(page.hasMore);
    } catch (error) {
      if (requestId === eventRequestId.current) setEventLoadError(error instanceof Error ? error.message : t("eventLoadFailed"));
    } finally {
      if (requestId === eventRequestId.current) setEventLoading(false);
    }
  }, [t]);

  const load = useCallback(async (quiet = false) => {
    if (!uid) return;
    if (!quiet) setLoading(true);
    setCircleLoadError("");
    const [communityResult] = await Promise.allSettled([
      apiFetch("/api/communities"),
      loadEvents(eventFilters.current.query, eventFilters.current.mode, eventFilters.current.circle),
    ] as const);
    if (communityResult.status === "fulfilled" && communityResult.value.ok) {
      const communityData = await communityResult.value.json().catch(() => null) as Circle[] | null;
      if (Array.isArray(communityData)) setCircles(communityData);
      else setCircleLoadError(t("circleReadFailed"));
    } else setCircleLoadError(describeApiFailure(communityResult.status === "fulfilled" ? communityResult.value.status : undefined, t("circleLoadFailed")));
    setError("");
    if (!quiet) setLoading(false);
  }, [uid, t, loadEvents]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const activeSessions = Object.values(speed).filter((x) => !["completed", "cancelled"].includes(x.session.status));
    if (!activeSessions.length) return;
    const timer = setInterval(() => {
      for (const item of activeSessions) void loadSpeed(item.session.id);
    }, 5000);
    return () => clearInterval(timer);
    // loadSpeed intentionally reads the session id and refreshes server state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speed]);

  async function request(path: string, init?: RequestInit) {
    const res = await apiFetch(path, init);
    if (!res.ok) throw new Error(await errorText(res, t("requestFailed")));
    return res.status === 204 ? null : res.json();
  }

  async function searchEvents(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await loadEvents(eventQuery.trim().slice(0, 80), eventMode, eventCircle === "all" ? "" : eventCircle);
  }

  async function clearEventSearch() {
    setEventQuery("");
    setEventMode("all");
    setEventCircle("all");
    await loadEvents("", "all", "");
  }

  async function loadMoreEvents() {
    const cursor = eventCursor;
    if (!cursor || loadingMoreEvents || !hasMoreEvents) return;
    const requestId = eventRequestId.current;
    setLoadingMoreEvents(true);
    setEventLoadError("");
    const params = new URLSearchParams({ limit: "20", mode: eventFilters.current.mode, cursor });
    if (eventFilters.current.query) params.set("q", eventFilters.current.query);
    if (eventFilters.current.circle) params.set("circle", eventFilters.current.circle);
    try {
      const response = await apiFetch(`/api/community/events/discover?${params.toString()}`);
      const page = await response.json().catch(() => null) as EventPage | null;
      if (!response.ok) throw new Error(page && "error" in page ? String(page.error) : t("eventLoadFailed"));
      if (!page || !Array.isArray(page.items) || typeof page.hasMore !== "boolean") throw new Error(t("eventReadFailed"));
      if (requestId !== eventRequestId.current) return;
      setEvents((current) => {
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...page.items.filter((item) => !seen.has(item.id))];
      });
      setEventTotal(Number(page.total) || 0);
      setEventCursor(page.nextCursor || null);
      setHasMoreEvents(page.hasMore);
    } catch (error) {
      if (requestId === eventRequestId.current) setEventLoadError(error instanceof Error ? error.message : t("eventLoadFailed"));
    } finally {
      if (requestId === eventRequestId.current) setLoadingMoreEvents(false);
    }
  }

  async function createCircle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      await request("/api/communities", { method: "POST", body: JSON.stringify(circleForm) });
      setCircleForm({ name: "", topic: "", description: "", visibility: "public" }); setShowCircleForm(false); setNotice(t("circleCreated")); await load(true);
    } catch (e) { setError(e instanceof Error ? e.message : t("createCircleFailed")); }
    finally { setBusy(false); }
  }

  async function joinCircle(circle: Circle) {
    setBusy(true); setError("");
    try { const result = await request(`/api/communities/${encodeURIComponent(circle.id)}/join`, { method: "POST", body: "{}" }) as { status: string };
      setNotice(result.status === "pending" ? t("joinSent") : t("joinedCircle")); await load(true);
    } catch (e) { setError(e instanceof Error ? e.message : t("joinCircleFailed")); }
    finally { setBusy(false); }
  }

  async function leaveCircle(circle: Circle) {
    setBusy(true); setError("");
    try {
      await request(`/api/communities/${encodeURIComponent(circle.id)}/leave`, { method: "POST", body: "{}" });
      setNotice(circle.my_status === "pending" ? t("joinCancelled") : t("leftCircle"));
      await load(true);
    } catch (e) { setError(e instanceof Error ? e.message : t("leaveCircleFailed")); }
    finally { setBusy(false); }
  }

  function startEditCircle(circle: Circle) {
    setEditingCircleId((current) => (current === circle.id ? null : circle.id));
    setCircleDraft({ name: circle.name, topic: circle.topic, description: circle.description || "", visibility: circle.visibility, memberLimit: circle.member_count >= 2 ? Math.max(circle.member_count, Math.min(5000, 500)) : 500 });
    setError("");
  }

  async function saveCircle(circle: Circle) {
    setBusy(true); setError("");
    try {
      await request(`/api/communities/${encodeURIComponent(circle.id)}`, { method: "PATCH", body: JSON.stringify({ name: circleDraft.name, topic: circleDraft.topic, description: circleDraft.description, visibility: circleDraft.visibility, memberLimit: Math.max(2, Math.min(5000, Math.trunc(circleDraft.memberLimit) || 500)) }) });
      setEditingCircleId(null); setNotice(t("saveChanges")); await load(true);
    } catch (e) { setError(e instanceof Error ? e.message : t("editFailed")); }
    finally { setBusy(false); }
  }

  async function archiveCircle(circle: Circle, confirmed = false) {
    if (!confirmed) {
      setConfirmation({ title: t("archiveConfirm"), label: t("archive"), run: () => archiveCircle(circle, true) });
      return;
    }
    setBusy(true); setError("");
    try {
      await request(`/api/communities/${encodeURIComponent(circle.id)}`, { method: "DELETE", body: JSON.stringify({ confirm: true }) });
      setNotice(t("archivedNotice")); setEditingCircleId((current) => (current === circle.id ? null : current)); await load(true);
    } catch (e) { setError(e instanceof Error ? e.message : t("editFailed")); }
    finally { setBusy(false); }
  }

  function startEditEvent(event: EventRow) {
    setEditingEventId((current) => (current === event.id ? null : event.id));
    setEventDraft({ title: event.title, startsAt: localInput(new Date(event.starts_at)), endsAt: localInput(new Date(event.ends_at)), venueLabel: event.venue_label || "", venueUrl: event.venue_url || "", ticketUrl: event.ticket_url || "", capacity: event.capacity });
    setError("");
  }

  async function saveEvent(event: EventRow) {
    setBusy(true); setError("");
    try {
      const startsAt = new Date(eventDraft.startsAt);
      const endsAt = new Date(eventDraft.endsAt);
      await request(`/api/community/events/${encodeURIComponent(event.id)}`, { method: "PATCH", body: JSON.stringify({ title: eventDraft.title, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), venueLabel: eventDraft.venueLabel, venueUrl: eventDraft.venueUrl || undefined, ticketUrl: eventDraft.ticketUrl || undefined, capacity: Math.max(2, Math.min(5000, Math.trunc(eventDraft.capacity) || 50)) }) });
      setEditingEventId(null); setNotice(t("saveChanges")); await load(true);
    } catch (e) { setError(e instanceof Error ? e.message : t("editFailed")); }
    finally { setBusy(false); }
  }

  async function cancelEvent(event: EventRow, confirmed = false) {
    if (!confirmed) {
      setConfirmation({ title: t("cancelEventConfirm"), label: t("cancelEvent"), run: () => cancelEvent(event, true) });
      return;
    }
    setBusy(true); setError("");
    try {
      await request(`/api/community/events/${encodeURIComponent(event.id)}/cancel`, { method: "POST", body: "{}" });
      setEditingEventId(null); setNotice(t("eventCancelledNotice")); await load(true);
    } catch (e) { setError(e instanceof Error ? e.message : t("editFailed")); }
    finally { setBusy(false); }
  }

  async function reviewCircle(circleId: string, targetUid?: string, action?: "approve" | "remove") {
    setBusy(true); setError("");
    try {
      if (targetUid && action) await request(`/api/communities/${encodeURIComponent(circleId)}/members/${encodeURIComponent(targetUid)}`, { method: "POST", body: JSON.stringify({ action }) });
      const rows = await request(`/api/communities/${encodeURIComponent(circleId)}/members`) as PendingMember[];
      setPendingMembers((previous) => ({ ...previous, [circleId]: rows }));
      if (targetUid) setNotice(action === "approve" ? t("joinApproved") : t("joinDeclined"));
    } catch (e) { setError(e instanceof Error ? e.message : t("circleReviewFailed")); }
    finally { setBusy(false); }
  }

  async function createEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const result = await request("/api/community/events", { method: "POST", body: JSON.stringify({ ...eventForm, startsAt: new Date(eventForm.startsAt).toISOString(), endsAt: new Date(eventForm.endsAt).toISOString(), venueType: eventForm.venueLabel ? "public_place" : "online" }) }) as EventRow;
      setShowEventForm(false); setEventForm((prev) => ({ ...prev, title: "", description: "", venueLabel: "", venueUrl: "", ticketUrl: "" })); setNotice(t("eventPublished")); await load(true);
      if (eventForm.circleId) setExpanded(result.id);
    } catch (e) { setError(e instanceof Error ? e.message : t("publishFailed")); }
    finally { setBusy(false); }
  }

  async function rsvp(event: EventRow) {
    setBusy(true); setError("");
    const action = event.my_rsvp === "going" || event.my_rsvp === "waitlisted" ? "cancel" : "join";
    try { const result = await request(`/api/community/events/${encodeURIComponent(event.id)}/rsvp`, { method: "POST", body: JSON.stringify({ action }) }) as { status?: string };
      if (action === "join" && uid) void recordProductMetric("event_rsvp", event.id, uid);
      setNotice(result.status === "waitlisted" ? t("waitlisted") : event.my_rsvp ? t("rsvpCancelled") : t("goingNotice")); await load(true);
    } catch (e) { setError(e instanceof Error ? e.message : t("rsvpFailed")); }
    finally { setBusy(false); }
  }

  async function openAttendees(eventId: string) {
    if (expanded === eventId) { setExpanded(null); return; }
    setExpanded(eventId); setError("");
    try { const rows = await request(`/api/community/events/${encodeURIComponent(eventId)}/attendees`) as Attendee[]; setAttendees((prev) => ({ ...prev, [eventId]: rows })); }
    catch (e) { setError(e instanceof Error ? e.message : t("attendeesFailed")); }
  }

  async function loadChat(eventId: string) {
    try { const rows = await request(`/api/community/events/${encodeURIComponent(eventId)}/chat`) as ChatLine[]; setChats((prev) => ({ ...prev, [eventId]: rows })); }
    catch (e) { setError(e instanceof Error ? e.message : t("chatLoadFailed")); }
  }

  async function sendChat(eventId: string, e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const content = (chatDrafts[eventId] || "").trim(); if (!content) return;
    setBusy(true); setError("");
    try { const row = await request(`/api/community/events/${encodeURIComponent(eventId)}/chat`, { method: "POST", body: JSON.stringify({ content }) }) as ChatLine;
      setChats((prev) => ({ ...prev, [eventId]: [...(prev[eventId] || []), row] })); setChatDrafts((prev) => ({ ...prev, [eventId]: "" }));
    } catch (err) { setError(err instanceof Error ? err.message : t("chatSendFailed")); }
    finally { setBusy(false); }
  }

  async function interest(eventId: string, targetUid: string) {
    try { const result = await request(`/api/community/events/${encodeURIComponent(eventId)}/interest`, { method: "POST", body: JSON.stringify({ targetUid, choice: "interested" }) }) as { mutual: boolean };
      setNotice(result.mutual ? t("mutual") : t("interestSent"));
    } catch (e) { setError(e instanceof Error ? e.message : t("interestFailed")); }
  }

  async function createQr(event: EventRow) {
    setError("");
    try {
      const result = await request(`/api/community/events/${encodeURIComponent(event.id)}/checkin-token`, { method: "POST", body: "{}" }) as { token: string };
      // The QR is scanned by another phone, so it must point at the public
      // website rather than this WebView's capacitor:// origin.
      const url = new URL(`/${locale}/events/checkin`, `${SITE_URL}/`); url.searchParams.set("event", event.id); url.searchParams.set("token", result.token);
      setQr({ eventId: event.id, url: url.toString() });
    } catch (e) { setError(e instanceof Error ? e.message : t("qrFailed")); }
  }

  async function checkIn(event: EventRow) {
    const token = (checkinCode[event.id] || "").trim(); if (!token) return;
    setBusy(true); setError("");
    try { await request(`/api/community/events/${encodeURIComponent(event.id)}/checkin`, { method: "POST", body: JSON.stringify({ token }) }); setNotice(t("checkinDone")); setCheckinCode((prev) => ({ ...prev, [event.id]: "" })); await load(true); }
    catch (e) { setError(e instanceof Error ? e.message : t("checkinFailed")); }
    finally { setBusy(false); }
  }

  async function createSpeed(event: EventRow) {
    setBusy(true); setError("");
    try { const result = await request("/api/speed-dating", { method: "POST", body: JSON.stringify({ eventId: event.id, roundSeconds: 180 }) }) as { session: { id: string } };
      setNotice(t("speedScheduled")); await load(true); await loadSpeed(result.session.id);
    } catch (e) { setError(e instanceof Error ? e.message : t("speedScheduleFailed")); }
    finally { setBusy(false); }
  }

  async function loadSpeed(sessionId: string) {
    try { const result = await request(`/api/speed-dating/${encodeURIComponent(sessionId)}`) as SpeedState; setSpeed((prev) => ({ ...prev, [sessionId]: result })); }
    catch { /* A nonparticipant should not receive private round information. */ }
  }

  async function joinSpeed(event: EventRow) {
    if (!event.speed_session_id) return;
    setBusy(true); setError("");
    try { await request(`/api/speed-dating/${encodeURIComponent(event.speed_session_id)}/join`, { method: "POST", body: "{}" }); if (uid) void recordProductMetric("speed_date_opt_in", event.speed_session_id, uid); await loadSpeed(event.speed_session_id); setNotice(t("speedJoined")); }
    catch (e) { setError(e instanceof Error ? e.message : t("speedJoinFailed")); }
    finally { setBusy(false); }
  }

  async function leaveSpeed(sessionId: string) {
    setBusy(true); setError("");
    try {
      await request(`/api/speed-dating/${encodeURIComponent(sessionId)}/leave`, { method: "POST", body: "{}" });
      setSpeed((previous) => { const next = { ...previous }; delete next[sessionId]; return next; });
      setNotice(t("speedLeft"));
    } catch (e) { setError(e instanceof Error ? e.message : t("speedLeaveFailed")); }
    finally { setBusy(false); }
  }

  async function startSpeed(sessionId: string) {
    setBusy(true); setError("");
    try { await request(`/api/speed-dating/${encodeURIComponent(sessionId)}/start`, { method: "POST", body: "{}" }); await loadSpeed(sessionId); setNotice(t("roundsLive")); }
    catch (e) { setError(e instanceof Error ? e.message : t("speedStartFailed")); }
    finally { setBusy(false); }
  }

  async function voteRound(sessionId: string, round: number, choice: "interested" | "pass") {
    try { const result = await request(`/api/speed-dating/${encodeURIComponent(sessionId)}/vote`, { method: "POST", body: JSON.stringify({ round, choice }) }) as { mutual: boolean };
      setNotice(result.mutual ? t("mutualRound") : t("choiceSaved")); await loadSpeed(sessionId);
    } catch (e) { setError(e instanceof Error ? e.message : t("voteFailed")); }
  }

  const orderedEvents = useMemo(() => [...events].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)), [events]);

  const speedStatusLabel = (value: string) => ({
    scheduled: t("statusScheduled"),
    lobby: t("statusLobby"),
    active: t("statusActive"),
    completed: t("statusCompleted"),
    cancelled: t("statusCancelled"),
  } as Record<string, string>)[value] || value;

  if (!uid) return <main className="mx-auto max-w-3xl px-5 py-16 text-center"><h1 className="text-2xl font-bold">{t("signedOutTitle")}</h1><p className="mt-3 text-gray-600">{t("signedOutBody")}</p><Link href={`/auth?returnUrl=${encodeURIComponent(`/${locale}/events`)}`} className="mt-5 inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 text-sm font-bold text-white">{t("signIn")}</Link></main>;

  return (
    <main className="min-h-full bg-surface-muted px-4 pt-5 pb-4 text-gray-900 sm:px-6 lg:pb-12">
      {confirmation && (
        <ConfirmDialog
          title={confirmation.title}
          confirmLabel={confirmation.label}
          cancelLabel={tc("cancel")}
          onConfirm={confirmation.run}
          onClose={() => setConfirmation(null)}
        />
      )}
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div><p className="text-xs font-bold uppercase tracking-[.2em] text-primary">{t("eyebrow")}</p><h1 className="mt-1 text-3xl font-black tracking-tight">{t("title")}</h1><p className="mt-2 max-w-xl text-sm text-gray-600">{t("intro")}</p></div>
          <button type="button" onClick={() => void load()} className="rounded-full border bg-white p-3 text-gray-600" aria-label={tc("refresh")}><RefreshCw size={18} /></button>
        </header>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <button type="button" onClick={() => { setShowCircleForm((x) => !x); setShowEventForm(false); }} className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-gray-900 px-4 text-sm font-bold text-white"><Users size={17} />{t("startCircle")}</button>
          <button type="button" onClick={() => { setShowEventForm((x) => !x); setShowCircleForm(false); }} className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-primary px-4 text-sm font-bold text-white"><Plus size={17} />{t("hostEvent")}</button>
        </div>

        {showCircleForm && <form onSubmit={(e) => void createCircle(e)} className="mt-4 grid gap-3 rounded-3xl border bg-white p-4 sm:grid-cols-2">
          <h2 className="sm:col-span-2 text-lg font-bold">{t("createCircle")}</h2>
          <input required minLength={2} maxLength={80} placeholder={t("circleName")} value={circleForm.name} onChange={(e) => setCircleForm({ ...circleForm, name: e.target.value })} className="rounded-xl border px-3 py-3 text-sm" />
          <input required minLength={2} maxLength={40} placeholder={t("circleTopic")} value={circleForm.topic} onChange={(e) => setCircleForm({ ...circleForm, topic: e.target.value })} className="rounded-xl border px-3 py-3 text-sm" />
          <textarea maxLength={2000} placeholder={t("circleDescription")} value={circleForm.description} onChange={(e) => setCircleForm({ ...circleForm, description: e.target.value })} className="min-h-24 rounded-xl border px-3 py-3 text-sm sm:col-span-2" />
          <select value={circleForm.visibility} onChange={(e) => setCircleForm({ ...circleForm, visibility: e.target.value })} className="rounded-xl border px-3 py-3 text-sm"><option value="public">{t("visibilityPublic")}</option><option value="private">{t("visibilityPrivate")}</option></select>
          <button disabled={busy} className="rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{busy ? t("creating") : t("createCircleButton")}</button>
        </form>}

        {showEventForm && <form onSubmit={(e) => void createEvent(e)} className="mt-4 grid gap-3 rounded-3xl border bg-white p-4 sm:grid-cols-2">
          <h2 className="sm:col-span-2 text-lg font-bold">{t("publishEvent")}</h2>
          <input required minLength={3} maxLength={120} placeholder={t("eventTitle")} value={eventForm.title} onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })} className="rounded-xl border px-3 py-3 text-sm" />
          <select value={eventForm.circleId} onChange={(e) => setEventForm({ ...eventForm, circleId: e.target.value })} className="rounded-xl border px-3 py-3 text-sm"><option value="">{t("openEvent")}</option>{circles.filter((c) => c.my_status === "active" && (c.my_role === "owner" || c.my_role === "moderator")).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <textarea maxLength={4000} placeholder={t("eventDetails")} value={eventForm.description} onChange={(e) => setEventForm({ ...eventForm, description: e.target.value })} className="min-h-24 rounded-xl border px-3 py-3 text-sm sm:col-span-2" />
          <label className="text-xs font-semibold text-gray-600">{t("starts")}<input required type="datetime-local" value={eventForm.startsAt} onChange={(e) => setEventForm({ ...eventForm, startsAt: e.target.value })} className="mt-1 block w-full rounded-xl border px-3 py-3 text-sm text-gray-900" /></label>
          <label className="text-xs font-semibold text-gray-600">{t("ends")}<input required type="datetime-local" value={eventForm.endsAt} onChange={(e) => setEventForm({ ...eventForm, endsAt: e.target.value })} className="mt-1 block w-full rounded-xl border px-3 py-3 text-sm text-gray-900" /></label>
          <input maxLength={200} placeholder={t("venue")} value={eventForm.venueLabel} onChange={(e) => setEventForm({ ...eventForm, venueLabel: e.target.value })} className="rounded-xl border px-3 py-3 text-sm" />
          <input type="url" placeholder={t("mapsLink")} value={eventForm.venueUrl} onChange={(e) => setEventForm({ ...eventForm, venueUrl: e.target.value })} className="rounded-xl border px-3 py-3 text-sm" />
          <input type="url" placeholder={t("ticketLink")} value={eventForm.ticketUrl} onChange={(e) => setEventForm({ ...eventForm, ticketUrl: e.target.value })} className="rounded-xl border px-3 py-3 text-sm" />
          <input type="number" min={2} max={5000} value={eventForm.capacity} onChange={(e) => setEventForm({ ...eventForm, capacity: Number(e.target.value) })} aria-label={t("capacity")} className="rounded-xl border px-3 py-3 text-sm" />
          <button disabled={busy} className="rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white disabled:opacity-50 sm:col-span-2">{busy ? t("publishing") : t("publish")}</button>
        </form>}

        {(notice || error) && <div role={error ? "alert" : "status"} className={`mt-4 rounded-2xl border p-3 text-sm ${error ? "border-rose-200 bg-rose-50 text-rose-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>{error || notice}</div>}
        <section className="mt-8">
          <div className="mb-3 flex items-center justify-between"><h2 className="text-xl font-extrabold">{t("yourCircles")}</h2><span className="text-xs text-gray-500">{loading || circleLoadError ? "—" : circles.length}</span></div>
          {circleLoadError && <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><span>{circleLoadError}</span><button type="button" onClick={() => void load()} className="min-h-9 rounded-full border border-rose-300 bg-white px-4 text-xs font-semibold">{tc("retry")}</button></div>}
          {loading && circles.length === 0 && <div className="flex justify-center py-8" role="status" aria-label={t("loadingCircles")}><Loader2 className="animate-spin text-primary" /></div>}
          {circles.length === 0 && !loading && !circleLoadError && <p className="rounded-2xl border border-dashed bg-white p-5 text-sm text-gray-500">{t("noCircles")}</p>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{circles.map((circle) => <article key={circle.id} className="rounded-2xl border bg-white p-4 shadow-sm">
            <div className="flex items-start justify-between gap-2"><div><p className="text-[11px] font-bold uppercase tracking-wider text-primary">{circle.topic}</p><h3 className="mt-1 font-bold">{circle.name}</h3></div><span className="rounded-full bg-gray-100 px-2 py-1 text-[10px] text-gray-600">{t("members", { count: circle.member_count })}</span></div>
            {circle.description && <p className="mt-2 line-clamp-3 text-sm text-gray-600">{circle.description}</p>}
            {circle.my_status === "active" ? <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700"><Check size={14} />{t("member")}</span> : circle.my_status === "pending" ? <span className="mt-3 inline-block text-xs text-amber-700">{t("requestPending")}</span> : <button disabled={busy} type="button" onClick={() => void joinCircle(circle)} className="mt-3 rounded-full border px-3 py-2 text-xs font-bold">{t("joinCircle")}</button>}
            {(circle.my_status === "active" && circle.my_role !== "owner") || circle.my_status === "pending" ? <button disabled={busy} type="button" onClick={() => void leaveCircle(circle)} className="mt-3 ml-2 rounded-full border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50">{circle.my_status === "pending" ? t("cancelRequest") : t("leaveCircle")}</button> : null}
            {circle.my_status === "active" && ["owner", "moderator"].includes(circle.my_role || "") && <div className="mt-3"><button onClick={() => void reviewCircle(circle.id)} className="min-h-9 rounded-full border px-3 text-xs font-semibold">{t("reviewRequests")} {pendingMembers[circle.id]?.length ? `(${pendingMembers[circle.id].length})` : ""}</button>{(pendingMembers[circle.id] || []).map((member) => <div key={member.uid} className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-amber-50 p-2"><span className="truncate text-xs">{member.full_name || member.uid.slice(0, 8)}</span><span className="flex gap-1"><button disabled={busy} onClick={() => void reviewCircle(circle.id, member.uid, "approve")} className="rounded-full bg-emerald-700 px-2 py-1 text-[10px] font-semibold text-white">{t("approve")}</button><button disabled={busy} onClick={() => void reviewCircle(circle.id, member.uid, "remove")} className="rounded-full bg-white px-2 py-1 text-[10px] font-semibold text-rose-700">{t("decline")}</button></span></div>)}</div>}
            {circle.my_status === "active" && circle.my_role === "owner" && <div className="mt-3 flex flex-wrap gap-2 border-t border-gray-100 pt-3"><button type="button" disabled={busy} onClick={() => startEditCircle(circle)} className="rounded-full border px-3 py-1.5 text-[10px] font-semibold text-gray-700">{t("edit")}</button><button type="button" disabled={busy} onClick={() => void archiveCircle(circle)} className="rounded-full border border-rose-200 px-3 py-1.5 text-[10px] font-semibold text-rose-700">{t("archive")}</button></div>}
            {editingCircleId === circle.id && <form onSubmit={(e) => { e.preventDefault(); void saveCircle(circle); }} className="mt-3 grid gap-2 rounded-xl border border-gray-200 p-3"><h4 className="text-xs font-bold text-gray-700">{t("editCircleTitle")}</h4><input required minLength={2} maxLength={80} value={circleDraft.name} onChange={(e) => setCircleDraft({ ...circleDraft, name: e.target.value })} className="rounded-xl border px-3 py-2 text-xs" /><input required minLength={2} maxLength={40} value={circleDraft.topic} onChange={(e) => setCircleDraft({ ...circleDraft, topic: e.target.value })} className="rounded-xl border px-3 py-2 text-xs" /><textarea maxLength={2000} value={circleDraft.description} onChange={(e) => setCircleDraft({ ...circleDraft, description: e.target.value })} className="min-h-16 rounded-xl border px-3 py-2 text-xs" /><div className="flex flex-wrap items-center gap-2"><select value={circleDraft.visibility} onChange={(e) => setCircleDraft({ ...circleDraft, visibility: e.target.value })} className="rounded-xl border px-3 py-2 text-xs"><option value="public">{t("visibilityPublic")}</option><option value="private">{t("visibilityPrivate")}</option></select><input type="number" min={2} max={5000} value={circleDraft.memberLimit} onChange={(e) => setCircleDraft({ ...circleDraft, memberLimit: Number(e.target.value) })} aria-label={t("capacity")} className="w-20 rounded-xl border px-3 py-2 text-xs" /><button type="submit" disabled={busy} className="rounded-full bg-primary px-3 py-2 text-[10px] font-bold text-white disabled:opacity-50">{t("saveChanges")}</button><button type="button" onClick={() => setEditingCircleId(null)} className="rounded-full border px-3 py-2 text-[10px] font-semibold">{tc("close")}</button></div></form>}
          </article>)}</div>
        </section>

        <section className="mt-9">
          <div className="mb-3 flex items-center justify-between"><h2 className="text-xl font-extrabold">{t("upcoming")}</h2><span className="text-xs text-gray-500">{loading || eventLoadError ? "—" : `${orderedEvents.length} / ${eventTotal}`}</span></div>
          <form onSubmit={(event) => void searchEvents(event)} className="mb-4 grid gap-2 rounded-2xl border bg-white p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto]">
            <label className="relative block"><span className="sr-only">{t("searchEvents")}</span><Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" /><input value={eventQuery} onChange={(event) => setEventQuery(event.target.value)} maxLength={80} placeholder={t("searchPlaceholder")} className="min-h-10 w-full rounded-xl border py-2 pl-9 pr-3 text-sm outline-none focus:border-primary" /></label>
            <label><span className="sr-only">{t("format")}</span><select value={eventMode} onChange={(event) => setEventMode(event.target.value)} className="min-h-10 w-full rounded-xl border bg-white px-3 text-sm"><option value="all">{t("allFormats")}</option><option value="in_person">{t("inPerson")}</option><option value="online">{t("online")}</option></select></label>
            <label><span className="sr-only">{t("filterByCircle")}</span><select value={eventCircle} onChange={(event) => setEventCircle(event.target.value)} className="min-h-10 w-full rounded-xl border bg-white px-3 text-sm"><option value="all">{t("allCircles")}</option>{circles.filter((circle) => circle.visibility === "public" || circle.my_status === "active").map((circle) => <option key={circle.id} value={circle.id}>{circle.name}</option>)}</select></label>
            <button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-white"><Search size={15} />{t("searchEvents")}</button>
            <button type="button" onClick={() => void clearEventSearch()} className="min-h-10 rounded-xl border px-4 text-sm font-semibold text-gray-600">{t("clearSearch")}</button>
          </form>
          {eventLoadError && <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><span>{eventLoadError}</span><button type="button" onClick={() => void load()} className="min-h-9 rounded-full border border-rose-300 bg-white px-4 text-xs font-semibold">{tc("retry")}</button></div>}
          {eventLoading && orderedEvents.length === 0 ? <div className="flex justify-center py-12" role="status" aria-label={t("loadingEvents")}><Loader2 className="animate-spin text-primary" /></div> : orderedEvents.length === 0 ? (!eventLoadError ? <p className="rounded-2xl border border-dashed bg-white p-5 text-sm text-gray-500">{eventFilters.current.query || eventFilters.current.mode !== "all" || eventFilters.current.circle ? t("noMatchingEvents") : t("noEvents")}</p> : null) :
            <div className="space-y-4">{orderedEvents.map((event) => {
              const joined = event.my_rsvp === "going" || event.my_rsvp === "checked_in";
              const userRounds = event.speed_session_id ? speed[event.speed_session_id]?.rounds.filter((r) => r.uid_a === uid || r.uid_b === uid) || [] : [];
              const myRound = userRounds.find((r) => now >= Date.parse(r.starts_at) && now <= Date.parse(r.ends_at) + 15 * 60_000)
                || userRounds.find((r) => Date.parse(r.starts_at) > now)
                || [...userRounds].reverse().find((r) => now <= Date.parse(r.ends_at) + 15 * 60_000);
              const partnerUid = myRound ? (myRound.uid_a === uid ? myRound.uid_b : myRound.uid_a) : "";
              const partnerName = myRound ? (myRound.uid_a === uid ? myRound.name_b : myRound.name_a) || t("roundPartner") : "";
              const partnerPhotos = myRound ? (myRound.uid_a === uid ? myRound.photos_b : myRound.photos_a) : "";
              const partnerImage = partnerPhotos ? ((safeArray(partnerPhotos)[0]) || undefined) : undefined;
              const roundActive = Boolean(myRound && now >= Date.parse(myRound.starts_at) && now < Date.parse(myRound.ends_at));
              return <article key={event.id} className="overflow-hidden rounded-3xl border bg-white shadow-sm">
                <div className="p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="text-lg font-extrabold">{event.title}</h3>{event.circle_name && <span className="rounded-full bg-primary/5 px-2 py-1 text-[10px] font-semibold text-primary">{event.circle_name}</span>}</div>
                      {event.description && <p className="mt-2 whitespace-pre-wrap text-sm text-gray-600">{event.description}</p>}
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-gray-600"><span className="inline-flex items-center gap-1"><CalendarDays size={14} />{new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(event.starts_at))}</span><span className="inline-flex items-center gap-1"><Users size={14} />{t("going", { count: event.going_count, capacity: event.capacity })}</span>{event.venue_label && <span className="inline-flex items-center gap-1"><MapPin size={14} />{event.venue_label}</span>}</div>
                    </div>
                    <div className="flex shrink-0 flex-col gap-2"><button disabled={busy || (joined && event.my_rsvp === "checked_in")} onClick={() => void rsvp(event)} className={`min-h-10 rounded-full px-4 text-xs font-bold ${joined ? "border border-gray-200 text-gray-600" : "bg-primary text-white"}`}>{event.my_rsvp === "waitlisted" ? t("leaveWaitlist") : event.my_rsvp === "checked_in" ? t("checkedIn") : joined ? t("cancelRsvp") : t("rsvp")}</button>{event.my_rsvp === "waitlisted" && typeof event.my_waitlist_position === "number" && <span className="text-center text-[10px] font-semibold text-amber-700">{t("waitlistPosition", { position: event.my_waitlist_position })}</span>}<button onClick={() => downloadCalendar(event, { fallback: t("calendarFallback"), online: t("online"), reminder: t("calendarReminder") })} className="min-h-10 rounded-full border px-3 text-xs font-semibold">{t("addCalendar")}</button></div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {event.venue_url && <a href={event.venue_url} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-gray-50 px-3 text-xs font-semibold"><Compass size={14} />{t("viewMap")}</a>}
                    {event.ticket_url && <a href={event.ticket_url} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-gray-50 px-3 text-xs font-semibold"><Ticket size={14} />{t("tickets")}</a>}
                    {(joined || event.host_uid === uid) && <button onClick={() => void openAttendees(event.id)} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-gray-50 px-3 text-xs font-semibold"><Users size={14} />{t("attendees")}</button>}
                    {(joined || event.host_uid === uid) && <button onClick={() => { setExpanded(expanded === `${event.id}:chat` ? null : `${event.id}:chat`); void loadChat(event.id); }} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-gray-50 px-3 text-xs font-semibold"><MessageCircle size={14} />{t("eventChat")}</button>}
                    {joined && event.my_rsvp !== "checked_in" && <div className="flex min-h-9 items-center gap-1"><input value={checkinCode[event.id] || ""} onChange={(e) => setCheckinCode({ ...checkinCode, [event.id]: e.target.value })} placeholder={t("checkinPlaceholder")} className="w-32 rounded-full border px-3 text-xs" /><button onClick={() => void checkIn(event)} className="rounded-full bg-emerald-700 px-3 py-2 text-xs font-semibold text-white">{t("checkIn")}</button></div>}
                    {event.host_uid === uid && <button onClick={() => void createQr(event)} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-emerald-50 px-3 text-xs font-semibold text-emerald-800"><QrCode size={14} />{t("createQr")}</button>}
                    {!event.speed_session_id && event.host_uid === uid && <button onClick={() => void createSpeed(event)} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-primary/5 px-3 text-xs font-semibold text-primary"><Video size={14} />{t("scheduleSpeed")}</button>}
                    {event.speed_session_id && joined && !speed[event.speed_session_id] && ["scheduled", "lobby"].includes(event.speed_session_status || "") && <button onClick={() => void joinSpeed(event)} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-primary px-3 text-xs font-semibold text-white"><Video size={14} />{t("joinSpeed")}</button>}
                    {event.speed_session_id && event.host_uid === uid && speed[event.speed_session_id]?.session.status !== "active" && <button onClick={() => void startSpeed(event.speed_session_id!)} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-primary px-3 text-xs font-semibold text-white"><Video size={14} />{t("startRounds")}</button>}
                  </div>
                  {event.host_uid === uid && <div className="mt-3 flex flex-wrap gap-2 border-t border-gray-100 pt-3"><button type="button" disabled={busy} onClick={() => startEditEvent(event)} className="rounded-full border px-3 py-1.5 text-[10px] font-semibold text-gray-700">{t("edit")}</button><button type="button" disabled={busy} onClick={() => void cancelEvent(event)} className="rounded-full border border-rose-200 px-3 py-1.5 text-[10px] font-semibold text-rose-700">{t("cancelEvent")}</button></div>}
                  {editingEventId === event.id && <form onSubmit={(e) => { e.preventDefault(); void saveEvent(event); }} className="mt-3 grid gap-2 rounded-xl border border-gray-200 p-3 sm:grid-cols-2"><h4 className="text-xs font-bold text-gray-700 sm:col-span-2">{t("editEventTitle")}</h4><input required minLength={3} maxLength={120} value={eventDraft.title} onChange={(e) => setEventDraft({ ...eventDraft, title: e.target.value })} className="rounded-xl border px-3 py-2 text-xs sm:col-span-2" /><label className="text-[10px] font-semibold text-gray-600">{t("starts")}<input type="datetime-local" required value={eventDraft.startsAt} onChange={(e) => setEventDraft({ ...eventDraft, startsAt: e.target.value })} className="mt-1 block w-full rounded-xl border px-3 py-2 text-xs text-gray-900" /></label><label className="text-[10px] font-semibold text-gray-600">{t("ends")}<input type="datetime-local" required value={eventDraft.endsAt} onChange={(e) => setEventDraft({ ...eventDraft, endsAt: e.target.value })} className="mt-1 block w-full rounded-xl border px-3 py-2 text-xs text-gray-900" /></label><input maxLength={200} placeholder={t("venue")} value={eventDraft.venueLabel} onChange={(e) => setEventDraft({ ...eventDraft, venueLabel: e.target.value })} className="rounded-xl border px-3 py-2 text-xs sm:col-span-2" /><input type="url" placeholder={t("mapsLink")} value={eventDraft.venueUrl} onChange={(e) => setEventDraft({ ...eventDraft, venueUrl: e.target.value })} className="rounded-xl border px-3 py-2 text-xs" /><input type="url" placeholder={t("ticketLink")} value={eventDraft.ticketUrl} onChange={(e) => setEventDraft({ ...eventDraft, ticketUrl: e.target.value })} className="rounded-xl border px-3 py-2 text-xs" /><input type="number" min={2} max={5000} value={eventDraft.capacity} onChange={(e) => setEventDraft({ ...eventDraft, capacity: Number(e.target.value) })} aria-label={t("capacity")} className="rounded-xl border px-3 py-2 text-xs" /><div className="flex gap-2 sm:col-span-2"><button type="submit" disabled={busy} className="rounded-full bg-primary px-3 py-2 text-[10px] font-bold text-white disabled:opacity-50">{t("saveChanges")}</button><button type="button" onClick={() => setEditingEventId(null)} className="rounded-full border px-3 py-2 text-[10px] font-semibold">{tc("close")}</button></div></form>}
                  {event.speed_session_id && speed[event.speed_session_id] && <div className="mt-4 rounded-2xl border border-primary/15 bg-primary/5 p-3">
                    <div className="flex items-center justify-between gap-2"><p className="text-sm font-bold text-primary">{t("speedHeading", { status: speedStatusLabel(speed[event.speed_session_id].session.status) })}</p><span className="text-[10px] text-primary-muted">{t("speedNote")}</span>{speed[event.speed_session_id].session.status !== "completed" && <button disabled={busy} onClick={() => void leaveSpeed(event.speed_session_id!)} className="rounded-full border border-primary/20 bg-white px-3 py-1.5 text-[10px] font-semibold text-primary disabled:opacity-50">{t("leaveLobby")}</button>}</div>
                    {myRound ? <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-3"><div><p className="text-sm font-semibold">{t("roundLabel", { number: myRound.round_no, name: partnerName })}</p><p className="mt-1 text-xs text-gray-500">{roundActive ? t("endsIn", { seconds: Math.max(0, Math.ceil((Date.parse(myRound.ends_at) - now) / 1000)) }) : t("startsAt", { time: new Date(myRound.starts_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) })}</p></div>{roundActive && <button onClick={() => setActiveCall({ matchId: myRound.call_match_id, uid: partnerUid, name: partnerName, image: partnerImage, incoming: uid.localeCompare(partnerUid) > 0 })} className="rounded-full bg-primary px-4 py-2 text-xs font-bold text-white"><Video size={14} className="mr-1 inline" />{t("joinVideoRound")}</button>}
                      {!roundActive && now > Date.parse(myRound.ends_at) && <div className="flex gap-2"><button onClick={() => void voteRound(event.speed_session_id!, myRound.round_no, "interested")} className="rounded-full bg-primary px-3 py-2 text-xs font-bold text-white">{t("interested")}</button><button onClick={() => void voteRound(event.speed_session_id!, myRound.round_no, "pass")} className="rounded-full border px-3 py-2 text-xs font-semibold">{t("pass")}</button></div>}</div> : <p className="mt-2 text-xs text-primary-muted">{t("joinLobby")}</p>}
                  </div>}
                </div>
                {expanded === event.id && <div className="border-t bg-gray-50 p-4"><h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-gray-500">{t("attendeesHeading")}</h4><div className="grid gap-2 sm:grid-cols-2">{(attendees[event.id] || []).map((person) => <div key={person.uid} className="flex items-center justify-between gap-2 rounded-xl bg-white p-3"><div className="min-w-0"><p className="truncate text-sm font-semibold">{person.full_name}{person.age ? `, ${person.age}` : ""}</p><p className="truncate text-xs text-gray-500">{person.interests.slice(0, 3).join(" · ") || person.location || person.city}</p></div>{person.uid !== uid && <button onClick={() => void interest(event.id, person.uid)} aria-label={t("sendInterest", { name: person.full_name })} className="rounded-full border p-2 text-primary"><Heart size={17} /></button>}</div>)}</div></div>}
                {expanded === `${event.id}:chat` && <div className="border-t bg-gray-50 p-4"><h4 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-gray-500"><Shield size={14} />{t("chatHeading")}</h4><div className="max-h-60 space-y-2 overflow-y-auto">{(chats[event.id] || []).map((line) => <div key={line.id} className="rounded-xl bg-white p-3"><p className="text-[10px] font-bold text-gray-500">{line.sender_uid === uid ? t("you") : line.full_name || t("memberName")}</p><p className="mt-1 whitespace-pre-wrap break-words text-sm">{line.content}</p></div>)}</div><form onSubmit={(e) => void sendChat(event.id, e)} className="mt-3 flex gap-2"><input maxLength={4000} value={chatDrafts[event.id] || ""} onChange={(e) => setChatDrafts({ ...chatDrafts, [event.id]: e.target.value })} placeholder={t("chatPlaceholder")} className="min-w-0 flex-1 rounded-full border bg-white px-4 py-3 text-sm" /><button disabled={busy} className="rounded-full bg-gray-900 p-3 text-white" aria-label={tc("send")}><Send size={16} /></button></form></div>}
              </article>;
            })}</div>}
          {hasMoreEvents && !eventLoadError && <button type="button" disabled={loadingMoreEvents} onClick={() => void loadMoreEvents()} className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-primary/20 bg-white px-5 text-sm font-bold text-primary disabled:opacity-60">{loadingMoreEvents ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}{t("loadMore")}</button>}
        </section>
      </div>
      {qr && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setQr(null); }}><section role="dialog" aria-modal="true" className="w-full max-w-sm rounded-3xl bg-white p-5 text-center"><button onClick={() => setQr(null)} className="ml-auto block rounded-full p-2 text-gray-500" aria-label={tc("close")}><X size={18} /></button><h2 className="text-lg font-bold">{t("qrTitle")}</h2><p className="mt-1 text-xs text-gray-500">{t("qrDesc")}</p><div className="mx-auto mt-4 inline-block rounded-2xl border p-3"><QRCodeSVG value={qr.url} size={220} level="Q" includeMargin /></div><button onClick={() => navigator.clipboard?.writeText(qr.url).then(() => setNotice(t("linkCopied")))} className="mt-4 min-h-11 w-full rounded-full bg-gray-900 text-sm font-bold text-white">{t("copyLink")}</button></section></div>}
      {activeCall && user && <div className="fixed inset-0 z-[120] bg-black"><CallWindow socket={getChatSocket()} matchId={activeCall.matchId} partnerUid={activeCall.uid} currentUid={uid} partnerName={activeCall.name} partnerImage={activeCall.image} callType="video" isIncoming={activeCall.incoming} onEndCall={() => setActiveCall(null)} onCallRecord={(payload) => { void getChatSocket().sendMessage(activeCall.matchId, activeCall.uid, JSON.stringify(payload), `call_record_${Date.now()}`); }} /><button onClick={() => { void apiFetch("/api/report", { method: "POST", body: JSON.stringify({ reportedUid: activeCall.uid, reason: "Speed dating safety report", details: "Reported during a speed dating video round." }) }); setActiveCall(null); setNotice(t("reportSubmitted")); }} className="fixed bottom-20 left-4 z-[130] rounded-full bg-rose-700 px-4 py-3 text-xs font-bold text-white">{t("report")}</button><button onClick={() => { void apiFetch("/api/block", { method: "POST", body: JSON.stringify({ targetUid: activeCall.uid }) }); setActiveCall(null); setNotice(t("blocked")); }} className="fixed bottom-20 right-4 z-[130] rounded-full bg-gray-900 px-4 py-3 text-xs font-bold text-white">{tc("block")}</button></div>}
    </main>
  );
}

function safeArray(value: string): string[] { try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : []; } catch { return []; } }
