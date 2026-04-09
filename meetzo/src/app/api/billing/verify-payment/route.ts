import { createHmac } from "crypto";

import { NextRequest, NextResponse } from "next/server";
import Razorpay from "razorpay";

import { getPlanById, isPremiumPlan } from "@/shared/meetzo-governance.mjs";
import { activatePremiumPlan, getPendingOrder, rememberPendingOrder } from "@/shared/meetzo-store.mjs";

const razorpayKeyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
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

  let pendingOrder = await getPendingOrder(orderId);

  if (!pendingOrder) {
    if (!razorpayKeyId) {
      return NextResponse.json({ error: "Razorpay key id is missing." }, { status: 503 });
    }

    const razorpay = new Razorpay({
      key_id: razorpayKeyId,
      key_secret: razorpayKeySecret,
    });

    try {
      const order = await razorpay.orders.fetch(orderId);
      const orderUid = typeof order?.notes?.uid === "string" ? order.notes.uid.trim() : "";
      const planId = typeof order?.notes?.planId === "string" ? order.notes.planId.trim() : "";

      if (!orderUid || !isPremiumPlan(planId) || orderUid !== uid) {
        return NextResponse.json({ error: "Order lookup failed for this user." }, { status: 404 });
      }

      const plan = getPlanById(planId);

      if (!plan) {
        return NextResponse.json({ error: "Premium plan no longer exists." }, { status: 404 });
      }

      pendingOrder = await rememberPendingOrder(orderId, {
        uid: orderUid,
        planId,
        amount: typeof order.amount === "number" ? order.amount : plan.amount,
        currency: typeof order.currency === "string" ? order.currency : plan.currency,
        receipt: typeof order.receipt === "string" ? order.receipt : `meetzo-${orderUid.slice(0, 10)}`,
        createdAt: new Date().toISOString(),
      });
    } catch {
      return NextResponse.json({ error: "Order lookup failed for this user." }, { status: 404 });
    }
  }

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
