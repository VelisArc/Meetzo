"use client";

import { useSession } from "@/hooks/useSession";
import { useCommunityRecommendations } from "@/hooks/useAdvancedApi";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Loader2 as _Loader2, Users, Star, Heart as _Heart, Share2 } from "lucide-react";
import { Link } from "@/i18n/navigation";

export default function CommunityRecommendationsPage() {
  const { user } = useSession();
  const { data: recommendations, isLoading, error } = useCommunityRecommendations(
    user?.uid || "",
    20
  );

  if (!user) {
    return (
      <div className="max-w-4xl mx-auto py-8 px-4">
        <h1 className="text-3xl font-bold mb-4">Community Recommendations</h1>
        <p className="text-muted-foreground">Please sign in to get personalized recommendations.</p>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="max-w-4xl mx-auto py-8 px-4">
        <h1 className="text-3xl font-bold mb-6">Recommended Communities</h1>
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
        <h1 className="text-3xl font-bold mb-4">Recommended Communities</h1>
        <p className="text-destructive">Error loading recommendations: {error instanceof Error ? error.message : String(error)}</p>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto py-8 px-4 space-y-6">
      <div>
        <h1 className="text-3xl font-bold mb-2">Recommended Communities</h1>
        <p className="text-muted-foreground">
          Communities we think you&apos;ll like based on your interests and connections
        </p>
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
                      {community.memberCount.toLocaleString()} members
                    </span>
                    <span className="flex items-center gap-1">
                      <Star className="h-4 w-4" />
                      {community.activityScore.toFixed(2)} activity
                    </span>
                  </div>
                  
                  {community.recommendedReasons.length > 0 && (
                    <div className="text-xs">
                      <p className="font-medium">Why recommended:</p>
                      <ul className="list-disc list-inside text-muted-foreground">
                        {community.recommendedReasons.slice(0, 2).map((reason, i) => (
                          <li key={i}>{reason}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="mt-4 flex gap-2">
                  <Button asChild size="sm">
                    <Link href={`/communities/${community.id}`}>
                      Join Community
                    </Link>
                  </Button>
                  <Button variant="outline" size="sm">
                    <Share2 className="h-4 w-4 mr-2" />
                    Share
                  </Button>
                  {community.joined && (
                    <Badge variant="outline" className="ml-auto">
                      Joined
                    </Badge>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <div className="text-center py-12">
          <Users className="h-12 w-12 mx-auto text-muted-foreground opacity-50 mb-4" />
          <h3 className="text-xl font-semibold mb-2">No recommendations yet</h3>
          <p className="text-muted-foreground mb-4">
            Complete your profile and engage with the app to get personalized community recommendations.
          </p>
          <Button asChild>
            <Link href="/profile">Complete Your Profile</Link>
          </Button>
        </div>
      )}
    </div>
  );
}
