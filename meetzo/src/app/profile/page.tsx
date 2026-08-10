"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { updateProfile, resetDailyLikes } from "@/lib/database";
import { Camera, MapPin, Briefcase, GraduationCap, Ruler, Wine, Cigarette, Heart, LogOut, CheckCircle, Crown, Plus, Settings, Edit3 } from "lucide-react";
import { genderLabels, lookingForLabels, smokingLabels, drinkingLabels, defaultInterests, type UserProfile, type ProfileGender, type LookingFor } from "@/types/profile";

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
      <div className="flex min-h-screen items-center justify-center pb-24 md:pl-64 hero-gradient">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary-500 border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full flex flex-col items-center px-4 pb-24 pt-10 md:pl-64 md:pb-12 md:pt-12 hero-gradient overflow-x-hidden">
      <div className="w-full max-w-5xl">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-2xl font-bold text-gray-900">My Profile</h1>
          <div className="flex gap-2">
            {profile.planTier !== "free" && (
              <span className="flex items-center gap-1 rounded-full bg-accent-50 px-3 py-1 text-xs font-semibold text-accent-600 border border-accent-100">
                <Crown size={12} /> Premium
              </span>
            )}
            {profile.verified === "verified" && (
              <span className="flex items-center gap-1 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-600 border border-blue-100">
                <CheckCircle size={12} /> Verified
              </span>
            )}
          </div>
        </div>

        <div className="grid gap-6 md:grid-cols-[320px_1fr] lg:grid-cols-[360px_1fr] md:items-start">
          {/* Left Column: Avatar & Actions */}
          <div className="flex flex-col gap-6">
            <div className="glass-card rounded-3xl p-6 text-center flex flex-col items-center">
              <div className="relative shrink-0 mb-4">
                <div className="h-32 w-32 md:h-40 md:w-40 rounded-full gradient-bg flex items-center justify-center shadow-xl shadow-primary-500/20">
                  {profile.photos[0] ? (
                    <img src={profile.photos[0]} alt="" className="h-full w-full rounded-full object-cover" />
                  ) : (
                    <Camera size={36} className="text-white/70" />
                  )}
                </div>
                {editing && (
                  <button className="absolute bottom-1 right-1 flex h-10 w-10 items-center justify-center rounded-full gradient-bg text-white shadow-lg shadow-primary-500/30 border-2 border-white">
                    <Plus size={18} />
                  </button>
                )}
              </div>
              <h2 className="text-2xl font-bold text-gray-900">
                {profile.fullName}{profile.age ? `, ${profile.age}` : ""}
              </h2>
              {profile.location && (
                <p className="flex items-center justify-center gap-1.5 text-sm text-gray-500 mt-1">
                  <MapPin size={14} /> {profile.location}
                </p>
              )}
              <div className="mt-5 w-full h-px bg-gray-100" />
              <div className="mt-5 w-full flex items-center justify-between">
                <div className="text-left">
                  <p className="text-xs font-medium text-gray-400 uppercase tracking-wider">Daily Likes</p>
                  <div className="mt-1 flex items-baseline gap-1">
                    <span className="text-2xl font-black gradient-text">{profile.likesRemaining}</span>
                    <span className="text-sm text-gray-400">/10</span>
                  </div>
                </div>
                <button onClick={handleResetLikes} className="rounded-xl glass-card px-4 py-2 text-xs font-medium text-gray-600 hover:text-gray-900 transition-all shrink-0">
                  Reset
                </button>
              </div>
            </div>

            <div className="glass-card rounded-2xl p-5">
              <div className="flex flex-col gap-3">
                <button onClick={() => router.push("/premium")} className="w-full rounded-xl gradient-bg py-3 text-sm font-semibold text-white shadow-md shadow-primary-500/20 hover:brightness-110 transition-all">
                  Get Unlimited Likes
                </button>
                <button onClick={handleSignOut} className="w-full flex items-center justify-center gap-2 rounded-xl border border-rose-200 py-3 text-sm font-medium text-rose-500 transition-all duration-200 hover:bg-rose-50 hover:border-rose-300">
                  <LogOut size={16} /> Sign Out
                </button>
              </div>
            </div>
          </div>

          {/* Right Column: Details & Editing */}
          <div className="flex flex-col gap-6">
            {!editing ? (
          <div className="space-y-4">
            <div className="glass-card rounded-2xl p-5">
              <div className="mb-2 text-xs font-medium uppercase tracking-wider text-gray-400">About</div>
              <p className="text-sm text-gray-700 leading-relaxed">{profile.bio || "No bio yet. Tell people about yourself!"}</p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <InfoItem icon={<UserIcon />} label="Gender" value={profile.gender ? genderLabels[profile.gender] : "Not set"} />
              <InfoItem icon={<Heart size={16} />} label="Looking for" value={profile.lookingFor ? lookingForLabels[profile.lookingFor] : "Not set"} />
              <InfoItem icon={<Ruler size={16} />} label="Height" value={profile.height ? `${profile.height} cm` : "Not set"} />
              <InfoItem icon={<Briefcase size={16} />} label="Occupation" value={profile.occupation || "Not set"} />
              <InfoItem icon={<GraduationCap size={16} />} label="Education" value={profile.education || "Not set"} />
              <InfoItem icon={<Cigarette size={16} />} label="Smoking" value={smokingLabels[profile.smoking]} />
              <InfoItem icon={<Wine size={16} />} label="Drinking" value={drinkingLabels[profile.drinking]} />
            </div>

            {profile.interests.length > 0 && (
              <div className="glass-card rounded-2xl p-5">
                <div className="mb-3 text-xs font-medium uppercase tracking-wider text-gray-400">Interests</div>
                <div className="flex flex-wrap gap-2">
                  {profile.interests.map((interest) => (
                    <span key={interest} className="rounded-full bg-primary-50 px-3 py-1.5 text-xs font-medium text-primary-600 border border-primary-100">
                      {interest}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <button onClick={() => setEditing(true)} className="w-full rounded-xl gradient-bg py-3.5 font-semibold text-white shadow-lg shadow-primary-500/20 transition-all hover:brightness-110 active:scale-[0.98] flex items-center justify-center gap-2">
              <Edit3 size={16} /> Edit Profile
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-gray-500">Full Name</label>
              <input value={form.fullName || ""} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="w-full rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-900 outline-none ring-1 ring-gray-200 transition-all focus:ring-2 focus:ring-primary-500/30" />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-gray-500">Age</label>
                <input type="number" value={form.age || ""} onChange={(e) => setForm({ ...form, age: Number(e.target.value) || null })} min={18} max={99} className="w-full rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-900 outline-none ring-1 ring-gray-200 transition-all focus:ring-2 focus:ring-primary-500/30" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-gray-500">Height (cm)</label>
                <input type="number" value={form.height || ""} onChange={(e) => setForm({ ...form, height: Number(e.target.value) || null })} className="w-full rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-900 outline-none ring-1 ring-gray-200 transition-all focus:ring-2 focus:ring-primary-500/30" />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-gray-500">Bio</label>
              <textarea value={form.bio || ""} onChange={(e) => setForm({ ...form, bio: e.target.value })} rows={3} maxLength={500} className="w-full rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-900 outline-none ring-1 ring-gray-200 transition-all focus:ring-2 focus:ring-primary-500/30" />
              <p className="mt-1 text-right text-xs text-gray-400">{(form.bio || "").length}/500</p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-gray-500">Gender</label>
                <select value={form.gender || ""} onChange={(e) => setForm({ ...form, gender: e.target.value as ProfileGender })} className="w-full rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-900 outline-none ring-1 ring-gray-200 transition-all focus:ring-2 focus:ring-primary-500/30">
                  <option value="">Select...</option>
                  {Object.entries(genderLabels).map(([val, label]) => (<option key={val} value={val}>{label}</option>))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-gray-500">Looking for</label>
                <select value={form.lookingFor || "everyone"} onChange={(e) => setForm({ ...form, lookingFor: e.target.value as LookingFor })} className="w-full rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-900 outline-none ring-1 ring-gray-200 transition-all focus:ring-2 focus:ring-primary-500/30">
                  {Object.entries(lookingForLabels).map(([val, label]) => (<option key={val} value={val}>{label}</option>))}
                </select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-gray-500">Location</label>
                <input value={form.location || ""} onChange={(e) => setForm({ ...form, location: e.target.value })} className="w-full rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-900 outline-none ring-1 ring-gray-200 transition-all focus:ring-2 focus:ring-primary-500/30" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-gray-500">Occupation</label>
                <input value={form.occupation || ""} onChange={(e) => setForm({ ...form, occupation: e.target.value })} className="w-full rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-900 outline-none ring-1 ring-gray-200 transition-all focus:ring-2 focus:ring-primary-500/30" />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-gray-500">Education</label>
              <input value={form.education || ""} onChange={(e) => setForm({ ...form, education: e.target.value })} className="w-full rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-900 outline-none ring-1 ring-gray-200 transition-all focus:ring-2 focus:ring-primary-500/30" />
            </div>

            <div>
              <label className="mb-2 block text-xs font-medium text-gray-500">Interests</label>
              <div className="flex flex-wrap gap-2">
                {defaultInterests.map((interest) => {
                  const selected = (form.interests || []).includes(interest);
                  return (
                    <button key={interest} onClick={() => toggleInterest(interest)} className={`rounded-full px-3 py-1.5 text-xs font-medium transition-all duration-200 ${
                      selected
                        ? "gradient-bg text-white shadow-md shadow-primary-500/20"
                        : "glass-card text-gray-500 hover:text-gray-700 hover:border-gray-200"
                    }`}>
                      {interest}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex gap-3 pt-2">
              <button onClick={() => { setEditing(false); setForm(profile); }} className="flex-1 rounded-xl glass-card py-3.5 font-semibold text-gray-500 transition-all hover:text-gray-700 hover:border-gray-200">
                Cancel
              </button>
              <button onClick={handleSave} disabled={saving} className="flex-1 rounded-xl gradient-bg py-3.5 font-semibold text-white shadow-lg shadow-primary-500/20 disabled:opacity-50 transition-all hover:brightness-110">
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        )}
          </div>
        </div>
      </div>
    </div>
  );
}

function InfoItem({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl glass-card p-4">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-500">
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-xs text-gray-400">{label}</div>
        <div className="truncate text-sm font-medium text-gray-700">{value}</div>
      </div>
    </div>
  );
}

function UserIcon() {
  return (
    <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>
    </svg>
  );
}
