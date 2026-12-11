"use client";

import { useTranslations } from "next-intl";
import { useSession } from "@/hooks/useSession";
import { useCreators } from "@/hooks/useAdvancedApi";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Star, MessageCircle, Calendar as _Calendar, MapPin as _MapPin, Award } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { useState } from "react";
import type { CreatorProfile } from "@/lib/advancedApi";

export default function CreatorMarketplacePage() {
  const t = useTranslations("marketplace");
  const { user: _user } = useSession();
  const [searchTerm, setSearchTerm] = useState("");
  const [specialtyFilter, setSpecialtyFilter] = useState("");
  // "View Profile" previously linked to /marketplace/creators/<id>, a route
  // that does not exist (404 for every creator). There is no per-creator
  // page in this static export, so the full profile opens inline instead.
  const [selectedCreator, setSelectedCreator] = useState<CreatorProfile | null>(null);
  
  const filters = {
    specialty: specialtyFilter || undefined,
    limit: 20,
  };

  const { data: creators, isLoading, error } = useCreators(filters);

  const filteredCreators = creators?.filter(creator => 
    creator.displayName.toLowerCase().includes(searchTerm.toLowerCase()) ||
    creator.bio?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    creator.specialties.some(s => s.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  return (
    <div className="max-w-6xl mx-auto py-8 px-4 space-y-6">
      <div>
        <h1 className="text-3xl font-bold mb-2">{t("creatorsTitle")}</h1>
        <p className="text-muted-foreground">
          {t("creatorsSubtitle")}
        </p>
      </div>

      {/* Search and Filters */}
      <div className="flex flex-col sm:flex-row gap-4">
        <div className="flex-1">
          <Input
            placeholder={t("searchCreatorsPlaceholder")}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full"
          />
        </div>
        <div className="flex gap-2">
          <Button
            variant={specialtyFilter === "" ? "default" : "outline"}
            onClick={() => setSpecialtyFilter("")}
          >
            {t("allSpecialties")}
          </Button>
          <Button
            variant={specialtyFilter === "dating" ? "default" : "outline"}
            onClick={() => setSpecialtyFilter("dating")}
          >
            {t("datingCoach")}
          </Button>
          <Button
            variant={specialtyFilter === "communication" ? "default" : "outline"}
            onClick={() => setSpecialtyFilter("communication")}
          >
            {t("communication")}
          </Button>
        </div>
      </div>

      {selectedCreator && (
        <Card>
          <CardHeader>
            <div className="flex items-start justify-between gap-4">
              <div>
                <CardTitle className="text-2xl flex items-center gap-2">
                  <span>{selectedCreator.displayName}</span>
                  {selectedCreator.verified && (
                    <Badge variant="secondary" className="text-xs">{t("verifiedBadge")}</Badge>
                  )}
                </CardTitle>
                <CardDescription className="flex items-center gap-4 text-sm mt-1">
                  <span className="flex items-center gap-1">
                    <Star className="h-4 w-4 fill-current" />
                    {selectedCreator.rating.toFixed(1)} ({t("reviewsCount", { count: selectedCreator.reviewCount })})
                  </span>
                  <span>{t("sessionsCount", { count: selectedCreator.sessionCount })}</span>
                  <span>₹{selectedCreator.monthlyEarnings.toLocaleString()}</span>
                </CardDescription>
              </div>
              <Button variant="outline" size="sm" onClick={() => setSelectedCreator(null)}>
                {t("close")}
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground mb-4">{selectedCreator.bio}</p>
            <div className="flex flex-wrap gap-2 mb-4">
              {selectedCreator.specialties.map((specialty) => (
                <Badge key={specialty} variant="outline" className="text-xs">
                  {specialty}
                </Badge>
              ))}
            </div>
            <Button size="sm" asChild>
              <Link href="/chat">{t("messageCreator", { name: selectedCreator.displayName })}</Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Card key={i}>
              <CardHeader>
                <Skeleton className="h-6 w-3/4 mb-2" />
                <Skeleton className="h-4 w-1/2" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-20 w-full mb-4" />
                <Skeleton className="h-4 w-3/4 mb-2" />
                <Skeleton className="h-8 w-full" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : error ? (
        <div className="text-center py-12">
          <p className="text-destructive">{t("loadCreatorsError", { error: error instanceof Error ? error.message : String(error) })}</p>
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {filteredCreators && filteredCreators.length > 0 ? (
            filteredCreators.map((creator) => (
              <Card key={creator.id} className="hover:shadow-lg transition-shadow">
                <CardHeader>
                  <CardTitle className="text-xl flex items-center gap-2">
                    <span>{creator.displayName}</span>
                    {creator.verified && (
                      <Badge variant="secondary" className="text-xs">
                        {t("verifiedBadge")}
                      </Badge>
                    )}
                  </CardTitle>
                  <CardDescription className="flex items-center gap-4 text-sm">
                    <span className="flex items-center gap-1">
                      <Star className="h-4 w-4 fill-current" />
                      {creator.rating.toFixed(1)}
                    </span>
                    <span>{t("reviewsCount", { count: creator.reviewCount })}</span>
                  </CardDescription>
                </CardHeader>
                
                <CardContent>
                  <p className="text-muted-foreground mb-4 line-clamp-3">
                    {creator.bio}
                  </p>

                  <div className="flex flex-wrap gap-2 mb-4">
                    {creator.specialties.map((specialty) => (
                      <Badge key={specialty} variant="outline" className="text-xs">
                        {specialty}
                      </Badge>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-4 text-sm text-muted-foreground mb-4">
                    <div className="flex items-center gap-2">
                      <MessageCircle className="h-4 w-4" />
                      <span>{t("sessionsCount", { count: creator.sessionCount })}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Award className="h-4 w-4" />
                      <span>₹{creator.monthlyEarnings.toLocaleString()}</span>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <Button size="sm" className="flex-1" onClick={() => setSelectedCreator(creator)}>
                      {t("viewProfile")}
                    </Button>
                    <Button variant="outline" size="sm" asChild>
                      <Link href="/chat">{t("message")}</Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))
          ) : (
            <div className="col-span-full text-center py-12">
              <p className="text-muted-foreground">
                {t("noCreatorsFound")}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
