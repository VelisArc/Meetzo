"use client";

import { useState, useEffect, useCallback, useRef, type ReactNode } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { useFiltersStore, FILTER_DISTANCE_MAX } from "@/lib/filters";
import { discoverProfiles, recordSwipe, getMatches, sendCompliment, ensureDailyLikesReset, ensureSuperLikesReset } from "@/lib/database";
import { playSound } from "@/lib/sound";
import SwipeCard from "@/components/SwipeCard";
import ProfileDetailSheet from "@/components/ProfileDetailSheet";
import { Loading } from "@/components/Loading";
import { getApiUrl } from "@/lib/api";
import { Heart, X, Star, Zap, Flame, MessageSquareHeart, SlidersHorizontal, Send, Loader2 } from "lucide-react";
import type { UserProfile } from "@/types/profile";

// Flexible preference matching: profile passes if it matches ANY selected tag (OR logic).
function profileMatchesPreferences(profile: UserProfile, preferences: string[]): boolean {
  if (!preferences || preferences.length === 0) return true;

  const profileTags = new Set<string>([
    `kids:${profile.kids}`,
    `drinking:${profile.drinking}`,
    `smoking:${profile.smoking}`,
    `exercise:${profile.exercise}`,
    `religion:${profile.religion}`,
    `politics:${profile.politics}`,
  ]);

  if (profile.education) {
    profileTags.add("education:university");
    const edu = profile.education.toLowerCase();
    if (edu.includes("master") || edu.includes("phd") || edu.includes("mba") || edu.includes("md ")) {
      profileTags.add("education:graduate");
    }
  }

  return preferences.some((pref) => profileTags.has(pref));
}

