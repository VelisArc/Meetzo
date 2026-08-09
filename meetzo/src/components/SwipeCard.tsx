"use client";

import { useState, useRef } from "react";
import { motion, useMotionValue, useTransform, type PanInfo } from "framer-motion";
import { X, Heart, Star, MapPin, Briefcase, CheckCircle } from "lucide-react";
import type { UserProfile } from "@/types/profile";
import { genderLabels } from "@/types/profile";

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
  const rotate = useTransform(x, [-300, 0, 300], [-30, 0, 30]);
  const likeOpacity = useTransform(x, [0, 100], [0, 1]);
  const passOpacity = useTransform(x, [-100, 0], [1, 0]);

  const handleDragEnd = (_: unknown, info: PanInfo) => {
    const threshold = 120;
    if (info.offset.x > threshold) {
      setExitX(400);
      onSwipe("like");
    } else if (info.offset.x < -threshold) {
      setExitX(-400);
      onSwipe("pass");
    }
  };

  const handleAction = (action: "like" | "pass" | "super_like") => {
    setExitX(action === "pass" ? -400 : 400);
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
      transition={{ type: "spring", damping: 20, stiffness: 300 }}
    >
      <div className="relative h-full w-full overflow-hidden rounded-3xl border border-surface-border bg-surface-card shadow-2xl">
        {/* Photo */}
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{
            backgroundImage: profile.photos[0]
              ? `url(${profile.photos[0]})`
              : "linear-gradient(135deg, #ec4899, #8b5cf6)",
          }}
        >
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
        </div>

        {/* Like/Pass stamps */}
        {isTop && (
          <>
            <motion.div
              className="absolute top-8 left-8 rounded-xl border-4 border-green-400 px-4 py-2 rotate-[-20deg]"
              style={{ opacity: likeOpacity }}
            >
              <span className="text-3xl font-black text-green-400">LIKE</span>
            </motion.div>
            <motion.div
              className="absolute top-8 right-8 rounded-xl border-4 border-red-400 px-4 py-2 rotate-[20deg]"
              style={{ opacity: passOpacity }}
            >
              <span className="text-3xl font-black text-red-400">PASS</span>
            </motion.div>
          </>
        )}

        {/* Info overlay */}
        <div className="absolute bottom-0 left-0 right-0 p-6">
          <div className="mb-2 flex items-center gap-2">
            <h2 className="text-2xl font-bold text-white">
              {profile.fullName}{profile.age ? `, ${profile.age}` : ""}
            </h2>
            {profile.verified === "verified" && (
              <CheckCircle size={20} className="text-blue-400" fill="currentColor" />
            )}
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-3 text-sm text-slate-300">
            {profile.occupation && (
              <span className="flex items-center gap-1">
                <Briefcase size={14} /> {profile.occupation}
              </span>
            )}
            {profile.location && (
              <span className="flex items-center gap-1">
                <MapPin size={14} /> {profile.location}
              </span>
            )}
          </div>

          {profile.bio && (
            <p className="mb-4 line-clamp-2 text-sm text-slate-200">{profile.bio}</p>
          )}

          {/* Interests */}
          {profile.interests.length > 0 && (
            <div className="mb-4 flex flex-wrap gap-2">
              {profile.interests.slice(0, 5).map((interest) => (
                <span
                  key={interest}
                  className="rounded-full bg-white/15 px-3 py-1 text-xs font-medium text-white backdrop-blur-sm"
                >
                  {interest}
                </span>
              ))}
            </div>
          )}

          {/* Action buttons */}
          {isTop && (
            <div className="flex items-center justify-center gap-4">
              <button
                onClick={() => handleAction("pass")}
                className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-red-400 bg-red-500/20 text-red-400 transition-transform hover:scale-110 active:scale-95"
              >
                <X size={28} />
              </button>
              <button
                onClick={() => handleAction("super_like")}
                className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-blue-400 bg-blue-500/20 text-blue-400 transition-transform hover:scale-110 active:scale-95"
              >
                <Star size={24} />
              </button>
              <button
                onClick={() => handleAction("like")}
                className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-green-400 bg-green-500/20 text-green-400 transition-transform hover:scale-110 active:scale-95"
              >
                <Heart size={28} />
              </button>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
