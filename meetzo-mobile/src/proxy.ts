// ---------------------------------------------------------------------------
// Next.js 16 Proxy (replaces middleware.ts) — i18n routing + API rate limiting
// ---------------------------------------------------------------------------
// IMPORTANT: meetzo-mobile uses `output: "export"`, so the static export disables
// both API routes and this proxy. Everything below is currently inert in the
// app build. The web deployment (`meetzo-web/`) owns the live middleware/API
// CORS policy. Keep this file only for a possible future SSR switch — do not
// wire new logic here expecting it to run in the shipped app.
// ---------------------------------------------------------------------------

import createMiddleware from "next-intl/middleware";
import { NextRequest, NextResponse } from "next/server";
import { routing } from "./i18n/routing";

// Create the next-intl middleware
const intlMiddleware = createMiddleware(routing);

// ---------------------------------------------------------------------------
// Simple in-memory rate limiter for API routes
// Uses a sliding window counter per IP. In production with multiple replicas,
// consider using Vercel KV, Redis, or Cloudflare KV instead.
// ---------------------------------------------------------------------------
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_WINDOW_MS = 60_000; // 1 minute
const RATE_LIMIT_MAX_REQUESTS = 100; // per window per IP

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(ip);

  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }

  entry.count++;
  return entry.count > RATE_LIMIT_MAX_REQUESTS;
}

// Clean up stale entries periodically (prevent memory leak in long-running servers)
if (typeof globalThis !== "undefined") {
  setInterval(() => {
    const now = Date.now();
    for (const [ip, entry] of rateLimitMap.entries()) {
      if (now > entry.resetAt) {
        rateLimitMap.delete(ip);
      }
    }
  }, 60_000);
}

// ---------------------------------------------------------------------------
// Correlation ID generator (for request tracing / structured logging)
// ---------------------------------------------------------------------------
function generateCorrelationId(): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 8);
  return `${timestamp}-${random}`;
}

// ---------------------------------------------------------------------------
// Main proxy handler
// ---------------------------------------------------------------------------
export default function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const correlationId = generateCorrelationId();

  // ---- API route handling: rate limiting + correlation IDs ----
  if (pathname.startsWith("/api/")) {
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";

    // Rate limiting
    if (isRateLimited(ip)) {
      return NextResponse.json(
        { error: "Too many requests. Please slow down." },
        {
          status: 429,
          headers: {
            "Retry-After": "60",
            "X-Correlation-Id": correlationId,
          },
        }
      );
    }

    // Add headers and continue
    const response = NextResponse.next();
    response.headers.set("X-Correlation-Id", correlationId);
    response.headers.set("X-Request-Time", new Date().toISOString());
    return response;
  }

  // ---- i18n routing for all other paths ----
  const response = intlMiddleware(request);

  // Add correlation ID to page responses
  if (response) {
    response.headers.set("X-Correlation-Id", correlationId);
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next|_vercel|.*\\..*).*)", "/api/:path*"],
};
