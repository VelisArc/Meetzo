import { NextRequest, NextResponse } from "next/server";
import { isRazorpayConfigured, isWebhookConfigured, verifyWebhookSignature, activatePremiumForOrder, deactivatePremiumForOrder } from "@/lib/billing";
import { recordPayment } from "@/lib/server/workerInternal";

interface RazorpayWebhookEvent {
  event?: string;
  payload?: {
    payment?: {
      entity?: {
        order_id?: string;
        id?: string;
        amount?: number;
        currency?: string;
        status?: string;
        notes?: { uid?: string; planId?: string };
      };
    };
  };
}

export async function POST(req: NextRequest) {
  if (!isRazorpayConfigured() || !isWebhookConfigured()) {
    return NextResponse.json({ error: "Webhook billing is not configured." }, { status: 503 });
  }

  try {
    const rawBody = await req.text();
    const signature = req.headers.get("X-Razorpay-Signature") || "";

    if (!verifyWebhookSignature(rawBody, signature)) {
      return NextResponse.json({ error: "Invalid webhook signature" }, { status: 400 });
    }

    let event: RazorpayWebhookEvent;
    try {
      event = JSON.parse(rawBody) as RazorpayWebhookEvent;
    } catch {
      return NextResponse.json({ ok: true });
    }

    const paymentEntity = event.payload?.payment?.entity;
    const orderId = paymentEntity?.order_id;

    if (orderId && event.event === "payment.captured" && paymentEntity?.id) {
      try {
        await activatePremiumForOrder(orderId, paymentEntity?.id || "");
        const uid = paymentEntity?.notes?.uid || "";
        const planId = paymentEntity?.notes?.planId || "";
        if (uid && planId) {
          void recordPayment({
            uid,
            orderId,
            rzpPaymentId: paymentEntity?.id,
            amount: paymentEntity?.amount || 0,
            currency: paymentEntity?.currency || "INR",
            planId,
            planName: planId,
            status: "captured",
          });
        }
      } catch (err) {
        // Returning 200 here would permanently lose a paid order after a
        // transient backend failure. Let Razorpay retry the delivery.
        console.error("Webhook activation failed:", err);
        return NextResponse.json({ error: "Activation failed" }, { status: 500 });
      }
    }

    // Refunds / failures revoke premium so pay-then-refund cannot keep it.
    if (orderId && (event.event === "payment.refunded" || event.event === "payment.failed") && paymentEntity?.id) {
      try {
        const uid = paymentEntity?.notes?.uid || "";
        const planId = paymentEntity?.notes?.planId || "";
        if (uid) await deactivatePremiumForOrder(uid, paymentEntity?.id);
        if (uid && planId) {
          void recordPayment({
            uid,
            orderId,
            rzpPaymentId: paymentEntity?.id,
            amount: paymentEntity?.amount || 0,
            currency: paymentEntity?.currency || "INR",
            planId,
            planName: planId,
            status: event.event === "payment.refunded" ? "refunded" : "failed",
          });
        }
      } catch (err) {
        console.error("Webhook deactivation failed:", err);
        return NextResponse.json({ error: "Deactivation failed" }, { status: 500 });
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Webhook error:", err);
    return NextResponse.json({ error: "Webhook failed" }, { status: 500 });
  }
}
