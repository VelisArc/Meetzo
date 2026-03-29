import { NextRequest, NextResponse } from "next/server";

import { getUserGovernancePatch } from "@/shared/meetzo-store.mjs";

export async function GET(request: NextRequest) {
  const uid = request.nextUrl.searchParams.get("uid")?.trim();

  if (!uid) {
    return NextResponse.json({ error: "User id is required." }, { status: 400 });
  }

  const patch = await getUserGovernancePatch(uid);
  return NextResponse.json({ ok: true, patch });
}
