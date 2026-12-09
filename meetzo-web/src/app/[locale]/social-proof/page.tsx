"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch } from "@/lib/api";
import { useRouter } from "@/i18n/navigation";
// Brand marks were removed from lucide-react; keep the platform names used by
// the data model and map each to the closest generic glyph.
import {
/* eslint-disable @next/next/no-img-element -- member-uploaded images come from arbitrary CDN/R2 URLs; next/image would need a remotePatterns entry per host */
  Shield, Link2, Award, Star, CheckCircle, X as _X, Plus, Globe, Loader2, Heart,
  MessageSquare, Briefcase, GraduationCap, DollarSign, Search, UserCheck,
  Medal, Trophy, Crown, Sparkles, AlertCircle as _AlertCircle, Info as _Info,
  Camera as Instagram,
  Building2 as Linkedin,
  MessageCircle as Twitter,
  Code as Github,
  Users as Facebook,
  Music as Tiktok,
  Play as Youtube,
  BadgeCheck as Verify,
} from "lucide-react";

interface VerificationBadge {
  id: string;
  type: string;
  status: string;
  provider: string;
  verifiedAt?: string;
  expiresAt?: string;
}

interface SocialLink {
  id: string;
  platform: string;
  username: string;
  url: string;
  verified: boolean;
  verificationMethod?: string;
  verifiedAt?: string;
}

interface TrustScore {
  userId: string;
  overallScore: number;
  breakdown: {
    profileCompleteness: number;
    verificationBadges: number;
    socialLinks: number;
    accountAge: number;
    activityLevel: number;
    positiveInteractions: number;
    reportHistory: number;
    responseRate: number;
  };
  tier: string;
  details: {
    verifiedBadgeCount?: number;
    verifiedSocialLinkCount?: number;
    endorsementCount?: number;
    accountAgeDays?: number;
    responseRate?: number;
  };
}

interface Endorsement {
  id: string;
  fromUserId: string;
  toUserId: string;
  type: string;
  message?: string;
  isPublic: boolean;
  createdAt: string;
  fromName: string;
  fromPhotos: string[];
}

const BADGE_TYPES = [
  { type: "photo", label: "Photo Verification", icon: UserCheck, color: "blue", premium: false },
  { type: "video", label: "Video Verification", icon: Verify, color: "purple", premium: false },
  { type: "phone", label: "Phone Verification", icon: Shield, color: "green", premium: false },
  { type: "email", label: "Email Verification", icon: MessageSquare, color: "indigo", premium: false },
  { type: "social", label: "Social Media", icon: Link2, color: "pink", premium: false },
  { type: "background", label: "Background Check", icon: Search, color: "amber", premium: true },
  { type: "income", label: "Income Verification", icon: DollarSign, color: "emerald", premium: true },
  { type: "education", label: "Education", icon: GraduationCap, color: "violet", premium: true },
  { type: "employment", label: "Employment", icon: Briefcase, color: "orange", premium: true },
];

const SOCIAL_PLATFORMS = [
  { platform: "instagram", label: "Instagram", icon: Instagram, color: "from-purple-500 to-pink-500" },
  { platform: "linkedin", label: "LinkedIn", icon: Linkedin, color: "from-blue-600 to-blue-400" },
  { platform: "twitter", label: "X (Twitter)", icon: Twitter, color: "from-gray-800 to-gray-600" },
  { platform: "github", label: "GitHub", icon: Github, color: "from-gray-900 to-gray-700" },
  { platform: "facebook", label: "Facebook", icon: Facebook, color: "from-blue-500 to-blue-700" },
  { platform: "tiktok", label: "TikTok", icon: Tiktok, color: "from-pink-500 to-black" },
  { platform: "youtube", label: "YouTube", icon: Youtube, color: "from-red-500 to-red-700" },
  { platform: "website", label: "Website", icon: Globe, color: "from-indigo-500 to-purple-500" },
  { platform: "other", label: "Other", icon: Sparkles, color: "from-gray-500 to-gray-300" },
];

const ENDORSEMENT_TYPES = [
  { type: "vouch", label: "Vouch", icon: Heart, color: "red" },
  { type: "date_feedback", label: "Great Date", icon: Star, color: "amber" },
  { type: "character", label: "Good Character", icon: Shield, color: "blue" },
  { type: "professional", label: "Professional", icon: Briefcase, color: "indigo" },
  { type: "fun", label: "Fun to Talk To", icon: MessageSquare, color: "pink" },
  { type: "respectful", label: "Respectful", icon: Award, color: "purple" },
  { type: "communicative", label: "Great Communicator", icon: MessageSquare, color: "green" },
];

