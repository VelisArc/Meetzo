"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CalendarCheck, Check, Clock3, Loader2, MapPin, Share2, X } from "lucide-react";
import { apiFetch } from "@/lib/database";

type PlanStatus = "planned" | "overdue" | "checked_in" | "cancelled";
interface DateSafetyPlan {
  id: string;
  matchId: string;
  scheduledAt: string;
  venueLabel: string;
  status: PlanStatus;
  checkedInAt: string | null;
  shareExpiresAt: string | null;
  createdAt: string;
  shareToken?: string;
}

type DateCheckinStatus = "pending" | "missed" | "responded_safe" | "responded_unsafe" | "sos_triggered" | "cancelled";
interface DateSafetyCheckin {
  id: string;
  dateSafetyPlanId: string;
  scheduledAt: string;
  checkinType: "arrival" | "periodic" | "departure" | "custom";
  status: DateCheckinStatus;
}

interface TrustedContact {
  id: string;
  name: string;
  email: string;
  accepted_at: string | null;
  invite_expires_at?: string;
}

interface DateSafetyPlannerProps {
  open: boolean;
  matchId: string;
  onClose: () => void;
}

function localDateTimeValue(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export default function DateSafetyPlanner({ open, matchId, onClose }: DateSafetyPlannerProps) {
  const t = useTranslations("dateSafety");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [plans, setPlans] = useState<DateSafetyPlan[]>([]);
  const [checkins, setCheckins] = useState<DateSafetyCheckin[]>([]);
  const [contacts, setContacts] = useState<TrustedContact[]>([]);
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [selectedContactId, setSelectedContactId] = useState("");
  const [enableEscalation, setEnableEscalation] = useState(false);
  const [scheduledAt, setScheduledAt] = useState("");
  const [dateBounds, setDateBounds] = useState({ min: "", max: "" });
  const [venueLabel, setVenueLabel] = useState("");
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [manualShare, setManualShare] = useState<{ label: string; url: string } | null>(null);
  const [statusText, setStatusText] = useState("");
  const [errorText, setErrorText] = useState("");

  const loadCheckins = useCallback(async () => {
    if (!matchId) return;
    try {
      const response = await apiFetch(`/api/safety/date-checkins?matchId=${encodeURIComponent(matchId)}`);
      if (!response.ok) throw new Error("load");
      const result = await response.json() as { checkins?: DateSafetyCheckin[] };
      setCheckins(Array.isArray(result.checkins) ? result.checkins : []);
    } catch {
      setErrorText(t("genericError"));
    }
  }, [matchId, t]);

  const loadPlans = useCallback(async () => {
    if (!matchId) return;
    setLoading(true);
    setErrorText("");
    try {
      const response = await apiFetch(`/api/safety/date-plans?matchId=${encodeURIComponent(matchId)}`);
      if (!response.ok) throw new Error("load");
      const result = await response.json() as DateSafetyPlan[];
      setPlans(Array.isArray(result) ? result : []);
      void loadCheckins();
    } catch {
      setErrorText(t("genericError"));
    } finally {
      setLoading(false);
    }
  }, [matchId, t, loadCheckins]);

  const loadContacts = useCallback(async () => {
    try {
      const response = await apiFetch("/api/safety/trusted-contacts");
      if (!response.ok) throw new Error(t("genericError"));
      const rows = await response.json() as TrustedContact[];
      setContacts(Array.isArray(rows) ? rows : []);
    } catch { setErrorText(t("genericError")); }
  }, [t]);

  useEffect(() => {
    if (!open) return;
    const now = Date.now();
    setDateBounds({
      min: localDateTimeValue(new Date(now + 5 * 60_000)),
      max: localDateTimeValue(new Date(now + 90 * 24 * 60 * 60_000)),
    });
    setScheduledAt(localDateTimeValue(new Date(now + 60 * 60_000)));
    setVenueLabel("");
    setStatusText("");
    void loadPlans();
    void loadContacts();
  }, [open, loadPlans, loadContacts]);

  const addTrustedContact = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorText(""); setStatusText(""); setSaving(true);
    try {
      const response = await apiFetch("/api/safety/trusted-contacts", { method: "POST", body: JSON.stringify({ name: contactName, email: contactEmail }) });
      const result = await response.json().catch(() => ({})) as { id?: string; name?: string; email?: string; inviteSent?: boolean; inviteUrl?: string; inviteExpiresAt?: string; error?: string };
      if (!response.ok || !result.id) throw new Error(result.error || t("inviteFailed"));
      setContacts((rows) => [{ id: result.id!, name: result.name || contactName, email: result.email || contactEmail, accepted_at: null, invite_expires_at: result.inviteExpiresAt }, ...rows]);
      setSelectedContactId(result.id); setContactName(""); setContactEmail("");
      if (result.inviteUrl) {
        if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(result.inviteUrl);
        else setManualShare({ label: t("shareLinkPrompt"), url: result.inviteUrl });
        setStatusText(t("emailNotConfigured"));
      } else setStatusText(t("invitationSent"));
    } catch (error) { setErrorText(error instanceof Error ? error.message : t("genericError")); }
    finally { setSaving(false); }
  };

  const shareWithContact = async (plan: DateSafetyPlan) => {
    if (!selectedContactId) { setErrorText(t("chooseAcceptedContact")); return; }
    setBusyId(plan.id); setErrorText(""); setStatusText("");
    try {
      const response = await apiFetch(`/api/safety/date-plans/${encodeURIComponent(plan.id)}/share-contact`, { method: "POST", body: JSON.stringify({ contactId: selectedContactId, enableEscalation }) });
      const result = await response.json().catch(() => ({})) as { inviteSent?: boolean; error?: string };
      if (!response.ok) throw new Error(result.error || t("shareFailed"));
      setStatusText(result.inviteSent ? (enableEscalation ? t("planSharedAlertOn") : t("planSharedAlertOff")) : t("planSharedEmailFailed"));
    } catch (error) { setErrorText(error instanceof Error ? error.message : t("genericError")); }
    finally { setBusyId(null); }
  };

  const revokeContact = async (contact: TrustedContact) => {
    setBusyId(contact.id); setErrorText("");
    try {
      const response = await apiFetch(`/api/safety/trusted-contacts/${encodeURIComponent(contact.id)}`, { method: "DELETE" });
      if (!response.ok) throw new Error(t("removeFailed"));
      setContacts((rows) => rows.filter((row) => row.id !== contact.id));
      if (selectedContactId === contact.id) setSelectedContactId("");
      setStatusText(t("contactRevoked"));
    } catch (error) { setErrorText(error instanceof Error ? error.message : t("genericError")); }
    finally { setBusyId(null); }
  };

  const createPlan = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || !scheduledAt) return;
    setSaving(true);
    setErrorText("");
    setStatusText("");
    try {
      const response = await apiFetch("/api/safety/date-plans", {
        method: "POST",
        body: JSON.stringify({ matchId, scheduledAt: new Date(scheduledAt).toISOString(), venueLabel }),
      });
      const result = await response.json().catch(() => ({})) as { plan?: DateSafetyPlan; shareToken?: string; error?: string };
      if (!response.ok || !result.plan) {
        const fallback = response.status === 404
          ? t("serviceUnavailable404")
          : response.status === 401
            ? t("signInExpired")
            : response.status >= 500
              ? t("temporarilyUnavailable")
              : t("genericError");
        throw new Error(result.error || fallback);
      }
      const created = { ...result.plan, shareToken: result.shareToken };
      setPlans((previous) => [created, ...previous].slice(0, 20));
      setVenueLabel("");
      setStatusText(t("saved"));
    } catch (error) {
      const detail = error instanceof Error ? error.message : "";
      setErrorText(detail && detail !== "save" && !detail.startsWith("save:") ? detail : t("genericError"));
    } finally {
      setSaving(false);
    }
  };

  const scheduleArrivalCheckin = async (plan: DateSafetyPlan) => {
    if (busyId || plan.status !== "planned" || Date.parse(plan.scheduledAt) <= Date.now()) return;
    setBusyId(plan.id);
    setErrorText("");
    setStatusText("");
    try {
      const response = await apiFetch("/api/safety/date-checkin", {
        method: "POST",
        body: JSON.stringify({ dateSafetyPlanId: plan.id, checkinType: "arrival", scheduledAt: plan.scheduledAt }),
      });
      const result = await response.json().catch(() => ({})) as { checkin?: DateSafetyCheckin; error?: string };
      if (!response.ok || !result.checkin) throw new Error(result.error || t("genericError"));
      setCheckins((previous) => [result.checkin!, ...previous.filter((item) => item.id !== result.checkin!.id)]);
      setStatusText(t("saved"));
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : t("genericError"));
    } finally {
      setBusyId(null);
    }
  };

  const respondToCheckin = async (checkin: DateSafetyCheckin, status: "safe" | "unsafe") => {
    if (busyId) return;
    setBusyId(checkin.id);
    setErrorText("");
    setStatusText("");
    try {
      const response = await apiFetch(`/api/safety/date-checkin/${encodeURIComponent(checkin.id)}/respond`, {
        method: "POST",
        body: JSON.stringify({ status, responseMethod: "app_button" }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error || t("genericError"));
      setCheckins((previous) => previous.map((item) => item.id === checkin.id
        ? { ...item, status: status === "safe" ? "responded_safe" : "responded_unsafe" }
        : item));
      setStatusText(status === "safe" ? t("saved") : t("emergencyNote"));
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : t("genericError"));
    } finally {
      setBusyId(null);
    }
  };

  const sharePlan = async (plan: DateSafetyPlan) => {
    setBusyId(plan.id);
    setErrorText("");
    setStatusText("");
    try {
      let token = plan.shareToken;
      let expiresAt = plan.shareExpiresAt;
      if (!token) {
        const response = await apiFetch(`/api/safety/date-plans/${encodeURIComponent(plan.id)}/share`, { method: "POST" });
        const result = await response.json().catch(() => ({})) as { shareToken?: string; shareExpiresAt?: string; error?: string };
        if (!response.ok || !result.shareToken) throw new Error(result.error || "share");
        token = result.shareToken;
        expiresAt = result.shareExpiresAt || expiresAt;
        setPlans((previous) => previous.map((item) => item.id === plan.id ? { ...item, shareToken: token, shareExpiresAt: expiresAt } : item));
      }
      const url = new URL(`/${locale}/safety/plan`, "https://meetzo.online");
      url.searchParams.set("token", token);
      if (typeof navigator.share === "function") {
        try {
          await navigator.share({ title: t("publicTitle"), text: t("shareBody"), url: url.toString() });
          setStatusText(t("saved"));
        } catch (error) {
          if (!(error instanceof DOMException && error.name === "AbortError")) throw error;
        }
      } else {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(url.toString());
        } else {
          setManualShare({ label: t("publicTitle"), url: url.toString() });
        }
        setStatusText(t("saved"));
      }
    } catch {
      setErrorText(t("genericError"));
    } finally {
      setBusyId(null);
    }
  };

  const changePlan = async (plan: DateSafetyPlan, action: "check-in" | "cancel") => {
    if (busyId) return;
    setBusyId(plan.id);
    setErrorText("");
    setStatusText("");
    try {
      if (action === "check-in") {
        const pendingCheckin = checkins.find((item) => item.dateSafetyPlanId === plan.id && (item.status === "pending" || item.status === "missed"));
        if (pendingCheckin) {
          const response = await apiFetch(`/api/safety/date-checkin/${encodeURIComponent(pendingCheckin.id)}/respond`, {
            method: "POST",
            body: JSON.stringify({ status: "safe", responseMethod: "app_button" }),
          });
          const result = await response.json().catch(() => ({})) as { error?: string };
          if (!response.ok) throw new Error(result.error || t("genericError"));
          setCheckins((previous) => previous.map((item) => item.id === pendingCheckin.id ? { ...item, status: "responded_safe" } : item));
        }
      }
      const response = await apiFetch(`/api/safety/date-plans/${encodeURIComponent(plan.id)}/${action}`, { method: "POST" });
      const result = await response.json().catch(() => ({})) as { status?: PlanStatus; checkedInAt?: string | null; error?: string };
      if (!response.ok || !result.status) throw new Error(result.error || "update");
      setPlans((previous) => previous.map((item) => item.id === plan.id
        ? { ...item, status: result.status!, checkedInAt: result.checkedInAt ?? item.checkedInAt, shareToken: action === "cancel" ? undefined : item.shareToken }
        : item));
      setConfirmCancelId(null);
      void loadCheckins();
      setStatusText(t("saved"));
    } catch {
      setErrorText(t("genericError"));
    } finally {
      setBusyId(null);
    }
  };

  if (!open) return null;

  const activePlans = plans.filter((plan) => plan.status === "planned" || plan.status === "overdue");
  const formatDate = (value: string) => new Intl.DateTimeFormat(locale, {
    dateStyle: "medium", timeStyle: "short",
  }).format(new Date(value));

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="date-safety-title" className="w-full max-w-md max-h-[calc(90dvh_-_env(safe-area-inset-bottom))] sm:max-h-[min(90vh,720px)] overscroll-contain overflow-y-auto scroll-pb-8 rounded-3xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl">
        <header className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700"><CalendarCheck size={20} /></span>
            <div>
              <h2 id="date-safety-title" className="text-base font-bold text-gray-900">{t("title")}</h2>
              <p className="mt-1 text-xs leading-relaxed text-gray-500">{t("subtitle")}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-full p-2 text-gray-500 hover:bg-gray-100" aria-label={tc("close")}><X size={18} /></button>
        </header>

        <div className="mb-4 rounded-2xl border border-emerald-100 bg-emerald-50/70 p-3 text-xs leading-relaxed text-emerald-950">{t("privacyNote")} {t("privacyNoteExtra")}</div>

        <section className="mb-4 rounded-2xl border border-gray-200 p-3">
          <h3 className="text-sm font-bold text-gray-900">{t("trustedContactsHeading")}</h3>
          <p className="mt-1 text-[11px] leading-relaxed text-gray-500">{t("trustedContactsIntro")}</p>
          <div className="mt-3 space-y-2">{contacts.map((contact) => <div key={contact.id} className="flex items-center justify-between gap-2 rounded-xl bg-gray-50 px-3 py-2"><div className="min-w-0"><p className="truncate text-xs font-semibold">{contact.name} · {contact.accepted_at ? t("contactAccepted") : t("contactPending")}</p><p className="truncate text-[10px] text-gray-500">{contact.email}</p></div><button type="button" disabled={busyId === contact.id} onClick={() => void revokeContact(contact)} className="rounded-full px-2 py-1 text-[10px] font-semibold text-rose-700">{t("removeContact")}</button></div>)}</div>
          <form onSubmit={(event) => void addTrustedContact(event)} className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]"><input required maxLength={80} value={contactName} onChange={(e) => setContactName(e.target.value)} placeholder={t("contactNamePlaceholder")} className="min-h-10 rounded-xl border px-3 text-xs" /><input required type="email" maxLength={254} value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder={t("contactEmailPlaceholder")} className="min-h-10 rounded-xl border px-3 text-xs" /><button disabled={saving} className="min-h-10 rounded-xl bg-gray-900 px-3 text-xs font-bold text-white">{saving ? t("sending") : t("invite")}</button></form>
        </section>

        {loading ? <div className="flex justify-center py-5"><Loader2 className="animate-spin text-primary" size={20} /></div> : activePlans.length > 0 && (
          <div className="mb-4 space-y-3">
            {activePlans.map((plan) => {
              const planCheckins = checkins.filter((item) => item.dateSafetyPlanId === plan.id);
              const arrivalCheckin = planCheckins.find((item) => item.checkinType === "arrival");
              const checkinLabel = arrivalCheckin?.status === "missed"
                ? t("overdue")
                : arrivalCheckin?.status === "responded_safe"
                  ? t("checkedIn")
                  : arrivalCheckin?.status === "responded_unsafe" || arrivalCheckin?.status === "sos_triggered"
                    ? t("checkinHelp")
                    : arrivalCheckin?.status === "cancelled"
                      ? t("cancelledStatus")
                      : t("planned");
              return (
              <article key={plan.id} className="rounded-2xl border border-gray-200 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="flex items-center gap-1.5 text-sm font-semibold text-gray-900"><Clock3 size={14} />{formatDate(plan.scheduledAt)}</p>
                    {plan.venueLabel && <p className="mt-1 flex items-center gap-1.5 text-xs text-gray-600"><MapPin size={13} />{plan.venueLabel}</p>}
                  </div>
                  <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${plan.status === "overdue" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>
                    {t(plan.status === "overdue" ? "overdue" : "planned")}
                  </span>
                </div>
                {arrivalCheckin ? (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-950">
                    <span>{formatDate(arrivalCheckin.scheduledAt)} · {checkinLabel}</span>
                    {(arrivalCheckin.status === "pending" || arrivalCheckin.status === "missed") && (
                      <button type="button" disabled={busyId === arrivalCheckin.id} onClick={() => void respondToCheckin(arrivalCheckin, "unsafe")} className="min-h-10 rounded-full border border-rose-200 px-3 text-xs font-semibold text-rose-700 disabled:opacity-50">
                        {busyId === arrivalCheckin.id ? <Loader2 size={13} className="animate-spin" /> : t("checkinHelp")}
                      </button>
                    )}
                  </div>
                ) : plan.status === "planned" && Date.parse(plan.scheduledAt) > Date.now() ? (
                  <button type="button" disabled={busyId === plan.id} onClick={() => void scheduleArrivalCheckin(plan)} className="mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-full border border-emerald-200 px-3 text-xs font-semibold text-emerald-800 disabled:opacity-50">
                    {busyId === plan.id ? <Loader2 size={13} className="animate-spin" /> : <Clock3 size={13} />}{t("scheduleCheckin")}
                  </button>
                ) : null}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" disabled={busyId === plan.id} onClick={() => void sharePlan(plan)} className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-primary px-3 text-xs font-semibold text-white disabled:opacity-50">
                    {busyId === plan.id ? <Loader2 size={13} className="animate-spin" /> : <Share2 size={13} />}{t("share")}
                  </button>
                  <button type="button" disabled={busyId === plan.id} onClick={() => void changePlan(plan, "check-in")} className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-emerald-200 px-3 text-xs font-semibold text-emerald-800 disabled:opacity-50">
                    <Check size={13} />{t("checkIn")}
                  </button>
                  {contacts.some((contact) => contact.accepted_at) && <button type="button" disabled={busyId === plan.id} onClick={() => void shareWithContact(plan)} className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-sky-200 px-3 text-xs font-semibold text-sky-800 disabled:opacity-50"><Share2 size={13} />{t("shareSelectedContact")}</button>}
                  <button type="button" disabled={busyId === plan.id} onClick={() => setConfirmCancelId(confirmCancelId === plan.id ? null : plan.id)} className="min-h-10 rounded-full px-3 text-xs font-medium text-gray-500 hover:bg-gray-100 disabled:opacity-50">
                    {confirmCancelId === plan.id ? t("confirmCancel") : t("cancelPlan")}
                  </button>
                  {confirmCancelId === plan.id && <button type="button" disabled={busyId === plan.id} onClick={() => void changePlan(plan, "cancel")} className="min-h-10 rounded-full bg-rose-600 px-3 text-xs font-semibold text-white disabled:opacity-50">{t("confirmCancel")}</button>}
                </div>
              </article>
              );
            })}
          </div>
        )}

        <form onSubmit={(event) => void createPlan(event)} className="space-y-3 border-t border-gray-100 pt-4">
          <h3 className="text-sm font-bold text-gray-900">{t("createTitle")}</h3>
          <label className="block text-xs font-semibold text-gray-700">
            {t("dateTime")}
            <input type="datetime-local" required min={dateBounds.min} max={dateBounds.max} value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-xl border border-gray-200 px-3 text-sm font-normal text-gray-900 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15" />
          </label>
          <label className="block text-xs font-semibold text-gray-700">
            {t("venue")}
            <input type="text" maxLength={160} value={venueLabel} onChange={(event) => setVenueLabel(event.target.value)} placeholder={t("venuePlaceholder")} className="mt-1.5 min-h-11 w-full rounded-xl border border-gray-200 px-3 text-sm font-normal text-gray-900 placeholder:text-gray-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15" />
          </label>
          <button type="submit" disabled={saving || !scheduledAt} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50">
            {saving ? <Loader2 size={16} className="animate-spin" /> : <CalendarCheck size={16} />}{t("save")}
          </button>
        </form>

        {contacts.some((contact) => contact.accepted_at) && <section className="mt-4 rounded-2xl border border-sky-100 bg-sky-50/60 p-3"><label className="block text-xs font-semibold text-gray-700">{t("sharePlansWith")}<select value={selectedContactId} onChange={(e) => setSelectedContactId(e.target.value)} className="mt-1.5 min-h-10 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm"><option value="">{t("chooseAcceptedOption")}</option>{contacts.filter((contact) => contact.accepted_at).map((contact) => <option key={contact.id} value={contact.id}>{contact.name}</option>)}</select></label><label className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-gray-700"><input type="checkbox" checked={enableEscalation} onChange={(e) => setEnableEscalation(e.target.checked)} className="mt-0.5 accent-emerald-700" /><span>{t("escalationConsent")}</span></label></section>}

        {plans.some((plan) => plan.status === "checked_in" || plan.status === "cancelled") && (
          <details className="mt-4 border-t border-gray-100 pt-3">
            <summary className="cursor-pointer text-xs font-semibold text-gray-500">{t("pastPlans")}</summary>
            <div className="mt-2 space-y-2">
              {plans.filter((plan) => plan.status === "checked_in" || plan.status === "cancelled").map((plan) => (
                <div key={plan.id} className="flex items-center justify-between gap-2 rounded-xl bg-gray-50 px-3 py-2 text-xs text-gray-600">
                  <span>{formatDate(plan.scheduledAt)}</span><span>{t(plan.status === "checked_in" ? "checkedIn" : "cancelledStatus")}</span>
                </div>
              ))}
            </div>
          </details>
        )}

        {manualShare && <div className="mt-4 rounded-2xl border border-rose-100 bg-rose-50 p-3">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="date-safety-share-link" className="text-sm font-semibold text-rose-950">{manualShare.label}</label>
            <button type="button" onClick={() => setManualShare(null)} className="min-h-10 rounded-xl px-2 text-sm font-semibold text-rose-800">{tc("close")}</button>
          </div>
          <input id="date-safety-share-link" readOnly value={manualShare.url} onFocus={(event) => event.currentTarget.select()} className="w-full rounded-xl border border-rose-200 bg-white px-3 py-2 text-sm" />
        </div>}
        {(statusText || errorText) && <p role={errorText ? "alert" : "status"} className={`mt-3 text-xs ${errorText ? "text-rose-700" : "text-emerald-700"}`}>{errorText || statusText}</p>}
      </section>
    </div>
  );
}
