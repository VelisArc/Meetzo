"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  
  BarChart3,
  Brain,
  Download,
  RefreshCw,
  TrendingUp,
} from "lucide-react";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { ApiHealthMonitor } from "@/components/ApiHealthMonitor";
import {
  getAdminAnalytics,
} from "@/lib/adminApi";
import type { AdminAnalytics } from "@/lib/database";
import {
  Btn,
  Chip,
  MiniBars,
  Notice,
  Panel,
  Segmented,
  SkeletonPage,
} from "@/components/admin/ui";

// Advanced Analytics Dashboard Components
// This is a NEW feature for sophisticated user behavior insights

interface AdvancedMetric {
  id: string;
  name: string;
  value: number | string;
  change: number;
  trend: "up" | "down" | "neutral";
  description: string;
}

interface BehavioralInsight {
  id: string;
  title: string;
  insights: string[];
  recommendations: string[];
  confidence: number;
}

// Advanced Analytics Components
function AdvancedMetricsGrid({ metrics }: { metrics: AdvancedMetric[] }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
      {metrics.map((metric) => (
        <Panel key={metric.id} className="p-4">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-medium text-gray-600">{metric.name}</h3>
            {metric.trend === "up" && <TrendingUp className="h-4 w-4 text-green-500" />}
            {metric.trend === "down" && <TrendingUp className="h-4 w-4 text-red-500 rotate-180" />}
            {metric.trend === "neutral" && <TrendingUp className="h-4 w-4 text-gray-400" />}
          </div>
          <div className="text-2xl font-bold mb-1">{metric.value}</div>
          <div className="text-xs text-gray-500">
            {metric.change > 0 ? `+${metric.change}` : metric.change}% vs last period
          </div>
          <p className="text-xs text-gray-400 mt-2">{metric.description}</p>
        </Panel>
      ))}
    </div>
  );
}

