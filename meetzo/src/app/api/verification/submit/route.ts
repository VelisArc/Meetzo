import { NextRequest, NextResponse } from "next/server";

import { verifyIdentityFiles } from "@/lib/server/verification-engine";
import {
  completeVerificationSession,
  failVerificationSession,
  getVerificationSessionForToken,
} from "@/shared/meetzo-store.mjs";

type AllowedVerificationGender = "woman" | "man" | "non_binary" | "prefer_not_to_say";

const allowedGenders = new Set(["woman", "man", "non_binary", "prefer_not_to_say"]);

export const runtime = "nodejs";

function isFileLike(value: FormDataEntryValue | null): value is File {
  return typeof File !== "undefined" && value instanceof File;
}

export async function POST(request: NextRequest) {
  const formData = await request.formData().catch(() => null);

  if (!formData) {
    return NextResponse.json({ error: "Invalid verification payload." }, { status: 400 });
  }

  const sessionId = String(formData.get("sessionId") ?? "").trim();
  const token = String(formData.get("token") ?? "").trim();
  const requestedGenderValue = typeof formData.get("requestedGender") === "string" ? String(formData.get("requestedGender")) : "";
  const photo = formData.get("photo");
  const video = formData.get("video");

  if (!sessionId || !token || !isFileLike(photo) || !isFileLike(video)) {
    return NextResponse.json({ error: "Session, secure token, photo, and video are required." }, { status: 400 });
  }

  if (!allowedGenders.has(requestedGenderValue)) {
    return NextResponse.json({ error: "Select profile gender before submitting verification." }, { status: 400 });
  }

  const requestedGender = requestedGenderValue as AllowedVerificationGender;

  const session = await getVerificationSessionForToken(sessionId, token);

  if (!session) {
    return NextResponse.json({ error: "Verification session not found." }, { status: 404 });
  }

  if (session.status !== "pending") {
    return NextResponse.json(
      {
        error:
          session.status === "verified"
            ? "This verification session has already been completed."
            : "This verification session is no longer active. Create a new one from your account.",
        session,
      },
      { status: 409 },
    );
  }

  try {
    const result = await verifyIdentityFiles(photo, video);

    if (!result.success) {
      const failedSession = await failVerificationSession(sessionId, {
        reason: result.message,
        verificationConfidence: result.bestDistance,
        requestedGender,
      });

      return NextResponse.json(
        {
          error: result.message,
          session: failedSession,
        },
        { status: 400 },
      );
    }

    const completed = await completeVerificationSession(sessionId, {
      avatarUrl: result.avatarDataUrl,
      requestedGender,
      verificationConfidence: result.bestDistance,
      verificationMethod: result.verificationMethod,
      resultMessage: result.message,
    });

    if (!completed) {
      throw new Error("Verification state could not be saved.");
    }

    return NextResponse.json({
      ok: true,
      session: completed.session,
      patch: completed.profilePatch,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Verification failed unexpectedly.";
    const failedSession = await failVerificationSession(sessionId, {
      reason: message,
      requestedGender,
    });

    return NextResponse.json(
      {
        error: message,
        session: failedSession,
      },
      { status: 500 },
    );
  }
}
