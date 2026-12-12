"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import GiftsHub from "@/components/GiftsHub";

function GiftsRoute() {
  const params = useSearchParams();
  return <GiftsHub recipientUid={params.get("to")?.trim().slice(0, 128) || ""} />;
}

export default function GiftsPage() {
  return <Suspense fallback={null}><GiftsRoute /></Suspense>;
}
