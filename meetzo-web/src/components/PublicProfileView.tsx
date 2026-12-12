"use client";

import ProfileUid from "@/components/ProfileUid";
import { useState, useEffect } from "react";
import { useLocale, useTranslations } from "next-intl";
import ProfileImage from "@/components/ProfileImage";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { recordSwipe, getProfile } from "@/lib/database";
import { isPremiumActive } from "@/lib/plans";
import { playSound } from "@/lib/sound";
import { formatDistance, useDistanceUnit } from "@/lib/distance";
import { formatProfileLocation } from "@/lib/profileLocation";
import { Loading } from "@/components/Loading";
import type { UserProfile } from "@/types/profile";
import {
  Heart, CheckCircle, Crown, MapPin, Briefcase, GraduationCap,
  Sparkles, Share2, Check, ArrowLeft, ExternalLink, MessageCircle,
  Wine, Cigarette, Dumbbell, Moon, Baby, Church, ChevronLeft, ChevronRight, Loader2
} from "lucide-react";

interface PublicProfileViewProps {
  targetUid: string;
  onBack?: () => void;
}

export default function PublicProfileView({ targetUid, onBack }: PublicProfileViewProps) {
  const router = useRouter();
  const locale = useLocale();
  const td = useTranslations("profileDetail");
  const tp = useTranslations("profile");
  const tc = useTranslations("common");
  const { user } = useAuth();
  const { profile: myProfile, updateProfile: updateMyProfile } = useAppStore();
  const distanceUnit = useDistanceUnit();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [shareCopied, setShareCopied] = useState(false);
  const [liking, setLiking] = useState(false);
  const [liked, setLiked] = useState(false);
  const [matched, setMatched] = useState(false);
  // Shown when the API refuses a like (out of daily likes, session expired) so
  // the button does not silently keep saying "Like & Connect".
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function fetchTarget() {
      setLoading(true);
      setError(null);
      try {
        // Fetched through database.ts (apiFetch → API worker). /api/profile
        // does not exist on the site origin, so a same-origin fetch 404s.
        const data = await getProfile(targetUid, true);
        if (cancelled) return;
        if (data?.uid) {
          setProfile(data);
        } else {
          setError("Profile not found");
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load profile");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    if (targetUid) {
      void fetchTarget();
    }
    return () => {
      cancelled = true;
    };
  }, [targetUid, user]);

  const handleShare = async () => {
    if (!profile) return;
    // Share links always point at the discover deck, where the profile opens
    // as a popup for both members and (after sign-in) new visitors.
    const shareOrigin = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online").replace(/\/$/, "");
    // Keep the sharer's language so the recipient opens the deck in the same
    // locale instead of always landing on /en.
    const shareUrl = `${shareOrigin}/${locale}?profile=${encodeURIComponent(targetUid)}`;
    const shareData = {
      title: td("shareTitle", { name: profile.fullName }),
      text: td("shareText", { name: profile.fullName }),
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
      // cancelled
    }
  };

  const handleLike = async () => {
    if (!profile || liking || liked) return;
    if (!user) {
      // Not signed in yet: resume on the discover deck after sign-in, where
      // the shared profile opens as a popup. The href stays locale-free — the
      // next-intl router prepends the active locale, so carrying it here twice
      // produced /en/en?profile=… (a 404).
      const returnUrl = `/?profile=${encodeURIComponent(targetUid)}`;
      router.push(`/auth?returnUrl=${encodeURIComponent(returnUrl)}`);
      return;
    }

    // Same guard the deck uses: a free account with no daily likes left cannot
    // start a request that the API is going to refuse.
    if (!isPremiumActive(myProfile) && typeof myProfile?.likesRemaining === "number" && myProfile.likesRemaining <= 0) {
      setNotice("You're out of likes for today. They refill tomorrow — or upgrade for unlimited likes.");
      return;
    }

    setLiking(true);
    setNotice(null);
    playSound("swipe_like");
    try {
      if (!isPremiumActive(myProfile) && typeof myProfile?.likesRemaining === "number") {
        updateMyProfile({ likesRemaining: Math.max(0, myProfile.likesRemaining - 1) });
      }

      const res = await recordSwipe({
        swiperUid: user.uid,
        targetUid: profile.uid,
        action: "like",
        createdAt: new Date().toISOString(),
      });

      if (res.limited || !res.success) {
        // Nothing was recorded: put the guessed-away like back and say why.
        if (typeof res.likesRemaining === "number") {
          updateMyProfile({ likesRemaining: res.likesRemaining });
        } else if (!isPremiumActive(myProfile) && typeof myProfile?.likesRemaining === "number") {
          updateMyProfile({ likesRemaining: myProfile.likesRemaining + 1 });
        }
        setNotice(res.error || "Couldn't send that like. Check your connection and try again.");
      } else if (res.success) {
        setLiked(true);
        if (res.matched) {
          playSound("match");
          setMatched(true);
        }
        if (typeof res.likesRemaining === "number") {
          updateMyProfile({ likesRemaining: res.likesRemaining });
        }
      }
    } catch (e) {
      console.error("Like failed:", e);
      setNotice("Couldn't send that like. Check your connection and try again.");
    } finally {
      setLiking(false);
    }
  };

  if (loading) {
    return (
      <div className="flex-1 w-full min-h-[70vh] flex flex-col items-center justify-center p-6 bg-surface">
        <Loading size="lg" />
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="flex-1 w-full min-h-[70vh] flex flex-col items-center justify-center p-6 text-center bg-surface">
        <div className="w-16 h-16 rounded-full bg-rose-50 flex items-center justify-center text-rose-500 mb-4 shadow-sm">
          <Heart size={28} />
        </div>
        <h2 className="text-xl font-serif font-bold text-primary mb-2">{td("profileUnavailable")}</h2>
        <p className="text-sm text-primary-muted max-w-sm mb-6 leading-relaxed">
          {td("profileUnavailableDesc")}
        </p>
        <button
          onClick={() => (onBack ? onBack() : router.push("/"))}
          className="px-6 py-2.5 bg-primary text-white text-xs font-bold rounded-full uppercase tracking-wider shadow-sm hover:opacity-90 transition-all"
        >
          {td("exploreSingles")}
        </button>
      </div>
    );
  }

  // A member who has not uploaded a photo still needs a face in the frame.
  // This used to name /placeholder-avatar.png, a file public/ never contained,
  // so the shared profile page showed a broken-image icon instead.
  const photos = profile.photos && profile.photos.length > 0 ? profile.photos : ["/placeholder-avatar.svg"];
  const locationLabel = formatProfileLocation(profile);
  const currentPhoto = photos[photoIndex] || photos[0];

  return (
    <div className="flex-1 min-h-0 w-full overflow-y-auto overscroll-none bg-surface pb-24 lg:pb-12">
      {/* Header bar */}
      <div className="sticky top-0 z-30 bg-surface/90 backdrop-blur-md px-4 py-3 flex items-center justify-between border-b border-black/5">
        <button
          onClick={() => (onBack ? onBack() : router.push("/"))}
          className="flex items-center gap-1.5 text-xs font-semibold text-primary/70 hover:text-primary transition-colors py-1.5 px-3 rounded-full hover:bg-black/5"
        >
          <ArrowLeft size={16} />
          <span>Back</span>
        </button>

        <span className="font-serif text-lg font-medium text-primary">Meetzo</span>

        <button
          onClick={handleShare}
          className="flex items-center gap-1.5 text-xs font-semibold text-primary/80 hover:text-primary transition-colors py-1.5 px-3 rounded-full bg-black/5 hover:bg-black/10"
        >
          {shareCopied ? <Check size={14} className="text-emerald-600" /> : <Share2 size={14} />}
          <span>{shareCopied ? tc("copied") : tp("shareInvite")}</span>
        </button>
      </div>

      <div className="max-w-xl mx-auto px-4 py-4 sm:py-6">
        {/* Photo Gallery Card */}
        <div className="relative aspect-[3/4] w-full rounded-3xl overflow-hidden bg-surface-muted shadow-xl border border-black/5">
          <ProfileImage
            src={currentPhoto}
            alt={profile.fullName}
            fill
            priority
            className="object-cover"
            fallbackText={profile.fullName}
            sizes="(max-width: 640px) 100vw, 540px"
          />

          {/* Photo Dots */}
          {photos.length > 1 && (
            <div className="absolute top-3 inset-x-0 flex justify-center gap-1.5 z-20 px-4">
              {photos.map((_, i) => (
                <div
                  key={i}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    i === photoIndex ? "w-6 bg-white shadow-sm" : "w-1.5 bg-white/40"
                  }`}
                />
              ))}
            </div>
          )}

          {/* Left / Right touch zones */}
          {photos.length > 1 && (
            <>
              <button
                aria-label={td("prevPhoto")}
                onClick={() => setPhotoIndex((p) => (p > 0 ? p - 1 : photos.length - 1))}
                className="absolute left-2 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/30 backdrop-blur-md text-white flex items-center justify-center opacity-80 hover:opacity-100 transition-opacity"
              >
                <ChevronLeft size={20} />
              </button>
              <button
                aria-label={td("nextPhoto")}
                onClick={() => setPhotoIndex((p) => (p < photos.length - 1 ? p + 1 : 0))}
                className="absolute right-2 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/30 backdrop-blur-md text-white flex items-center justify-center opacity-80 hover:opacity-100 transition-opacity"
              >
                <ChevronRight size={20} />
              </button>
            </>
          )}

          {/* Bottom Gradient overlay */}
          <div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/85 via-black/40 to-transparent pointer-events-none" />

          {/* Header over photo */}
          <div className="absolute bottom-4 inset-x-4 text-white z-10 pointer-events-none">
            <div className="flex items-center gap-2">
              <h1 className="text-2xl sm:text-3xl font-serif font-bold tracking-tight text-white drop-shadow-sm">
                {profile.fullName}
              </h1>
              {profile.age && (
                <span className="text-2xl sm:text-3xl font-light text-white/90">
                  {profile.age}
                </span>
              )}
              {profile.verified === "verified" && (
                <CheckCircle size={22} className="text-blue-400 fill-blue-400/20" />
              )}
              {profile.planTier !== "free" && (
                <Crown size={22} className="text-amber-300 fill-amber-300/30" />
              )}
            </div>

            {locationLabel && (
              <div className="flex items-center gap-1.5 text-xs text-white/90 mt-1 font-medium">
                <MapPin size={13} className="text-rose-400" />
                <span>{locationLabel}</span>
                {typeof profile.distanceKm === "number" && (
                  <span>· {formatDistance(profile.distanceKm, distanceUnit)}</span>
                )}
              </div>
            )}
          </div>
        </div>

        {user && <div className="mt-4"><ProfileUid uid={profile.uid} canSendGift={user.uid !== profile.uid} /></div>}

        {/* Bio Card */}
        {profile.bio && (
          <div className="mt-4 p-5 rounded-2xl bg-white border border-black/5 shadow-xs">
            <h2 className="text-xs font-bold uppercase tracking-wider text-primary/40 mb-2">{td("aboutMe")}</h2>
            <p className="text-sm text-primary leading-relaxed whitespace-pre-wrap">{profile.bio}</p>
          </div>
        )}

        {/* Occupation / Education */}
        {(profile.occupation || profile.education) && (
          <div className="mt-3 p-4 rounded-2xl bg-white border border-black/5 shadow-xs flex flex-wrap gap-4 text-xs font-medium text-primary">
            {profile.occupation && (
              <div className="flex items-center gap-2">
                <Briefcase size={15} className="text-primary/50" />
                <span>{profile.occupation}</span>
              </div>
            )}
            {profile.education && (
              <div className="flex items-center gap-2">
                <GraduationCap size={15} className="text-primary/50" />
                <span>{profile.education}</span>
              </div>
            )}
          </div>
        )}

        {/* Icebreaker */}
        {profile.icebreakerQuestion && profile.icebreakerAnswer && (
          <div className="mt-3 p-5 rounded-2xl bg-gradient-to-br from-amber-500/5 to-primary/5 border border-amber-500/20 shadow-xs">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-700 mb-1.5">
              <Sparkles size={13} />
              <span>{profile.icebreakerQuestion}</span>
            </div>
            <p className="text-sm font-medium text-primary leading-relaxed italic">
              &ldquo;{profile.icebreakerAnswer}&rdquo;
            </p>
          </div>
        )}

        {profile.promptAnswers && profile.promptAnswers.length > 0 && (
          <div className="mt-3 grid gap-3">
            {profile.promptAnswers.filter((answer) => answer.status !== "flagged" && answer.status !== "hidden").map((answer) => (
              <article key={answer.promptId} className="rounded-2xl border border-primary/10 bg-white p-5 shadow-xs">
                <h3 className="text-xs font-bold uppercase tracking-wider text-primary/45">{answer.promptText}</h3>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm font-medium leading-relaxed text-primary">{answer.answerText}</p>
              </article>
            ))}
          </div>
        )}

        {/* Interests */}
        {profile.interests && profile.interests.length > 0 && (
          <div className="mt-4 p-5 rounded-2xl bg-white border border-black/5 shadow-xs">
            <h2 className="text-xs font-bold uppercase tracking-wider text-primary/40 mb-3">Interests</h2>
            <div className="flex flex-wrap gap-2">
              {profile.interests.map((item) => (
                <span
                  key={item}
                  className="px-3 py-1.5 rounded-full text-xs font-semibold bg-primary/[0.04] text-primary border border-primary/10"
                >
                  {item}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Lifestyle */}
        <div className="mt-4 p-5 rounded-2xl bg-white border border-black/5 shadow-xs">
          <h2 className="text-xs font-bold uppercase tracking-wider text-primary/40 mb-3">{td("lifestyleTraits")}</h2>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            {profile.drinking && profile.drinking !== "prefer_not_to_say" && (
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-surface-muted text-primary">
                <Wine size={14} className="text-amber-500" />
                <span className="capitalize">{profile.drinking.replace(/_/g, " ")}</span>
              </div>
            )}
            {profile.smoking && profile.smoking !== "prefer_not_to_say" && (
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-surface-muted text-primary">
                <Cigarette size={14} className="text-rose-500" />
                <span className="capitalize">{profile.smoking.replace(/_/g, " ")}</span>
              </div>
            )}
            {profile.exercise && (
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-surface-muted text-primary">
                <Dumbbell size={14} className="text-blue-500" />
                <span className="capitalize">{profile.exercise.replace(/_/g, " ")}</span>
              </div>
            )}
            {profile.chronotype && profile.chronotype !== "unsure" && (
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-surface-muted text-primary">
                <Moon size={14} className="text-indigo-500" />
                <span className="capitalize">{profile.chronotype.replace(/_/g, " ")}</span>
              </div>
            )}
            {profile.kids && profile.kids !== "not_sure" && (
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-surface-muted text-primary">
                <Baby size={14} className="text-purple-500" />
                <span className="capitalize">{profile.kids.replace(/_/g, " ")}</span>
              </div>
            )}
            {profile.religion && profile.religion !== "prefer_not_to_say" && (
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-surface-muted text-primary">
                <Church size={14} className="text-emerald-600" />
                <span className="capitalize">{profile.religion.replace(/_/g, " ")}</span>
              </div>
            )}
          </div>
        </div>

        {/* Action Button CTA */}
        <div className="mt-6 flex flex-col gap-3">
          {notice && (
            <div role="alert" className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-center">
              <p className="text-xs font-semibold text-amber-800">{notice}</p>
            </div>
          )}
          {matched ? (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-center animate-in zoom-in-95">
              <p className="text-sm font-bold text-emerald-800 mb-2">🎉 It&apos;s a Match with {profile.fullName}!</p>
              <button
                onClick={() => router.push(`/chat?match=${[user?.uid, profile.uid].sort().join("_")}`)}
                className="w-full py-3 bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-bold text-xs uppercase tracking-wider rounded-xl shadow-md hover:opacity-95 transition-all flex items-center justify-center gap-2"
              >
                <MessageCircle size={16} />
                <span>Chat with {profile.fullName}</span>
              </button>
            </div>
          ) : liked ? (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-center">
              <p className="text-xs font-bold text-rose-700">❤️ You liked {profile.fullName}! We&apos;ll notify you when they like you back.</p>
            </div>
          ) : (
            <button
              onClick={handleLike}
              disabled={liking}
              className="w-full py-4 bg-gradient-to-r from-rose-500 via-pink-500 to-amber-500 text-white font-bold text-sm uppercase tracking-wider rounded-2xl shadow-lg hover:shadow-xl hover:scale-[1.01] active:scale-[0.98] transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {liking ? (
                <Loader2 size={18} className="animate-spin" />
              ) : (
                <Heart size={18} fill="currentColor" />
              )}
              <span>{user ? `Like & Connect with ${profile.fullName}` : `Connect with ${profile.fullName}`}</span>
            </button>
          )}

          {/* Deep link button to open in App */}
          <a
            href={`meetzo://profile/${profile.uid}`}
            className="w-full py-3 bg-primary/5 hover:bg-primary/10 text-primary font-semibold text-xs rounded-xl transition-all flex items-center justify-center gap-2 text-center"
          >
            <ExternalLink size={14} />
            <span>{td("openInApp")}</span>
          </a>
        </div>
      </div>
    </div>
  );
}
