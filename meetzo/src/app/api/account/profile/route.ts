import { NextRequest, NextResponse } from "next/server";

import { upsertUserProfilePatch } from "@/shared/meetzo-store.mjs";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const uid = typeof body?.uid === "string" ? body.uid.trim() : "";
    const changes = typeof body?.changes === "object" && body.changes ? body.changes : null;

    if (!uid || typeof uid !== "string" || uid.length === 0 || !changes || Object.keys(changes).length === 0) {
      return NextResponse.json({ error: "User id and profile changes are required." }, { status: 400 });
    }

    const patch = await upsertUserProfilePatch(uid, changes);
    return NextResponse.json({ ok: true, patch });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Profile update failed." },
      { status: 500 },
    );
  }
}
