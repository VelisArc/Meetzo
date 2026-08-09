"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { updateProfile, resetDailyLikes } from "@/lib/firestore";
import {
  Camera, MapPin, Briefcase, GraduationCap, Ruler, Wine, Cigarette,
  Heart, LogOut, CheckCircle, Crown, Plus, X
} from "lucide-react";
import {
  genderLabels, lookingForLabels, smokingLabels, drinkingLabels,
  defaultInterests, type UserProfile, type ProfileGender, type LookingFor
} from "@/types/profile";

export default function ProfilePage() {
  const router = useRouter();
  const { user, loading: authLoading, signOut } = useAuth();
  const { profile, updateProfile: updateStore } = useAppStore();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<Partial<UserProfile>>({});

  useEffect(() => {
    if (!authLoading && !user) {
      router.push("/auth");
    }
  }, [authLoading, user, router]);

  useEffect(() => {
    if (profile) {
      setForm(profile);
    }
  }, [profile]);

  const handleSave = async () => {
    if (!user || !profile) return;
    setSaving(true);
    try {
      await updateProfile(user.uid, form);
      updateStore(form);
      setEditing(false);
    } catch (err) {
      console.error(err);
    }
    setSaving(false);
  };

  const handleSignOut = async () => {
    await signOut();
    router.push("/auth");
  };

  const toggleInterest = (interest: string) => {
    const current = form.interests || [];
    if (current.includes(interest)) {
      setForm({ ...form, interests: current.filter((i) => i !== interest) });
    } else {
      setForm({ ...form, interests: [...current, interest] });
    }
  };

  const handleResetLikes = async () => {
    if (!user) return;
    await resetDailyLikes(user.uid);
    updateStore({ likesRemaining: 10 });
  };

  if (authLoading || !profile) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary-500 border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="min-h-screen px-4 pb-24 pt-6 md:pb-8 md:pt-20">
      <div className="mx-auto max-w-2xl">
        {/* Header */}
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-2xl font-bold text-white">My Profile</h1>
          <div className="flex gap-2">
            {profile.planTier !== "free" && (
              <span className="flex items-center gap-1 rounded-full bg-accent-500/20 px-3 py-1 text-xs font-semibold text-accent-400">
                <Crown size={12} /> Premium
              </span>
            )}
            {profile.verified === "verified" && (
              <span className="flex items-center gap-1 rounded-full bg-blue-500/20 px-3 py-1 text-xs font-semibold text-blue-400">
                <CheckCircle size={12} /> Verified
              </span>
            )}
          </div>
        </div>

        {/* Photo section */}
        <div className="mb-6 flex items-center gap-4 rounded-2xl border border-surface-border bg-surface-card p-4">
          <div className="relative">
            <div className="flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-primary-500 to-accent-500">
              {profile.photos[0] ? (
                <img src={profile.photos[0]} alt="" className="h-full w-full rounded-full object-cover" />
              ) : (
                <Camera size={28} className="text-white/70" />
              )}
            </div>
            {editing && (
              <button className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full bg-primary-500 text-white">
                <Plus size={14} />
              </button>
            )}
          </div>
          <div className="flex-1">
            <h2 className="text-xl font-bold text-white">
              {profile.fullName}{profile.age ? `, ${profile.age}` : ""}
            </h2>
            {profile.location && (
              <p className="flex items-center gap-1 text-sm text-slate-400">
                <MapPin size={14} /> {profile.location}
              </p>
            )}
            <p className="mt-1 text-xs text-slate-500">
              {profile.likesRemaining} likes remaining today
            </p>
          </div>
        </div>

        {/* Likes remaining */}
        <div className="mb-6 rounded-2xl border border-surface-border bg-surface-card p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-white">Daily Likes</p>
              <p className="text-2xl font-bold text-primary-400">{profile.likesRemaining}</p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleResetLikes}
                className="rounded-full bg-surface px-3 py-1.5 text-xs text-slate-400 hover:bg-surface-elevated"
              >
                Reset
              </button>
              <button
                onClick={() => router.push("/premium")}
                className="rounded-full bg-accent-500/20 px-3 py-1.5 text-xs font-semibold text-accent-400 hover:bg-accent-500/30"
              >
                Get Unlimited
              </button>
            </div>
          </div>
        </div>

        {/* Edit form */}
        {!editing ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-surface-border bg-surface-card p-4">
              <div className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">About</div>
              <p className="text-sm text-slate-300">{profile.bio || "No bio yet"}</p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <InfoItem label="Gender" value={profile.gender ? genderLabels[profile.gender] : "Not set"} />
              <InfoItem label="Looking for" value={profile.lookingFor ? lookingForLabels[profile.lookingFor] : "Not set"} />
              <InfoItem label="Height" value={profile.height ? `${profile.height} cm` : "Not set"} />
              <InfoItem label="Occupation" value={profile.occupation || "Not set"} />
              <InfoItem label="Education" value={profile.education || "Not set"} />
              <InfoItem label="Smoking" value={smokingLabels[profile.smoking]} />
              <InfoItem label="Drinking" value={drinkingLabels[profile.drinking]} />
            </div>

            {profile.interests.length > 0 && (
              <div className="rounded-2xl border border-surface-border bg-surface-card p-4">
                <div className="mb-3 text-xs font-medium uppercase tracking-wider text-slate-500">Interests</div>
                <div className="flex flex-wrap gap-2">
                  {profile.interests.map((interest) => (
                    <span key={interest} className="rounded-full bg-primary-500/15 px-3 py-1 text-xs font-medium text-primary-300">
                      {interest}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <button
              onClick={() => setEditing(true)}
              className="w-full rounded-xl gradient-bg py-3 font-semibold text-white"
            >
              Edit Profile
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-400">Full Name</label>
              <input
                value={form.fullName || ""}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="w-full rounded-xl bg-surface-card px-4 py-2.5 text-sm text-white outline-none ring-1 ring-surface-border focus:ring-primary-500"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">Age</label>
                <input
                  type="number"
                  value={form.age || ""}
                  onChange={(e) => setForm({ ...form, age: Number(e.target.value) || null })}
                  min={18}
                  max={99}
                  className="w-full rounded-xl bg-surface-card px-4 py-2.5 text-sm text-white outline-none ring-1 ring-surface-border focus:ring-primary-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">Height (cm)</label>
                <input
                  type="number"
                  value={form.height || ""}
                  onChange={(e) => setForm({ ...form, height: Number(e.target.value) || null })}
                  className="w-full rounded-xl bg-surface-card px-4 py-2.5 text-sm text-white outline-none ring-1 ring-surface-border focus:ring-primary-500"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-400">Bio</label>
              <textarea
                value={form.bio || ""}
                onChange={(e) => setForm({ ...form, bio: e.target.value })}
                rows={3}
                maxLength={500}
                className="w-full rounded-xl bg-surface-card px-4 py-2.5 text-sm text-white outline-none ring-1 ring-surface-border focus:ring-primary-500"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">Gender</label>
                <select
                  value={form.gender || ""}
                  onChange={(e) => setForm({ ...form, gender: e.target.value as ProfileGender })}
                  className="w-full rounded-xl bg-surface-card px-4 py-2.5 text-sm text-white outline-none ring-1 ring-surface-border focus:ring-primary-500"
                >
                  <option value="">Select...</option>
                  {Object.entries(genderLabels).map(([val, label]) => (
                    <option key={val} value={val}>{label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">Looking for</label>
                <select
                  value={form.lookingFor || "everyone"}
                  onChange={(e) => setForm({ ...form, lookingFor: e.target.value as LookingFor })}
                  className="w-full rounded-xl bg-surface-card px-4 py-2.5 text-sm text-white outline-none ring-1 ring-surface-border focus:ring-primary-500"
                >
                  {Object.entries(lookingForLabels).map(([val, label]) => (
                    <option key={val} value={val}>{label}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">Location</label>
                <input
                  value={form.location || ""}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  className="w-full rounded-xl bg-surface-card px-4 py-2.5 text-sm text-white outline-none ring-1 ring-surface-border focus:ring-primary-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">Occupation</label>
                <input
                  value={form.occupation || ""}
                  onChange={(e) => setForm({ ...form, occupation: e.target.value })}
                  className="w-full rounded-xl bg-surface-card px-4 py-2.5 text-sm text-white outline-none ring-1 ring-surface-border focus:ring-primary-500"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-400">Education</label>
              <input
                value={form.education || ""}
                onChange={(e) => setForm({ ...form, education: e.target.value })}
                className="w-full rounded-xl bg-surface-card px-4 py-2.5 text-sm text-white outline-none ring-1 ring-surface-border focus:ring-primary-500"
              />
            </div>

            {/* Interests */}
            <div>
              <label className="mb-2 block text-xs font-medium text-slate-400">Interests</label>
              <div className="flex flex-wrap gap-2">
                {defaultInterests.map((interest) => {
                  const selected = (form.interests || []).includes(interest);
                  return (
                    <button
                      key={interest}
                      onClick={() => toggleInterest(interest)}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                        selected
                          ? "bg-primary-500 text-white"
                          : "bg-surface-card text-slate-400 hover:text-slate-300"
                      }`}
                    >
                      {interest}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => { setEditing(false); setForm(profile); }}
                className="flex-1 rounded-xl border border-surface-border py-3 font-semibold text-slate-400 hover:bg-surface-card"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={saving}
                className="flex-1 rounded-xl gradient-bg py-3 font-semibold text-white disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        )}

        {/* Sign out */}
        <button
          onClick={handleSignOut}
          className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl border border-red-500/30 py-3 text-sm font-medium text-red-400 hover:bg-red-500/10"
        >
          <LogOut size={16} /> Sign Out
        </button>
      </div>
    </div>
  );
}

function InfoItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface-card p-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-0.5 text-sm font-medium text-slate-300">{value}</div>
    </div>
  );
}
