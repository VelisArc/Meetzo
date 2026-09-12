"use client";

import { useState, useRef, useEffect } from "react";
import { useTranslations } from "next-intl";
import { motion, useMotionValue, useTransform, type PanInfo } from "framer-motion";
import { MapPin, Briefcase, CheckCircle, Crown, GraduationCap, Info, ChevronRight, ChevronLeft } from "lucide-react";
import type { UserProfile } from "@/types/profile";

interface SwipeCardProps {
  profile: UserProfile;
  onSwipe: (action: "like" | "pass" | "super_like") => void;
  isTop: boolean;
  onTap?: () => void;
}

export default function SwipeCard({ profile, onSwipe, isTop, onTap }: SwipeCardProps) {
  const t = useTranslations("discover");
  const tc = useTranslations("common");
  const [exitX, setExitX] = useState(0);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [imageReady, setImageReady] = useState(false);
  const constraintsRef = useRef(null);
  const isDragging = useRef(false);
  const didSwipe = useRef(false);

  const photos = (profile.photos && profile.photos.length > 0) ? profile.photos : [];
  const currentPhoto = photos[photoIndex] || photos[0];

  const x = useMotionValue(0);
  const rotate = useTransform(x, [-300, 0, 300], [-15, 0, 15]);
  const likeOpacity = useTransform(x, [0, 100], [0, 1]);
  const passOpacity = useTransform(x, [-100, 0], [1, 0]);
  const scale = useTransform(x, [-300, 0, 300], [0.95, 1, 0.95]);

  useEffect(() => {
    didSwipe.current = false;
    setPhotoIndex(0);
  }, [profile.uid]);

  useEffect(() => {
    setImageReady(false);
  }, [currentPhoto]);

  const handleDragStart = () => {
    isDragging.current = true;
  };

  const handleDragEnd = (_: unknown, info: PanInfo) => {
    setTimeout(() => { isDragging.current = false; }, 120);
    const threshold = 80;
    if (info.offset.x > threshold) {
      didSwipe.current = true;
      setExitX(500);
      onSwipe("like");
    } else if (info.offset.x < -threshold) {
      didSwipe.current = true;
      setExitX(-500);
      onSwipe("pass");
    }
  };

  const handlePrevPhoto = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isDragging.current || didSwipe.current) return;
    if (photos.length > 1) {
      setPhotoIndex((prev) => (prev > 0 ? prev - 1 : photos.length - 1));
    }
  };

  const handleNextPhoto = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isDragging.current || didSwipe.current) return;
    if (photos.length > 1) {
      setPhotoIndex((prev) => (prev < photos.length - 1 ? prev + 1 : 0));
    }
  };

  const handleInfoTap = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isDragging.current && !didSwipe.current) {
      onTap?.();
    }
  };

  return (
    <motion.div
      ref={constraintsRef}
      className={`absolute inset-0 select-none ${isTop ? "z-10" : "z-0"}`}
      style={{ x, rotate, scale }}
      drag={isTop ? "x" : false}
      dragConstraints={{ left: 0, right: 0 }}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      animate={{ x: exitX }}
      transition={{ type: "spring", damping: 25, stiffness: 300 }}
    >
      <div className="relative h-full w-full overflow-hidden bg-gradient-to-br from-zinc-800 to-zinc-950 rounded-3xl sm:rounded-[2rem] shadow-2xl shadow-black/20 border border-white/10 flex flex-col justify-between">
        {/* Full Bleed Profile Photo */}
        <div className="absolute inset-0 z-0 overflow-hidden">
          {currentPhoto ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={currentPhoto}
              alt={profile.fullName}
              onLoad={() => setImageReady(true)}
              onError={() => setImageReady(true)}
              className={`w-full h-full object-cover object-center select-none pointer-events-none transition-opacity duration-300 ${imageReady ? "opacity-100" : "opacity-0"}`}
              draggable={false}
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-zinc-800 to-zinc-900 flex items-center justify-center">
              <span className="text-8xl font-bold text-white/20">{profile.fullName[0]}</span>
            </div>
          )}
          {/* Luxury 3-Stop Gradient Overlay: transparent top, cinematic dark bottom */}
          <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent via-25% to-transparent pointer-events-none" />
          <div className="absolute inset-x-0 bottom-0 h-[65%] bg-gradient-to-t from-black/95 via-black/50 via-45% to-transparent pointer-events-none" />
        </div>

        {/* Top Header: Multi-Photo Segment Indicators & Swipe Stamps */}
        <div className="relative z-10 pt-3 px-3.5 sm:px-4 shrink-0">
          {/* Story-style segmented photo indicators */}
          {photos.length > 1 && (
            <div className="flex items-center gap-1.5 w-full">
              {photos.map((_, i) => (
                <div
                  key={i}
                  className={`h-1 flex-1 rounded-full transition-all duration-200 ${
                    i === photoIndex
                      ? "bg-white shadow-[0_0_8px_rgba(255,255,255,0.8)]"
                      : "bg-white/35 backdrop-blur-xs"
                  }`}
                />
              ))}
            </div>
          )}

          {/* Swipe Like / Nope Stamps */}
          {isTop && (
            <>
              <motion.div
                className="absolute top-7 left-5 border-[3.5px] border-emerald-400 px-4 py-1 -rotate-12 rounded-xl backdrop-blur-xs shadow-lg"
                style={{ opacity: likeOpacity }}
              >
                <span className="text-2xl sm:text-3xl font-black text-emerald-400 tracking-wider uppercase">
                  {t("like")}
                </span>
              </motion.div>
              <motion.div
                className="absolute top-7 right-5 border-[3.5px] border-rose-500 px-4 py-1 rotate-12 rounded-xl backdrop-blur-xs shadow-lg"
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
        {photos.length > 1 && (
          <div className="relative z-10 flex-1 flex">
            <div
              className="w-1/2 h-full cursor-pointer flex items-center justify-start pl-2 group"
              onClick={handlePrevPhoto}
              title="Previous photo"
            >
              <span className="opacity-0 group-hover:opacity-60 transition-opacity p-1.5 rounded-full bg-black/40 text-white backdrop-blur-xs hidden sm:inline-flex">
                <ChevronLeft size={18} />
              </span>
            </div>
            <div
              className="w-1/2 h-full cursor-pointer flex items-center justify-end pr-2 group"
              onClick={handleNextPhoto}
              title="Next photo"
            >
              <span className="opacity-0 group-hover:opacity-60 transition-opacity p-1.5 rounded-full bg-black/40 text-white backdrop-blur-xs hidden sm:inline-flex">
                <ChevronRight size={18} />
              </span>
            </div>
          </div>
        )}

        {/* Profile Info Overlay at Bottom */}
        <div
          onClick={handleInfoTap}
          className="relative z-20 p-4 sm:p-5 pt-2 text-white cursor-pointer select-none"
        >
          {/* Name, Age, Badges, Info Button */}
          <div className="flex items-end justify-between gap-3 mb-1.5">
            <div className="flex items-center flex-wrap gap-2">
              <h2
                className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight leading-tight"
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
              className="shrink-0 p-2 rounded-full bg-white/15 hover:bg-white/25 active:scale-95 backdrop-blur-md text-white border border-white/20 transition-all shadow-md"
              title="View full profile"
              aria-label="View full profile"
            >
              <Info size={16} strokeWidth={2.2} />
            </button>
          </div>

          {/* Subtitle Details: Location & Career */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-white/90 text-xs sm:text-sm font-medium">
            {profile.location && (
              <div className="flex items-center gap-1 drop-shadow-sm">
                <MapPin size={13} className="text-rose-400 shrink-0" />
                <span>{profile.location}</span>
                {profile.distanceKm != null && (
                  <span className="text-white/70">· {profile.distanceKm} {tc("km")}</span>
                )}
              </div>
            )}
            {profile.occupation && (
              <div className="flex items-center gap-1 drop-shadow-sm">
                <Briefcase size={13} className="text-amber-300 shrink-0" />
                <span className="truncate max-w-[160px]">{profile.occupation}</span>
              </div>
            )}
            {profile.education && !profile.occupation && (
              <div className="flex items-center gap-1 drop-shadow-sm">
                <GraduationCap size={13} className="text-sky-300 shrink-0" />
                <span className="truncate max-w-[160px]">{profile.education}</span>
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
                  className="px-2.5 py-0.5 text-[10px] sm:text-[11px] font-semibold bg-white/20 hover:bg-white/30 backdrop-blur-md text-white rounded-full border border-white/15 transition-colors"
                >
                  {interest}
                </span>
              ))}
              {profile.interests.length > 4 && (
                <span className="px-2 py-0.5 text-[10px] font-semibold bg-black/30 backdrop-blur-md text-white/80 rounded-full border border-white/10">
                  +{profile.interests.length - 4}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
