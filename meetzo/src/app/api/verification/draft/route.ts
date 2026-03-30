import { NextRequest, NextResponse } from "next/server";

import {
  clearVerificationDraftSession,
  getVerificationDraftStatus,
  saveVerificationDraftFile,
} from "@/lib/server/verification-draft-store";
import { getVerificationSessionForToken } from "@/shared/meetzo-store.mjs";

export const runtime = "nodejs";

function isFileLike(value: FormDataEntryValue | null): value is File {
  return typeof File !== "undefined" && value instanceof File;
}

function normalizeDraftKind(value: string) {
  return value === "photo" || value === "video" ? value : null;
}

async function readSession(sessionId: string, token: string) {
  if (!sessionId || !token) {
    return null;
  }

  return getVerificationSessionForToken(sessionId, token);
}

export async function GET(request: NextRequest) {
  const sessionId = request.nextUrl.searchParams.get("sessionId")?.trim() ?? "";
  const token = request.nextUrl.searchParams.get("token")?.trim() ?? "";
  const session = await readSession(sessionId, token);

  if (!session) {
    return NextResponse.json({ error: "Verification session not found." }, { status: 404 });
  }

  return NextResponse.json({
    ok: true,
    session,
    draft: await getVerificationDraftStatus(sessionId),
  });
}

export async function POST(request: NextRequest) {
  const formData = await request.formData().catch(() => null);

  if (!formData) {
    return NextResponse.json({ error: "Invalid draft payload." }, { status: 400 });
  }

  const sessionId = String(formData.get("sessionId") ?? "").trim();
  const token = String(formData.get("token") ?? "").trim();
  const kind = normalizeDraftKind(String(formData.get("kind") ?? "").trim());
  const file = formData.get("file");
  const session = await readSession(sessionId, token);

  if (!session) {
    return NextResponse.json({ error: "Verification session not found." }, { status: 404 });
  }

  if (session.status !== "pending") {
    return NextResponse.json({ error: "This verification session is no longer active.", session }, { status: 409 });
  }

  if (!kind || !isFileLike(file)) {
    return NextResponse.json({ error: "Draft type and file are required." }, { status: 400 });
  }

  const draft = await saveVerificationDraftFile(sessionId, kind, file);

  return NextResponse.json({
    ok: true,
    session,
    draft,
  });
}

export async function DELETE(request: NextRequest) {
  const sessionId = request.nextUrl.searchParams.get("sessionId")?.trim() ?? "";
  const token = request.nextUrl.searchParams.get("token")?.trim() ?? "";
  const session = await readSession(sessionId, token);

  if (!session) {
    return NextResponse.json({ error: "Verification session not found." }, { status: 404 });
  }

  await clearVerificationDraftSession(sessionId);

  return NextResponse.json({
    ok: true,
    session,
    draft: {
      photoReady: false,
      videoReady: false,
    },
  });
}
