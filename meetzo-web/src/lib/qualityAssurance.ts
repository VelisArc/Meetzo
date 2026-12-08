// Meetzo Web - Advanced Quality Assurance & Testing Ecosystem
// Automated testing, quality metrics, error tracking, and performance monitoring


export type TestStatus = "not_run" | "running" | "passed" | "failed" | "skipped";
export type ErrorSeverity = "low" | "medium" | "high" | "critical";
export type PerformanceTier = "pass" | "warning" | "fail";

export interface TestResult {
  id: string;
  name: string;
  suite: string;
  status: TestStatus;
  durationMs: number;
  message?: string;
  error?: string;
  timestamp: string;
  environment: string;
  browser: string;
  platform: string;
}

export interface TestSuite {
  id: string;
  name: string;
  description: string;
  status: TestStatus;
  totalTests: number;
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  lastRun: string;
  lastUpdated: string;
}

export interface ErrorRecord {
  id: string;
  error: string;
  message: string;
  stack?: string;
  component: string | null;
  url: string;
  userAgent: string;
  timestamp: string;
  userId?: string;
  severity: ErrorSeverity;
  frequency: number;
  resolved: boolean;
  resolvedAt: string | null;
  notes?: string;
  deviceInfo?: DeviceInfo;
}

export interface DeviceInfo {
  platform: string;
  userAgent: string;
  viewport?: {
    width: number;
    height: number;
  };
  devicePixelRatio: number;
  touchSupport: boolean;
}

export interface PerformanceMetric {
  id: string;
  name: string;
  value: number;
  unit: "ms" | "kb" | "bytes" | "count" | "percent";
  threshold: number;
  rating: PerformanceTier;
  timestamp: string;
  url?: string;
  userAgent?: string;
}

export interface LighthouseScore {
  performance: number;  // 0-100
  accessibility: number;
  "best-practices": number;
  seo: number;
  pwa: number;
  overall: number;
  testedAt: string;
  url: string;
}

export interface CodeQualityMetric {
  id: string;
  metric: "maintainability" | "complexity" | "duplication" | "coverage" | "technical_debt";
  value: number;
  threshold: number;
  rating: PerformanceTier;
  lastUpdated: string;
  filesAffected: number;
}

export interface UserExperienceMetric {
  id: string;
  metric: "core_web_vitals" | "cls" | "fid" | "fcp" | "lcp" | "tti";
  value: number;
  unit: "seconds" | "ms" | "score";
  rating: PerformanceTier;
  comparedToBaseline: number; // percentage change
  timestamp: string;
}

export interface AuditResult {
  id: string;
  type: "accessibility" | "seo" | "security" | "performance" | "custom";
  passed: number;
  warnings: number;
  failures: number;
  total: number;
  score: number;
  items: Array<{
    id: string;
    description: string;
    help?: string;
    helpUrl?: string;
    severity: "info" | "minor" | "moderate" | "serious" | "critical";
    nodes?: Array<{
      target?: string[];
      source?: string[];
    }>;
  }>;
  createdAt: string;
  completedAt: string;
}

export interface MockResponse {
  url: string;
  method: string;
  status: number;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  delayMs: number;
  iterations: number;
}

export interface TestEnvironment {
  id: string;
  name: string;
  url: string;
  status: "available" | "unavailable" | "maintenance";
  capabilities: string[];
  region: string;
  lastHealthCheck: string;
}
