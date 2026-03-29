import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";

import { siteConfig } from "@/lib/site";
import {
  createVerificationSession,
  getUserGovernancePatch,
  getVerificationSessionForToken,
  getVerificationSessionForUser,
  upsertUserProfilePatch,
} from "@/shared/meetzo-store.mjs";

type AllowedVerificationGender = "woman" | "man" | "non_binary" | "prefer_not_to_say";

const allowedGenders = new Set(["woman", "man", "non_binary", "prefer_not_to_say"]);

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const uid = typeof body?.uid === "string" ? body.uid.trim() : "";
  const requestedGender: AllowedVerificationGender =
    typeof body?.requestedGender === "string" && allowedGenders.has(body.requestedGender)
      ? (body.requestedGender as AllowedVerificationGender)
      : "prefer_not_to_say";
  const startedFrom = typeof body?.startedFrom === "string" ? body.startedFrom.trim() : "account";

  if (!uid) {
    return NextResponse.json({ error: "User id is required." }, { status: 400 });
  }

  const governance = await getUserGovernancePatch(uid);

  if (governance.moderationStatus !== "clear") {
    return NextResponse.json(
      {
        error:
          governance.moderationStatus === "banned"
            ? "This account is blocked and cannot start a new verification session."
            : "Verification is temporarily suspended for this account.",
      },
      { status: 403 },
    );
  }

  await upsertUserProfilePatch(uid, {
    gender: requestedGender,
    updatedAt: new Date().toISOString(),
  });

  const session = await createVerificationSession({
    uid,
    requestedGender,
    startedFrom,
  });

  if (!session?.token) {
    return NextResponse.json({ error: "Unable to create a verification session right now." }, { status: 500 });
  }

  const pageUrl = `${siteConfig.url}/verify/${session.id}?token=${encodeURIComponent(session.token)}`;
  const qrCodeDataUrl = await QRCode.toDataURL(pageUrl, {
    width: 320,
    margin: 1,
    color: {
      dark: "#0f172a",
      light: "#ffffff",
    },
  });

  return NextResponse.json({
    ok: true,
    session,
    pageUrl,
    qrCodeDataUrl,
  });
}

export async function GET(request: NextRequest) {
  const sessionId = request.nextUrl.searchParams.get("sessionId")?.trim() ?? "";
  const uid = request.nextUrl.searchParams.get("uid")?.trim() ?? "";
  const token = request.nextUrl.searchParams.get("token")?.trim() ?? "";

  if (!sessionId) {
    return NextResponse.json({ error: "Session id is required." }, { status: 400 });
  }

  const session = token
    ? await getVerificationSessionForToken(sessionId, token)
    : await getVerificationSessionForUser(sessionId, uid);

  if (!session) {
    return NextResponse.json({ error: "Verification session not found." }, { status: 404 });
  }

  return NextResponse.json({
    ok: true,
    session,
  });
}
