import { NextRequest, NextResponse } from "next/server";

import {
  clearVerificationDraftSession,
  loadVerificationDraftFiles,
} from "@/lib/server/verification-draft-store";
import { verifyIdentityFiles } from "@/lib/server/verification-engine";
import {
  completeVerificationSession,
  failVerificationSession,
  getVerificationSessionForToken,
} from "@/shared/meetzo-store.mjs";

type AllowedVerificationGender = "woman" | "man" | "non_binary" | "prefer_not_to_say";

const allowedGenders = new Set(["woman", "man", "non_binary", "prefer_not_to_say"]);

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  const requestedGenderValue = typeof body?.requestedGender === "string" ? body.requestedGender.trim() : "";

  if (!sessionId || !token) {
    return NextResponse.json({ error: "Session id and token are required." }, { status: 400 });
  }

  if (!allowedGenders.has(requestedGenderValue)) {
    return NextResponse.json({ error: "Select profile gender before final verification." }, { status: 400 });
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
    const draftFiles = await loadVerificationDraftFiles(sessionId);

    if (!draftFiles) {
      return NextResponse.json({ error: "Both photo and live clip must be added before verification." }, { status: 400 });
    }

    const result = await verifyIdentityFiles(draftFiles.photo, draftFiles.video);
    await clearVerificationDraftSession(sessionId);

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
    await clearVerificationDraftSession(sessionId);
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
