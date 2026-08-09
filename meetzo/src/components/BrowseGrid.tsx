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
        <Heart size={48} className="mb-4 text-slate-600" />
        <h3 className="text-lg font-semibold text-slate-400">No more profiles</h3>
        <p className="text-sm text-slate-500">Check back later or adjust your filters</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {profiles.map((profile) => (
        <div
          key={profile.uid}
          className="group relative overflow-hidden rounded-2xl border border-surface-border bg-surface-card transition-all hover:border-primary-500/40"
        >
          {/* Photo */}
          <div className="relative aspect-[3/4] overflow-hidden">
            <div
              className="h-full w-full bg-cover bg-center transition-transform duration-300 group-hover:scale-105"
              style={{
                backgroundImage: profile.photos[0]
                  ? `url(${profile.photos[0]})`
                  : "linear-gradient(135deg, #ec4899, #8b5cf6)",
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />

            {/* Verified badge */}
            {profile.verified === "verified" && (
              <div className="absolute top-2 right-2">
                <CheckCircle size={18} className="text-blue-400" fill="currentColor" />
              </div>
            )}

            {/* Quick info */}
            <div className="absolute bottom-0 left-0 right-0 p-3">
              <h3 className="text-sm font-bold text-white">
                {profile.fullName}{profile.age ? `, ${profile.age}` : ""}
              </h3>
              {profile.location && (
                <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-300">
                  <MapPin size={10} /> {profile.location}
                </p>
              )}
            </div>
          </div>

          {/* Quick actions on hover */}
          <div className="absolute inset-0 flex items-center justify-center gap-3 bg-black/40 opacity-0 backdrop-blur-sm transition-all group-hover:opacity-100">
            <button
              onClick={() => onAction(profile.uid, "pass")}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-red-500/80 text-white transition-transform hover:scale-110"
            >
              <X size={20} />
            </button>
            <button
              onClick={() => onAction(profile.uid, "super_like")}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-500/80 text-white transition-transform hover:scale-110"
            >
              <Star size={20} />
            </button>
            <button
              onClick={() => onAction(profile.uid, "like")}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-green-500/80 text-white transition-transform hover:scale-110"
            >
              <Heart size={20} />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
