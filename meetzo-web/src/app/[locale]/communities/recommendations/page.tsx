"use client";

import { useTranslations } from "next-intl";
import { useSession } from "@/hooks/useSession";
import { useCommunityRecommendations } from "@/hooks/useAdvancedApi";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loader2 as _Loader2, Users, Star, Heart as _Heart, Share2 } from "lucide-react";
import { useState } from "react";
import { Link } from "@/i18n/navigation";
import { apiFetch, getApiUrl } from "@/lib/api";

export default function CommunityRecommendationsPage() {
  const t = useTranslations("communityRecommendations");
  const { user } = useSession();
  const { data: recommendations, isLoading, error } = useCommunityRecommendations(
    user?.uid || "",
    20
  );
  const [joinedIds, setJoinedIds] = useState<Set<string>>(new Set());
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Join goes through the real social-circles endpoint (previously this was
  // a Link to /communities/<id>, a route that does not exist → 404).
  const handleJoin = async (communityId: string, name: string) => {
    setJoiningId(communityId);
    setNotice(null);
    try {
      const response = await apiFetch(getApiUrl(`/api/social/circles/${communityId}/join`), { method: "POST" });
      if (response.ok || response.status === 409) {
        setJoinedIds((prev) => new Set(prev).add(communityId));
        setNotice(response.status === 409 ? t("alreadyMemberNotice", { name }) : t("joinedNotice", { name }));
      } else {
        const body = await response.json().catch(() => ({}));
        setNotice(body.error || t("joinError"));
      }
    } catch {
      setNotice(t("joinError"));
    } finally {
      setJoiningId(null);
    }
  };

  const handleShare = async (name: string, description: string) => {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: name, text: description, url });
        return;
      }
      throw new Error("no native share");
    } catch {
      try {
        await navigator.clipboard.writeText(url);
        setNotice(t("linkCopied"));
      } catch {
        setNotice(t("copyLinkHint"));
      }
    }
  };

  if (!user) {
    return (
      <div className="max-w-4xl mx-auto py-8 px-4">
        <h1 className="text-3xl font-bold mb-4">{t("titleSignedOut")}</h1>
        <p className="text-muted-foreground">{t("signInDesc")}</p>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="max-w-4xl mx-auto py-8 px-4">
        <h1 className="text-3xl font-bold mb-6">{t("title")}</h1>
        <div className="grid gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <Card key={i} className="animate-pulse">
              <CardHeader>
                <CardTitle className="h-6 w-3/4 bg-muted rounded" />
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  <div className="h-4 w-full bg-muted rounded" />
                  <div className="h-4 w-5/6 bg-muted rounded" />
                  <div className="flex gap-2">
                    <div className="h-6 w-16 bg-muted rounded" />
                    <div className="h-6 w-16 bg-muted rounded" />
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-4xl mx-auto py-8 px-4">
        <h1 className="text-3xl font-bold mb-4">{t("title")}</h1>
        <p className="text-destructive">{t("loadError", { error: error instanceof Error ? error.message : String(error) })}</p>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto py-8 px-4 space-y-6">
      <div>
        <h1 className="text-3xl font-bold mb-2">{t("title")}</h1>
        <p className="text-muted-foreground">
          {t("subtitle")}
        </p>
        {notice && <p className="text-sm text-muted-foreground mt-2">{notice}</p>}
      </div>

      {recommendations && recommendations.length > 0 ? (
        <div className="grid gap-4">
          {recommendations.map((community) => (
            <Card key={community.id} className="hover:shadow-md transition-shadow">
              <CardHeader>
                <div className="flex items-start justify-between">
                  <CardTitle className="text-xl">{community.name}</CardTitle>
                  <Badge variant="secondary">{community.category}</Badge>
                </div>
              </CardHeader>
              <CardContent>
                <p className="text-muted-foreground mb-3">
                  {community.description}
                </p>
                
                <div className="flex flex-wrap gap-2 mb-4">
                  {community.tags.map((tag) => (
                    <Badge key={tag} variant="outline" className="text-xs">
                      {tag}
                    </Badge>
                  ))}
                </div>

                <div className="flex items-center justify-between text-sm text-muted-foreground">
                  <div className="flex items-center gap-4">
                    <span className="flex items-center gap-1">
                      <Users className="h-4 w-4" />
                      {t("members", { count: community.memberCount.toLocaleString() })}
                    </span>
                    <span className="flex items-center gap-1">
                      <Star className="h-4 w-4" />
                      {t("activity", { score: community.activityScore.toFixed(2) })}
                    </span>
                  </div>
                  
                  {community.recommendedReasons.length > 0 && (
                    <div className="text-xs">
                      <p className="font-medium">{t("whyRecommended")}</p>
                      <ul className="list-disc list-inside text-muted-foreground">
                        {community.recommendedReasons.slice(0, 2).map((reason, i) => (
                          <li key={i}>{reason}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="mt-4 flex gap-2">
                  {community.joined || joinedIds.has(community.id) ? (
                    <Button size="sm" disabled>
                      {t("joined")}
                    </Button>
                  ) : (
                    <Button size="sm" disabled={joiningId === community.id} onClick={() => handleJoin(community.id, community.name)}>
                      {joiningId === community.id ? t("joining") : t("joinCommunity")}
                    </Button>
                  )}
                  <Button variant="outline" size="sm" onClick={() => handleShare(community.name, community.description)}>
                    <Share2 className="h-4 w-4 mr-2" />
                    {t("share")}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <div className="text-center py-12">
          <Users className="h-12 w-12 mx-auto text-muted-foreground opacity-50 mb-4" />
          <h3 className="text-xl font-semibold mb-2">{t("noRecommendations")}</h3>
          <p className="text-muted-foreground mb-4">
            {t("noRecommendationsDesc")}
          </p>
          <Button asChild>
            <Link href="/profile">{t("completeProfile")}</Link>
          </Button>
        </div>
      )}
    </div>
  );
}
