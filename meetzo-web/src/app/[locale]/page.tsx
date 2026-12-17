"use client";

import { useState, useEffect, useCallback, useRef, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { useFiltersStore, defaultFilters, countActiveFilters, getSelectedCountries, FILTER_HEIGHT_MIN, FILTER_HEIGHT_MAX } from "@/lib/filters";
import { discoverProfiles, getLastDiscoverError, recordSwipe, rewindSwipe, getSwipeRewindState, getMatches, sendCompliment, ensureDailyLikesReset, ensureSuperLikesReset, getProfile } from "@/lib/database";
import { playSound } from "@/lib/sound";
import { isPremiumActive } from "@/lib/plans";
import { getApiUrl } from "@/lib/api";
import { formatDistance, useDistanceUnit } from "@/lib/distance";
import SwipeCard from "@/components/SwipeCard";
import ProfileDetailSheet from "@/components/ProfileDetailSheet";
import { Loading } from "@/components/Loading";
import { Heart, X, Star, Zap, Flame, MessageSquareHeart, SlidersHorizontal, Send, Loader2, Users, RotateCcw, Globe, MapPin, Compass } from "lucide-react";
import type { UserProfile } from "@/types/profile";

export default function DiscoverPage() {
  const router = useRouter();
  const t = useTranslations("discover");
  const te = useTranslations("error");
  const tn = useTranslations("nav");
  const tc = useTranslations("common");
  const tf = useTranslations("filters");
  const tchat = useTranslations("chat");
  const distanceUnit = useDistanceUnit();
  const searchParams = useSearchParams();
  const { user, loading: authLoading, needsOnboarding } = useAuth();
  const { filters, adoptSession, applyFilters } = useFiltersStore();
  const { profile: storeProfile, matches: storeMatches, setMatches, updateProfile: updateStoreProfile } = useAppStore();
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [lastPassedProfile, setLastPassedProfile] = useState<UserProfile | null>(null);
  const [rewinding, setRewinding] = useState(false);
  const swipeGeneration = useRef(0);
  // Incremented whenever a swipe is refused so the animated card can snap back
  // into the stack instead of leaving an empty-looking deck.
  const [swipeReset, setSwipeReset] = useState(0);
  const resetSwipeCard = useCallback(() => setSwipeReset((n) => n + 1), []);
  const [loading, setLoading] = useState(true);
  const [profileSeeded, setProfileSeeded] = useState(false);
  // If the profile never loads (API down, network error), stop the spinner
  // after 12s (background auto-retries run meanwhile) and offer a retry
  // instead of an infinite loader.
  const [profileWaitExpired, setProfileWaitExpired] = useState(false);
  useEffect(() => {
    if (authLoading || storeProfile) { setProfileWaitExpired(false); return; }
    const timer = setTimeout(() => setProfileWaitExpired(true), 12000);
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

  // The deck is fetched for exactly these inputs. A heartbeat or quota patch
  // replaces the profile object without changing any of them, and the old
  // dependency list treated that as a filter change — refetching and
  // re-sorting the deck every 45 seconds, often under the member's thumb.
  const deckSignature = JSON.stringify({
    uid: profileUid ?? null,
    lookingFor: storeProfile?.lookingFor ?? null,
    ageMin: storeProfile?.ageMin ?? null,
    ageMax: storeProfile?.ageMax ?? null,
    filters,
  });
  const lastLoadedSignature = useRef<string | null>(null);
  const lastDeckFull = useRef(false);
  const loadSeq = useRef(0);

  const loadProfiles = useCallback(async (force = false) => {
    if (!user || !profileUid) return;
    // Reuse the deck that is already on screen when nothing it was fetched for
    // changed. `force` is the explicit Refresh action.
    if (!force && hasProfilesRef.current && lastLoadedSignature.current === deckSignature) return;
    const seq = ++loadSeq.current;
    // Only show the full-screen loader when the deck is empty. Refreshing
    // after a filter change keeps the current cards visible (no flashing).
    if (!hasProfilesRef.current) setLoading(true);
    try {
      // Global (anywhere: true) is the default across all tiers with no country or
      // radius limit. Country filtering is opt-in from the filter sheet (1 country
      // sends `country`, 2+ countries send `countries`); Nearby sends `maxDistanceKm`.
      const global = filters.anywhere;
      const selectedCountries = getSelectedCountries(filters);
      const countryScope = !global && filters.locationTarget === "country" ? selectedCountries : [];
      const effectiveCountry = countryScope.length === 1 ? countryScope[0] : undefined;
      const targetCountries = countryScope.length > 1 ? countryScope : undefined;
      const effectiveDistance = !global && filters.locationTarget === "location" ? filters.distance : undefined;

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
      });

      // A slow earlier request must never overwrite the newer filter result.
      if (seq !== loadSeq.current) return;
      lastLoadedSignature.current = deckSignature;
      lastDeckFull.current = results.length >= 20;

      // The order the server sent is the order the deck must show.
      //
      // /api/discover does the filtering AND the ranking: it scores every
      // candidate on mutual intent, pins the people who already liked you,
      // reserves slots for paid boosts and re-ranks the head of the list for
      // variety. Re-sorting here threw all of that away — a liked-me profile
      // could be pushed below a boosted stranger, the variety pass was undone,
      // and the web deck ended up a different order from the mobile one for
      // the same account.
      //
      // The sort that used to live here was the "V1 Matching Algorithm",
      // from before the ranker existed: boost first, then distance, then
      // preference overlap. It was a client-side guess at a question the
      // server now answers properly, and the mobile client has never done it.
      //
      // Verified-only and preference filtering are server-side too, so the
      // deck is filtered before the LIMIT — a filter that only ran after the
      // limit used to leave an empty deck next to a full one.

      setProfiles(results);
      setLoadError(results.length === 0 && Boolean(getLastDiscoverError()));
    } catch {
      if (seq === loadSeq.current) {
        setProfiles([]);
        setLoadError(true);
      }
    }
    if (seq === loadSeq.current) setLoading(false);
  }, [user, profileUid, filters, deckSignature]);

  useEffect(() => {
    if (!authLoading && !user) {
      // A shared profile link works for strangers too: after sign-in they
      // return to this exact URL and the popup opens over the deck. The
      // next-intl router prepends the active locale itself, so an href that
      // already carries it produced /en/en/auth (a 404).
      if (sharedUid) {
        const returnUrl = `/?profile=${encodeURIComponent(sharedUid)}`;
        router.push(`/auth?returnUrl=${encodeURIComponent(returnUrl)}`);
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
  }, [authLoading, user, profileUid, profileSeeded, needsOnboarding, loadProfiles, router, sharedUid]);

  // Keep the stack from running dry: when the last few cards are left and the
  // previous fetch came back full, pull the next page. Only one top-up runs
  // per full fetch, so a small pool cannot cause a fetch loop.
  useEffect(() => {
    if (authLoading || !user || loading || needsOnboarding) return;
    if (profiles.length > 3 || !lastDeckFull.current) return;
    lastDeckFull.current = false;
    void loadProfiles(true);
  }, [profiles.length, authLoading, user, loading, needsOnboarding, loadProfiles]);

  // Fetch the shared profile once the visitor is signed in. Goes through
  // database.ts (apiFetch → the API worker) — /api/profile does NOT exist on
  // the web origin, so a same-origin fetch would 404.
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

    if (!isPremiumActive(storeProfile) && (storeProfile?.likesRemaining ?? 10) <= 0) {
      showSwipeError("You're out of daily likes. Free tier includes 10 likes per day (resets daily) — upgrade for unlimited likes.");
      return;
    }
    if (!isPremiumActive(storeProfile) && typeof storeProfile?.likesRemaining === "number") {
      updateStoreProfile({ likesRemaining: Math.max(0, storeProfile.likesRemaining - 1) });
    }

    playSound("swipe_like");
    try {
      const result = await recordSwipe(target.uid, "like");

      if (result.limited) {
        applyQuotaCounters(result);
        if (typeof result.likesRemaining !== "number" && typeof result.superLikesRemaining !== "number") await refreshQuota();
        setLimitOpen(true);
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
      if (result.match) {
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
  }, [user, sharedProfile, storeProfile, setMatches, updateStoreProfile, showSwipeError, dismissSharedProfile, applyQuotaCounters, refreshQuota]);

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
      const result = await recordSwipe(target.uid, action);

      // A refused spend must not remove the card: the profile was never liked,
      // and silently dropping it would hide both the error and the profile.
      if (result.limited) {
        applyQuotaCounters(result);
        if (typeof result.likesRemaining !== "number" && typeof result.superLikesRemaining !== "number") await refreshQuota();
        if (/super ?like/i.test(result.error || "")) {
          showSwipeError(result.error || "No Super Likes left. Buy a top-up pack or unlock Premium.");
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

      setLastPassedProfile(null);
      if (result.match) {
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
    setDetailProfile(null);
    setComplimentOpen(false);
    setComplimentText("");
  }, [user, setMatches, updateStoreProfile, storeProfile, showSwipeError, applyQuotaCounters, refreshQuota, resetSwipeCard]);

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
    if (getLastDiscoverError()) setProfiles((current) => [...current.filter((profile) => profile.uid !== lastPassedProfile.uid), lastPassedProfile]);
    setRewinding(false);
  }, [user, lastPassedProfile, rewinding, showSwipeError, t, loadProfiles]);

  const handleSwipe = useCallback(async (action: "like" | "pass" | "super_like", _note?: string) => {
    if (!user || profiles.length === 0) return;
    // When the detail sheet is open, its Like/Pass buttons act on the profile
    // being viewed — not on whatever card happens to be on top of the stack.
    // They used to disagree whenever a member opened an older card in the deck.
    const target = detailProfile ?? profiles[profiles.length - 1];
    await swipeProfile(target, action);
  }, [user, profiles, detailProfile, swipeProfile]);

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
      setComplimentError(t("composeEmpty"));
      return;
    }
    setComplimentSending(true);
    setComplimentError(null);
    try {
      await sendCompliment(complimentTarget.uid, text);
      // Match notification comes via WebSocket/push; no need to handle here
      setProfiles((prev) => prev.filter((p) => p.uid !== complimentTarget.uid));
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
        <h3 className="mb-2 text-lg font-bold text-gray-900">{t("connectionError")}</h3>
        <p className="mb-6 max-w-xs text-sm text-gray-500">
          {t("connectionErrorDesc")}
        </p>
        <button
          onClick={() => window.location.reload()}
          className="rounded-full bg-primary px-6 py-2.5 text-xs font-semibold text-white transition-all hover:opacity-90"
        >
          {tc("retry")}
        </button>
      </div>
    );
  }

  if (!user) return null;

  const activeFilterCount = countActiveFilters(filters);
  const activeCountryList = getSelectedCountries(filters);
  const scopeLabel = filters.anywhere
    ? tf("modeGlobal")
    : filters.locationTarget === "location"
      ? `${tf("modeNearby")} · ${formatDistance(filters.distance, distanceUnit)}`
      : activeCountryList.length === 1
        ? activeCountryList[0]
        : activeCountryList.length > 1
          ? `${activeCountryList[0]} +${activeCountryList.length - 1}`
          : tf("modeGlobal");

  return (
    <div className="h-full w-full overflow-hidden flex flex-col justify-between select-none">
      {/* Compact Scope & Filter Pill Bar */}
      <div className="shrink-0 flex items-center justify-center gap-1.5 px-3 pt-1.5 pb-1 max-w-sm mx-auto w-full">
        <button
          type="button"
          onClick={handleExpandSearch}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-medium transition-colors ${
            filters.anywhere
              ? "border-primary/12 bg-surface text-primary hover:bg-primary/5"
              : "border-primary/25 bg-primary/8 text-primary hover:bg-primary/12"
          }`}
        >
          {filters.anywhere ? (
            <Globe size={12.5} className="text-primary/80" />
          ) : filters.locationTarget === "location" ? (
            <Compass size={12.5} className="text-primary" />
          ) : (
            <MapPin size={12.5} className="text-primary" />
          )}
          <span className="max-w-[160px] truncate">{scopeLabel}</span>
          {activeFilterCount > 0 && (
            <span className="ml-0.5 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold leading-none text-accent-foreground">
              {activeFilterCount}
            </span>
          )}
        </button>

        {filters.anywhere ? (
          <button
            type="button"
            onClick={handleExpandSearch}
            className="inline-flex items-center gap-1 rounded-full border border-dashed border-primary/20 px-2.5 py-1 text-[11px] font-medium text-primary-muted transition-colors hover:border-primary/40 hover:text-primary"
          >
            <SlidersHorizontal size={11} />
            <span>{tf("country")}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => applyFilters(defaultFilters)}
            className="inline-flex items-center gap-1 rounded-full border border-primary/15 bg-surface px-2.5 py-1 text-[11px] font-medium text-primary-muted transition-colors hover:border-primary/35 hover:text-primary"
          >
            <Globe size={11} />
            <span>{tf("modeGlobal")}</span>
          </button>
        )}
      </div>

      {/* Card Stack */}
      <div className="flex-1 min-h-0 px-3 sm:px-4 pt-1 pb-1 flex items-center justify-center">
        <div className="relative w-full max-w-sm h-full mx-auto" style={{ perspective: "1200px" }}>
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

              {!filters.anywhere && (
                <button
                  type="button"
                  onClick={() => applyFilters({ ...filters, anywhere: true, country: "", countries: [] })}
                  className="mt-2.5 flex w-full max-w-[15rem] items-center justify-center gap-2 rounded-full border border-primary/20 px-5 py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.1em] text-primary transition-colors hover:bg-primary/5"
                >
                  <Globe size={13.5} strokeWidth={2} />
                  <span>{tf("switchToGlobal")}</span>
                </button>
              )}

              {/* Two quiet text actions instead of a second and third button:
                  a reload, and the profile, where the age range and
                  "Looking for" that decide most of the deck actually live. */}
              <div className="mt-4 flex items-center justify-center gap-3 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-primary-muted">
                <button
                  onClick={() => { setLoadError(false); void loadProfiles(true); }}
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
            profiles.slice(-3).map((p, index, arr) => (
              <SwipeCard
                key={p.uid}
                profile={p}
                onSwipe={handleSwipe}
                isTop={index === arr.length - 1}
                onTap={() => setDetailProfile(p)}
                resetSignal={swipeReset}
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

      {(profiles.length > 0 || lastPassedProfile) && (
        <div className="shrink-0 flex items-center justify-center gap-3 sm:gap-4 py-2 pb-2.5 sm:pb-3 max-w-sm mx-auto w-full">
          {lastPassedProfile && (
            <ActionButton
              icon={<RotateCcw size={18} strokeWidth={2.3} />}
              label={t("rewindAction")}
              onClick={() => void undoLastPass()}
              disabled={rewinding}
              className="bg-white text-violet-600 shadow-md shadow-violet-500/10 hover:bg-violet-50 hover:border-violet-300 border border-gray-100"
            />
          )}
          {profiles.length > 0 && (
            <>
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
                label={t("compliment")}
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
                      1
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
