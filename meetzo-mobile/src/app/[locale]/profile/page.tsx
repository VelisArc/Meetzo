"use client";

import { useState, useEffect, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import ProfileImage from "@/components/ProfileImage";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { labelKey } from "@/lib/labelKeys";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { getProfile, updateProfile, uploadPhoto, ensureDailyLikesReset, ensureReferralCode, applyReferral, getReferralStats } from "@/lib/database";
import {
  Camera, MapPin, Briefcase, GraduationCap, Ruler, Wine, Cigarette,
  Heart, CheckCircle, Crown, Edit3, X, Check, Dumbbell,
  Moon, Baby, Vote, Church, Globe, Star, Languages, Sparkles,
  Loader2, Trash2, ImagePlus, ChevronDown, Search, Navigation, Share2,
} from "lucide-react";
import { Loading } from "@/components/Loading";
import PublicProfileView from "@/components/PublicProfileView";
import {
  type UserProfile,
} from "@/types/profile";
import { countries } from "@/lib/countries";
import { getAccuratePosition, gpsSupported, GpsError, formatAccuracy, reverseGeocode } from "@/lib/geo";
import { isPremiumActive } from "@/lib/plans";

function calculateProfileStrength(p: UserProfile): { score: number; tip: string } {
  let score = 0;
  if ((p.photos || []).length >= 1) score += 15;
  if ((p.photos || []).length >= 3) score += 15;
  if ((p.bio || "").trim().length >= 20) score += 20;
  if (p.location) score += 15;
  if (p.verified === "verified") score += 15;
  if ((p.interests || []).length >= 3) score += 15;
  if (p.drinking || p.smoking || p.exercise || p.religion) score += 5;

  score = Math.min(100, score);

  let tip = "Your profile is in top tier shape! 🔥";
  if ((p.photos || []).length < 3) tip = "Add at least 3 photos to get 2x more matches (+15%)";
  else if (p.verified !== "verified") tip = "Upload a verification selfie to get the blue badge (+15%)";
  else if ((p.bio || "").trim().length < 20) tip = "Write a longer bio to connect with more people (+20%)";
  else if ((p.interests || []).length < 3) tip = "Select at least 3 interests (+15%)";

  return { score, tip };
}

function ProfileContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const targetUid = searchParams.get("uid");
  const t = useTranslations("profile");
  const tp = useTranslations("premium");
  const tl = useTranslations("labels");
  const tc = useTranslations("common");
  const { user, loading: authLoading } = useAuth();
  const { profile, updateProfile: updateStore } = useAppStore();
  const [shareCopied, setShareCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [form, setForm] = useState<Partial<UserProfile>>({});
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [showLanguagePicker, setShowLanguagePicker] = useState(false);
  const [showCountryPicker, setShowCountryPicker] = useState(false);
  const [countrySearch, setCountrySearch] = useState("");
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);
  const [locateAccuracy, setLocateAccuracy] = useState<number | null>(null);
  const [located, setLocated] = useState(Boolean(profile?.latitude && profile?.longitude));
  const [uploadingVerification, setUploadingVerification] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const verificationInputRef = useRef<HTMLInputElement>(null);
  const [resetLabel, setResetLabel] = useState("");
  const [referralCode, setReferralCode] = useState("");
  const [referralInput, setReferralInput] = useState("");
  const [referralMsg, setReferralMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [referralStats, setReferralStats] = useState<{ referralsCount: number; likesEarned: number } | null>(null);
  // "Snooze discovery" is the same server-side flag as incognito: the profile
  // is hidden from discovery but existing matches keep chatting.
  const snoozed = Boolean(profile?.incognito);
  const setSnoozed = async (next: boolean) => {
    if (!user) return;
    if (!isPremiumActive(profile)) {
      router.push("/premium");
      return;
    }
    updateStore({ incognito: next });
    try {
      await updateProfile(user.uid, { incognito: next });
    } catch (err) {
      updateStore({ incognito: !next });
      console.error(err);
    }
  };
  const [prompts, setPrompts] = useState<Array<{ q: string; a: string }>>([
    { q: "Together, we could...", a: "Go on impromptu weekend road trips and find hidden coffee gems ☕🚗" },
    { q: "My simple pleasures...", a: "Late night acoustic playlists and stargazing ✨" },
  ]);

  useEffect(() => {
    try {
      const savedPrompts = localStorage.getItem("meetzo_prompts");
      if (savedPrompts) setPrompts(JSON.parse(savedPrompts));
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    void ensureDailyLikesReset(user.uid);
    void ensureReferralCode(user.uid).then((code) => {
      setReferralCode(code);
      if (profile && !profile.referralCode) updateStore({ referralCode: code });
    }).catch(() => {});
    void getReferralStats(user.uid).then(setReferralStats).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, profile?.referralCode]);

  useEffect(() => {
    const tick = () => {
      const resetAt = profile?.dailyLikesReset ? new Date(profile.dailyLikesReset).getTime() + 24 * 60 * 60 * 1000 : Date.now();
      const remaining = Math.max(0, resetAt - Date.now());
      const days = Math.floor(remaining / (24 * 3600000));
      const hours = Math.floor((remaining % (24 * 3600000)) / 3600000);
      const mins = Math.floor((remaining % 3600000) / 60000);
      setResetLabel(days > 0 ? `${days}d ${hours}h` : (hours > 0 ? `${hours}h ${mins}m` : `${mins}m`));
    };
    tick();
    const interval = setInterval(tick, 30000);
    return () => clearInterval(interval);
  }, [profile?.dailyLikesReset]);

  useEffect(() => {
    if (targetUid) return;
    if (!authLoading && !user) router.push("/auth");
  }, [authLoading, user, router, targetUid]);

  // Old-style share links (/profile?uid=) funnel signed-in members to the
  // discover deck, where the shared profile now opens as a popup.
  useEffect(() => {
    if (user && targetUid && targetUid !== user.uid) {
      router.replace(`/?profile=${encodeURIComponent(targetUid)}`);
    }
  }, [user, targetUid, router]);

  // Seed the editor from the server only when an editable value actually
  // changed. Depending on the profile *object* re-seeded the form on every
  // 45-second presence heartbeat (last_seen_at is written to the same row),
  // wiping unsaved edits mid-sentence.
  const profileSeedSignature = profile
    ? JSON.stringify([
        profile.fullName, profile.age, profile.gender, profile.lookingFor,
        profile.ageMin, profile.ageMax, profile.bio, profile.location, profile.city,
        profile.latitude, profile.longitude, profile.height, profile.occupation,
        profile.education, profile.photos, profile.interests, profile.languages,
        profile.favorites, profile.smoking, profile.drinking, profile.exercise,
        profile.diet, profile.chronotype, profile.kids, profile.politics,
        profile.religion, profile.ethnicity, profile.zodiac,
        profile.icebreakerQuestion, profile.icebreakerAnswer, profile.incognito,
      ])
    : "";
  const seededProfileSignature = useRef<string | null>(null);
  useEffect(() => {
    if (!profile) return;
    if (seededProfileSignature.current === profileSeedSignature) return;
    seededProfileSignature.current = profileSeedSignature;
    setForm(profile);
  }, [profile, profileSeedSignature]);

  const handleSave = async () => {
    if (!user || !profile) return;
    // "Looking for" is the primary, mandatory preference — gender plus a
    // valid age range must be set before the profile can be saved.
    const ageMin = form.ageMin ?? null;
    const ageMax = form.ageMax ?? null;
    if (!form.lookingFor || ageMin == null || ageMax == null || ageMin < 18 || ageMax > 99 || ageMin > ageMax) {
      setSaveError(t("lookingForRequired"));
      return;
    }
    setSaveError(null);
    setSaving(true);
    try {
      const updates: Partial<UserProfile> = { ...form };
      await updateProfile(user.uid, updates);
      updateStore(updates);
      setEditing(false);
    } catch (err) {
      console.error(err);
      setSaveError(err instanceof Error ? err.message : String(err));
    }
    setSaving(false);
  };

  const handleLocateEdit = async () => {
    setLocateError(null);
    if (!gpsSupported()) {
      setLocateError(t("locationUnsupported"));
      return;
    }
    setLocating(true);
    // GPS captures exact fresh coordinates only — country and city are never
    // auto-filled, so nothing fake is added.
    try {
      const fix = await getAccuratePosition();
      setLocated(true);
      setLocateAccuracy(fix.accuracy);

      const geo = await reverseGeocode(fix.latitude, fix.longitude).catch(() => null);
      setForm((prev) => {
        const next = { ...prev, latitude: fix.latitude, longitude: fix.longitude };
        if (geo?.city && !prev.city) next.city = geo.city;
        if (geo?.city && geo?.country && !prev.location) next.location = `${geo.city}, ${geo.country}`;
        else if (geo?.country && !prev.location) next.location = geo.country;
        return next;
      });
    } catch (err) {
      setLocated(false);
      setLocateAccuracy(null);
      if (err instanceof GpsError && err.code === "permission") {
        setLocateError("Location permission denied. Accurate GPS is required. Please allow location access in your device settings.");
      } else if (err instanceof GpsError && err.code === "low_accuracy") {
        setLocateError(`GPS is unable to fetch your accurate location (${formatAccuracy(err.accuracy ?? 0)}). Max 1km accuracy is mandatory. Please turn on device GPS/High Accuracy Location.`);
      } else if (err instanceof GpsError && err.code === "timeout") {
        setLocateError("GPS location timed out. Accurate location is mandatory. Please ensure GPS is enabled and try again.");
      } else if (err instanceof GpsError && err.code === "unavailable") {
        setLocateError("GPS location is unavailable on this device.");
      } else {
        setLocateError("GPS is unable to fetch your correct location. Accurate location (within 1km) is mandatory.");
      }
    } finally {
      setLocating(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    setUploadingPhoto(true);
    try {
      const url = await uploadPhoto(user.uid, file);
      if (url) {
        const currentPhotos = form.photos || [];
        const updatedPhotos = [...currentPhotos, url];
        setForm({ ...form, photos: updatedPhotos });
      }
    } catch (err) {
      console.error("Photo upload failed:", err);
    }
    setUploadingPhoto(false);
  };

  const handleRemovePhoto = (index: number) => {
    const currentPhotos = form.photos || [];
    setForm({ ...form, photos: currentPhotos.filter((_, i) => i !== index) });
  };

  const handleVerificationUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    setUploadingVerification(true);
    try {
      const url = await uploadPhoto(user.uid, file);
      if (!url) throw new Error("Upload failed");
      await updateProfile(user.uid, { verifiedPhotoUrl: url, verified: "pending" });
      updateStore({ verifiedPhotoUrl: url, verified: "pending" });
    } catch (err) {
      console.error("Verification upload failed:", err);
    }
    setUploadingVerification(false);
  };

  const toggleInterest = (interest: string) => {
    const current = form.interests || [];
    if (current.includes(interest)) {
      setForm({ ...form, interests: current.filter((i) => i !== interest) });
    } else {
      setForm({ ...form, interests: [...current, interest] });
    }
  };

  const toggleLanguage = (lang: string) => {
    const current = form.languages || [];
    if (current.includes(lang as UserProfile["languages"][number])) {
      setForm({ ...form, languages: current.filter((l) => l !== lang) });
    } else {
      setForm({ ...form, languages: [...current, lang as UserProfile["languages"][number]] });
    }
  };

  const toggleFavorite = (fav: string) => {
    const current = form.favorites || [];
    if (current.includes(fav)) {
      setForm({ ...form, favorites: current.filter((f) => f !== fav) });
    } else {
      setForm({ ...form, favorites: [...current, fav] });
    }
  };

  const [loadTimedOut, setLoadTimedOut] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLoadTimedOut(true), 4000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!user || profile) return;
    getProfile(user.uid, true).then((p) => {
      if (p) updateStore(p);
    }).catch(console.error);
  }, [user, profile, updateStore]);

  const handleShareProfile = async () => {
    if (!user) return;
    const shareOrigin = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online").replace(/\/$/, "");
    const shareUrl = `${shareOrigin}/en?profile=${encodeURIComponent(user.uid)}`;
    const shareData = {
      title: `${profile?.fullName || "My Profile"} on Meetzo`,
      text: `Check out my profile on Meetzo! ✨`,
      url: shareUrl,
    };
    try {
      if (typeof navigator.share === "function") {
        await navigator.share(shareData);
      } else {
        await navigator.clipboard.writeText(shareUrl);
        setShareCopied(true);
        setTimeout(() => setShareCopied(false), 2000);
      }
    } catch {
      // ignore
    }
  };

  // Shared public profile link: strangers see the public page; signed-in
  // members are redirected to the deck (popup experience) by the effect above.
  if (targetUid && !user) {
    return <PublicProfileView targetUid={targetUid} onBack={() => router.push("/")} />;
  }
  if (targetUid && user && targetUid !== user.uid) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loading size="md" />
      </div>
    );
  }

  if (authLoading || !profile) {
    if (loadTimedOut && !profile) {
      return (
        <div className="flex min-h-[60vh] flex-col items-center justify-center p-6 text-center">
          <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center text-primary mb-4">
            <Camera size={32} />
          </div>
          <h2 className="text-xl font-bold text-primary mb-2">Profile Loading</h2>
          <p className="text-xs text-primary-muted max-w-sm mb-6 leading-relaxed">
            Fetching your complete account details from the server. If this takes longer than expected, tap below to reload.
          </p>
          <button
            onClick={() => {
              setLoadTimedOut(false);
              if (user) {
                getProfile(user.uid, true).then((p) => {
                  if (p) updateStore(p);
                }).catch(console.error);
              }
            }}
            className="px-6 py-2.5 bg-primary text-white text-xs font-bold rounded-xl shadow-sm hover:bg-primary/90 transition-all flex items-center gap-2 cursor-pointer"
          >
            <Loader2 size={14} className="animate-spin" /> Reload Profile Data
          </button>
        </div>
      );
    }
    return (
      <div className="flex min-h-full items-center justify-center">
        <Loading />
      </div>
    );
  }

  const inviteParts = t("inviteDesc").split("+5 likes");

  const { score: profileScore, tip: profileTip } = calculateProfileStrength(profile);

  return (
    <div className="min-h-full pb-36 lg:pb-12">
      <div className="max-w-6xl mx-auto px-4 md:px-8 py-8 lg:py-12">

        {/* Top Header Actions */}
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 mb-8">
          <div>
            <h1 className="text-4xl font-serif text-primary tracking-tight">{t("title")}</h1>
            <p className="text-xs text-primary-muted mt-1">Manage your dating profile, preferences, and safety settings</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => void setSnoozed(!snoozed)}
              className={`flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium uppercase tracking-wider rounded-xl border transition-all ${
                snoozed
                  ? "bg-amber-500/10 border-amber-400 text-amber-600 shadow-sm"
                  : "bg-white border-primary/15 text-primary hover:border-primary/30"
              }`}
            >
              <Moon size={14} className={snoozed ? "text-amber-500" : "text-gray-400"} />
              <span>{snoozed ? "Snoozed" : "Snooze Discovery"}</span>
            </button>

            {user && (
              <button
                onClick={handleShareProfile}
                className="flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium uppercase tracking-wider rounded-xl border border-primary/15 bg-white text-primary hover:border-primary/30 transition-all shadow-sm"
              >
                {shareCopied ? <Check size={14} className="text-emerald-600" /> : <Share2 size={14} />}
                <span>{shareCopied ? "Link Copied!" : "Share Profile"}</span>
              </button>
            )}

            {editing ? (
              <>
                <button onClick={() => { setEditing(false); setForm(profile); setSaveError(null); }} className="flex items-center gap-2 px-5 py-2.5 text-xs font-medium uppercase tracking-widest text-primary hover:text-primary/70 bg-transparent border border-primary/20 rounded-xl transition-all">
                  <X size={14} /> {tc("cancel")}
                </button>
                <button onClick={handleSave} disabled={saving} className="btn-gold-overlay flex items-center gap-2 px-5 py-2.5 text-xs font-medium uppercase tracking-widest text-white bg-primary rounded-xl shadow-md transition-all disabled:opacity-50">
                  <span className="flex items-center gap-2 z-10 relative"><Check size={14} /> {saving ? tc("saving") : tc("save")}</span>
                </button>
              </>
            ) : (
              <button onClick={() => setEditing(true)} className="flex items-center gap-2 px-6 py-2.5 text-xs font-medium uppercase tracking-widest text-primary bg-white border border-primary/20 hover:border-primary/50 rounded-xl shadow-sm transition-all">
                <Edit3 size={14} /> {t("editProfile")}
              </button>
            )}
          </div>
        </div>

        {snoozed && (
          <div className="mb-6 p-4 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between text-xs text-amber-800">
            <span>🌙 <strong>Discovery is Paused:</strong> Your profile is hidden from new swipes. Existing matches can still chat with you.</span>
            <button onClick={() => void setSnoozed(false)} className="font-bold underline ml-2 shrink-0">Resume</button>
          </div>
        )}

        {/* Profile Strength Meter */}
        <div className="mb-8 p-5 bg-white border border-primary/10 rounded-3xl shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-amber-50 flex items-center justify-center text-amber-500">
                <Sparkles size={15} />
              </div>
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-primary">Profile Completeness</h3>
                <p className="text-[10px] text-primary-muted">Profiles with 100% completeness receive 3x more matches</p>
              </div>
            </div>
            <span className="text-sm font-extrabold text-primary">{profileScore}%</span>
          </div>

          <div className="w-full bg-gray-100 h-2.5 rounded-full overflow-hidden mb-2.5">
            <div
              className="bg-gradient-to-r from-amber-400 via-pink-500 to-rose-500 h-full rounded-full transition-all duration-700"
              style={{ width: `${profileScore}%` }}
            />
          </div>

          <p className="text-[11px] text-primary-muted flex items-center gap-1.5">
            <span className="font-semibold text-primary">💡 Tip:</span>
            <span>{profileTip}</span>
          </p>
        </div>

        {editing && saveError && (
          <p className="mb-6 px-4 py-3 border border-rose-200 bg-rose-50 text-rose-600 text-sm rounded-xl">{saveError}</p>
        )}

        <div className="flex flex-col md:flex-row gap-8 lg:gap-12">

          {/* LEFT COLUMN: Visuals & Core Status */}
          <div className="w-full md:w-[45%] lg:w-[40%] shrink-0 space-y-6">

            {/* Profile Photos Grid */}
            <div className="space-y-3">
              {/* Main Photo */}
              <div className="relative aspect-square w-screen -mx-4 sm:w-full sm:mx-0 sm:rounded-2xl bg-primary/5 overflow-hidden group border-b sm:border border-primary/10">
                {profile.photos?.[0] ? (
                  <ProfileImage src={profile.photos[0]} alt="Profile" fill className="object-cover" fallbackText={profile.fullName} />
                ) : (
                  <div className="flex h-full items-center justify-center bg-primary/5">
                    <Camera size={48} className="text-primary/20" />
                  </div>
                )}

                {/* Overlay badges */}
                <div className="absolute top-3 left-3 flex flex-col gap-2">
                  {isPremiumActive(profile) && (
                    <span className="flex items-center gap-1.5 bg-surface/90 border border-primary/10 backdrop-blur-md text-primary px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.15em] rounded-lg shadow-sm">
                      <Crown size={12} className="text-accent" /> {t("premium")}
                    </span>
                  )}
                  {profile.verified === "verified" && (
                    <span className="flex items-center gap-1.5 bg-surface/90 border border-primary/10 backdrop-blur-md text-primary px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.15em] rounded-lg shadow-sm">
                      <CheckCircle size={12} className="text-[#34A853]" /> {t("verified")}
                    </span>
                  )}
                </div>

                {editing && (
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="absolute inset-0 bg-black/40 flex items-center justify-center backdrop-blur-[2px] transition-all opacity-0 group-hover:opacity-100 cursor-pointer"
                  >
                    <div className="bg-white/20 backdrop-blur-md border border-white/30 rounded-2xl p-4 text-white flex flex-col items-center">
                      {uploadingPhoto ? (
                        <Loader2 size={32} className="mb-2 animate-spin" />
                      ) : (
                        <Camera size={32} className="mb-2" />
                      )}
                      <span className="font-semibold text-sm">{uploadingPhoto ? tc("uploading") : t("changePhoto")}</span>
                    </div>
                  </button>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </div>

              {/* Additional Photos */}
              {editing && (
                <div className="grid grid-cols-3 gap-2">
                  {(form.photos || []).slice(1, 6).map((photo, idx) => (
                    <div key={idx} className="relative aspect-square rounded-xl overflow-hidden border border-primary/10 group">
                      <ProfileImage src={photo} alt="" fill className="object-cover" fallbackText={profile.fullName} />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-between p-1.5">
                        <button
                          onClick={() => handleRemovePhoto(idx + 1)}
                          className="self-end w-5 h-5 bg-black/60 rounded-full flex items-center justify-center text-white hover:bg-rose-600 transition-colors"
                          title="Delete photo"
                        >
                          <Trash2 size={10} />
                        </button>
                        <button
                          onClick={() => {
                            const current = [...(form.photos || [])];
                            const [selected] = current.splice(idx + 1, 1);
                            current.unshift(selected);
                            setForm({ ...form, photos: current });
                          }}
                          className="w-full py-1 bg-white/90 text-primary text-[9px] font-bold rounded-lg shadow-sm hover:bg-white"
                        >
                          ⭐ Make Main
                        </button>
                      </div>
                    </div>
                  ))}
                  {(form.photos || []).length < 6 && (
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      className="aspect-square rounded-xl border-2 border-dashed border-primary/20 flex flex-col items-center justify-center text-primary/40 hover:border-primary/40 hover:text-primary/60 transition-all"
                    >
                      <ImagePlus size={20} />
                      <span className="text-[9px] mt-1">{tc("add")}</span>
                    </button>
                  )}
                </div>
              )}

              {/* Photo Count (non-editing) */}
              {!editing && profile.photos && profile.photos.length > 1 && (
                <div className="flex gap-1.5">
                  {(profile.photos || []).slice(0, 6).map((_, idx) => (
                    <div key={idx} className="h-1.5 rounded-full bg-primary/20" style={{ width: idx === 0 ? "24px" : "6px" }} />
                  ))}
                </div>
              )}
            </div>

            {/* Verification Card */}
            <div className="border border-primary/20 p-6">
              <div className="flex items-center justify-between mb-3">
                <p className="text-[10px] font-medium text-primary/60 uppercase tracking-[0.2em]">{t("verification")}</p>
                {profile.verified === "verified" && <CheckCircle size={16} className="text-[#34A853]" />}
              </div>
              {profile.verified === "verified" ? (
                <p className="text-sm text-primary flex items-center gap-2">
                  <CheckCircle size={15} className="text-[#34A853]" /> {t("youAreVerified")}
                </p>
              ) : profile.verified === "pending" ? (
                <div>
                  <p className="text-sm text-amber-600 mb-2">{t("verificationPending")}</p>
                  <p className="text-[10px] text-primary-muted">{t("verificationPendingHint")}</p>
                </div>
              ) : (
                <div>
                  <p className="text-sm text-primary-muted mb-3">{t("verificationCta")}</p>
                  <button
                    onClick={() => verificationInputRef.current?.click()}
                    disabled={uploadingVerification}
                    className="w-full flex items-center justify-center gap-2 py-3 text-xs font-semibold text-white bg-blue-500 hover:bg-blue-600 rounded-xl transition-all disabled:opacity-50"
                  >
                    {uploadingVerification ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />}
                    {uploadingVerification ? tc("uploading") : t("getVerified")}
                  </button>
                  <input
                    ref={verificationInputRef}
                    type="file"
                    accept="image/*"
                    capture="user"
                    onChange={handleVerificationUpload}
                    className="hidden"
                  />
                </div>
              )}
            </div>

                        {/* Incognito Mode */}
            <div className="border border-primary/20 p-6 flex items-center justify-between gap-4">
              <div>
                <p className="text-[10px] font-medium text-primary/60 uppercase tracking-[0.2em] mb-1">{t("incognitoMode")}</p>
                <p className="text-[11px] text-primary/50 leading-snug">{t("incognitoDesc")}</p>
              </div>
              <button
                onClick={async () => {
                  if (!user) return;
                  // The worker refuses incognito for non-premium accounts, so
                  // send them to the upgrade page instead of flipping a switch
                  // that will silently revert on the next refresh.
                  if (!isPremiumActive(profile)) {
                    router.push("/premium");
                    return;
                  }
                  const next = !profile.incognito;
                  updateStore({ incognito: next });
                  try {
                    await updateProfile(user.uid, { incognito: next });
                  } catch (err) {
                    updateStore({ incognito: !next });
                    console.error(err);
                  }
                }}
                className={`relative w-12 h-6.5 shrink-0 rounded-full transition-colors ${profile.incognito ? "bg-primary" : "bg-primary/20"}`}
                style={{ height: 26 }}
                aria-label="Toggle incognito mode"
              >
                <span
                  className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${profile.incognito ? "left-[26px]" : "left-0.5"}`}
                />
              </button>
            </div>

            {/* Referral */}
            <div className="border border-primary/20 p-6">
              <p className="text-[10px] font-medium text-primary/60 uppercase tracking-[0.2em] mb-3">{t("inviteEarn")}</p>
              <p className="text-[11px] text-primary/50 mb-3">
                {inviteParts.length === 2 ? (
                  <>
                    {inviteParts[0]}<span className="font-semibold text-primary">+5 likes</span>{inviteParts[1]}
                  </>
                ) : t("inviteDesc")}
              </p>
              <div className="flex items-center gap-2 mb-3">
                <code className="flex-1 px-3 py-2 bg-primary/5 border border-primary/15 rounded-lg text-sm font-bold text-primary tracking-widest text-center">
                  {referralCode || "…"}
                </code>
                <button
                  onClick={async () => {
                    try {
                      const shareText = t("joinInvite", { code: referralCode || "" });
                      if (typeof navigator.share === "function") {
                        await navigator.share({ title: t("inviteEarn"), text: shareText });
                        return;
                      }
                      await navigator.clipboard.writeText(shareText);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    } catch { /* dismissed or clipboard unavailable */ }
                  }}
                  className="px-3 py-2 text-[11px] font-semibold text-white bg-primary hover:bg-primary/90 rounded-lg transition-all shrink-0"
                >
                  {copied ? tc("copied") : t("shareInvite")}
                </button>
              </div>
              {referralStats && referralStats.referralsCount > 0 && (
                <p className="text-[11px] font-medium text-emerald-600 mb-3">
                  {t("referralStats", { count: String(referralStats.referralsCount), likes: String(referralStats.likesEarned) })}
                </p>
              )}
              {!profile.referredBy ? (
                <div className="flex items-center gap-2">
                  <input
                    value={referralInput}
                    onChange={(e) => setReferralInput(e.target.value.toUpperCase().slice(0, 20))}
                    placeholder={t("enterFriendCode")}
                    className="flex-1 px-3 py-2 bg-transparent border border-primary/20 rounded-lg text-sm text-primary placeholder:text-primary/30 focus:border-primary/50 outline-none transition-all"
                  />
                  <button
                    onClick={async () => {
                      if (!user || !referralInput.trim()) return;
                      setReferralMsg(null);
                      try {
                        await applyReferral(user.uid, referralInput);
                        updateStore({ referredBy: referralInput.trim().toUpperCase() });
                        setReferralMsg({ ok: true, text: t("referralApplied") });
                        setReferralInput("");
                      } catch (err) {
                        setReferralMsg({ ok: false, text: err instanceof Error ? err.message : t("invalidCode") });
                      }
                    }}
                    className="px-3 py-2 text-[11px] font-semibold text-white bg-emerald-500 hover:bg-emerald-600 rounded-lg transition-all shrink-0"
                  >
                    {tc("apply")}
                  </button>
                </div>
              ) : (
                <p className="text-[11px] font-medium text-emerald-600">{t("referralDone")}</p>
              )}
              {referralMsg && (
                <p className={`mt-2 text-[11px] font-medium ${referralMsg.ok ? "text-emerald-600" : "text-rose-500"}`}>{referralMsg.text}</p>
              )}
            </div>

            <div className="bg-transparent border border-primary/20 p-6 rounded-none flex items-center justify-between">
              <div>
                <p className="text-[10px] font-medium text-primary/60 uppercase tracking-[0.2em] mb-2">{t("dailyLikes")}</p>
                <div className="flex items-baseline gap-1.5">
                  {isPremiumActive(profile) ? (
                    <span className="text-4xl font-serif text-primary">∞</span>
                  ) : (
                    <>
                      <span className="text-4xl font-serif text-primary">{profile.likesRemaining}</span>
                      <span className="text-sm font-serif text-primary/40">/10</span>
                    </>
                  )}
                </div>
                {isPremiumActive(profile) ? (
                  <p className="text-[10px] text-primary/40 mt-2">{tp("unlimitedLikes")}</p>
                ) : (
                  <p className="text-[10px] text-primary/40 mt-2">{t("resetsIn", { time: resetLabel })}</p>
                )}
              </div>
              <div className="flex flex-col gap-3">
                <button onClick={() => router.push("/premium")} className="btn-gold-overlay px-6 py-2.5 text-[10px] font-medium uppercase tracking-widest text-white bg-primary rounded-none shadow-sm transition-all">
                  <span className="z-10 relative">{t("getUnlimited")}</span>
                </button>
              </div>
            </div>
          </div>


          {/* RIGHT COLUMN: Details Grid */}
          <div className="flex-1 space-y-8">

            {/* Header: Name, Age, Location */}
            <div>
              {editing ? (
                <div className="space-y-6 max-w-sm">
                  <div>
                    <label className="text-[10px] font-medium text-primary/60 uppercase tracking-widest ml-1 mb-2 block">{t("fullName")}</label>
                    <input value={form.fullName || ""} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="w-full bg-transparent border-b border-primary/20 px-2 py-2 text-2xl font-serif text-primary focus:border-accent outline-none transition-all rounded-none" />
                  </div>
                  <div className="flex gap-6">
                    <div className="flex-1">
                      <label className="text-[10px] font-medium text-primary/60 uppercase tracking-widest ml-1 mb-2 block">{t("age")}</label>
                      <input type="number" value={form.age || ""} onChange={(e) => setForm({ ...form, age: Number(e.target.value) || null })} className="w-full bg-transparent border-b border-primary/20 px-2 py-2 text-2xl font-serif text-primary focus:border-accent outline-none transition-all rounded-none" />
                    </div>
                   <div className="flex-[2]">
                       <label className="text-[10px] font-medium text-primary/60 uppercase tracking-widest ml-1 mb-2 block">{t("location")}</label>
                       <button
                         onClick={() => setShowCountryPicker(true)}
                         className="w-full bg-transparent border-b border-primary/20 px-2 py-2 text-2xl font-serif text-primary focus:border-accent outline-none transition-all rounded-none text-left flex items-center justify-between"
                       >
                         <span>{form.location || t("addCountry")}</span>
                         <ChevronDown size={16} className="text-primary/40" />
                       </button>
                     </div>
                  </div>

                  {/* City (manual) */}
                  <div>
                    <label className="text-[10px] font-medium text-primary/60 uppercase tracking-widest ml-1 mb-2 block">
                      {t("city")} <span className="text-primary/30 normal-case">{t("optional")}</span>
                    </label>
                    <input
                      type="text"
                      value={form.city || ""}
                      onChange={(e) => setForm({ ...form, city: e.target.value })}
                      placeholder={t("cityExample")}
                      className="w-full bg-transparent border-b border-primary/20 px-2 py-2 text-lg font-serif text-primary focus:border-accent outline-none transition-all rounded-none"
                    />
                  </div>

                  {/* GPS coordinates (private — used only for distance) */}
                  <div>
                    <button
                      onClick={handleLocateEdit}
                      disabled={locating}
                      className="w-full flex items-center justify-center gap-2 border border-primary/20 bg-transparent px-4 py-3 text-[10px] font-medium uppercase tracking-widest text-primary hover:bg-primary/5 rounded-none transition-all disabled:opacity-50"
                    >
                      <Navigation size={14} className={locating ? "animate-spin" : ""} />
                      {locating ? t("locating") : t("useCurrentLocation")}
                    </button>
                    {located && !locating && !locateError && (
                      <p className="mt-2 text-[11px] text-emerald-600">
                        {t("locationCaptured")}
                        {locateAccuracy != null && <span className="ml-1 text-emerald-500/80">· {t("locationAccuracy", { value: locateAccuracy })}</span>}
                      </p>
                    )}
                    {locateError && <p className="mt-2 text-[11px] text-rose-500">{locateError}</p>}
                  </div>

                  {/* Gender */}
                  <div>
                    <label className="text-[10px] font-medium text-primary/60 uppercase tracking-widest ml-1 mb-2 block">{t("gender")}</label>
                    <div className="flex flex-wrap gap-2">
                      {([
                        { value: "woman", emoji: "♀", label: "woman" },
                        { value: "man", emoji: "♂", label: "man" },
                        { value: "non_binary", emoji: "⚧", label: "nonBinary" },
                        { value: "prefer_not_to_say", emoji: "◉", label: "preferNotToSay" },
                      ] as const).map((g) => (
                        <button
                          key={g.value}
                          type="button"
                          onClick={() => setForm({ ...form, gender: g.value })}
                          className={`px-4 py-2 text-xs font-semibold uppercase tracking-widest rounded-full border transition-all flex items-center gap-1.5 ${
                            form.gender === g.value
                              ? "bg-primary text-white border-primary shadow-md"
                              : "text-primary border-primary/25 hover:border-primary/60 bg-transparent"
                          }`}
                        >
                          <span>{g.emoji}</span>
                          {tl(g.label)}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-end gap-4 mb-2">
                    <h2 className="text-4xl lg:text-5xl font-serif text-primary tracking-tight">
                      {profile.fullName} {profile.age != null && <span className="text-[#6C6863] italic font-normal text-3xl">{profile.age}</span>}
                    </h2>
                    {profile.gender === "man" && <span className="text-2xl text-primary/40 mb-1" title={tl("man")}>♂</span>}
                    {profile.gender === "woman" && <span className="text-2xl text-primary/40 mb-1" title={tl("woman")}>♀</span>}
                    {profile.gender === "non_binary" && <span className="text-2xl text-primary/40 mb-1" title={tl("nonBinary")}>⚧</span>}
                  </div>
                  {profile.location && (
                    <p className="flex items-center gap-2 text-base italic text-[#6C6863] mt-3">
                      <MapPin size={18} className="text-primary/40" /> {profile.location}
                    </p>
                  )}
                </>
              )}
            </div>

            {/* Looking For — PRIMARY preference (gender + age range) */}
            <div className="border-2 border-primary/25 bg-primary/[0.03] p-6">
              <p className="text-[10px] font-semibold text-primary/60 uppercase tracking-[0.25em] mb-4 flex items-center gap-2">
                <Heart size={12} className="text-accent" fill="currentColor" /> {t("lookingFor")}
              </p>
              {editing ? (
                <div className="space-y-5">
                  <div className="flex flex-wrap gap-2">
                    {(["woman", "man", "everyone"] as const).map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setForm({ ...form, lookingFor: val })}
                        className={`px-4 py-2 text-xs font-semibold uppercase tracking-widest rounded-full border transition-all ${
                          form.lookingFor === val
                            ? "bg-primary text-white border-primary shadow-md"
                            : "text-primary border-primary/25 hover:border-primary/60 bg-transparent"
                        }`}
                      >
                        {tl(labelKey(val))}
                      </button>
                    ))}
                  </div>
                  <div>
                    <label className="text-[10px] font-medium text-primary/60 uppercase tracking-widest ml-1 mb-2 block">{t("ageRange")}</label>
                    <div className="flex items-center gap-3">
                      <div className="flex-1">
                        <label className="text-[10px] text-primary/40 uppercase tracking-widest ml-1 mb-1 block">{t("ageFrom")}</label>
                        <input
                          type="number"
                          min={18}
                          max={99}
                          value={form.ageMin ?? ""}
                          onChange={(e) => setForm({ ...form, ageMin: Number(e.target.value) || null })}
                          className="w-full bg-transparent border-b border-primary/20 px-2 py-2 text-xl font-serif text-primary focus:border-accent outline-none"
                        />
                      </div>
                      <span className="text-primary/30 text-xl mt-4">—</span>
                      <div className="flex-1">
                        <label className="text-[10px] text-primary/40 uppercase tracking-widest ml-1 mb-1 block">{t("ageTo")}</label>
                        <input
                          type="number"
                          min={18}
                          max={99}
                          value={form.ageMax ?? ""}
                          onChange={(e) => setForm({ ...form, ageMax: Number(e.target.value) || null })}
                          className="w-full bg-transparent border-b border-primary/20 px-2 py-2 text-xl font-serif text-primary focus:border-accent outline-none"
                        />
                      </div>
                    </div>
                    <p className="mt-2 text-[10px] text-primary/40 ml-1">{t("lookingForRequired")}</p>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="px-4 py-1.5 text-xs font-semibold uppercase tracking-widest rounded-full bg-primary text-white">
                    {profile.lookingFor ? tl(labelKey(profile.lookingFor)) : "—"}
                  </span>
                  {profile.ageMin != null && profile.ageMax != null && (
                    <span className="text-lg font-serif italic text-primary">
                      {profile.ageMin}–{profile.ageMax}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Outlined Stats Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <GridItem
                icon={<Ruler size={18} />}
                label={t("height")}
                value={form.height ? `${form.height} cm` : ""}
                addLabel={tc("add")}
                editing={editing}
                editNode={<input type="number" value={form.height || ""} onChange={(e) => setForm({ ...form, height: Number(e.target.value) || null })} className="w-full text-right bg-transparent outline-none font-serif italic text-primary" placeholder="cm" />}
              />
              <GridItem
                icon={<Briefcase size={18} />}
                label={t("occupation")}
                value={form.occupation}
                addLabel={tc("add")}
                editing={editing}
                editNode={<input type="text" value={form.occupation || ""} onChange={(e) => setForm({ ...form, occupation: e.target.value })} className="w-full text-right bg-transparent outline-none font-serif italic text-primary" placeholder={t("addOccupation")} />}
              />
              <GridItem
                icon={<GraduationCap size={18} />}
                label={t("education")}
                value={form.education}
                addLabel={tc("add")}
                editing={editing}
                editNode={<input type="text" value={form.education || ""} onChange={(e) => setForm({ ...form, education: e.target.value })} className="w-full text-right bg-transparent outline-none font-serif italic text-primary" placeholder={t("addEducation")} />}
              />
              <GridItem
                icon={<Cigarette size={18} />}
                label={t("smoking")}
                value={form.smoking ? tl(labelKey(form.smoking)) : ""}
                addLabel={tc("add")}
                editing={editing}
                editNode={
                  <select value={form.smoking || ""} onChange={(e) => setForm({ ...form, smoking: e.target.value as UserProfile["smoking"] })} className="w-full text-right bg-transparent outline-none font-serif italic text-primary">
                    <option value="" disabled>{tc("select")}</option>
                    {(["no", "yes_occasionally", "yes_regularly", "prefer_not_to_say"] as const).map((val) => (<option key={val} value={val}>{tl(labelKey(val))}</option>))}
                  </select>
                }
              />
              <GridItem
                icon={<Wine size={18} />}
                label={t("drinking")}
                value={form.drinking ? tl(labelKey(form.drinking)) : ""}
                addLabel={tc("add")}
                editing={editing}
                editNode={
                  <select value={form.drinking || ""} onChange={(e) => setForm({ ...form, drinking: e.target.value as UserProfile["drinking"] })} className="w-full text-right bg-transparent outline-none font-serif italic text-primary">
                    <option value="" disabled>{tc("select")}</option>
                    {(["no", "socially", "regularly", "prefer_not_to_say"] as const).map((val) => (<option key={val} value={val}>{tl(labelKey(val))}</option>))}
                  </select>
                }
              />
              <GridItem
                icon={<Dumbbell size={18} />}
                label={t("exercise")}
                value={form.exercise ? tl(labelKey(form.exercise)) : ""}
                addLabel={tc("add")}
                editing={editing}
                editNode={
                  <select value={form.exercise || ""} onChange={(e) => setForm({ ...form, exercise: e.target.value as UserProfile["exercise"] })} className="w-full text-right bg-transparent outline-none font-serif italic text-primary">
                    <option value="" disabled>{tc("select")}</option>
                    {(["everyday", "often", "sometimes", "never"] as const).map((val) => (<option key={val} value={val}>{tl(labelKey(val))}</option>))}
                  </select>
                }
              />
              <GridItem
                icon={<Moon size={18} />}
                label={t("chronotype")}
                value={form.chronotype ? tl(labelKey(form.chronotype)) : ""}
                addLabel={tc("add")}
                editing={editing}
                editNode={
                  <select value={form.chronotype || ""} onChange={(e) => setForm({ ...form, chronotype: e.target.value as UserProfile["chronotype"] })} className="w-full text-right bg-transparent outline-none font-serif italic text-primary">
                    <option value="" disabled>{tc("select")}</option>
                    {(["lion", "bear", "wolf", "dolphin", "unsure"] as const).map((val) => (<option key={val} value={val}>{tl(labelKey(val))}</option>))}
                  </select>
                }
              />
              <GridItem
                icon={<Baby size={18} />}
                label={t("kids")}
                value={form.kids ? tl(labelKey(form.kids)) : ""}
                addLabel={tc("add")}
                editing={editing}
                editNode={
                  <select value={form.kids || ""} onChange={(e) => setForm({ ...form, kids: e.target.value as UserProfile["kids"] })} className="w-full text-right bg-transparent outline-none font-serif italic text-primary">
                    <option value="" disabled>{tc("select")}</option>
                    {(["have_kids", "want_kids", "dont_want_kids", "not_sure"] as const).map((val) => (<option key={val} value={val}>{tl(labelKey(val))}</option>))}
                  </select>
                }
              />
              <GridItem
                icon={<Vote size={18} />}
                label={t("politics")}
                value={form.politics ? tl(labelKey(form.politics)) : ""}
                addLabel={tc("add")}
                editing={editing}
                editNode={
                  <select value={form.politics || ""} onChange={(e) => setForm({ ...form, politics: e.target.value as UserProfile["politics"] })} className="w-full text-right bg-transparent outline-none font-serif italic text-primary">
                    <option value="" disabled>{tc("select")}</option>
                    {(["liberal", "moderate", "conservative", "not_political", "other"] as const).map((val) => (<option key={val} value={val}>{tl(labelKey(val))}</option>))}
                  </select>
                }
              />
              <GridItem
                icon={<Church size={18} />}
                label={t("religion")}
                value={form.religion ? tl(labelKey(form.religion)) : ""}
                addLabel={tc("add")}
                editing={editing}
                editNode={
                  <select value={form.religion || ""} onChange={(e) => setForm({ ...form, religion: e.target.value as UserProfile["religion"] })} className="w-full text-right bg-transparent outline-none font-serif italic text-primary">
                    <option value="" disabled>{tc("select")}</option>
                    {Object.keys(LABEL_RELIGIONS).map((val) => (<option key={val} value={val}>{tl(LABEL_RELIGIONS[val])}</option>))}
                  </select>
                }
              />
              <GridItem
                icon={<Star size={18} />}
                label={t("zodiac")}
                value={form.zodiac ? tl(labelKey(form.zodiac)) : ""}
                addLabel={tc("add")}
                editing={editing}
                editNode={
                  <select value={form.zodiac || ""} onChange={(e) => setForm({ ...form, zodiac: e.target.value as UserProfile["zodiac"] })} className="w-full text-right bg-transparent outline-none font-serif italic text-primary">
                    <option value="" disabled>{tc("select")}</option>
                    {(["aries", "taurus", "gemini", "cancer", "leo", "virgo", "libra", "scorpio", "sagittarius", "capricorn", "aquarius", "pisces"] as const).map((val) => (<option key={val} value={val}>{tl(val)}</option>))}
                  </select>
                }
              />
              <GridItem
                icon={<Globe size={18} />}
                label={t("ethnicity")}
                value={form.ethnicity ? tl(labelKey(form.ethnicity)) : ""}
                addLabel={tc("add")}
                editing={editing}
                editNode={
                  <select value={form.ethnicity || ""} onChange={(e) => setForm({ ...form, ethnicity: e.target.value as UserProfile["ethnicity"] })} className="w-full text-right bg-transparent outline-none font-serif italic text-primary">
                    <option value="" disabled>{tc("select")}</option>
                    {Object.keys(LABEL_ETHNICITIES).map((val) => (<option key={val} value={val}>{tl(LABEL_ETHNICITIES[val])}</option>))}
                  </select>
                }
              />
              <GridItem
                icon={<Languages size={18} />}
                label={t("languages")}
                value={form.languages?.map((l) => tl(labelKey(l)) || l).join(", ") || ""}
                addLabel={tc("add")}
                editing={editing}
                editNode={
                  <button onClick={() => setShowLanguagePicker(true)} className="text-right text-primary-muted hover:text-primary text-sm underline">
                    {t("selectLanguage", { count: String(form.languages?.length || 0) })}
                  </button>
                }
              />
              <GridItem
                icon={<Sparkles size={18} />}
                label={t("diet")}
                value={form.diet ? tl(labelKey(form.diet)) : ""}
                addLabel={tc("add")}
                editing={editing}
                editNode={
                  <select value={form.diet || ""} onChange={(e) => setForm({ ...form, diet: e.target.value as UserProfile["diet"] })} className="w-full text-right bg-transparent outline-none font-serif italic text-primary">
                    <option value="" disabled>{tc("select")}</option>
                    {(["vegan", "vegetarian", "pescatarian", "kosher", "halal", "carnivore", "omnivore", "other"] as const).map((val) => (<option key={val} value={val}>{tl(labelKey(val))}</option>))}
                  </select>
                }
              />
            </div>

            <div>
              <h3 className="text-2xl font-serif text-primary mb-4">
                {t("bioTitle")}
              </h3>
              {editing ? (
                <textarea
                  value={form.bio || ""}
                  onChange={(e) => setForm({ ...form, bio: e.target.value })}
                  rows={4}
                  maxLength={500}
                  placeholder={t("bioPlaceholder")}
                  className="w-full bg-transparent border border-primary/20 rounded-none p-5 text-base text-primary focus:border-accent outline-none transition-all resize-none shadow-none font-serif italic"
                />
              ) : (
                <div className="bg-transparent border border-primary/10 p-6 rounded-none text-primary text-lg leading-relaxed whitespace-pre-wrap font-serif italic break-words">
                  {profile.bio || <span className="text-[#6C6863]">{t("noBio")}</span>}
                </div>
              )}
            </div>

            {/* Favorites Section */}
            <div>
              <h3 className="text-2xl font-serif text-primary mb-4">{t("favoritesTitle")}</h3>
              {editing ? (
                <div className="bg-transparent border border-primary/20 p-6 rounded-none">
                  <div className="flex flex-wrap gap-2">
                    {["Travel", "Music", "Movies", "Food", "Fitness", "Reading", "Gaming", "Cooking", "Photography", "Art", "Dancing", "Hiking", "Yoga", "Coffee", "Wine"].map(fav => {
                      const selected = (form.favorites || []).includes(fav);
                      return (
                        <button
                          key={fav}
                          onClick={() => toggleFavorite(fav)}
                          className={`px-4 py-2 text-[10px] uppercase tracking-widest font-medium transition-all rounded-none border ${selected ? "border-accent text-white bg-accent" : "border-primary/20 text-primary hover:border-primary/50 bg-transparent"}`}
                        >
                          {fav}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-3">
                  {profile.favorites && profile.favorites.length > 0 ? (
                    profile.favorites.map((fav) => (
                      <span key={fav} className="border border-accent/30 text-accent px-5 py-2.5 text-[10px] uppercase tracking-widest font-medium rounded-none">
                        {fav}
                      </span>
                    ))
                  ) : (
                    <span className="text-[#6C6863] italic text-sm">{t("noFavorites")}</span>
                  )}
                </div>
              )}
            </div>

            {/* Interests Section */}
            <div>
              <h3 className="text-2xl font-serif text-primary mb-4">{t("interests")}</h3>
              {editing ? (
                <div className="bg-transparent border border-primary/20 p-6 rounded-none">
                  <div className="flex flex-wrap gap-3">
                    {DEFAULT_INTERESTS.map((interest) => {
                      const selected = (form.interests || []).includes(interest);
                      return (
                        <button
                          key={interest}
                          onClick={() => toggleInterest(interest)}
                          className={`px-5 py-2 text-[10px] uppercase tracking-widest font-medium transition-all rounded-none border ${selected ? "border-primary text-white bg-primary" : "border-primary/20 text-primary hover:border-primary/50 bg-transparent"}`}
                        >
                          {interest}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-3">
                  {profile.interests && profile.interests.length > 0 ? (
                    profile.interests.map((interest) => (
                      <span key={interest} className="border border-primary text-primary px-5 py-2.5 text-[10px] uppercase tracking-widest font-medium rounded-none hover:bg-primary hover:text-white transition-colors cursor-default">
                        {interest}
                      </span>
                    ))
                  ) : (
                    <span className="text-[#6C6863] italic text-sm">{t("noInterests")}</span>
                  )}
                </div>
              )}
            </div>

            {/* Dating Prompts Section */}
            <div>
              <h3 className="text-2xl font-serif text-primary mb-4">Dating Prompts & Conversation Starters</h3>
              <div className="space-y-3">
                {prompts.map((p, idx) => (
                  <div key={idx} className="p-5 bg-white border border-primary/15 rounded-2xl shadow-xs">
                    <p className="text-xs font-bold text-primary uppercase tracking-wider mb-1.5">{p.q}</p>
                    {editing ? (
                      <textarea
                        value={p.a}
                        onChange={(e) => {
                          const updated = [...prompts];
                          updated[idx].a = e.target.value;
                          setPrompts(updated);
                          try { localStorage.setItem("meetzo_prompts", JSON.stringify(updated)); } catch (storageErr) {
                            console.warn("Prompt backup failed (storage unavailable):", storageErr);
                          }
                        }}
                        rows={2}
                        className="w-full bg-primary/5 border border-primary/20 rounded-xl p-3 text-xs text-primary outline-none focus:border-accent"
                      />
                    ) : (
                      <p className="text-xs text-primary/80 leading-relaxed italic">{p.a}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Generous bottom clearance so the bottom navigation bar never overlaps or cuts off bio/prompts */}
            <div className="h-24 w-full shrink-0" aria-hidden="true" />
          </div>
        </div>
      </div>

      {/* Language Picker Modal */}
      {showLanguagePicker && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-lg bg-white rounded-t-2xl sm:rounded-2xl max-h-[70vh] overflow-hidden flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-primary/10">
              <h2 className="text-lg font-semibold text-primary">{t("languages")}</h2>
              <button onClick={() => setShowLanguagePicker(false)} className="p-2 text-primary-muted hover:text-primary rounded-full hover:bg-primary/5">
                <X size={20} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-4">
              <div className="flex flex-wrap gap-2">
                {LANGUAGE_KEYS.map((key) => {
                  const selected = (form.languages || []).includes(key as UserProfile["languages"][number]);
                  return (
                    <button
                      key={key}
                      onClick={() => toggleLanguage(key)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-full border transition-all ${selected ? "border-primary bg-primary text-white" : "border-primary/20 bg-white text-primary-muted hover:border-primary/40"}`}
                    >
                      {tl(labelKey(key))}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="px-5 py-4 border-t border-primary/10">
              <button
                onClick={() => setShowLanguagePicker(false)}
                className="w-full py-3 text-sm font-medium text-white bg-primary hover:bg-primary/90 rounded-xl transition-all"
              >
                {tc("done")} ({form.languages?.length || 0} {tc("selected", { count: String(form.languages?.length || 0) })})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Country Picker Modal */}
      {showCountryPicker && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-lg bg-white rounded-t-2xl sm:rounded-2xl max-h-[70vh] overflow-hidden flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <h2 className="text-lg font-bold text-gray-900">{t("countryTitle")}</h2>
              <button onClick={() => { setShowCountryPicker(false); setCountrySearch(""); }} className="p-2 text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-100">
                <X size={20} />
              </button>
            </div>
            <div className="px-5 py-3 border-b border-gray-100">
              <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={countrySearch}
                  onChange={(e) => setCountrySearch(e.target.value)}
                  placeholder={t("searchCountries")}
                  className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-gray-400"
                  autoFocus
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto">
              {countries
                .filter((c) => c.toLowerCase().includes(countrySearch.toLowerCase()))
                .map((c) => (
                  <button
                    key={c}
                    onClick={() => {
                      setForm({ ...form, location: c });
                      setShowCountryPicker(false);
                      setCountrySearch("");
                    }}
                    className={`w-full text-left px-5 py-3 text-sm transition-colors border-b border-gray-50 ${form.location === c ? "bg-gray-900 text-white" : "text-gray-700 hover:bg-gray-50"}`}
                  >
                    {c}
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

// Reusable component for the outlined stats grid
function GridItem({ icon, label, value, editing, editNode, addLabel }: { icon: React.ReactNode; label: string; value?: string | null; editing: boolean; editNode?: React.ReactNode; addLabel?: string }) {
  return (
    <div className={`group flex items-center justify-between border p-5 rounded-none transition-colors ${editing ? 'border-accent bg-transparent' : 'border-primary/10 bg-transparent hover:border-primary/30 shadow-none'}`}>
      <div className="flex items-center gap-4 text-primary/60 flex-shrink-0 min-w-0">
        {icon}
        <span className="text-[10px] font-medium uppercase tracking-widest text-primary/60 truncate">{label}</span>
      </div>
      <div className="flex items-center gap-3 max-w-[50%] min-w-0 flex-1">
        {editing ? (
          <div className="w-full min-w-0">{editNode}</div>
        ) : (
          <span className="text-base font-serif italic text-primary truncate">{value || <span className="text-primary/30 font-normal">{addLabel}</span>}</span>
        )}
        {!editing && !value && (
          <Edit3 size={14} className="text-primary/30 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
        )}
      </div>
    </div>
  );
}

const DEFAULT_INTERESTS = [
  "Travel", "Music", "Movies", "Photography", "Cooking", "Fitness",
  "Reading", "Gaming", "Art", "Dancing", "Hiking", "Yoga",
  "Food", "Pets", "Fashion", "Technology", "Sports", "Nature",
  "Meditation", "Writing", "Podcasts", "Board Games", "Gardening",
  "Astronomy", "Volunteering", "DIY", "Sustainability", "Anime",
];

const LABEL_RELIGIONS: Record<string, string> = {
  christianity: "christianity", islam: "islam", hinduism: "hinduism", buddhism: "buddhism",
  sikhism: "sikhism", judaism: "judaism", jainism: "jainism", shinto: "shinto", taoism: "taoism",
  bahai: "bahai", zoroastrianism: "zoroastrianism", spiritual: "spiritual", agnostic: "agnostic",
  atheist: "atheist", other: "other", prefer_not_to_say: "preferNotToSay",
};

const LABEL_ETHNICITIES: Record<string, string> = {
  asian: "asian", black: "black", hispanic_latino: "hispanicLatino", middle_eastern: "middleEastern",
  native_american: "nativeAmerican", pacific_islander: "pacificIslander", white: "white",
  multiracial: "multiracial", other: "other", prefer_not_to_say: "preferNotToSay",
};

const LANGUAGE_KEYS = [
  "english", "hindi", "spanish", "french", "arabic", "bengali", "portuguese", "russian",
  "urdu", "indonesian", "german", "japanese", "swahili", "marathi", "telugu", "turkish",
  "tamil", "chinese", "italian", "korean", "vietnamese", "hausa", "thai", "persian",
  "filipino", "polish", "ukrainian", "punjabi", "kannada", "malayalam", "gujarati", "odia",
  "burmese", "sinhala", "nepali", "amharic", "finnish", "dutch", "greek", "czech",
  "swedish", "hungarian", "romanian", "bulgarian", "croatian", "slovak", "serbian",
  "danish", "norwegian",
];

export default function ProfilePage() {
  return (
    <Suspense fallback={<Loading />}>
      <ProfileContent />
    </Suspense>
  );
}
