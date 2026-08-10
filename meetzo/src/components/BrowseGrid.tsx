"use client";

import { Heart, X, Star, CheckCircle, MapPin } from "lucide-react";
import type { UserProfile } from "@/types/profile";

interface BrowseGridProps {
  profiles: UserProfile[];
  onAction: (profileId: string, action: "like" | "pass" | "super_like") => void;
}

export default function BrowseGrid({ profiles, onAction }: BrowseGridProps) {
  if (profiles.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <div className="mb-5 rounded-full bg-surface-card/50 p-8 glass-card">
          <Heart size={44} className="text-slate-600" />
        </div>
        <h3 className="text-lg font-bold text-slate-300">No more profiles</h3>
        <p className="mt-2 text-sm text-slate-500">Check back later or adjust your filters</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {profiles.map((profile) => (
        <div
          key={profile.uid}
          className="group relative overflow-hidden rounded-2xl glass-card transition-all duration-300 hover:border-primary-500/30 hover:shadow-lg hover:shadow-primary-500/10 hover:scale-[1.02]"
        >
          {/* Photo */}
          <div className="relative aspect-[3/4] overflow-hidden">
            <div
              className="h-full w-full bg-cover bg-center transition-transform duration-500 group-hover:scale-110"
              style={{
                backgroundImage: profile.photos[0]
                  ? `url(${profile.photos[0]})`
                  : "linear-gradient(135deg, #ec4899, #8b5cf6)",
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />

            {profile.verified === "verified" && (
              <div className="absolute top-2.5 right-2.5">
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-500 shadow-sm">
                  <CheckCircle size={14} className="text-white" strokeWidth={3} />
                </div>
              </div>
            )}

            {/* Quick info */}
            <div className="absolute bottom-0 left-0 right-0 p-3">
              <h3 className="text-sm font-bold text-white text-shadow">
                {profile.fullName}{profile.age ? `, ${profile.age}` : ""}
              </h3>
              {profile.location && (
                <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-200/80">
                  <MapPin size={10} /> {profile.location}
                </p>
              )}
            </div>
          </div>

          {/* Quick actions on hover */}
          <div className="absolute inset-0 flex items-center justify-center gap-3 bg-black/50 opacity-0 backdrop-blur-sm transition-all duration-300 group-hover:opacity-100">
            <button
              onClick={() => onAction(profile.uid, "pass")}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-rose-500/90 text-white shadow-lg transition-transform duration-200 hover:scale-110 active:scale-90"
            >
              <X size={20} strokeWidth={2.5} />
            </button>
            <button
              onClick={() => onAction(profile.uid, "super_like")}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-500/90 text-white shadow-lg transition-transform duration-200 hover:scale-110 active:scale-90"
            >
              <Star size={18} strokeWidth={2.5} />
            </button>
            <button
              onClick={() => onAction(profile.uid, "like")}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-500/90 text-white shadow-lg transition-transform duration-200 hover:scale-110 active:scale-90"
            >
              <Heart size={20} strokeWidth={2.5} fill="currentColor" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
