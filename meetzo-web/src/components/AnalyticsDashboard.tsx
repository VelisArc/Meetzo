"use client";

import { useState, useEffect, useCallback } from "react";
import { Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import { getApiUrl } from "@/lib/api";
import {
  BarChart2 as _BarChart2, PieChart as PieChartIcon, TrendingUp, TrendingDown,
  DollarSign, Users, Activity, Target, ShoppingBag as _ShoppingBag, Crown,
  Loader2 as _Loader2, RefreshCw, Calendar, Download as _Download, Filter as _Filter, ChevronRight as _ChevronRight,
  AlertTriangle, CheckCircle, XCircle, Info, Zap, Brain, Shield
} from "lucide-react";
import {
  Bar,
  Line,
  Pie,
  Cell,
  BarChart,
  LineChart,
  PieChart,
  ResponsiveContainer,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";

export interface RevenueMetrics {
  period: string;
  mrr: number;
  arr: number;
  arpu: number;
  arppu: number;
  ltv: number;
  cac: number;
  paybackPeriod: number;
  churnRate: number;
  expansionRevenue: number;
  contractionRevenue: number;
  netRevenueRetention: number;
  grossRevenueRetention: number;
  payingUsers: number;
  totalUsers: number;
  breakdown: {
    subscriptions: number;
    oneTime: number;
    virtualGoods: number;
    advertising: number;
  };
  byPlan: Record<string, { users: number; revenue: number }>;
  byCountry: Record<string, { users: number; revenue: number }>;
  generatedAt: string;
}

export interface RetentionMetrics {
  metric: "daily" | "weekly" | "monthly";
  cohorts: Array<{
    cohortDate: string;
    cohortSize: number;
    retention: Record<string, number>;
  }>;
  averages: Record<string, number>;
  generatedAt: string;
}

export interface FunnelAnalysis {
  funnelId: string;
  name: string;
  steps: Array<{
    step: {
      name: string;
      eventName: string;
      filters?: Record<string, unknown>;
      order: number;
    };
    count: number;
    conversionRate: number;
    overallConversionRate: number;
    dropoffRate: number;
    avgTimeToConvert: number;
    medianTimeToConvert: number;
  }>;
  totalUsers: number;
  completedUsers: number;
  overallConversionRate: number;
  generatedAt: string;
}

export interface AutomatedInsight {
  id: string;
  type: "anomaly" | "trend" | "milestone" | "correlation" | "regression" | "opportunity";
  severity: "info" | "warning" | "critical";
  title: string;
  description: string;
  metrics: Record<string, number>;
  affectedSegments: string[];
  recommendations: string[];
  confidence: number;
  detectedAt: string;
  acknowledgedAt?: string;
  acknowledgedBy?: string;
}

export interface CohortAnalysis {
  cohortId: string;
  name: string;
  cohortType: "acquisition" | "behavioral" | "predicate";
  definition: Record<string, unknown>;
  periods: Array<{
    period: string;
    cohortSize: number;
    retention: number[];
    metrics: Record<string, number>;
  }>;
  generatedAt: string;
}

interface AnalyticsDashboardProps {
  className?: string;
}

const SEVERITY_COLORS = {
  info: "bg-blue-100 text-blue-700",
  warning: "bg-amber-100 text-amber-700",
  critical: "bg-rose-100 text-rose-700",
};

const SEVERITY_ICONS = {
  info: Info,
  warning: AlertTriangle,
  critical: XCircle,
};

const TYPE_ICONS = {
  anomaly: Zap,
  trend: TrendingUp,
  milestone: Crown,
  correlation: Link,
  regression: TrendingDown,
  opportunity: Target,
};

export function AnalyticsDashboard({ className = "" }: AnalyticsDashboardProps) {
  const t = useTranslations("analytics");
  const { user, getIdToken } = useAuth();
  const [activeTab, setActiveTab] = useState<"overview" | "revenue" | "retention" | "funnels" | "insights" | "cohorts">("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dateRange, setDateRange] = useState<{ start: string; end: string }>({
    start: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
    end: new Date().toISOString().split("T")[0],
  });

  // Data
  const [revenue, setRevenue] = useState<RevenueMetrics | null>(null);
  const [retention, setRetention] = useState<RetentionMetrics | null>(null);
  const [funnels, setFunnels] = useState<FunnelAnalysis[]>([]);
  const [insights, setInsights] = useState<AutomatedInsight[]>([]);
  const [cohorts, setCohorts] = useState<CohortAnalysis[]>([]);

  const fetchData = useCallback(async (tab: string) => {
    if (!user) return;
    setLoading(true);
    setError(null);

    try {
      const idToken = await getIdToken();
      const headers = { Authorization: `Bearer ${idToken}` };
      const params = new URLSearchParams({
        startDate: dateRange.start,
        endDate: dateRange.end,
      });

      switch (tab) {
        case "overview":
        case "revenue": {
          const response = await fetch(getApiUrl(`/api/analytics/revenue?${params.toString()}`), { headers });
          if (!response.ok) throw new Error("Failed to fetch revenue");
          const data = await response.json();
          setRevenue(data.revenue);
          break;
        }
        case "retention": {
          const response = await fetch(getApiUrl(`/api/analytics/retention?${params.toString()}&type=weekly`), { headers });
          if (!response.ok) throw new Error("Failed to fetch retention");
          const data = await response.json();
          setRetention(data.retention);
          break;
        }
        case "funnels": {
          // Fetch multiple funnels
          const funnelNames = ["signup_to_match", "profile_completion", "purchase_flow"];
          const funnelData = await Promise.all(
            funnelNames.map(name =>
              fetch(getApiUrl(`/api/analytics/funnel?${params.toString()}&funnelId=${name}`), { headers })
                .then(r => r.ok ? r.json() : null)
                .catch(() => null)
            )
          );
          setFunnels(funnelData.filter(Boolean).map(d => d.funnel));
          break;
        }
        case "insights": {
          const response = await fetch(getApiUrl("/api/analytics/insights"), { headers });
          if (!response.ok) throw new Error("Failed to fetch insights");
          const data = await response.json();
          setInsights(data.insights || []);
          break;
        }
        case "cohorts": {
          const response = await fetch(getApiUrl("/api/analytics/cohorts"), { headers });
          if (!response.ok) throw new Error("Failed to fetch cohorts");
          const data = await response.json();
          setCohorts(data.cohorts || []);
          break;
        }
      }
    } catch (err) {
      console.error(`Failed to fetch ${tab}:`, err);
      setError(err instanceof Error ? err.message : `Failed to load ${tab}`);
    } finally {
      setLoading(false);
    }
  }, [user, getIdToken, dateRange]);

  useEffect(() => {
    fetchData(activeTab);
  }, [activeTab, fetchData]);

  const tabs = [
    { id: "overview", label: t("tabs.overview"), icon: Activity },
    { id: "revenue", label: t("tabs.revenue"), icon: DollarSign },
    { id: "retention", label: t("tabs.retention"), icon: Users },
    { id: "funnels", label: t("tabs.funnels"), icon: Target },
    { id: "insights", label: t("tabs.insights"), icon: Brain },
    { id: "cohorts", label: t("tabs.cohorts"), icon: PieChartIcon },
  ];

  return (
    <div className={className}>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h2 className="text-2xl font-bold text-primary">{t("title")}</h2>
          <p className="text-sm text-primary/60 mt-1">{t("subtitle")}</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 px-3 py-2 bg-white border border-primary/10 rounded-xl">
            <Calendar size={16} className="text-primary/50" />
            <input
              type="date"
              value={dateRange.start}
              onChange={(e) => setDateRange(prev => ({ ...prev, start: e.target.value }))}
              className="text-sm bg-transparent border-none outline-none w-32"
            />
            <span className="text-primary/50">-</span>
            <input
              type="date"
              value={dateRange.end}
              onChange={(e) => setDateRange(prev => ({ ...prev, end: e.target.value }))}
              className="text-sm bg-transparent border-none outline-none w-32"
            />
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
          <button onClick={() => fetchData(activeTab)} className="ml-2 underline">{t("retry")}</button>
        </div>
      )}

      {/* Content */}
      {activeTab === "overview" && <OverviewTab revenue={revenue} retention={retention} insights={insights} loading={loading} />}
      {activeTab === "revenue" && <RevenueTab revenue={revenue} loading={loading} />}
      {activeTab === "retention" && <RetentionTab retention={retention} loading={loading} />}
      {activeTab === "funnels" && <FunnelsTab funnels={funnels} loading={loading} />}
      {activeTab === "insights" && <InsightsTab insights={insights} loading={loading} />}
      {activeTab === "cohorts" && <CohortsTab cohorts={cohorts} loading={loading} />}
    </div>
  );
}

