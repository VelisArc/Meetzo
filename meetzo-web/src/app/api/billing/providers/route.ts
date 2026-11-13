import { NextResponse } from "next/server";
import { isRazorpayConfigured } from "@/lib/billing";
import { corsPreflight } from "@/lib/server/cors";

/**
 * Dev-only mirror of the production endpoint in meetzo-server.
 *
 * On localhost `getApiUrl()` returns a relative path, so `next dev` has to
 * answer this itself. The static Pages export never serves it — production
 * clients call https://api.meetzo.online/api/billing/providers.
 */
export async function OPTIONS() {
  return corsPreflight("GET, OPTIONS");
}

export async function GET() {
  return NextResponse.json(
    { razorpay: isRazorpayConfigured() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
