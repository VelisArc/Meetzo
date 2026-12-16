"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import { getApiUrl } from "@/lib/api";
import { Users, UserPlus, UserMinus, Share2, Link, Search as _Search, Loader2, RefreshCw, ChevronRight, MapPin, Heart, MessageSquare as _MessageSquare, Star, Trophy, Crown } from "lucide-react";
import type { UserProfile as _UserProfile } from "@/types/profile";

/* eslint-disable @next/next/no-img-element -- member-uploaded images come from arbitrary CDN/R2 URLs; next/image would need a remotePatterns entry per host */
export interface SocialConnection {
  uid: string;
  connectedUid: string;
  type: "friend" | "follow" | "block" | "match" | "circle" | "event" | "referral";
  strength: number;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface MutualConnection {
  uid: string;
  mutualCount: number;
  mutualUids: string[];
  strongestPath: string[];
  connectionTypes: Record<string, number>;
}

export interface InfluenceScore {
  uid: string;
  score: number;
  percentile: number;
  factors: {
    connections: number;
    engagement: number;
    content: number;
    referrals: number;
    matches: number;
    verification: number;
  };
  rank: number;
  updatedAt: string;
}

export interface TrustScore {
  uid: string;
  score: number;
  factors: {
    verification: number;
    behavior: number;
    reports: number;
    accountAge: number;
    socialProof: number;
    mutualTrust: number;
  };
  level: "untrusted" | "basic" | "trusted" | "verified" | "highly_trusted";
  updatedAt: string;
}

export interface GraphRecommendation {
  uid: string;
  score: number;
  reasons: string[];
  mutualCount: number;
  pathLength: number;
  profile?: {
    fullName: string;
    city: string;
    photos: string[];
    verified: string;
  };
}

interface SocialGraphProps {
  className?: string;
  onProfileClick?: (uid: string) => void;
}

const CONNECTION_TYPE_COLORS = {
  friend: "bg-emerald-100 text-emerald-700",
  follow: "bg-blue-100 text-blue-700",
  match: "bg-rose-100 text-rose-700",
  circle: "bg-purple-100 text-purple-700",
  event: "bg-amber-100 text-amber-700",
  referral: "bg-green-100 text-green-700",
  block: "bg-rose-100 text-rose-700",
};

const CONNECTION_TYPE_ICONS = {
  friend: Heart,
  follow: UserPlus,
  match: Star,
  circle: Users,
  event: MapPin,
  referral: Trophy,
  block: UserMinus,
};

const TRUST_LEVEL_COLORS = {
  untrusted: "bg-gray-100 text-gray-700",
  basic: "bg-blue-100 text-blue-700",
  trusted: "bg-green-100 text-green-700",
  verified: "bg-purple-100 text-purple-700",
  highly_trusted: "bg-amber-100 text-amber-700",
};

const TRUST_LEVEL_LABELS = {
  untrusted: "Untrusted",
  basic: "Basic",
  trusted: "Trusted",
  verified: "Verified",
  highly_trusted: "Highly Trusted",
};

export function SocialGraph({ className = "", onProfileClick }: SocialGraphProps) {
  const t = useTranslations("socialGraph");
  const tc = useTranslations("common");
  const { user, getIdToken } = useAuth();
  const [activeTab, setActiveTab] = useState<"connections" | "mutual" | "recommendations" | "influence" | "trust">("connections");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  // Connections
  const [connections, setConnections] = useState<SocialConnection[]>([]);
  const [connectionTypeFilter, setConnectionTypeFilter] = useState<string>("all");
  
  // Mutual
  const [mutualConnections, setMutualConnections] = useState<MutualConnection[]>([]);
  const [selectedMutual, setSelectedMutual] = useState<MutualConnection | null>(null);
  
  // Recommendations
  const [recommendations, setRecommendations] = useState<GraphRecommendation[]>([]);
  
  // Influence
  const [influence, setInfluence] = useState<InfluenceScore | null>(null);
  
  // Trust
  const [trustScores, setTrustScores] = useState<Map<string, TrustScore>>(new Map());

  const fetchData = useCallback(async (tab: string) => {
    if (!user) return;
    setLoading(true);
    setError(null);

    try {
      const idToken = await getIdToken();
      const headers = { Authorization: `Bearer ${idToken}` };

      switch (tab) {
        case "connections": {
          const response = await fetch(getApiUrl("/api/social/connections"), { headers });
          if (!response.ok) throw new Error("Failed to fetch connections");
          const data = await response.json();
          setConnections(data.connections || []);
          break;
        }
        case "mutual": {
          const response = await fetch(getApiUrl("/api/social/mutual"), { headers });
          if (!response.ok) throw new Error("Failed to fetch mutual connections");
          const data = await response.json();
          setMutualConnections(data.mutuals || []);
          break;
        }
        case "recommendations": {
          const response = await fetch(getApiUrl("/api/social/recommendations"), { headers });
          if (!response.ok) throw new Error("Failed to fetch recommendations");
          const data = await response.json();
          const recs = Array.isArray(data) ? data : (data.recommendations || []);
          setRecommendations(recs);
          break;
        }
        case "influence": {
          const response = await fetch(getApiUrl("/api/social/influence"), { headers });
          if (!response.ok) throw new Error("Failed to fetch influence");
          const data = await response.json();
          setInfluence(data.influence);
          break;
        }
        case "trust": {
          const response = await fetch(getApiUrl(`/api/social/trust?uid=${encodeURIComponent(user.uid)}`), { headers });
          if (!response.ok) throw new Error("Failed to fetch trust score");
          const data = await response.json();
          if (data.trust) {
            setTrustScores(prev => new Map(prev).set(user.uid, data.trust));
          }
          break;
        }
      }
    } catch (err) {
      console.error(`Failed to fetch ${tab}:`, err);
      setError(err instanceof Error ? err.message : `Failed to load ${tab}`);
    } finally {
      setLoading(false);
    }
  }, [user, getIdToken]);

  useEffect(() => {
    fetchData(activeTab);
  }, [activeTab, fetchData]);

  const handleAddConnection = async (targetUid: string, type: SocialConnection["type"]) => {
    if (!user) return;
    
    try {
      const idToken = await getIdToken();
      const response = await fetch(getApiUrl("/api/social/connections"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ targetUid, type }),
      });

      if (!response.ok) throw new Error("Failed to add connection");
      
      fetchData("connections");
    } catch (err) {
      console.error("Failed to add connection:", err);
      setError(err instanceof Error ? err.message : "Failed to add connection");
    }
  };

  const handleRemoveConnection = async (targetUid: string) => {
    if (!user) return;
    
    try {
      const idToken = await getIdToken();
      const response = await fetch(getApiUrl(`/api/social/connections/${targetUid}`), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${idToken}` },
      });

      if (!response.ok) throw new Error("Failed to remove connection");
      
      fetchData("connections");
    } catch (err) {
      console.error("Failed to remove connection:", err);
      setError(err instanceof Error ? err.message : "Failed to remove connection");
    }
  };

  const fetchTrustScore = async (uid: string) => {
    if (trustScores.has(uid)) return;
    
    try {
      const idToken = await getIdToken();
      const response = await fetch(getApiUrl(`/api/social/trust?uid=${encodeURIComponent(uid)}`), {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      
      if (!response.ok) {
        setError(`Failed to fetch trust score (${response.status})`);
        return;
      }
      const data = await response.json();
      if (data.trust) {
        setTrustScores(prev => new Map(prev).set(uid, data.trust));
      }
    } catch (err) {
      console.error("Failed to fetch trust score:", err);
      setError(err instanceof Error ? err.message : "Failed to fetch trust score");
    }
  };

  const tabs = [
    { id: "connections", label: t("tabs.connections"), icon: Users },
    { id: "mutual", label: t("tabs.mutual"), icon: Share2 },
    { id: "recommendations", label: t("tabs.recommendations"), icon: Star },
    { id: "influence", label: t("tabs.influence"), icon: Trophy },
    { id: "trust", label: t("tabs.trust"), icon: Crown },
  ];

  return (
    <div className={className}>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h2 className="text-2xl font-bold text-primary">{t("title")}</h2>
          <p className="text-sm text-primary/60 mt-1">{t("subtitle")}</p>
        </div>
        <button
          onClick={() => fetchData(activeTab)}
          disabled={loading}
          className="px-4 py-2 text-sm font-medium text-white bg-primary hover:bg-primary/90 rounded-xl transition-colors disabled:opacity-50 flex items-center gap-2"
        >
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
          {t("refresh")}
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 mb-6 p-1 rounded-2xl bg-white border border-primary/10">
        {tabs.map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
            className={`flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-xl transition-all ${
              activeTab === tab.id
                ? "bg-primary text-white shadow-sm"
                : "text-primary/70 hover:text-primary hover:bg-primary/5"
            }`}
          >
            <tab.icon size={16} />
            {tab.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-6 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          {error}
          <button onClick={() => fetchData(activeTab)} className="ml-2 underline">{tc("retry")}</button>
        </div>
      )}

      {/* Content */}
      {activeTab === "connections" && (
        <ConnectionsTab
          connections={connections}
          loading={loading}
          filter={connectionTypeFilter}
          onFilterChange={setConnectionTypeFilter}
          onAddConnection={handleAddConnection}
          onRemoveConnection={handleRemoveConnection}
          onProfileClick={onProfileClick}
        />
      )}

      {activeTab === "mutual" && (
        <MutualTab
          mutuals={mutualConnections}
          loading={loading}
          selected={selectedMutual}
          onSelect={setSelectedMutual}
          onProfileClick={onProfileClick}
        />
      )}

      {activeTab === "recommendations" && (
        <RecommendationsTab
          recommendations={recommendations}
          loading={loading}
          onProfileClick={onProfileClick}
          fetchTrustScore={fetchTrustScore}
          trustScores={trustScores}
        />
      )}

      {activeTab === "influence" && (
        <InfluenceTab
          influence={influence}
          loading={loading}
        />
      )}

      {activeTab === "trust" && (
        <TrustTab
          trustScores={trustScores}
          fetchTrustScore={fetchTrustScore}
        />
      )}
    </div>
  );
}

function ConnectionsTab({
  connections,
  loading,
  filter,
  onFilterChange,
  onAddConnection: _onAddConnection,
  onRemoveConnection,
  onProfileClick,
}: {
  connections: SocialConnection[];
  loading: boolean;
  filter: string;
  onFilterChange: (value: string) => void;
  onAddConnection: (uid: string, type: SocialConnection["type"]) => void;
  onRemoveConnection: (uid: string) => void;
  onProfileClick?: (uid: string) => void;
}) {
  const t = useTranslations("socialGraph");
  const types = [...new Set(connections.map(c => c.type))].sort();
  const filtered = filter === "all" ? connections : connections.filter(c => c.type === filter);

  if (loading) {
    return (
      <div className="space-y-3">
        {[...Array(5)].map((_, i) => <ConnectionRowSkeleton key={i} />)}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Filter */}
      <div className="flex flex-wrap gap-2 mb-4">
        <button
          onClick={() => onFilterChange("all")}
          className={`px-3 py-1.5 text-sm font-medium rounded-xl transition-colors ${
            filter === "all"
              ? "bg-primary text-white"
              : "text-primary/70 hover:bg-primary/5"
          }`}
        >
          {t("allTypes")}
        </button>
        {types.map(type => (
          <button
            key={type}
            onClick={() => onFilterChange(type)}
            className={`px-3 py-1.5 text-sm font-medium rounded-xl transition-colors ${
              filter === type
                ? "bg-primary text-white"
                : CONNECTION_TYPE_COLORS[type as keyof typeof CONNECTION_TYPE_COLORS] || "text-primary/70 hover:bg-primary/5"
            }`}
          >
            {t(`connectionType.${type}`)}
          </button>
        ))}
      </div>

      {/* Connections List */}
      {filtered.length === 0 ? (
        <div className="text-center py-12">
          <Users size={48} className="mx-auto text-primary/30 mb-4" />
          <h3 className="text-lg font-semibold text-primary mb-2">{t("noConnections")}</h3>
          <p className="text-primary/60">{t("noConnectionsDesc")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map(conn => (
            <ConnectionRow
              key={`${conn.type}-${conn.connectedUid}`}
              connection={conn}
              onProfileClick={onProfileClick}
              onRemove={() => onRemoveConnection(conn.connectedUid)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ConnectionRow({
  connection,
  onProfileClick,
  onRemove,
}: {
  connection: SocialConnection;
  onProfileClick?: (uid: string) => void;
  onRemove: () => void;
}) {
  const t = useTranslations("socialGraph");
  const Icon = CONNECTION_TYPE_ICONS[connection.type] || Users;
  const colorClass = CONNECTION_TYPE_COLORS[connection.type] || CONNECTION_TYPE_COLORS.friend;

  return (
    <div className="p-4 rounded-2xl bg-white border border-primary/10 flex items-center gap-4">
      <div className={`p-2 rounded-xl ${colorClass}`}>
        <Icon size={20} />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="font-medium text-primary truncate">User {connection.connectedUid.slice(0, 8)}</span>
          <span className={`px-2 py-0.5 text-[10px] font-medium rounded-full border ${colorClass}`}>
            {t(`connectionType.${connection.type}`)}
          </span>
        </div>
        <p className="text-xs text-primary/50 mt-1">
          {t("strength", { strength: connection.strength })} • {t("connected", { date: new Date(connection.createdAt).toLocaleDateString() })}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <button
          onClick={() => onProfileClick?.(connection.connectedUid)}
          className="px-3 py-1.5 text-sm font-medium text-primary/70 hover:text-primary hover:bg-primary/5 rounded-lg transition-colors"
        >
          {t("viewProfile")}
        </button>
        <button
          onClick={onRemove}
          className="px-3 py-1.5 text-sm font-medium text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
        >
          {t("remove")}
        </button>
      </div>
    </div>
  );
}

function ConnectionRowSkeleton() {
  return (
    <div className="p-4 rounded-2xl bg-white border border-primary/10 animate-pulse flex items-center gap-4">
      <div className="w-10 h-10 rounded-xl bg-primary/10" />
      <div className="flex-1 space-y-2">
        <div className="h-5 w-1/4 bg-primary/10 rounded" />
        <div className="h-3 w-1/2 bg-primary/10 rounded" />
      </div>
      <div className="h-8 w-20 bg-primary/10 rounded" />
    </div>
  );
}

function MutualTab({
  mutuals,
  loading,
  selected,
  onSelect,
  onProfileClick,
}: {
  mutuals: MutualConnection[];
  loading: boolean;
  selected: MutualConnection | null;
  onSelect: (mutual: MutualConnection | null) => void;
  onProfileClick?: (uid: string) => void;
}) {
  const t = useTranslations("socialGraph");

  if (loading) {
    return (
      <div className="space-y-3">
        {[...Array(5)].map((_, i) => <MutualRowSkeleton key={i} />)}
      </div>
    );
  }

  if (mutuals.length === 0) {
    return (
      <div className="text-center py-12">
        <Share2 size={48} className="mx-auto text-primary/30 mb-4" />
        <h3 className="text-lg font-semibold text-primary mb-2">{t("noMutualConnections")}</h3>
        <p className="text-primary/60">{t("noMutualConnectionsDesc")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {mutuals.map(mutual => (
        <MutualRow
          key={mutual.uid}
          mutual={mutual}
          isSelected={selected?.uid === mutual.uid}
          onClick={() => onSelect(mutual)}
          onProfileClick={onProfileClick}
        />
      ))}
      {selected && (
        <MutualDetail
          mutual={selected}
          onClose={() => onSelect(null)}
          onProfileClick={onProfileClick}
        />
      )}
    </div>
  );
}

function MutualRow({
  mutual,
  isSelected,
  onClick,
  onProfileClick: _onProfileClick,
}: {
  mutual: MutualConnection;
  isSelected: boolean;
  onClick: () => void;
  onProfileClick?: (uid: string) => void;
}) {
  const t = useTranslations("socialGraph");

  return (
    <div
      className={`p-4 rounded-2xl bg-white border border-primary/10 cursor-pointer transition-all ${
        isSelected ? "border-primary/30 bg-primary/5 shadow-lg" : "hover:shadow-md"
      }`}
      onClick={onClick}
    >
      <div className="flex items-center gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-medium text-primary truncate">User {mutual.uid.slice(0, 8)}</span>
            <span className="px-2 py-0.5 text-[10px] font-medium bg-amber-100 text-amber-700 rounded-full">
              {mutual.mutualCount} {t("mutualConnections")}
            </span>
          </div>
          <p className="text-xs text-primary/50 mt-1">
            {t("connectionTypes", { types: Object.entries(mutual.connectionTypes).map(([k, v]) => `${k}: ${v}`).join(", ") })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-3 py-1 text-sm font-semibold text-primary bg-primary/10 rounded-lg">
            {t("viewDetails")}
          </span>
        </div>
      </div>
    </div>
  );
}

function MutualRowSkeleton() {
  return (
    <div className="p-4 rounded-2xl bg-white border border-primary/10 animate-pulse flex items-center gap-4">
      <div className="flex-1 space-y-2">
        <div className="h-5 w-1/4 bg-primary/10 rounded" />
        <div className="h-3 w-1/2 bg-primary/10 rounded" />
      </div>
    </div>
  );
}

function MutualDetail({
  mutual,
  onClose,
  onProfileClick: _onProfileClick,
}: {
  mutual: MutualConnection;
  onClose: () => void;
  onProfileClick?: (uid: string) => void;
}) {
  const t = useTranslations("socialGraph");

  return (
    <div className="mt-4 p-4 rounded-2xl bg-white border border-primary/10">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-semibold text-primary">{t("mutualDetails")}</h3>
        <button onClick={onClose} className="p-1.5 text-primary/50 hover:text-primary hover:bg-primary/5 rounded-lg">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <h4 className="font-medium text-primary mb-2">{t("strongestPath")}</h4>
          <div className="flex items-center gap-2 text-sm text-primary/70">
            {mutual.strongestPath.map((uid, i) => (
              <span key={i} className="flex items-center gap-1">
                <span className="font-mono">{uid.slice(0, 8)}</span>
                {i < mutual.strongestPath.length - 1 && <ChevronRight size={14} className="text-primary/40" />}
              </span>
            ))}
          </div>
        </div>
        <div>
          <h4 className="font-medium text-primary mb-2">{t("connectionTypes")}</h4>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(mutual.connectionTypes).map(([type, count]) => (
              <span key={type} className={`px-2 py-1 text-sm font-medium rounded-lg ${CONNECTION_TYPE_COLORS[type as keyof typeof CONNECTION_TYPE_COLORS] || CONNECTION_TYPE_COLORS.friend}`}>
                {t(`connectionType.${type}`)}: {count}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function RecommendationsTab({
  recommendations,
  loading,
  onProfileClick,
  fetchTrustScore,
  trustScores,
}: {
  recommendations: GraphRecommendation[];
  loading: boolean;
  onProfileClick?: (uid: string) => void;
  fetchTrustScore: (uid: string) => void;
  trustScores: Map<string, TrustScore>;
}) {
  const t = useTranslations("socialGraph");

  useEffect(() => {
    recommendations.forEach(rec => fetchTrustScore(rec.uid));
  }, [recommendations, fetchTrustScore]);

  if (loading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {[...Array(6)].map((_, i) => <RecommendationCardSkeleton key={i} />)}
      </div>
    );
  }

  if (recommendations.length === 0) {
    return (
      <div className="text-center py-12">
        <Star size={48} className="mx-auto text-primary/30 mb-4" />
        <h3 className="text-lg font-semibold text-primary mb-2">{t("noRecommendations")}</h3>
        <p className="text-primary/60">{t("noRecommendationsDesc")}</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {recommendations.map(rec => (
        <RecommendationCard
          key={rec.uid}
          recommendation={rec}
          trustScore={trustScores.get(rec.uid)}
          onClick={() => onProfileClick?.(rec.uid)}
        />
      ))}
    </div>
  );
}

function RecommendationCard({
  recommendation,
  trustScore,
  onClick,
}: {
  recommendation: GraphRecommendation;
  trustScore?: TrustScore;
  onClick?: () => void;
}) {
  const t = useTranslations("socialGraph");

  return (
    <div
      className="p-4 rounded-2xl bg-white border border-primary/10 hover:shadow-lg transition-shadow cursor-pointer"
      onClick={onClick}
    >
      <div className="relative aspect-square rounded-xl overflow-hidden bg-primary/5 mb-3">
        {recommendation.profile?.photos?.[0] ? (
          <img
            src={recommendation.profile.photos[0]}
            alt={recommendation.profile.fullName}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <Users size={32} className="text-primary/30" />
          </div>
        )}
        {recommendation.profile?.verified === "verified" && (
          <div className="absolute top-2 right-2">
            <span className="px-2 py-0.5 text-[10px] font-bold bg-blue-500 text-white rounded-full">
              ✓ {t("verified")}
            </span>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <h4 className="font-semibold text-primary truncate">{recommendation.profile?.fullName || "Unknown"}</h4>
        {recommendation.profile?.city && (
          <p className="text-sm text-primary/60 flex items-center gap-1">
            <MapPin size={12} />
            {recommendation.profile.city}
          </p>
        )}

        <div className="flex flex-wrap gap-1">
          {recommendation.reasons.slice(0, 2).map((reason, i) => (
            <span key={i} className="px-2 py-0.5 text-[10px] font-medium bg-primary/10 text-primary/70 rounded-full">
              {reason}
            </span>
          ))}
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-primary/5">
          <div className="flex items-center gap-2 text-xs text-primary/50">
            <span className="flex items-center gap-1">
              <Users size={10} />
              {recommendation.mutualCount} {t("mutual")}
            </span>
            <span className="flex items-center gap-1">
              <Link size={10} />
              {recommendation.pathLength} {t("hops")}
            </span>
          </div>
          {trustScore && (
            <span className={`px-2 py-0.5 text-[10px] font-medium rounded-full ${TRUST_LEVEL_COLORS[trustScore.level]}`}>
              {TRUST_LEVEL_LABELS[trustScore.level]}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function RecommendationCardSkeleton() {
  return (
    <div className="p-4 rounded-2xl bg-white border border-primary/10 animate-pulse">
      <div className="aspect-square rounded-xl bg-primary/10 mb-3" />
      <div className="space-y-2">
        <div className="h-5 w-3/4 bg-primary/10 rounded" />
        <div className="h-3 w-1/2 bg-primary/10 rounded" />
        <div className="h-5 w-1/2 bg-primary/10 rounded" />
      </div>
    </div>
  );
}

function InfluenceTab({
  influence,
  loading,
}: {
  influence: InfluenceScore | null;
  loading: boolean;
}) {
  const t = useTranslations("socialGraph");

  if (loading || !influence) {
    return (
      <div className="space-y-4">
        <InfluenceScoreSkeleton />
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          {[...Array(6)].map((_, i) => <FactorSkeleton key={i} />)}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Main Score */}
      <div className="p-6 rounded-2xl bg-gradient-to-br from-primary/10 to-primary/5 border border-primary/10">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold text-primary mb-1">{t("influenceScore")}</h3>
            <p className="text-sm text-primary/60">{t("influenceScoreDesc")}</p>
          </div>
          <div className="text-right">
            <p className="text-4xl font-bold text-primary">{influence.score}</p>
            <p className="text-sm text-primary/60">{t("percentile", { percentile: influence.percentile })}</p>
          </div>
        </div>
        <div className="mt-4 flex items-center justify-between text-sm">
          <span className="text-primary/60">{t("rank", { rank: influence.rank })}</span>
          <span className="text-primary/60">{t("updated", { date: new Date(influence.updatedAt).toLocaleDateString() })}</span>
        </div>
      </div>

      {/* Factors */}
      <div>
        <h4 className="font-semibold text-primary mb-3">{t("factors")}</h4>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          {Object.entries(influence.factors).map(([factor, value]) => (
            <FactorCard key={factor} factor={factor} value={value} />
          ))}
        </div>
      </div>
    </div>
  );
}

function FactorCard({ factor, value }: { factor: string; value: number }) {
  const t = useTranslations("socialGraph");
  const labels = {
    connections: t("factor.connections"),
    engagement: t("factor.engagement"),
    content: t("factor.content"),
    referrals: t("factor.referrals"),
    matches: t("factor.matches"),
    verification: t("factor.verification"),
  };

  return (
    <div className="p-4 rounded-2xl bg-white border border-primary/10">
      <div className="flex items-center justify-between mb-2">
        <span className="font-medium text-primary">{labels[factor as keyof typeof labels] || factor}</span>
        <span className="text-2xl font-bold text-primary">{value}</span>
      </div>
      <div className="h-2 bg-primary/10 rounded-full overflow-hidden">
        <div className="h-full bg-primary rounded-full transition-all duration-500" style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}

function InfluenceScoreSkeleton() {
  return (
    <div className="p-6 rounded-2xl bg-white border border-primary/10 animate-pulse">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <div className="h-5 w-1/3 bg-primary/10 rounded" />
          <div className="h-4 w-1/4 bg-primary/10 rounded" />
        </div>
        <div className="h-10 w-20 bg-primary/10 rounded" />
      </div>
    </div>
  );
}

function FactorSkeleton() {
  return (
    <div className="p-4 rounded-2xl bg-white border border-primary/10 animate-pulse">
      <div className="h-5 w-1/3 bg-primary/10 rounded mb-2" />
      <div className="h-2 bg-primary/10 rounded-full" />
    </div>
  );
}

function TrustTab({
  trustScores,
  fetchTrustScore,
}: {
  trustScores: Map<string, TrustScore>;
  fetchTrustScore: (uid: string) => void;
}) {
  const t = useTranslations("socialGraph");
  const [inputUid, setInputUid] = useState("");
  const [checking, setChecking] = useState<string | null>(null);

  const handleCheck = async () => {
    if (!inputUid.trim()) return;
    setChecking(inputUid);
    await fetchTrustScore(inputUid);
    setChecking(null);
  };

  return (
    <div className="space-y-6">
      {/* Check Trust Score */}
      <div className="p-4 rounded-2xl bg-white border border-primary/10">
        <h4 className="font-semibold text-primary mb-3">{t("checkTrustScore")}</h4>
        <div className="flex gap-2">
          <input
            type="text"
            value={inputUid}
            onChange={(e) => setInputUid(e.target.value)}
            placeholder={t("enterUserId")}
            className="flex-1 px-4 py-2 text-sm border border-primary/20 rounded-xl focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <button
            onClick={handleCheck}
            disabled={checking !== null || !inputUid.trim()}
            className="px-4 py-2 text-sm font-medium text-white bg-primary hover:bg-primary/90 rounded-xl transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            {checking ? <Loader2 size={16} className="animate-spin" /> : <Trophy size={16} />}
            {t("check")}
          </button>
        </div>
      </div>

      {/* Trust Scores */}
      {trustScores.size === 0 ? (
        <div className="text-center py-12">
          <Crown size={48} className="mx-auto text-primary/30 mb-4" />
          <h3 className="text-lg font-semibold text-primary mb-2">{t("noTrustScores")}</h3>
          <p className="text-primary/60">{t("noTrustScoresDesc")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {Array.from(trustScores.entries()).map(([uid, score]) => (
            <TrustScoreCard key={uid} uid={uid} score={score} />
          ))}
        </div>
      )}
    </div>
  );
}

function TrustScoreCard({ uid, score }: { uid: string; score: TrustScore }) {
  const t = useTranslations("socialGraph");
  const levelClass = TRUST_LEVEL_COLORS[score.level];

  return (
    <div className="p-4 rounded-2xl bg-white border border-primary/10">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <Crown size={20} className="text-primary/60" />
          </div>
          <div>
            <span className="font-medium text-primary truncate">User {uid.slice(0, 8)}</span>
            <span className={`ml-2 px-2 py-0.5 text-[10px] font-medium rounded-full ${levelClass}`}>
              {TRUST_LEVEL_LABELS[score.level]}
            </span>
          </div>
        </div>
        <div className="text-right">
          <p className="text-2xl font-bold text-primary">{score.score}</p>
          <p className="text-xs text-primary/50">{t("trustScore")}</p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 md:grid-cols-3 gap-3">
        {Object.entries(score.factors).map(([factor, value]) => (
          <div key={factor} className="p-2 rounded-lg bg-primary/5">
            <span className="text-xs text-primary/60">{t(`factor.${factor}`) || factor}</span>
            <div className="mt-1 flex items-center justify-between">
              <span className="font-bold text-primary">{value}</span>
              <div className="h-1.5 bg-primary/10 rounded-full overflow-hidden flex-1 ml-2">
                <div className="h-full bg-primary rounded-full" style={{ width: `${value}%` }} />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}