"use client";

import { useState, useRef, useEffect, useMemo } from "react";
import { useTranslations } from "next-intl";
import { motion, useMotionValue, useTransform, type PanInfo } from "framer-motion";
import { MapPin, Briefcase, CheckCircle, Crown, GraduationCap } from "lucide-react";
import type { UserProfile } from "@/types/profile";
import { formatDistance, useDistanceUnit } from "@/lib/distance";
import { formatProfileLocation } from "@/lib/profileLocation";
import { getRecentActiveStatus } from "@/lib/lastSeen";
import ProfileImage from "@/components/ProfileImage";

interface SwipeCardProps {
  profile: UserProfile;
  onSwipe: (action: "like" | "pass" | "super_like") => void;
  isTop: boolean;
  onTap?: () => void;
  browseOnly?: boolean;
  /**
   * Bumped by the deck when a swipe was refused. The card has already been
   * animated off-screen at that point; without a reset it stays there and the
   * deck looks empty even though the parent deliberately kept the profile.
   */
  resetSignal?: number;
}

export default function SwipeCard({ profile, onSwipe, isTop, onTap, browseOnly = false, resetSignal = 0 }: SwipeCardProps) {
  const t = useTranslations("discover");
  const tChat = useTranslations("chat");
  const distanceUnit = useDistanceUnit();
  const locationLabel = formatProfileLocation(profile);
  const activeStatus = useMemo(() => getRecentActiveStatus(profile.lastSeenAt), [profile.lastSeenAt]);
  const activeStatusLabel = activeStatus
    ? activeStatus.kind === "online"
      ? tChat("online")
      : activeStatus.kind === "justNow"
        ? tChat("lastSeenJustNow")
        : activeStatus.kind === "minutes"
          ? tChat("lastSeenMinutesAgo", { count: activeStatus.count })
          : tChat("lastSeenHoursAgo", { count: activeStatus.count })
    : null;
  const [exitX, setExitX] = useState(0);
  // A member whose first upload is gone should still show a face: the deck
  // falls through to the next photo instead of an empty card.
  const [brokenPhotos, setBrokenPhotos] = useState<string[]>([]);
  const constraintsRef = useRef(null);
  const isDragging = useRef(false);
  const didSwipe = useRef(false);

  const photos = useMemo(
    () => (profile.photos && profile.photos.length > 0 ? profile.photos : []),
    [profile.photos]
  );
  const usablePhotos = useMemo(
    () => photos.filter((photo) => photo && !brokenPhotos.includes(photo)),
    [photos, brokenPhotos]
  );
  const deckPhoto = usablePhotos[0] || "";

  const x = useMotionValue(0);
  const rotate = useTransform(x, [-300, 0, 300], [-15, 0, 15]);
  const likeOpacity = useTransform(x, [0, 100], [0, 1]);
  const passOpacity = useTransform(x, [-100, 0], [1, 0]);
  const scale = useTransform(x, [-300, 0, 300], [0.95, 1, 0.95]);

  useEffect(() => {
    didSwipe.current = false;
    setExitX(0);
    setBrokenPhotos([]);
  }, [profile.uid, resetSignal]);

  // Warm the next cards' photos while the current one is on screen, so the face
  // is already in the browser cache when the swipe reveals it.
  useEffect(() => {
    if (typeof window === "undefined") return;
    photos.slice(0, 2).forEach((photo) => {
      if (!photo || photo.startsWith("data:") || photo.startsWith("blob:")) return;
      const preload = new Image();
      preload.decoding = "async";
      preload.src = photo;
    });
  }, [photos]);

  const handleDragStart = () => {
    isDragging.current = true;
  };

  const handleDragEnd = (_: unknown, info: PanInfo) => {
    setTimeout(() => { isDragging.current = false; }, 100);
    const threshold = 80;
    if (info.offset.x > threshold) {
      if (!browseOnly) {
        didSwipe.current = true;
        setExitX(500);
      }
      onSwipe("like");
    } else if (info.offset.x < -threshold) {
      if (!browseOnly) {
        didSwipe.current = true;
        setExitX(-500);
      }
      onSwipe("pass");
    }
  };

  const handleTap = () => {
    if (!isDragging.current && !didSwipe.current) {
      onTap?.();
    }
  };

  // A photo that exhausted its retries is dropped from the deck so the next one
  // can render; when every photo is gone the gradient placeholder takes over.
  const handlePhotoFailed = () => {
    if (!deckPhoto) return;
    setBrokenPhotos((prev) => (prev.includes(deckPhoto) ? prev : [...prev, deckPhoto]));
  };

  return (
    <motion.div
      ref={constraintsRef}
      className={`absolute inset-0 ${isTop ? "z-10" : "z-0"}`}
      style={{ x, rotate, scale }}
      drag={isTop ? "x" : false}
      dragConstraints={{ left: 0, right: 0 }}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      animate={{ x: exitX }}
      transition={{ type: "spring", damping: 25, stiffness: 300 }}
      onClick={handleTap}
    >
      <div className="relative h-full w-full overflow-hidden bg-surface rounded-3xl shadow-2xl shadow-primary/10">
        {/* Profile Image - Full Cover */}
        <div className="absolute inset-0">
          {deckPhoto ? (
            <ProfileImage
              src={deckPhoto}
              alt={profile.fullName}
              fill
              priority={isTop}
              sizes="100vw"
              className="w-full h-full object-cover"
              fallbackText={profile.fullName}
              fallbackClassName="w-full h-full bg-gradient-to-br from-primary/20 to-primary/5 flex items-center justify-center text-7xl font-bold text-primary/20"
              onFinalError={handlePhotoFailed}
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-primary/20 to-primary/5 flex items-center justify-center">
              <span className="text-7xl font-bold text-primary/20">{profile.fullName[0]}</span>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />
        </div>

        {/* Swipe Indicators */}
        {isTop && (
          <>
            <motion.div
              className="absolute top-8 left-6 border-[3px] border-emerald-400 px-4 py-1.5 -rotate-12"
              style={{ opacity: likeOpacity }}
            >
              <span className="text-2xl font-black text-emerald-400 tracking-wider">{t("like")}</span>
            </motion.div>
            <motion.div
              className="absolute top-8 right-6 border-[3px] border-rose-400 px-4 py-1.5 rotate-12"
              style={{ opacity: passOpacity }}
            >
              <span className="text-2xl font-black text-rose-400 tracking-wider">{t("nope")}</span>
            </motion.div>
          </>
        )}

        {/* Photo Count */}
        {(profile.photos || []).length > 1 && (
          <div className="absolute top-4 right-4 flex gap-1">
            {(profile.photos || []).slice(0, 5).map((_, i) => (
              <div key={i} className={`h-1 rounded-full transition-all ${i === 0 ? "w-4 bg-white" : "w-1 bg-white/40"}`} />
            ))}
          </div>
        )}

        {/* Profile Info Overlay */}
        <div className="absolute bottom-0 left-0 right-0 p-4 pb-4 sm:p-5 sm:pb-5 bg-gradient-to-t from-black/85 via-black/40 to-transparent text-white">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-1">
            <h2 className="text-xl sm:text-2xl font-bold text-white leading-tight" style={{ textShadow: "0 2px 12px rgba(0,0,0,0.5)" }}>
              {profile.fullName}{profile.age ? `, ${profile.age}` : ""}
            </h2>
            {profile.verified === "verified" && (
              <div className="flex h-4.5 w-4.5 items-center justify-center bg-blue-500 rounded-full shrink-0 shadow-sm">
                <CheckCircle size={11} className="text-white" strokeWidth={3} />
              </div>
            )}
            {profile.planTier !== "free" && (
              <div className="flex h-4.5 w-4.5 items-center justify-center bg-amber-500 rounded-full shrink-0 shadow-sm">
                <Crown size={10} className="text-white" strokeWidth={2.5} />
              </div>
            )}
            {activeStatus && activeStatusLabel && (
              <span
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold backdrop-blur-sm ${
                  activeStatus.kind === "online"
                    ? "bg-emerald-500/25 text-emerald-100 ring-1 ring-emerald-400/50"
                    : "bg-black/35 text-white/90 ring-1 ring-white/20"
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

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-white/80 text-xs sm:text-sm">
            {profile.occupation && (
              <div className="flex items-center gap-1">
                <Briefcase size={12} />
                <span>{profile.occupation}</span>
              </div>
            )}
            {profile.education && (
              <div className="flex items-center gap-1">
                <GraduationCap size={12} />
                <span>{profile.education}</span>
              </div>
            )}
            {locationLabel && (
              <div className="flex items-center gap-1">
                <MapPin size={12} />
                <span>{locationLabel}</span>
                {profile.distanceKm != null && (
                  <span className="text-white/70">({formatDistance(profile.distanceKm, distanceUnit)})</span>
                )}
              </div>
            )}
          </div>

          {profile.bio && (
            <p className="mt-1.5 text-xs sm:text-sm text-white/75 line-clamp-2" style={{ textShadow: "0 1px 4px rgba(0,0,0,0.4)" }}>
              {profile.bio}
            </p>
          )}

          {/* Interests Preview */}
          {profile.interests && profile.interests.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {(profile.interests || []).slice(0, 3).map((interest) => (
                <span key={interest} className="px-2 py-0.5 text-[9px] sm:text-[10px] font-medium bg-white/15 backdrop-blur-sm text-white/90 rounded-full">
                  {interest}
                </span>
              ))}
              {profile.interests.length > 3 && (
                <span className="px-2 py-0.5 text-[9px] sm:text-[10px] font-medium bg-white/15 backdrop-blur-sm text-white/70 rounded-full">
                  +{profile.interests.length - 3}
                </span>
              )}
            </div>
          )}

          {/* Tap Hint */}
          {isTop && (
            <p className="mt-2 text-center text-[9px] text-white/40 uppercase tracking-[0.2em]">{t("tapToView")}</p>
          )}
        </div>
      </div>
    </motion.div>
  );
}
