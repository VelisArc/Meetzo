"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AudioLines, Copy, Loader2, Mic, Sparkles, UserRoundCheck, Video, XCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useAppStore } from "@/lib/store";
import { apiFetch, updateProfile } from "@/lib/database";
import { useAuth } from "@/components/AuthProvider";
import ProfileImage from "@/components/ProfileImage";

type Verification = { id: string; kind: string; status: string; reviewer_note?: string; created_at: string };

export default function ProfileCoach() {
  const t = useTranslations("profileCoach");
  const tc = useTranslations("common");
  const { profile } = useAppStore();
  const updateStore = useAppStore((s) => s.updateProfile);
  const { user } = useAuth();
  const [tone, setTone] = useState("warm");
  const [language, setLanguage] = useState("en");
  const [copied, setCopied] = useState(false);
  const [introBusy, setIntroBusy] = useState(false);
  const [verification, setVerification] = useState<Verification[]>([]);
  const [photoOrder, setPhotoOrder] = useState<string[]>(profile?.photos || []);
  const [photoSaving, setPhotoSaving] = useState(false);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void apiFetch("/api/profile/verification").then(async (response) => {
      if (response.ok) {
        const rows = await response.json() as Verification[];
        if (!cancelled) setVerification(Array.isArray(rows) ? rows : []);
      }
    }).catch(() => {}).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const photoSignature = (profile?.photos || []).join("\u0000");
  useEffect(() => { setPhotoOrder(photoSignature ? photoSignature.split("\u0000") : []); }, [photoSignature]);

  function movePhoto(index: number, delta: -1 | 1) {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= photoOrder.length) return;
    setPhotoOrder((rows) => { const next = [...rows]; [next[index], next[nextIndex]] = [next[nextIndex], next[index]]; return next; });
  }

  async function savePhotoOrder() {
    if (!user || photoSaving) return;
    setPhotoSaving(true); setError(""); setMessage("");
    try {
      await updateProfile(user.uid, { photos: photoOrder });
      updateStore({ photos: photoOrder });
      setMessage(t("photoSaved"));
    } catch (e) { setError(e instanceof Error ? e.message : t("photoFailed")); }
    finally { setPhotoSaving(false); }
  }

  const score = useMemo(() => {
    if (!profile) return 0;
    const checks = [
      Boolean(profile.fullName), Boolean(profile.age), Boolean(profile.bio?.trim()), (profile.photos?.length || 0) >= 2,
      (profile.interests?.length || 0) >= 3, (profile.languages?.length || 0) > 0, Boolean(profile.city),
      Boolean(profile.occupation || profile.education), Boolean(profile.icebreakerQuestion || profile.icebreakerAnswer),
      Boolean(profile.voiceIntroUrl), Boolean(profile.verified === "verified" || profile.verifiedPhoto),
    ];
    return Math.round(checks.filter(Boolean).length / checks.length * 100);
  }, [profile]);

  const suggestedBio = useMemo(() => {
    if (!profile) return "";
    const interests = (profile.interests || []).slice(0, 3).join(", ");
    const place = profile.city ? `around ${profile.city}` : "on a slow weekend";
    const work = profile.occupation ? ` I work in ${profile.occupation}.` : "";
    const values = interests ? ` I make time for ${interests}.` : " I enjoy trying new places and thoughtful conversation.";
    const close = profile.lookingFor === "everyone" ? " I value warmth, curiosity, and honest communication." : " I am here to meet someone who wants the same kind of connection.";
    if (language === "hi") {
      const hiInterest = interests || "naye experiences aur achhi baatein";
      return tone === "direct"
        ? `Main ${place} rehta hoon aur ek meaningful connection ki talash mein hoon. Meri pasand: ${hiInterest}.${work} ${close}`
        : tone === "playful"
          ? `Achhi coffee, ${hiInterest} aur hasi-mazaak—main in sab ke liye hamesha ready hoon. ${place} mein milte hain?${work}`
          : `Mujhe ${place} pasand hai. ${hiInterest} meri zindagi ka hissa hain.${work} Main ek sachche aur pyaare connection ki umeed rakhta hoon.`;
    }
    return tone === "direct"
      ? `I'm ${place} and looking for a thoughtful connection.${values}${work}${close}`
      : tone === "playful"
        ? `Good coffee, ${interests || "new places"}, and a playlist for the drive. I am usually happiest ${place}.${work} Tell me what you could talk about for hours.`
        : `I believe the best connections start with kindness and an easy conversation. I am happiest ${place}.${values}${work}${close}`;
  }, [profile, tone, language]);

  const tips = useMemo(() => {
    if (!profile) return [];
    const rows: string[] = [];
    if ((profile.photos?.length || 0) < 3) rows.push(t("tipPhotos"));
    if ((profile.interests?.length || 0) < 4) rows.push(t("tipInterests"));
    if ((profile.bio || "").trim().length < 60) rows.push(t("tipBio"));
    if (!profile.icebreakerAnswer) rows.push(t("tipIcebreaker"));
    if (!profile.voiceIntroUrl) rows.push(t("tipVoice"));
    return rows;
  }, [profile, t]);

  async function copyBio() {
    try { await navigator.clipboard.writeText(suggestedBio); setCopied(true); setTimeout(() => setCopied(false), 1800); }
    catch { setError(t("clipboardFailed")); }
  }

  async function uploadIntro(event: FormEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setError(""); setMessage("");
    if (!/^audio\/(webm|ogg|mp4|mpeg)$|^video\/(webm|mp4)$/.test(file.type) || file.size > 12_000_000) {
      setError(t("invalidFile")); input.value = ""; return;
    }
    const form = new FormData(); form.append("file", file);
    setIntroBusy(true);
    try {
      const response = await apiFetch("/api/profile/voice-intro", { method: "POST", body: form });
      const data = await response.json().catch(() => ({})) as { error?: string; url?: string };
      if (!response.ok || !data.url) throw new Error(data.error || t("uploadFailed"));
      updateStore({ voiceIntroUrl: data.url, voiceIntroMime: file.type });
      setMessage(t("uploaded"));
    } catch (e) { setError(e instanceof Error ? e.message : t("uploadFailed")); }
    finally { setIntroBusy(false); input.value = ""; }
  }

  async function removeIntro() {
    if (introBusy) return;
    setIntroBusy(true); setError(""); setMessage("");
    try {
      const response = await apiFetch("/api/profile/voice-intro", { method: "DELETE" });
      if (!response.ok) {
        const data = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(data.error || t("removeFailed"));
      }
      updateStore({ voiceIntroUrl: null, voiceIntroMime: null });
      setMessage(t("removed"));
    } catch (e) { setError(e instanceof Error ? e.message : t("removeFailed")); }
    finally { setIntroBusy(false); }
  }

  async function requestReview(kind: "selfie_challenge" | "detail_review") {
    if (reviewBusy) return;
    setReviewBusy(true); setError(""); setMessage("");
    try {
      const response = await apiFetch("/api/profile/verification", { method: "POST", body: JSON.stringify({ kind }) });
      const result = await response.json().catch(() => ({})) as { error?: string; status?: string };
      if (!response.ok) { setError(result.error || t("reviewFailed")); return; }
      setMessage(t("reviewStarted"));
      const latest = await apiFetch("/api/profile/verification");
      if (latest.ok) {
        const rows = await latest.json() as Verification[];
        setVerification(Array.isArray(rows) ? rows : []);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : t("reviewFailed"));
    } finally {
      setReviewBusy(false);
    }
  }

  const statusLabel = (value: string) => ({
    pending: t("statusPending"),
    verified: t("statusVerified"),
    rejected: t("statusRejected"),
  } as Record<string, string>)[value] || value;

  if (!profile) return <main className="mx-auto max-w-3xl px-5 py-16 text-center text-sm text-gray-600">{t("loadingProfile")}</main>;

  return <main className="min-h-full bg-surface-muted px-4 pt-6 pb-4 sm:px-6"><div className="mx-auto max-w-3xl">
    <p className="text-xs font-bold uppercase tracking-[.2em] text-primary">{t("eyebrow")}</p><h1 className="mt-1 text-3xl font-black">{t("title")}</h1><p className="mt-2 text-sm text-gray-600">{t("intro")}</p>
    {(message || error) && <p role={error ? "alert" : "status"} className={`mt-4 rounded-2xl p-3 text-sm ${error ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"}`}>{error || message}</p>}
    <section className="mt-6 rounded-3xl border bg-white p-5"><div className="flex items-center justify-between"><div><h2 className="font-bold">{t("completeness")}</h2><p className="mt-1 text-xs text-gray-500">{t("completenessDesc")}</p></div><strong className="text-3xl text-primary">{score}%</strong></div><div className="mt-4 h-2 overflow-hidden rounded-full bg-gray-100"><div className="h-full rounded-full bg-primary" style={{ width: `${score}%` }} /></div>
      {tips.length ? <ul className="mt-4 space-y-2">{tips.map((tip) => <li key={tip} className="flex gap-2 text-sm text-gray-700"><Sparkles size={15} className="mt-0.5 shrink-0 text-accent" />{tip}</li>)}</ul> : <p className="mt-4 text-sm text-emerald-700">{t("complete")}</p>}
    </section>
    <section className="mt-4 rounded-3xl border bg-white p-5"><div className="flex items-center justify-between gap-3"><div><h2 className="font-bold">{t("photoHeading")}</h2><p className="mt-1 text-xs text-gray-500">{t("photoDesc")}</p></div><button onClick={() => void savePhotoOrder()} disabled={photoSaving || photoOrder.join("\u0000") === photoSignature} className="min-h-10 rounded-full bg-gray-900 px-4 text-xs font-bold text-white disabled:opacity-40">{photoSaving ? tc("saving") : t("saveOrder")}</button></div><div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">{photoOrder.map((photo,index) => <article key={`${photo}:${index}`} className="overflow-hidden rounded-2xl border bg-gray-50"><ProfileImage src={photo} alt={t("photoAlt", { number: index + 1 })} width={220} height={260} className="h-44 w-full object-cover" fallbackText={profile.fullName} /><div className="flex items-center justify-between gap-1 p-2"><span className="text-[10px] font-semibold">{index === 0 ? t("mainPhoto") : t("photoNumber", { number: index + 1 })}</span><span className="flex gap-1"><button type="button" disabled={index===0} onClick={() => movePhoto(index,-1)} aria-label={t("moveEarlier")} className="grid h-8 w-8 place-items-center rounded-lg border bg-white text-sm disabled:opacity-30">↑</button><button type="button" disabled={index===photoOrder.length-1} onClick={() => movePhoto(index,1)} aria-label={t("moveLater")} className="grid h-8 w-8 place-items-center rounded-lg border bg-white text-sm disabled:opacity-30">↓</button></span></div></article>)}</div>{photoOrder.length===0&&<p className="mt-3 rounded-xl bg-gray-50 p-3 text-xs text-gray-500">{t("noPhotos")}</p>}</section>
    <section className="mt-4 rounded-3xl border bg-white p-5"><div className="flex items-center gap-2"><AudioLines size={19} className="text-primary" /><h2 className="font-bold">{t("bioHeading")}</h2></div><p className="mt-1 text-xs text-gray-500">{t("bioDesc")}</p><div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-gray-600">{t("tone")}<select value={tone} onChange={(e) => setTone(e.target.value)} className="mt-1 block min-h-11 w-full rounded-xl border px-3 text-sm"><option value="warm">{t("toneWarm")}</option><option value="playful">{t("tonePlayful")}</option><option value="direct">{t("toneDirect")}</option></select></label><label className="text-xs font-semibold text-gray-600">{t("language")}<select value={language} onChange={(e) => setLanguage(e.target.value)} className="mt-1 block min-h-11 w-full rounded-xl border px-3 text-sm"><option value="en">{t("english")}</option><option value="hi">{t("hindi")}</option></select></label></div><p className="mt-3 whitespace-pre-wrap rounded-2xl bg-primary/5 p-4 text-sm leading-relaxed text-gray-800">{suggestedBio}</p><button onClick={() => void copyBio()} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-xs font-bold"><Copy size={14} />{copied ? tc("copied") : t("copy")}</button></section>
    <section className="mt-4 rounded-3xl border bg-white p-5"><div className="flex items-center gap-2"><UserRoundCheck size={19} className="text-emerald-700" /><h2 className="font-bold">{t("authenticity")}</h2></div><p className="mt-1 text-xs leading-relaxed text-gray-600">{t("authenticityDesc")}</p><div className="mt-4 grid gap-3 sm:grid-cols-2"><button onClick={() => void requestReview("detail_review")} disabled={reviewBusy} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold disabled:opacity-50">{reviewBusy && <Loader2 size={14} className="animate-spin" />}{reviewBusy ? t("requesting") : t("requestDetail")}</button><button type="button" disabled title={t("selfieTitle")} className="min-h-11 cursor-not-allowed rounded-xl border border-gray-200 bg-gray-100 px-3 text-sm font-semibold text-gray-500">{t("selfieUnavailable")}</button></div><p className="mt-2 text-[11px] text-gray-500">{t("selfieDesc")}</p>
      {loading ? <Loader2 className="mt-4 animate-spin text-primary" size={18} /> : <div className="mt-4 space-y-2">{verification.map((item) => <div key={item.id} className="flex items-center justify-between rounded-xl bg-gray-50 p-3 text-xs"><span>{item.kind === "selfie_challenge" ? t("selfieReview") : t("detailReview")}</span><span className={`font-semibold ${item.status === "verified" ? "text-emerald-700" : item.status === "rejected" ? "text-rose-700" : "text-amber-700"}`}>{statusLabel(item.status)}</span></div>)}</div>}
    </section>
    <section className="mt-4 rounded-3xl border bg-white p-5"><div className="flex items-center gap-2"><Mic size={19} className="text-primary" /><h2 className="font-bold">{t("introHeading")}</h2></div><p className="mt-1 text-xs leading-relaxed text-gray-600">{t("introDesc")}</p>{profile.voiceIntroUrl ? <div className="mt-4 flex flex-wrap items-center gap-3">{profile.voiceIntroMime?.startsWith("video/") ? <video controls playsInline src={profile.voiceIntroUrl} className="max-h-64 max-w-full rounded-xl" /> : <audio controls src={profile.voiceIntroUrl} className="max-w-full" />}<button onClick={() => void removeIntro()} disabled={introBusy} className="inline-flex min-h-10 items-center gap-1 rounded-full border px-3 text-xs font-semibold disabled:opacity-50">{introBusy ? <Loader2 size={14} className="animate-spin" /> : <XCircle size={14} />}{t("removeIntro")}</button></div> : <label className="mt-4 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-gray-900 px-4 text-sm font-semibold text-white">{introBusy ? <Loader2 size={16} className="animate-spin" /> : <Video size={16} />}{t("addIntro")}<input type="file" accept="audio/webm,audio/ogg,audio/mp4,audio/mpeg,video/webm,video/mp4" disabled={introBusy} onChange={(e) => void uploadIntro(e)} className="sr-only" /></label>}</section>
    <Link href="/profile" className="mt-5 inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 text-sm font-bold text-white">{t("preview")}</Link>
  </div></main>;
}
