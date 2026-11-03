"use client";

import { Analytics } from "@vercel/analytics/react";

export default function SafeAnalytics() {
  // Only render Vercel Analytics when running on Vercel infrastructure in production
  if (
    process.env.NODE_ENV !== "production" ||
    !process.env.NEXT_PUBLIC_VERCEL_ENV
  ) {
    return null;
  }

  return <Analytics mode="production" />;
}
