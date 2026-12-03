import { useQuery } from "@tanstack/react-query";
import { getApiUrl, getApi } from "@/lib/api";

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
  
  const response = await fetch(url.toString(), getApi());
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

export interface ApiHealthSummary {
  uptime: number;
  responsesInLastHour: number;
  errorsInLastHour: number;
  slowestEndpoint: string;
  fastestEndpoint: string;
  avgResponseTime: number;
}

export function useApiHealthSummary() {
  const { data: health } = useApiHealth();
  
  return useQuery({
    queryKey: ["api-health-summary"],
    queryFn: async (): Promise<ApiHealthSummary> => {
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

export function getStatusColor(statusCode: number): string {
  if (statusCode >= 500) return "text-red-600";
  if (statusCode >= 400) return "text-yellow-600";
  if (statusCode >= 300) return "text-blue-600";
  return "text-green-600";
}

export function formatResponseTime(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}