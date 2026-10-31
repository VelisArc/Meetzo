import { NextRequest, NextResponse } from "next/server";
import { isRazorpayConfigured, verifyPaymentSignature, activatePremiumForOrder } from "@/lib/billing";
import { isValidPlanId, PLANS_BY_ID } from "@/lib/plans";
import { recordPayment } from "@/lib/server/workerInternal";
import { requireUser } from "@/lib/server/requireUser";
import { corsPreflight } from "@/lib/server/cors";

export async function OPTIONS() {
  return corsPreflight("POST, OPTIONS");
}

interface VerifyPaymentBody {
  razorpay_order_id?: unknown;
  razorpay_payment_id?: unknown;
  razorpay_signature?: unknown;
  uid?: unknown;
  planId?: unknown;
}

const MAX_LENGTH = 256;

export async function POST(req: NextRequest) {
  if (!isRazorpayConfigured()) {
    return NextResponse.json(
      { error: "Razorpay billing is not configured on the server." },
      { status: 503 }
    );
  }

  try {
    const body = (await req.json().catch(() => null)) as VerifyPaymentBody | null;
    const orderId = typeof body?.razorpay_order_id === "string" ? body.razorpay_order_id.trim() : "";
    const paymentId = typeof body?.razorpay_payment_id === "string" ? body.razorpay_payment_id.trim() : "";
    const signature = typeof body?.razorpay_signature === "string" ? body.razorpay_signature.trim() : "";
    const uid = typeof body?.uid === "string" ? body.uid.trim() : "";
    const planId = typeof body?.planId === "string" ? body.planId.trim() : "";

    if (!orderId || orderId.length > MAX_LENGTH
      || !paymentId || paymentId.length > MAX_LENGTH
      || !signature || signature.length > MAX_LENGTH
      || !uid || uid.length > MAX_LENGTH
      || !isValidPlanId(planId)) {
      return NextResponse.json({ error: "Missing or invalid fields" }, { status: 400 });
    }

    const authenticatedUser = await requireUser(req);
    if (!authenticatedUser) {
      return NextResponse.json({ error: "Unauthorized access. Please log in again." }, { status: 401 });
    }
    if (authenticatedUser.uid !== uid) {
      return NextResponse.json({ error: "Account mismatch." }, { status: 403 });
    }

    if (!verifyPaymentSignature(orderId, paymentId, signature)) {
      return NextResponse.json({ error: "Invalid payment signature" }, { status: 400 });
    }

    const result = await activatePremiumForOrder(orderId, paymentId);

    if (result.uid !== uid || result.planId !== planId) {
      return NextResponse.json({ error: "Payment does not match the request" }, { status: 403 });
    }

    const plan = PLANS_BY_ID[planId];
    const amount = plan?.amount ?? 0;

    void recordPayment({
      uid,
      orderId,
      rzpPaymentId: paymentId,
      // Record what Razorpay actually charged (coupon-adjusted), not the
      // list price — admin revenue totals must match the gateway.
      amount: result.amount ?? amount,
      currency: result.currency || "INR",
      planId,
      planName: plan?.label || planId,
      status: "captured",
    });

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Verification failed";
    console.error("Verify payment error:", err);
    return NextResponse.json({ error: errorMsg }, { status: 500 });
  }
}
