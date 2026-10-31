import { NextResponse } from "next/server";

/**
 * Shared CORS preflight response for API route handlers.
 *
 * next.config.ts sets the CORS headers on API responses, but a route that
 * does not export OPTIONS answers a browser preflight with 405. The native
 * Capacitor app (origin `capacitor://localhost`) sends JSON + Authorization
 * headers, which always trigger a preflight, so every client-facing route
 * must answer it explicitly.
 */
export function corsPreflight(
  methods: string = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
): NextResponse {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": methods,
      "Access-Control-Allow-Headers":
        "Content-Type, Authorization, x-forwarded-for, Accept, Origin, X-Requested-With, Cache-Control, X-Internal-Secret, x-internal-secret",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin",
    },
  });
}
