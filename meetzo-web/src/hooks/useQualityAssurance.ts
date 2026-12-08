// Meetzo Web - Quality Assurance Hooks
// React hooks for testing, error tracking, and performance monitoring

import { useState, useEffect, useCallback, useRef } from "react";
import { useAppStore } from "@/lib/store";

export function useErrorBoundaries() {
  const addError = useAppStore((state) => state.addError);
  
  useEffect(() => {
    const handleError = (event: ErrorEvent) => {
      const error = {
        id: `client-error-${Date.now()}`,
        error: event.error?.name || "UnhandledError",
        message: event.error?.message || event.message,
        stack: event.error?.stack,
        component: null,
        url: typeof window !== "undefined" ? window.location.href : "",
        userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
        timestamp: new Date().toISOString(),
        severity: "medium" as const,
        frequency: 1,
        resolved: false,
        resolvedAt: null,
      };
      addError(error);
    };

    const handleUnhandledReject = (event: PromiseRejectionEvent) => {
      const error = {
        id: `promise-reject-${Date.now()}`,
        error: "UnhandledPromiseRejection",
        message: event.reason?.message || String(event.reason),
        stack: event.reason?.stack,
        component: null,
        url: typeof window !== "undefined" ? window.location.href : "",
        userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
        timestamp: new Date().toISOString(),
        severity: "high" as const,
        frequency: 1,
        resolved: false,
        resolvedAt: null,
      };
      addError(error);
    };

    window.addEventListener("error", handleError);
    window.addEventListener("unhandledrejection", handleUnhandledReject);

    return () => {
      window.removeEventListener("error", handleError);
      window.removeEventListener("unhandledrejection", handleUnhandledReject);
    };
  }, [addError]);
}

export function usePerformanceObserver() {
  const recordMetric = useCallback((_name: string, _value: number, _unit: "ms" | "kb" | "bytes" | "count" | "percent") => {
    // Client-local observer metric hook
  }, []);

  useEffect(() => {
    if (typeof PerformanceObserver === "undefined") return;

    const observer = new PerformanceObserver((list) => {
      list.getEntries().forEach((entry) => {
        if (entry.entryType === "measure") {
          const name = entry.name;
          const duration = entry.duration;
          recordMetric(name, duration, "ms");
        }
      });
    });

    observer.observe({ entryTypes: ["measure", "navigation", "paint", "largest-contentful-paint"] });

    return () => {
      observer.disconnect();
    };
  }, [recordMetric]);

  return { recordMetric };
}

export function useCoreWebVitals() {
  const [metrics, setMetrics] = useState<{
    cls: number;
    fid: number;
    fcp: number;
    lcp: number;
    tti: number;
    ttfb: number;
    inp: number;
  }>({ cls: 0, fid: 0, fcp: 0, lcp: 0, tti: 0, ttfb: 0, inp: 0 });

  useEffect(() => {
    if (typeof window === "undefined" || typeof PerformanceObserver === "undefined") return;

    const observers: PerformanceObserver[] = [];
    const observe = (type: string, callback: (entries: PerformanceEntry[]) => void) => {
      try {
        const observer = new PerformanceObserver((list) => callback(list.getEntries()));
        observer.observe({ type, buffered: true } as PerformanceObserverInit);
        observers.push(observer);
      } catch {
        // Entry types vary by browser; unsupported metrics remain at zero.
      }
    };

    observe("layout-shift", (entries) => setMetrics((current) => ({
      ...current,
      cls: current.cls + entries.reduce((sum, entry) => {
        const shift = entry as PerformanceEntry & { value?: number; hadRecentInput?: boolean };
        return sum + (shift.hadRecentInput ? 0 : shift.value || 0);
      }, 0),
    })));
    observe("first-input", (entries) => {
      const entry = entries[0] as (PerformanceEntry & { processingStart?: number }) | undefined;
      if (entry) setMetrics((current) => ({ ...current, fid: Math.max(0, (entry.processingStart || entry.startTime) - entry.startTime) }));
    });
    observe("paint", (entries) => {
      const entry = entries.find((item) => item.name === "first-contentful-paint");
      if (entry) setMetrics((current) => ({ ...current, fcp: entry.startTime }));
    });
    observe("largest-contentful-paint", (entries) => {
      const entry = entries.at(-1);
      if (entry) setMetrics((current) => ({ ...current, lcp: entry.startTime }));
    });
    observe("event", (entries) => {
      const maxDuration = entries.reduce((max, entry) => Math.max(max, (entry as PerformanceEntry & { duration?: number }).duration || 0), 0);
      if (maxDuration > 0) setMetrics((current) => ({ ...current, inp: Math.max(current.inp, maxDuration) }));
    });

    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (navigation) setMetrics((current) => ({ ...current, ttfb: Math.max(0, navigation.responseStart - navigation.requestStart) }));
    return () => observers.forEach((observer) => observer.disconnect());
  }, []);

  return metrics;
}

