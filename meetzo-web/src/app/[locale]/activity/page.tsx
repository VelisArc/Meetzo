"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { getProfile, getWhoLikedMe, getSentLikes, recordSwipe, getMatches, getProfileViews, clearProfileViews, getCompliments, type ComplimentRecord } from "@/lib/database";
import { useAppStore } from "@/lib/store";
import { isPremiumActive } from "@/lib/plans";
import ProfileDetailSheet from "@/components/ProfileDetailSheet";
import ProfileImage from "@/components/ProfileImage";
import { formatProfileLocation } from "@/lib/profileLocation";
import { Loading } from "@/components/Loading";
import { Eye, Heart, Star, MapPin, CheckCircle, Crown, Clock, Trash2, Loader2, MessageSquareHeart, Lock, X, Flame, Send, Bookmark } from "lucide-react";
import type { UserProfile, Like } from "@/types";

type ActivityTab = "likes" | "super_likes" | "sent" | "views" | "compliments";

interface ViewRecord {
  uid: string;
  profile: UserProfile | null;
  viewedAt: string;
}

export default function ActivityPage() {
  const router = useRouter();
  const t = useTranslations("activity");
  const tc = useTranslations("common");
  const tchat = useTranslations("chat");
  const { user, loading: authLoading } = useAuth();
  const { profile: myProfile, setMatches, matches: storeMatches, updateProfile: updateStoreProfile } = useAppStore();
  const [activeTab, setActiveTab] = useState<ActivityTab>("likes");
  const [timeFilter, setTimeFilter] = useState<"all" | "today" | "week">("all");
  const [views, setViews] = useState<ViewRecord[]>([]);
  const [likes, setLikes] = useState<Like[]>([]);
  const [superLikes, setSuperLikes] = useState<Like[]>([]);
  const [sentLikes, setSentLikes] = useState<Like[]>([]);
  const [compliments, setCompliments] = useState<ComplimentRecord[]>([]);
  const [complimentProfiles, setComplimentProfiles] = useState<Map<string, UserProfile>>(new Map());
  const [likeProfiles, setLikeProfiles] = useState<Map<string, UserProfile>>(new Map());
  const [loading, setLoading] = useState(true);
  const [selectedProfile, setSelectedProfile] = useState<UserProfile | null>(null);
  const [now, setNow] = useState(0);
  const [acceptingUid, setAcceptingUid] = useState<string | null>(null);
  const [likedUids, setLikedUids] = useState<Set<string>>(new Set());
  const [matchedProfile, setMatchedProfile] = useState<UserProfile | null>(null);
  const [matchAnimation, setMatchAnimation] = useState(false);
  const [filterVerifiedOnly, setFilterVerifiedOnly] = useState(false);
  const [clearConfirming, setClearConfirming] = useState(false);
  const [clearingViews, setClearingViews] = useState(false);
  const [clearMsg, setClearMsg] = useState<string | null>(null);
  const [viewOnlyProfile, setViewOnlyProfile] = useState(false);
  const [limitOpen, setLimitOpen] = useState(false);

  const isFreeUser = !isPremiumActive(myProfile);

  const monthlyMatchesUsed = useMemo(() => {
    const nowDate = new Date();
    return storeMatches.filter((m) => {
      if (!m.createdAt) return false;
      const d = new Date(m.createdAt);
      return d.getFullYear() === nowDate.getFullYear() && d.getMonth() === nowDate.getMonth();
    }).length;
  }, [storeMatches]);

  const freeMatchesLeft = Math.max(0, 3 - monthlyMatchesUsed);
  const likesLocked = isFreeUser && freeMatchesLeft === 0;

  // /api/likes?type=sent returns every outbound like, including the ones that
  // already became a match. Those are not pending, so the tab would promise a
  // reply that has already happened — the pair lives in Matches instead.
  const matchedUids = useMemo(
    () => new Set(storeMatches.flatMap((m) => m.users || [])),
    [storeMatches],
  );

  const handleClearViews = async () => {
    if (!clearConfirming) {
      setClearConfirming(true);
      setTimeout(() => setClearConfirming(false), 4000);
      return;
    }
    setClearingViews(true);
    setClearMsg(null);
    await clearProfileViews();
    setViews([]);
    setClearMsg(t("clearDone") || "History cleared");
    setClearingViews(false);
    setClearConfirming(false);
  };

  useEffect(() => {
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!authLoading && !user) router.push("/auth");
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!user) return;
    const loadActivity = async () => {
      setLoading(true);
      try {
        const [allLikesRaw, sentRaw, viewRows, complimentRows] = await Promise.all([
          getWhoLikedMe(),
          getSentLikes(),
          getProfileViews(),
          getCompliments(),
        ]);

        const allLikes = allLikesRaw.filter((like, i: number, arr) => arr.findIndex((l) => l.fromUid === like.fromUid) === i);
        // One card per person, newest first — a repeat like of the same profile
        // would otherwise duplicate the tile.
        const sent = sentRaw.filter((like, i: number, arr) => arr.findIndex((l) => l.toUid === like.toUid) === i);

        const neededUids = new Set<string>();
        allLikes.forEach((l) => neededUids.add(l.fromUid));
        sent.forEach((l) => neededUids.add(l.toUid));
        viewRows.forEach((v) => { if (v.viewerUid && user && v.viewerUid !== user.uid) neededUids.add(v.viewerUid); });
        complimentRows.forEach((c) => neededUids.add(c.fromUid));
        complimentRows.forEach((c) => neededUids.add(c.toUid));

        const profilesArray = await Promise.all(Array.from(neededUids).map(async (uid) => {
          const p = await getProfile(uid, true);
          return [uid, p] as const;
        }));

        const profilesMap = new Map<string, UserProfile>();
        for (const [uid, p] of profilesArray) {
          if (p) profilesMap.set(uid, p);
        }

        const validLikes = allLikes.filter((l) => profilesMap.has(l.fromUid));
        setLikes(validLikes.filter((l) => !l.isSuperLike));
        setSuperLikes(validLikes.filter((l) => l.isSuperLike));
        setSentLikes(sent.filter((l) => profilesMap.has(l.toUid)));

        const viewRecords: ViewRecord[] = [];
        for (const view of viewRows) {
          if (!view.viewerUid || (user && view.viewerUid === user.uid)) continue;
          const p = profilesMap.get(view.viewerUid);
          if (p) viewRecords.push({ uid: view.viewerUid, profile: p, viewedAt: view.viewedAt });
        }
        setLikeProfiles(profilesMap);
        setViews(viewRecords);

        setCompliments(complimentRows);
        setComplimentProfiles(profilesMap);
      } catch {
        setViews([]);
      }
      setLoading(false);
    };
    void loadActivity();
  }, [user]);

  const handleAccept = useCallback(async (profile: UserProfile) => {
    if (!user || acceptingUid || likedUids.has(profile.uid)) return;
    setAcceptingUid(profile.uid);
    try {
      const result = await recordSwipe(profile.uid, "like");

      // The API owns the balance: every recorded like costs one, not only the
      // ones that happen to match, so take the number it returns.
      if (typeof result.likesRemaining === "number") {
        updateStoreProfile({ likesRemaining: result.likesRemaining });
      }

      if (!result.success) {
        // Nothing was recorded, so the card stays in the queue and the user is
        // told why (usually an exhausted daily-like balance).
        setClearMsg(result.error || tc("error"));
        setTimeout(() => setClearMsg(null), 3500);
        setAcceptingUid(null);
        return;
      }

      // An answered like leaves the action queue either way. Matching used to
      // `return` before this cleanup, so the card stayed on screen with its
      // Pass/Match buttons — and came straight back on reload.
      setLikedUids((prev) => new Set(prev).add(profile.uid));
      setLikes((prev) => prev.filter((l) => l.fromUid !== profile.uid));
      setSuperLikes((prev) => prev.filter((l) => l.fromUid !== profile.uid));

      if (result.match) {
        setMatchedProfile(profile);
        setMatchAnimation(true);
        try {
          const updated = await getMatches();
          setMatches(updated);
        } catch {
          // The match modal is already open; the socket syncs the list next.
        }
      }
      setAcceptingUid(null);
    } catch (err) {
      console.error("Accept like failed:", err);
      setClearMsg(tc("error"));
      setTimeout(() => setClearMsg(null), 3500);
      setAcceptingUid(null);
    }
  }, [user, acceptingUid, likedUids, updateStoreProfile, setMatches, setLikedUids, setLikes, setSuperLikes, setMatchedProfile, setMatchAnimation, setAcceptingUid, setClearMsg, tc]);

  const handlePass = useCallback(async (profile: UserProfile) => {
    if (!user) return;
    try {
      await recordSwipe(profile.uid, "pass");
      setLikes((prev) => prev.filter((l) => l.fromUid !== profile.uid));
      setSuperLikes((prev) => prev.filter((l) => l.fromUid !== profile.uid));
      setSelectedProfile(null);
    } catch {
      // ignore
    }
  }, [user]);

  const filterByTime = useCallback((timestamp: string) => {
    if (timeFilter === "all") return true;
    const diff = now - new Date(timestamp).getTime();
    if (timeFilter === "today") return diff < 24 * 60 * 60 * 1000;
    if (timeFilter === "week") return diff < 7 * 24 * 60 * 60 * 1000;
    return true;
  }, [timeFilter, now]);

  const currentItems = useMemo(() => {
    let items: (ViewRecord | Like | ComplimentRecord)[] = [];
    if (activeTab === "views") {
      items = views.filter((v) => filterByTime(v.viewedAt));
      if (filterVerifiedOnly) items = (items as ViewRecord[]).filter((v) => v.profile?.verified === "verified");
    } else if (activeTab === "likes") {
      items = likes.filter((l) => filterByTime(l.createdAt));
      if (filterVerifiedOnly) items = (items as Like[]).filter((l) => likeProfiles.get(l.fromUid)?.verified === "verified");
    } else if (activeTab === "sent") {
      items = sentLikes.filter((l) => !matchedUids.has(l.toUid) && filterByTime(l.createdAt));
      if (filterVerifiedOnly) items = (items as Like[]).filter((l) => likeProfiles.get(l.toUid)?.verified === "verified");
    } else if (activeTab === "super_likes") {
      items = superLikes.filter((l) => filterByTime(l.createdAt));
      if (filterVerifiedOnly) items = (items as Like[]).filter((l) => likeProfiles.get(l.fromUid)?.verified === "verified");
    } else if (activeTab === "compliments") {
      items = compliments.filter((c) => filterByTime(c.createdAt));
      if (filterVerifiedOnly && user) items = (items as ComplimentRecord[]).filter((c) => complimentProfiles.get(c.fromUid === user.uid ? c.toUid : c.fromUid)?.verified === "verified");
    }
    return items;
  }, [activeTab, views, likes, superLikes, sentLikes, compliments, filterByTime, filterVerifiedOnly, likeProfiles, complimentProfiles, matchedUids, user]);

  const tabs: { id: ActivityTab; label: string; count: number; icon: typeof Heart; color: string; badgeBg: string }[] = [
    { id: "likes", label: t("likes") || "Likes You", count: likes.length, icon: Heart, color: "text-rose-500", badgeBg: "bg-rose-500" },
    { id: "super_likes", label: t("superLikes") || "Super Likes", count: superLikes.length, icon: Star, color: "text-amber-500", badgeBg: "bg-amber-500" },
    { id: "sent", label: t("sentLikes") || "You Liked", count: sentLikes.filter((l) => !matchedUids.has(l.toUid)).length, icon: Send, color: "text-emerald-500", badgeBg: "bg-emerald-500" },
    { id: "views", label: t("views") || "Views", count: views.length, icon: Eye, color: "text-blue-500", badgeBg: "bg-blue-500" },
    { id: "compliments", label: t("compliments") || "Compliments", count: compliments.length, icon: MessageSquareHeart, color: "text-purple-500", badgeBg: "bg-purple-500" },
  ];

  const getTimeAgo = (dateStr: string) => {
    const diff = now - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return tc("justNow");
    if (mins < 60) return tc("minAgo", { mins: String(Math.max(1, mins)) }) || `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return tc("hourAgo", { hours: String(hours) }) || `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return tc("dayAgo", { days: String(days) }) || `${days}d ago`;
  };

  if (authLoading) {
    return (
      <div className="flex h-[calc(100vh-8rem)] items-center justify-center">
        <Loading />
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto pb-16 lg:pb-0 bg-surface">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4">
        {/* Header Bar */}
        <div className="flex items-center justify-between gap-4 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-primary">
                {t("title") || "Activity"}
              </h1>
            </div>
            <p className="text-xs text-primary-muted mt-0.5">
              {t("subtitle") || "See who liked you, viewed your profile, and sent compliments."}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Link href="/saved" aria-label={t("savedProfiles")} title={t("savedProfiles")} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-primary/10 bg-white px-3 text-xs font-bold text-primary-muted transition hover:border-amber-300 hover:text-amber-700">
              <Bookmark size={14} />
              <span className="hidden sm:inline">{t("savedProfiles")}</span>
            </Link>
            <button
              onClick={() => setFilterVerifiedOnly((v) => !v)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition-all ${
                filterVerifiedOnly
                  ? "bg-blue-50 border-blue-200 text-blue-600 shadow-xs"
                  : "bg-white border-primary/10 text-primary-muted hover:border-primary/20"
              }`}
            >
              <CheckCircle size={13} className={filterVerifiedOnly ? "text-blue-500" : "text-gray-400"} />
              <span>{t("verifiedOnly")}</span>
            </button>
          </div>
        </div>

        {/* 5 Activity Tabs — Segmented Control */}
        <div className="grid grid-cols-5 gap-1 sm:gap-2 p-1.5 bg-black/[0.03] rounded-2xl mb-4 border border-black/5">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`relative py-2.5 px-2 rounded-xl transition-all duration-200 flex flex-col items-center justify-center gap-1 text-center ${
                  isActive
                    ? "bg-white text-primary shadow-xs font-extrabold"
                    : "text-primary-muted hover:text-primary hover:bg-white/50 font-semibold"
                }`}
              >
                <div className="flex items-center justify-center gap-1.5">
                  <Icon size={16} className={isActive ? tab.color : "text-primary-muted"} fill={isActive && (tab.id === "likes" || tab.id === "super_likes") ? "currentColor" : "none"} />
                  <span className="text-sm font-black leading-none">{tab.count}</span>
                </div>
                <span className="text-[9px] sm:text-[10px] uppercase tracking-wider truncate max-w-full">
                  {tab.label}
                </span>
                {isActive && (
                  <span className={`absolute bottom-1 w-6 h-[2.5px] rounded-full ${tab.badgeBg}`} />
                )}
              </button>
            );
          })}
        </div>

        {/* Time Filters & Clear History Bar */}
        <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
          <div className="flex items-center gap-1 p-1 bg-black/[0.03] rounded-xl border border-black/5">
            <button
              onClick={() => setTimeFilter("all")}
              className={`px-3 py-1 text-xs font-bold rounded-lg transition-all ${
                timeFilter === "all" ? "bg-white text-primary shadow-xs" : "text-primary-muted hover:text-primary"
              }`}
            >
              {t("allTime")}
            </button>
            <button
              onClick={() => setTimeFilter("today")}
              className={`px-3 py-1 text-xs font-bold rounded-lg transition-all ${
                timeFilter === "today" ? "bg-white text-primary shadow-xs" : "text-primary-muted hover:text-primary"
              }`}
            >
              {t("today")}
            </button>
            <button
              onClick={() => setTimeFilter("week")}
              className={`px-3 py-1 text-xs font-bold rounded-lg transition-all ${
                timeFilter === "week" ? "bg-white text-primary shadow-xs" : "text-primary-muted hover:text-primary"
              }`}
            >
              {t("thisWeek")}
            </button>
          </div>

          {activeTab === "views" && views.length > 0 && (
            <button
              onClick={() => void handleClearViews()}
              disabled={clearingViews}
              className={`flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-xl transition-all disabled:opacity-50 ${
                clearConfirming ? "bg-rose-500 text-white font-bold" : "text-rose-500 hover:bg-rose-50"
              }`}
            >
              {clearingViews ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
              <span>{clearingViews ? t("clearing") : clearConfirming ? t("confirmClear") : t("clearHistory")}</span>
            </button>
          )}
          {clearMsg && <p className="w-full text-right text-[11px] font-medium text-emerald-600">{clearMsg}</p>}
        </div>

        {/* Paywall Banner for Free Users on Likes */}
        {isFreeUser && (activeTab === "likes" || activeTab === "super_likes") && (likes.length > 0 || superLikes.length > 0) && (
          <div className="mb-5 p-4 rounded-2xl bg-gradient-to-r from-amber-500/15 via-amber-500/5 to-primary/5 border border-amber-500/20 flex items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-amber-400 to-amber-600 flex items-center justify-center text-white shadow-md shadow-amber-500/20 shrink-0">
                <Crown size={20} />
              </div>
              <div className="min-w-0">
                <h4 className="text-xs font-bold text-primary">{t("unlockWhoLikedYou")}</h4>
                <p className="text-[11px] text-primary-muted mt-0.5 truncate">{t("unlockDesc")}</p>
              </div>
            </div>
            <button
              onClick={() => router.push("/premium")}
              className="px-4 py-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow-xs transition-all shrink-0 active:scale-95"
            >
              {t("upgrade")}
            </button>
          </div>
        )}

        {/* Content Section */}
        {loading ? (
          <div className="flex justify-center py-20">
            <Loading />
          </div>
        ) : currentItems.length === 0 ? (
          /* Empty State */
          <div className="flex flex-col items-center justify-center py-20 text-center px-4">
            <div className="mb-4 h-18 w-18 flex items-center justify-center bg-gradient-to-tr from-rose-500/10 via-primary/10 to-amber-500/10 rounded-full shadow-inner">
              {activeTab === "views" && <Eye size={32} className="text-primary" />}
              {activeTab === "likes" && <Heart size={32} className="text-rose-500" fill="currentColor" />}
              {activeTab === "super_likes" && <Star size={32} className="text-amber-500" fill="currentColor" />}
              {activeTab === "sent" && <Send size={32} className="text-emerald-500" />}
              {activeTab === "compliments" && <MessageSquareHeart size={32} className="text-purple-500" />}
            </div>
            <h3 className="text-lg font-bold text-primary mb-1">
              {activeTab === "views" ? t("noViews") || "No profile views yet" : activeTab === "likes" ? t("noLikes") || "No likes yet" : activeTab === "super_likes" ? t("noSuperLikes") || "No super likes yet" : activeTab === "sent" ? t("noSentLikes") || "No pending likes" : t("noCompliments") || "No compliments yet"}
            </h3>
            <p className="text-xs text-primary-muted max-w-xs mb-6 leading-relaxed">
              {activeTab === "views" && (t("noViewsDesc") || "Keep swiping and updating your profile to attract visitors!")}
              {activeTab === "likes" && (t("noLikesDesc") || "People who like your profile will show up here.")}
              {activeTab === "super_likes" && (t("noSuperLikesDesc") || "Standout users who send you a Super Like appear here.")}
              {activeTab === "sent" && (t("noSentLikesDesc") || "Likes you send that have not been answered yet appear here.")}
              {activeTab === "compliments" && (t("noComplimentsDesc") || "Compliments sent on your photos will appear right here.")}
            </p>
            <button
              onClick={() => router.push("/")}
              className="px-6 py-2.5 text-xs font-bold text-white uppercase tracking-wider bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 transition-all rounded-xl shadow-md active:scale-95 flex items-center gap-2"
            >
              <Flame size={14} />
              <span>{t("startSwiping")}</span>
            </button>
          </div>
        ) : (
          /* Modern 2-Column (Mobile) / 3-4 Column (Desktop) Portrait Card Grid */
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
            {activeTab === "views" ? (
              /* Views Cards */
              (currentItems as ViewRecord[]).map((view) => {
                const p = view.profile;
                if (!p) return null;
                const locationLabel = formatProfileLocation(p);
                return (
                  <div
                    key={`${view.uid}-${view.viewedAt}`}
                    onClick={() => { setViewOnlyProfile(false); setSelectedProfile(p); }}
                    className="group relative aspect-[3/4] rounded-2xl sm:rounded-3xl overflow-hidden bg-zinc-900 shadow-md hover:shadow-xl border border-black/5 cursor-pointer transition-all duration-300 hover:-translate-y-1"
                  >
                    {/* Background Photo */}
                    {p.photos[0] ? (
                      <ProfileImage
                        src={p.photos[0]}
                        alt={p.fullName}
                        fill
                        sizes="(max-width: 640px) 50vw, 260px"
                        className="object-cover object-center group-hover:scale-105 transition-transform duration-500"
                        fallbackText={p.fullName}
                        fallbackClassName="w-full h-full bg-gradient-to-br from-zinc-800 to-zinc-900 flex items-center justify-center text-4xl font-bold text-white/30"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-zinc-800 to-zinc-900 flex items-center justify-center text-4xl font-bold text-white/30">
                        {p.fullName[0]}
                      </div>
                    )}

                    {/* Gradient Overlay */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 via-40% to-transparent pointer-events-none" />

                    {/* Top Badges */}
                    <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-1 pointer-events-none">
                      <span className="px-2 py-0.5 text-[10px] font-bold bg-black/50 backdrop-blur-md text-white/90 rounded-full flex items-center gap-1 border border-white/10">
                        <Clock size={10} /> {getTimeAgo(view.viewedAt)}
                      </span>
                      {p.verified === "verified" && (
                        <div className="w-5 h-5 flex items-center justify-center bg-blue-500 rounded-full shadow-md">
                          <CheckCircle size={10} className="text-white" strokeWidth={3} />
                        </div>
                      )}
                    </div>

                    {/* Bottom Info */}
                    <div className="absolute bottom-0 inset-x-0 p-3 text-white">
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <h3 className="text-sm sm:text-base font-extrabold truncate text-white leading-tight">
                          {p.fullName}{p.age ? `, ${p.age}` : ""}
                        </h3>
                        {p.planTier !== "free" && (
                          <Crown size={12} className="text-amber-400 shrink-0" />
                        )}
                      </div>
                      {locationLabel && (
                        <p className="text-[10px] sm:text-[11px] text-white/80 truncate flex items-center gap-1">
                          <MapPin size={10} className="text-rose-400 shrink-0" /> {locationLabel}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })
            ) : activeTab === "compliments" ? (
              /* Compliments Cards */
              (currentItems as ComplimentRecord[]).map((c) => {
                const otherUid = c.sent || (user && c.fromUid === user.uid) ? c.toUid : c.fromUid;
                const p = complimentProfiles.get(otherUid);
                const locationLabel = p ? formatProfileLocation(p) : "";
                return (
                  <div
                    key={c.id}
                    onClick={() => { if (p) { setViewOnlyProfile(true); setSelectedProfile(p); } }}
                    className="group relative aspect-[3/4] rounded-2xl sm:rounded-3xl overflow-hidden bg-zinc-900 shadow-md hover:shadow-xl border border-purple-500/20 cursor-pointer transition-all duration-300 hover:-translate-y-1"
                  >
                    {/* Background Photo */}
                    {p?.photos[0] ? (
                      <ProfileImage
                        src={p.photos[0]}
                        alt={p.fullName}
                        fill
                        sizes="(max-width: 640px) 50vw, 260px"
                        className="object-cover object-center group-hover:scale-105 transition-transform duration-500"
                        fallbackText={p.fullName}
                        fallbackClassName="w-full h-full bg-gradient-to-br from-purple-900/40 to-zinc-900 flex items-center justify-center text-4xl font-bold text-white/30"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-purple-900/40 to-zinc-900 flex items-center justify-center text-4xl font-bold text-white/30">
                        {p?.fullName?.[0] || "?"}
                      </div>
                    )}

                    {/* Gradient Overlay */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/40 via-45% to-transparent pointer-events-none" />

                    {/* Top Status */}
                    <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-1 pointer-events-none">
                      <span className={`px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider rounded-full backdrop-blur-md shadow-xs ${c.fromUid === user.uid ? "bg-purple-600 text-white" : "bg-emerald-600 text-white"}`}>
                        {c.fromUid === user.uid ? t("youSent") || "Sent" : t("sentYou") || "Received"}
                      </span>
                      <span className="text-[10px] text-white/80 bg-black/40 backdrop-blur-md px-2 py-0.5 rounded-full border border-white/10">
                        {getTimeAgo(c.createdAt)}
                      </span>
                    </div>

                    {/* Mid-Area Pinned Compliment Speech Bubble */}
                    <div className="absolute top-1/2 -translate-y-1/2 inset-x-2.5">
                      <div className="bg-white/95 backdrop-blur-md text-zinc-900 p-2.5 rounded-xl shadow-lg border border-purple-200/50">
                        <div className="flex items-center gap-1 text-[10px] font-bold text-purple-600 mb-1">
                          <MessageSquareHeart size={12} /> Compliment
                        </div>
                        <p className="text-xs font-semibold italic text-gray-800 line-clamp-3 leading-snug">
                          &ldquo;{c.message || c.text}&rdquo;
                        </p>
                      </div>
                    </div>

                    {/* Bottom User Info */}
                    <div className="absolute bottom-0 inset-x-0 p-3 text-white">
                      <h3 className="text-sm font-extrabold truncate text-white leading-tight">
                        {p?.fullName || tc("unknown")}{p?.age ? `, ${p.age}` : ""}
                      </h3>
                      {locationLabel && (
                        <p className="text-[10px] text-white/80 truncate flex items-center gap-1 mt-0.5">
                          <MapPin size={10} className="text-rose-400" /> {locationLabel}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })
            ) : activeTab === "sent" ? (
              /* You-liked cards — your own outbound likes, still unanswered.
                 No Pass/Match buttons: you already answered this one, so the
                 card is view-only and never paywalled (it is your own action). */
              (currentItems as Like[]).map((like) => {
                const partner = likeProfiles.get(like.toUid);
                return (
                  <div
                    key={like.id}
                    onClick={() => { if (partner) { setViewOnlyProfile(true); setSelectedProfile(partner); } }}
                    className={`group relative aspect-[3/4] rounded-2xl sm:rounded-3xl overflow-hidden bg-zinc-900 shadow-md hover:shadow-xl transition-all duration-300 hover:-translate-y-1 cursor-pointer border ${
                      like.isSuperLike ? "border-2 border-amber-400/80 shadow-amber-500/20" : "border-emerald-500/20"
                    }`}
                  >
                    {partner?.photos[0] ? (
                      <ProfileImage
                        src={partner.photos[0]}
                        alt={partner.fullName}
                        fill
                        sizes="(max-width: 640px) 50vw, 260px"
                        className="object-cover object-center group-hover:scale-105 transition-transform duration-500"
                        fallbackText={partner.fullName}
                        fallbackClassName="w-full h-full bg-gradient-to-br from-emerald-900/40 to-zinc-900 flex items-center justify-center text-4xl font-bold text-white/30"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-emerald-900/40 to-zinc-900 flex items-center justify-center text-4xl font-bold text-white/30">
                        {partner?.fullName?.[0] || "?"}
                      </div>
                    )}

                    <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/40 via-45% to-transparent pointer-events-none" />

                    <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-1 pointer-events-none z-10">
                      <span className="px-2 py-0.5 text-[10px] font-bold bg-black/50 backdrop-blur-md text-white/90 rounded-full flex items-center gap-1 border border-white/10">
                        <Clock size={10} /> {getTimeAgo(like.createdAt)}
                      </span>
                      {like.isSuperLike ? (
                        <div className="w-6 h-6 flex items-center justify-center bg-amber-500 rounded-full shadow-md text-white">
                          <Star size={12} fill="currentColor" />
                        </div>
                      ) : (
                        <div className="w-6 h-6 flex items-center justify-center bg-emerald-500 rounded-full shadow-md text-white">
                          <Send size={11} />
                        </div>
                      )}
                    </div>

                    <div className="absolute bottom-0 inset-x-0 p-3 text-white z-10">
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <h3 className="text-sm sm:text-base font-extrabold truncate text-white leading-tight">
                          {partner?.fullName || tc("unknown")}{partner?.age ? `, ${partner.age}` : ""}
                        </h3>
                        {partner?.verified === "verified" && (
                          <CheckCircle size={12} className="text-blue-400 shrink-0" />
                        )}
                      </div>
                      {partner?.location && (
                        <p className="text-[10px] text-white/80 truncate flex items-center gap-1">
                          <MapPin size={10} className="text-rose-400 shrink-0" /> {partner.location}
                        </p>
                      )}
                      <p className="text-[9px] uppercase tracking-widest text-emerald-300/90 mt-1">
                        {t("waitingForReply") || "Waiting for a reply"}
                      </p>
                    </div>
                  </div>
                );
              })
            ) : (
              /* Likes & Super Likes Cards — through currentItems so the
                 time filter and the verified toggle actually apply. */
              (currentItems as Like[]).map((like) => {
                const partner = likeProfiles.get(like.fromUid);
                const isSuper = activeTab === "super_likes";
                return (
                  <div
                    key={like.id}
                    className={`group relative aspect-[3/4] rounded-2xl sm:rounded-3xl overflow-hidden bg-zinc-900 shadow-md hover:shadow-xl transition-all duration-300 hover:-translate-y-1 ${
                      isSuper ? "border-2 border-amber-400/80 shadow-amber-500/20" : "border border-black/5"
                    }`}
                  >
                    {/* Photo with blur if paywalled */}
                    {partner?.photos[0] ? (
                      <ProfileImage
                        src={partner.photos[0]}
                        alt={partner.fullName}
                        fill
                        sizes="(max-width: 640px) 50vw, 260px"
                        className={`object-cover object-center group-hover:scale-105 transition-all duration-500 ${
                          likesLocked ? "blur-xl scale-125 brightness-90" : ""
                        }`}
                        fallbackText={partner.fullName}
                        fallbackClassName="w-full h-full bg-gradient-to-br from-zinc-800 to-zinc-900 flex items-center justify-center text-4xl font-bold text-white/30"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-zinc-800 to-zinc-900 flex items-center justify-center text-4xl font-bold text-white/30">
                        ?
                      </div>
                    )}

                    {/* Gradient Overlay */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/40 via-45% to-transparent pointer-events-none" />

                    {/* Top Badges */}
                    <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-1 pointer-events-none z-10">
                      <span className="px-2 py-0.5 text-[10px] font-bold bg-black/50 backdrop-blur-md text-white/90 rounded-full flex items-center gap-1 border border-white/10">
                        <Clock size={10} /> {getTimeAgo(like.createdAt)}
                      </span>
                      {isSuper ? (
                        <div className="w-6 h-6 flex items-center justify-center bg-amber-500 rounded-full shadow-md text-white">
                          <Star size={12} fill="currentColor" />
                        </div>
                      ) : (
                        <div className="w-6 h-6 flex items-center justify-center bg-rose-500 rounded-full shadow-md text-white">
                          <Heart size={12} fill="currentColor" />
                        </div>
                      )}
                    </div>

                    {/* Locked State: Frosted Gold Overlay */}
                    {likesLocked ? (
                      <div
                        onClick={() => router.push("/premium")}
                        className="absolute inset-0 z-20 flex flex-col items-center justify-center p-4 text-center cursor-pointer bg-black/30 backdrop-blur-xs"
                      >
                        <div className="w-12 h-12 rounded-full bg-gradient-to-tr from-amber-400 to-amber-600 flex items-center justify-center text-white shadow-lg shadow-amber-500/30 mb-2">
                          <Lock size={20} />
                        </div>
                        <h4 className="text-xs font-black text-white uppercase tracking-wider mb-1">
                          {t("someoneLikedYou") || "Someone Liked You"}
                        </h4>
                        <p className="text-[10px] text-amber-300 font-bold underline">
                          {t("tapToUnlock") || "Tap to Unlock"}
                        </p>
                      </div>
                    ) : (
                      /* Unlocked Info & Floating Action Buttons */
                      <div className="absolute bottom-0 inset-x-0 p-3 text-white z-10">
                        <div
                          onClick={() => { if (partner) { setViewOnlyProfile(false); setSelectedProfile(partner); } }}
                          className="cursor-pointer mb-2.5"
                        >
                          <div className="flex items-center gap-1.5 mb-0.5">
                            <h3 className="text-sm sm:text-base font-extrabold truncate text-white leading-tight">
                              {partner?.fullName || tc("unknown")}{partner?.age ? `, ${partner.age}` : ""}
                            </h3>
                            {partner?.verified === "verified" && (
                              <CheckCircle size={12} className="text-blue-400 shrink-0" />
                            )}
                          </div>
                          {partner?.location && (
                            <p className="text-[10px] text-white/80 truncate flex items-center gap-1">
                              <MapPin size={10} className="text-rose-400 shrink-0" /> {partner.location}
                            </p>
                          )}
                        </div>

                        {/* Floating Action Buttons on the card */}
                        {partner && (
                          <div className="flex items-center gap-2">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                void handlePass(partner);
                              }}
                              className="flex-1 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 backdrop-blur-md text-white font-bold text-xs border border-white/15 transition-all active:scale-95 flex items-center justify-center gap-1"
                              title="Pass"
                            >
                              <X size={14} strokeWidth={2.5} />
                              <span>Pass</span>
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleAccept(partner);
                              }}
                              disabled={acceptingUid === partner.uid}
                              className="flex-1 py-1.5 rounded-xl bg-gradient-to-tr from-emerald-500 to-teal-400 hover:from-emerald-600 hover:to-teal-500 text-white font-bold text-xs shadow-md shadow-emerald-500/25 transition-all active:scale-95 flex items-center justify-center gap-1 disabled:opacity-50"
                              title="Match"
                            >
                              <Heart size={13} fill="currentColor" />
                              <span>{acceptingUid === partner.uid ? "…" : "Match"}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Free match limit modal */}
        {limitOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={() => setLimitOpen(false)}>
            <div className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl text-center animate-in fade-in zoom-in-95 duration-200" onClick={(e) => e.stopPropagation()}>
              <div className="w-14 h-14 mx-auto rounded-full bg-amber-50 text-amber-500 flex items-center justify-center mb-3">
                <Crown size={24} />
              </div>
              <h3 className="text-base font-bold text-gray-900 mb-1.5">{t("freeMatchesLimit")}</h3>
              <p className="text-xs text-gray-500 mb-6 leading-relaxed">
                {t("freeMatchesLimitDesc")}
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => setLimitOpen(false)}
                  className="flex-1 py-2.5 rounded-full text-xs font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors"
                >
                  {t("later")}
                </button>
                <button
                  onClick={() => {
                    setLimitOpen(false);
                    router.push("/premium");
                  }}
                  className="flex-1 py-2.5 rounded-full text-xs font-bold text-white bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 transition-all shadow-sm"
                >
                  {t("upgradeNow")}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Profile Detail Sheet */}
        {selectedProfile && (
          <ProfileDetailSheet
            profile={selectedProfile}
            isOpen={!!selectedProfile}
            onClose={() => setSelectedProfile(null)}
            onLike={viewOnlyProfile ? undefined : () => handleAccept(selectedProfile)}
            onPass={viewOnlyProfile ? undefined : () => handlePass(selectedProfile)}
            currentUid={user.uid}
            matched={storeMatches.some((m) => m.users.includes(selectedProfile.uid))}
            onMessage={
              storeMatches.some((m) => m.users.includes(selectedProfile.uid))
                ? () => {
                    const match = storeMatches.find((m) => m.users.includes(selectedProfile.uid));
                    router.push(`/chat?match=${match ? match.id : ""}`);
                    setSelectedProfile(null);
                  }
                : undefined
            }
          />
        )}

        {/* Match Celebration Animation */}
        {matchAnimation && matchedProfile && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm animate-in fade-in duration-300">
            <div className="text-center bg-white p-8 max-w-sm mx-4 rounded-3xl shadow-2xl animate-in zoom-in-95 duration-200">
              <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center bg-gradient-to-br from-rose-400 to-pink-500 rounded-full shadow-lg shadow-rose-500/30">
                <Heart size={38} className="text-white animate-pulse" fill="currentColor" />
              </div>
              <h2 className="text-2xl font-bold mb-1 text-primary">{t("itsAMatch")}</h2>
              <p className="text-xs text-primary-muted mb-6">{t("youBothLiked", { name: matchedProfile.fullName })}</p>
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setMatchAnimation(false);
                    setMatchedProfile(null);
                  }}
                  className="flex-1 py-2.5 rounded-full text-xs font-bold text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors"
                >
                  {t("keepBrowsing")}
                </button>
                <button
                  onClick={() => {
                    setMatchAnimation(false);
                    // Open the freshly created conversation, not an empty chat.
                    const matchId = user
                      ? [user.uid, matchedProfile.uid].sort().join("_")
                      : "";
                    router.push(matchId ? `/chat?match=${encodeURIComponent(matchId)}` : "/chat");
                  }}
                  className="flex-1 py-2.5 rounded-full text-xs font-bold text-white bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 transition-colors shadow-md"
                >
                  {tchat("sendMessage")}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
