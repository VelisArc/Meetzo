"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Crown, Flame, HelpCircle, ShieldCheck, Trophy, UserRound, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch } from "@/lib/database";
import { getApiUrl } from "@/lib/api";

type Period = "week" | "month" | "year";
type CoupleProfile = {
  uid: string;
  name: string;
  photo?: string | null;
  verified?: boolean;
  age?: number | null;
};
type RankingEntry = {
  rank: number;
  alias: string;
  score: number;
  own: boolean;
  countries: string[];
  daysTogether?: number;
  loyaltyIndex?: number;
  tier?: string;
  profiles: CoupleProfile[];
};
type Ranking = {
  joined: string[];
  sharing: string[];
  countries: string[];
  total: number;
  entries: RankingEntry[];
};

function PartnerAvatar({ profile, sizeCls = "h-10 w-10" }: { profile?: CoupleProfile; sizeCls?: string }) {
  const [broken, setBroken] = useState(false);
  const rawPhoto = profile?.photo?.trim() || "";
  const resolved = rawPhoto ? (rawPhoto.startsWith("/") ? getApiUrl(rawPhoto) : rawPhoto) : "";
  return (
    <div className={`${sizeCls} overflow-hidden rounded-full border-2 border-white bg-violet-100 shadow-sm shrink-0 flex items-center justify-center`}>
      {resolved && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={resolved}
          alt={profile?.name || "Partner"}
          onError={() => setBroken(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span className="text-xs font-black text-violet-800">
          {(profile?.name || "?").trim().charAt(0).toUpperCase()}
        </span>
      )}
    </div>
  );
}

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
  const [rulesOpen, setRulesOpen] = useState(false);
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
  const ownEntry = ranking?.entries.find((e) => e.own);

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

  const entries = ranking?.entries ?? [];
  const podium = page === 1 && entries.length >= 2 ? entries.slice(0, 3) : [];
  const listEntries = podium.length > 0 ? entries.slice(3) : entries;

  return (
    <main className="min-w-0 bg-gradient-to-b from-[#f6f1ff] via-[#faf8fd] to-white px-3 pb-16 pt-3 text-slate-950 sm:px-6">
      <div className="mx-auto max-w-4xl space-y-3">
        {/* Compact Executive Header (keeps 6+ ranked couples above the fold) */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link href="/couple" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-violet-200 bg-white text-violet-900 hover:bg-violet-50">
              <ArrowLeft size={16} />
            </Link>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Trophy size={18} className="shrink-0 text-amber-500" />
                <h1 className="truncate text-lg font-black tracking-tight text-[#2b1854] sm:text-2xl">{t("title")}</h1>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {ownEntry && (
              <span className="rounded-full bg-[#382365] px-3 py-1 text-xs font-extrabold text-amber-200">
                #{ownEntry.rank} · {ownEntry.score} pts
              </span>
            )}
            <button
              type="button"
              onClick={() => setRulesOpen(true)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-violet-200 bg-white px-3 text-xs font-bold text-violet-900 shadow-xs hover:bg-violet-50 cursor-pointer"
            >
              <HelpCircle size={14} />
              <span>{t("scoringGuideBtn")}</span>
            </button>
          </div>
        </div>

        {rulesOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs" role="dialog" aria-modal="true" aria-label={t("scoringGuideBtn")}>
            <div className="w-full max-w-md rounded-3xl border border-violet-100 bg-white p-5 shadow-2xl">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-violet-100">
                <div className="flex items-center gap-2">
                  <Trophy size={18} className="text-amber-500" />
                  <h2 className="text-base font-black text-slate-900">{t("scoringGuideBtn")}</h2>
                </div>
                <button type="button" onClick={() => setRulesOpen(false)} className="rounded-full p-1 text-slate-500 hover:bg-slate-100 cursor-pointer">
                  <X size={18} />
                </button>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-slate-600">{t("rules")}</p>
              <div className="mt-4 flex justify-end">
                <button type="button" onClick={() => setRulesOpen(false)} className="rounded-xl bg-[#382365] px-4 py-2 text-xs font-bold text-white cursor-pointer">
                  {tc("close")}
                </button>
              </div>
            </div>
          </div>
        )}

        {loading ? <p role="status" className="text-sm">{t("loading")}</p> : !user ? (
          <Link href="/auth?returnUrl=%2Fcouple%2Frankings" className="inline-block rounded-xl bg-violet-800 px-4 py-3 font-bold text-white">{t("signIn")}</Link>
        ) : <>
          {/* Slim Opt-In + Period/Country Filter Ribbon */}
          <section className="rounded-2xl border border-violet-100 bg-white p-3 shadow-xs space-y-2.5">
            {spaces.length > 0 && ranking && (
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-violet-50">
                <div className="flex items-center gap-2 min-w-0">
                  {spaces.length > 1 ? (
                    <select value={spaceId} onChange={(event) => setSpaceId(event.target.value)} className="h-9 rounded-xl border border-violet-200 px-2.5 text-xs font-bold text-violet-950">
                      {spaces.map((space) => <option key={space.id} value={space.id}>{space.title || space.partner?.name || t("you")}</option>)}
                    </select>
                  ) : (
                    <span className="truncate text-xs font-bold text-violet-950">
                      {spaces[0]?.title || spaces[0]?.partner?.name || t("yourSpace")}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void updateConsent(!joined)}
                    className={`h-8 rounded-full px-3 text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer ${
                      joined ? "border border-rose-200 bg-rose-50 text-rose-800" : "bg-[#382365] text-white"
                    }`}
                  >
                    {t(joined ? "leave" : "join")}
                  </button>
                  {joined && (
                    <button
                      type="button"
                      disabled={busy}
                      aria-pressed={sharing}
                      onClick={() => void updateConsent(true, !sharing)}
                      className="h-8 rounded-full border border-violet-200 px-3 text-xs font-bold text-violet-900 aria-pressed:bg-violet-100 disabled:opacity-50 cursor-pointer"
                    >
                      {t(sharing ? "hideProfiles" : "shareProfiles")}
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {(["week", "month", "year"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={period === value}
                    onClick={() => { if (period !== value) { setRanking(null); setPeriod(value); setPage(1); } }}
                    className="h-8 rounded-full border border-violet-200 px-3 text-xs font-bold text-violet-950 aria-pressed:border-[#382365] aria-pressed:bg-[#382365] aria-pressed:text-white cursor-pointer"
                  >
                    {t(value)}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-slate-500">{ranking?.total ?? 0} {t("couplesCountLabel")}</span>
                <select
                  aria-label={t("country")}
                  value={country}
                  onChange={(event) => { setRanking(null); setCountry(event.target.value); setPage(1); }}
                  className="h-8 rounded-xl border border-violet-200 bg-white px-2.5 text-xs font-semibold text-slate-800"
                >
                  <option value="">{t("worldwide")}</option>
                  {countries.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </div>
            </div>
          </section>

          {failed ? (
            <div role="alert" className="rounded-2xl bg-rose-50 p-4 text-sm text-rose-900">
              {t("failed")} <button type="button" className="font-bold underline" onClick={() => { setFailed(false); setReload((value) => value + 1); }}>{tc("retry")}</button>
            </div>
          ) : !ranking ? (
            <p role="status" className="py-6 text-center text-sm text-slate-500">{t("loading")}</p>
          ) : entries.length === 0 ? (
            <p className="rounded-2xl border border-violet-100 bg-white p-6 text-center text-sm text-violet-950">{t("empty")}</p>
          ) : (
            <div className="space-y-3">
              {/* Top 3 Couple Olympic Podium */}
              {podium.length > 0 && (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {(podium.length === 3 ? [podium[1], podium[0], podium[2]] : podium).map((entry) => {
                    const isFirst = entry.rank === 1;
                    const cardTheme = isFirst
                      ? "border-amber-300 bg-gradient-to-b from-amber-50 via-white to-white shadow-md sm:order-2"
                      : entry.rank === 2
                        ? "border-slate-300 bg-gradient-to-b from-slate-50 to-white sm:order-1"
                        : "border-orange-200 bg-gradient-to-b from-orange-50/70 to-white sm:order-3";
                    const badgeCls = isFirst
                      ? "bg-amber-400 text-amber-950"
                      : entry.rank === 2
                        ? "bg-slate-200 text-slate-900"
                        : "bg-orange-200 text-orange-950";
                    return (
                      <div key={entry.alias} className={`rounded-2xl border p-3.5 flex flex-col items-center text-center ${cardTheme} ${entry.own ? "ring-2 ring-violet-500" : ""}`}>
                        <div className="flex items-center gap-1.5 mb-2">
                          {isFirst && <Crown size={14} className="text-amber-500" />}
                          <span className={`inline-flex h-6 px-2 items-center justify-center rounded-full text-[11px] font-black ${badgeCls}`}>
                            #{entry.rank}
                          </span>
                          {entry.tier && (
                            <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-900">
                              {entry.tier}
                            </span>
                          )}
                        </div>

                        {entry.profiles?.length ? (
                          <div className="flex items-center justify-center -space-x-2.5 mb-2">
                            {entry.profiles.map((profile) => (
                              <Link key={profile.uid} href={{ pathname: "/", query: { profile: profile.uid } }} title={profile.name || t("profile")} className="hover:scale-105 transition-transform">
                                <PartnerAvatar profile={profile} sizeCls={isFirst ? "h-12 w-12" : "h-10 w-10"} />
                              </Link>
                            ))}
                          </div>
                        ) : (
                          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-violet-100 text-violet-800 mb-2">
                            <UserRound size={18} />
                          </div>
                        )}

                        {entry.profiles?.length ? (
                          <div className="flex flex-wrap items-center justify-center gap-1 text-xs font-bold text-slate-900">
                            {entry.profiles.map((p, idx) => (
                              <span key={p.uid} className="inline-flex items-center gap-0.5">
                                <Link href={{ pathname: "/", query: { profile: p.uid } }} className="hover:text-violet-700 hover:underline">
                                  {p.name || t("profile")}
                                </Link>
                                {p.verified && <ShieldCheck size={12} className="text-sky-600" />}
                                {idx === 0 && entry.profiles.length > 1 && <span className="text-rose-500 mx-0.5">&amp;</span>}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs font-bold text-slate-900">{entry.own ? `${t("you")} · ${entry.alias}` : t("alias", { code: entry.alias })}</p>
                        )}

                        <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5 text-[11px]">
                          <span className="rounded-full bg-[#382365] px-2.5 py-0.5 font-extrabold text-amber-200">{entry.score} pts</span>
                          {typeof entry.daysTogether === "number" && entry.daysTogether > 0 && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-50 px-2 py-0.5 font-bold text-rose-700">
                              <Flame size={11} /> {entry.daysTogether}d
                            </span>
                          )}
                          {entry.countries[0] && <span className="text-slate-500">{entry.countries[0]}</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Dense Ranked Rows (#4+ or full page) */}
              {listEntries.length > 0 && (
                <section className="rounded-2xl border border-violet-100 bg-white divide-y divide-violet-50 overflow-hidden shadow-xs">
                  {listEntries.map((entry) => {
                    const medalCls = entry.rank === 1 ? "bg-amber-400 text-amber-950" : entry.rank === 2 ? "bg-slate-200 text-slate-900" : entry.rank === 3 ? "bg-orange-200 text-orange-950" : "bg-violet-50 text-violet-900";
                    return (
                      <div key={entry.alias} className={`flex items-center gap-3 px-3.5 py-2.5 ${entry.own ? "bg-violet-50/75" : "hover:bg-slate-50/70"}`}>
                        <span className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-black ${medalCls}`}>
                          {entry.rank}
                        </span>

                        {entry.profiles?.length ? (
                          <div className="flex items-center -space-x-2 shrink-0">
                            {entry.profiles.map((profile) => (
                              <Link key={profile.uid} href={{ pathname: "/", query: { profile: profile.uid } }} title={profile.name || t("profile")} className="hover:scale-105 transition-transform">
                                <PartnerAvatar profile={profile} sizeCls="h-9 w-9" />
                              </Link>
                            ))}
                          </div>
                        ) : (
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-100 text-violet-700">
                            <UserRound size={15} />
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          {entry.profiles?.length ? (
                            <div className="flex flex-wrap items-center gap-1 text-sm font-bold text-slate-900">
                              {entry.profiles.map((profile, idx) => (
                                <span key={profile.uid} className="inline-flex items-center gap-1">
                                  <Link href={{ pathname: "/", query: { profile: profile.uid } }} className="hover:text-violet-700 hover:underline">
                                    {profile.name || t("profile")}
                                  </Link>
                                  {profile.verified && <ShieldCheck size={12} className="text-sky-600" />}
                                  {idx === 0 && entry.profiles.length > 1 && <span className="text-rose-500 text-xs">&amp;</span>}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <p className="text-sm font-bold text-slate-900">{entry.own ? `${t("you")} · ${entry.alias}` : t("alias", { code: entry.alias })}</p>
                          )}
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                            {entry.tier && <span className="font-semibold text-violet-800">{entry.tier}</span>}
                            {typeof entry.daysTogether === "number" && entry.daysTogether > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-rose-700 font-semibold">
                                <Flame size={10} /> {entry.daysTogether}d
                              </span>
                            )}
                            {typeof entry.loyaltyIndex === "number" && (
                              <span>{entry.loyaltyIndex}%</span>
                            )}
                            {entry.countries?.length > 0 && <span>{entry.countries.join(" · ")}</span>}
                          </div>
                        </div>

                        <strong className="shrink-0 rounded-xl bg-gradient-to-r from-violet-100 to-fuchsia-100 px-2.5 py-1 text-xs font-extrabold tabular-nums text-violet-950">
                          {entry.score} pts
                        </strong>
                      </div>
                    );
                  })}
                </section>
              )}

              {ranking.total > 25 && (
                <div className="flex items-center justify-between pt-1">
                  <button type="button" disabled={page <= 1} aria-label={t("previous")} onClick={() => { setRanking(null); setPage(page - 1); }} className="rounded-xl border bg-white p-2 disabled:opacity-40"><ChevronLeft size={18} /></button>
                  <span className="text-sm font-bold">{page} / {Math.ceil(ranking.total / 25)}</span>
                  <button type="button" disabled={page * 25 >= ranking.total} aria-label={t("next")} onClick={() => { setRanking(null); setPage(page + 1); }} className="rounded-xl border bg-white p-2 disabled:opacity-40"><ChevronRight size={18} /></button>
                </div>
              )}
            </div>
          )}
        </>}
      </div>
    </main>
  );
}
