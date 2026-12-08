"use client";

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

export default function CreatorMarketplacePage() {
  const { user: _user } = useSession();
  const [searchTerm, setSearchTerm] = useState("");
  const [specialtyFilter, setSpecialtyFilter] = useState("");
  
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
        <h1 className="text-3xl font-bold mb-2">Meet Our Mentors & Experts</h1>
        <p className="text-muted-foreground">
          Connect with experienced creators who can guide your journey on Meetzo
        </p>
      </div>

      {/* Search and Filters */}
      <div className="flex flex-col sm:flex-row gap-4">
        <div className="flex-1">
          <Input
            placeholder="Search creators..."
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
            All Specialties
          </Button>
          <Button
            variant={specialtyFilter === "dating" ? "default" : "outline"}
            onClick={() => setSpecialtyFilter("dating")}
          >
            Dating Coach
          </Button>
          <Button
            variant={specialtyFilter === "communication" ? "default" : "outline"}
            onClick={() => setSpecialtyFilter("communication")}
          >
            Communication
          </Button>
        </div>
      </div>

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
          <p className="text-destructive">Error loading creators: {error instanceof Error ? error.message : String(error)}</p>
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
                        Verified
                      </Badge>
                    )}
                  </CardTitle>
                  <CardDescription className="flex items-center gap-4 text-sm">
                    <span className="flex items-center gap-1">
                      <Star className="h-4 w-4 fill-current" />
                      {creator.rating.toFixed(1)}
                    </span>
                    <span>{creator.reviewCount} reviews</span>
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
                      <span>{creator.sessionCount} sessions</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Award className="h-4 w-4" />
                      <span>₹{creator.monthlyEarnings.toLocaleString()}</span>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <Button asChild size="sm" className="flex-1">
                      <Link href={`/marketplace/creators/${creator.id}`}>
                        View Profile
                      </Link>
                    </Button>
                    <Button variant="outline" size="sm">
                      Message
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))
          ) : (
            <div className="col-span-full text-center py-12">
              <p className="text-muted-foreground">
                No creators found matching your search.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