export function useNetworkStatus() {
  const [isOnline, setIsOnline] = useState(typeof navigator !== "undefined" ? navigator.onLine : true);
  const [effectiveType, setEffectiveType] = useState<string>("4g");

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    // Check effective connection type if available
    if (typeof navigator !== "undefined" && "connection" in navigator) {
      const connection = (navigator as Navigator & {
        connection?: {
          effectiveType?: string;
          addEventListener?: (type: string, listener: () => void) => void;
          removeEventListener?: (type: string, listener: () => void) => void;
        };
      }).connection;
      if (connection) {
        const handleConnectionChange = () => {
          setEffectiveType(connection.effectiveType || "unknown");
        };
        connection.addEventListener?.("change", handleConnectionChange);
        handleConnectionChange();

        return () => {
          connection.removeEventListener?.("change", handleConnectionChange);
        };
      }
    }

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return { isOnline, effectiveType };
}

export function useSyncStatus() {
  const [syncStatus] = useState<{
    status: "idle" | "syncing" | "conflict" | "error" | "completed";
    progress: number;
    queueSize: number;
  }>({ status: "idle", progress: 0, queueSize: 0 });

  return syncStatus;
}

export function useTestResults() {
  const testResults = useAppStore((state) => state.testResults);
  const setTestResults = useAppStore((state) => state.setTestResults);

  const runTestSuite = useCallback(async (_suiteId: string) => {
    setTestResults([]);
    return { results: [] as TestResult[], duration: 0, success: true };
  }, [setTestResults]);

  return { testResults, runTestSuite };
}

export function useErrors() {
  const errors = useAppStore((state) => state.errors);
  const resolvedErrors = errors.filter((e) => e.resolved);
  const activeErrors = errors.filter((e) => !e.resolved);

  const resolveError = useCallback(async (_errorId: string, _notes?: string) => {
    // Store-local error resolution
  }, []);

  return { errors: activeErrors, resolvedErrors, resolveError };
}

// Helper for running client-side tests
export function useClientTests() {
  const [testResults, setTestResults] = useState<TestResult[]>([]);
  const [isRunning, setIsRunning] = useState(false);

  const runTest = useCallback(async (testFn: () => Promise<boolean>, testName: string) => {
    setIsRunning(true);
    const startTime = performance.now();

    try {
      const passed = await testFn();
      const duration = performance.now() - startTime;

      const result: TestResult = {
        id: `client-test-${Date.now()}`,
        name: testName,
        suite: "client_tests",
        status: passed ? "passed" : "failed",
        durationMs: duration,
        createdAt: new Date().toISOString(),
        userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
        environment: process.env.NODE_ENV || "production",
      };

      setTestResults((prev) => [result, ...prev.slice(0, 99)]);
      return result;
    } catch (error) {
      const duration = performance.now() - startTime;
      const result: TestResult = {
        id: `client-test-${Date.now()}`,
        name: testName,
        suite: "client_tests",
        status: "failed",
        durationMs: duration,
        message: error instanceof Error ? error.message : "Unknown error",
        error: error instanceof Error ? error.stack : undefined,
        createdAt: new Date().toISOString(),
        userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
        environment: process.env.NODE_ENV || "production",
      };

      setTestResults((prev) => [result, ...prev.slice(0, 99)]);
      return result;
    } finally {
      setIsRunning(false);
    }
  }, []);

  return { testResults, isRunning, runTest };
}

