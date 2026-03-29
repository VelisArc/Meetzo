import { createHmac } from "crypto";

import { NextRequest, NextResponse } from "next/server";

import { activatePremiumPlan, getPendingOrder } from "@/shared/meetzo-store.mjs";

const razorpayKeySecret = process.env.RAZORPAY_KEY_SECRET;

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const uid = typeof body?.uid === "string" ? body.uid.trim() : "";
  const orderId = typeof body?.razorpay_order_id === "string" ? body.razorpay_order_id.trim() : "";
  const paymentId = typeof body?.razorpay_payment_id === "string" ? body.razorpay_payment_id.trim() : "";
  const signature = typeof body?.razorpay_signature === "string" ? body.razorpay_signature.trim() : "";

  if (!uid || !orderId || !paymentId || !signature) {
    return NextResponse.json({ error: "Incomplete payment verification payload." }, { status: 400 });
  }

  if (!razorpayKeySecret) {
    return NextResponse.json({ error: "Razorpay secret is missing." }, { status: 503 });
  }

  const pendingOrder = await getPendingOrder(orderId);

  if (!pendingOrder || pendingOrder.uid !== uid) {
    return NextResponse.json({ error: "Order lookup failed for this user." }, { status: 404 });
  }

  const expectedSignature = createHmac("sha256", razorpayKeySecret).update(`${orderId}|${paymentId}`).digest("hex");

  if (expectedSignature !== signature) {
    return NextResponse.json({ error: "Payment signature verification failed." }, { status: 400 });
  }

  const activated = await activatePremiumPlan(orderId, paymentId);

  return NextResponse.json({
    ok: true,
    message: "Premium plan activated successfully.",
    patch: activated.state,
    planId: activated.planId,
  });
}
