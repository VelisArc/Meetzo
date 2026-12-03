import { useQuery } from "@tanstack/react-query";
import { getApiUrl } from "@/lib/api";

interface ApiHealthMetrics {
  totalRequests: number;
  errorCount: number;
  errorRate: number;
  avgResponseTime: number;
  endpoints: string[];
  methods: string[];
  statusCodes: number[];
  generatedAt: string;
}

const fetchApiHealth = async (endpoint?: string): Promise<ApiHealthMetrics> => {
  const url = new URL(getApiUrl("/api/health/analytics"));
  if (endpoint) url.searchParams.set("endpoint", endpoint);
  
  const response = await fetch(url, { credentials: "include" });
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
        slowestEndpoint: null,
        fastestEndpoint: null,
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
        uptime: 100,
        responsesInLastHour: 0,
        errorsInLastHour: 0,
        slowestEndpoint: "",
        fastestEndpoint: "",
        avgResponseTime: 0,
      };
      
      // Fetch individual endpoint performance
      const endpoints = health.endpoints || [];
      let slowest = "";
      let fastest = "";
      let maxTime = 0;
      let minTime = Infinity;
      
      for (const endpoint of endpoints) {
        const endpointHealth = await fetchApiHealth(endpoint);
        if (!endpointHealth) continue;
        
        const avgTime = endpointHealth.avgResponseTime;
        if (avgTime > maxTime) {
          maxTime = avgTime;
          slowest = endpoint;
        }
        if (avgTime < minTime) {
          minTime = avgTime;
          fastest = endpoint;
        }
      }
      
      return {
        uptime: health.errorRate < 1 ? 100 - health.errorRate : 100,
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