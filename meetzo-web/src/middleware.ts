// ---------------------------------------------------------------------------
// Next.js 15 middleware — i18n routing + API rate limiting
// ---------------------------------------------------------------------------
// The web project runs Next 15, where the middleware entry point is
// `middleware.ts`. (`proxy.ts` is only auto-detected by Next 16, which the
// native app uses.) Without this file the locale redirects and the API
// throttle below never run in production.
//
// And with it, they still only run under `next dev` / `next start`: meetzo.online
// is a static export on Cloudflare Pages, and an export has no server to run
// middleware, so NONE of this executes there. What covers each job instead:
//   locale routing   every locale is prerendered (/en.html … /ur.html) and
//                    public/_redirects maps the bare paths to /en/…
//   CORS             api.meetzo.online answers its own preflights
//   rate limiting    the API (and the edge worker), not the static host
//   /forgot-password public/_redirects, because this rule cannot fire
// Response headers live in public/_headers for the same reason.
// ---------------------------------------------------------------------------

import createMiddleware from "next-intl/middleware";
import { NextRequest, NextResponse } from "next/server";
import { routing } from "./i18n/routing";

const intlMiddleware = createMiddleware(routing);

// Sliding-window counter per IP. Best-effort only (one isolate per region);
// the worker/API routes keep their own durable limits.
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 100;
const MAX_TRACKED_IPS = 10_000;

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(ip);

  if (!entry || now > entry.resetAt) {
    // Opportunistic cleanup keeps the map bounded in long-lived isolates.
    if (rateLimitMap.size >= MAX_TRACKED_IPS) {
      for (const [key, value] of rateLimitMap) {
        if (now > value.resetAt) rateLimitMap.delete(key);
      }
      if (rateLimitMap.size >= MAX_TRACKED_IPS) rateLimitMap.clear();
    }
    rateLimitMap.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }

  entry.count++;
  return entry.count > RATE_LIMIT_MAX_REQUESTS;
}

function generateCorrelationId(): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 8);
  return `${timestamp}-${random}`;
}

// Mirrors next.config.ts. A browser/WebView preflight cannot follow the
// apex→www redirect and must receive these headers from the middleware.
const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, x-forwarded-for, Accept, Origin, X-Requested-With, Cache-Control, X-Internal-Secret, x-internal-secret",
  "Access-Control-Max-Age": "86400",
};

export default function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const correlationId = generateCorrelationId();

  // Legacy reset links from older builds pointed at a route that never
  // existed. Route them to the working reset modal.
  if (pathname === "/forgot-password" || pathname === "/reset-password") {
    return NextResponse.redirect(new URL("/en/auth?reset=1", request.url));
  }

  if (pathname.startsWith("/api/")) {
    // Native (capacitor://localhost) sends JSON + Authorization, which always
    // triggers a preflight. Answering it here fixes 405s for every route that
    // does not export OPTIONS itself.
    if (request.method === "OPTIONS") {
      return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
    }

    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";

    if (isRateLimited(ip)) {
      return NextResponse.json(
        { error: "Too many requests. Please slow down." },
        {
          status: 429,
          headers: {
            ...CORS_HEADERS,
            "Retry-After": "60",
            "X-Correlation-Id": correlationId,
          },
        }
      );
    }

    const response = NextResponse.next();
    response.headers.set("X-Correlation-Id", correlationId);
    response.headers.set("X-Request-Time", new Date().toISOString());
    return response;
  }

  const response = intlMiddleware(request);
  if (response) response.headers.set("X-Correlation-Id", correlationId);
  return response;
}

export const config = {
  matcher: ["/((?!_next|_vercel|.*\\..*).*)", "/api/:path*"],
};
