"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  
  AlertCircle,
  X as XIcon,
  CheckCircle,
  Lightbulb,
  Rocket,
  TrendingUp,
  Activity as ActivityIcon,
  Gauge,
  Bug,
  Cpu,
  Timer,
  RefreshCw as RefreshCwIcon,
} from "lucide-react";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import {
  Badge,
  Btn,
  Chip,
  Panel,
  StatTile,
  SkeletonPage,
} from "@/components/admin/ui";

// Performance Optimizer Service - NEW MODULE
// Automated system monitoring and optimization recommendations

interface SystemMetric {
  name: string;
  current: number;
  target: number;
  unit: string;
  health: "good" | "warning" | "critical";
  recommendation: string;
}

interface OptimizationSuggestion {
  id: string;
  category: string;
  title: string;
  description: string;
  impact: "high" | "medium" | "low";
  effort: "easy" | "medium" | "hard";
  implemented: boolean;
  createdAt: string;
}

interface ResourceUsage {
  cpu: number;
  memory: number;
  disk: number;
  network: number;
  timestamp: string;
}

interface PerformanceAnalytics {
  systemMetrics: SystemMetric[];
  suggestions: OptimizationSuggestion[];
  resourceUsage: ResourceUsage[];
  uptime: number;
  errors: number;
}

