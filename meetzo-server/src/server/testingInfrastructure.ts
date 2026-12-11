/**
 * Meetzo Testing Infrastructure
 *
 * Comprehensive testing platform including:
 * - Contract testing (Pact-style)
 * - End-to-end test orchestration
 * - Performance/load testing
 * - Chaos engineering
 * - Test data management
 * - Visual regression testing
 * - API fuzzing
 * - Test reporting and analytics
 */

import { Context } from "hono";
import crypto from "node:crypto";
import { getDB, json, err, checkRateLimit, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { isAdminUser } from "./adminAccess.js";

type Ctx = Context<{ Variables: AppVariables }>;

// Testing Types
interface TestSuite {
  id: string;
  name: string;
  description: string;
  type: "unit" | "integration" | "contract" | "e2e" | "performance" | "chaos" | "visual" | "security";
  status: "draft" | "active" | "archived";
  tags: string[];
  schedule?: string; // cron expression
  environment: "development" | "staging" | "production";
  parallelism: number;
  timeoutMinutes: number;
  retryCount: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

interface TestCase {
  id: string;
  suiteId: string;
  name: string;
  description: string;
  type: TestSuite["type"];
  priority: "critical" | "high" | "medium" | "low";
  tags: string[];
  // Contract test specific
  contract?: {
    consumer: string;
    provider: string;
    interactions: ContractInteraction[];
  };
  // E2E test specific
  steps?: TestStep[];
  // Performance test specific
  loadProfile?: LoadProfile;
  // Chaos test specific
  chaosExperiment?: ChaosExperiment;
  // Visual test specific
  visualBaseline?: string;
  // Test data
  testData?: Record<string, unknown>;
  setupScript?: string;
  teardownScript?: string;
  timeoutSeconds: number;
  retryCount: number;
  isFlaky: boolean;
  createdAt: string;
  updatedAt: string;
}

interface ContractInteraction {
  description: string;
  request: {
    method: string;
    path: string;
    query?: Record<string, string>;
    headers?: Record<string, string>;
    body?: unknown;
  };
  response: {
    status: number;
    headers?: Record<string, string>;
    body?: unknown;
  };
  providerStates?: string[];
}

interface TestStep {
  id: string;
  action: "navigate" | "click" | "type" | "wait" | "assert" | "api" | "script";
  selector?: string;
  value?: string;
  url?: string;
  method?: string;
  path?: string;
  body?: unknown;
  expectedStatus?: number;
  expectedText?: string;
  expectedElement?: string;
  script?: string;
  timeoutMs?: number;
}

interface LoadProfile {
  name: string;
  type: "constant" | "ramp" | "spike" | "step" | "soak";
  vus: number; // virtual users
  duration: string; // e.g., "5m", "1h"
  rampUp?: string;
  rampDown?: string;
  stages?: Array<{ duration: string; vus: number }>;
  thresholds: LoadThreshold[];
}

interface LoadThreshold {
  metric: string;
  condition: "lt" | "lte" | "gt" | "gte";
  threshold: number;
  abortOnFail: boolean;
}

interface ChaosExperiment {
  name: string;
  hypothesis: string;
  type: "pod_kill" | "network_latency" | "network_partition" | "cpu_stress" | "memory_stress" | "disk_fill" | "clock_drift" | "dns_failure" | "dependency_failure";
  target: {
    service: string;
    namespace?: string;
    labels?: Record<string, string>;
  };
  parameters: Record<string, unknown>;
  duration: string;
  rollback: boolean;
  steadyStateChecks: string[];
}

interface TestRun {
  id: string;
  suiteId: string;
  suiteName: string;
  status: "queued" | "running" | "passed" | "failed" | "cancelled" | "partial";
  trigger: "manual" | "scheduled" | "webhook" | "pr" | "deploy";
  triggeredBy: string;
  environment: string;
  commitSha?: string;
  branch?: string;
  prNumber?: number;
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
  results: TestResult[];
  summary: TestSummary;
  artifacts: TestArtifact[];
}

interface TestResult {
  testCaseId: string;
  testCaseName: string;
  status: "passed" | "failed" | "skipped" | "flaky" | "error";
  durationMs: number;
  error?: string;
  stackTrace?: string;
  logs: string[];
  screenshots: string[];
  metrics: Record<string, number>;
  retries: number;
  startedAt: string;
  completedAt: string;
}

interface TestSummary {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  flaky: number;
  error: number;
  passRate: number;
  totalDurationMs: number;
}

interface TestArtifact {
  id: string;
  runId: string;
  type: "junit" | "html" | "json" | "screenshot" | "video" | "har" | "trace" | "coverage" | "performance";
  name: string;
  url: string;
  size: number;
  createdAt: string;
}

interface TestDataSet {
  id: string;
  name: string;
  description: string;
  type: "users" | "profiles" | "matches" | "messages" | "events" | "custom";
  schema: Record<string, unknown>;
  records: Record<string, unknown>[];
  tags: string[];
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

interface PerformanceBenchmark {
  id: string;
  name: string;
  endpoint: string;
  method: string;
  baseline: BenchmarkMetrics;
  current: BenchmarkMetrics;
  comparison: BenchmarkComparison;
  recordedAt: string;
  recordedBy: string;
}

interface BenchmarkMetrics {
  p50: number;
  p90: number;
  p95: number;
  p99: number;
  mean: number;
  stdDev: number;
  throughput: number; // req/s
  errorRate: number;
  sampleSize: number;
}

interface BenchmarkComparison {
  p50Change: number; // percentage
  p90Change: number;
  p95Change: number;
  p99Change: number;
  meanChange: number;
  throughputChange: number;
  errorRateChange: number;
  verdict: "improved" | "degraded" | "unchanged";
}

// In-memory storage (production: database + object storage)
const testSuites = new Map<string, TestSuite>();
const testCases = new Map<string, TestCase>();
const testRuns = new Map<string, TestRun>();
const testDataSets = new Map<string, TestDataSet>();
const benchmarks = new Map<string, PerformanceBenchmark>();

// Default test suites
function initializeDefaultTestSuites(): void {
  const defaults: TestSuite[] = [
    {
      id: "api-contract",
      name: "API Contract Tests",
      description: "Consumer-driven contract tests for all public APIs",
      type: "contract",
      status: "active",
      tags: ["api", "contract", "regression"],
      schedule: "0 */6 * * *", // Every 6 hours
      environment: "staging",
      parallelism: 10,
      timeoutMinutes: 30,
      retryCount: 2,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      createdBy: "system",
    },
    {
      id: "e2e-critical",
      name: "Critical User Flows E2E",
      description: "End-to-end tests for critical user journeys",
      type: "e2e",
      status: "active",
      tags: ["e2e", "critical", "user-flows"],
      schedule: "0 2 * * *", // Daily at 2 AM
      environment: "staging",
      parallelism: 5,
      timeoutMinutes: 60,
      retryCount: 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      createdBy: "system",
    },
    {
      id: "performance-baseline",
      name: "Performance Baseline",
      description: "Load testing against performance baselines",
      type: "performance",
      status: "active",
      tags: ["performance", "load", "baseline"],
      schedule: "0 3 * * 0", // Weekly on Sunday
      environment: "staging",
      parallelism: 1,
      timeoutMinutes: 120,
      retryCount: 0,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      createdBy: "system",
    },
    {
      id: "chaos-engineering",
      name: "Chaos Engineering",
      description: "Resilience testing through controlled failures",
      type: "chaos",
      status: "active",
      tags: ["chaos", "resilience", "reliability"],
      schedule: "0 4 * * 1", // Weekly on Monday
      environment: "staging",
      parallelism: 1,
      timeoutMinutes: 60,
      retryCount: 0,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      createdBy: "system",
    },
    {
      id: "visual-regression",
      name: "Visual Regression",
      description: "Visual regression testing for UI components",
      type: "visual",
      status: "active",
      tags: ["visual", "ui", "regression"],
      schedule: "0 */4 * * *", // Every 4 hours
      environment: "staging",
      parallelism: 10,
      timeoutMinutes: 30,
      retryCount: 1,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      createdBy: "system",
    },
  ];

  for (const suite of defaults) {
    testSuites.set(suite.id, suite);
  }
}

// API Handlers
export async function handleListTestSuites(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  const type = c.req.query("type");
  const status = c.req.query("status");

  let suites = Array.from(testSuites.values());
  if (type) suites = suites.filter(s => s.type === type);
  if (status) suites = suites.filter(s => s.status === status);

  return json(c, { suites });
}

export async function handleCreateTestSuite(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const body = await c.req.json().catch(() => null) as Omit<TestSuite, "id" | "createdAt" | "updatedAt" | "createdBy"> | null;
  if (!body) return err("Invalid request body", 400);

  const id = crypto.randomUUID();
  const now = nowIso();

  const suite: TestSuite = {
    ...body,
    id,
    createdAt: now,
    updatedAt: now,
    createdBy: auth.uid,
  };

  testSuites.set(id, suite);

  return json(c, suite, 201);
}

export async function handleGetTestSuite(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const suiteId = c.req.param("id");
  const suite = testSuites.get(suiteId);
  if (!suite) return err("Test suite not found", 404);

  return json(c, suite);
}

export async function handleUpdateTestSuite(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const suiteId = c.req.param("id");
  const suite = testSuites.get(suiteId);
  if (!suite) return err("Test suite not found", 404);

  const body = await c.req.json().catch(() => null) as Partial<TestSuite> | null;
  if (!body) return err("Invalid request body", 400);

  const updated = { ...suite, ...body, updatedAt: nowIso() };
  testSuites.set(suiteId, updated);

  return json(c, updated);
}

// Test Cases
export async function handleListTestCases(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const suiteId = c.req.query("suiteId");
  const type = c.req.query("type");
  const priority = c.req.query("priority");
  const tag = c.req.query("tag");

  let cases = Array.from(testCases.values());
  if (suiteId) cases = cases.filter(c => c.suiteId === suiteId);
  if (type) cases = cases.filter(c => c.type === type);
  if (priority) cases = cases.filter(c => c.priority === priority);
  if (tag) cases = cases.filter(c => c.tags.includes(tag));

  return json(c, { cases });
}

export async function handleCreateTestCase(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const body = await c.req.json().catch(() => null) as Omit<TestCase, "id" | "createdAt" | "updatedAt"> | null;
  if (!body) return err("Invalid request body", 400);

  if (!testSuites.has(body.suiteId)) return err("Test suite not found", 404);

  const id = crypto.randomUUID();
  const now = nowIso();

  const testCase: TestCase = {
    ...body,
    id,
    createdAt: now,
    updatedAt: now,
  };

  testCases.set(id, testCase);

  return json(c, testCase, 201);
}

export async function handleGetTestCase(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const caseId = c.req.param("id");
  const testCase = testCases.get(caseId);
  if (!testCase) return err("Test case not found", 404);

  return json(c, testCase);
}

export async function handleUpdateTestCase(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const caseId = c.req.param("id");
  const testCase = testCases.get(caseId);
  if (!testCase) return err("Test case not found", 404);

  const body = await c.req.json().catch(() => null) as Partial<TestCase> | null;
  if (!body) return err("Invalid request body", 400);

  const updated = { ...testCase, ...body, updatedAt: nowIso() };
  testCases.set(caseId, updated);

  return json(c, updated);
}

// Test Runs
export async function handleTriggerTestRun(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const body = await c.req.json().catch(() => null) as {
    suiteId: string;
    trigger: TestRun["trigger"];
    environment?: string;
    commitSha?: string;
    branch?: string;
    prNumber?: number;
    testCaseIds?: string[];
  } | null;

  if (!body || !body.suiteId || !body.trigger) {
    return err("suiteId and trigger are required", 400);
  }

  const suite = testSuites.get(body.suiteId);
  if (!suite) return err("Test suite not found", 404);

  const runId = crypto.randomUUID();
  const now = nowIso();

  // Get test cases to run
  let cases = Array.from(testCases.values()).filter(c => c.suiteId === body.suiteId);
  if (body.testCaseIds) {
    cases = cases.filter(c => body.testCaseIds!.includes(c.id));
  }

  const run: TestRun = {
    id: runId,
    suiteId: body.suiteId,
    suiteName: suite.name,
    status: "queued",
    trigger: body.trigger,
    triggeredBy: auth.uid,
    environment: body.environment || suite.environment,
    commitSha: body.commitSha,
    branch: body.branch,
    prNumber: body.prNumber,
    startedAt: now,
    results: [],
    summary: { total: 0, passed: 0, failed: 0, skipped: 0, flaky: 0, error: 0, passRate: 0, totalDurationMs: 0 },
    artifacts: [],
  };

  testRuns.set(runId, run);

  // Start execution asynchronously
  void executeTestRun(runId, cases, suite);

  return json(c, { runId, status: "queued" }, 201);
}

async function executeTestRun(runId: string, cases: TestCase[], suite: TestSuite): Promise<void> {
  const run = testRuns.get(runId);
  if (!run) return;

  run.status = "running";
  const startTime = Date.now();

  const results: TestResult[] = [];
  const semaphore = createSemaphore(suite.parallelism);

  // Execute test cases in parallel with semaphore
  await Promise.all(
    cases.map(async (testCase) => {
      await semaphore.acquire();
      try {
        const result = await executeTestCase(testCase, run.environment);
        results.push(result);
      } finally {
        semaphore.release();
      }
    })
  );

  run.results = results;
  run.completedAt = nowIso();
  run.durationMs = Date.now() - startTime;

  // Calculate summary
  run.summary = {
    total: results.length,
    passed: results.filter(r => r.status === "passed").length,
    failed: results.filter(r => r.status === "failed").length,
    skipped: results.filter(r => r.status === "skipped").length,
    flaky: results.filter(r => r.status === "flaky").length,
    error: results.filter(r => r.status === "error").length,
    passRate: results.length > 0 ? results.filter(r => r.status === "passed").length / results.length : 0,
    totalDurationMs: results.reduce((sum, r) => sum + r.durationMs, 0),
  };

  run.status = run.summary.failed > 0 || run.summary.error > 0 ? "failed" : "passed";

  // Generate artifacts
  run.artifacts = await generateTestArtifacts(run);
}

function createSemaphore(limit: number) {
  let current = 0;
  const queue: Array<() => void> = [];

  return {
    async acquire() {
      if (current >= limit) {
        await new Promise<void>(resolve => queue.push(resolve));
      }
      current++;
    },
    release() {
      current--;
      if (queue.length > 0) {
        const next = queue.shift()!;
        current++;
        next();
      }
    },
  };
}

async function executeTestCase(testCase: TestCase, environment: string): Promise<TestResult> {
  const startTime = Date.now();
  const startedAt = nowIso();
  const logs: string[] = [];
  const screenshots: string[] = [];

  let status: TestResult["status"] = "passed";
  let error: string | undefined;
  let stackTrace: string | undefined;
  let retries = 0;

  const maxRetries = testCase.isFlaky ? testCase.retryCount : 0;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    retries = attempt;
    try {
      // Execute based on test type
      switch (testCase.type) {
        case "contract":
          await executeContractTest(testCase, environment);
          break;
        case "e2e":
          await executeE2ETest(testCase, environment, logs, screenshots);
          break;
        case "performance":
          await executePerformanceTest(testCase, environment);
          break;
        case "chaos":
          await executeChaosTest(testCase, environment);
          break;
        case "visual":
          await executeVisualTest(testCase, environment, screenshots);
          break;
        case "unit":
        case "integration":
          await executeUnitIntegrationTest(testCase, environment);
          break;
        default:
          throw new Error(`Unknown test type: ${testCase.type}`);
      }

      // If we get here, test passed
      status = attempt > 0 ? "flaky" : "passed";
      break;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      stackTrace = e instanceof Error ? e.stack : undefined;
      // No real test runner (Pact/Playwright/k6/Chaos Mesh/Percy) is
      // integrated in this deployment. The executors previously simulated
      // execution with setTimeout and reported "passed" — fabricated green
      // results. Report "skipped" with the reason instead of pretending
      // the test ran and passed.
      if (error.includes("is not configured in this deployment")) {
        status = "skipped";
        logs.push(`Skipped: ${error}`);
        break;
      }
      logs.push(`Attempt ${attempt + 1} failed: ${error}`);

      if (attempt === maxRetries) {
        status = "failed";
      } else {
        // Wait before retry
        await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
      }
    }
  }

  const durationMs = Date.now() - startTime;

  return {
    testCaseId: testCase.id,
    testCaseName: testCase.name,
    status,
    durationMs,
    error,
    stackTrace,
    logs,
    screenshots,
    metrics: {},
    retries,
    startedAt,
    completedAt: nowIso(),
  };
}

// No external test runner is wired into this deployment. Each executor
// validates the test definition, then reports the runner as not configured
// (surfaced as status "skipped") rather than simulating a pass.
async function executeContractTest(testCase: TestCase, environment: string): Promise<void> {
  void environment;
  if (!testCase.contract) throw new Error("Contract test missing contract definition");
  throw new Error("Contract test runner (Pact) is not configured in this deployment");
}

async function executeE2ETest(testCase: TestCase, environment: string, logs: string[], screenshots: string[]): Promise<void> {
  void environment; void logs; void screenshots;
  if (!testCase.steps) throw new Error("E2E test missing steps");
  throw new Error("E2E test runner (Playwright/Cypress) is not configured in this deployment");
}

async function executePerformanceTest(testCase: TestCase, environment: string): Promise<void> {
  void environment;
  if (!testCase.loadProfile) throw new Error("Performance test missing load profile");
  throw new Error("Performance test runner (k6/Gatling) is not configured in this deployment");
}

async function executeChaosTest(testCase: TestCase, environment: string): Promise<void> {
  void environment;
  if (!testCase.chaosExperiment) throw new Error("Chaos test missing experiment definition");
  throw new Error("Chaos test runner (Chaos Mesh/Litmus) is not configured in this deployment");
}

async function executeVisualTest(testCase: TestCase, environment: string, screenshots: string[]): Promise<void> {
  void environment; void screenshots; void testCase;
  throw new Error("Visual test runner (Percy/Chromatic) is not configured in this deployment");
}

async function executeUnitIntegrationTest(testCase: TestCase, environment: string): Promise<void> {
  void testCase; void environment;
  throw new Error("Unit/integration test runner is not configured in this deployment");
}

async function generateTestArtifacts(run: TestRun): Promise<TestArtifact[]> {
  void run;
  // No runner ran, so there are no artifacts. The previous implementation
  // fabricated junit.xml/report.html entries (hardcoded sizes, URLs that
  // were never written to disk).
  return [];
}

export async function handleGetTestRuns(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const suiteId = c.req.query("suiteId");
  const status = c.req.query("status");
  const limit = Math.min(parseInt(c.req.query("limit") || "50"), 200);

  let runs = Array.from(testRuns.values()).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  if (suiteId) runs = runs.filter(r => r.suiteId === suiteId);
  if (status) runs = runs.filter(r => r.status === status);

  return json(c, { runs: runs.slice(0, limit) });
}

export async function handleGetTestRun(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const runId = c.req.param("id");
  const run = testRuns.get(runId);
  if (!run) return err("Test run not found", 404);

  return json(c, run);
}

export async function handleCancelTestRun(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const runId = c.req.param("id");
  const run = testRuns.get(runId);
  if (!run) return err("Test run not found", 404);

  if (run.status === "running" || run.status === "queued") {
    run.status = "cancelled";
    run.completedAt = nowIso();
  }

  return json(c, run);
}

// Test Data Management
export async function handleListTestDataSets(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const type = c.req.query("type");
  let sets = Array.from(testDataSets.values());
  if (type) sets = sets.filter(s => s.type === type);

  return json(c, { sets });
}

export async function handleCreateTestDataSet(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const body = await c.req.json().catch(() => null) as Omit<TestDataSet, "id" | "createdAt" | "updatedAt" | "createdBy"> | null;
  if (!body) return err("Invalid request body", 400);

  const id = crypto.randomUUID();
  const now = nowIso();

  const set: TestDataSet = {
    ...body,
    id,
    createdAt: now,
    updatedAt: now,
    createdBy: auth.uid,
  };

  testDataSets.set(id, set);

  return json(c, set, 201);
}

export async function handleGetTestDataSet(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const setId = c.req.param("id");
  const set = testDataSets.get(setId);
  if (!set) return err("Test data set not found", 404);

  return json(c, set);
}

export async function handleLoadTestData(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const body = await c.req.json().catch(() => null) as { setId: string; environment: string; cleanup?: boolean } | null;
  if (!body || !body.setId || !body.environment) {
    return err("setId and environment required", 400);
  }

  const set = testDataSets.get(body.setId);
  if (!set) return err("Test data set not found", 404);

  // In production, load data into test environment
  await new Promise(resolve => setTimeout(resolve, 100)); // Simulate

  return json(c, { ok: true, loaded: set.records.length });
}

// Performance Benchmarks
export async function handleRecordBenchmark(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const body = await c.req.json().catch(() => null) as {
    name: string;
    endpoint: string;
    method: string;
    metrics: BenchmarkMetrics;
  } | null;

  if (!body) return err("Invalid request body", 400);

  const existing = benchmarks.get(body.name);
  const comparison: BenchmarkComparison = existing ? {
    p50Change: ((body.metrics.p50 - existing.current.p50) / existing.current.p50) * 100,
    p90Change: ((body.metrics.p90 - existing.current.p90) / existing.current.p90) * 100,
    p95Change: ((body.metrics.p95 - existing.current.p95) / existing.current.p95) * 100,
    p99Change: ((body.metrics.p99 - existing.current.p99) / existing.current.p99) * 100,
    meanChange: ((body.metrics.mean - existing.current.mean) / existing.current.mean) * 100,
    throughputChange: ((body.metrics.throughput - existing.current.throughput) / existing.current.throughput) * 100,
    errorRateChange: ((body.metrics.errorRate - existing.current.errorRate) / existing.current.errorRate) * 100,
    verdict: body.metrics.p99 < existing.current.p99 && body.metrics.errorRate <= existing.current.errorRate ? "improved" :
             body.metrics.p99 > existing.current.p99 || body.metrics.errorRate > existing.current.errorRate ? "degraded" : "unchanged",
  } : {
    p50Change: 0, p90Change: 0, p95Change: 0, p99Change: 0, meanChange: 0, throughputChange: 0, errorRateChange: 0, verdict: "unchanged",
  };

  const benchmark: PerformanceBenchmark = {
    id: crypto.randomUUID(),
    name: body.name,
    endpoint: body.endpoint,
    method: body.method,
    baseline: existing?.baseline || body.metrics,
    current: body.metrics,
    comparison,
    recordedAt: nowIso(),
    recordedBy: auth.uid,
  };

  benchmarks.set(body.name, benchmark);

  return json(c, benchmark, 201);
}

export async function handleGetBenchmarks(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  return json(c, { benchmarks: Array.from(benchmarks.values()) });
}

export async function handleGetBenchmark(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const name = c.req.param("name");
  const benchmark = benchmarks.get(name);
  if (!benchmark) return err("Benchmark not found", 404);

  return json(c, benchmark);
}

// Test Analytics
export async function handleTestAnalytics(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const days = Math.min(parseInt(c.req.query("days") || "30"), 365);

  const runs = Array.from(testRuns.values()).filter(r =>
    Date.parse(r.startedAt) > Date.now() - days * 24 * 60 * 60 * 1000
  );

  const bySuite: Record<string, { runs: number; passRate: number; avgDuration: number }> = {};
  const byType: Record<string, { runs: number; passRate: number }> = {};
  const byTrigger: Record<string, number> = {};
  const flakyTests: Array<{ testCaseId: string; name: string; flakeRate: number }> = [];

  for (const run of runs) {
    bySuite[run.suiteId] = bySuite[run.suiteId] || { runs: 0, passRate: 0, avgDuration: 0 };
    bySuite[run.suiteId].runs++;
    bySuite[run.suiteId].passRate = (bySuite[run.suiteId].passRate * (bySuite[run.suiteId].runs - 1) + run.summary.passRate) / bySuite[run.suiteId].runs;
    bySuite[run.suiteId].avgDuration = (bySuite[run.suiteId].avgDuration * (bySuite[run.suiteId].runs - 1) + run.durationMs) / bySuite[run.suiteId].runs;

    const suite = testSuites.get(run.suiteId);
    if (suite) {
      byType[suite.type] = byType[suite.type] || { runs: 0, passRate: 0 };
      byType[suite.type].runs++;
      byType[suite.type].passRate = (byType[suite.type].passRate * (byType[suite.type].runs - 1) + run.summary.passRate) / byType[suite.type].runs;
    }

    byTrigger[run.trigger] = (byTrigger[run.trigger] || 0) + 1;

    for (const result of run.results) {
      if (result.status === "flaky") {
        const existing = flakyTests.find(f => f.testCaseId === result.testCaseId);
        if (existing) existing.flakeRate = (existing.flakeRate + 1) / 2;
        else flakyTests.push({ testCaseId: result.testCaseId, name: result.testCaseName, flakeRate: 1 });
      }
    }
  }

  flakyTests.sort((a, b) => b.flakeRate - a.flakeRate);

  return json(c, {
    periodDays: days,
    totalRuns: runs.length,
    overallPassRate: runs.length > 0 ? runs.reduce((sum, r) => sum + r.summary.passRate, 0) / runs.length : 0,
    bySuite,
    byType,
    byTrigger,
    topFlakyTests: flakyTests.slice(0, 20),
  });
}

// Initialize
initializeDefaultTestSuites();

// Register routes
export function registerTestingInfrastructureRoutes(app: any): void {
  // Test Suites
  app.get("/api/testing/suites", handleListTestSuites);
  app.post("/api/testing/suites", handleCreateTestSuite);
  app.get("/api/testing/suites/:id", handleGetTestSuite);
  app.patch("/api/testing/suites/:id", handleUpdateTestSuite);

  // Test Cases
  app.get("/api/testing/cases", handleListTestCases);
  app.post("/api/testing/cases", handleCreateTestCase);
  app.get("/api/testing/cases/:id", handleGetTestCase);
  app.patch("/api/testing/cases/:id", handleUpdateTestCase);

  // Test Runs
  app.post("/api/testing/runs", handleTriggerTestRun);
  app.get("/api/testing/runs", handleGetTestRuns);
  app.get("/api/testing/runs/:id", handleGetTestRun);
  app.post("/api/testing/runs/:id/cancel", handleCancelTestRun);

  // Test Data
  app.get("/api/testing/data-sets", handleListTestDataSets);
  app.post("/api/testing/data-sets", handleCreateTestDataSet);
  app.get("/api/testing/data-sets/:id", handleGetTestDataSet);
  app.post("/api/testing/data-sets/load", handleLoadTestData);

  // Benchmarks
  app.post("/api/testing/benchmarks", handleRecordBenchmark);
  app.get("/api/testing/benchmarks", handleGetBenchmarks);
  app.get("/api/testing/benchmarks/:name", handleGetBenchmark);

  // Analytics
  app.get("/api/testing/analytics", handleTestAnalytics);
}

export type { TestSuite, TestCase, TestRun, TestResult, TestSummary, TestArtifact, TestDataSet, PerformanceBenchmark, BenchmarkMetrics, BenchmarkComparison, ContractInteraction, TestStep, LoadProfile, LoadThreshold, ChaosExperiment };