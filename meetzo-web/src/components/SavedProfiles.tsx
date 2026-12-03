"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Bookmark, BookmarkCheck, CheckCircle, Loader2, MapPin, UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { getSavedProfiles, removeSavedProfile, type SavedProfileEntry } from "@/lib/database";
import ProfileDetailSheet from "@/components/ProfileDetailSheet";
import ProfileImage from "@/components/ProfileImage";
import { Loading } from "@/components/Loading";
import { formatProfileLocation } from "@/lib/profileLocation";
import type { UserProfile } from "@/types";

export default function SavedProfiles() {
  const t = useTranslations("activity");
  const tc = useTranslations("common");
  const { user, loading: authLoading } = useAuth();
  const [entries, setEntries] = useState<SavedProfileEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [removingUid, setRemovingUid] = useState("");
  const [selected, setSelected] = useState<UserProfile | null>(null);

  const load = useCallback(async (offset = 0) => {
    if (offset === 0) setLoading(true);
    else setLoadingMore(true);
    setError("");
    try {
      const page = await getSavedProfiles(offset);
      setEntries((current) => offset === 0
        ? page.items
        : [...current, ...page.items.filter((entry) => !current.some((item) => item.profile.uid === entry.profile.uid))]);
      setTotal(page.total);
      setNextOffset(page.nextOffset);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load saved profiles.");
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading || !user) return;
    void load(0);
  }, [authLoading, user, load]);

  useEffect(() => {
    const onSavedChange = (event: Event) => {
      const detail = (event as CustomEvent<{ uid?: string; saved?: boolean }>).detail;
      if (detail?.uid && detail.saved === false) {
        setEntries((current) => current.filter((entry) => entry.profile.uid !== detail.uid));
        setTotal((current) => Math.max(0, current - 1));
        setNextOffset((current) => current === null ? null : Math.max(0, current - 1));
      } else if (detail?.saved === true) {
        void load(0);
      }
    };
    window.addEventListener("meetzo:saved-profiles-changed", onSavedChange);
    return () => window.removeEventListener("meetzo:saved-profiles-changed", onSavedChange);
  }, [load]);

  const remove = async (entry: SavedProfileEntry) => {
    if (removingUid) return;
    setRemovingUid(entry.profile.uid);
    setError("");
    try {
      await removeSavedProfile(entry.profile.uid);
      setEntries((current) => current.filter((item) => item.profile.uid !== entry.profile.uid));
      setTotal((current) => Math.max(0, current - 1));
      setNextOffset((current) => current === null ? null : Math.max(0, current - 1));
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : "Could not remove saved profile.");
    } finally {
      setRemovingUid("");
    }
  };

  if (authLoading) return <div className="flex h-[calc(100vh-8rem)] items-center justify-center"><Loading /></div>;
  if (!user) return null;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-surface pb-16 lg:pb-0">
      <div className="mx-auto max-w-5xl px-4 py-5 sm:px-6">
        <div className="mb-5 flex items-center gap-3">
          <Link href="/activity" aria-label={t("title")} className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-primary/10 bg-white text-primary transition hover:bg-primary/5"><ArrowLeft size={18} /></Link>
          <div className="min-w-0 flex-1">
            <h1 className="flex items-center gap-2 text-2xl font-black tracking-tight text-primary sm:text-3xl"><Bookmark size={21} />{t("savedProfiles")}</h1>
            <p className="mt-1 text-xs text-primary-muted">{t("savedProfilesDesc")}</p>
          </div>
          {!loading && <span className="rounded-full bg-primary/5 px-3 py-1 text-xs font-bold text-primary">{total}</span>}
        </div>

        {error && <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700"><span>{error}</span><button type="button" onClick={() => void load(0)} className="shrink-0 font-bold underline">{tc("retry")}</button></div>}

        {loading ? (
          <div className="flex justify-center py-20"><Loading /></div>
        ) : entries.length === 0 && error ? null : entries.length === 0 ? (
          <div className="mx-auto flex max-w-md flex-col items-center py-20 text-center">
            <div className="grid h-16 w-16 place-items-center rounded-full bg-amber-500/10 text-amber-600"><Bookmark size={27} /></div>
            <h2 className="mt-4 text-lg font-bold text-primary">{t("noSavedProfiles")}</h2>
            <p className="mt-1 text-sm leading-relaxed text-primary-muted">{t("savedProfilesDesc")}</p>
            <Link href="/" className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-bold text-white"><UserRound size={16} />{t("startSwiping")}</Link>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
              {entries.map((entry) => {
                const profile = entry.profile;
                const location = formatProfileLocation(profile);
                return (
                  <article key={profile.uid} className="group relative aspect-[3/4] overflow-hidden rounded-2xl border border-black/5 bg-zinc-900 shadow-md transition hover:-translate-y-1 hover:shadow-xl sm:rounded-3xl">
                    <button type="button" onClick={() => setSelected(profile)} aria-label={t("openSavedProfile", { name: profile.fullName })} className="absolute inset-0 z-0 h-full w-full text-left">
                      {profile.photos[0] ? <ProfileImage src={profile.photos[0]} alt={profile.fullName} fill sizes="(max-width: 640px) 50vw, 260px" className="object-cover object-center transition-transform duration-500 group-hover:scale-105" fallbackText={profile.fullName} /> : <div className="grid h-full place-items-center bg-gradient-to-br from-zinc-800 to-zinc-950 text-5xl font-bold text-white/40">{profile.fullName[0] || "?"}</div>}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />
                      <div className="absolute inset-x-0 bottom-0 p-3 text-white">
                        <div className="flex items-center gap-1.5"><h2 className="truncate text-sm font-extrabold sm:text-base">{profile.fullName}{profile.age ? `, ${profile.age}` : ""}</h2>{profile.verified === "verified" && <CheckCircle size={14} className="shrink-0 text-sky-400" />}</div>
                        {location && <p className="mt-0.5 flex items-center gap-1 truncate text-[10px] text-white/80"><MapPin size={10} className="shrink-0 text-rose-300" />{location}</p>}
                      </div>
                    </button>
                    <button type="button" onClick={() => void remove(entry)} disabled={removingUid === profile.uid} aria-label={t("removeSavedProfile")} title={t("removeSavedProfile")} className="absolute right-2 top-2 z-10 grid h-9 w-9 place-items-center rounded-full border border-white/40 bg-black/45 text-white backdrop-blur transition hover:bg-black/70 disabled:opacity-60">
                      {removingUid === profile.uid ? <Loader2 size={16} className="animate-spin" /> : <BookmarkCheck size={17} />}
                    </button>
                  </article>
                );
              })}
            </div>
            {nextOffset !== null && <div className="mt-6 flex justify-center"><button type="button" disabled={loadingMore} onClick={() => void load(nextOffset)} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-primary/15 bg-white px-5 text-sm font-bold text-primary transition hover:bg-primary/5 disabled:opacity-50">{loadingMore && <Loader2 size={15} className="animate-spin" />}{t("loadMoreSaved")}</button></div>}
          </>
        )}
      </div>
      {selected && <ProfileDetailSheet profile={selected} isOpen onClose={() => setSelected(null)} currentUid={user.uid} />}
    </div>
  );
}