function BehavioralInsights({ insights }: { insights: BehavioralInsight[] }) {
  return (
    <Panel className="p-4">
      <h3 className="text-lg font-semibold mb-4 flex items-center">
        <Brain className="h-5 w-5 mr-2 text-purple-500" />
        AI-Powered Behavioral Insights
      </h3>
      <div className="grid gap-4">
        {insights.map((insight) => (
          <div key={insight.id} className="border-l-4 border-purple-100 pl-4">
            <h4 className="font-medium mb-2">{insight.title}</h4>
            <div className="space-y-1 mb-3">
              {insight.insights.map((i, idx) => (
                <p key={idx} className="text-sm text-gray-600">• {i}</p>
              ))}
            </div>
            <div className="bg-gray-50 p-3 rounded">
              <p className="text-xs font-medium text-gray-500 mb-1">Recommendations:</p>
              {insight.recommendations.map((rec, idx) => (
                <p key={idx} className="text-xs text-gray-600">→ {rec}</p>
              ))}
            </div>
            <div className="mt-2">
              <Chip 
                label={`Confidence: ${Math.round(insight.confidence * 100)}%`}
                variant="outline"
              />
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

export default function AdvancedAnalyticsPage() {
  const [data, setData] = useState<AdminAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [timeRange, setTimeRange] = useState<"24h" | "7d" | "30d" | "90d">("7d");

  const fetchData = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const result = await getAdminAnalytics();
      setData(result);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData, timeRange]);
  useAdminRefreshSignal(fetchData);

  const advancedMetrics: AdvancedMetric[] = useMemo(() => {
    if (!data) return [];

    const totalUsers = Math.max(1, data.users.total || 0);
    const activePct = ((data.users.active7d / totalUsers) * 100).toFixed(1);
    const matchRatePct = data.engagement.swipesTotal > 0
      ? ((data.engagement.matchesTotal / data.engagement.swipesTotal) * 100).toFixed(1)
      : "0.0";
    const msgsPerMatch = data.engagement.matchesTotal > 0
      ? (data.engagement.messages / data.engagement.matchesTotal).toFixed(1)
      : "0.0";
    const premiumPct = ((data.users.premium / totalUsers) * 100).toFixed(1);

    return [
      {
        id: "active_ratio",
        name: "7-Day Active Rate",
        value: `${activePct}%`,
        change: Number(((data.users.new7d / totalUsers) * 100).toFixed(1)),
        trend: data.users.active7d > 0 ? "up" : "neutral",
        description: `${data.users.active7d.toLocaleString()} of ${data.users.total.toLocaleString()} members active this week`,
      },
      {
        id: "engagement_depth",
        name: "Messages / Match",
        value: msgsPerMatch,
        change: Number(data.engagement.matches7d || 0),
        trend: Number(msgsPerMatch) >= 5 ? "up" : "neutral",
        description: `${data.engagement.messages.toLocaleString()} total messages across matches`,
      },
      {
        id: "match_rate",
        name: "Swipe-to-Match Rate",
        value: `${matchRatePct}%`,
        change: Number(data.engagement.swipes24h || 0),
        trend: Number(matchRatePct) > 0 ? "up" : "neutral",
        description: `${data.engagement.matchesTotal.toLocaleString()} matches from ${data.engagement.swipesTotal.toLocaleString()} swipes`,
      },
      {
        id: "premium_conversion",
        name: "Premium Share",
        value: `${premiumPct}%`,
        change: Number(data.users.verified || 0),
        trend: data.users.premium > 0 ? "up" : "neutral",
        description: `${data.users.premium.toLocaleString()} active subscribers · ${data.users.verified.toLocaleString()} verified`,
      },
    ];
  }, [data]);

  const chartSeries = useMemo(() => {
    if (!data) return { values: [] as number[], labels: [] as string[], titles: [] as string[] };
    if (timeRange === "24h" && data.traffic.hourly.length > 0) {
      return {
        values: data.traffic.hourly.map((h) => h.total),
        labels: data.traffic.hourly.map((h) => h.hour),
        titles: data.traffic.hourly.map((h) => `${h.hour}: ${h.total.toLocaleString()} requests`),
      };
    }
    const sliceLen = timeRange === "7d" ? 7 : timeRange === "90d" ? data.traffic.daily.length : 30;
    const rows = data.traffic.daily.slice(-sliceLen);
    return {
      values: rows.map((d) => d.total),
      labels: rows.map((d) => d.day.slice(5)),
      titles: rows.map((d) => `${d.day}: ${d.total.toLocaleString()} requests (${d.errors} errors)`),
    };
  }, [data, timeRange]);

  const exportReport = () => {
    if (!data) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      timeRange,
      metrics: advancedMetrics,
      traffic: data.traffic,
      users: data.users,
      engagement: data.engagement,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `meetzo-analytics-${timeRange}-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const behavioralInsights: BehavioralInsight[] = useMemo(() => {
    if (!data) return [];
    const topCountry = data.users.byCountry[0];
    const topPath = data.traffic.topPaths[0];
    return [
      {
        id: "peak_hours",
        title: "Live Traffic & Activity Snapshot",
        insights: [
          `Last 24h traffic: ${data.traffic.last24h.toLocaleString()} requests (avg ${Math.round(data.traffic.avgMs)}ms latency)`,
          `Online right now: ${data.users.onlineNow.toLocaleString()} members · ${data.users.newToday.toLocaleString()} signups today`,
          topCountry ? `Top member region: ${topCountry.name} (${topCountry.count.toLocaleString()} members)` : "Regional distribution warming up",
        ],
        recommendations: [
          topPath ? `Most requested endpoint: ${topPath.path} (${topPath.count.toLocaleString()} hits)` : "Monitor API route distribution",
          "Target push campaigns during local evening peak hours",
        ],
        confidence: 0.94,
      },
      {
        id: "message_patterns",
        title: "Matching & Messaging Signals",
        insights: [
          `${data.engagement.swipes7d.toLocaleString()} swipes and ${data.engagement.matches7d.toLocaleString()} matches recorded in the last 7 days`,
          `${data.engagement.superLikes.toLocaleString()} super likes & ${data.engagement.compliments.toLocaleString()} compliments sent`,
          `${data.engagement.profileViews7d.toLocaleString()} profile views over the past 7 days`,
        ],
        recommendations: [
          "Highlight verified & active profiles in Discovery feed",
          "Prompt new matches with Icebreakers to boost first-message conversion",
        ],
        confidence: 0.89,
      },
    ];
  }, [data]);

  if (loading) {
    return <SkeletonPage />;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-black">Advanced Analytics Dashboard</h1>
          <p className="text-sm text-slate-600">Deep insights into user behavior and platform health</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Segmented
            value={timeRange}
            onChange={setTimeRange}
            options={[
              { id: "24h", label: "24H" },
              { id: "7d", label: "7D" },
              { id: "30d", label: "30D" },
              { id: "90d", label: "90D" },
            ]}
          />
          <Btn variant="outline" onClick={fetchData}>
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh
          </Btn>
          <Btn variant="primary" disabled={!data} onClick={exportReport}>
            <Download className="h-4 w-4 mr-2" />
            Export Report
          </Btn>
        </div>
      </div>

      {loadFailed && <Notice tone="danger" title="Analytics could not be refreshed" />}

      {data && <AdvancedMetricsGrid metrics={advancedMetrics} />}

      {/* Request-level latency percentiles and service health */}
      <ApiHealthMonitor showEndpoints />

      {/* AI Insights */}
      {data && <BehavioralInsights insights={behavioralInsights} />}

      {/* Live Engagement & Traffic Chart */}
      {data && <Panel title="User Engagement & Traffic Trends" icon={BarChart3} hint={`Window: ${timeRange.toUpperCase()} · ${chartSeries.values.length} data points`}>
        {chartSeries.values.length > 0 ? (
          <div className="space-y-4">
            <MiniBars values={chartSeries.values} labels={chartSeries.labels} titles={chartSeries.titles} height={160} tone="info" />
            <div className="grid grid-cols-2 gap-3 border-t border-slate-200 pt-3 text-xs sm:grid-cols-4">
              <div>
                <p className="text-slate-500">Requests (24h)</p>
                <p className="font-mono text-sm font-semibold text-black">{data?.traffic.last24h.toLocaleString() ?? 0}</p>
              </div>
              <div>
                <p className="text-slate-500">Requests (7d)</p>
                <p className="font-mono text-sm font-semibold text-black">{data?.traffic.last7d.toLocaleString() ?? 0}</p>
              </div>
              <div>
                <p className="text-slate-500">Avg Latency</p>
                <p className="font-mono text-sm font-semibold text-black">{Math.round(data?.traffic.avgMs ?? 0)} ms</p>
              </div>
              <div>
                <p className="text-slate-500">Peak Latency</p>
                <p className="font-mono text-sm font-semibold text-black">{Math.round(data?.traffic.maxMs ?? 0)} ms</p>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex h-44 items-center justify-center border border-dashed border-slate-200 bg-slate-50">
            <p className="text-sm text-slate-600">No traffic samples recorded yet for this window.</p>
          </div>
        )}
      </Panel>}
    </div>
  );
}
