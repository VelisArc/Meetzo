"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Trophy, UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch } from "@/lib/database";

type Period = "week" | "month" | "year";
type Ranking = { joined: string[]; sharing: string[]; countries: string[]; total: number; entries: {
  rank: number; alias: string; score: number; own: boolean; countries: string[];
  profiles: { uid: string; name: string }[];
}[] };

export default function CoupleRanking() {
  const t = useTranslations("coupleRanking");
  const tc = useTranslations("common");
  const { user, loading } = useAuth();
  const [period, setPeriod] = useState<Period>("week");
  const [country, setCountry] = useState("");
  const [page, setPage] = useState(1);
  const [ranking, setRanking] = useState<Ranking | null>(null);
  const [countries, setCountries] = useState<string[]>([]);
  const [spaces, setSpaces] = useState<{ id: string; title: string; status: string; partner?: { name: string } }[]>([]);
  const [spaceId, setSpaceId] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const uid = user?.uid;
  useEffect(() => {
    if (!uid) return;
    const controller = new AbortController();
    void apiFetch("/api/couple/spaces", { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!controller.signal.aborted) {
        const active = (data.spaces || []).filter((space: { status: string }) => space.status === "active");
        setSpaces(active);
        setSpaceId(active[0]?.id || "");
      }
    }).catch(() => {});
    return () => controller.abort();
  }, [uid]);
  useEffect(() => {
    if (!uid) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ period, country, page: String(page) });
    void apiFetch("/api/couple/ranking?" + query, { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error();
      const data: Ranking = await response.json();
      if (!controller.signal.aborted) {
        setCountries(data.countries || []);
        setRanking(data);
        setFailed(false);
      }
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [uid, period, country, page, reload]);

  const joined = Boolean(spaceId && ranking?.joined.includes(spaceId));
  const sharing = Boolean(spaceId && ranking?.sharing?.includes(spaceId));
  async function updateConsent(enabled: boolean, shareProfile?: boolean) {
    if (!spaceId || busy) return;
    setBusy(true);
    try {
      const response = await apiFetch("/api/couple/ranking", { method: "POST", body: JSON.stringify({ spaceId, enabled, shareProfile }) });
      if (!response.ok) throw new Error();
      setReload((value) => value + 1);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-w-0 bg-[#f8f6fb] px-4 pb-20 pt-5 text-slate-950">
      <div className="mx-auto max-w-4xl space-y-5">
        <Link href="/couple" className="inline-flex min-h-10 items-center gap-2 rounded-xl px-2 text-sm font-bold text-violet-900"><ArrowLeft size={16} />{t("back")}</Link>
        <header className="rounded-[28px] bg-[#382365] p-6 text-white sm:p-8">
          <Trophy size={24} className="mb-3 text-amber-200" />
          <h1 className="text-2xl font-black tracking-tight sm:text-4xl">{t("title")}</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-violet-100">{t("rules")}</p>
        </header>
        {loading ? <p role="status">{t("loading")}</p> : !user ? (
          <Link href="/auth?returnUrl=%2Fcouple%2Frankings" className="inline-block rounded-xl bg-violet-800 px-4 py-3 font-bold text-white">{t("signIn")}</Link>
        ) : <>
          {spaces.length > 0 && <section className="space-y-3 rounded-[24px] border border-violet-100 bg-white p-4">
            <label className="block text-sm font-bold">{t("yourSpace")}<select value={spaceId} onChange={(event) => setSpaceId(event.target.value)} className="mt-1 block min-h-11 w-full rounded-xl border px-3 font-medium">{spaces.map((space) => <option key={space.id} value={space.id}>{space.title || space.partner?.name || t("you")}</option>)}</select></label>
            {ranking && <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => void updateConsent(!joined)} className="min-h-11 rounded-xl bg-violet-800 px-4 text-sm font-bold text-white disabled:opacity-50">{t(joined ? "leave" : "join")}</button>
              {joined && <button type="button" disabled={busy} aria-pressed={sharing} onClick={() => void updateConsent(true, !sharing)} className="min-h-11 rounded-xl border border-violet-200 px-4 text-sm font-bold text-violet-900 aria-pressed:bg-violet-100 disabled:opacity-50">{t(sharing ? "hideProfiles" : "shareProfiles")}</button>}
            </div>}
          </section>}
          <section className="rounded-[24px] border border-violet-100 bg-white p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap gap-2">{(["week", "month", "year"] as const).map((value) => <button key={value} type="button" aria-pressed={period === value} onClick={() => { if (period !== value) { setRanking(null); setPeriod(value); setPage(1); } }} className="min-h-10 rounded-xl border border-violet-200 px-3 text-sm font-bold text-violet-950 aria-pressed:border-violet-800 aria-pressed:bg-violet-800 aria-pressed:text-white">{t(value)}</button>)}</div>
              <label className="text-sm font-bold">{t("country")}<select value={country} onChange={(event) => { setRanking(null); setCountry(event.target.value); setPage(1); }} className="mt-1 block min-h-10 w-full rounded-xl border px-3 font-medium"><option value="">{t("worldwide")}</option>{countries.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
            </div>
            {failed ? <div role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-900">{t("failed")} <button type="button" className="font-bold underline" onClick={() => { setFailed(false); setReload((value) => value + 1); }}>{tc("retry")}</button></div> : !ranking ? <p role="status" className="py-3 text-sm">{t("loading")}</p> : !ranking.entries.length ? <p className="rounded-xl bg-violet-50 p-4 text-sm text-violet-950">{t("empty")}</p> :
              <>
                <ol className="divide-y divide-violet-100">{ranking.entries.map((entry) => {
                  const medalCls = entry.rank === 1 ? "bg-amber-400 text-amber-950" : entry.rank === 2 ? "bg-slate-300 text-slate-900" : entry.rank === 3 ? "bg-amber-700 text-white" : "bg-violet-50 text-violet-800";
                  return <li key={entry.alias} className={`grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-3 px-2 py-3.5 ${entry.own ? "bg-violet-50/70 rounded-xl" : ""}`}>
                  <span className={`inline-flex h-8 w-8 items-center justify-center rounded-full text-xs font-black ${medalCls}`}>#{entry.rank}</span>
                  <div className="min-w-0">
                    {entry.profiles?.length ? <div className="flex flex-wrap gap-1.5">{entry.profiles.map((profile) => <Link key={profile.uid} href={{ pathname: "/", query: { profile: profile.uid } }} className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full bg-violet-50 px-2.5 text-sm font-bold text-violet-900 hover:bg-violet-100"><UserRound size={14} className="shrink-0" aria-hidden="true" /><span className="break-all">{profile.name || t("profile")}</span></Link>)}</div> : <p className="text-sm font-bold text-slate-900">{entry.own ? `${t("you")} · ${entry.alias}` : t("alias", { code: entry.alias })}</p>}
                    {entry.countries?.length > 0 && <p className="mt-1 text-xs text-slate-700">{entry.countries.join(" - ")}</p>}
                  </div>
                  <strong className="rounded-xl bg-gradient-to-r from-violet-100 to-fuchsia-100 px-3 py-1 text-sm tabular-nums text-violet-950">{entry.score} pts</strong>
                </li>; })}</ol>
                {ranking.total > 25 && <div className="mt-4 flex items-center justify-between">
                  <button type="button" disabled={page <= 1} aria-label={t("previous")} onClick={() => { setRanking(null); setPage(page - 1); }} className="rounded-xl border p-2 disabled:opacity-40"><ChevronLeft size={18} /></button>
                  <span className="text-sm font-bold">{page} / {Math.ceil(ranking.total / 25)}</span>
                  <button type="button" disabled={page * 25 >= ranking.total} aria-label={t("next")} onClick={() => { setRanking(null); setPage(page + 1); }} className="rounded-xl border p-2 disabled:opacity-40"><ChevronRight size={18} /></button>
                </div>}
              </>}
          </section>
        </>}
      </div>
    </main>
  );
}
