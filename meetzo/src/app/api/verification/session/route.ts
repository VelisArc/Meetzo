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

function getPublicBaseUrl(request: NextRequest) {
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || request.headers.get("host")?.split(",")[0]?.trim();
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();

  if (host) {
    const protocol =
      forwardedProto ||
      request.nextUrl.protocol.replace(":", "") ||
      (host.includes("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");

    return `${protocol}://${host}`;
  }

  return process.env.NEXT_PUBLIC_SITE_URL?.trim() || siteConfig.url;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const uid = typeof body?.uid === "string" ? body.uid.trim() : "";
    const requestedGenderValue = typeof body?.requestedGender === "string" ? body.requestedGender.trim() : "";
    const startedFrom = typeof body?.startedFrom === "string" ? body.startedFrom.trim() : "account";

    if (!uid) {
      return NextResponse.json({ error: "User id is required." }, { status: 400 });
    }

    if (!allowedGenders.has(requestedGenderValue)) {
      return NextResponse.json({ error: "Select profile gender before starting verification." }, { status: 400 });
    }

    const requestedGender = requestedGenderValue as AllowedVerificationGender;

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

    const pageUrl = new URL(`/verify/${session.id}/photo`, getPublicBaseUrl(request));
    pageUrl.searchParams.set("token", session.token);

    let qrCodeDataUrl: string | null = null;
    let qrCodeWarning: string | null = null;

    try {
      qrCodeDataUrl = await QRCode.toDataURL(pageUrl.toString(), {
        width: 320,
        margin: 1,
        color: {
          dark: "#0f172a",
          light: "#ffffff",
        },
      });
    } catch {
      qrCodeWarning = "QR code could not be generated right now. Use the secure link instead.";
    }

    return NextResponse.json({
      ok: true,
      session,
      pageUrl: pageUrl.toString(),
      qrCodeDataUrl,
      qrCodeWarning,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Verification session could not be created." },
      { status: 500 },
    );
  }
}

export async function GET(request: NextRequest) {
  try {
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
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Verification session lookup failed." },
      { status: 500 },
    );
  }
}
