import { NextRequest, NextResponse } from "next/server";

import { getUserGovernancePatch, getUserProfilePatch } from "@/shared/meetzo-store.mjs";

export async function GET(request: NextRequest) {
  const uid = request.nextUrl.searchParams.get("uid")?.trim();

  if (!uid) {
    return NextResponse.json({ error: "User id is required." }, { status: 400 });
  }

  const governancePatch = await getUserGovernancePatch(uid);
  const profilePatch = await getUserProfilePatch(uid);
  const patch = {
    ...profilePatch,
    ...governancePatch,
  };

  return NextResponse.json({ ok: true, patch });
}
