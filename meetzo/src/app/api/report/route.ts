import { NextRequest, NextResponse } from "next/server";

import { allPremiumReportReasons } from "@/shared/meetzo-governance.mjs";
import { getUserGovernancePatch, recordPremiumReport } from "@/shared/meetzo-store.mjs";

const allowedModes = new Set(["text", "video"]);
const allowedReasons = new Set(allPremiumReportReasons);

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid report payload." }, { status: 400 });
  }

  const mode = typeof body.mode === "string" ? body.mode : "";
  const reason = typeof body.reason === "string" ? body.reason : "";
  const reporterUid = typeof body.reporterUid === "string" ? body.reporterUid.trim() : "";
  const targetUid = typeof body.targetUid === "string" ? body.targetUid.trim() : "";
  const details = typeof body.details === "string" ? body.details.trim().slice(0, 2000) : "";
  const context = typeof body.context === "string" ? body.context.trim().slice(0, 4000) : "";

  if (!allowedModes.has(mode) || !allowedReasons.has(reason) || !reporterUid || !targetUid) {
    return NextResponse.json({ error: "Unsupported report type." }, { status: 400 });
  }

  const reporterAccess = await getUserGovernancePatch(reporterUid);

  if (!reporterAccess.canUseSpecialReports) {
    return NextResponse.json(
      {
        error: "Premium members with active access can submit moderation reports.",
      },
      { status: 403 },
    );
  }

  let reportResult;

  try {
    reportResult = await recordPremiumReport({
      reporterUid,
      targetUid,
      mode,
      reason,
      details,
      context,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Unable to store this report right now.",
      },
      { status: 400 },
    );
  }

  console.info(
    "[meetzo:report]",
    JSON.stringify({
      receivedAt: new Date().toISOString(),
      reporterUid,
      targetUid,
      mode,
      reason,
      details,
      context,
      action: reportResult.action,
      distinctIdentityReporterCount: reportResult.distinctIdentityReporterCount,
    }),
  );

  return NextResponse.json({
    ok: true,
    message:
      reportResult.action === "account_banned"
        ? "Report submitted. Repeated identity-related feedback has now closed that account."
        : reportResult.action === "verification_suspended"
          ? "Report submitted. That identity verification is now suspended pending review."
          : "Report received. Multiple premium-member reports are required before identity enforcement changes.",
    review: {
      action: reportResult.action,
      distinctIdentityReporterCount: reportResult.distinctIdentityReporterCount,
      totalDistinctReporters: reportResult.totalDistinctReporters,
    },
  });
}
