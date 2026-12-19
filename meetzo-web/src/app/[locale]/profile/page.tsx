"use client";

import { useState, useEffect, useRef, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import ProfileImage from "@/components/ProfileImage";
import ProfilePromptAnswersEditor from "@/components/ProfilePromptAnswersEditor";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { labelKey } from "@/lib/labelKeys";
import { useAuth } from "@/components/AuthProvider";
import { useOnboarding } from "@/components/onboarding";
import { useAppStore } from "@/lib/store";
import { getProfile, updateProfile, uploadPhoto, ensureDailyLikesReset, ensureReferralCode, applyReferral, getReferralStats } from "@/lib/database";
import { verifyProfilePhoto } from "@/lib/photoVerification";
import {
  Camera, MapPin, Briefcase, GraduationCap, Ruler, Wine, Cigarette,
  Heart, CheckCircle, Crown, Edit3, X, Check, Dumbbell,
  Moon, Baby, Vote, Church, Globe, Star, Languages, Sparkles,
  Loader2, Trash2, ImagePlus, ChevronDown, Search, Navigation, Share2,
  Lock, LogOut, Settings,
} from "lucide-react";
import { Loading } from "@/components/Loading";
import PublicProfileView from "@/components/PublicProfileView";
import ProfileUid from "@/components/ProfileUid";
import {
  type UserProfile,
} from "@/types/profile";
import { countries } from "@/lib/countries";
import { formatProfileLocation } from "@/lib/profileLocation";
import { isPremiumActive } from "@/lib/plans";
import { PLAY_STORE_URL } from "@/lib/appLinks";
import { getAccuratePosition, gpsSupported, GpsError, formatAccuracy, reverseGeocode } from "@/lib/geo";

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

  let tip = "Your profile is in top tier shape.";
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
  const td = useTranslations("profileDetail");
  const tv = useTranslations("photoVerify");
  const to = useTranslations("onboarding");
  const tn = useTranslations("nav");
  const td2 = useTranslations("discover");
  const locale = useLocale();
  const { user, loading: authLoading, needsOnboarding, signOut } = useAuth();
  const { openOnboarding } = useOnboarding();
  const { profile, updateProfile: updateStore } = useAppStore();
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
  const [shareCopied, setShareCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [form, setForm] = useState<Partial<UserProfile>>({});
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const replacePhotoIndexRef = useRef<number | null>(null);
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
    if (!form.lookingFor || ageMin == null || ageMax == null || ageMin < 18 || ageMax > 60 || ageMin > ageMax) {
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
        if (geo?.country && !prev.location) next.location = geo.country;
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
    e.target.value = "";
    if (!file || !user) return;
    const replaceIdx = replacePhotoIndexRef.current;
    replacePhotoIndexRef.current = null;
    setPhotoError(null);
    setUploadingPhoto(true);
    try {
      const check = await verifyProfilePhoto(file);
      if (!check.ok) {
        setPhotoError(tv(check.reason || "no_face"));
        return;
      }
      const url = await uploadPhoto(user.uid, file);
      if (url) {
        const currentPhotos = [...(form.photos || [])];
        if (replaceIdx != null && replaceIdx >= 0 && replaceIdx < currentPhotos.length) {
          currentPhotos[replaceIdx] = url;
        } else if (currentPhotos.length < 6) {
          currentPhotos.push(url);
        }
        setForm({ ...form, photos: currentPhotos });
      }
    } catch (err) {
      console.error("Photo upload failed:", err);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleRemovePhoto = (index: number) => {
    const currentPhotos = form.photos || [];
    setForm({ ...form, photos: currentPhotos.filter((_, i) => i !== index) });
  };

  const handleVerificationUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !user) return;
    setPhotoError(null);
    setUploadingVerification(true);
    try {
      const check = await verifyProfilePhoto(file);
      if (!check.ok) {
        setPhotoError(tv(check.reason || "no_face"));
        return;
      }
      const url = await uploadPhoto(user.uid, file);
      if (!url) throw new Error("Upload failed");
      await updateProfile(user.uid, { verifiedPhotoUrl: url, verified: "pending" });
      updateStore({ verifiedPhotoUrl: url, verified: "pending" });
    } catch (err) {
      console.error("Verification upload failed:", err);
    } finally {
      setUploadingVerification(false);
    }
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
    const shareUrl = `${shareOrigin}/${locale}?profile=${encodeURIComponent(user.uid)}`;
    const displayName = profile?.fullName?.trim() || user.email?.split("@")[0] || t("title");
    const shareData = {
      title: td("shareTitle", { name: displayName }),
      text: td("shareText", { name: displayName }),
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
          <h2 className="text-[16px] font-bold text-primary mb-2">{t("profileLoading")}</h2>
          <p className="text-[12.5px] text-primary-muted max-w-sm mb-6 leading-relaxed">
            {t("profileFetching")}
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
            className="px-6 py-2.5 bg-primary text-white text-[12.5px] font-bold rounded-xl shadow-sm hover:bg-primary/90 transition-all flex items-center gap-2 cursor-pointer"
          >
            <Loader2 size={14} className="animate-spin" /> {t("reloadProfile")}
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

  if (needsOnboarding && !targetUid) {
    const setupSteps = [
      { title: to("stepTitleName"), sub: to("stepSubName") },
      { title: to("stepTitleAge"), sub: to("stepSubAge") },
      { title: to("stepTitleLocation"), sub: to("stepSubLocation") },
      { title: to("stepTitleGender"), sub: to("stepSubGender") },
      { title: to("stepTitlePhoto"), sub: to("stepSubPhoto") },
      { title: to("stepTitleLookingFor"), sub: to("stepSubLookingFor") },
    ];
    return (
      <div className="min-h-screen pb-24">
        <div className="mx-auto w-full max-w-2xl px-4 py-10">
          <div className="rounded-3xl border border-black/[0.08] bg-surface p-6 shadow-sm sm:p-8">
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/25 bg-amber-500/[0.08] px-3 py-1 text-[11.5px] font-semibold text-amber-800">
              <Lock size={13} />
              <span>{td2("browseOnlyBanner")}</span>
            </div>
            <h1 className="mt-4 text-[24px] font-semibold tracking-tight text-primary">
              {t("setupBannerTitle")}
            </h1>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-primary-muted">
              {t("setupBannerDesc")}
            </p>

            <div className="mt-6 space-y-2.5">
              {setupSteps.map((step, index) => (
                <div
                  key={step.title}
                  className="flex items-start gap-3 rounded-2xl border border-black/[0.07] bg-black/[0.02] px-4 py-3"
                >
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-bold text-primary">
                    {index + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-primary">{step.title}</p>
                    <p className="text-[11.5px] text-primary-muted">{step.sub}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={openOnboarding}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-[13px] font-semibold text-white transition-colors hover:bg-primary/90 cursor-pointer"
              >
                <Sparkles size={15} />
                <span>{t("completeSetupCta")}</span>
              </button>
              <button
                type="button"
                onClick={() => router.push("/settings")}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-black/[0.1] bg-surface px-4 py-3 text-[13px] font-medium text-primary transition-colors hover:border-black/25 cursor-pointer"
              >
                <Settings size={15} />
                <span>{tn("settings")}</span>
              </button>
              <button
                type="button"
                onClick={() => void signOut()}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-500/25 bg-rose-500/[0.06] px-4 py-3 text-[13px] font-medium text-rose-700 transition-colors hover:bg-rose-500/[0.12] cursor-pointer"
              >
                <LogOut size={15} />
                <span>{tc("signOut")}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-24">
      <div className="mx-auto w-full max-w-6xl px-4 py-8 md:px-8 lg:py-10">

        {/* Header */}
        <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-[26px] font-semibold tracking-tight text-primary">{t("title")}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => void setSnoozed(!snoozed)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-[12px] font-medium transition-colors ${
                snoozed
                  ? "border-amber-500/30 bg-amber-500/[0.08] text-amber-700"
                  : "border-black/[0.09] bg-surface text-primary hover:border-black/20"
              }`}
            >
              <Moon size={14} className={snoozed ? "text-amber-600" : "text-primary/40"} />
              <span>{snoozed ? "Snoozed" : "Snooze Discovery"}</span>
            </button>

            {user && (
              <button
                onClick={handleShareProfile}
                className="inline-flex items-center gap-1.5 rounded-lg border border-black/[0.09] bg-surface px-3.5 py-2 text-[12px] font-medium text-primary transition-colors hover:border-black/20"
              >
                {shareCopied ? <Check size={14} className="text-emerald-600" /> : <Share2 size={14} />}
                <span>{shareCopied ? tc("copied") : t("shareInvite")}</span>
              </button>
            )}

            {editing ? (
              <>
                <button onClick={() => { setEditing(false); setForm(profile); setSaveError(null); }} className="inline-flex items-center gap-1.5 rounded-lg border border-black/[0.09] bg-surface px-3.5 py-2 text-[12px] font-medium text-primary-muted transition-colors hover:text-primary">
                  <X size={14} /> {tc("cancel")}
                </button>
                <button onClick={handleSave} disabled={saving} className="btn-gold-overlay inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-[12px] font-semibold text-white transition-colors disabled:opacity-50">
                  <span className="relative z-10 flex items-center gap-1.5"><Check size={14} /> {saving ? tc("saving") : tc("save")}</span>
                </button>
              </>
            ) : (
              <button onClick={() => setEditing(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-[12px] font-semibold text-white transition-colors hover:bg-primary/90">
                <Edit3 size={14} /> {t("editProfile")}
              </button>
            )}
          </div>
        </div>

        {needsOnboarding && !targetUid && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/25 bg-amber-500/[0.08] px-4 py-3.5">
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-primary">{t("setupBannerTitle")}</p>
              <p className="mt-0.5 text-[11.5px] text-primary-muted">{t("setupBannerDesc")}</p>
            </div>
            <button
              type="button"
              onClick={openOnboarding}
              className="shrink-0 rounded-full bg-primary px-4 py-2 text-[12px] font-semibold text-white transition-colors hover:bg-primary/90"
            >
              {t("completeSetupCta")}
            </button>
          </div>
        )}

        {snoozed && (
          <div className="mb-5 flex items-start gap-3 rounded-xl border border-amber-500/20 bg-amber-500/[0.06] px-4 py-3 text-[12.5px] text-amber-800">
            <Moon size={15} className="mt-0.5 shrink-0 text-amber-600" />
            <p className="min-w-0 flex-1 leading-relaxed">
              <strong className="font-semibold">{t("discoveryPaused")}</strong> {t("discoveryPausedBody")}
            </p>
            <button onClick={() => void setSnoozed(false)} className="shrink-0 font-semibold underline underline-offset-2">Resume</button>
          </div>
        )}

        {/* Strength */}
        <div className="mb-6 rounded-2xl border border-black/[0.07] bg-surface p-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-500/10 text-amber-600">
                <Sparkles size={15} />
              </span>
              <div>
                <p className="text-[13px] font-semibold text-primary">{t("completenessTitle")}</p>
                <p className="text-[11.5px] text-primary-muted">{t("completenessDesc")}</p>
              </div>
            </div>
            <span className="text-[18px] font-semibold tabular-nums text-primary">{profileScore}%</span>
          </div>
          <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-black/[0.06]">
            <div className="h-full rounded-full bg-primary transition-[width] duration-700" style={{ width: `${profileScore}%` }} />
          </div>
          <p className="mt-2.5 text-[11.5px] text-primary-muted">{profileTip}</p>
        </div>

        {editing && saveError && (
          <p className="mb-5 rounded-lg border border-rose-500/20 bg-rose-500/[0.06] px-4 py-3 text-[12.5px] text-rose-600">{saveError}</p>
        )}

        <div className="grid gap-5 lg:grid-cols-[340px_minmax(0,1fr)] lg:gap-8">

          {/* LEFT COLUMN: Visuals & Core Status */}
          <div className="space-y-4">

            {/* Profile Photos Grid */}
            <div className="space-y-2">
              {/* Main Photo */}
              <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-black/[0.07] bg-black/[0.03] group">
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
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-surface/90 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-primary shadow-sm backdrop-blur-md">
                      <Crown size={12} className="text-accent" /> {t("premium")}
                    </span>
                  )}
                  {profile.verified === "verified" && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-surface/90 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-primary shadow-sm backdrop-blur-md">
                      <CheckCircle size={12} className="text-[#34A853]" /> {t("verified")}
                    </span>
                  )}
                </div>

                {editing && (
                  <button
                    onClick={() => {
                      replacePhotoIndexRef.current = (form.photos?.length ?? 0) > 0 ? 0 : null;
                      fileInputRef.current?.click();
                    }}
                    className="absolute inset-0 bg-black/40 flex items-center justify-center backdrop-blur-[2px] transition-all opacity-0 group-hover:opacity-100 cursor-pointer"
                  >
                    <div className="bg-surface/20 backdrop-blur-md border border-white/30 rounded-2xl p-4 text-white flex flex-col items-center">
                      {uploadingPhoto ? (
                        <Loader2 size={32} className="mb-2 animate-spin" />
                      ) : (
                        <Camera size={32} className="mb-2" />
                      )}
                      <span className="font-semibold text-[13px]">{uploadingPhoto ? tv("verifying") : t("changePhoto")}</span>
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
                    <div key={idx} className="relative aspect-[3/4] overflow-hidden rounded-xl border border-black/[0.07] group">
                      <ProfileImage src={photo} alt="" fill className="object-cover" fallbackText={profile.fullName} />
                      {/* Top Action Row: Replace (top-left) + Delete (top-right) */}
                      <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-1 bg-gradient-to-b from-black/55 to-transparent p-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            replacePhotoIndexRef.current = idx + 1;
                            fileInputRef.current?.click();
                          }}
                          className="rounded-full bg-black/65 px-2.5 py-1 text-[10px] font-semibold text-white backdrop-blur-sm transition hover:bg-black/85 cursor-pointer"
                        >
                          {t("replacePhoto")}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemovePhoto(idx + 1)}
                          className="grid size-6 shrink-0 place-items-center rounded-full bg-black/65 text-white backdrop-blur-sm transition hover:bg-rose-600 cursor-pointer"
                          title={t("deletePhoto")}
                          aria-label={t("deletePhoto")}
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                      {/* Bottom Subtle Action: Make Main */}
                      <div className="absolute inset-x-0 bottom-0 flex justify-start bg-gradient-to-t from-black/50 to-transparent p-1.5 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={() => {
                            const current = [...(form.photos || [])];
                            const [selected] = current.splice(idx + 1, 1);
                            current.unshift(selected);
                            setForm({ ...form, photos: current });
                          }}
                          className="rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-semibold text-primary shadow-sm hover:bg-white cursor-pointer"
                        >
                          Make main
                        </button>
                      </div>
                    </div>
                  ))}
                  {(form.photos || []).length < 6 && (
                    <button
                      onClick={() => {
                        replacePhotoIndexRef.current = null;
                        fileInputRef.current?.click();
                      }}
                      className="flex aspect-square flex-col items-center justify-center rounded-xl border border-dashed border-black/[0.14] text-primary/40 transition-colors hover:border-black/25 hover:text-primary/70"
                    >
                      <ImagePlus size={20} />
                      <span className="text-[10.5px] mt-1">{tc("add")}</span>
                    </button>
                  )}
                </div>
              )}

              {photoError && (
                <div role="alert" className="rounded-xl border border-rose-500/25 bg-rose-50 px-3.5 py-2.5 text-[12px] font-medium text-rose-700">
                  {photoError}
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
            <div className="rounded-2xl border border-black/[0.07] bg-surface p-4">
              <div className="flex items-center justify-between mb-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-primary-muted">{t("verification")}</p>
                {profile.verified === "verified" && <CheckCircle size={16} className="text-[#34A853]" />}
              </div>
              {profile.verified === "verified" ? (
                <p className="text-[13px] text-primary flex items-center gap-2">
                  <CheckCircle size={15} className="text-[#34A853]" /> {t("youAreVerified")}
                </p>
              ) : profile.verified === "pending" ? (
                <div>
                  <p className="text-[13px] text-amber-600 mb-2">{t("verificationPending")}</p>
                  <p className="text-[10.5px] text-primary-muted">{t("verificationPendingHint")}</p>
                </div>
              ) : (
                <div>
                  <p className="text-[13px] text-primary-muted mb-3">{t("verificationCta")}</p>
                  <button
                    onClick={() => verificationInputRef.current?.click()}
                    disabled={uploadingVerification}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-2.5 text-[12px] font-semibold text-white transition-colors hover:bg-primary/90 disabled:opacity-50"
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
            <div className="rounded-2xl border border-black/[0.07] bg-surface p-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-primary-muted mb-1">{t("incognitoMode")}</p>
                <p className="text-[11.5px] text-primary-muted leading-snug">{t("incognitoDesc")}</p>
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
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${profile.incognito ? "bg-primary" : "bg-black/10"}`}
                aria-label={t("toggleIncognito")}
              >
                <span
                  className={`absolute top-0.5 h-5 w-5 rounded-full bg-surface shadow transition-all ${profile.incognito ? "left-[22px]" : "left-0.5"}`}
                />
              </button>
            </div>

            {/* Referral */}
            <div className="rounded-2xl border border-black/[0.07] bg-surface p-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-primary-muted mb-3">{t("inviteEarn")}</p>
              <p className="text-[11.5px] text-primary-muted mb-3">
                {inviteParts.length === 2 ? (
                  <>
                    {inviteParts[0]}<span className="font-semibold text-primary">+5 likes</span>{inviteParts[1]}
                  </>
                ) : t("inviteDesc")}
              </p>
              <div className="flex items-center gap-2 mb-3">
                <code className="flex-1 rounded-lg bg-black/[0.04] px-3 py-2 text-center text-[13px] font-semibold tracking-[0.18em] text-primary">
                  {referralCode || "…"}
                </code>
                <button
                  onClick={async () => {
                    try {
                      const shareText = `${t("joinInvite", { code: referralCode || "" })}\n${PLAY_STORE_URL}`;
                      if (typeof navigator.share === "function") {
                        await navigator.share({ title: t("inviteEarn"), text: shareText, url: PLAY_STORE_URL });
                        return;
                      }
                      await navigator.clipboard.writeText(shareText);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    } catch { /* dismissed or clipboard unavailable */ }
                  }}
                  className="inline-flex shrink-0 items-center justify-center rounded-lg bg-primary px-3 py-2 text-[12px] font-semibold text-white transition-colors hover:bg-primary/90"
                >
                  {copied ? tc("copied") : t("shareInvite")}
                </button>
              </div>
              {referralStats && referralStats.referralsCount > 0 && (
                <p className="text-[11.5px] font-medium text-emerald-600 mb-3">
                  {t("referralStats", { count: String(referralStats.referralsCount), likes: String(referralStats.likesEarned) })}
                </p>
              )}
              {!profile.referredBy ? (
                <div className="flex items-center gap-2">
                  <input
                    value={referralInput}
                    onChange={(e) => setReferralInput(e.target.value.toUpperCase().slice(0, 20))}
                    placeholder={t("enterFriendCode")}
                    className="flex-1 rounded-lg border border-black/[0.09] bg-surface px-3 py-2 text-[13px] text-primary outline-none transition-colors placeholder:text-primary/30 focus:border-primary/40"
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
                    className="inline-flex shrink-0 items-center justify-center rounded-lg bg-emerald-600 px-3 py-2 text-[12px] font-semibold text-white transition-colors hover:bg-emerald-700"
                  >
                    {tc("apply")}
                  </button>
                </div>
              ) : (
                <p className="text-[11.5px] font-medium text-emerald-600">{t("referralDone")}</p>
              )}
              {referralMsg && (
                <p className={`mt-2 text-[11.5px] font-medium ${referralMsg.ok ? "text-emerald-600" : "text-rose-500"}`}>{referralMsg.text}</p>
              )}
            </div>

            <div className="rounded-2xl border border-black/[0.07] bg-surface p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-primary-muted mb-2">{t("dailyLikes")}</p>
                <div className="flex items-baseline gap-1.5">
                  {isPremiumActive(profile) ? (
                    <span className="text-[30px] font-semibold leading-none tabular-nums text-primary">∞</span>
                  ) : (
                    <>
                      <span className="text-[30px] font-semibold leading-none tabular-nums text-primary">{profile.likesRemaining}</span>
                      <span className="text-[13px] font-medium text-primary/40">/10</span>
                    </>
                  )}
                </div>
                {isPremiumActive(profile) ? (
                  <p className="text-[10.5px] text-primary/40 mt-2">{tp("unlimitedLikes")}</p>
                ) : (
                  <p className="text-[10.5px] text-primary/40 mt-2">{t("resetsIn", { time: resetLabel })}</p>
                )}
              </div>
              <div className="flex flex-col gap-3">
                <button onClick={() => router.push("/premium")} className="btn-gold-overlay rounded-lg bg-primary px-3.5 py-2 text-[11.5px] font-semibold text-white">
                  <span className="z-10 relative">{t("getUnlimited")}</span>
                </button>
              </div>
            </div>
          </div>


          {/* RIGHT COLUMN: Details Grid */}
          <div className="space-y-6">

            {/* Header: Name, Age, Location */}
            <div>
              {editing ? (
                <div className="space-y-5 rounded-2xl border border-black/[0.07] bg-surface p-5">
                  <div>
                    <label className="mb-1.5 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">{t("fullName")}</label>
                    <input value={form.fullName || ""} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="w-full rounded-lg border border-black/[0.09] bg-surface px-3 py-2.5 text-[15px] font-medium text-primary outline-none transition-colors focus:border-primary/40" />
                  </div>
                  <div className="flex gap-6">
                    <div className="flex-1">
                      <label className="mb-1.5 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">{t("age")}</label>
                      <input type="number" value={form.age || ""} onChange={(e) => setForm({ ...form, age: Number(e.target.value) || null })} className="w-full rounded-lg border border-black/[0.09] bg-surface px-3 py-2.5 text-[15px] font-medium text-primary outline-none transition-colors focus:border-primary/40" />
                    </div>
                   <div className="flex-[2]">
                       <label className="mb-1.5 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">{t("location")}</label>
                       <button
                         onClick={() => setShowCountryPicker(true)}
                         className="w-full rounded-lg border border-black/[0.09] bg-surface px-3 py-2.5 text-[15px] font-medium text-primary outline-none transition-colors focus:border-primary/40 text-left flex items-center justify-between"
                       >
                         <span>{form.location || t("addCountry")}</span>
                         <ChevronDown size={16} className="text-primary/40" />
                       </button>
                     </div>
                  </div>

                  {/* City (manual) */}
                  <div>
                    <label className="mb-1.5 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">
                      {t("city")} <span className="text-primary/30 normal-case">{t("optional")}</span>
                    </label>
                    <input
                      type="text"
                      value={form.city || ""}
                      onChange={(e) => setForm({ ...form, city: e.target.value })}
                      placeholder={t("cityExample")}
                      className="w-full rounded-lg border border-black/[0.09] bg-surface px-3 py-2.5 text-[13.5px] text-primary outline-none transition-colors focus:border-primary/40"
                    />
                  </div>

                  {/* GPS coordinates (private — used only for distance) */}
                  <div>
                    <button
                      onClick={handleLocateEdit}
                      disabled={locating}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-black/[0.09] bg-surface px-3 py-2.5 text-[12px] font-medium text-primary transition-colors hover:border-black/20 disabled:opacity-50"
                    >
                      <Navigation size={14} className={locating ? "animate-spin" : ""} />
                      {locating ? t("locating") : t("useCurrentLocation")}
                    </button>
                    {located && !locating && !locateError && (
                      <p className="mt-2 text-[11.5px] text-emerald-600">
                        {t("locationCaptured")}
                        {locateAccuracy != null && <span className="ml-1 text-emerald-500/80">· {t("locationAccuracy", { value: locateAccuracy })}</span>}
                      </p>
                    )}
                    {locateError && <p className="mt-2 text-[11.5px] text-rose-500">{locateError}</p>}
                  </div>

                  {/* Gender */}
                  <div>
                    <label className="mb-1.5 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">{t("gender")}</label>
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
                          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-medium transition-colors ${
                            form.gender === g.value
                              ? "border-primary bg-primary text-white"
                              : "border-black/[0.1] text-primary-muted hover:border-black/25 hover:text-primary"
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
                    <h2 className="text-[30px] font-semibold tracking-tight text-primary">
                      {profile.fullName} {profile.age != null && <span className="text-[22px] font-normal text-primary-muted">{profile.age}</span>}
                    </h2>
                    {profile.gender === "man" && <span className="mb-1 text-[18px] text-primary/35" title={tl("man")}>♂</span>}
                    {profile.gender === "woman" && <span className="mb-1 text-[18px] text-primary/35" title={tl("woman")}>♀</span>}
                    {profile.gender === "non_binary" && <span className="mb-1 text-[18px] text-primary/35" title={tl("nonBinary")}>⚧</span>}
                  </div>
                  <div className="my-2"><ProfileUid uid={profile.uid} /></div>
                  {formatProfileLocation(profile) && (
                    <p className="mt-1 flex items-center gap-1.5 text-[13px] text-primary-muted">
                      <MapPin size={18} className="text-primary/40" /> {formatProfileLocation(profile)}
                    </p>
                  )}
                </>
              )}
            </div>

            {/* Looking For — PRIMARY preference (gender + age range) */}
            <div className="rounded-2xl border border-black/[0.07] bg-surface p-5">
              <p className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-primary-muted">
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
                        className={`rounded-full border px-3 py-1.5 text-[12px] font-medium transition-colors ${
                          form.lookingFor === val
                            ? "border-primary bg-primary text-white"
                            : "border-black/[0.1] text-primary-muted hover:border-black/25 hover:text-primary"
                        }`}
                      >
                        {tl(labelKey(val))}
                      </button>
                    ))}
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">{t("ageRange")}</label>
                    <div className="flex items-center gap-3">
                      <div className="flex-1">
                        <label className="mb-1 block text-[10px] font-medium uppercase tracking-[0.1em] text-primary-muted">{t("ageFrom")}</label>
                        <input
                          type="number"
                          min={18}
                          max={99}
                          value={form.ageMin ?? ""}
                          onChange={(e) => setForm({ ...form, ageMin: Number(e.target.value) || null })}
                          className="w-full rounded-lg border border-black/[0.09] bg-surface px-3 py-2.5 text-center text-[15px] font-medium text-primary outline-none focus:border-primary/40"
                        />
                      </div>
                      <span className="text-primary/30 text-[16px] mt-4">—</span>
                      <div className="flex-1">
                        <label className="mb-1 block text-[10px] font-medium uppercase tracking-[0.1em] text-primary-muted">{t("ageTo")}</label>
                        <input
                          type="number"
                          min={18}
                          max={99}
                          value={form.ageMax ?? ""}
                          onChange={(e) => setForm({ ...form, ageMax: Number(e.target.value) || null })}
                          className="w-full rounded-lg border border-black/[0.09] bg-surface px-3 py-2.5 text-center text-[15px] font-medium text-primary outline-none focus:border-primary/40"
                        />
                      </div>
                    </div>
                    <p className="mt-2 text-[11px] text-primary-muted">{t("lookingForRequired")}</p>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="rounded-full bg-primary px-3 py-1.5 text-[12px] font-medium text-white">
                    {profile.lookingFor ? tl(labelKey(profile.lookingFor)) : "—"}
                  </span>
                  {profile.ageMin != null && profile.ageMax != null && (
                    <span className="text-[14px] font-medium text-primary">
                      {profile.ageMin}–{profile.ageMax}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Outlined Stats Grid */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <GridItem
                icon={<Ruler size={18} />}
                label={t("height")}
                value={form.height ? `${form.height} cm` : ""}
                addLabel={tc("add")}
                editing={editing}
                editNode={<input type="number" value={form.height || ""} onChange={(e) => setForm({ ...form, height: Number(e.target.value) || null })} className="w-full bg-transparent text-right text-[13px] font-medium text-primary outline-none" placeholder="cm" />}
              />
              <GridItem
                icon={<Briefcase size={18} />}
                label={t("occupation")}
                value={form.occupation}
                addLabel={tc("add")}
                editing={editing}
                editNode={<input type="text" value={form.occupation || ""} onChange={(e) => setForm({ ...form, occupation: e.target.value })} className="w-full bg-transparent text-right text-[13px] font-medium text-primary outline-none" placeholder={t("addOccupation")} />}
              />
              <GridItem
                icon={<GraduationCap size={18} />}
                label={t("education")}
                value={form.education}
                addLabel={tc("add")}
                editing={editing}
                editNode={<input type="text" value={form.education || ""} onChange={(e) => setForm({ ...form, education: e.target.value })} className="w-full bg-transparent text-right text-[13px] font-medium text-primary outline-none" placeholder={t("addEducation")} />}
              />
              <GridItem
                icon={<Cigarette size={18} />}
                label={t("smoking")}
                value={form.smoking ? tl(labelKey(form.smoking)) : ""}
                addLabel={tc("add")}
                editing={editing}
                editNode={
                  <select value={form.smoking || ""} onChange={(e) => setForm({ ...form, smoking: e.target.value as UserProfile["smoking"] })} className="w-full bg-transparent text-right text-[13px] font-medium text-primary outline-none">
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
                  <select value={form.drinking || ""} onChange={(e) => setForm({ ...form, drinking: e.target.value as UserProfile["drinking"] })} className="w-full bg-transparent text-right text-[13px] font-medium text-primary outline-none">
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
                  <select value={form.exercise || ""} onChange={(e) => setForm({ ...form, exercise: e.target.value as UserProfile["exercise"] })} className="w-full bg-transparent text-right text-[13px] font-medium text-primary outline-none">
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
                  <select value={form.chronotype || ""} onChange={(e) => setForm({ ...form, chronotype: e.target.value as UserProfile["chronotype"] })} className="w-full bg-transparent text-right text-[13px] font-medium text-primary outline-none">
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
                  <select value={form.kids || ""} onChange={(e) => setForm({ ...form, kids: e.target.value as UserProfile["kids"] })} className="w-full bg-transparent text-right text-[13px] font-medium text-primary outline-none">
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
                  <select value={form.politics || ""} onChange={(e) => setForm({ ...form, politics: e.target.value as UserProfile["politics"] })} className="w-full bg-transparent text-right text-[13px] font-medium text-primary outline-none">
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
                  <select value={form.religion || ""} onChange={(e) => setForm({ ...form, religion: e.target.value as UserProfile["religion"] })} className="w-full bg-transparent text-right text-[13px] font-medium text-primary outline-none">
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
                  <select value={form.zodiac || ""} onChange={(e) => setForm({ ...form, zodiac: e.target.value as UserProfile["zodiac"] })} className="w-full bg-transparent text-right text-[13px] font-medium text-primary outline-none">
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
                  <select value={form.ethnicity || ""} onChange={(e) => setForm({ ...form, ethnicity: e.target.value as UserProfile["ethnicity"] })} className="w-full bg-transparent text-right text-[13px] font-medium text-primary outline-none">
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
                  <button onClick={() => setShowLanguagePicker(true)} className="text-right text-primary-muted hover:text-primary text-[13px] underline">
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
                  <select value={form.diet || ""} onChange={(e) => setForm({ ...form, diet: e.target.value as UserProfile["diet"] })} className="w-full bg-transparent text-right text-[13px] font-medium text-primary outline-none">
                    <option value="" disabled>{tc("select")}</option>
                    {(["vegan", "vegetarian", "pescatarian", "kosher", "halal", "carnivore", "omnivore", "other"] as const).map((val) => (<option key={val} value={val}>{tl(labelKey(val))}</option>))}
                  </select>
                }
              />
            </div>

            <div>
              <h3 className="mb-3 text-[15px] font-semibold text-primary">
                {t("bioTitle")}
              </h3>
              {editing ? (
                <textarea
                  value={form.bio || ""}
                  onChange={(e) => setForm({ ...form, bio: e.target.value })}
                  rows={4}
                  maxLength={500}
                  placeholder={t("bioPlaceholder")}
                  className="w-full resize-none rounded-xl border border-black/[0.09] bg-surface p-4 text-[13.5px] leading-relaxed text-primary outline-none transition-colors placeholder:text-primary/35 focus:border-primary/40"
                />
              ) : (
                <div className="whitespace-pre-wrap break-words rounded-2xl border border-black/[0.07] bg-surface p-5 text-[14px] leading-relaxed text-primary">
                  {profile.bio || <span className="text-primary-muted">{t("noBio")}</span>}
                </div>
              )}
            </div>

            {editing && <ProfilePromptAnswersEditor onSaved={(answers) => updateStore({ promptAnswers: answers })} />}
            {editing && (
              <button
                type="button"
                onClick={() => router.push("/relationship")}
                className="w-full rounded-full border border-black/[0.1] px-4 py-2.5 text-sm font-medium text-primary transition-colors hover:border-primary/40"
              >
                {t("relationshipHubLink")}
              </button>
            )}

            {/* Favorites Section */}
            <div>
              <h3 className="mb-3 text-[15px] font-semibold text-primary">{t("favoritesTitle")}</h3>
              {editing ? (
                <div className="rounded-2xl border border-black/[0.07] bg-surface p-4">
                  <div className="flex flex-wrap gap-2">
                    {["Travel", "Music", "Movies", "Food", "Fitness", "Reading", "Gaming", "Cooking", "Photography", "Art", "Dancing", "Hiking", "Yoga", "Coffee", "Wine"].map(fav => {
                      const selected = (form.favorites || []).includes(fav);
                      return (
                        <button
                          key={fav}
                          onClick={() => toggleFavorite(fav)}
                          className={`rounded-full border px-3 py-1.5 text-[12px] font-medium transition-colors ${selected ? "border-primary bg-primary text-white" : "border-black/[0.1] text-primary-muted hover:border-black/25 hover:text-primary"}`}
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
                      <span key={fav} className="rounded-full border border-accent/30 px-3 py-1.5 text-[12px] font-medium text-accent">
                        {fav}
                      </span>
                    ))
                  ) : (
                    <span className="text-[13px] text-primary-muted">{t("noFavorites")}</span>
                  )}
                </div>
              )}
            </div>

            {/* Interests Section */}
            <div>
              <h3 className="mb-3 text-[15px] font-semibold text-primary">{t("interests")}</h3>
              {editing ? (
                <div className="rounded-2xl border border-black/[0.07] bg-surface p-4">
                  <div className="flex flex-wrap gap-3">
                    {DEFAULT_INTERESTS.map((interest) => {
                      const selected = (form.interests || []).includes(interest);
                      return (
                        <button
                          key={interest}
                          onClick={() => toggleInterest(interest)}
                          className={`rounded-full border px-3 py-1.5 text-[12px] font-medium transition-colors ${selected ? "border-primary bg-primary text-white" : "border-black/[0.1] text-primary-muted hover:border-black/25 hover:text-primary"}`}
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
                      <span key={interest} className="rounded-full border border-black/[0.1] px-3 py-1.5 text-[12px] font-medium text-primary">
                        {interest}
                      </span>
                    ))
                  ) : (
                    <span className="text-[13px] text-primary-muted">{t("noInterests")}</span>
                  )}
                </div>
              )}
            </div>

            {/* Dating Prompts Section */}
            <div>
              <h3 className="mb-3 text-[15px] font-semibold text-primary">{t("datingPrompts")}</h3>
              <div className="space-y-2">
                {prompts.map((p, idx) => (
                  <div key={idx} className="rounded-2xl border border-black/[0.07] bg-surface p-4">
                    <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-primary-muted">{p.q}</p>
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
                        className="w-full rounded-lg border border-black/[0.09] bg-surface p-3 text-[13px] text-primary outline-none focus:border-primary/40"
                      />
                    ) : (
                      <p className="text-[13px] leading-relaxed text-primary">{p.a}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Generous bottom clearance */}
            <div className="h-24 w-full shrink-0" aria-hidden="true" />
          </div>
        </div>
      </div>

      {/* Language Picker Modal */}
      {showLanguagePicker && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-surface shadow-2xl sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-black/[0.06] px-5 py-4">
              <h2 className="text-[14.5px] font-semibold text-primary">{t("languages")}</h2>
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
                      className={`rounded-full border px-3 py-1.5 text-[12px] font-medium transition-colors ${selected ? "border-primary bg-primary text-white" : "border-black/[0.1] bg-surface text-primary-muted hover:border-black/25"}`}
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
                className="w-full rounded-lg bg-primary py-3 text-[13px] font-semibold text-white transition-colors hover:bg-primary/90"
              >
                {tc("done")} ({tc("selected", { count: String(form.languages?.length || 0) })})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Country Picker Modal */}
      {showCountryPicker && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-surface shadow-2xl sm:rounded-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-black/[0.06]">
              <h2 className="text-[15px] font-semibold text-primary">{t("countryTitle")}</h2>
              <button onClick={() => { setShowCountryPicker(false); setCountrySearch(""); }} className="p-2 text-primary/40 hover:text-primary-muted rounded-full hover:bg-black/[0.06]">
                <X size={20} />
              </button>
            </div>
            <div className="px-5 py-3 border-b border-black/[0.06]">
              <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-primary/40" />
                <input
                  type="text"
                  value={countrySearch}
                  onChange={(e) => setCountrySearch(e.target.value)}
                  placeholder={t("searchCountries")}
                  className="w-full pl-10 pr-4 py-2.5 bg-black/[0.03] border border-black/[0.09] rounded-xl text-[13px] focus:outline-none focus:border-primary/40"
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
                    className={`w-full text-left px-5 py-3 text-[13px] transition-colors border-b border-black/[0.04] ${form.location === c ? "bg-primary text-white" : "text-primary hover:bg-black/[0.03]"}`}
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
    <div className={`flex items-center justify-between gap-3 rounded-xl border bg-surface px-3.5 py-3 transition-colors ${editing ? 'border-primary/30' : 'border-black/[0.07] hover:border-black/[0.14]'}`}>
      <span className="flex min-w-0 items-center gap-2.5 text-primary-muted">
        {icon}
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.1em]">{label}</span>
      </span>
      <div className="flex min-w-0 max-w-[58%] items-center gap-2">
        {editing ? (
          editNode
        ) : (
          <span className="truncate text-[13px] font-medium text-primary">{value || <span className="font-normal text-primary/35">{addLabel}</span>}</span>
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
