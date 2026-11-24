"use client";

import { useState, useRef, useEffect, useMemo, forwardRef, useImperativeHandle, useCallback } from "react";
import { useTranslations } from "next-intl";
import { motion, useMotionValue, useTransform, animate, type PanInfo } from "framer-motion";
import { MapPin, Briefcase, CheckCircle, Crown, GraduationCap, Info, ChevronRight, ChevronLeft } from "lucide-react";
import type { UserProfile } from "@/types/profile";
import { formatDistance, useDistanceUnit } from "@/lib/distance";
import { formatProfileLocation } from "@/lib/profileLocation";
import OptimizedImage from "@/components/OptimizedImage";

export interface SwipeCardRef {
  swipe: (action: "like" | "pass" | "super_like") => void;
}

interface SwipeCardProps {
  profile: UserProfile;
  onSwipe: (action: "like" | "pass" | "super_like") => void;
  isTop: boolean;
  stackIndex?: number;
  onTap?: () => void;
  /** Bumped when a swipe is refused, so the card returns to the stack. */
  resetSignal?: number;
}

const SwipeCard = forwardRef<SwipeCardRef, SwipeCardProps>(function SwipeCard(
  { profile, onSwipe, isTop, stackIndex = 0, onTap, resetSignal = 0 },
  ref
) {
  const t = useTranslations("discover");
  const td = useTranslations("profileDetail");
  const locationLabel = formatProfileLocation(profile);
  const distanceUnit = useDistanceUnit();
  const [photoIndex, setPhotoIndex] = useState(0);
  // Photos whose bytes could not be fetched after retries. A single deleted or
  // refused file must not leave the whole card black when the member uploaded
  // more than one picture.
  const [brokenPhotos, setBrokenPhotos] = useState<string[]>([]);
  const isDragging = useRef(false);
  const isExiting = useRef(false);

  const photos = useMemo(
    () => (profile.photos && profile.photos.length > 0 ? profile.photos : []),
    [profile.photos]
  );
  const usablePhotos = useMemo(
    () => photos.filter((photo) => !brokenPhotos.includes(photo)),
    [photos, brokenPhotos]
  );
  const safePhotoIndex = usablePhotos.length
    ? Math.min(photoIndex, usablePhotos.length - 1)
    : 0;
  const currentPhoto = usablePhotos[safePhotoIndex] || "";

  const x = useMotionValue(0);
  const rotate = useTransform(x, [-300, 0, 300], [-14, 0, 14]);
  const likeOpacity = useTransform(x, [15, 80], [0, 1]);
  const passOpacity = useTransform(x, [-80, -15], [1, 0]);

  useEffect(() => {
    isExiting.current = false;
    isDragging.current = false;
    x.set(0);
    setPhotoIndex(0);
    setBrokenPhotos([]);
  }, [profile.uid, resetSignal, x]);

  // Warm the next cards' first photos while the current card is on screen. When
  // a swipe reveals the next member, their face is already in the WebView cache
  // instead of starting a cold request at exactly that moment.
  useEffect(() => {
    if (typeof window === "undefined") return;
    photos.slice(0, 2).forEach((photo) => {
      if (!photo || photo.startsWith("data:") || photo.startsWith("blob:")) return;
      const preload = new Image();
      preload.decoding = "async";
      preload.src = photo;
    });
  }, [photos]);

  const triggerExit = useCallback(
    (action: "like" | "pass" | "super_like") => {
      if (isExiting.current) return;
      isExiting.current = true;
      const exitDist = typeof window !== "undefined" ? Math.max(window.innerWidth, 600) : 600;
      const targetX = action === "pass" ? -exitDist : exitDist;

      animate(x, targetX, {
        duration: 0.22,
        ease: "easeOut",
        onComplete: () => {
          onSwipe(action);
        },
      });
    },
    [onSwipe, x]
  );

  useImperativeHandle(
    ref,
    () => ({
      swipe: (action) => triggerExit(action),
    }),
    [triggerExit]
  );

  const handleDragStart = () => {
    isDragging.current = true;
  };

  const handleDragEnd = (_: unknown, info: PanInfo) => {
    if (isExiting.current) return;
    const threshold = 85;
    const velocityThreshold = 400;

    if (info.offset.x > threshold || (info.offset.x > 25 && info.velocity.x > velocityThreshold)) {
      triggerExit("like");
    } else if (info.offset.x < -threshold || (info.offset.x < -25 && info.velocity.x < -velocityThreshold)) {
      triggerExit("pass");
    } else {
      animate(x, 0, {
        type: "spring",
        stiffness: 400,
        damping: 30,
      });
      setTimeout(() => {
        isDragging.current = false;
      }, 100);
    }
  };

  const handlePrevPhoto = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isDragging.current || isExiting.current) return;
    if (usablePhotos.length > 1) {
      setPhotoIndex((prev) => (prev > 0 ? prev - 1 : usablePhotos.length - 1));
    }
  };

  const handleNextPhoto = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isDragging.current || isExiting.current) return;
    if (usablePhotos.length > 1) {
      setPhotoIndex((prev) => (prev < usablePhotos.length - 1 ? prev + 1 : 0));
    }
  };

  const handlePhotoFailed = useCallback((failed: string) => {
    if (!failed) return;
    setBrokenPhotos((prev) => (prev.includes(failed) ? prev : [...prev, failed]));
    setPhotoIndex(0);
  }, []);

  const handleInfoTap = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isDragging.current && !isExiting.current) {
      onTap?.();
    }
  };

  // Stack depth transforms
  const targetScale = stackIndex === 0 ? 1 : stackIndex === 1 ? 0.96 : 0.92;
  const targetY = stackIndex === 0 ? 0 : stackIndex === 1 ? 8 : 16;
  const zIndex = stackIndex === 0 ? 30 : stackIndex === 1 ? 20 : 10;

  return (
    <motion.div
      className={`absolute inset-0 select-none touch-none will-change-transform ${
        isTop ? "pointer-events-auto" : "pointer-events-none"
      }`}
      style={{
        zIndex,
        x: isTop ? x : 0,
        rotate: isTop ? rotate : 0,
      }}
      animate={{
        scale: targetScale,
        y: targetY,
      }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      drag={isTop ? "x" : false}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.7}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className="relative h-full w-full overflow-hidden bg-[#18161B] rounded-3xl sm:rounded-[2rem] shadow-2xl shadow-black/25 border border-white/10 flex flex-col justify-between">
        {/* Full Bleed Profile Photo */}
        <div className="absolute inset-0 z-0 overflow-hidden bg-[#1f1d24]">
          {currentPhoto ? (
            <OptimizedImage
              src={currentPhoto}
              alt={profile.fullName}
              fill
              priority={isTop}
              sizes="100vw"
              placeholder="blur"
              fallbackText={profile.fullName}
              onSourceFailed={handlePhotoFailed}
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-zinc-800 via-[#232128] to-zinc-900 flex items-center justify-center">
              <span className="text-8xl font-bold text-white/20">{profile.fullName[0]}</span>
            </div>
          )}
          {/* Luxury Alpha Gradients */}
          <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent via-25% to-transparent pointer-events-none" />
          <div className="absolute inset-x-0 bottom-0 h-[65%] bg-gradient-to-t from-black/95 via-black/55 via-45% to-transparent pointer-events-none" />
        </div>

        {/* Top Header: Multi-Photo Segment Indicators & Swipe Stamps */}
        <div className="relative z-10 pt-3 px-3.5 sm:px-4 shrink-0">
          {/* Story-style segmented photo indicators */}
          {usablePhotos.length > 1 && (
            <div className="flex items-center gap-1.5 w-full">
              {usablePhotos.map((photo, i) => (
                <div
                  key={photo}
                  className={`h-1 flex-1 rounded-full transition-all duration-200 ${
                    i === safePhotoIndex
                      ? "bg-white shadow-[0_0_8px_rgba(255,255,255,0.8)]"
                      : "bg-white/40"
                  }`}
                />
              ))}
            </div>
          )}

          {/* Swipe Like / Nope Stamps */}
          {isTop && (
            <>
              <motion.div
                className="absolute top-7 left-5 border-[3.5px] border-emerald-400 bg-black/40 px-4 py-1 -rotate-12 rounded-xl shadow-lg pointer-events-none"
                style={{ opacity: likeOpacity }}
              >
                <span className="text-2xl sm:text-3xl font-black text-emerald-400 tracking-wider uppercase">
                  {t("like")}
                </span>
              </motion.div>
              <motion.div
                className="absolute top-7 right-5 border-[3.5px] border-rose-500 bg-black/40 px-4 py-1 rotate-12 rounded-xl shadow-lg pointer-events-none"
                style={{ opacity: passOpacity }}
              >
                <span className="text-2xl sm:text-3xl font-black text-rose-500 tracking-wider uppercase">
                  {t("nope")}
                </span>
              </motion.div>
            </>
          )}
        </div>

        {/* Mid-Area Left / Right Tap Zones to switch photos */}
        {usablePhotos.length > 1 && (
          <div className="relative z-10 flex-1 flex">
            <button
              type="button"
              className="w-1/2 h-full cursor-pointer flex items-center justify-start pl-2 group text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              onClick={handlePrevPhoto}
              title={td("prevPhoto")}
              aria-label={td("prevPhoto")}
            >
              <span className="opacity-0 group-hover:opacity-80 transition-opacity p-1.5 rounded-full bg-black/50 text-white hidden sm:inline-flex">
                <ChevronLeft size={18} />
              </span>
            </button>
            <button
              type="button"
              className="w-1/2 h-full cursor-pointer flex items-center justify-end pr-2 group focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              onClick={handleNextPhoto}
              title={td("nextPhoto")}
              aria-label={td("nextPhoto")}
            >
              <span className="opacity-0 group-hover:opacity-80 transition-opacity p-1.5 rounded-full bg-black/50 text-white hidden sm:inline-flex">
                <ChevronRight size={18} />
              </span>
            </button>
          </div>
        )}

        {/* Profile Info Overlay at Bottom */}
        <div
          onClick={handleInfoTap}
          className="relative z-20 p-4 sm:p-5 pt-2 text-white cursor-pointer select-none"
        >
          {/* Name, Age, Badges, Info Button */}
          <div className="flex items-end justify-between gap-3 mb-1.5">
            <div className="flex items-center flex-wrap gap-2 min-w-0">
              <h2
                className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight leading-tight truncate"
                style={{ textShadow: "0 2px 14px rgba(0,0,0,0.7)" }}
              >
                {profile.fullName}{profile.age ? `, ${profile.age}` : ""}
              </h2>
              {profile.verified === "verified" && (
                <div className="flex h-5 w-5 items-center justify-center bg-blue-500 rounded-full shrink-0 shadow-md ring-2 ring-white/20">
                  <CheckCircle size={12} className="text-white" strokeWidth={3} />
                </div>
              )}
              {profile.planTier !== "free" && (
                <div className="flex h-5 w-5 items-center justify-center bg-gradient-to-tr from-amber-500 to-amber-300 rounded-full shrink-0 shadow-md ring-2 ring-white/20">
                  <Crown size={11} className="text-black" strokeWidth={2.5} />
                </div>
              )}
            </div>

            {/* Info Button to expand details */}
            <button
              onClick={handleInfoTap}
              className="shrink-0 p-2 rounded-full bg-black/40 hover:bg-black/60 active:scale-95 text-white border border-white/20 transition-all shadow-md"
              title={t("tapToView")}
              aria-label={t("tapToView")}
            >
              <Info size={16} strokeWidth={2.2} aria-hidden="true" />
            </button>
          </div>

          {/* Subtitle Details: Location & Career */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-white/90 text-xs sm:text-sm font-medium">
            {locationLabel && (
              <div className="flex items-center gap-1 drop-shadow-sm">
                <MapPin size={13} className="text-rose-400 shrink-0" />
                <span className="truncate max-w-[180px]">{locationLabel}</span>
                {profile.distanceKm != null && (
                  <span className="text-white/70 shrink-0">· {formatDistance(profile.distanceKm, distanceUnit)}</span>
                )}
              </div>
            )}
            {profile.occupation && (
              <div className="flex items-center gap-1 drop-shadow-sm">
                <Briefcase size={13} className="text-amber-300 shrink-0" />
                <span className="truncate max-w-[150px]">{profile.occupation}</span>
              </div>
            )}
            {profile.education && !profile.occupation && (
              <div className="flex items-center gap-1 drop-shadow-sm">
                <GraduationCap size={13} className="text-sky-300 shrink-0" />
                <span className="truncate max-w-[150px]">{profile.education}</span>
              </div>
            )}
          </div>

          {/* Bio Preview */}
          {profile.bio && (
            <p
              className="mt-2 text-xs sm:text-sm text-white/85 line-clamp-2 leading-relaxed font-normal"
              style={{ textShadow: "0 1px 6px rgba(0,0,0,0.6)" }}
            >
              {profile.bio}
            </p>
          )}

          {/* Interests Pills */}
          {profile.interests && profile.interests.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5 items-center">
              {(profile.interests || []).slice(0, 4).map((interest) => (
                <span
                  key={interest}
                  className="px-2.5 py-0.5 text-[10px] sm:text-[11px] font-semibold bg-white/20 hover:bg-white/30 text-white rounded-full border border-white/15 transition-colors"
                >
                  {interest}
                </span>
              ))}
              {profile.interests.length > 4 && (
                <span className="px-2 py-0.5 text-[10px] font-semibold bg-black/40 text-white/80 rounded-full border border-white/10">
                  +{profile.interests.length - 4}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
});

export default SwipeCard;