const TIER_INFO = {
  new: { label: "New Member", icon: Sparkles, color: "gray", next: "building" },
  building: { label: "Building Trust", icon: Trophy, color: "amber", next: "established" },
  established: { label: "Established", icon: Medal, color: "orange", next: "trusted" },
  trusted: { label: "Trusted", icon: Crown, color: "purple", next: "verified" },
  verified: { label: "Verified", icon: Trophy, color: "gold", next: null },
};

export default function SocialProofPage() {
  const t = useTranslations("socialProof");
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [badges, setBadges] = useState<VerificationBadge[]>([]);
  const [socialLinks, setSocialLinks] = useState<SocialLink[]>([]);
  const [trustScore, setTrustScore] = useState<TrustScore | null>(null);
  const [endorsements, setEndorsements] = useState<Endorsement[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"badges" | "links" | "trust" | "endorsements">("badges");
  const [showAddLink, setShowAddLink] = useState(false);
  const [newLink, setNewLink] = useState({ platform: "instagram", username: "", url: "" });
  const [verifyingLink, setVerifyingLink] = useState<string | null>(null);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const [badgesRes, linksRes, trustRes, endorsementsRes] = await Promise.all([
        apiFetch("/api/social-proof/badges"),
        apiFetch("/api/social-proof/links"),
        apiFetch("/api/social-proof/trust-score"),
        apiFetch("/api/social-proof/endorsements"),
      ]);

      if (badgesRes.ok) {
        const data = await badgesRes.json();
        setBadges(data.badges.all || []);
      }
      if (linksRes.ok) {
        const data = await linksRes.json();
        setSocialLinks(data.links || []);
      }
      if (trustRes.ok) {
        const data = await trustRes.json();
        setTrustScore(data.trustScore);
      }
      if (endorsementsRes.ok) {
        const data = await endorsementsRes.json();
        setEndorsements(data.endorsements || []);
      }
    } catch (err) {
      console.error("Failed to fetch social proof data:", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const requestVerification = async (type: string) => {
    try {
      const res = await apiFetch("/api/social-proof/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, provider: "meetzo", data: {} }),
      });
      if (res.ok) {
        alert(t("verificationRequested"));
        fetchData();
      } else {
        const err = await res.json();
        alert(err.error || t("verificationFailed"));
      }
    } catch (err) {
      console.error("Verification request failed:", err);
    }
  };

  const addSocialLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLink.username.trim()) return;

    try {
      const res = await apiFetch("/api/social-proof/links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newLink),
      });
      if (res.ok) {
        alert(t("linkAdded"));
        setShowAddLink(false);
        setNewLink({ platform: "instagram", username: "", url: "" });
        fetchData();
      } else {
        const err = await res.json();
        alert(err.error || t("addLinkFailed"));
      }
    } catch (err) {
      console.error("Add link failed:", err);
    }
  };

  const verifySocialLink = async (linkId: string, method: string) => {
    setVerifyingLink(linkId);
    try {
      const res = await apiFetch(`/api/social-proof/links/${linkId}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method }),
      });
      if (res.ok) {
        alert(t("linkVerified"));
        fetchData();
      } else {
        const err = await res.json();
        alert(err.error || t("verifyFailed"));
      }
    } catch (err) {
      console.error("Verify link failed:", err);
    } finally {
      setVerifyingLink(null);
    }
  };

  const removeSocialLink = async (linkId: string) => {
    if (!confirm(t("confirmRemoveLink"))) return;
    try {
      const res = await apiFetch(`/api/social-proof/links/${linkId}`, { method: "DELETE" });
      if (res.ok) {
        alert(t("linkRemoved"));
        fetchData();
      }
    } catch (err) {
      console.error("Remove link failed:", err);
    }
  };

  const getTierInfo = (tier: string) => TIER_INFO[tier as keyof typeof TIER_INFO] || TIER_INFO.new;
  const TierIcon = ({ tier, className }: { tier: string; className?: string }) => {
    const Icon = getTierInfo(tier).icon;
    return <Icon className={className} />;
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "verified": return "bg-green-100 text-green-700 border-green-200";
      case "pending": return "bg-amber-100 text-amber-700 border-amber-200";
      case "rejected": return "bg-red-100 text-red-700 border-red-200";
      case "expired": return "bg-gray-100 text-gray-700 border-gray-200";
      default: return "bg-gray-100 text-gray-700 border-gray-200";
    }
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "verified": return t("status.verified");
      case "pending": return t("status.pending");
      case "rejected": return t("status.rejected");
      case "expired": return t("status.expired");
      default: return status;
    }
  };

  if (authLoading) {
    return (
      <div className="flex h-[calc(100vh-8rem)] items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex h-[calc(100vh-8rem)] items-center justify-center">
        <div className="text-center">
          <h2 className="text-xl font-semibold text-primary mb-2">{t("signInRequired")}</h2>
          <p className="text-primary/60 mb-4">{t("signInRequiredDesc")}</p>
          <button
            onClick={() => router.push("/auth?returnUrl=/social-proof")}
            className="px-6 py-3 text-sm font-semibold text-white bg-primary rounded-xl hover:bg-primary/90 transition-colors"
          >
            {t("signIn")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-primary flex items-center gap-2">
          <Shield className="w-10 h-10 text-primary" />
          {t("title")}
        </h1>
        <p className="text-primary/60 mt-1">{t("subtitle")}</p>
      </div>

      {/* Trust Score Overview */}
      {trustScore && (
        <div className="mb-8 grid grid-cols-1 md:grid-cols-4 gap-6">
          <div className="md:col-span-2 bg-gradient-to-r from-primary/10 to-primary/5 rounded-2xl p-6 border border-primary/10">
            <div className="flex items-start justify-between">
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <TierIcon tier={trustScore.tier} className={`w-8 h-8 text-${getTierInfo(trustScore.tier).color}-500`} />
                  <span className="text-2xl font-bold text-primary">{getTierInfo(trustScore.tier).label}</span>
                </div>
                <div className="text-5xl font-bold text-primary mb-2">{trustScore.overallScore}/100</div>
                <div className="w-48 h-3 bg-primary/10 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-primary rounded-full transition-all"
                    style={{ width: `${trustScore.overallScore}%` }}
                  />
                </div>
                <p className="text-sm text-primary/60 mt-2">{t("trustScoreDesc")}</p>
              </div>
              {getTierInfo(trustScore.tier).next && (
                <div className="text-right">
                  <p className="text-sm text-primary/60">{t("nextTier")}</p>
                  <p className="font-semibold text-primary">{getTierInfo(getTierInfo(trustScore.tier).next as string).label}</p>
                  <div className="w-32 h-2 bg-primary/10 rounded-full overflow-hidden mt-2">
                    <div
                      className="h-full bg-primary rounded-full transition-all"
                      style={{ width: `${Math.min(100, (trustScore.overallScore / 100) * 100)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="bg-white border border-primary/10 rounded-2xl p-6">
            <h3 className="font-semibold text-primary mb-4 flex items-center gap-2">
              <Award className="w-5 h-5" />
              {t("breakdown")}
            </h3>
            <div className="space-y-3">
              {Object.entries(trustScore.breakdown).map(([key, value]) => (
                <div key={key} className="flex items-center justify-between">
                  <span className="text-sm text-primary/70 capitalize">{key.replace(/([A-Z])/g, " $1")}</span>
                  <div className="w-32 h-2 bg-primary/10 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary rounded-full"
                      style={{ width: `${value}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-primary/10 rounded-2xl p-6">
            <h3 className="font-semibold text-primary mb-4 flex items-center gap-2">
              <Star className="w-5 h-5" />
              {t("summary")}
            </h3>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="text-primary/70">{t("verifiedBadges")}</span>
                <span className="font-semibold text-primary">{trustScore.details.verifiedBadgeCount || 0}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-primary/70">{t("verifiedSocialLinks")}</span>
                <span className="font-semibold text-primary">{trustScore.details.verifiedSocialLinkCount || 0}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-primary/70">{t("endorsements")}</span>
                <span className="font-semibold text-primary">{trustScore.details.endorsementCount || 0}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-primary/70">{t("accountAge")}</span>
                <span className="font-semibold text-primary">{trustScore.details.accountAgeDays || 0} {t("days")}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-primary/70">{t("responseRate")}</span>
                <span className="font-semibold text-primary">{trustScore.details.responseRate || 0}%</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="mb-6 border-b border-primary/10">
        <nav className="flex gap-1" aria-label="Tabs">
          <button
            onClick={() => setActiveTab("badges")}
            className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
              activeTab === "badges" ? "bg-primary text-white" : "text-primary/70 hover:bg-primary/5"
            }`}
          >
            <Shield className="w-4 h-4 inline mr-1" />
            {t("tabs.badges")} ({badges.filter(b => b.status === "verified").length})
          </button>
          <button
            onClick={() => setActiveTab("links")}
            className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
              activeTab === "links" ? "bg-primary text-white" : "text-primary/70 hover:bg-primary/5"
            }`}
          >
            <Link2 className="w-4 h-4 inline mr-1" />
            {t("tabs.links")} ({socialLinks.filter(l => l.verified).length})
          </button>
          <button
            onClick={() => setActiveTab("trust")}
            className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
              activeTab === "trust" ? "bg-primary text-white" : "text-primary/70 hover:bg-primary/5"
            }`}
          >
            <Award className="w-4 h-4 inline mr-1" />
            {t("tabs.trust")}
          </button>
          <button
            onClick={() => setActiveTab("endorsements")}
            className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
              activeTab === "endorsements" ? "bg-primary text-white" : "text-primary/70 hover:bg-primary/5"
            }`}
          >
            <Heart className="w-4 h-4 inline mr-1" />
            {t("tabs.endorsements")} ({endorsements.length})
          </button>
        </nav>
      </div>

      {/* Tab Content */}
      <div className="bg-white border border-primary/10 rounded-2xl overflow-hidden">
        {isLoading && (
          <div className="p-12 text-center">
            <Loader2 className="w-8 h-8 text-primary animate-spin mx-auto mb-4" />
            <p className="text-primary/60">{t("loading")}</p>
          </div>
        )}

        {/* Badges Tab */}
        {activeTab === "badges" && !isLoading && (
          <div className="p-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {BADGE_TYPES.map(badge => {
                const userBadge = badges.find(b => b.type === badge.type);
                const BadgeIcon = badge.icon;
                const isPremium = badge.premium;
                const status = userBadge?.status || "none";
                const isVerified = status === "verified";

                return (
                  <div key={badge.type} className={`p-4 rounded-xl border-2 transition-all ${
                    isVerified ? "border-green-200 bg-green-50" : "border-primary/10"
                  }`}>
                    <div className="flex items-start justify-between mb-3">
                      <div className={`p-3 rounded-xl ${isVerified ? "bg-green-100" : "bg-primary/10"}`}>
                        <BadgeIcon className={`w-6 h-6 ${isVerified ? "text-green-600" : "text-primary/50"}`} />
                      </div>
                      {isPremium && (
                        <span className="px-2 py-0.5 text-xs font-medium bg-amber-100 text-amber-700 rounded-full">
                          {t("premium")}
                        </span>
                      )}
                    </div>
                    <h4 className="font-semibold text-primary mb-1">{badge.label}</h4>
                    <p className="text-sm text-primary/60 mb-3">{t(`badgeDesc.${badge.type}`)}</p>
                    
                    {userBadge ? (
                      <>
                        <div className={`px-3 py-1 rounded-full text-xs font-medium ${getStatusColor(status)} mb-3`}>
                          {getStatusLabel(status)}
                        </div>
                        {isVerified && userBadge.verifiedAt && (
                          <p className="text-xs text-primary/50">
                            {t("verifiedOn")} {new Date(userBadge.verifiedAt).toLocaleDateString()}
                          </p>
                        )}
                        {userBadge.expiresAt && (
                          <p className="text-xs text-primary/50">
                            {t("expiresOn")} {new Date(userBadge.expiresAt).toLocaleDateString()}
                          </p>
                        )}
                      </>
                    ) : (
                      <button
                        onClick={() => requestVerification(badge.type)}
                        disabled={isPremium} // Would check premium status
                        className="w-full px-4 py-2 rounded-xl bg-primary text-white text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50"
                      >
                        {t("requestVerification")}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Social Links Tab */}
        {activeTab === "links" && !isLoading && (
          <div className="p-6">
            <div className="flex items-center justify-between mb-6">
              <h3 className="font-semibold text-primary">{t("connectedAccounts")}</h3>
              <button
                onClick={() => setShowAddLink(true)}
                className="px-4 py-2 rounded-xl bg-primary text-white text-sm font-medium hover:bg-primary/90 transition-colors flex items-center gap-2"
              >
                <Plus size={18} />
                {t("addAccount")}
              </button>
            </div>

            {showAddLink && (
              <div className="mb-6 p-4 bg-primary/5 rounded-xl border border-primary/10">
                <h4 className="font-semibold text-primary mb-3">{t("addSocialAccount")}</h4>
                <form onSubmit={addSocialLink} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-primary/70 mb-1">{t("platform")}</label>
                      <select
                        value={newLink.platform}
                        onChange={(e) => setNewLink(prev => ({ ...prev, platform: e.target.value }))}
                        className="w-full px-4 py-2 rounded-xl border border-primary/20 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary text-sm bg-white"
                      >
                        {SOCIAL_PLATFORMS.map(p => (
                          <option key={p.platform} value={p.platform}>{p.label}</option>
                        ))}
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-sm font-medium text-primary/70 mb-1">{t("username")}</label>
                      <input
                        type="text"
                        value={newLink.username}
                        onChange={(e) => setNewLink(prev => ({ ...prev, username: e.target.value }))}
                        placeholder={t("usernamePlaceholder")}
                        required
                        className="w-full px-4 py-2 rounded-xl border border-primary/20 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary text-sm"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-3">
                    <button
                      type="button"
                      onClick={() => setShowAddLink(false)}
                      className="px-4 py-2 rounded-xl text-primary/70 hover:text-primary hover:bg-primary/5 transition-colors"
                    >
                      {t("cancel")}
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl bg-primary text-white font-medium hover:bg-primary/90 transition-colors"
                    >
                      {t("addAccount")}
                    </button>
                  </div>
                </form>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {SOCIAL_PLATFORMS.map(platform => {
                const userLink = socialLinks.find(l => l.platform === platform.platform);
                const PlatformIcon = platform.icon;
                const isConnected = !!userLink;
                const isVerified = userLink?.verified;

                return (
                  <div key={platform.platform} className={`p-4 rounded-xl border-2 transition-all relative ${
                    isConnected ? "border-primary/20 bg-primary/5" : "border-primary/10"
                  }`}>
                    <div className="flex items-center gap-3 mb-3">
                      <div className={`p-3 rounded-xl ${isConnected ? "bg-white" : "bg-primary/10"}`}>
                        <PlatformIcon className={`w-6 h-6 ${isConnected ? "text-primary" : "text-primary/30"}`} />
                      </div>
                      <div className="flex-1">
                        <h4 className="font-semibold text-primary">{platform.label}</h4>
                        {isConnected && (
                          <p className="text-sm text-primary/60 truncate">@{userLink.username}</p>
                        )}
                      </div>
                    </div>

                    {isConnected && (
                      <>
                        <div className={`px-2 py-1 rounded-full text-xs font-medium ${isVerified ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"}`}>
                          {isVerified ? t("verified") : t("pending")}
                        </div>
                        <div className="mt-3 space-y-2">
                          {!isVerified && (
                            <button
                              onClick={() => verifySocialLink(userLink!.id, "manual")}
                              disabled={verifyingLink === userLink!.id}
                              className="w-full px-3 py-2 rounded-xl bg-primary text-white text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50"
                            >
                              {verifyingLink === userLink!.id ? (
                                <Loader2 className="w-4 h-4 animate-spin mx-auto" />
                              ) : t("verify")}
                            </button>
                          )}
                          <button
                            onClick={() => removeSocialLink(userLink!.id)}
                            className="w-full px-3 py-2 rounded-xl border border-red-200 text-red-600 text-sm font-medium hover:bg-red-50 transition-colors"
                          >
                            {t("remove")}
                          </button>
                        </div>
                      </>
                    )}

                    {!isConnected && (
                      <button
                        onClick={() => { setNewLink(prev => ({ ...prev, platform: platform.platform })); setShowAddLink(true); }}
                        className="w-full px-3 py-2 rounded-xl border border-primary/20 text-primary text-sm font-medium hover:bg-primary/5 transition-colors"
                      >
                        <Plus className="w-4 h-4 inline mr-1" />
                        {t("connect")}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Trust Score Tab */}
        {activeTab === "trust" && !isLoading && trustScore && (
          <div className="p-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="lg:col-span-2">
                <h3 className="font-semibold text-primary mb-4">{t("trustScoreDetails")}</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {Object.entries(trustScore.breakdown).map(([key, value]) => (
                    <div key={key} className="p-4 rounded-xl bg-primary/5 border border-primary/10">
                      <div className="flex items-center justify-between mb-2">
                        <span className="font-medium text-primary capitalize">{key.replace(/([A-Z])/g, " $1")}</span>
                        <span className="text-2xl font-bold text-primary">{value}/100</span>
                      </div>
                      <div className="h-2 bg-primary/10 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-primary rounded-full"
                          style={{ width: `${value}%` }}
                        />
                      </div>
                      <p className="text-xs text-primary/60 mt-1">{t(`breakdownDesc.${key}`)}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="font-semibold text-primary mb-4">{t("howToImprove")}</h3>
                <div className="space-y-3">
                  {Object.entries(trustScore.breakdown)
                    .sort(([,a], [,b]) => a - b)
                    .slice(0, 3)
                    .map(([key, _value]) => (
                      <div key={key} className="p-3 rounded-xl bg-amber-50 border border-amber-100">
                        <p className="text-sm text-amber-800">
                          <strong>{t(`improve.${key}`)}</strong>
                        </p>
                      </div>
                    ))}
                </div>
              </div>

              <div>
                <h3 className="font-semibold text-primary mb-4">{t("tierBenefits")}</h3>
                <div className="space-y-3">
                  {Object.entries(TIER_INFO).map(([tier, info]) => (
                    <div key={tier} className={`p-3 rounded-xl ${trustScore.tier === tier ? "bg-primary/10 border-2 border-primary" : "bg-primary/5 border border-primary/10"}`}>
                      <div className="flex items-center gap-3">
                        <info.icon className={`w-6 h-6 text-${info.color}-500`} />
                        <div className="flex-1">
                          <p className="font-medium text-primary">{info.label}</p>
                          <p className="text-xs text-primary/60">{t(`tierDesc.${tier}`)}</p>
                        </div>
                        {trustScore.tier === tier && (
                          <CheckCircle className="w-5 h-5 text-primary" />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Endorsements Tab */}
        {activeTab === "endorsements" && !isLoading && (
          <div className="p-6">
            <div className="flex items-center justify-between mb-6">
              <h3 className="font-semibold text-primary">{t("endorsementsReceived")}</h3>
              <div className="flex gap-2">
                {ENDORSEMENT_TYPES.map(type => {
                  const count = endorsements.filter(e => e.type === type.type).length;
                  return (
                    <span key={type.type} className={`px-3 py-1 rounded-full text-xs font-medium ${count > 0 ? `bg-${type.color}-100 text-${type.color}-700` : "bg-primary/10 text-primary/60"}`}>
                      <type.icon className="w-3 h-3 inline mr-1" />
                      {count}
                    </span>
                  );
                })}
              </div>
            </div>

            {endorsements.length === 0 ? (
              <div className="text-center py-12">
                <Heart className="w-16 h-16 text-primary/30 mx-auto mb-4" />
                <h4 className="text-lg font-semibold text-primary mb-2">{t("noEndorsements")}</h4>
                <p className="text-primary/60">{t("noEndorsementsDesc")}</p>
              </div>
            ) : (
              <div className="space-y-4">
                {endorsements.map(endorsement => {
                  const typeInfo = ENDORSEMENT_TYPES.find(t => t.type === endorsement.type);
                  const TypeIcon = typeInfo?.icon || Heart;
                  return (
                    <div key={endorsement.id} className="p-4 rounded-xl bg-primary/5 border border-primary/10">
                      <div className="flex items-start gap-4">
                        <div className={`p-3 rounded-xl ${typeInfo ? `bg-${typeInfo.color}-100` : "bg-primary/10"}`}>
                          <TypeIcon className={`w-5 h-5 ${typeInfo ? `text-${typeInfo.color}-600` : "text-primary"}`} />
                        </div>
                        <div className="flex-1">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="font-semibold text-primary">{endorsement.fromName}</span>
                            {typeInfo && (
                              <span className={`px-2 py-0.5 rounded-full text-xs font-medium bg-${typeInfo.color}-100 text-${typeInfo.color}-700`}>
                                {typeInfo.label}
                              </span>
                            )}
                          </div>
                          {endorsement.message && (
                            <p className="text-primary/70 mb-2">{endorsement.message}</p>
                          )}
                          <p className="text-xs text-primary/50">
                            {new Date(endorsement.createdAt).toLocaleDateString()}
                          </p>
                        </div>
                        {endorsement.fromPhotos.length > 0 && (
                          <img src={endorsement.fromPhotos[0]} alt={endorsement.fromName} className="w-12 h-12 rounded-full object-cover" />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}