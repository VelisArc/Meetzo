"use client";

import { useState, useRef, useEffect } from "react";
import { useLocale, useTranslations } from "next-intl";
import { motion, AnimatePresence } from "framer-motion";
import {
  X, MapPin, Briefcase, CheckCircle, Heart, Star, MessageCircle,
  ChevronLeft, ChevronRight, Crown, GraduationCap, Flag, Loader2,
  Ruler, Wine, Cigarette, Dumbbell, Moon, Baby, Vote, Church, Globe,
  Sparkles, Languages as LanguagesIcon, Calendar, Ban, Share2, Check, ThumbsDown, ThumbsUp, Bookmark, BookmarkCheck,
} from "lucide-react";
import type { UserProfile } from "@/types/profile";
import { apiFetch, submitReport, recordProfileView, blockUser, unblockUser, getBlockedUsers, getLikeState, getSavedProfileStatus, setSavedProfile, removeSavedProfile } from "@/lib/database";
import { recordProductMetric } from "@/lib/productMetrics";
import { useAppStore } from "@/lib/store";
import { useHardwareBack } from "@/lib/hardwareBack";
import { labelKey } from "@/lib/labelKeys";
import { formatDistance, useDistanceUnit } from "@/lib/distance";
import { formatProfileLocation } from "@/lib/profileLocation";
import { getRecentActiveStatus } from "@/lib/lastSeen";
import ProfileImage from "@/components/ProfileImage";
import ProfileUid from "@/components/ProfileUid";

const REPORT_REASON_KEYS = [
  "fakeProfile", "inappropriatePhotos", "harassment", "scam", "underage", "other",
];

interface ProfileDetailSheetProps {
  profile: UserProfile;
  isOpen: boolean;
  onClose: () => void;
  onLike?: () => void;
  onPass?: () => void;
  onSuperLike?: () => void;
  onMessage?: () => void;
  currentUid?: string;
  matched?: boolean;
}

const LIFESTYLE_FIELDS: { key: keyof UserProfile; labelKey: string }[] = [
  { key: "drinking", labelKey: "drinking" },
  { key: "smoking", labelKey: "smoking" },
  { key: "exercise", labelKey: "exercise" },
  { key: "diet", labelKey: "diet" },
  { key: "chronotype", labelKey: "schedule" },
  { key: "kids", labelKey: "kids" },
  { key: "religion", labelKey: "religion" },
  { key: "politics", labelKey: "politics" },
];

function lifestyleMatchLabel(my: UserProfile, profile: UserProfile, key: keyof UserProfile): string | null {
  const myVal = my[key] as unknown as string | null | undefined;
  const theirVal = profile[key] as unknown as string | null | undefined;
  if (!myVal || !theirVal) return null;
  // Skip "prefer not to say" — never an interesting match signal.
  if (myVal === "prefer_not_to_say" || theirVal === "prefer_not_to_say") return null;
  if (myVal !== theirVal) return null;
  return myVal;
}

