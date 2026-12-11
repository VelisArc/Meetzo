"use client";

import { useEffect, useState } from "react";
import { CalendarCheck, CheckCircle2, Loader2, MapPin, Shield } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { apiFetch } from "@/lib/database";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";

export default function EventCheckin() {
  const { user } = useAuth();
  const locale = useLocale();
  const t = useTranslations("eventCheckin");
  const [eventId, setEventId] = useState(""); const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false); const [done, setDone] = useState(false); const [error, setError] = useState("");
  useEffect(() => { const params = new URLSearchParams(window.location.search); setEventId(params.get("event") || ""); setToken(params.get("token") || ""); }, []);
  async function checkIn() {
    if (!eventId || !token || busy) return;
    setBusy(true); setError("");
    try { const response = await apiFetch(`/api/community/events/${encodeURIComponent(eventId)}/checkin`, { method:"POST",body:JSON.stringify({token}) }); const data = await response.json().catch(()=>({})) as {error?:string}; if (!response.ok) throw new Error(data.error || t("error")); setDone(true); }
    catch (e) { setError(e instanceof Error ? e.message : t("error")); }
    finally { setBusy(false); }
  }
  const returnUrl = `/${locale}/events/checkin?event=${encodeURIComponent(eventId)}&token=${encodeURIComponent(token)}`;
  const signInHref = `/auth?returnUrl=${encodeURIComponent(returnUrl)}`;
  return <main className="grid min-h-[75dvh] place-items-center bg-surface-muted px-4 py-12"><section className="w-full max-w-md rounded-3xl border bg-white p-6 text-center shadow-sm"><span className={`mx-auto grid h-14 w-14 place-items-center rounded-2xl ${done ? "bg-emerald-100 text-emerald-700" : "bg-primary/5 text-primary"}`}>{done ? <CheckCircle2 size={26}/> : <CalendarCheck size={26}/>}</span><p className="mt-4 text-xs font-bold uppercase tracking-[.18em] text-primary">{t("eyebrow")}</p><h1 className="mt-1 text-2xl font-black">{done ? t("doneTitle") : t("title")}</h1><p className="mt-3 text-sm leading-relaxed text-gray-600">{done ? t("bodyDone") : t("body")}</p>{error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}{!done && (user ? <button onClick={() => void checkIn()} disabled={!eventId || !token || busy} className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-white disabled:opacity-50">{busy ? <Loader2 size={16} className="animate-spin"/> : <MapPin size={16}/>} {t("confirm")}</button> : <Link href={signInHref} className="mt-5 flex min-h-12 w-full items-center justify-center rounded-full bg-primary text-sm font-bold text-white">{t("signIn")}</Link>)}<p className="mt-4 flex items-center justify-center gap-1 text-[11px] text-gray-500"><Shield size={13}/>{t("footnote")}</p></section></main>;
}
