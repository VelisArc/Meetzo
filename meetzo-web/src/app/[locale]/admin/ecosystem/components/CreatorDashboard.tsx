"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { IndianRupee, RefreshCw, Search, Users } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { apiFetch } from "@/lib/api";

type Row = Record<string, unknown>;
const str = (value: unknown): string => (typeof value === "string" ? value : value == null ? "" : String(value));
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : Number(value) || 0);

async function fetchCreators(): Promise<Row[]> {
  const response = await apiFetch("/api/admin/ecosystem/creators");
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`Could not load creators (${response.status})`);
  const data = await response.json();
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.creators) ? data.creators : [];
}

export function CreatorDashboard() {
  const [search, setSearch] = useState("");
  const { data: creators = [], isLoading, error, refetch } = useQuery<Row[], Error>({
    queryKey: ["admin-ecosystem-creators"],
    queryFn: fetchCreators,
    staleTime: 30_000,
  });

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return creators;
    return creators.filter((creator) =>
      [creator.displayName, creator.display_name, creator.username, creator.uid, creator.email]
        .some((value) => str(value).toLowerCase().includes(needle)),
    );
  }, [creators, search]);

  const totalEarnings = creators.reduce((sum, creator) => sum + num(creator.totalEarnings ?? creator.total_earnings), 0);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-1"><CardDescription>Creators</CardDescription></CardHeader>
          <CardContent className="text-2xl font-bold flex items-center gap-2"><Users className="h-5 w-5 text-primary/50" />{creators.length}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1"><CardDescription>Total earnings</CardDescription></CardHeader>
          <CardContent className="text-2xl font-bold flex items-center gap-2"><IndianRupee className="h-5 w-5 text-primary/50" />{totalEarnings.toLocaleString()}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1"><CardDescription>Showing</CardDescription></CardHeader>
          <CardContent className="text-2xl font-bold">{filtered.length}</CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-primary/40" />
          <Input className="pl-9" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search creators" />
        </div>
        <Button variant="secondary" onClick={() => void refetch()}><RefreshCw className="h-4 w-4" /> Refresh</Button>
      </div>

      {isLoading ? (
        <p className="text-sm text-primary/60">Loading creators…</p>
      ) : error ? (
        <p className="text-sm text-rose-600">{error.message}</p>
      ) : filtered.length === 0 ? (
        <Card><CardContent className="py-8 text-center text-sm text-primary/60">No creators found.</CardContent></Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {filtered.map((creator, index) => (
            <Card key={str(creator.id) || str(creator.uid) || index}>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">
                    {str(creator.displayName) || str(creator.display_name) || str(creator.username) || "Creator"}
                  </CardTitle>
                  <Badge variant={creator.verified ? "success" : "secondary"}>
                    {creator.verified ? "verified" : str(creator.status) || "active"}
                  </Badge>
                </div>
                <CardDescription className="font-mono text-xs">{str(creator.uid) || str(creator.email)}</CardDescription>
              </CardHeader>
              <CardContent className="flex items-center justify-between text-sm">
                <span className="text-primary/60">Earnings</span>
                <span className="font-semibold">₹{num(creator.totalEarnings ?? creator.total_earnings).toLocaleString()}</span>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