export default function ProfileDetailSheet({
  profile, isOpen, onClose, onLike, onPass, onSuperLike, onMessage, currentUid, matched = false,
}: ProfileDetailSheetProps) {
  const [photoIndex, setPhotoIndex] = useState(0);
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [reportDetails, setReportDetails] = useState("");
  const [reporting, setReporting] = useState(false);
  const [reportDone, setReportDone] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const [showBlockConfirm, setShowBlockConfirm] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [likeState, setLikeState] = useState<{ iLiked: boolean; likedMe: boolean } | null>(null);
  const [compatibilityFeedback, setCompatibilityFeedback] = useState<"useful" | "not_useful" | null>(null);
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [savingProfileUid, setSavingProfileUid] = useState("");
  const [saveProfileError, setSaveProfileError] = useState("");
  const sheetRef = useRef<HTMLDivElement>(null);
  const startY = useRef(0);
  const currentY = useRef(0);
  const { profile: myProfile } = useAppStore();
  useHardwareBack(isOpen, onClose);
  const locale = useLocale();
  const td = useTranslations("profileDetail");
  const ta = useTranslations("activity");
  const tl = useTranslations("labels");
  const tr = useTranslations("report");
  const tc = useTranslations("common");
  const tChat = useTranslations("chat");
  const distanceUnit = useDistanceUnit();
  const memberUid = currentUid || myProfile?.uid || "";
  const profileUidRef = useRef(profile.uid);
  profileUidRef.current = profile.uid;

  useEffect(() => {
    let active = true;
    setProfileSaved(false);
    setSaveProfileError("");
    if (!isOpen || !memberUid || memberUid === profile.uid) return () => { active = false; };
    void getSavedProfileStatus(profile.uid).then((saved) => {
      if (active) setProfileSaved(saved);
    }).catch(() => { /* The user can still save; the PUT is idempotent. */ });
    return () => { active = false; };
  }, [isOpen, memberUid, profile.uid]);

  const toggleSavedProfile = async () => {
    const targetUid = profile.uid;
    if (savingProfileUid === targetUid || !memberUid || memberUid === targetUid) return;
    const next = !profileSaved;
    setSavingProfileUid(targetUid);
    setSaveProfileError("");
    try {
      if (next) await setSavedProfile(targetUid);
      else await removeSavedProfile(targetUid);
      if (profileUidRef.current === targetUid) setProfileSaved(next);
      if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("meetzo:saved-profiles-changed", { detail: { uid: targetUid, saved: next } }));
    } catch (error) {
      if (profileUidRef.current === targetUid) setSaveProfileError(error instanceof Error ? error.message : tc("retry"));
    } finally {
      setSavingProfileUid((current) => current === targetUid ? "" : current);
    }
  };

  const handleShareProfile = async () => {
    if (!profile) return;
    const shareOrigin = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online").replace(/\/$/, "");
    // The shared web deck opens in the current language, not always /en.
    const shareUrl = `${shareOrigin}/${locale}?profile=${encodeURIComponent(profile.uid)}`;
    const shareData = {
      title: td("shareTitle", { name: profile.fullName }),
      text: td("shareText", { name: profile.fullName }),
      url: shareUrl,
    };
    try {
      if (typeof navigator.share === "function") {
        await navigator.share(shareData);
      } else {
        await navigator.clipboard.writeText(`${shareData.text} ${shareUrl}`);
        setShareCopied(true);
        setTimeout(() => setShareCopied(false), 2000);
      }
    } catch {
      // share cancelled
    }
  };

  const photos = profile.photos?.length > 0 ? profile.photos : [];
  const locationLabel = formatProfileLocation(profile);
  const hasMultiplePhotos = photos.length > 1;
  const activeStatus = getRecentActiveStatus(profile.lastSeenAt);
  const activeStatusLabel = activeStatus
    ? activeStatus.kind === "online"
      ? tChat("online")
      : activeStatus.kind === "justNow"
        ? tChat("lastSeenJustNow")
        : activeStatus.kind === "minutes"
          ? tChat("lastSeenMinutesAgo", { count: activeStatus.count })
          : tChat("lastSeenHoursAgo", { count: activeStatus.count })
    : null;

  const mutualInterests = (myProfile?.interests && profile?.interests)
    ? profile.interests.filter((i) => myProfile.interests.includes(i))
    : [];

  useEffect(() => {
    if (isOpen && currentUid && profile?.uid && currentUid !== profile.uid) {
      void recordProfileView(currentUid, profile.uid);
      void recordProductMetric("profile_view", profile.uid, currentUid);
    }
  }, [isOpen, currentUid, profile?.uid]);

  useEffect(() => {
    if (!isOpen || !currentUid || !profile?.uid || currentUid === profile.uid) {
      setCompatibilityFeedback(null);
      return;
    }
    let cancelled = false;
    void apiFetch(`/api/compatibility/feedback?targetUid=${encodeURIComponent(profile.uid)}`)
      .then(async (response) => response.ok ? response.json() as Promise<{ feedback?: "useful" | "not_useful" | null }> : null)
      .then((result) => { if (!cancelled) setCompatibilityFeedback(result?.feedback || null); })
      .catch(() => { if (!cancelled) setCompatibilityFeedback(null); });
    return () => { cancelled = true; };
  }, [isOpen, currentUid, profile?.uid]);

  const submitCompatibilityFeedback = async (feedback: "useful" | "not_useful") => {
    if (!currentUid || feedbackBusy) return;
    setFeedbackBusy(true);
    try {
      const response = await apiFetch("/api/compatibility/feedback", {
        method: "POST",
        body: JSON.stringify({ targetUid: profile.uid, feedback }),
      });
      if (!response.ok) throw new Error("feedback failed");
      setCompatibilityFeedback(feedback);
      void recordProductMetric("compatibility_feedback", profile.uid, currentUid);
    } catch (error) {
      console.warn("compatibility feedback failed:", error);
    } finally {
      setFeedbackBusy(false);
    }
  };

  useEffect(() => {
    if (!isOpen || !currentUid || !profile?.uid || currentUid === profile.uid) return;
    let cancelled = false;
    void (async () => {
      const blockedList = await getBlockedUsers(currentUid);
      if (!cancelled) setBlocked(blockedList.some((b) => b.uid === profile.uid));
    })();
    return () => { cancelled = true; };
  }, [isOpen, currentUid, profile?.uid]);

  // Like state drives the action bar: a user I already liked gets NO
  // accept/like options; a user who liked me gets ONLY accept.
  useEffect(() => {
    if (!isOpen || !currentUid || !profile?.uid || currentUid === profile.uid) {
      setLikeState(null);
      return;
    }
    let cancelled = false;
    void getLikeState(profile.uid).then((state) => {
      if (!cancelled) setLikeState(state);
    });
    return () => { cancelled = true; };
  }, [isOpen, currentUid, profile?.uid]);

  const toggleBlock = async () => {
    if (!currentUid) return;
    setBlocking(true);
    try {
      if (blocked) await unblockUser(profile.uid);
      else await blockUser(profile.uid);
      setBlocked((prev) => !prev);
    } catch (err) {
      console.error("toggleBlock failed:", err);
    }
    setBlocking(false);
  };

  // Real match computation — uses actual profile fields
  const commonInterests = (myProfile?.interests || []).filter((i) => (profile.interests || []).includes(i));
  const commonFavorites = (myProfile?.favorites || []).filter((f) => (profile.favorites || []).includes(f));
  const sharedLanguages = (myProfile?.languages || []).filter((l) => (profile.languages || []).includes(l));

  // Lifestyle compatibility: only actual matches (both have same non-evasive answer)
  const lifestyleCompatibility: { label: string; value: string }[] = [];
  if (myProfile) {
    for (const field of LIFESTYLE_FIELDS) {
      const matchedValue = lifestyleMatchLabel(myProfile, profile, field.key);
      if (matchedValue) {
        lifestyleCompatibility.push({
          label: td(field.labelKey as never) as string,
          value: tl(labelKey(matchedValue) as never) as string,
        });
      }
    }
  }

  // Does the profile actually fit the user's chosen criteria?
  // Age only counts as a match when the gender criteria matches too —
  // never show "Age matches" for someone outside the user's looking-for.
  const criteriaMatches: string[] = [];
  if (myProfile?.lookingFor) {
    const myLookingFor = myProfile.lookingFor;
    const genderMatches =
      (myLookingFor === "everyone") ||
      (myLookingFor === "man" && profile.gender === "man") ||
      (myLookingFor === "woman" && profile.gender === "woman");
    if (genderMatches) {
      criteriaMatches.push(td("lookingFor", { value: tl(labelKey(myLookingFor) as never) as string }));
      if (myProfile.ageMin != null && profile.age != null && profile.age >= myProfile.ageMin &&
          myProfile.ageMax != null && profile.age <= myProfile.ageMax) {
        criteriaMatches.push(td("ageRange", { min: String(myProfile.ageMin), max: String(myProfile.ageMax) }));
      }
    }
  }

  const hasMatchInfo =
    commonInterests.length > 0 ||
    commonFavorites.length > 0 ||
    sharedLanguages.length > 0 ||
    lifestyleCompatibility.length > 0 ||
    criteriaMatches.length > 0;

  const nextPhoto = (e: React.MouseEvent) => { e.stopPropagation(); if (photoIndex < photos.length - 1) setPhotoIndex(photoIndex + 1); };
  const prevPhoto = (e: React.MouseEvent) => { e.stopPropagation(); if (photoIndex > 0) setPhotoIndex(photoIndex - 1); };
  const handleTouchStart = (e: React.TouchEvent) => { startY.current = e.touches[0].clientY; };
  const handleTouchMove = (e: React.TouchEvent) => {
    currentY.current = e.touches[0].clientY;
    if (currentY.current - startY.current > 120) onClose();
  };

  const genderEmoji = profile.gender === "man" ? "♂" : profile.gender === "woman" ? "♀" : profile.gender === "non_binary" ? "⚧" : "◉";

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />

          <motion.div
            ref={sheetRef}
            className="fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] bg-surface rounded-t-3xl overflow-hidden flex flex-col shadow-2xl"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 30, stiffness: 350 }}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
          >
            <div className="flex justify-center pt-3 pb-1">
              <div className="w-10 h-1 bg-primary/15 rounded-full" />
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-6 scroll-pb-24">
              {/* Photo Section */}
              <div className="relative mx-3 rounded-2xl overflow-hidden bg-primary/5 shadow-lg" style={{ aspectRatio: "3/4", maxHeight: "55vh" }}>
                {photos.length > 0 ? (
                  <ProfileImage src={photos[photoIndex]} alt={`${profile.fullName} ${photoIndex + 1}`} fill className="w-full h-full object-cover" fallbackText={profile.fullName} />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <span className="text-7xl text-primary/15 font-bold">{profile.fullName[0]}</span>
                  </div>
                )}

                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/10" />

                {hasMultiplePhotos && photoIndex > 0 && (
                  <button onClick={prevPhoto} aria-label={td("prevPhoto")} className="absolute left-2 top-1/2 -translate-y-1/2 w-9 h-9 bg-black/40 backdrop-blur-sm rounded-full flex items-center justify-center text-white/90 hover:bg-black/60 transition-all shadow-lg">
                    <ChevronLeft size={18} aria-hidden="true" />
                  </button>
                )}
                {hasMultiplePhotos && photoIndex < photos.length - 1 && (
                  <button onClick={nextPhoto} aria-label={td("nextPhoto")} className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 bg-black/40 backdrop-blur-sm rounded-full flex items-center justify-center text-white/90 hover:bg-black/60 transition-all shadow-lg">
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                )}

                {hasMultiplePhotos && (
                  <div className="absolute top-3 left-1/2 -translate-x-1/2 flex gap-1.5">
                    {photos.map((_, i) => (
                      <button key={i} onClick={(e) => { e.stopPropagation(); setPhotoIndex(i); }} className={`h-1.5 rounded-full transition-all duration-300 ${i === photoIndex ? "bg-white w-5" : "bg-white/50 w-1.5"}`} />
                    ))}
                  </div>
                )}

                {/* Top action row: compact grouped Report & Block in the left corner, close on the right */}
                <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between z-10">
                  <div className="flex items-center bg-black/40 backdrop-blur-md rounded-full p-0.5 border border-white/10 shadow-lg">
                    {/* Report */}
                    <button
                      onClick={() => { setShowReport(true); setReportDone(false); setReportReason(""); setReportDetails(""); }}
                      className="flex items-center gap-1 text-[9px] font-bold text-white/90 hover:text-white hover:bg-white/20 px-2 py-0.5 rounded-full transition-all"
                      title={td("reportProfile")}
                    >
                      <Flag size={9} className="text-rose-400" />
                      <span>{tr("report")}</span>
                    </button>

                    {/* Divider */}
                    {currentUid !== profile.uid && (
                      <div className="w-px h-2.5 bg-white/20 mx-0.5" />
                    )}

                    {/* Block */}
                    {currentUid !== profile.uid && (
                      <button
                        onClick={() => {
                          if (blocked) {
                            void toggleBlock();
                          } else {
                            setShowBlockConfirm(true);
                          }
                        }}
                        disabled={blocking}
                        className={`flex items-center gap-1 text-[9px] font-bold px-2 py-0.5 rounded-full transition-all disabled:opacity-50 ${
                          blocked
                            ? "text-emerald-400 hover:text-emerald-300 hover:bg-white/20"
                            : "text-white/90 hover:text-white hover:bg-white/20"
                        }`}
                        title={td("blockProfile")}
                      >
                        <Ban size={9} className={blocked ? "text-emerald-400" : "text-rose-400"} />
                        <span>{blocking ? tc("loading") : blocked ? tc("unblocked") : tc("block")}</span>
                      </button>
                    )}
                  </div>

                  <button
                    onClick={onClose}
                    className="w-7 h-7 bg-black/40 backdrop-blur-md border border-white/10 rounded-full flex items-center justify-center text-white/90 hover:text-white hover:bg-black/60 transition-all shadow-lg shrink-0"
                    title="Close"
                  >
                    <X size={14} />
                  </button>
                </div>

                {/* Name Overlay */}
                <div className="absolute bottom-0 left-0 right-0 p-4">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-2xl font-bold text-white drop-shadow-lg">
                      {profile.fullName}{profile.age ? `, ${profile.age}` : ""}
                    </h2>
                    {profile.gender && <span className="text-xl text-white/90 drop-shadow" title={tl(labelKey(profile.gender) as never) as string}>{genderEmoji}</span>}
                    {profile.verified === "verified" && (
                      <div className="flex h-5 w-5 items-center justify-center bg-blue-500 rounded-full shrink-0 shadow-sm">
                        <CheckCircle size={12} className="text-white" strokeWidth={3} />
                      </div>
                    )}
                    {profile.planTier !== "free" && (
                      <div className="flex h-5 w-5 items-center justify-center bg-amber-500 rounded-full shrink-0 shadow-sm">
                        <Crown size={10} className="text-white" strokeWidth={2.5} />
                      </div>
                    )}
                    {activeStatus && activeStatusLabel && (
                      <span
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold backdrop-blur-sm ${
                          activeStatus.kind === "online"
                            ? "bg-emerald-500/25 text-emerald-100 ring-1 ring-emerald-400/50"
                            : "bg-black/40 text-white/90 ring-1 ring-white/20"
                        }`}
                      >
                        <span className="relative flex h-1.5 w-1.5 shrink-0">
                          {activeStatus.kind === "online" && (
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-75" />
                          )}
                          <span
                            className={`relative inline-flex h-1.5 w-1.5 rounded-full ${
                              activeStatus.kind === "online" ? "bg-emerald-400" : "bg-emerald-300/80"
                            }`}
                          />
                        </span>
                        <span className="whitespace-nowrap">{activeStatusLabel}</span>
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-white/80 text-sm mt-1 flex-wrap">
                    {locationLabel && (
                      <div className="flex items-center gap-1.5">
                        <MapPin size={13} />
                        <span>{locationLabel}</span>
                      </div>
                    )}
                    {profile.distanceKm != null && (
                      <span className="text-white/60">· {formatDistance(profile.distanceKm, distanceUnit)}</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Profile Details */}
              <div className="px-5 py-5 space-y-5">
                {memberUid && !blocked && <ProfileUid uid={profile.uid} canSendGift={memberUid !== profile.uid} />}
                {/* Mutual Interests Banner */}
                {mutualInterests.length > 0 && (
                  <div className="p-3.5 bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent rounded-2xl flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm">
                      <Sparkles size={16} />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-primary">
                        ✨ {mutualInterests.length} Mutual Interest{mutualInterests.length > 1 ? "s" : ""}
                      </h4>
                      <p className="text-[11px] text-primary-muted mt-0.5">
                        You both like <strong className="text-primary">{mutualInterests.join(", ")}</strong>
                      </p>
                    </div>
                  </div>
                )}

                {/* Bio */}
                {profile.bio && (
                  <div>
                    <p className="text-[10px] font-medium text-primary-muted uppercase tracking-wider mb-2">{td("bio")}</p>
                    <p className="text-sm text-primary leading-relaxed whitespace-pre-wrap">{profile.bio}</p>
                  </div>
                )}

                {profile.voiceIntroUrl && (
                  <div className="rounded-2xl border border-violet-100 bg-violet-50/60 p-3">
                    <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-violet-800">{td("voiceIntroduction")}</p>
                    {profile.voiceIntroMime?.startsWith("video/")
                      ? <video controls playsInline src={profile.voiceIntroUrl} className="max-h-72 w-full rounded-xl bg-black" />
                      : <audio controls src={profile.voiceIntroUrl} className="w-full" />}
                  </div>
                )}

                {/* Quick Info Grid — all onboarding fields */}
                <div className="grid grid-cols-2 gap-2.5">
                  {profile.occupation && <InfoCard icon={<Briefcase size={13} />} label={td("work")} value={profile.occupation} />}
                  {profile.education && <InfoCard icon={<GraduationCap size={13} />} label={td("education")} value={profile.education} />}
                  {profile.height && <InfoCard icon={<Ruler size={13} />} label={td("height")} value={`${profile.height}cm`} />}
                  {profile.exercise && profile.exercise !== "sometimes" && (
                    <InfoCard icon={<Dumbbell size={13} />} label={td("exercise")} value={tl(labelKey(profile.exercise) as never) as string} />
                  )}
                  {profile.diet && profile.diet !== "omnivore" && (
                    <InfoCard icon={<Sparkles size={13} />} label={td("diet")} value={tl(labelKey(profile.diet) as never) as string} />
                  )}
                  {profile.chronotype && profile.chronotype !== "unsure" && (
                    <InfoCard icon={<Moon size={13} />} label={td("schedule")} value={tl(labelKey(profile.chronotype) as never) as string} />
                  )}
                  {profile.smoking && profile.smoking !== "prefer_not_to_say" && (
                    <InfoCard icon={<Cigarette size={13} />} label={td("smoking")} value={tl(labelKey(profile.smoking) as never) as string} />
                  )}
                  {profile.drinking && profile.drinking !== "prefer_not_to_say" && (
                    <InfoCard icon={<Wine size={13} />} label={td("drinking")} value={tl(labelKey(profile.drinking) as never) as string} />
                  )}
                  {profile.kids && profile.kids !== "not_sure" && (
                    <InfoCard icon={<Baby size={13} />} label={td("kids")} value={tl(labelKey(profile.kids) as never) as string} />
                  )}
                  {profile.religion && profile.religion !== "prefer_not_to_say" && (
                    <InfoCard icon={<Church size={13} />} label={td("religion")} value={tl(labelKey(profile.religion) as never) as string} />
                  )}
                  {profile.politics && profile.politics !== "not_political" && (
                    <InfoCard icon={<Vote size={13} />} label={td("politics")} value={tl(labelKey(profile.politics) as never) as string} />
                  )}
                  {/* Aries used to be excluded because the API handed every
                      unanswered profile "aries" as a default. It no longer
                      does, so a real Aries gets shown like any other sign. */}
                  {profile.zodiac && (
                    <InfoCard icon={<Calendar size={13} />} label={td("zodiac")} value={tl(labelKey(profile.zodiac) as never) as string} />
                  )}
                  {profile.ethnicity && profile.ethnicity !== "prefer_not_to_say" && (
                    <InfoCard icon={<Globe size={13} />} label={td("ethnicity")} value={tl(labelKey(profile.ethnicity) as never) as string} />
                  )}
                </div>

                {/* Languages */}
                {profile.languages && profile.languages.length > 0 && (
                  <Section icon={<LanguagesIcon size={14} />} title={td("languages")}>
                    <div className="flex flex-wrap gap-1.5">
                      {profile.languages.map((lang) => (
                        <span key={lang} className="px-3 py-1 text-xs font-medium bg-primary/5 text-primary rounded-full">
                          {tl(labelKey(lang) as never) as string}
                        </span>
                      ))}
                    </div>
                  </Section>
                )}

                {/* Interests */}
                {profile.interests && profile.interests.length > 0 && (
                  <Section icon={<Heart size={14} />} title={td("interests")}>
                    <div className="flex flex-wrap gap-1.5">
                      {profile.interests.map((interest) => (
                        <span key={interest} className="px-3 py-1 text-xs font-medium bg-primary/5 text-primary rounded-full">
                          {interest}
                        </span>
                      ))}
                    </div>
                  </Section>
                )}

                {/* Favorites */}
                {profile.favorites && profile.favorites.length > 0 && (
                  <Section icon={<Star size={14} />} title={td("favorites")}>
                    <div className="flex flex-wrap gap-1.5">
                      {profile.favorites.map((fav) => (
                        <span key={fav} className="px-3 py-1 text-xs font-medium bg-amber-50 text-amber-700 rounded-full">
                          {fav}
                        </span>
                      ))}
                    </div>
                  </Section>
                )}

                {/* Why this match — real data with clear sections */}
                <div>
                  <p className="text-sm font-bold text-primary mb-3 flex items-center gap-2">
                    <Heart size={16} className="text-rose-500" fill="currentColor" />
                    {td("whyThisMatch")}
                  </p>

                  {hasMatchInfo ? (
                    <div className="space-y-3">
                      {/* Common interests */}
                      {commonInterests.length > 0 && (
                        <div>
                          <p className="text-[10px] font-medium text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full inline-block mb-2">{td("commonInterests")}</p>
                          <div className="flex flex-wrap gap-1.5">
                            {commonInterests.map((i) => (
                              <span key={i} className="px-3 py-1 text-xs font-semibold bg-amber-50 text-amber-700 rounded-full">{i}</span>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Common favorites */}
                      {commonFavorites.length > 0 && (
                        <div>
                          <p className="text-[10px] font-medium text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full inline-block mb-2">{td("commonFavorites")}</p>
                          <div className="flex flex-wrap gap-1.5">
                            {commonFavorites.map((f) => (
                              <span key={f} className="px-3 py-1 text-xs font-semibold bg-rose-50 text-rose-700 rounded-full">{f}</span>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Shared lifestyle */}
                      {lifestyleCompatibility.length > 0 && (
                        <div>
                          <p className="text-[10px] font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full inline-block mb-2">{td("lifestyleMatch")}</p>
                          <div className="flex flex-wrap gap-1.5">
                            {lifestyleCompatibility.map((m) => (
                              <span key={m.label} className="px-3 py-1 text-xs font-semibold bg-emerald-50 text-emerald-700 rounded-full">{m.label}: {m.value}</span>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Shared languages */}
                      {sharedLanguages.length > 0 && (
                        <div>
                          <p className="text-[10px] font-medium text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full inline-block mb-2">{td("languages")}</p>
                          <div className="flex flex-wrap gap-1.5">
                            {sharedLanguages.map((l) => (
                              <span key={l} className="px-3 py-1 text-xs font-semibold bg-blue-50 text-blue-700 rounded-full">{tl(labelKey(l) as never) as string}</span>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Matches criteria */}
                      {criteriaMatches.length > 0 && (
                        <div>
                          <p className="text-[10px] font-medium text-primary bg-primary/10 px-2 py-0.5 rounded-full inline-block mb-2">{td("matchesCriteria")}</p>
                          <div className="flex flex-wrap gap-1.5">
                            {criteriaMatches.map((c) => (
                              <span key={c} className="px-3 py-1 text-xs font-semibold bg-primary/5 text-primary rounded-full">{c}</span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-primary-muted italic">{td("noMatchInfo")}</p>
                  )}
                  <p className="mt-3 text-[10px] leading-relaxed text-gray-500">{td("reasonsIntro")}</p>
                  {currentUid && currentUid !== profile.uid && <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="mr-1 text-[11px] text-gray-600">{td("reasonsUseful")}</span>
                    <button type="button" disabled={feedbackBusy} onClick={() => void submitCompatibilityFeedback("useful")} aria-pressed={compatibilityFeedback === "useful"} className={`inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-[11px] font-semibold ${compatibilityFeedback === "useful" ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-gray-200 text-gray-600"}`}><ThumbsUp size={13} />{td("useful")}</button>
                    <button type="button" disabled={feedbackBusy} onClick={() => void submitCompatibilityFeedback("not_useful")} aria-pressed={compatibilityFeedback === "not_useful"} className={`inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-[11px] font-semibold ${compatibilityFeedback === "not_useful" ? "border-rose-300 bg-rose-50 text-rose-800" : "border-gray-200 text-gray-600"}`}><ThumbsDown size={13} />{td("notUseful")}</button>
                    {compatibilityFeedback && <span className="text-[10px] text-emerald-700">{td("reasonsSaved")}</span>}
                  </div>}
                </div>

                <div className="h-4" />
              </div>
            </div>

            {/* Report Modal */}
            <AnimatePresence>
              {showReport && (
                <motion.div
                  className="absolute inset-0 z-10 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setShowReport(false)}
                >
                  <motion.div
                    className="w-full max-w-sm bg-white rounded-2xl p-5 shadow-2xl"
                    initial={{ scale: 0.95, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.95, opacity: 0 }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-base font-bold text-primary">{tr("reportUser", { name: profile.fullName })}</h3>
                      <button onClick={() => setShowReport(false)} className="p-1.5 text-primary-muted hover:text-primary rounded-full hover:bg-primary/5">
                        <X size={16} />
                      </button>
                    </div>

                    {reportDone ? (
                      <div className="text-center py-6">
                        <Flag size={28} className="mx-auto text-emerald-500 mb-2" />
                        <p className="text-sm font-semibold text-primary mb-1">{tr("reportSubmitted")}</p>
                        <p className="text-xs text-primary-muted">{tr("reportSubmittedDesc")}</p>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap gap-1.5 mb-4">
                          {REPORT_REASON_KEYS.map((key) => {
                            const reason = tr(key);
                            return (
                              <button key={key} onClick={() => setReportReason(reason)} className={`px-3 py-1.5 text-xs font-medium rounded-full border transition-all ${reportReason === reason ? "border-rose-500 bg-rose-50 text-rose-600" : "border-primary/15 text-primary-muted hover:border-primary/40"}`}>
                                {reason}
                              </button>
                            );
                          })}
                        </div>
                        <textarea value={reportDetails} onChange={(e) => setReportDetails(e.target.value)} rows={3} maxLength={500} placeholder={tr("addDetails")} className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-gray-400 resize-none mb-4" />
                        <button
                          onClick={async () => {
                            if (!reportReason) return;
                            if (!currentUid || currentUid === profile.uid) return;
                            setReporting(true);
                            try {
                              await submitReport({ reporterUid: currentUid, reportedUid: profile.uid, reason: reportReason, details: reportDetails });
                              void recordProductMetric("report_submitted", profile.uid, currentUid);
                              setReportDone(true);
                            } catch (err) {
                              console.error("Report failed:", err);
                            }
                            setReporting(false);
                          }}
                          disabled={!reportReason || reporting || !currentUid}
                          className="w-full py-3 text-sm font-semibold text-white bg-rose-500 hover:bg-rose-600 rounded-xl transition-all disabled:opacity-40 flex items-center justify-center gap-2"
                        >
                          {reporting ? <Loader2 size={15} className="animate-spin" /> : <Flag size={15} />}
                          {tr("submitReport")}
                        </button>
                      </>
                    )}
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Block Confirmation Modal (2-Step) */}
            <AnimatePresence>
              {showBlockConfirm && (
                <motion.div
                  className="absolute inset-0 z-20 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setShowBlockConfirm(false)}
                >
                  <motion.div
                    className="w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl text-center"
                    initial={{ scale: 0.95, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.95, opacity: 0 }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="w-14 h-14 mx-auto rounded-full bg-rose-50 text-rose-500 flex items-center justify-center mb-3">
                      <Ban size={26} />
                    </div>
                    <h3 className="text-base font-bold text-gray-900 mb-1.5">
                      Block {profile.fullName}?
                    </h3>
                    <p className="text-xs text-gray-500 mb-6 leading-relaxed">
                      They will not be notified. They will not be able to message you, view your profile, or appear in your recommendations. You can unblock anytime from Settings.
                    </p>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setShowBlockConfirm(false)}
                        className="flex-1 py-2.5 rounded-full text-xs font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors"
                      >
                        {tc("cancel")}
                      </button>
                      <button
                        onClick={async () => {
                          setShowBlockConfirm(false);
                          await toggleBlock();
                        }}
                        disabled={blocking}
                        className="flex-1 py-2.5 rounded-full text-xs font-semibold text-white bg-rose-500 hover:bg-rose-600 transition-colors disabled:opacity-50"
                      >
                        {blocking ? tc("loading") : "Yes, Block User"}
                      </button>
                    </div>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Share Feedback Toast */}
            {shareCopied && (
              <div className="absolute bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 bg-gray-900/90 backdrop-blur-md text-white text-xs font-semibold rounded-full shadow-lg flex items-center gap-1.5 animate-in fade-in slide-in-from-bottom-2 duration-200">
                <Check size={14} className="text-emerald-400" />
                <span>{tc("copied")}</span>
              </div>
            )}

            {/* Fixed Action Buttons */}
            <div className="shrink-0 bg-white/95 backdrop-blur-lg px-5 pt-3 pb-[calc(10px+env(safe-area-inset-bottom))] border-t border-black/5">
              <div className="flex items-center justify-center gap-4 max-w-sm mx-auto">
                {memberUid && memberUid !== profile.uid && (
                  <button
                    type="button"
                    onClick={() => void toggleSavedProfile()}
                    disabled={savingProfileUid === profile.uid}
                    aria-label={profileSaved ? ta("removeSavedProfile") : tc("save")}
                    aria-pressed={profileSaved}
                    title={profileSaved ? ta("removeSavedProfile") : tc("save")}
                    className={`flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-md transition-all duration-200 disabled:opacity-50 ${profileSaved ? "text-amber-600 shadow-amber-500/15" : "text-gray-500 shadow-gray-500/10 hover:bg-amber-50 hover:text-amber-600"}`}
                  >
                    {savingProfileUid === profile.uid ? <Loader2 size={17} className="animate-spin" /> : profileSaved ? <BookmarkCheck size={19} strokeWidth={2.2} /> : <Bookmark size={19} strokeWidth={2} />}
                  </button>
                )}
                {matched ? (
                  <>
                    <div className="flex items-center gap-1.5 px-4 py-2 bg-emerald-50 text-emerald-600 text-xs font-semibold rounded-full">
                      <Heart size={13} fill="currentColor" />
                      {td("matched")}
                    </div>
                    {onMessage && (
                      <button onClick={onMessage} className="flex h-10 w-10 items-center justify-center bg-primary/5 text-primary/70 hover:text-primary hover:bg-primary/10 rounded-full transition-all duration-200 shadow-md shadow-primary/10" title={td("sendMessage")}>
                        <MessageCircle size={18} strokeWidth={2} />
                      </button>
                    )}
                    <button
                      onClick={handleShareProfile}
                      className="flex h-10 w-10 items-center justify-center bg-white text-gray-500 hover:text-gray-700 hover:bg-gray-50 rounded-full transition-all duration-200 shadow-md shadow-gray-500/10"
                      title={td("shareProfile")}
                    >
                      {shareCopied ? <Check size={18} className="text-emerald-500" strokeWidth={2.5} /> : <Share2 size={18} strokeWidth={2} />}
                    </button>
                  </>
                ) : likeState?.iLiked ? (
                  <>
                    <div className="flex items-center gap-1.5 px-4 py-2 bg-emerald-50 text-emerald-600 text-xs font-semibold rounded-full" title={td("likedWaiting")}>
                      <Check size={14} strokeWidth={3} />
                      {td("liked")}
                    </div>
                    <button
                      onClick={handleShareProfile}
                      className="flex h-10 w-10 items-center justify-center bg-white text-gray-500 hover:text-gray-700 hover:bg-gray-50 rounded-full transition-all duration-200 shadow-md shadow-gray-500/10"
                      title={td("shareProfile")}
                    >
                      {shareCopied ? <Check size={18} className="text-emerald-500" strokeWidth={2.5} /> : <Share2 size={18} strokeWidth={2} />}
                    </button>
                  </>
                ) : likeState?.likedMe ? (
                  <>
                    {onLike && (
                      <div className="flex flex-col items-center gap-1">
                        <button
                          onClick={onLike}
                          className="flex h-14 w-14 items-center justify-center bg-gradient-to-br from-emerald-400 to-emerald-500 text-white rounded-full shadow-lg shadow-emerald-500/30 hover:from-emerald-500 hover:to-emerald-600 transition-all duration-200"
                          title={td("accept")}
                        >
                          <Heart size={24} strokeWidth={2.5} fill="currentColor" />
                        </button>
                        <span className="text-[9px] font-bold uppercase tracking-wide text-emerald-600">{td("accept")}</span>
                      </div>
                    )}
                    <div className="flex flex-col items-center gap-1">
                      <button
                        onClick={onPass || onClose}
                        className="flex h-12 w-12 items-center justify-center bg-white text-rose-400 hover:text-rose-500 hover:bg-rose-50 rounded-full transition-all duration-200 shadow-md shadow-rose-500/10"
                        title={tc("cancel")}
                      >
                        <X size={22} strokeWidth={2.5} />
                      </button>
                      <span className="text-[9px] font-bold uppercase tracking-wide text-rose-500">{tc("cancel")}</span>
                    </div>
                    <button
                      onClick={handleShareProfile}
                      className="flex h-10 w-10 items-center justify-center bg-white text-gray-500 hover:text-gray-700 hover:bg-gray-50 rounded-full transition-all duration-200 shadow-md shadow-gray-500/10"
                      title={td("shareProfile")}
                    >
                      {shareCopied ? <Check size={18} className="text-emerald-500" strokeWidth={2.5} /> : <Share2 size={18} strokeWidth={2} />}
                    </button>
                  </>
                ) : (
                  <>
                    {onPass && (
                      <button onClick={onPass} className="flex h-12 w-12 items-center justify-center bg-white text-rose-400 hover:text-rose-500 hover:bg-rose-50 rounded-full transition-all duration-200 shadow-md shadow-rose-500/10" title={td("pass")}>
                        <X size={22} strokeWidth={2.5} />
                      </button>
                    )}
                    {onSuperLike && (
                      <button onClick={onSuperLike} className="flex h-10 w-10 items-center justify-center bg-white text-blue-400 hover:text-blue-500 hover:bg-blue-50 rounded-full transition-all duration-200 shadow-md shadow-blue-500/10" title={td("superLike")}>
                        <Star size={18} strokeWidth={2.5} />
                      </button>
                    )}
                    {onLike && (
                      <button onClick={onLike} className="flex h-14 w-14 items-center justify-center bg-gradient-to-br from-emerald-400 to-emerald-500 text-white rounded-full shadow-lg shadow-emerald-500/30 hover:from-emerald-500 hover:to-emerald-600 transition-all duration-200" title={td("like")}>
                        <Heart size={24} strokeWidth={2.5} fill="currentColor" />
                      </button>
                    )}
                    <button
                      onClick={handleShareProfile}
                      className="flex h-10 w-10 items-center justify-center bg-white text-gray-500 hover:text-gray-700 hover:bg-gray-50 rounded-full transition-all duration-200 shadow-md shadow-gray-500/10"
                      title={td("shareProfile")}
                    >
                      {shareCopied ? <Check size={18} className="text-emerald-500" strokeWidth={2.5} /> : <Share2 size={18} strokeWidth={2} />}
                    </button>
                    {onMessage && (
                      <button onClick={onMessage} className="flex h-10 w-10 items-center justify-center bg-primary/5 text-primary/70 hover:text-primary hover:bg-primary/10 rounded-full transition-all duration-200 shadow-md shadow-primary/10" title={td("sendMessage")}>
                        <MessageCircle size={18} strokeWidth={2} />
                      </button>
                    )}
                  </>
                )}
              </div>
              {saveProfileError && <p role="status" className="mx-auto mt-2 max-w-sm text-center text-[11px] text-rose-600">{saveProfileError}</p>}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

function InfoCard({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
  return (
    <div className="px-3 py-2.5 bg-primary/5 rounded-xl">
      <div className="flex items-center gap-1.5">
        {icon && <span className="text-primary-muted">{icon}</span>}
        <p className="text-[10px] font-medium text-primary-muted uppercase tracking-wider">{label}</p>
      </div>
      <p className="text-xs text-primary font-medium mt-1">{value}</p>
    </div>
  );
}

function Section({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[10px] font-medium text-primary-muted uppercase tracking-wider mb-2 flex items-center gap-1.5">
        {icon}
        {title}
      </p>
      {children}
    </div>
  );
}
