// Meetzo Web - Advanced Admin Dashboard Ecosystem
// Enhanced analytics, system health monitoring, and operational insights


export interface SystemHealth {
  status: "healthy" | "degraded" | "critical";
  uptime: number;
  memory: {
    used: number;
    total: number;
    percentage: number;
  };
  cpu: {
    load: number;
    percentage: number;
  };
  disk: {
    used: number;
    total: number;
    percentage: number;
  };
  apiLatency: {
    p50: number;
    p95: number;
    p99: number;
  };
  lastChecked: string;
}

export interface DatabaseMetrics {
  tables: number;
  rows: {
    profiles: number;
    messages: number;
    matches: number;
    swipes: number;
    calls: number;
  };
  size: {
    bytes: number;
    human: string;
  };
  indexes: number;
  queriesPerSecond: number;
  avgQueryTime: number;
  cacheHitRate: number;
  lastVacuum: string | null;
}

export interface CacheMetrics {
  hitRate: number;
  missRate: number;
  memoryUsed: number;
  keys: number;
  evictions: number;
  ttlAvg: number;
}

export interface FeatureUsage {
  feature: string;
  dailyActive: number;
  weeklyActive: number;
  monthlyActive: number;
  totalUsers: number;
  adoptionRate: number;
  lastUpdated: string;
}

export interface PerformanceMetrics {
  endpoints: Array<{
    path: string;
    method: string;
    avgLatencyMs: number;
    p95Latency: number;
    errorRate: number;
    requestCount: number;
    throughput: number;
  }>;
  errors: Array<{
    type: string;
    count: number;
    rate: number;
    lastOccurrence: string;
  }>;
  slowestEndpoints: Array<{
    path: string;
    avgLatency: number;
  }>;
}

export interface DeploymentInfo {
  version: string;
  environment: "production" | "staging" | "development";
  deployedAt: string;
  deploymentId: string;
  branch: string;
  commit: string;
  durationSeconds: number;
  status: "success" | "failed" | "rollback";
}

export interface ResourceLimit {
  resource: string;
  limit: number;
  used: number;
  remaining: number;
  resetAt: string;
}

export interface Alert {
  id: string;
  type: "performance" | "error" | "capacity" | "security" | "data_quality";
  severity: "info" | "warning" | "critical";
  title: string;
  message: string;
  triggeredAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  details?: Record<string, unknown>;
}

export interface SystemAlert {
  id: string;
  category: string;
  severity: "low" | "medium" | "high" | "critical";
  title: string;
  description: string;
  triggeredAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  affectedObjects: string[];
  suggestedActions: string[];
}
