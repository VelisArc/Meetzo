import { NextRequest, NextResponse } from "next/server";
import Razorpay from "razorpay";

import { getPlanById, isPremiumPlan } from "@/shared/meetzo-governance.mjs";
import { rememberPendingOrder } from "@/shared/meetzo-store.mjs";

const razorpayKeyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
const razorpayKeySecret = process.env.RAZORPAY_KEY_SECRET;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const uid = typeof body?.uid === "string" ? body.uid.trim() : "";
    const planId = typeof body?.planId === "string" ? body.planId.trim() : "";

    if (!uid || !isPremiumPlan(planId)) {
      return NextResponse.json({ error: "Unsupported billing request." }, { status: 400 });
    }

    if (!razorpayKeyId || !razorpayKeySecret) {
      return NextResponse.json(
        { error: "Razorpay keys are missing. Add NEXT_PUBLIC_RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET." },
        { status: 503 },
      );
    }

    const plan = getPlanById(planId);

    if (!plan) {
      return NextResponse.json({ error: "Plan not found." }, { status: 404 });
    }

    const razorpay = new Razorpay({
      key_id: razorpayKeyId,
      key_secret: razorpayKeySecret,
    });

    const receipt = `meetzo-${uid.slice(0, 10)}-${Date.now().toString().slice(-8)}`;
    const order = await razorpay.orders.create({
      amount: plan.amount,
      currency: plan.currency,
      receipt,
      notes: {
        uid,
        planId,
      },
    });

    await rememberPendingOrder(order.id, {
      uid,
      planId,
      amount: plan.amount,
      currency: plan.currency,
      receipt,
      createdAt: new Date().toISOString(),
    });

    return NextResponse.json({
      ok: true,
      keyId: razorpayKeyId,
      plan,
      order,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to create a Razorpay order right now." },
      { status: 500 },
    );
  }
}