function ResourceUsageChart({ usage }: { usage: ResourceUsage[] }) {
  const maxVal = Math.max(...usage.map(u => Math.max(u.cpu, u.memory, u.disk, u.network)));
  
  return (
    <div className="h-48 bg-gray-50 rounded-lg p-4">
      <div className="h-full flex items-end justify-center gap-4">
        {usage.slice(-6).map((u, i) => (
          <div key={i} className="flex flex-col items-center gap-1">
            <div className="flex-1 w-8 bg-blue-200 rounded-t" style={{ height: `${(u.cpu / maxVal) * 100}%` }}></div>
            <div className="text-xs text-gray-500">{u.timestamp.slice(11, 16)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function PerformanceOptimizerPage() {
  const [data, setData] = useState<PerformanceAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshSignal] = useAdminRefreshSignal();
  const [activeTab, setActiveTab] = useState<"overview" | "metrics" | "suggestions">("overview");

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // Simulated data for illustration
      const mockMetrics: SystemMetric[] = [
        {
          name: "CPU Usage",
          current: 45,
          target: 70,
          unit: "%",
          health: "warning",
          recommendation: "Consider scaling horizontally or optimizing CPU-intensive queries",
        },
        {
          name: "Memory Usage",
          current: 68,
          target: 80,
          unit: "%",
          health: "good",
          recommendation: "Monitor for memory leaks, currently healthy",
        },
        {
          name: "Disk I/O",
          current: 234,
          target: 500,
          unit: "MB/s",
          health: "good",
          recommendation: "Current I/O performance is adequate",
        },
        {
          name: "Response Time",
          current: 185,
          target: 200,
          unit: "ms",
          health: "good",
          recommendation: "API response times are within acceptable limits",
        },
        {
          name: "Error Rate",
          current: 2.3,
          target: 1.0,
          unit: "%",
          health: "warning",
          recommendation: "Investigate and reduce error rate below 1%",
        },
        {
          name: "Cache Hit Rate",
          current: 84,
          target: 90,
          unit: "%",
          health: "warning",
          recommendation: "Increase cache size or optimize caching strategy",
        },
      ];

      const mockSuggestions: OptimizationSuggestion[] = [
        {
          id: "opt_001",
          category: "Database",
          title: "Add Database Indexes",
          description: "Add indexes on frequently queried columns in messages and matches tables for faster lookups",
          impact: "high",
          effort: "medium",
          implemented: false,
          createdAt: "2024-03-15",
        },
        {
          id: "opt_002",
          category: "Caching",
          title: "Expand Redis Memory",
          description: "Increase Redis instance memory to reduce cache miss rate from 16% to under 10%",
          impact: "medium",
          effort: "easy",
          implemented: true,
          createdAt: "2024-03-10",
        },
        {
          id: "opt_003",
          category: "API",
          title: "Implement Response Caching",
          description: "Add HTTP caching headers to static API responses to reduce compute load",
          impact: "medium",
          effort: "easy",
          implemented: false,
          createdAt: "2024-03-12",
        },
        {
          id: "opt_004",
          category: "Storage",
          title: "Enable Compression",
          description: "Enable gzip compression for API responses to reduce bandwidth usage by ~30%",
          impact: "low",
          effort: "easy",
          implemented: true,
          createdAt: "2024-03-08",
        },
      ];

      const mockUsage: ResourceUsage[] = Array.from({ length: 24 }, (_, i) => ({
        cpu: 30 + Math.random() * 40,
        memory: 50 + Math.random() * 30,
        disk: 10 + Math.random() * 20,
        network: 50 + Math.random() * 100,
        timestamp: new Date(Date.now() - (23 - i) * 3600000).toISOString(),
      }));

      setData({
        systemMetrics: mockMetrics,
        suggestions: mockSuggestions,
        resourceUsage: mockUsage,
        uptime: 99.87,
        errors: 234,
      });
    } catch (error) {
      console.error("Failed to fetch performance data:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData, refreshSignal]);

  const healthStats = useMemo(() => {
    if (!data) return { good: 0, warning: 0, critical: 0 };
    const healthCount = { good: 0, warning: 0, critical: 0 } as Record<string, number>;
    data.systemMetrics.forEach(m => {
      healthCount[m.health] = (healthCount[m.health] || 0) + 1;
    });
    return healthCount;
  }, [data]);

  if (loading) {
    return <SkeletonPage />;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center">
            <ActivityIcon className="h-6 w-6 mr-2 text-green-500" />
            Performance Optimizer
          </h1>
          <p className="text-gray-500">Automated monitoring and optimization recommendations</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-gray-200">
        <nav className="-mb-px flex gap-4">
          <button
            onClick={() => setActiveTab("overview")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "overview"
                ? "border-green-500 text-green-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <Gauge className="h-4 w-4 mr-2 inline" />
            Overview
          </button>
          <button
            onClick={() => setActiveTab("metrics")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "metrics"
                ? "border-green-500 text-green-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <Cpu className="h-4 w-4 mr-2 inline" />
            Metrics
          </button>
          <button
            onClick={() => setActiveTab("suggestions")}
            className={`py-2 px-4 text-sm font-medium border-b-2 ${
              activeTab === "suggestions"
                ? "border-green-500 text-green-600"
                : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
            }`}
          >
            <Lightbulb className="h-4 w-4 mr-2 inline" />
            Suggestions
          </button>
        </nav>
      </div>

      {/* Content */}
      {activeTab === "overview" && data && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <StatTile
              title="Uptime"
              value={`${data.uptime}%`}
              icon={Timer}
            />
            <StatTile
              title="Active Alerts"
              value={healthStats.warning + healthStats.critical}
              icon={AlertCircle}
            />
            <StatTile
              title="Pending Optimizations"
              value={data.suggestions.filter(s => !s.implemented).length}
              icon={RefreshCwIcon}
            />
            <StatTile
              title="Total Errors"
              value={data.errors.toString()}
              icon={Bug}
            />
          </div>

          <Panel className="p-4">
            <h3 className="text-lg font-semibold mb-4">System Health Overview</h3>
            <div className="grid md:grid-cols-3 gap-4">
              <div className="text-center p-4 bg-green-50 rounded-lg">
                <CheckCircle className="h-8 w-8 text-green-500 mx-auto mb-2" />
                <p className="text-2xl font-bold text-green-600">{healthStats.good}</p>
                <p className="text-xs text-gray-500">Healthy</p>
              </div>
              <div className="text-center p-4 bg-yellow-50 rounded-lg">
                <AlertCircle className="h-8 w-8 text-yellow-500 mx-auto mb-2" />
                <p className="text-2xl font-bold text-yellow-600">{healthStats.warning}</p>
                <p className="text-xs text-gray-500">Warning</p>
              </div>
              <div className="text-center p-4 bg-red-50 rounded-lg">
                <XIcon className="h-8 w-8 text-red-500 mx-auto mb-2" />
                <p className="text-2xl font-bold text-red-600">{healthStats.critical}</p>
                <p className="text-xs text-gray-500">Critical</p>
              </div>
            </div>
          </Panel>

          <Panel className="p-4">
            <h3 className="text-lg font-semibold mb-4">Resource Usage (24h)</h3>
            <ResourceUsageChart usage={data.resourceUsage} />
          </Panel>
        </div>
      )}

      {activeTab === "metrics" && data && (
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">System Metrics</h3>
          <div className="grid gap-4">
            {data.systemMetrics.map((metric) => (
              <Panel key={metric.name} className="p-4">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="font-medium text-gray-900">{metric.name}</h3>
                    <p className="text-sm text-gray-500">{metric.recommendation}</p>
                  </div>
                  <Chip 
                    label={metric.health} 
                    variant={metric.health === "good" ? "success" : metric.health === "warning" ? "warning" : "error"}
                  />
                </div>
                <div className="flex items-center gap-4 text-sm">
                  <span className="text-gray-600">
                    Current: <span className="font-medium">{metric.current}{metric.unit}</span>
                  </span>
                  <span className="text-gray-600">
                    Target: <span className="font-medium">{metric.target}{metric.unit}</span>
                  </span>
                  <div className="flex-1 h-2 bg-gray-200 rounded">
                    <div 
                      className={`h-full rounded ${
                        metric.health === "good" ? "bg-green-400" : metric.health === "warning" ? "bg-yellow-400" : "bg-red-400"
                      }`}
                      style={{ width: `${(metric.current / Math.max(metric.target, metric.current)) * 100}%` }}
                    ></div>
                  </div>
                </div>
              </Panel>
            ))}
          </div>
        </div>
      )}

      {activeTab === "suggestions" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold">Optimization Suggestions</h3>
            <Btn>Add Suggestion</Btn>
          </div>
          
          <div className="space-y-3">
            {data.suggestions.map((suggestion) => (
              <Panel key={suggestion.id} className="p-4">
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-2">
                      <Badge icon={suggestion.impact === "high" ? Rocket : suggestion.impact === "medium" ? TrendingUp : ActivityIcon} />
                      <Chip label={suggestion.category} size="sm" />
                      <Chip 
                        label={suggestion.impact} 
                        size="sm"
                        variant={suggestion.impact === "high" ? "danger" : suggestion.impact === "medium" ? "warning" : "success"}
                      />
                      <Chip 
                        label={suggestion.effort} 
                        size="sm"
                        variant={suggestion.effort === "easy" ? "success" : suggestion.effort === "medium" ? "warning" : "danger"}
                      />
                    </div>
                    <h3 className="font-medium mb-1">{suggestion.title}</h3>
                    <p className="text-sm text-gray-600 mb-2">{suggestion.description}</p>
                    <p className="text-xs text-gray-400">Created: {suggestion.createdAt}</p>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={suggestion.implemented}
                      onChange={() => {
                        setData(prev => prev && {
                          ...prev,
                          suggestions: prev.suggestions.map(s => 
                            s.id === suggestion.id ? { ...s, implemented: !s.implemented } : s
                          )
                        });
                      }}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-blue-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:.content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:h-5 after:w-5 after:rounded-full after:transition-all peer-checked:bg-blue-600"></div>
                  </label>
                </div>
              </Panel>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