// Helper for measuring component render performance
export function useRenderTracker(_componentName: string) {
  const renderCountRef = useRef(0);
  const lastRenderTimeRef = useRef<number>(0);

  useEffect(() => {
    renderCountRef.current = 0;
  }, []);

  if (process.env.NODE_ENV === "development") {
    renderCountRef.current += 1;
    lastRenderTimeRef.current = performance.now();
  }

  return {
    renderCount: renderCountRef.current,
    lastRenderTime: lastRenderTimeRef.current,
  };
}

// Helper for accessibility testing
export function useAccessibilityTester() {
  const [violations, setViolations] = useState<Array<{ rule: string; element: string; impact: string }>>([]);
  const [isChecking, setIsChecking] = useState(false);
  const runId = useRef(0);

  const checkAccessibility = useCallback(async () => {
    if (typeof document === "undefined") return [];
    const currentRun = ++runId.current;
    setIsChecking(true);

    const findings: Array<{ rule: string; element: string; impact: string }> = [];
    const add = (rule: string, element: Element, impact: string) => {
      const description = element.tagName.toLowerCase()
        + (element.id ? `#${element.id}` : "")
        + (element.getAttribute("role") ? `[role="${element.getAttribute("role")}"]` : "");
      findings.push({ rule, element: description, impact });
    };
    const isVisible = (element: Element) => {
      const style = window.getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden" && element.getClientRects().length > 0;
    };
    const hasAccessibleName = (element: Element) => {
      const ariaLabel = element.getAttribute("aria-label")?.trim();
      const labelledBy = element.getAttribute("aria-labelledby")?.trim();
      const labelledText = labelledBy?.split(/\s+/).map((id) => document.getElementById(id)?.textContent?.trim() || "").join(" ").trim();
      const title = element.getAttribute("title")?.trim();
      const text = element.textContent?.trim();
      const inputValue = element instanceof HTMLInputElement || element instanceof HTMLButtonElement ? element.value?.trim() : "";
      return Boolean(ariaLabel || labelledText || title || text || inputValue);
    };

    if (!document.documentElement.lang.trim()) findings.push({ rule: "html-has-lang", element: "html", impact: "serious" });
    for (const image of document.images) {
      if (isVisible(image) && !image.hasAttribute("alt")) add("image-alt", image, "critical");
    }
    for (const control of document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=link]")) {
      if (isVisible(control) && !hasAccessibleName(control)) add("control-name", control, "critical");
    }
    for (const field of document.querySelectorAll("input:not([type=hidden]), select, textarea")) {
      const hasExplicitName = field.getAttribute("aria-label")?.trim() || field.getAttribute("aria-labelledby")?.trim();
      const hasLabel = field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement
        ? field.labels?.length
        : false;
      if (isVisible(field) && !hasExplicitName && !hasLabel) add("form-field-label", field, "serious");
    }

    const ids = new Set<string>();
    for (const element of document.querySelectorAll("[id]")) {
      if (ids.has(element.id)) add("duplicate-id", element, "moderate");
      ids.add(element.id);
    }

    if (currentRun === runId.current) {
      setViolations(findings);
      setIsChecking(false);
    }
    return findings;
  }, []);

  return { violations, isChecking, checkAccessibility };
}

// Core Web Vitals types
interface _CoreWebVitals {
  cls: number;
  fid: number;
  fcp: number;
  lcp: number;
  tti: number;
}

// Type for test results used in hooks
interface TestResult {
  id: string;
  name: string;
  suite: string;
  status: "not_run" | "running" | "passed" | "failed" | "skipped";
  durationMs: number;
  message?: string;
  error?: string;
  createdAt: string;
  userAgent?: string;
  environment?: string;
}