export default function DiscoverPage() {
  const router = useRouter();
  const t = useTranslations("discover");
  const locale = useLocale();
  const searchParams = useSearchParams();
  const { user, loading: authLoading, needsOnboarding } = useAuth();
  const { filters, seedFromProfile, setFilter } = useFiltersStore();
  const { profile: storeProfile, matches: storeMatches, setMatches, updateProfile: updateStoreProfile } = useAppStore();
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [profileSeeded, setProfileSeeded] = useState(false);
  // If the profile never loads (API down, network error), stop the spinner
  // after 6s and offer a retry instead of an infinite loader.
  const [profileWaitExpired, setProfileWaitExpired] = useState(false);
  useEffect(() => {
    if (authLoading || storeProfile) { setProfileWaitExpired(false); return; }
    const timer = setTimeout(() => setProfileWaitExpired(true), 6000);
    return () => clearTimeout(timer);
  }, [authLoading, storeProfile]);
  const hasProfilesRef = useRef(false);
  useEffect(() => {
    hasProfilesRef.current = profiles.length > 0;
  }, [profiles]);
  const [matchAnimation, setMatchAnimation] = useState(false);
  const [matchedProfile, setMatchedProfile] = useState<UserProfile | null>(null);
  const [detailProfile, setDetailProfile] = useState<UserProfile | null>(null);
  const [complimentOpen, setComplimentOpen] = useState(false);
  const [complimentText, setComplimentText] = useState("");
  const [complimentTarget, setComplimentTarget] = useState<UserProfile | null>(null);
  const [complimentSending, setComplimentSending] = useState(false);
  const [complimentError, setComplimentError] = useState<string | null>(null);
  const [limitOpen, setLimitOpen] = useState(false);
  const [swipeError, setSwipeError] = useState<string | null>(null);

  // Shared-profile popup: /?profile=<uid> opens the shared profile as a popup
  // on top of the deck. Every share button now produces this URL, and old
  // /profile?uid= links funnel signed-in users here too.
  const sharedUid = searchParams.get("profile");
  const [sharedProfile, setSharedProfile] = useState<UserProfile | null>(null);
  const [sharedLookupFailed, setSharedLookupFailed] = useState(false);

  // Watchdogs: neither the seeding wait nor the deck loader can ever hang the
  // screen. If profile seeding never completes (broken effect order, slow
  // Firestore) the flag flips after 10s; if the discover request wedges
  // (dead socket, slow worker, hung restore) the loader drops after 15s and
  // the empty state with its Refresh button takes over.
  useEffect(() => {
    const seedTimer = setTimeout(() => setProfileSeeded(true), 10_000);
    return () => clearTimeout(seedTimer);
  }, []);
  useEffect(() => {
    if (!loading) return;
    const loadTimer = setTimeout(() => setLoading(false), 15_000);
    return () => clearTimeout(loadTimer);
  }, [loading]);
  const swipeErrorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Transient inline error for blocked swipes (e.g. zero super-like balance)
  // instead of reusing the premium upsell modal for a plain "nothing to
  // spend" state.
  const showSwipeError = useCallback((message: string) => {
    setSwipeError(message);
    if (swipeErrorTimer.current) clearTimeout(swipeErrorTimer.current);
    swipeErrorTimer.current = setTimeout(() => setSwipeError(null), 3500);
  }, []);

  useEffect(() => () => {
    if (swipeErrorTimer.current) clearTimeout(swipeErrorTimer.current);
  }, []);

  // Stable scalar profile values to prevent infinite re-render loops
  const profileUid = storeProfile?.uid;
  const profileLookingFor = storeProfile?.lookingFor;
  const profileAgeMin = storeProfile?.ageMin;
  const profileAgeMax = storeProfile?.ageMax;
  const planTier = storeProfile?.planTier;

  // Sync profile's lookingFor/ageMin/ageMax to filters FIRST before fetching
  useEffect(() => {
    if (profileUid) {
      seedFromProfile({
        uid: profileUid,
        lookingFor: profileLookingFor ?? "everyone",
        ageMin: profileAgeMin ?? null,
        ageMax: profileAgeMax ?? null,
      });
      setProfileSeeded(true);
      void ensureDailyLikesReset(profileUid);
      void ensureSuperLikesReset(profileUid);
    }
  }, [profileUid, profileLookingFor, profileAgeMin, profileAgeMax, seedFromProfile]);

  const loadProfiles = useCallback(async () => {
    if (!user || !profileUid) return;
    // Only show the full-screen loader when the deck is empty. Refreshing
    // after a filter change keeps the current cards visible (no flashing).
    if (!hasProfilesRef.current) setLoading(true);
    try {
      const isFreeUser = planTier === "free";

      // Location modes are exclusive: Nearby (my country OR my location) or
      // Global (anywhere). Only ONE restriction applies at a time —
      // "My Country" must NOT also apply the distance radius (that was a bug:
      // default 50km made whole-country browsing return almost nothing).
      const global = !isFreeUser && filters.anywhere;
      const myCountry = !global && Boolean(filters.country);
      const effectiveCountry = myCountry ? filters.country : undefined;
      const effectiveDistance = !global && !myCountry ? filters.distance : undefined;
      const targetCountries = global && filters.countries && filters.countries.length > 0 ? filters.countries : undefined;

      const results = await discoverProfiles(user.uid, {
        gender: filters.gender,
        minAge: filters.ageMin,
        maxAge: filters.ageMax,
        maxDistanceKm: effectiveDistance,
        country: effectiveCountry,
        countries: targetCountries,
      });

      let filtered = [...results];

      // Temporary Strict filters
      if (filters.verifiedOnly) {
        filtered = filtered.filter((p) => p.verified === "verified");
      }

      // Temporary Flexible preference matching (hides profiles completely if UI filter is used)
      if (filters.preferences && filters.preferences.length > 0) {
        filtered = filtered.filter((p) => profileMatchesPreferences(p, filters.preferences));
      }

      // V1 Matching Algorithm:
      // Sort profiles so the most relevant ones appear first in the feed.
      // 1. Boosted profiles
      // 2. Closest distance
      // 3. Highest overlap with MY profile preferences (interests, diets, etc)
      filtered.sort((a, b) => {
        const boostA = a.boostActive ? 1 : 0;
        const boostB = b.boostActive ? 1 : 0;
        if (boostA !== boostB) return boostB - boostA; // Higher boost first

        const distA = a.distanceKm ?? Infinity;
        const distB = b.distanceKm ?? Infinity;
        // If distance is different, closer wins.
        // If distance is identical (or both Infinity/hidden), tie-break with preferences.
        if (Math.abs(distA - distB) > 0.1) {
          return distA - distB;
        }

        let scoreA = 0;
        let scoreB = 0;
        if (storeProfile) {
          const myPrefs = [
            ...(storeProfile.interests || []),
            ...(storeProfile.favorites || []),
            ...(storeProfile.languages || []),
            storeProfile.diet, storeProfile.smoking, storeProfile.drinking,
            storeProfile.exercise, storeProfile.zodiac, storeProfile.chronotype,
            storeProfile.kids, storeProfile.politics, storeProfile.religion, storeProfile.ethnicity
          ].filter(Boolean);

          const getScore = (p: typeof a) => {
            const theirPrefs = [
              ...(p.interests || []), ...(p.favorites || []), ...(p.languages || []),
              p.diet, p.smoking, p.drinking, p.exercise, p.zodiac, p.chronotype,
              p.kids, p.politics, p.religion, p.ethnicity
            ].filter(Boolean);
            return myPrefs.filter(pref => theirPrefs.includes(pref)).length;
          };

          scoreA = getScore(a);
          scoreB = getScore(b);
        }

        return scoreB - scoreA; // Higher score first
      });

      setProfiles(filtered);
    } catch {
      setProfiles([]);
    }
    setLoading(false);
  }, [user, profileUid, planTier, filters, storeProfile]);

  useEffect(() => {
    if (!authLoading && !user) {
      // A shared profile link works for strangers too: after sign-in they
      // return to this exact URL and the popup opens over the deck.
      if (sharedUid) {
        router.push(`/auth?returnUrl=${encodeURIComponent(`/${locale}?profile=${encodeURIComponent(sharedUid)}`)}`);
        return;
      }
      // Logged-out visitors (e.g. from Google) land on the welcome page,
      // not the sign-in form.
      router.push("/welcome");
      return;
    }
    if (!authLoading && user && profileUid && profileSeeded && !needsOnboarding) {
      void loadProfiles();
    }
  }, [authLoading, user, profileUid, profileSeeded, needsOnboarding, loadProfiles, router, sharedUid, locale]);

  // Fetch the shared profile once the visitor is signed in. Authenticated read
  // first (full profile), public fallback so the popup also works for
  // accounts without a session-level token yet.
  useEffect(() => {
    if (!user || !sharedUid || sharedUid === user.uid) return;
    let cancelled = false;
    (async () => {
      try {
        const token = await user.getIdToken().catch(() => null);
        let res = await fetch(getApiUrl(`/api/profile?uid=${encodeURIComponent(sharedUid)}`), {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) res = await fetch(getApiUrl(`/api/profile/public?uid=${encodeURIComponent(sharedUid)}`));
        if (!res.ok) throw new Error(`lookup ${res.status}`);
        const data = (await res.json()) as UserProfile;
        if (!cancelled && data?.uid) setSharedProfile(data);
      } catch {
        if (!cancelled) setSharedLookupFailed(true);
      }
    })();
    return () => { cancelled = true; };
  }, [user, sharedUid]);

  // Close the shared popup and strip ?profile= from the URL so a refresh
  // doesn't reopen it.
  const dismissSharedProfile = useCallback(() => {
    setSharedProfile(null);
    setSharedLookupFailed(false);
    try {
      const clean = new URL(window.location.href);
      clean.searchParams.delete("profile");
      window.history.replaceState({}, "", clean.pathname + (clean.search || "") + clean.hash);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (!sharedLookupFailed) return;
    const timer = setTimeout(() => setSharedLookupFailed(false), 4500);
    return () => clearTimeout(timer);
  }, [sharedLookupFailed]);

  // Like the shared profile from its popup. Mirrors the deck's like path
  // (limits, push, match splash) but never touches the visible card stack.
  const likeSharedProfile = useCallback(async () => {
    if (!user || !sharedProfile) return;
    const target = sharedProfile;

    if (storeProfile?.planTier === "free" && (storeProfile?.likesRemaining ?? 10) <= 0) {
      showSwipeError("You're out of daily likes. Free tier includes 10 likes per day (resets daily) — upgrade for unlimited likes.");
      return;
    }
    if (storeProfile?.planTier === "free" && typeof storeProfile?.likesRemaining === "number") {
      updateStoreProfile({ likesRemaining: Math.max(0, storeProfile.likesRemaining - 1) });
    }

    playSound("swipe_like");
    try {
      const result = await recordSwipe({
        swiperUid: user.uid,
        targetUid: target.uid,
        action: "like",
        createdAt: new Date().toISOString(),
      });

      if (result.limited) {
        if (/super ?like/i.test(result.error || "")) {
          showSwipeError(result.error || "No Super Likes left this week. Upgrade to keep standing out.");
        } else {
          setLimitOpen(true);
        }
        return;
      }
      if (!result.success) return;

      if (typeof result.likesRemaining === "number") {
        updateStoreProfile({ likesRemaining: result.likesRemaining });
      }

      setProfiles((prev) => prev.filter((p) => p.uid !== target.uid));

      if (result.matched) {
        playSound("match");
        void user.getIdToken().then((idToken) =>
          fetch("/api/push", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
            body: JSON.stringify({
              toUid: target.uid,
              kind: "match",
              name: myNameRef.current,
            }),
          }).catch(() => {})
        ).catch(() => {});

        void getMatches(user.uid).then(setMatches).catch(() => {});

        setMatchedProfile(target);
        setMatchAnimation(true);
        setTimeout(() => setMatchAnimation(false), 3500);
      }

      dismissSharedProfile();
    } catch (err) {
      console.error("Shared profile like failed:", err);
    }
  }, [user, sharedProfile, storeProfile, setMatches, updateStoreProfile, showSwipeError, dismissSharedProfile]);

  const myNameRef = useRef("Someone");
  useEffect(() => {
    myNameRef.current = storeProfile?.fullName || "Someone";
  }, [storeProfile?.fullName]);

  const swipeProfile = useCallback(async (target: UserProfile, action: "like" | "pass" | "super_like") => {
    if (!user) return;

    // Super Likes are a Premium-only feature (5 per week + top-up packs):
    // free users get an upsell instead of a swipe the server would reject.
    if (action === "super_like" && storeProfile?.planTier === "free") {
      showSwipeError("Super Likes are a Premium feature. Upgrade to unlock 5 Super Likes every week.");
      setDetailProfile(null);
      return;
    }

    // Zero super-like balance must never hit the server — fail fast with an
    // explicit message so the card doesn't silently stay on screen.
    if (action === "super_like" && (storeProfile?.superLikesRemaining ?? 0) <= 0) {
      showSwipeError("No Super Likes left this week. They refresh weekly — or grab a Super Like pack in the store.");
      setDetailProfile(null);
      return;
    }

    if (action === "like" && storeProfile?.planTier === "free" && (storeProfile?.likesRemaining ?? 10) <= 0) {
      showSwipeError("You're out of daily likes. Free tier includes 10 likes per day (resets daily) — upgrade for unlimited likes.");
      setDetailProfile(null);
      return;
    }

    if (action === "like" && storeProfile?.planTier === "free" && typeof storeProfile?.likesRemaining === "number") {
      updateStoreProfile({ likesRemaining: Math.max(0, storeProfile.likesRemaining - 1) });
    }

    if (action === "pass") playSound("swipe_pass");
    else playSound("swipe_like");

    try {
      const result = await recordSwipe({
        swiperUid: user.uid,
        targetUid: target.uid,
        action,
        createdAt: new Date().toISOString(),
      });

      if (result.limited) {
        if (/super ?like/i.test(result.error || "")) {
          // Super-like limits get an inline notice only — the monthly
          // match-limit modal copy does not apply to them.
          showSwipeError(result.error || "No Super Likes left this week. Upgrade to keep standing out.");
        } else {
          setLimitOpen(true);
        }
        setDetailProfile(null);
        return;
      }
      if (!result.success) return;

      if (typeof result.likesRemaining === "number") {
        updateStoreProfile({ likesRemaining: result.likesRemaining });
      }
      if (typeof result.superLikesRemaining === "number") {
        updateStoreProfile({ superLikesRemaining: result.superLikesRemaining });
      }

      if (result.matched) {
        playSound("match");
        void user.getIdToken().then((idToken) =>
          fetch("/api/push", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
            body: JSON.stringify({
              toUid: target.uid,
              kind: "match",
              name: myNameRef.current,
            }),
          }).catch(() => {})
        ).catch(() => {});

        void getMatches(user.uid).then(setMatches).catch(() => {});

        setMatchedProfile(target);
        setMatchAnimation(true);
        setTimeout(() => setMatchAnimation(false), 3500);
      }
    } catch (err) {
      console.error("Swipe error:", err);
    }

    setProfiles((prev) => prev.filter((p) => p.uid !== target.uid));
    setDetailProfile(null);
    setComplimentOpen(false);
    setComplimentText("");
  }, [user, setMatches, updateStoreProfile, storeProfile, showSwipeError]);

  const handleSwipe = useCallback(async (action: "like" | "pass" | "super_like", _note?: string) => {
    if (!user || profiles.length === 0) return;
    await swipeProfile(profiles[profiles.length - 1], action);
  }, [user, profiles, swipeProfile]);

  // Super Like fired from the top bar's like-actions popup. Two paths:
  // 1. Already on Discover → the event fires immediately.
  // 2. Navigated here from another route → the flag waits for the top card.
  useEffect(() => {
    const consumePendingSuperLike = () => {
      let pending = false;
      try { pending = sessionStorage.getItem("meetzo_pending_super_like") === "1"; } catch { /* private mode */ }
      if (!pending || !user || profiles.length === 0) return;
      try { sessionStorage.removeItem("meetzo_pending_super_like"); } catch { /* ignore */ }
      void handleSwipe("super_like");
    };
    window.addEventListener("meetzo-super-like", consumePendingSuperLike);
    consumePendingSuperLike();
    return () => window.removeEventListener("meetzo-super-like", consumePendingSuperLike);
  }, [user, profiles, handleSwipe]);

  const handleOpenCompliment = (target: UserProfile) => {
    setComplimentTarget(target);
    setComplimentText("");
    setComplimentError(null);
    setComplimentOpen(true);
  };

  const handleSendCompliment = async () => {
    if (!user || !complimentTarget) return;
    const text = complimentText.trim();
    if (!text) {
      setComplimentError("Please write a short compliment before sending.");
      return;
    }
    setComplimentSending(true);
    setComplimentError(null);
    try {
      const { matched, likesRemaining } = await sendCompliment(complimentTarget.uid, text);
      if (typeof likesRemaining === "number") {
        updateStoreProfile({ likesRemaining });
      }
      if (matched) {
        playSound("match");
        void user.getIdToken().then((idToken) =>
          fetch("/api/push", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
            body: JSON.stringify({
              toUid: complimentTarget.uid,
              kind: "match",
              name: myNameRef.current,
            }),
          }).catch(() => {})
        ).catch(() => {});
        void getMatches(user.uid).then(setMatches).catch(() => {});
        setMatchedProfile(complimentTarget);
        setMatchAnimation(true);
        setTimeout(() => setMatchAnimation(false), 3500);
      }
      setProfiles((prev) => prev.filter((p) => p.uid !== complimentTarget.uid));
      setComplimentOpen(false);
      setComplimentTarget(null);
      setComplimentText("");
    } catch (err) {
      console.error("Compliment failed:", err);
      setComplimentError(err instanceof Error ? err.message : "Could not send compliment. Try again.");
    } finally {
      setComplimentSending(false);
    }
  };

  const handleExpandSearch = () => {
    if (storeProfile?.planTier === "free") {
      window.dispatchEvent(new Event("open-filters"));
      return;
    }
    setFilter("anywhere", true);
    setFilter("country", "");
    setFilter("countries", []);
    setFilter("distance", FILTER_DISTANCE_MAX);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (["INPUT", "TEXTAREA"].includes((e.target as HTMLElement)?.tagName)) return;
      if (complimentOpen || detailProfile) {
        if (e.key === "Escape") {
          setComplimentOpen(false);
          setDetailProfile(null);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [complimentOpen, detailProfile]);

  if (authLoading || !profileSeeded || loading) {
    return (
      <div className="flex h-[calc(100vh-8rem)] items-center justify-center">
        <Loading label={t("finding")} size="lg" />
      </div>
    );
  }

  // Profile failed to load — show a retryable error, never an infinite spinner.
  if (!storeProfile) {
    if (!profileWaitExpired) {
      return (
        <div className="flex h-[calc(100vh-8rem)] items-center justify-center">
          <Loading label={t("finding")} size="lg" />
        </div>
      );
    }
    return (
      <div className="flex h-[calc(100vh-8rem)] flex-col items-center justify-center px-4 text-center">
        <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-rose-500/10">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-rose-500"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
        </div>
        <h3 className="mb-2 text-lg font-bold text-gray-900">Connection Error</h3>
        <p className="mb-6 max-w-xs text-sm text-gray-500">
          We couldn&apos;t load your profile. Please check your internet connection and try again.
        </p>
        <button
          onClick={() => window.location.reload()}
          className="rounded-full bg-primary px-6 py-2.5 text-xs font-semibold text-white transition-all hover:opacity-90"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="h-full w-full overflow-hidden flex flex-col justify-between select-none">
      {/* Card Stack */}
      <div className="flex-1 min-h-0 px-3 sm:px-4 pt-1 pb-1 flex items-center justify-center">
        <div className="relative w-full max-w-sm h-full mx-auto" style={{ perspective: "1200px" }}>
          {profiles.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center p-6 bg-white/60 backdrop-blur-sm rounded-3xl shadow-sm border border-primary/10">
              <div className="mb-5 h-20 w-20 flex items-center justify-center bg-gradient-to-br from-amber-400/20 to-primary/10 rounded-full">
                <Flame size={36} className="text-primary/40" />
              </div>
              <h3 className="text-xl font-bold text-primary mb-1.5">{t("noMoreProfiles")}</h3>
              <p className="text-xs text-primary-muted max-w-xs mb-6 leading-relaxed">{t("noMoreProfilesDesc")}</p>
              
              <div className="flex flex-col gap-2.5 w-full max-w-xs">
                <button
                  onClick={handleExpandSearch}
                  className="w-full flex items-center justify-center gap-2 px-5 py-3 text-xs font-semibold uppercase tracking-wider text-white bg-primary hover:bg-primary/90 transition-all rounded-xl shadow-sm"
                >
                  <SlidersHorizontal size={14} />
                  <span>Expand Distance & Filters</span>
                </button>
                <button
                  onClick={loadProfiles}
                  className="w-full px-5 py-3 text-xs font-semibold uppercase tracking-wider text-primary bg-primary/5 hover:bg-primary/10 transition-all rounded-xl"
                >
                  {t("refresh")}
                </button>
              </div>
            </div>
          ) : (
            profiles.slice(-3).map((p, index, arr) => (
              <SwipeCard
                key={p.uid}
                profile={p}
                onSwipe={handleSwipe}
                isTop={index === arr.length - 1}
                onTap={() => setDetailProfile(p)}
              />
            ))
          )}
        </div>
      </div>

      {/* Action Buttons — Native App Style (No labels, perfectly sized) */}
      {/* Swipe error banner (zero balance / blocked actions) */}
      {swipeError && (
        <div className="shrink-0 px-4 pb-1 max-w-sm mx-auto w-full">
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-left shadow-sm">
            <X size={14} className="mt-0.5 shrink-0 text-rose-500" />
            <p className="text-[11px] font-semibold leading-snug text-rose-700">{swipeError}</p>
          </div>
        </div>
      )}

      {profiles.length > 0 && (
        <div className="shrink-0 flex items-center justify-center gap-3 sm:gap-4 py-2 pb-2.5 sm:pb-3 max-w-sm mx-auto w-full">
          {/* Pass */}
          <ActionButton
            icon={<X size={20} strokeWidth={2.5} />}
            label={t("actionPass")}
            onClick={() => handleSwipe("pass")}
            className="bg-white text-rose-500 shadow-md shadow-rose-500/10 hover:bg-rose-50 hover:border-rose-300 border border-gray-100"
          />

          {/* Compliment / Direct Message */}
          <ActionButton
            icon={<MessageSquareHeart size={18} strokeWidth={2.2} />}
            label="Compliment"
            onClick={() => profiles[profiles.length - 1] && handleOpenCompliment(profiles[profiles.length - 1])}
            className="bg-white text-purple-600 shadow-md shadow-purple-500/10 hover:bg-purple-50 hover:border-purple-300 border border-gray-100"
          />

          {/* Super Like */}
          <ActionButton
            icon={<Star size={18} strokeWidth={2.5} />}
            label={t("actionSuperLike")}
            onClick={() => handleSwipe("super_like")}
            className="bg-white text-blue-500 shadow-md shadow-blue-500/10 hover:bg-blue-50 hover:border-blue-300 border border-gray-100"
          />

          {/* Like */}
          <ActionButton
            big
            icon={<Heart size={24} strokeWidth={2.5} fill="currentColor" />}
            label={t("like")}
            onClick={() => handleSwipe("like")}
            className="bg-gradient-to-br from-emerald-400 to-emerald-500 text-white shadow-lg shadow-emerald-500/30 hover:from-emerald-500 hover:to-emerald-600"
          />

          {/* Boost */}
          <ActionButton
            icon={<Zap size={18} strokeWidth={2.5} />}
            label={t("actionBoost")}
            onClick={() => router.push("/premium")}
            className="bg-white text-amber-500 shadow-md shadow-amber-500/10 hover:bg-amber-50 hover:border-amber-300 border border-gray-100"
          />
        </div>
      )}

      {/* Direct Compliment Modal */}
      {complimentOpen && complimentTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl border border-primary/10 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-purple-50 flex items-center justify-center text-purple-600">
                  <MessageSquareHeart size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-primary">Send a Compliment</h3>
                  <p className="text-[10px] text-primary-muted">To {complimentTarget.fullName}</p>
                </div>
              </div>
              <button
                onClick={() => setComplimentOpen(false)}
                className="p-1.5 text-primary-muted hover:text-primary rounded-full"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-xs text-primary/70 mb-3">
              Add a friendly note to stand out! They will see this along with your Super Like.
            </p>

            <textarea
              value={complimentText}
              onChange={(e) => setComplimentText(e.target.value)}
              placeholder="e.g. Loved your vibe and photos! 😊"
              maxLength={160}
              rows={3}
              className="w-full text-xs p-3 rounded-xl border border-primary/20 focus:border-purple-500 focus:outline-none resize-none mb-2"
            />

            <div className="flex items-center justify-between text-[10px] text-primary-muted mb-4">
              <span>{160 - complimentText.length} characters left</span>
              <span>⭐ Sends as Super Like</span>
            </div>

            {complimentError && (
              <p className="text-[11px] font-medium text-rose-600 mb-3 text-center">{complimentError}</p>
            )}

            <div className="flex gap-2">
              <button
                onClick={() => setComplimentOpen(false)}
                disabled={complimentSending}
                className="flex-1 py-2.5 text-xs font-semibold text-primary/60 hover:bg-primary/5 rounded-xl transition-all disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleSendCompliment()}
                disabled={complimentSending || complimentText.trim().length === 0}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold text-white bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 rounded-xl shadow-md transition-all disabled:opacity-50"
              >
                {complimentSending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                <span>{complimentSending ? "Sending…" : "Send"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Profile Detail Sheet */}
      {(detailProfile || profiles[profiles.length - 1]) && (
        <ProfileDetailSheet
          profile={detailProfile || profiles[profiles.length - 1]!}
          isOpen={!!detailProfile}
          onClose={() => setDetailProfile(null)}
          onLike={() => handleSwipe("like")}
          onPass={() => handleSwipe("pass")}
          onSuperLike={() => handleSwipe("super_like")}
          currentUid={user.uid}
          matched={!!detailProfile && storeMatches.some((m) => m.users.includes(detailProfile.uid))}
          onMessage={
            detailProfile && storeMatches.some((m) => m.users.includes(detailProfile.uid))
              ? () => {
                  const match = storeMatches.find((m) => m.users.includes(detailProfile.uid));
                  router.push(`/chat?match=${match ? match.id : ""}`);
                  setDetailProfile(null);
                }
              : undefined
          }
        />
      )}

      {/* Shared profile popup — opened from /?profile=<uid> share links */}
      {sharedProfile && (
        <ProfileDetailSheet
          profile={sharedProfile}
          isOpen={true}
          onClose={dismissSharedProfile}
          onLike={() => void likeSharedProfile()}
          currentUid={user.uid}
          matched={storeMatches.some((m) => m.users.includes(sharedProfile.uid))}
          onMessage={
            storeMatches.some((m) => m.users.includes(sharedProfile.uid))
              ? () => {
                  const match = storeMatches.find((m) => m.users.includes(sharedProfile.uid));
                  router.push(`/chat?match=${match ? match.id : ""}`);
                  dismissSharedProfile();
                }
              : undefined
          }
        />
      )}

      {/* Shared link couldn't be resolved */}
      {sharedLookupFailed && !sharedProfile && (
        <div className="fixed left-1/2 top-4 z-[60] w-max max-w-[90vw] -translate-x-1/2 border border-rose-500/20 bg-white px-4 py-2.5 text-[11px] font-medium text-rose-700 shadow-xl">
          This shared profile isn&apos;t available right now.
        </div>
      )}

      {/* Match Animation */}
      {matchAnimation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm animate-in fade-in duration-300">
          <div className="text-center bg-white p-8 max-w-sm mx-4 rounded-3xl shadow-2xl">
            <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center bg-gradient-to-br from-rose-400 to-pink-500 rounded-full shadow-lg shadow-rose-500/30">
              <Heart size={38} className="text-white animate-pulse" fill="currentColor" />
            </div>
            <h2 className="text-2xl font-bold mb-1 text-primary">{t("itsAMatch")}</h2>
            <p className="text-xs text-primary-muted mb-4">{t("matchedWith", { name: matchedProfile?.fullName || "" })}</p>

            {/* Free Tier Monthly Matches Info */}
            {storeProfile?.planTier === "free" && (
              <div className="mb-4 p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-800 font-medium flex items-center justify-between">
                <span>Free Monthly Matches:</span>
                <span className="font-bold">
                  {Math.min(
                    storeMatches.filter((m) => {
                      if (!m.createdAt) return false;
                      const d = new Date(m.createdAt);
                      const now = new Date();
                      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
                    }).length + 1,
                    3
                  )} / 3 Used
                </span>
              </div>
            )}

            <div className="flex flex-col gap-2">
              <button
                onClick={() => {
                  setMatchAnimation(false);
                  if (matchedProfile) {
                    router.push(`/chat?match=${[user.uid, matchedProfile.uid].sort().join("_")}`);
                  }
                }}
                className="w-full py-3 text-xs font-bold uppercase tracking-wider text-white bg-gradient-to-r from-emerald-500 to-teal-600 hover:opacity-95 transition-all rounded-xl shadow-md"
              >
                Send Message
              </button>
              <button
                onClick={() => setMatchAnimation(false)}
                className="w-full py-2.5 text-xs font-semibold text-primary/60 hover:bg-primary/5 transition-all rounded-xl"
              >
                {t("keepSwiping")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Monthly free match limit reached */}
      {limitOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={() => setLimitOpen(false)}>
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl text-center" onClick={(e) => e.stopPropagation()}>
            <div className="w-14 h-14 mx-auto rounded-full bg-amber-50 text-amber-500 flex items-center justify-center mb-3">
              <Flame size={24} className="text-amber-500" />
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
    </div>
  );
}

function ActionButton({
  icon,
  label,
  onClick,
  big,
  disabled,
  className,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  big?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`flex items-center justify-center rounded-full transition-all duration-200 hover:scale-105 active:scale-95 disabled:opacity-40 disabled:hover:scale-100 ${
        big ? "h-13 w-13 sm:h-14 sm:w-14" : "h-10 w-10 sm:h-11 sm:w-11"
      } ${className}`}
    >
      {icon}
    </button>
  );
}
