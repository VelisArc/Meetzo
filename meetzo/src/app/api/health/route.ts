import { NextResponse } from "next/server";
import { APP_VERSION } from "@/lib/version";

/**
 * Health check endpoint — /api/health
 *
 * Returns structured JSON for external monitoring tools (UptimeRobot, Datadog,
 * Pingdom, etc.). Checks connectivity to critical services.
 *
 * Response:
 *   200 — all critical services healthy
 *   503 — one or more critical services unreachable
 */

interface ServiceStatus {
  status: "ok" | "degraded" | "error";
  latencyMs?: number;
  error?: string;
}

interface HealthResponse {
  status: "healthy" | "degraded" | "unhealthy";
  timestamp: string;
  version: string;
  uptime: number;
  services: Record<string, ServiceStatus>;
}

const startTime = Date.now();

async function checkService(
  name: string,
  checkFn: () => Promise<void>
): Promise<ServiceStatus> {
  const start = Date.now();
  try {
    await checkFn();
    return { status: "ok", latencyMs: Date.now() - start };
  } catch (err) {
    return {
      status: "error",
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function GET() {
  const services: Record<string, ServiceStatus> = {};

  // Check Cloudflare API Worker
  const apiUrl = process.env.NEXT_PUBLIC_API_URL;
  if (apiUrl) {
    services.cloudflare_api = await checkService("cloudflare_api", async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(`${apiUrl}/api/admin/stats`, {
          method: "HEAD",
          signal: controller.signal,
        });
        // Even a 401/403 means the service is up
        if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
      } finally {
        clearTimeout(timeout);
      }
    });
  }

  // Check Firebase Auth (via Google's well-known endpoints)
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (projectId) {
    services.firebase_auth = await checkService("firebase_auth", async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(
          `https://www.googleapis.com/identitytoolkit/v3/relyingparty/getProjectConfig?key=${process.env.NEXT_PUBLIC_FIREBASE_API_KEY}`,
          { signal: controller.signal }
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      } finally {
        clearTimeout(timeout);
      }
    });
  }

  // Check WebSocket endpoint (just TCP reachability via HTTP upgrade URL)
  const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL;
  if (socketUrl) {
    services.websocket_chat = await checkService("websocket_chat", async () => {
      // Convert wss:// to https:// for a simple HEAD check
      const httpUrl = socketUrl.replace("wss://", "https://").replace("/chat", "/health");
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(httpUrl, {
          method: "HEAD",
          signal: controller.signal,
        });
        if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
      } finally {
        clearTimeout(timeout);
      }
    });
  }

  // Determine overall status
  const statuses = Object.values(services);
  const hasError = statuses.some((s) => s.status === "error");
  const hasDegraded = statuses.some((s) => s.status === "degraded");
  const overallStatus: HealthResponse["status"] = hasError
    ? "unhealthy"
    : hasDegraded
      ? "degraded"
      : "healthy";

  const response: HealthResponse = {
    status: overallStatus,
    timestamp: new Date().toISOString(),
    version: APP_VERSION,
    uptime: Math.floor((Date.now() - startTime) / 1000),
    services,
  };

  return NextResponse.json(response, {
    status: overallStatus === "unhealthy" ? 503 : 200,
    headers: {
      "Cache-Control": "no-cache, no-store, must-revalidate",
    },
  });
}
