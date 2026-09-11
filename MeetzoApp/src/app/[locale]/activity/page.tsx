"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { getProfile, getWhoLikedMe, recordSwipe, getMatches, getProfileViews, clearProfileViews, getCompliments, type ComplimentRecord } from "@/lib/database";
import { useAppStore } from "@/lib/store";
import ProfileDetailSheet from "@/components/ProfileDetailSheet";
import ProfileImage from "@/components/ProfileImage";
import { Loading } from "@/components/Loading";
import { Eye, Heart, Star, MapPin, CheckCircle, Crown, Clock, ArrowRight, Trash2, Loader2, MessageSquareHeart } from "lucide-react";
import type { UserProfile, Like } from "@/types";

type ActivityTab = "views" | "likes" | "super_likes" | "compliments";

interface ViewRecord {
  uid: string;
  profile: UserProfile | null;
  viewedAt: string;
}
export default function ActivityPage() {
  const router = useRouter();
  const t = useTranslations("activity");
  const tc = useTranslations("common");
  const td = useTranslations("discover");
  const { user, loading: authLoading } = useAuth();
  const { profile: myProfile, setMatches, matches: storeMatches, updateProfile: updateStoreProfile } = useAppStore();
  const [activeTab, setActiveTab] = useState<ActivityTab>("views");
  const [timeFilter, setTimeFilter] = useState<"all" | "today" | "week">("all");
  const [views, setViews] = useState<ViewRecord[]>([]);
  const [likes, setLikes] = useState<Like[]>([]);
  const [superLikes, setSuperLikes] = useState<Like[]>([]);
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

  const isFreeUser = !myProfile || myProfile.planTier === "free";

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

  const handleClearViews = async () => {
    if (!clearConfirming) {
      setClearConfirming(true);
      setTimeout(() => setClearConfirming(false), 4000);
      return;
    }
    setClearingViews(true);
    setClearMsg(null);
    const ok = await clearProfileViews();
    if (ok) {
      setViews([]);
      setClearMsg(t("clearDone"));
    } else {
      setClearMsg(t("clearFailed"));
    }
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
        const [allLikesRaw, viewRows, complimentRows] = await Promise.all([
          getWhoLikedMe(user.uid),
          getProfileViews(user.uid),
          getCompliments(),
        ]);

        const allLikes = allLikesRaw.filter((like, i, arr) => arr.findIndex((l) => l.fromUid === like.fromUid) === i);

        const neededUids = new Set<string>();
        allLikes.forEach((l) => neededUids.add(l.fromUid));
        viewRows.forEach((v) => { if (v.viewerUid && v.viewerUid !== user.uid) neededUids.add(v.viewerUid); });
        complimentRows.forEach((c) => neededUids.add(c.sent ? c.toUid : c.fromUid));

        const profilesArray = await Promise.all(Array.from(neededUids).map(async (uid) => {
          const p = await getProfile(uid);
          return [uid, p] as const;
        }));

        const profilesMap = new Map<string, UserProfile>();
        for (const [uid, p] of profilesArray) {
          if (p) profilesMap.set(uid, p);
        }

        const validLikes = allLikes.filter((l) => profilesMap.has(l.fromUid));
        setLikes(validLikes.filter((l) => !l.isSuperLike));
        setSuperLikes(validLikes.filter((l) => l.isSuperLike));

        const viewRecords: ViewRecord[] = [];
        for (const view of viewRows) {
          if (!view.viewerUid || view.viewerUid === user.uid) continue;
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
      const result = await recordSwipe({
        swiperUid: user.uid,
        targetUid: profile.uid,
        action: "like",
        createdAt: new Date().toISOString(),
      });
      if (result.limited) {
        setLimitOpen(true);
        setSelectedProfile(null);
        setAcceptingUid(null);
        return;
      }
      if (!result.success) {
        setAcceptingUid(null);
        return;
      }
      if (typeof result.likesRemaining === "number") {
        updateStoreProfile({ likesRemaining: result.likesRemaining });
      }
      if (result.matched) {
        void getMatches(user.uid).then(setMatches).catch(() => {});
        setMatchedProfile(profile);
        setMatchAnimation(true);
        setTimeout(() => setMatchAnimation(false), 3000);
      }
    } catch (err) {
      console.error("Accept error:", err);
    }
    setLikes((prev) => prev.filter((l) => l.fromUid !== profile.uid));
    setSuperLikes((prev) => prev.filter((l) => l.fromUid !== profile.uid));
    setLikeProfiles((prev) => {
      const next = new Map(prev);
      next.delete(profile.uid);
      return next;
    });
    setLikedUids((prev) => {
      const next = new Set(prev);
      next.add(profile.uid);
      return next;
    });
    setSelectedProfile(null);
    setAcceptingUid(null);
  }, [user, acceptingUid, likedUids, setMatches, updateStoreProfile]);

  if (authLoading || loading) {
    return (
      <div className="flex h-[calc(100vh-8rem)] items-center justify-center">
        <Loading label={t("loading")} size="lg" />
      </div>
    );
  }

  if (!user) return null;

  const tabs = [
    { id: "views" as const, label: t("views"), icon: Eye, count: views.length, color: "text-blue-500" },
    { id: "likes" as const, label: t("likes"), icon: Heart, count: likes.length, color: "text-rose-500" },
    { id: "super_likes" as const, label: t("superLikes"), icon: Star, count: superLikes.length, color: "text-amber-500" },
    { id: "compliments" as const, label: t("compliments"), icon: MessageSquareHeart, count: compliments.length, color: "text-purple-500" },
  ];

  const filteredViews = views.filter((v) => {
    if (timeFilter === "today") {
      const diff = now - new Date(v.viewedAt).getTime();
      return diff < 24 * 60 * 60 * 1000;
    }
    if (timeFilter === "week") {
      const diff = now - new Date(v.viewedAt).getTime();
      return diff < 7 * 24 * 60 * 60 * 1000;
    }
    return true;
  });

  let currentItems = activeTab === "views" ? filteredViews : activeTab === "likes" ? likes : activeTab === "super_likes" ? superLikes : compliments;
  if (filterVerifiedOnly) {
    if (activeTab === "views") {
      currentItems = (currentItems as ViewRecord[]).filter((v) => v.profile?.verified === "verified");
    } else if (activeTab === "likes" || activeTab === "super_likes") {
      currentItems = (currentItems as Like[]).filter((l) => likeProfiles.get(l.fromUid)?.verified === "verified");
    } else {
      currentItems = (currentItems as ComplimentRecord[]).filter((c) => complimentProfiles.get(c.sent ? c.toUid : c.fromUid)?.verified === "verified");
    }
  }

  const getTimeAgo = (dateStr: string) => {
    if (!dateStr) return tc("unknown");
    const timestamp = new Date(dateStr).getTime();
    if (isNaN(timestamp)) return tc("unknown");
    const diff = now - timestamp;
    if (diff < 0) return tc("unknown");
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return tc("minAgo", { mins: String(Math.max(1, mins)) });
    const hours = Math.floor(mins / 60);
    if (hours < 24) return tc("hourAgo", { hours: String(hours) });
    const days = Math.floor(hours / 24);
    return tc("dayAgo", { days: String(days) });
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-surface pb-[calc(4.75rem+env(safe-area-inset-bottom))] lg:pb-0">
      {/* Title block */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-black/5">
        <div>
          <h1 className="text-lg font-bold text-primary">{t("title")}</h1>
          <p className="text-[10px] text-primary-muted uppercase tracking-wider">{t("subtitle")}</p>
        </div>
          <button
            onClick={() => setFilterVerifiedOnly((v) => !v)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all ${
              filterVerifiedOnly
                ? "bg-blue-50 border-blue-200 text-blue-600 shadow-sm"
                : "bg-white border-primary/10 text-primary-muted hover:border-primary/20"
            }`}
          >
            <CheckCircle size={12} className={filterVerifiedOnly ? "text-blue-500" : "text-gray-400"} />
            <span>Verified only</span>
          </button>
      </div>

      <div className="max-w-2xl mx-auto w-full">
        {/* Stats Summary - 4 tabs in a single compact row */}
        <div className="grid grid-cols-4 gap-1 p-2 bg-surface">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`relative py-2.5 px-2 rounded-xl transition-all duration-200 text-center ${
                activeTab === tab.id
                  ? "bg-primary/5 shadow-xs font-semibold"
                  : "bg-transparent hover:bg-primary/[0.02]"
              }`}
            >
              <div className="flex items-center justify-center gap-1.5 mb-1">
                <tab.icon size={15} className={activeTab === tab.id ? tab.color : "text-primary-muted"} />
                <span className="text-sm font-bold text-primary leading-none">{tab.count}</span>
              </div>
              <p className="text-[10px] text-primary-muted uppercase tracking-wider truncate font-medium">{tab.label}</p>
            </button>
          ))}
        </div>

        {/* Time Filters & Clear Bar */}
        <div className="flex items-center justify-between px-3 py-2 flex-wrap gap-2 border-b border-black/5">
          <div className="flex items-center gap-1.5 p-1 bg-surface-muted rounded-xl">
            <button
              onClick={() => setTimeFilter("all")}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                timeFilter === "all" ? "bg-white text-primary shadow-xs" : "text-gray-500"
              }`}
            >
              All Time
            </button>
            <button
              onClick={() => setTimeFilter("today")}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                timeFilter === "today" ? "bg-white text-primary shadow-xs" : "text-gray-500"
              }`}
            >
              Today
            </button>
            <button
              onClick={() => setTimeFilter("week")}
              className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${
                timeFilter === "week" ? "bg-white text-primary shadow-xs" : "text-gray-500"
              }`}
            >
              This Week
            </button>
          </div>

          {activeTab === "views" && views.length > 0 && (
            <button
              onClick={() => void handleClearViews()}
              disabled={clearingViews}
              className={`flex items-center gap-1 px-3 py-1.5 text-xs rounded-xl transition-colors disabled:opacity-50 ${
                clearConfirming ? "bg-rose-500 text-white font-bold" : "text-rose-500 hover:bg-rose-50"
              }`}
            >
              {clearingViews ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
              <span>{clearingViews ? "Clearing…" : clearConfirming ? t("confirmClear") : "Clear History"}</span>
            </button>
          )}
          {clearMsg && <p className="w-full text-right text-[11px] font-medium text-emerald-600">{clearMsg}</p>}
        </div>

        {/* Tinder Gold Paywall Banner for Free Users on Likes */}
        {isFreeUser && (activeTab === "likes" || activeTab === "super_likes") && (likes.length > 0 || superLikes.length > 0) && (
          <div className="mb-5 p-4 rounded-2xl bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-primary/5 flex items-center justify-between gap-3 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-amber-400 to-amber-600 flex items-center justify-center text-white shadow-md shadow-amber-500/20 shrink-0">
                <Crown size={20} />
              </div>
              <div>
                <h4 className="text-xs font-bold text-primary">Unlock Who Liked You</h4>
                <p className="text-[11px] text-primary-muted">Upgrade to Premium to unblur and match instantly.</p>
              </div>
            </div>
            <button
              onClick={() => router.push("/premium")}
              className="px-4 py-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow-md transition-all shrink-0"
            >
              Upgrade
            </button>
          </div>
        )}

        {/* Content */}
        {currentItems.length === 0 ? (
          <div className="flex flex-col items-center py-16 text-center">
            <div className="mb-4 h-16 w-16 flex items-center justify-center bg-primary/5 rounded-full">
              {activeTab === "views" && <Eye size={28} className="text-primary/30" />}
              {activeTab === "likes" && <Heart size={28} className="text-primary/30" />}
              {activeTab === "super_likes" && <Star size={28} className="text-primary/30" />}
              {activeTab === "compliments" && <MessageSquareHeart size={28} className="text-primary/30" />}
            </div>
            <h3 className="text-lg font-semibold text-primary">
              {activeTab === "views" ? t("noViews") : activeTab === "likes" ? t("noLikes") : activeTab === "super_likes" ? t("noSuperLikes") : t("noCompliments")}
            </h3>
            <p className="mt-2 text-sm text-primary-muted">
              {activeTab === "views" && t("noViewsDesc")}
              {activeTab === "likes" && t("noLikesDesc")}
              {activeTab === "super_likes" && t("noSuperLikesDesc")}
              {activeTab === "compliments" && t("noComplimentsDesc")}
            </p>
          </div>
        ) : activeTab === "views" ? (
          /* Views List */
          <div className="flex flex-col">
            {(currentItems as ViewRecord[]).map((view) => (
              <button
                key={`${view.uid}-${view.viewedAt}`}
                onClick={() => { if (view.profile) { setViewOnlyProfile(false); setSelectedProfile(view.profile); } }}
                className="w-full flex items-center gap-3 p-4 bg-surface hover:bg-black/[0.02] active:bg-black/[0.05] transition-colors border-b border-black/5 last:border-0 text-left"
              >
                <div className="relative shrink-0">
                  <div className="w-14 h-14 rounded-full overflow-hidden bg-primary/5">
                    {view.profile?.photos[0] ? (
                      <ProfileImage src={view.profile.photos[0]} alt="" width={56} height={56} className="w-full h-full object-cover" fallbackText={view.profile?.fullName} />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-lg font-bold text-primary/40">
                        {view.profile?.fullName?.[0] || "?"}
                      </div>
                    )}
                  </div>
                  <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 flex items-center justify-center bg-blue-500 rounded-full border-2 border-white shadow-sm">
                    <Eye size={10} className="text-white" />
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-primary truncate">{view.profile?.fullName || tc("unknown")}</h3>
                    {view.profile?.age && <span className="text-xs text-primary-muted">{view.profile.age}</span>}
                    {view.profile?.verified === "verified" && (
                      <CheckCircle size={12} className="text-blue-500 shrink-0" />
                    )}
                    {view.profile?.planTier !== "free" && (
                      <Crown size={12} className="text-amber-500 shrink-0" />
                    )}
                  </div>
                  <div className="flex items-center gap-2 mt-0.5">
                    {view.profile?.location && (
                      <p className="flex items-center gap-1 text-[10px] text-primary-muted">
                        <MapPin size={10} /> {view.profile.location}
                      </p>
                    )}
                    <span className="text-[10px] text-primary-muted">·</span>
                    <p className="flex items-center gap-1 text-[10px] text-primary-muted">
                      <Clock size={10} /> {getTimeAgo(view.viewedAt)}
                    </p>
                  </div>
                </div>
                <ArrowRight size={16} className="text-primary/30 shrink-0" />
              </button>
            ))}
          </div>
        ) : activeTab === "compliments" ? (
          /* Compliments List — view-only, no match actions */
          <div className="flex flex-col">
            {(currentItems as ComplimentRecord[]).map((c) => {
              const otherUid = c.sent ? c.toUid : c.fromUid;
              const partner = complimentProfiles.get(otherUid);
              return (
                <button
                  key={c.id}
                  onClick={() => { if (partner) { setViewOnlyProfile(true); setSelectedProfile(partner); } }}
                  className="w-full flex items-start gap-3 p-4 bg-surface hover:bg-black/[0.02] active:bg-black/[0.05] transition-colors border-b border-black/5 last:border-0 text-left"
                >
                  <div className="relative shrink-0">
                    <div className="w-14 h-14 rounded-full overflow-hidden bg-primary/5">
                      {partner?.photos[0] ? (
                        <ProfileImage src={partner.photos[0]} alt="" width={56} height={56} className="w-full h-full object-cover rounded-full" fallbackText={partner?.fullName} />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-lg font-bold text-primary/40 rounded-full">
                          {partner?.fullName?.[0] || "?"}
                        </div>
                      )}
                    </div>
                    <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 flex items-center justify-center rounded-full border-2 border-white shadow-sm bg-purple-500">
                      <MessageSquareHeart size={10} className="text-white" />
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-primary truncate">{partner?.fullName || tc("unknown")}</h3>
                      {partner?.age && <span className="text-xs text-primary-muted">{partner.age}</span>}
                      {partner?.verified === "verified" && (
                        <CheckCircle size={12} className="text-blue-500 shrink-0" />
                      )}
                      {partner?.planTier !== "free" && (
                        <Crown size={12} className="text-amber-500 shrink-0" />
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                      <span className={`px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider rounded-full shrink-0 ${c.sent ? "bg-purple-50 text-purple-600" : "bg-emerald-50 text-emerald-600"}`}>
                        {c.sent ? t("youSent") : t("sentYou")}
                      </span>
                      <span className="text-[10px] text-primary-muted">·</span>
                      <span className="flex items-center gap-1 text-[10px] text-primary-muted">
                        <Clock size={10} /> {getTimeAgo(c.createdAt)}
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-primary/80 italic bg-purple-50/60 border-l-2 border-purple-300 rounded-r-lg px-3 py-2 line-clamp-3">
                      &ldquo;{c.text}&rdquo;
                    </p>
                  </div>
                  <ArrowRight size={16} className="text-primary/30 shrink-0 mt-1" />
                </button>
              );
            })}
          </div>
        ) : (
          /* Likes / Super Likes List */
          <div className="flex flex-col">
            {(activeTab === "likes" ? likes : superLikes).map((like) => {
              const partner = likeProfiles.get(like.fromUid);
              return (
                <div
                  key={like.id}
                  className="relative w-full flex items-center gap-3 p-4 bg-surface hover:bg-black/[0.02] active:bg-black/[0.05] transition-colors border-b border-black/5 last:border-0"
                >
                  <button
                    onClick={() => {
                      if (likesLocked) router.push("/premium");
                      else if (partner) { setViewOnlyProfile(false); setSelectedProfile(partner); }
                    }}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <div className="relative shrink-0">
                      <div className={`w-14 h-14 rounded-full overflow-hidden bg-primary/5 ${activeTab === "super_likes" ? "p-[3px] bg-gradient-to-br from-amber-400 to-amber-500" : ""}`}>
                        <div className={`w-full h-full rounded-full overflow-hidden ${likesLocked ? "blur-md scale-110" : ""}`}>
                          {partner?.photos[0] ? (
                            <ProfileImage src={partner.photos[0]} alt="" width={56} height={56} className="w-full h-full object-cover rounded-full" fallbackText={partner?.fullName} />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-lg font-bold text-primary/40 rounded-full">
                              {partner?.fullName?.[0] || "?"}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className={`absolute -bottom-0.5 -right-0.5 w-5 h-5 flex items-center justify-center rounded-full border-2 border-white shadow-sm ${
                        activeTab === "super_likes" ? "bg-amber-500" : "bg-rose-500"
                      }`}>
                        {activeTab === "super_likes" ? (
                          <Star size={10} className="text-white" fill="currentColor" />
                        ) : (
                          <Heart size={10} className="text-white" fill="currentColor" />
                        )}
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-primary truncate">
                          {likesLocked ? t("someoneLikedYou") : partner?.fullName || tc("unknown")}
                        </h3>
                        {!likesLocked && partner?.age && <span className="text-xs text-primary-muted">{partner.age}</span>}
                        {!likesLocked && partner?.verified === "verified" && (
                          <CheckCircle size={12} className="text-blue-500 shrink-0" />
                        )}
                        {!likesLocked && partner?.planTier !== "free" && (
                          <Crown size={12} className="text-amber-500 shrink-0" />
                        )}
                      </div>
                      <div className="flex items-center gap-2 mt-0.5">
                        {!likesLocked && partner?.location && (
                          <p className="flex items-center gap-1 text-[10px] text-primary-muted">
                            <MapPin size={10} /> {partner.location}
                          </p>
                        )}
                        <p className="flex items-center gap-1 text-[10px] text-primary-muted">
                          <Clock size={10} /> {getTimeAgo(like.createdAt)}
                        </p>
                      </div>
                      {likesLocked ? (
                        <p className="text-[11px] text-amber-600 font-medium mt-1">{t("tapToUnlock")}</p>
                      ) : partner?.bio ? (
                        <p className="text-xs text-primary-muted mt-1 line-clamp-1">{partner.bio}</p>
                      ) : null}
                    </div>
                  </button>

                  {likesLocked ? (
                    <button
                      onClick={() => router.push("/premium")}
                      className="px-3.5 py-1.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow-sm transition-all shrink-0"
                    >
                      {t("upgrade")}
                    </button>
                  ) : (
                    partner && (
                      <button
                        onClick={() => handleAccept(partner)}
                        disabled={acceptingUid === partner.uid}
                        className="px-3.5 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold rounded-xl shadow-sm transition-all shrink-0 flex items-center gap-1"
                      >
                        <Heart size={12} fill="currentColor" />
                        <span>{t("accept")}</span>
                      </button>
                    )
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Weekly/Monthly free match limit reached */}
      {limitOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={() => setLimitOpen(false)}>
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl text-center" onClick={(e) => e.stopPropagation()}>
            <div className="w-14 h-14 mx-auto rounded-full bg-amber-50 text-amber-500 flex items-center justify-center mb-3">
              <Crown size={24} />
            </div>
            <h3 className="text-base font-bold text-gray-900 mb-1.5">{t("monthlyLimitTitle")}</h3>
            <p className="text-xs text-gray-500 mb-6 leading-relaxed">{t("monthlyLimitDesc")}</p>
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
                className="flex-1 py-2.5 rounded-full text-xs font-semibold text-white bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 transition-colors"
              >
                {t("upgrade")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Profile Detail Sheet */}
      <ProfileDetailSheet
        profile={selectedProfile || { uid: "", fullName: "", photos: [] } as unknown as UserProfile}
        isOpen={!!selectedProfile}
        onClose={() => { setSelectedProfile(null); setViewOnlyProfile(false); }}
        onLike={!viewOnlyProfile && selectedProfile && !likedUids.has(selectedProfile.uid) ? () => handleAccept(selectedProfile) : undefined}
        currentUid={user?.uid}
      />

      {/* Match Animation */}
      {matchAnimation && matchedProfile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <div className="text-center bg-surface p-10 max-w-sm mx-4 rounded-2xl shadow-2xl">
            <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center bg-gradient-to-br from-rose-400 to-pink-500 rounded-full shadow-lg">
              <Heart size={36} className="text-white" fill="currentColor" />
            </div>
            <h2 className="text-3xl font-bold mb-2 text-primary">{td("itsAMatch")}</h2>
            <p className="text-primary-muted">{td("matchedWith", { name: matchedProfile.fullName || "" })}</p>
            <div className="mt-6 flex gap-3 justify-center">
              <button
                onClick={() => setMatchAnimation(false)}
                className="px-6 py-2.5 text-xs font-medium uppercase tracking-wider text-white bg-primary hover:bg-primary/90 transition-all rounded-xl"
              >
                {td("keepSwiping")}
              </button>
              <button
                onClick={() => {
                  setMatchAnimation(false);
                  router.push(`/chat?match=${[user!.uid, matchedProfile.uid].sort().join("_")}`);
                }}
                className="px-6 py-2.5 text-xs font-medium uppercase tracking-wider text-white bg-gradient-to-br from-emerald-400 to-emerald-500 hover:from-emerald-500 hover:to-emerald-600 transition-all rounded-xl"
              >
                {t("sendMessage")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
