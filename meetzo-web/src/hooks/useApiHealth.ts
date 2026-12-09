import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/database";

interface ApiHealthMetrics {
  hasSamples: boolean;
  status: "unknown" | "healthy" | "degraded" | "critical";
  totalRequests: number;
  errorCount: number;
  errorRate: number;
  serverErrorCount: number;
  serverErrorRate: number;
  uptimePercent: number | null;
  avgResponseTime: number;
  latencySamples: number;
  p95ResponseTime: number;
  p99ResponseTime: number;
  endpoints: string[];
  methods: string[];
  statusCodes: number[];
  endpointStats: Array<{ endpoint: string; avgTime: number }>;
  generatedAt: string;
}

const fetchApiHealth = async (endpoint?: string): Promise<ApiHealthMetrics> => {
  const params = endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : "";
  const response = await apiFetch(`/api/health/analytics${params}`);
  if (!response.ok) throw new Error("Failed to fetch API health");
  return response.json();
};

export function useApiHealth(endpoint?: string) {
  return useQuery({
    queryKey: ["api-health", endpoint],
    queryFn: () => fetchApiHealth(endpoint),
    staleTime: 30 * 1000, // 30 seconds
    refetchInterval: 60 * 1000, // Refresh every minute
  });
}

export interface EndpointPerformance {
  totalRequests: number;
  errorRate: number;
  avgResponseTime: number;
  slowestEndpoint: { endpoint: string; avgTime: number } | null;
  fastestEndpoint: { endpoint: string; avgTime: number } | null;
}

export function useEndpointPerformance() {
  return useQuery({
    queryKey: ["endpoint-performance"],
    queryFn: async (): Promise<EndpointPerformance> => {
      const health = await fetchApiHealth();
      return {
        totalRequests: health.totalRequests,
        errorRate: health.errorRate,
        avgResponseTime: health.avgResponseTime,
        slowestEndpoint: health.endpointStats[0] ? { endpoint: health.endpointStats[0].endpoint, avgTime: health.endpointStats[0].avgTime } : null,
        fastestEndpoint: health.endpointStats.length
          ? { endpoint: [...health.endpointStats].sort((a, b) => a.avgTime - b.avgTime)[0].endpoint, avgTime: [...health.endpointStats].sort((a, b) => a.avgTime - b.avgTime)[0].avgTime }
          : null,
      };
    },
    staleTime: 60 * 1000, // 1 minute
  });
}

export function getStatusColor(statusCode: number): string {
  if (statusCode >= 500) return "text-red-600";
  if (statusCode >= 400) return "text-yellow-600";
  if (statusCode >= 300) return "text-blue-600";
  return "text-green-600";
}

export function getStatusLabel(statusCode: number): string {
  if (statusCode >= 500) return "Server Error";
  if (statusCode >= 400) return "Client Error";
  if (statusCode >= 300) return "Redirection";
  if (statusCode >= 200) return "Success";
  return "Unknown";
}

export function formatResponseTime(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

export function getResponseTimeColor(time: number): string {
  if (time > 1000) return "text-red-600";
  if (time > 500) return "text-yellow-600";
  return "text-green-600";
}

export interface HealthSummary {
  hasSamples: boolean;
  uptime: number;
  responsesInLastHour: number;
  errorsInLastHour: number;
  slowestEndpoint: string;
  fastestEndpoint: string;
  avgResponseTime: number;
}

export function useHealthSummary() {
  const { data: health } = useApiHealth();
  
  return useQuery({
    queryKey: ["health-summary"],
    queryFn: async (): Promise<HealthSummary> => {
      if (!health) return {
        hasSamples: false,
        uptime: 0,
        responsesInLastHour: 0,
        errorsInLastHour: 0,
        slowestEndpoint: "",
        fastestEndpoint: "",
        avgResponseTime: 0,
      };
      
      const slowest = health.endpointStats[0]?.endpoint || "";
      const fastest = [...health.endpointStats].sort((a, b) => a.avgTime - b.avgTime)[0]?.endpoint || "";
      
      return {
        hasSamples: health.hasSamples,
        uptime: health.hasSamples ? Math.max(0, Math.min(100, Number((health.uptimePercent ?? 0).toFixed(2)))) : 0,
        responsesInLastHour: health.totalRequests,
        errorsInLastHour: health.errorCount,
        slowestEndpoint: slowest,
        fastestEndpoint: fastest,
        avgResponseTime: health.avgResponseTime,
      };
    },
    enabled: !!health,
    staleTime: 60 * 1000,
  });
}