function OverviewTab({
  revenue,
  retention,
  insights,
  loading,
}: {
  revenue: RevenueMetrics | null;
  retention: RetentionMetrics | null;
  insights: AutomatedInsight[];
  loading: boolean;
}) {
  const t = useTranslations("analytics");

  if (loading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {[...Array(4)].map((_, i) => <MetricCardSkeleton key={i} />)}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Key Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label={t("metrics.mrr")}
          value={`$${(revenue?.mrr || 0).toLocaleString()}`}
          icon={<DollarSign size={24} />}
          color="green"
          trend={revenue ? "+12.5%" : null}
          trendUp
        />
        <MetricCard
          label={t("metrics.dau")}
          value={retention?.averages.period_1 ? `${Math.round(retention.averages.period_1)}%` : "N/A"}
          icon={<Users size={24} />}
          color="blue"
          trend={retention ? "+2.1%" : null}
          trendUp
        />
        <MetricCard
          label={t("metrics.churnRate")}
          value={`${(revenue?.churnRate || 0).toFixed(1)}%`}
          icon={<TrendingDown size={24} />}
          color="rose"
          trend={revenue ? "-0.5%" : null}
          trendUp={false}
        />
        <MetricCard
          label={t("metrics.ltv")}
          value={`$${(revenue?.ltv || 0).toLocaleString()}`}
          icon={<Crown size={24} />}
          color="purple"
          trend={revenue ? "+8.2%" : null}
          trendUp
        />
      </div>

      {/* Revenue Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title={t("charts.revenueBreakdown")}>
          {revenue && (
            <ResponsiveContainer width="100%" height={300}>
              <PieChart>
                <Pie
                  data={[
                    { name: t("breakdown.subscriptions"), value: revenue.breakdown.subscriptions, fill: "#10b981" },
                    { name: t("breakdown.oneTime"), value: revenue.breakdown.oneTime, fill: "#3b82f6" },
                    { name: t("breakdown.virtualGoods"), value: revenue.breakdown.virtualGoods, fill: "#8b5cf6" },
                    { name: t("breakdown.advertising"), value: revenue.breakdown.advertising, fill: "#f59e0b" },
                  ]}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={100}
                  paddingAngle={2}
                  dataKey="value"
                >
                  {revenue.breakdown.subscriptions > 0 && <Cell fill="#10b981" />}
                  {revenue.breakdown.oneTime > 0 && <Cell fill="#3b82f6" />}
                  {revenue.breakdown.virtualGoods > 0 && <Cell fill="#8b5cf6" />}
                  {revenue.breakdown.advertising > 0 && <Cell fill="#f59e0b" />}
                </Pie>
                <Tooltip formatter={(value: number) => [`$${value.toLocaleString()}`, "Revenue"]} />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <ChartCard title={t("charts.revenueByPlan")}>
          {revenue && (
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={Object.entries(revenue.byPlan).map(([plan, data]) => ({ plan, ...data }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                <XAxis dataKey="plan" stroke="#6b7280" fontSize={12} />
                <YAxis stroke="#6b7280" fontSize={12} tickFormatter={(v: number) => `$${v}`} />
                <Tooltip formatter={(value: number) => [`$${value.toLocaleString()}`, "Revenue"]} />
                <Legend />
                <Bar dataKey="revenue" fill="#10b981" radius={[4, 4, 0, 0]} name={t("charts.revenue")} />
                <Bar dataKey="users" fill="#3b82f6" radius={[4, 4, 0, 0]} name={t("charts.users")} yAxisId="right" />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>

      {/* Top Insights */}
      <div>
        <h3 className="font-semibold text-primary mb-4">{t("topInsights")}</h3>
        <div className="space-y-3">
          {insights.slice(0, 3).map(insight => (
            <InsightCard key={insight.id} insight={insight} />
          ))}
          {insights.length === 0 && (
            <div className="text-center py-8 text-primary/60">
              <Brain size={32} className="mx-auto mb-2 opacity-50" />
              <p>{t("noInsights")}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function RevenueTab({
  revenue,
  loading,
}: {
  revenue: RevenueMetrics | null;
  loading: boolean;
}) {
  const t = useTranslations("analytics");

  if (loading || !revenue) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => <MetricCardSkeleton key={i} />)}
        </div>
        <ChartCardSkeleton />
        <ChartCardSkeleton />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Summary Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard label={t("metrics.mrr")} value={`$${revenue.mrr.toLocaleString()}`} icon={<DollarSign size={24} />} color="green" />
        <MetricCard label={t("metrics.arr")} value={`$${revenue.arr.toLocaleString()}`} icon={<DollarSign size={24} />} color="blue" />
        <MetricCard label={t("metrics.arpu")} value={`$${revenue.arpu.toFixed(2)}`} icon={<Users size={24} />} color="purple" />
        <MetricCard label={t("metrics.arppu")} value={`$${revenue.arppu.toFixed(2)}`} icon={<Crown size={24} />} color="amber" />
        <MetricCard label={t("metrics.ltv")} value={`$${revenue.ltv.toLocaleString()}`} icon={<Crown size={24} />} color="green" />
        <MetricCard label={t("metrics.cac")} value={`$${revenue.cac.toFixed(2)}`} icon={<Target size={24} />} color="rose" />
        <MetricCard label={t("metrics.paybackPeriod")} value={`${revenue.paybackPeriod.toFixed(1)} mo`} icon={<Activity size={24} />} color="blue" />
        <MetricCard label={t("metrics.churnRate")} value={`${revenue.churnRate.toFixed(1)}%`} icon={<TrendingDown size={24} />} color="rose" />
        <MetricCard label={t("metrics.nrr")} value={`${revenue.netRevenueRetention.toFixed(1)}%`} icon={<TrendingUp size={24} />} color="green" />
        <MetricCard label={t("metrics.grr")} value={`${revenue.grossRevenueRetention.toFixed(1)}%`} icon={<Shield size={24} />} color="blue" />
        <MetricCard label={t("metrics.payingUsers")} value={revenue.payingUsers.toLocaleString()} icon={<Users size={24} />} color="purple" />
        <MetricCard label={t("metrics.totalUsers")} value={revenue.totalUsers.toLocaleString()} icon={<Users size={24} />} color="amber" />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title={t("charts.revenueBreakdown")}>
          <ResponsiveContainer width="100%" height={300}>
            <PieChart>
              <Pie
                data={[
                  { name: t("breakdown.subscriptions"), value: revenue.breakdown.subscriptions, fill: "#10b981" },
                  { name: t("breakdown.oneTime"), value: revenue.breakdown.oneTime, fill: "#3b82f6" },
                  { name: t("breakdown.virtualGoods"), value: revenue.breakdown.virtualGoods, fill: "#8b5cf6" },
                  { name: t("breakdown.advertising"), value: revenue.breakdown.advertising, fill: "#f59e0b" },
                ]}
                cx="50%"
                cy="50%"
                innerRadius={60}
                outerRadius={100}
                paddingAngle={2}
                dataKey="value"
              >
                {revenue.breakdown.subscriptions > 0 && <Cell fill="#10b981" />}
                {revenue.breakdown.oneTime > 0 && <Cell fill="#3b82f6" />}
                {revenue.breakdown.virtualGoods > 0 && <Cell fill="#8b5cf6" />}
                {revenue.breakdown.advertising > 0 && <Cell fill="#f59e0b" />}
              </Pie>
              <Tooltip formatter={(value: number) => [`$${value.toLocaleString()}`, "Revenue"]} />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title={t("charts.revenueByPlan")}>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={Object.entries(revenue.byPlan).map(([plan, data]) => ({ plan, ...data }))}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis dataKey="plan" stroke="#6b7280" fontSize={12} />
              <YAxis stroke="#6b7280" fontSize={12} tickFormatter={(v: number) => `$${v}`} />
              <Tooltip formatter={(value: number) => [`$${value.toLocaleString()}`, "Revenue"]} />
              <Legend />
              <Bar dataKey="revenue" fill="#10b981" radius={[4, 4, 0, 0]} name={t("charts.revenue")} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title={t("charts.revenueByCountry")}>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={Object.entries(revenue.byCountry).map(([country, data]) => ({ country, ...data })).slice(0, 10)}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis dataKey="country" stroke="#6b7280" fontSize={12} />
              <YAxis stroke="#6b7280" fontSize={12} tickFormatter={(v: number) => `$${v}`} />
              <Tooltip formatter={(value: number) => [`$${value.toLocaleString()}`, "Revenue"]} />
              <Bar dataKey="revenue" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
    </div>
  );
}

function RetentionTab({
  retention,
  loading,
}: {
  retention: RetentionMetrics | null;
  loading: boolean;
}) {
  const t = useTranslations("analytics");

  if (loading || !retention) {
    return (
      <div className="space-y-4">
        <ChartCardSkeleton />
      </div>
    );
  }

  // Prepare retention heatmap data
  const periods = Object.keys(retention.averages).sort();
  const cohortData = retention.cohorts.map(cohort => ({
    cohort: cohort.cohortDate,
    size: cohort.cohortSize,
    ...periods.reduce((acc, p) => {
      acc[p] = cohort.retention[p] || 0;
      return acc;
    }, {} as Record<string, number>),
  }));

  return (
    <div className="space-y-6">
      {/* Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <MetricCard label={t("metrics.avgWeek1Retention")} value={`${retention.averages.period_1?.toFixed(1) || 0}%`} icon={<Users size={24} />} color="blue" />
        <MetricCard label={t("metrics.avgWeek4Retention")} value={`${retention.averages.period_4?.toFixed(1) || 0}%`} icon={<Users size={24} />} color="green" />
        <MetricCard label={t("metrics.avgWeek12Retention")} value={`${retention.averages.period_12?.toFixed(1) || 0}%`} icon={<Users size={24} />} color="purple" />
      </div>

      {/* Retention Heatmap */}
      <ChartCard title={t("charts.retentionHeatmap")}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-primary/5">
                <th className="p-3 text-left font-medium text-primary">Cohort</th>
                <th className="p-3 text-center font-medium text-primary">Size</th>
                {periods.map(p => (
                  <th key={p} className="p-3 text-center font-medium text-primary">
                    {t(`period.${p}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {cohortData.map((cohort, i) => (
                <tr key={cohort.cohort} className={i % 2 === 0 ? "bg-white" : "bg-primary/5"}>
                  <td className="p-3 font-medium text-primary">{cohort.cohort}</td>
                  <td className="p-3 text-center text-primary/60">{cohort.size}</td>
                  {periods.map(p => {
                    const value = Number((cohort as unknown as Record<string, unknown>)[p] ?? 0);
                    return (
                      <td key={p} className="p-3 text-center">
                        <span className={`inline-block px-2 py-1 rounded ${value >= 50 ? "bg-green-100 text-green-700" : value >= 30 ? "bg-amber-100 text-amber-700" : "bg-rose-100 text-rose-700"}`}>
                          {value.toFixed(1)}%
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>

      {/* Average Retention Curve */}
      <ChartCard title={t("charts.averageRetentionCurve")}>
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={periods.map(p => ({ period: p, retention: retention.averages[p] || 0 }))}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
            <XAxis dataKey="period" stroke="#6b7280" fontSize={12} />
            <YAxis stroke="#6b7280" fontSize={12} tickFormatter={(v: number) => `${v}%`} />
            <Tooltip formatter={(value: number) => [`${value.toFixed(1)}%`, "Retention"]} />
            <Line type="monotone" dataKey="retention" stroke="#10b981" strokeWidth={3} dot={{ r: 6, fill: "#10b981" }} />
          </LineChart>
        </ResponsiveContainer>
      </ChartCard>
    </div>
  );
}

function FunnelsTab({
  funnels,
  loading,
}: {
  funnels: FunnelAnalysis[];
  loading: boolean;
}) {
  const t = useTranslations("analytics");

  if (loading) {
    return (
      <div className="space-y-4">
        {[...Array(3)].map((_, i) => <FunnelCardSkeleton key={i} />)}
      </div>
    );
  }

  if (funnels.length === 0) {
    return (
      <div className="text-center py-12">
        <Target size={48} className="mx-auto text-primary/30 mb-4" />
        <h3 className="text-lg font-semibold text-primary mb-2">{t("noFunnels")}</h3>
        <p className="text-primary/60">{t("noFunnelsDesc")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {funnels.map(funnel => (
        <FunnelCard key={funnel.funnelId} funnel={funnel} />
      ))}
    </div>
  );
}

function FunnelCard({ funnel }: { funnel: FunnelAnalysis }) {
  const t = useTranslations("analytics");

  return (
    <div className="p-6 rounded-2xl bg-white border border-primary/10">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="font-semibold text-primary">{funnel.name}</h3>
          <p className="text-sm text-primary/60">{t("overallConversion", { rate: funnel.overallConversionRate.toFixed(1) })}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 text-[10px] font-medium bg-green-100 text-green-700 rounded-full">
            {t("totalUsers", { count: funnel.totalUsers })}
          </span>
          <span className="px-2 py-0.5 text-[10px] font-medium bg-blue-100 text-blue-700 rounded-full">
            {t("completedUsers", { count: funnel.completedUsers })}
          </span>
        </div>
      </div>

      <div className="space-y-3">
        {funnel.steps.map((stepData, _index) => (
          <div key={stepData.step.name} className="flex items-center gap-4 p-4 rounded-xl bg-primary/5">
            <div className="flex items-center gap-3 w-48">
              <span className="text-2xl font-bold text-primary">{stepData.count}</span>
              <div>
                <p className="font-medium text-primary">{stepData.step.name}</p>
                <p className="text-xs text-primary/50">{t("stepOrder", { order: stepData.step.order })}</p>
              </div>
            </div>
            <div className="flex-1 h-8 relative">
              <div className="h-full bg-primary/10 rounded-full overflow-hidden">
                <div
                  className="h-full bg-primary rounded-full transition-all duration-500"
                  style={{ width: `${stepData.overallConversionRate}%` }}
                />
              </div>
            </div>
            <div className="w-48 text-right">
              <p className="font-semibold text-primary">{stepData.conversionRate.toFixed(1)}%</p>
              <p className="text-xs text-primary/50">{t("dropoff", { rate: stepData.dropoffRate.toFixed(1) })}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function FunnelCardSkeleton() {
  return (
    <div className="p-6 rounded-2xl bg-white border border-primary/10 animate-pulse space-y-3">
      <div className="h-6 w-1/3 bg-primary/10 rounded" />
      <div className="space-y-3">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="flex items-center gap-4 p-4 rounded-xl bg-primary/5">
            <div className="flex items-center gap-3 w-48">
              <div className="h-8 w-16 bg-primary/10 rounded" />
              <div className="space-y-1">
                <div className="h-4 w-24 bg-primary/10 rounded" />
                <div className="h-3 w-16 bg-primary/10 rounded" />
              </div>
            </div>
            <div className="flex-1 h-8 bg-primary/10 rounded-full" />
            <div className="w-48 h-5 bg-primary/10 rounded" />
          </div>
        ))}
      </div>
    </div>
  );
}

function InsightsTab({
  insights,
  loading,
}: {
  insights: AutomatedInsight[];
  loading: boolean;
}) {
  const t = useTranslations("analytics");

  if (loading) {
    return (
      <div className="space-y-4">
        {[...Array(5)].map((_, i) => <InsightCardSkeleton key={i} />)}
      </div>
    );
  }

  if (insights.length === 0) {
    return (
      <div className="text-center py-12">
        <Brain size={48} className="mx-auto text-primary/30 mb-4" />
        <h3 className="text-lg font-semibold text-primary mb-2">{t("noInsights")}</h3>
        <p className="text-primary/60">{t("noInsightsDesc")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {insights.map(insight => (
        <InsightCard key={insight.id} insight={insight} />
      ))}
    </div>
  );
}

function InsightCard({ insight }: { insight: AutomatedInsight }) {
  const t = useTranslations("analytics");
  const SeverityIcon = SEVERITY_ICONS[insight.severity] || Info;
  const _TypeIcon = TYPE_ICONS[insight.type] || Zap;
  const severityClass = SEVERITY_COLORS[insight.severity];

  return (
    <div className="p-4 rounded-2xl bg-white border border-primary/10">
      <div className="flex items-start gap-3">
        <div className={`p-2 rounded-xl ${severityClass}`}>
          <SeverityIcon size={20} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <h4 className="font-semibold text-primary">{insight.title}</h4>
            <span className={`px-2 py-0.5 text-[10px] font-medium rounded-full ${severityClass}`}>
              {insight.severity.toUpperCase()}
            </span>
            <span className="px-2 py-0.5 text-[10px] font-medium bg-purple-100 text-purple-700 rounded-full">
              {insight.type}
            </span>
            <span className="px-2 py-0.5 text-[10px] font-medium bg-amber-100 text-amber-700 rounded-full">
              {Math.round(insight.confidence * 100)}% confidence
            </span>
          </div>
          <p className="text-sm text-primary/60 mb-3">{insight.description}</p>
          
          <div className="flex flex-wrap gap-2 mb-3">
            {insight.affectedSegments.map((segment, i) => (
              <span key={i} className="px-2 py-0.5 text-[10px] bg-primary/10 text-primary/70 rounded-full">
                {segment}
              </span>
            ))}
          </div>

          <div className="space-y-1">
            {insight.recommendations.map((rec, i) => (
              <div key={i} className="flex items-start gap-2 text-sm text-primary/70">
                <CheckCircle size={14} className="text-green-500 flex-shrink-0 mt-0.5" />
                <span>{rec}</span>
              </div>
            ))}
          </div>

          <p className="text-xs text-primary/50 mt-2">
            {t("detectedAt", { date: new Date(insight.detectedAt).toLocaleString() })}
          </p>
        </div>
      </div>
    </div>
  );
}

function InsightCardSkeleton() {
  return (
    <div className="p-4 rounded-2xl bg-white border border-primary/10 animate-pulse">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-primary/10" />
        <div className="flex-1 space-y-3">
          <div className="h-5 w-1/2 bg-primary/10 rounded" />
          <div className="h-4 w-3/4 bg-primary/10 rounded" />
          <div className="h-4 w-1/2 bg-primary/10 rounded" />
          <div className="h-4 w-1/3 bg-primary/10 rounded" />
        </div>
      </div>
    </div>
  );
}

function CohortsTab({
  cohorts,
  loading,
}: {
  cohorts: CohortAnalysis[];
  loading: boolean;
}) {
  const t = useTranslations("analytics");

  if (loading) {
    return (
      <div className="space-y-4">
        {[...Array(3)].map((_, i) => <CohortCardSkeleton key={i} />)}
      </div>
    );
  }

  if (cohorts.length === 0) {
    return (
      <div className="text-center py-12">
        <PieChartIcon size={48} className="mx-auto text-primary/30 mb-4" />
        <h3 className="text-lg font-semibold text-primary mb-2">{t("noCohorts")}</h3>
        <p className="text-primary/60">{t("noCohortsDesc")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {cohorts.map(cohort => (
        <CohortCard key={cohort.cohortId} cohort={cohort} />
      ))}
    </div>
  );
}

function CohortCard({ cohort }: { cohort: CohortAnalysis }) {
  const t = useTranslations("analytics");

  return (
    <div className="p-6 rounded-2xl bg-white border border-primary/10">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="font-semibold text-primary">{cohort.name}</h3>
          <p className="text-sm text-primary/60">{t("cohortType", { type: cohort.cohortType })}</p>
        </div>
        <span className="px-2 py-1 text-sm font-medium bg-primary/10 text-primary/70 rounded-full">
          {cohort.periods.length} {t("periods")}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-primary/5">
              <th className="p-3 text-left font-medium text-primary">{t("period")}</th>
              <th className="p-3 text-center font-medium text-primary">{t("cohortSize")}</th>
              {cohort.periods[0]?.retention && Object.keys(cohort.periods[0].retention).map((p, _i) => (
                <th key={p} className="p-3 text-center font-medium text-primary">
                  {t(`period.${p}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cohort.periods.map((period, i) => (
              <tr key={period.period} className={i % 2 === 0 ? "bg-white" : "bg-primary/5"}>
                <td className="p-3 font-medium text-primary">{period.period}</td>
                <td className="p-3 text-center text-primary/60">{period.cohortSize}</td>
                {Object.entries(period.retention).map(([p, value]) => (
                  <td key={p} className="p-3 text-center">
                    <span className={`inline-block px-2 py-1 rounded ${value >= 50 ? "bg-green-100 text-green-700" : value >= 30 ? "bg-amber-100 text-amber-700" : "bg-rose-100 text-rose-700"}`}>
                      {value.toFixed(1)}%
                    </span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function CohortCardSkeleton() {
  return (
    <div className="p-6 rounded-2xl bg-white border border-primary/10 animate-pulse">
      <div className="flex items-center justify-between mb-4">
        <div className="h-5 w-1/3 bg-primary/10 rounded" />
        <div className="h-6 w-24 bg-primary/10 rounded" />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-primary/5">
              <th className="p-3 text-left bg-primary/10 rounded" />
              <th className="p-3 text-center bg-primary/10 rounded" />
              <th className="p-3 text-center bg-primary/10 rounded" />
              <th className="p-3 text-center bg-primary/10 rounded" />
              <th className="p-3 text-center bg-primary/10 rounded" />
            </tr>
          </thead>
          <tbody>
            {[...Array(4)].map((_, i) => (
              <tr key={i} className={i % 2 === 0 ? "bg-white" : "bg-primary/5"}>
                <td className="p-3 bg-primary/10 rounded" />
                <td className="p-3 text-center bg-primary/10 rounded" />
                <td className="p-3 text-center bg-primary/10 rounded" />
                <td className="p-3 text-center bg-primary/10 rounded" />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Shared Components
function MetricCard({
  label,
  value,
  icon,
  color,
  trend,
  trendUp = true,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  color: string;
  trend?: string | null;
  trendUp?: boolean;
}) {
  const colorClasses = {
    green: "bg-green-100 text-green-700",
    blue: "bg-blue-100 text-blue-700",
    purple: "bg-purple-100 text-purple-700",
    amber: "bg-amber-100 text-amber-700",
    rose: "bg-rose-100 text-rose-700",
  };

  return (
    <div className="p-4 rounded-2xl bg-white border border-primary/10">
      <div className="flex items-center justify-between">
        <div className={`p-2 rounded-xl ${colorClasses[color as keyof typeof colorClasses] || colorClasses.blue}`}>
          {icon}
        </div>
        {trend && (
          <span className={`px-2 py-0.5 text-[10px] font-medium rounded-full ${trendUp ? "bg-green-100 text-green-700" : "bg-rose-100 text-rose-700"}`}>
            {trendUp ? <TrendingUp size={10} /> : <TrendingDown size={10} />}
            {trend}
          </span>
        )}
      </div>
      <div className="mt-3">
        <p className="text-2xl font-bold text-primary">{value}</p>
        <p className="text-xs text-primary/50">{label}</p>
      </div>
    </div>
  );
}

function MetricCardSkeleton() {
  return (
    <div className="p-4 rounded-2xl bg-white border border-primary/10 animate-pulse">
      <div className="flex items-center justify-between">
        <div className="w-10 h-10 rounded-xl bg-primary/10" />
      </div>
      <div className="mt-3 space-y-2">
        <div className="h-8 w-1/2 bg-primary/10 rounded" />
        <div className="h-3 w-1/3 bg-primary/10 rounded" />
      </div>
    </div>
  );
}

function ChartCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="p-4 rounded-2xl bg-white border border-primary/10">
      <h4 className="font-semibold text-primary mb-4">{title}</h4>
      <div style={{ width: "100%", height: 300 }}>
        {children}
      </div>
    </div>
  );
}

function ChartCardSkeleton() {
  return (
    <div className="p-4 rounded-2xl bg-white border border-primary/10 animate-pulse">
      <div className="h-5 w-1/3 bg-primary/10 rounded mb-4" />
      <div className="h-64 bg-primary/10 rounded" />
    </div>
  );
}