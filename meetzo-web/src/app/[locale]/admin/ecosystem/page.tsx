"use client";

import { useSession } from "@/hooks/useSession";
import { useQuery } from "@tanstack/react-query";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Users,
  Settings as _Settings,
  BarChart3 as _BarChart3,
  Gift,
  Star,
  Megaphone as _Megaphone,
  Shield as _Shield
} from "lucide-react";
import { FeatureFlagManager } from "./components/FeatureFlagManager";
import { ExperimentsManager } from "./components/ExperimentsManager";
import { CreatorDashboard } from "./components/CreatorDashboard";
import { VirtualEconomyDashboard } from "./components/VirtualEconomyDashboard";
import { getAdminEcosystemFlags, getAdminExperiments, getAdminOverview } from "@/lib/adminApi";
import { Btn, Notice } from "@/components/admin/ui";

function SectionError({ title, onRetry }: { title: string; onRetry: () => void }) {
  return <Notice tone="danger" title={title} action={<Btn variant="outline" onClick={onRetry}>Retry</Btn>} />;
}

export default function AdminEcosystemPage() {
  const { user } = useSession();

  const { data: featureFlags, isLoading: flagsLoading, isError: flagsFailed, refetch: refetchFlags } = useQuery({
    queryKey: ["admin-feature-flags"],
    queryFn: async () => {
      const res = await getAdminEcosystemFlags();
      return res.flags.map((f) => ({
        id: f.key,
        name: f.description || f.key,
        key: f.key,
        enabled: Boolean(f.enabled),
        percentage: Number(f.rollout_percent ?? 100),
      }));
    },
    staleTime: 30_000,
  });

  const { data: experiments, isLoading: experimentsLoading, isError: experimentsFailed, refetch: refetchExperiments } = useQuery({
    queryKey: ["admin-experiments"],
    queryFn: async () => {
      const res = await getAdminExperiments();
      return Array.isArray(res.experiments) ? res.experiments : [];
    },
    staleTime: 30_000,
  });

  if (!user) {
    return (
      <div className="max-w-6xl mx-auto py-8 px-4">
        <h1 className="text-3xl font-bold mb-4">Admin: Ecosystem Dashboard</h1>
        <p className="text-muted-foreground">Please sign in to access admin features.</p>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto py-8 px-4 space-y-6">
      <div>
        <h1 className="text-3xl font-bold mb-2">Ecosystem Dashboard</h1>
        <p className="text-muted-foreground">
          Manage all advanced ecosystem features
        </p>
      </div>

      <Tabs defaultValue="features" className="space-y-4">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 sm:grid sm:grid-cols-5">
          <TabsTrigger value="features">Feature Flags</TabsTrigger>
          <TabsTrigger value="experiments">Experiments</TabsTrigger>
          <TabsTrigger value="creators">Creator Economy</TabsTrigger>
          <TabsTrigger value="economy">Virtual Economy</TabsTrigger>
          <TabsTrigger value="analytics">Analytics</TabsTrigger>
        </TabsList>

        <TabsContent value="features">
          {flagsLoading ? (
            <Skeleton className="h-96" />
          ) : flagsFailed ? (
            <SectionError title="Feature flags could not be loaded" onRetry={() => void refetchFlags()} />
          ) : (
            <FeatureFlagManager initialFlags={featureFlags || []} />
          )}
        </TabsContent>

        <TabsContent value="experiments">
          {experimentsLoading ? (
            <Skeleton className="h-96" />
          ) : experimentsFailed ? (
            <SectionError title="Experiments could not be loaded" onRetry={() => void refetchExperiments()} />
          ) : (
            <ExperimentsManager initialExperiments={experiments || []} />
          )}
        </TabsContent>

        <TabsContent value="creators">
          <CreatorDashboard />
        </TabsContent>

        <TabsContent value="economy">
          <VirtualEconomyDashboard />
        </TabsContent>

        <TabsContent value="analytics">
          <EcosystemAnalyticsDashboard />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function EcosystemAnalyticsDashboard() {
  const { data: overview, isLoading, refetch } = useQuery({
    queryKey: ["ecosystem-stats"],
    queryFn: () => getAdminOverview(),
    staleTime: 60_000,
  });

  if (isLoading) {
    return (
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-32" />
        ))}
      </div>
    );
  }
  if (!overview) return <SectionError title="Ecosystem analytics could not be loaded" onRetry={() => void refetch()} />;

  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
      <StatCard
        title="Total Users"
        value={overview.stats.users || 0}
        change={overview.stats.users > 0 ? Math.round((overview.stats.new7d / overview.stats.users) * 100) : 0}
        icon={Users}
      />
      <StatCard
        title="Active 24h"
        value={overview.stats.active24h || 0}
        change={overview.stats.users > 0 ? Math.round((overview.stats.active24h / overview.stats.users) * 100) : 0}
        icon={Star}
      />
      <StatCard
        title="Total Matches"
        value={overview.stats.matches || 0}
        change={0}
        icon={Heart}
      />
      <StatCard
        title="Month Revenue (₹)"
        value={Math.round((overview.stats.revenueMonth || 0) / 100)}
        change={0}
        icon={Gift}
      />
    </div>
  );
}

function StatCard({
  title,
  value,
  change,
  icon: Icon
}: {
  title: string;
  value: number | string;
  change: number;
  icon: React.ElementType;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
        <Icon className="h-4 w-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold">{typeof value === 'number' ? value.toLocaleString() : value}</div>
        <p className="text-xs text-muted-foreground">
          {change >= 0 ? `+${change}%` : change}% from last month
        </p>
      </CardContent>
    </Card>
  );
}

const Heart = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M20 16v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v2"></path>
    <path d="M16 16V6a2 2 0 0 0-2-2H6"></path>
  </svg>
);
