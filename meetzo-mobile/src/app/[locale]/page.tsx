"use client";

import { useState, useEffect, useCallback, useRef, type ReactNode } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { useFiltersStore, FILTER_HEIGHT_MIN, FILTER_HEIGHT_MAX } from "@/lib/filters";
import { discoverProfiles, getLastDiscoverError, recordSwipe, rewindSwipe, getSwipeRewindState, getMatches, sendCompliment, ensureDailyLikesReset, ensureSuperLikesReset, getProfile } from "@/lib/database";
import { playSound } from "@/lib/sound";
import { isPremiumActive } from "@/lib/plans";
import SwipeCard, { type SwipeCardRef } from "@/components/SwipeCard";
import ProfileDetailSheet from "@/components/ProfileDetailSheet";
import { Loading } from "@/components/Loading";
import { Heart, X, Star, Zap, Flame, MessageSquareHeart, SlidersHorizontal, Send, Loader2, Users, RotateCcw } from "lucide-react";
import type { UserProfile } from "@/types/profile";
import { getApiUrl } from "@/lib/api";

export default function DiscoverPage() {
  const router = useRouter();
  const t = useTranslations("discover");
  const te = useTranslations("error");
  const tn = useTranslations("nav");
  const tc = useTranslations("common");
  const tchat = useTranslations("chat");
  const locale = useLocale();
  const searchParams = useSearchParams();
  const { user, loading: authLoading, needsOnboarding } = useAuth();
  const { filters, adoptSession } = useFiltersStore();
  const { 
    profile: storeProfile, 
    setDiscoveredProfiles, 
    removeDiscoveredProfile, 
    setHasLoadedDiscover,
    matches: storeMatches, 
    setMatches, 
    updateProfile: updateStoreProfile 
  } = useAppStore();
  const [profiles, setProfiles] = useState<UserProfile[]>(() => useAppStore.getState().discoveredProfiles);
  const [lastPassedProfile, setLastPassedProfile] = useState<UserProfile | null>(null);
  const [rewinding, setRewinding] = useState(false);
  const swipeGeneration = useRef(0);
  const [loading, setLoading] = useState<boolean>(() => {
    const s = useAppStore.getState();
    return !s.hasLoadedDiscover && s.discoveredProfiles.length === 0;
  });
  const [profileSeeded, setProfileSeeded] = useState(false);
  const hasProfilesRef = useRef(useAppStore.getState().discoveredProfiles.length > 0);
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
  const topCardRef = useRef<SwipeCardRef | null>(null);
  const [swipeReset, setSwipeReset] = useState(0);
  const resetSwipeCard = useCallback(() => setSwipeReset((n) => n + 1), []);

  // Shared-profile popup: /?profile=<uid> opens the shared profile as a popup
  // on top of the deck (share links + deep links).
  const sharedUid = searchParams.get("profile");
  const [sharedProfile, setSharedProfile] = useState<UserProfile | null>(null);
  const [sharedLookupFailed, setSharedLookupFailed] = useState(false);

  // Transient inline error for blocked swipes (e.g. zero super-like balance)
  // instead of reusing the premium upsell modal for a plain "nothing to
  // spend" state.
  const [swipeError, setSwipeError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  useEffect(() => { swipeGeneration.current += 1; setLastPassedProfile(null); }, [user?.uid]);
  useEffect(() => {
    let active = true;
    const generation = swipeGeneration.current;
    if (!user?.uid) return () => { active = false; };
    void (async () => {
      const state = await getSwipeRewindState();
      if (!active || !state?.canRewind || !state.targetUid) return;
      const profile = await getProfile(state.targetUid, true);
      if (active && swipeGeneration.current === generation && profile?.uid === state.targetUid) setLastPassedProfile(profile);
    })();
    return () => { active = false; };
  }, [user?.uid]);
  const swipeErrorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showSwipeError = useCallback((message: string) => {
    setSwipeError(message);
    if (swipeErrorTimer.current) clearTimeout(swipeErrorTimer.current);
    swipeErrorTimer.current = setTimeout(() => setSwipeError(null), 3500);
  }, []);
  useEffect(() => () => {
    if (swipeErrorTimer.current) clearTimeout(swipeErrorTimer.current);
  }, []);

  // Quota counters belong to the server. Whatever it just reported is pushed
  // into the local copy so the header counter, the deck gating and the upsell
  // modal all agree with the balance that was actually spent.
  const applyQuotaCounters = useCallback((result: { likesRemaining?: number | null; superLikesRemaining?: number | null }) => {
    const patch: Partial<UserProfile> = {};
    if (typeof result.likesRemaining === "number") patch.likesRemaining = result.likesRemaining;
    if (typeof result.superLikesRemaining === "number") patch.superLikesRemaining = result.superLikesRemaining;
    if (Object.keys(patch).length > 0) updateStoreProfile(patch);
  }, [updateStoreProfile]);

  // Ask the API for the real balance — used when a swipe was refused or its
  // response never arrived, so an optimistic decrement can't drift.
  const refreshQuota = useCallback(async () => {
    if (!user) return;
    try {
      const fresh = await getProfile(user.uid, true);
      if (fresh) applyQuotaCounters(fresh);
    } catch {
      // Keep the optimistic copy; the next profile read corrects it.
    }
  }, [user, applyQuotaCounters]);

  // Stable scalar profile values to prevent infinite re-render loops
  const profileUid = storeProfile?.uid;

  // Adopt this account's session narrowing. "Looking for" and the age range are
  // NOT seeded into the filters any more: they are profile fields, the profile
  // page edits them, and /api/discover reads them off the account every request
  // — so a profile change reaches the deck without any client-side mirroring.
  useEffect(() => {
    if (!profileUid) return;
    adoptSession(profileUid);
    setProfileSeeded(true);
    void ensureDailyLikesReset(profileUid);
    void ensureSuperLikesReset(profileUid);
  }, [profileUid, adoptSession]);

  // The cached deck is only reusable while nothing it was fetched for has
  // changed. Session filters AND the profile's own "Looking for" / age range
  // decide the result, so those four inputs form the signature; a filter change
  // or a profile edit forces a real fetch instead of replaying stale cards.
  const deckSignature = JSON.stringify({
    uid: profileUid ?? null,
    lookingFor: storeProfile?.lookingFor ?? null,
    ageMin: storeProfile?.ageMin ?? null,
    ageMax: storeProfile?.ageMax ?? null,
    filters,
  });
  const fetchedForSignature = useRef<string | null>(null);
  const lastDeckFull = useRef(false);

  const loadProfiles = useCallback(async (force = false) => {
    if (!user || !profileUid) return;
    // If not forcing a refresh and we already have cached profiles for this
    // exact deck, reuse them instantly!
    const cached = useAppStore.getState().discoveredProfiles;
    if (!force && cached.length > 0 && fetchedForSignature.current === deckSignature) {
      setProfiles(cached);
      setLoading(false);
      return;
    }
    if (!hasProfilesRef.current) setLoading(true);
    try {
      const isFreeUser = !isPremiumActive(storeProfile);

      // Location modes are exclusive: Nearby (my country OR my location) or
      // Global (anywhere). Only ONE restriction applies at a time —
      // "My Country" must NOT also apply the distance radius (that was a bug:
      // default 50km made whole-country browsing return almost nothing).
      const global = !isFreeUser && filters.anywhere;
      const selectedCountry = filters.country || storeProfile?.country || undefined;
      const myCountry = !global && filters.locationTarget === "country" && Boolean(selectedCountry);
      const effectiveCountry = myCountry ? selectedCountry : undefined;
      const effectiveDistance = !global && !myCountry ? filters.distance : undefined;
      const targetCountries = global && filters.countries && filters.countries.length > 0 ? filters.countries : undefined;

      // Height is only sent when the member narrowed it: the default range is
      // "any height", and sending 140–210 would exclude profiles with no height.
      const heightNarrowed = filters.heightMin > FILTER_HEIGHT_MIN || filters.heightMax < FILTER_HEIGHT_MAX;

      const results = await discoverProfiles(user.uid, {
        maxDistanceKm: effectiveDistance,
        country: effectiveCountry,
        countries: targetCountries,
        verifiedOnly: filters.verifiedOnly,
        activeRecently: filters.activeRecently,
        heightMin: heightNarrowed ? filters.heightMin : undefined,
        heightMax: heightNarrowed ? filters.heightMax : undefined,
        interests: filters.interests,
        preferences: filters.preferences,
      }, 20, 12_000);

      setProfiles(results);
      lastDeckFull.current = results.length >= 20;
      setLoadError(results.length === 0 && Boolean(getLastDiscoverError()));
      setDiscoveredProfiles(results);
      setHasLoadedDiscover(true);
      // Only a completed fetch may claim the cache: a failed one has to be
      // retried against the network, not replayed from stale cards.
      fetchedForSignature.current = deckSignature;
    } catch {
      if (!hasProfilesRef.current) setProfiles([]);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [user, profileUid, filters, storeProfile, deckSignature, setDiscoveredProfiles, setHasLoadedDiscover]);

  useEffect(() => {
    if (!authLoading && !user) {
      // A shared profile link works for new visitors too: after sign-in they
      // return to this exact URL and the popup opens over the deck.
      if (sharedUid) {
        router.push(`/auth?returnUrl=${encodeURIComponent(`/${locale}?profile=${encodeURIComponent(sharedUid)}`)}`);
        return;
      }
      router.push("/auth");
      return;
    }
    if (!authLoading && user && profileUid && profileSeeded && !needsOnboarding) {
      void loadProfiles();
    }
  }, [authLoading, user, profileUid, profileSeeded, needsOnboarding, loadProfiles, router, sharedUid, locale]);

  // Pull the next page before the stack empties. One top-up per full fetch:
  // a pool smaller than the page cannot trigger an endless refetch loop.
  useEffect(() => {
    if (authLoading || !user || loading || needsOnboarding) return;
    if (profiles.length > 3 || !lastDeckFull.current) return;
    lastDeckFull.current = false;
    void loadProfiles(true);
  }, [profiles.length, authLoading, user, loading, needsOnboarding, loadProfiles]);

  // Fetch the shared profile once the visitor is signed in. Goes through
  // database.ts (apiFetch → the API worker) — the site origin has no
  // /api/profile route, so a getApiUrl fetch would 404.
  useEffect(() => {
    if (!user || !sharedUid || sharedUid === user.uid) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await getProfile(sharedUid, true);
        if (cancelled) return;
        if (data?.uid) setSharedProfile(data);
        else setSharedLookupFailed(true);
      } catch {
        if (!cancelled) setSharedLookupFailed(true);
      }
    })();
    return () => { cancelled = true; };
  }, [user, sharedUid]);

  // Close the shared popup and strip ?profile= from the URL so it doesn't
  // reopen on the next app start.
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

  const myNameRef = useRef("Someone");
  useEffect(() => {
    myNameRef.current = storeProfile?.fullName || "Someone";
  }, [storeProfile?.fullName]);

  const swipeProfile = useCallback(async (target: UserProfile, action: "like" | "pass" | "super_like") => {
    if (!user) return;

    // Super Likes are paid: Premium gets a weekly allowance, and top-up packs
    // work for free accounts too, so only block when both are exhausted.
    if (
      action === "super_like" &&
      !isPremiumActive(storeProfile) &&
      (storeProfile?.superLikesRemaining ?? 0) <= 0
    ) {
      showSwipeError("Super Likes need a pack or Premium. Buy a top-up pack or upgrade for 5 every week.");
      resetSwipeCard();
      setDetailProfile(null);
      return;
    }

    // Zero super-like balance must never hit the server — fail fast with an
    // explicit message so the card doesn't silently stay on screen.
    if (action === "super_like" && (storeProfile?.superLikesRemaining ?? 0) <= 0) {
      showSwipeError("No Super Likes left this week. They refresh weekly — or grab a Super Like pack in the store.");
      resetSwipeCard();
      setDetailProfile(null);
      return;
    }

    if (action === "like" && !isPremiumActive(storeProfile) && (storeProfile?.likesRemaining ?? 10) <= 0) {
      showSwipeError("You're out of daily likes. Free tier includes 10 likes per day (resets daily) — upgrade for unlimited likes.");
      resetSwipeCard();
      setDetailProfile(null);
      return;
    }

    if (action === "like" && !isPremiumActive(storeProfile) && typeof storeProfile?.likesRemaining === "number") {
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
        applyQuotaCounters(result);
        if (typeof result.likesRemaining !== "number" && typeof result.superLikesRemaining !== "number") await refreshQuota();
        if (/super ?like/i.test(result.error || "")) {
          // Super-like limits get an inline notice only — the monthly
          // match-limit modal copy does not apply to them.
          showSwipeError(result.error || "No Super Likes left this week. Upgrade to keep standing out.");
        } else {
          setLimitOpen(true);
        }
        resetSwipeCard();
        setDetailProfile(null);
        return;
      }
      if (!result.success) {
        // Nothing was recorded (or the response was lost). Reconcile with the
        // server and leave the card on screen so the user can retry.
        await refreshQuota();
        showSwipeError("Couldn't send that swipe. Check your connection and try again.");
        resetSwipeCard();
        return;
      }

      applyQuotaCounters(result);

      if (result.matched) {
        playSound("match");
        void user.getIdToken().then((idToken) =>
          fetch(getApiUrl("/api/push"), {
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
      showSwipeError("Couldn't send that swipe. Check your connection and try again.");
      resetSwipeCard();
      return;
    }

    swipeGeneration.current += 1;
    setLastPassedProfile(action === "pass" ? target : null);
    setProfiles((prev) => prev.filter((p) => p.uid !== target.uid));
    removeDiscoveredProfile(target.uid);
    setDetailProfile(null);
    setComplimentOpen(false);
    setComplimentText("");
  }, [user, setMatches, updateStoreProfile, storeProfile, showSwipeError, removeDiscoveredProfile, applyQuotaCounters, refreshQuota, resetSwipeCard]);

  const undoLastPass = useCallback(async () => {
    if (!user || !lastPassedProfile || rewinding) return;
    setRewinding(true);
    const result = await rewindSwipe(lastPassedProfile.uid);
    if (!result.success) {
      if (["rewind_not_latest_pass", "rewind_profile_unavailable", "rewind_account_unavailable", "unauthorized", "invalid_target"].includes(result.code || "")) {
        setLastPassedProfile(null);
      }
      showSwipeError(result.code === "rewind_limit_reached" ? t("rewindLimit") : t("rewindFailed"));
      setRewinding(false);
      return;
    }
    swipeGeneration.current += 1;
    setLastPassedProfile(null);
    setDetailProfile(null);
    setComplimentOpen(false);
    setComplimentText("");
    setLoadError(false);
    await loadProfiles(true);
    if (getLastDiscoverError()) {
      setProfiles((current) => [...current.filter((profile) => profile.uid !== lastPassedProfile.uid), lastPassedProfile]);
      const cached = useAppStore.getState().discoveredProfiles;
      setDiscoveredProfiles([...cached.filter((profile) => profile.uid !== lastPassedProfile.uid), lastPassedProfile]);
    }
    setRewinding(false);
  }, [user, lastPassedProfile, rewinding, showSwipeError, t, loadProfiles, setDiscoveredProfiles]);

  // Like the shared profile from its popup. Mirrors the deck's like path
  // (limits, push, match splash) but never touches the visible card stack.
  const likeSharedProfile = useCallback(async () => {
    if (!user || !sharedProfile) return;
    const target = sharedProfile;

    if (!isPremiumActive(storeProfile) && (storeProfile?.likesRemaining ?? 10) <= 0) {
      showSwipeError("You're out of daily likes. Free tier includes 10 likes per day (resets daily) — upgrade for unlimited likes.");
      return;
    }
    if (!isPremiumActive(storeProfile) && typeof storeProfile?.likesRemaining === "number") {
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
        applyQuotaCounters(result);
        if (typeof result.likesRemaining !== "number" && typeof result.superLikesRemaining !== "number") await refreshQuota();
        if (/super ?like/i.test(result.error || "")) {
          showSwipeError(result.error || "No Super Likes left this week. Upgrade to keep standing out.");
        } else {
          setLimitOpen(true);
        }
        return;
      }
      if (!result.success) {
        await refreshQuota();
        showSwipeError("Couldn't send that like. Check your connection and try again.");
        return;
      }

      applyQuotaCounters(result);

      swipeGeneration.current += 1;
      setLastPassedProfile(null);
      setProfiles((prev) => prev.filter((p) => p.uid !== target.uid));
      removeDiscoveredProfile(target.uid);

      if (result.matched) {
        playSound("match");
        void user.getIdToken().then((idToken) =>
          fetch(getApiUrl("/api/push"), {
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
  }, [user, sharedProfile, storeProfile, setMatches, updateStoreProfile, showSwipeError, dismissSharedProfile, removeDiscoveredProfile, applyQuotaCounters, refreshQuota]);

  const handleSwipe = useCallback(async (action: "like" | "pass" | "super_like", _note?: string) => {
    if (!user || profiles.length === 0) return;
    // The detail sheet's buttons act on the profile being viewed, not on the
    // top card behind it.
    const target = detailProfile ?? profiles[profiles.length - 1];
    await swipeProfile(target, action);
  }, [user, profiles, detailProfile, swipeProfile]);

  const handleActionButtonSwipe = useCallback((action: "like" | "pass" | "super_like") => {
    if (topCardRef.current) {
      topCardRef.current.swipe(action);
    } else {
      void handleSwipe(action);
    }
  }, [handleSwipe]);

  // Super Like fired from the top bar's like-actions popup. Two paths:
  // 1. Already on Discover → the event fires immediately.
  // 2. Navigated here from another route → the flag waits for the top card.
  useEffect(() => {
    const consumePendingSuperLike = () => {
      let pending = false;
      try { pending = sessionStorage.getItem("meetzo_pending_super_like") === "1"; } catch { /* private mode */ }
      if (!pending || !user || profiles.length === 0) return;
      try { sessionStorage.removeItem("meetzo_pending_super_like"); } catch { /* ignore */ }
      handleActionButtonSwipe("super_like");
    };
    window.addEventListener("meetzo-super-like", consumePendingSuperLike);
    consumePendingSuperLike();
    return () => window.removeEventListener("meetzo-super-like", consumePendingSuperLike);
  }, [user, profiles, handleActionButtonSwipe]);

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
      setComplimentError(t("composeEmpty"));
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
          fetch(getApiUrl("/api/push"), {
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
      removeDiscoveredProfile(complimentTarget.uid);
      setComplimentOpen(false);
      setComplimentTarget(null);
      setComplimentText("");
    } catch (err) {
      console.error("Compliment failed:", err);
      setComplimentError(err instanceof Error ? err.message : t("complimentSendFailed"));
    } finally {
      setComplimentSending(false);
    }
  };

  // The deck came back empty. This opens the sheet instead of quietly rewriting
  // what the member chose: widening is their decision, made in front of them.
  // Age and "Looking for" are no longer in here — they are profile settings, so
  // the Profile action next to this one is where they are changed now.
  const handleExpandSearch = () => {
    window.dispatchEvent(new Event("open-filters"));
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

  const [profileWaitExpired, setProfileWaitExpired] = useState(false);

  // Watchdog: profile seeding must never hang the screen. If the seed effect
  // never runs (or runs in a broken order), force the flag after 10s so the
  // normal load/error gates take over.
  useEffect(() => {
    const timer = setTimeout(() => setProfileSeeded(true), 4_000);
    return () => clearTimeout(timer);
  }, []);

  // Absolute safety net: the deck spinner can NEVER outlive this watchdog,
  // even if an awaited promise wedges (dead socket, hung WebView, slow
  // worker). After 7s we drop the loader and fall through to the empty
  // state, which has its own Refresh button.
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setLoading(false), 7_000);
    return () => clearTimeout(timer);
  }, [loading]);

  // Give the profile up to 12 seconds (background auto-retries run meanwhile)
  // before showing the connection error. Cached profiles render instantly, so
  // this only affects genuinely-first loads on a slow network.
  useEffect(() => {
    if (authLoading || storeProfile) {
      setProfileWaitExpired(false);
      return;
    }
    const timer = setTimeout(() => setProfileWaitExpired(true), 12000);
    return () => clearTimeout(timer);
  }, [authLoading, storeProfile]);

  if (authLoading) {
    return null;
  }

  // If user is not authenticated or needs onboarding, they will be redirected.
  if (!user || needsOnboarding) {
    return null;
  }

  if (!profileSeeded && storeProfile) {
    return null;
  }

  if (!storeProfile && !authLoading) {
    // Still waiting for profile to load — show nothing, not error
    if (!profileWaitExpired) {
      return null;
    }
    return (
      <div className="flex-1 min-h-0 w-full flex flex-col items-center justify-center px-4 text-center bg-surface">
        <div className="w-16 h-16 bg-rose-500/10 rounded-full flex items-center justify-center mx-auto mb-2">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-rose-500"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
        </div>
        <h3 className="text-lg font-bold text-gray-900 mb-2">{t("connectionError")}</h3>
        <p className="text-sm text-gray-500 max-w-xs mx-auto mb-6">
          {t("connectionErrorDesc")}
        </p>
        <button 
          onClick={() => window.location.reload()} 
          className="px-6 py-2.5 bg-primary text-white rounded-full font-bold shadow-sm hover:shadow-md transition-all active:scale-95 flex items-center gap-2 mx-auto"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
          {tc("retry")}
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex-1 min-h-0 w-full flex items-center justify-center bg-surface">
        <Loading label={t("finding")} size="lg" />
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="flex-1 min-h-0 w-full overflow-hidden flex flex-col bg-surface">
      {/* Card Stack - Fills Screen Vertically */}
      <div className="min-h-0 flex-1 px-3 sm:px-4 pt-1 sm:pt-2 pb-1 flex items-center justify-center">
        <div className="relative h-full min-h-0 w-full max-w-[440px] md:max-w-[460px] mx-auto">
          {profiles.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center rounded-3xl border border-primary/[0.07] bg-surface px-8 text-center">
              {/* One mark, one headline, one line of reason, one primary
                  action. The old version stacked three full-width buttons of
                  nearly equal weight inside a frosted panel, so nothing said
                  which to press; this is the hierarchy every deck app uses
                  when there is genuinely nothing to show. */}
              <span className="mb-6 flex h-14 w-14 items-center justify-center rounded-full border border-primary/10 text-primary/35">
                <Users size={22} strokeWidth={1.6} />
              </span>
              <h3 className="font-serif text-[19px] font-bold leading-tight tracking-tight text-primary">
                {loadError ? te("title") : t("noMoreProfiles")}
              </h3>
              <p className="mt-2 max-w-[16rem] text-[12.5px] leading-relaxed text-primary-muted">
                {loadError ? te("description") : t("noMoreProfilesDesc")}
              </p>

              <button
                onClick={handleExpandSearch}
                className="mt-7 flex w-full max-w-[15rem] items-center justify-center gap-2 rounded-full bg-primary px-5 py-3 text-[12px] font-semibold uppercase tracking-[0.12em] text-white transition-colors hover:bg-primary/90"
              >
                <SlidersHorizontal size={14} strokeWidth={2} />
                <span>{tn("filters")}</span>
              </button>

              {/* Two quiet text actions instead of a second and third button:
                  a reload, and the profile, where the age range and
                  "Looking for" that decide most of the deck actually live. */}
              <div className="mt-4 flex items-center justify-center gap-3 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-primary-muted">
                <button
                  onClick={() => void loadProfiles(true)}
                  className="flex items-center gap-1.5 transition-colors hover:text-primary"
                >
                  <RotateCcw size={12} strokeWidth={2} />
                  {t("refresh")}
                </button>
                <span aria-hidden className="h-3 w-px bg-primary/15" />
                <button
                  onClick={() => router.push("/profile")}
                  className="transition-colors hover:text-primary"
                >
                  {tn("profile")}
                </button>
              </div>
            </div>
          ) : (
            profiles.slice(-3).map((p, index, arr) => {
              const isTop = index === arr.length - 1;
              const stackIndex = arr.length - 1 - index;
              return (
                <SwipeCard
                  key={p.uid}
                  ref={isTop ? topCardRef : null}
                  profile={p}
                  onSwipe={handleSwipe}
                  isTop={isTop}
                  stackIndex={stackIndex}
                  onTap={() => setDetailProfile(p)}
                  resetSignal={swipeReset}
                />
              );
            })
          )}
        </div>
      </div>

      {/* Action Buttons — Sits right above bottom tab bar */}
      {swipeError && (
        <div className="shrink-0 px-6 pb-1">
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 shadow-sm">
            <X size={14} className="mt-0.5 shrink-0 text-rose-500" />
            <p className="text-[11px] font-semibold leading-snug text-rose-700">{swipeError}</p>
          </div>
        </div>
      )}

      {(profiles.length > 0 || lastPassedProfile) && (
        <div className="shrink-0 flex items-center justify-center gap-3 sm:gap-4 pt-1.5 pb-[calc(4.25rem+env(safe-area-inset-bottom))] lg:pb-3 max-w-md mx-auto w-full px-3">
          {lastPassedProfile && (
            <ActionButton
              icon={<RotateCcw size={18} strokeWidth={2.3} />}
              label={t("rewindAction")}
              onClick={() => void undoLastPass()}
              disabled={rewinding}
              className="h-11 w-11 bg-white text-violet-600 shadow-[0_4px_12px_rgba(139,92,246,0.15)] hover:scale-105 active:scale-90 border border-violet-100"
            />
          )}
          {profiles.length > 0 && (
            <>
              {/* Pass */}
              <ActionButton
                icon={<X size={22} strokeWidth={2.5} />}
                label={t("actionPass")}
                onClick={() => handleActionButtonSwipe("pass")}
                className="h-13 w-13 bg-white text-rose-500 shadow-[0_4px_14px_rgba(244,63,94,0.18)] hover:scale-105 active:scale-90 border border-rose-100"
              />

              {/* Compliment / Direct Message */}
              <ActionButton
                icon={<MessageSquareHeart size={19} strokeWidth={2.2} />}
                label={t("compliment")}
                onClick={() => profiles[profiles.length - 1] && handleOpenCompliment(profiles[profiles.length - 1])}
                className="h-11 w-11 bg-white text-purple-600 shadow-[0_4px_12px_rgba(147,51,234,0.15)] hover:scale-105 active:scale-90 border border-purple-100"
              />

              {/* Super Like */}
              <ActionButton
                icon={<Star size={19} strokeWidth={2.5} />}
                label={t("actionSuperLike")}
                onClick={() => handleActionButtonSwipe("super_like")}
                className="h-11 w-11 bg-white text-blue-500 shadow-[0_4px_12px_rgba(59,130,246,0.15)] hover:scale-105 active:scale-90 border border-blue-100"
              />

              {/* Like */}
              <ActionButton
                icon={<Heart size={26} strokeWidth={2.5} fill="currentColor" />}
                label={t("like")}
                onClick={() => handleActionButtonSwipe("like")}
                className="h-15 w-15 bg-gradient-to-tr from-emerald-500 to-teal-400 text-white shadow-[0_6px_20px_rgba(16,185,129,0.35)] hover:scale-105 active:scale-90"
              />

              {/* Boost / Premium */}
              <ActionButton
                icon={<Zap size={19} strokeWidth={2.5} />}
                label={t("actionBoost")}
                onClick={() => router.push("/premium")}
                className="h-11 w-11 bg-white text-amber-500 shadow-[0_4px_12px_rgba(245,158,11,0.15)] hover:scale-105 active:scale-90 border border-amber-100"
              />
            </>
          )}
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
                  <h3 className="text-sm font-bold text-primary">{t("sendCompliment")}</h3>
                  <p className="text-[10px] text-primary-muted">{t("complimentTo", { name: complimentTarget.fullName })}</p>
                </div>
              </div>
              <button
                onClick={() => setComplimentOpen(false)}
                aria-label={tc("close")}
                className="p-1.5 text-primary-muted hover:text-primary rounded-full"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <p className="text-xs text-primary/70 mb-3">
              {t("complimentLead")}
            </p>

            <textarea
              value={complimentText}
              onChange={(e) => setComplimentText(e.target.value)}
              placeholder={t("complimentPlaceholder")}
              maxLength={160}
              rows={3}
              className="w-full text-xs p-3 rounded-xl border border-primary/20 focus:border-purple-500 focus:outline-none resize-none mb-2"
            />

            <div className="flex items-center justify-between text-[10px] text-primary-muted mb-4">
              <span>{t("charsLeft", { count: 160 - complimentText.length })}</span>
              <span>{t("sendsAsSuperLike")}</span>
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
                {tc("cancel")}
              </button>
              <button
                onClick={() => void handleSendCompliment()}
                disabled={complimentSending || complimentText.trim().length === 0}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold text-white bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 rounded-xl shadow-md transition-all disabled:opacity-50"
              >
                {complimentSending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                <span>{complimentSending ? t("sending") : tc("send")}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Profile Detail Sheet */}
      <ProfileDetailSheet
        profile={detailProfile || profiles[profiles.length - 1] || { uid: "", fullName: "", photos: [] } as unknown as UserProfile}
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
          {t("sharedProfileUnavailable")}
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
            {!isPremiumActive(storeProfile) && (
              <div className="mb-4 p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-800 font-medium flex items-center justify-between">
                <span>{t("freeMonthlyMatchesLabel")}</span>
                <span className="font-bold">
                  {t("monthlyUsed", {
                    count: Math.min(
                      storeMatches.filter((m) => {
                        if (!m.createdAt) return false;
                        const d = new Date(m.createdAt);
                        const now = new Date();
                        return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
                      }).length + 1,
                      3
                    ),
                  })}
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
                {tchat("sendMessage")}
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
  disabled,
  className,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`flex items-center justify-center rounded-full transition-all duration-200 disabled:opacity-40 disabled:scale-100 ${className}`}
    >
      {icon}
    </button>
  );
}
