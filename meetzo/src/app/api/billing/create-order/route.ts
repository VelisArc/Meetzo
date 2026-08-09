import { NextRequest, NextResponse } from "next/server";
import Razorpay from "razorpay";

const planPrices: Record<string, number> = {
  premium_monthly: 9900,
  premium_yearly: 99900,
};

function getRazorpay() {
  return new Razorpay({
    key_id: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "",
    key_secret: process.env.RAZORPAY_KEY_SECRET || "",
  });
}

export async function POST(req: NextRequest) {
  try {
    const { planId, uid } = await req.json();

    if (!planId || !uid) {
      return NextResponse.json({ error: "Missing planId or uid" }, { status: 400 });
    }

    const amount = planPrices[planId];
    if (!amount) {
      return NextResponse.json({ error: "Invalid plan" }, { status: 400 });
    }

    const razorpay = getRazorpay();
    const order = await razorpay.orders.create({
      amount,
      currency: "INR",
      receipt: `meetzo_${uid}_${Date.now()}`,
      notes: { uid, planId },
    });

    return NextResponse.json({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
    });
  } catch (err: any) {
    console.error("Create order error:", err);
    return NextResponse.json({ error: "Failed to create order" }, { status: 500 });
  }
}
