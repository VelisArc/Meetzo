"use client";

import { useState, useRef } from "react";
import { motion, useMotionValue, useTransform, type PanInfo } from "framer-motion";
import { X, Heart, Star, MapPin, Briefcase, CheckCircle, ChevronDown } from "lucide-react";
import type { UserProfile } from "@/types/profile";

interface SwipeCardProps {
  profile: UserProfile;
  onSwipe: (action: "like" | "pass" | "super_like") => void;
  isTop: boolean;
}

export default function SwipeCard({ profile, onSwipe, isTop }: SwipeCardProps) {
  const [exitX, setExitX] = useState(0);
  const [showDetails, setShowDetails] = useState(false);
  const constraintsRef = useRef(null);

  const x = useMotionValue(0);
  const rotate = useTransform(x, [-300, 0, 300], [-25, 0, 25]);
  const likeOpacity = useTransform(x, [0, 100], [0, 1]);
  const passOpacity = useTransform(x, [-100, 0], [1, 0]);

  const handleDragEnd = (_: unknown, info: PanInfo) => {
    const threshold = 100;
    if (info.offset.x > threshold) {
      setExitX(500);
      onSwipe("like");
    } else if (info.offset.x < -threshold) {
      setExitX(-500);
      onSwipe("pass");
    }
  };

  const handleAction = (action: "like" | "pass" | "super_like") => {
    setExitX(action === "pass" ? -500 : 500);
    onSwipe(action);
  };

  return (
    <motion.div
      ref={constraintsRef}
      className={`absolute inset-0 ${isTop ? "z-10" : "z-0"}`}
      style={{ x, rotate }}
      drag={isTop ? "x" : false}
      dragConstraints={{ left: 0, right: 0 }}
      onDragEnd={handleDragEnd}
      animate={{ x: exitX }}
      transition={{ type: "spring", damping: 25, stiffness: 300 }}
    >
      <div className="relative h-full w-full overflow-hidden rounded-3xl bg-surface-card shadow-2xl shadow-black/40">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{
            backgroundImage: profile.photos[0]
              ? `url(${profile.photos[0]})`
              : "linear-gradient(135deg, #ec4899, #8b5cf6)",
          }}
        >
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-transparent to-transparent h-32" />
        </div>

        {isTop && (
          <>
            <motion.div
              className="absolute top-10 left-8 rounded-2xl border-[3px] border-emerald-400 px-5 py-2 rotate-[-20deg] shadow-lg shadow-emerald-500/20"
              style={{ opacity: likeOpacity }}
            >
              <span className="text-3xl font-black text-emerald-400 tracking-wider">LIKE</span>
            </motion.div>
            <motion.div
              className="absolute top-10 right-8 rounded-2xl border-[3px] border-rose-400 px-5 py-2 rotate-[20deg] shadow-lg shadow-rose-500/20"
              style={{ opacity: passOpacity }}
            >
              <span className="text-3xl font-black text-rose-400 tracking-wider">NOPE</span>
            </motion.div>
          </>
        )}

        <div className="absolute bottom-0 left-0 right-0 p-5 pb-6">
          <div className="mb-2 flex items-center gap-2.5">
            <h2 className="text-2xl font-black text-white text-shadow">
              {profile.fullName}{profile.age ? `, ${profile.age}` : ""}
            </h2>
            {profile.verified === "verified" && (
              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-500 shadow-sm shadow-blue-500/30">
                <CheckCircle size={14} className="text-white" strokeWidth={3} />
              </div>
            )}
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-3 text-sm text-slate-200">
            {profile.occupation && (
              <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium backdrop-blur-sm">
                <Briefcase size={12} /> {profile.occupation}
              </span>
            )}
            {profile.location && (
              <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium backdrop-blur-sm">
                <MapPin size={12} /> {profile.location}
              </span>
            )}
          </div>

          {profile.bio && (
            <p className="mb-3 line-clamp-2 text-sm text-slate-200/90 text-shadow">{profile.bio}</p>
          )}

          {profile.interests.length > 0 && (
            <div className="mb-4 flex flex-wrap gap-1.5">
              {profile.interests.slice(0, 5).map((interest) => (
                <span
                  key={interest}
                  className="rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white/90 backdrop-blur-sm border border-white/5"
                >
                  {interest}
                </span>
              ))}
            </div>
          )}

          {isTop && (
            <div className="flex items-center justify-center gap-5">
              <button
                onClick={() => handleAction("pass")}
                className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-rose-400/60 bg-rose-500/15 text-rose-400 transition-all duration-200 hover:scale-110 hover:bg-rose-500/25 hover:shadow-lg hover:shadow-rose-500/20 active:scale-90"
              >
                <X size={26} strokeWidth={2.5} />
              </button>
              <button
                onClick={() => handleAction("super_like")}
                className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-blue-400/60 bg-blue-500/15 text-blue-400 transition-all duration-200 hover:scale-110 hover:bg-blue-500/25 hover:shadow-lg hover:shadow-blue-500/20 active:scale-90"
              >
                <Star size={20} strokeWidth={2.5} />
              </button>
              <button
                onClick={() => handleAction("like")}
                className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-emerald-400/60 bg-emerald-500/15 text-emerald-400 transition-all duration-200 hover:scale-110 hover:bg-emerald-500/25 hover:shadow-lg hover:shadow-emerald-500/20 active:scale-90"
              >
                <Heart size={26} strokeWidth={2.5} fill="currentColor" />
              </button>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
