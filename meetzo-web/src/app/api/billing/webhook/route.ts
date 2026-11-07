import { NextRequest, NextResponse } from "next/server";
import {
  isRazorpayConfigured,
  isWebhookConfigured,
  verifyWebhookSignature,
  activatePremiumForOrder,
  clawbackConsumablePack,
  deactivatePremiumForOrder,
  getRazorpayServer,
} from "@/lib/billing";
import { PLANS_BY_ID } from "@/lib/plans";
import { recordPayment } from "@/lib/server/workerInternal";

interface RazorpayPaymentEntity {
  order_id?: string;
  id?: string;
  amount?: number;
  amount_refunded?: number;
  currency?: string;
  status?: string;
  notes?: { uid?: string; planId?: string };
}

interface RazorpayWebhookEvent {
  event?: string;
  payload?: {
    payment?: { entity?: RazorpayPaymentEntity };
    refund?: {
      entity?: {
        id?: string;
        payment_id?: string;
        amount?: number;
        status?: string;
      };
    };
  };
}

interface ResolvedPayment extends RazorpayPaymentEntity {
  order_id?: string;
  uid?: string;
  planId?: string;
  // resolvePayment always normalises these before returning.
  amount: number;
  currency: string;
}

/**
 * Resolves order metadata for a payment. Refund events only carry the
 * payment id, so the order (which holds uid/planId notes) is fetched.
 */
async function resolvePayment(paymentId: string, known?: RazorpayPaymentEntity): Promise<ResolvedPayment> {
  const razorpay = getRazorpayServer();
  const payment = (known?.order_id
    ? known
    : ((await razorpay.payments.fetch(paymentId)) as RazorpayPaymentEntity)) as RazorpayPaymentEntity;

  let uid = payment.notes?.uid || "";
  let planId = payment.notes?.planId || "";
  let amount = payment.amount || 0;
  let currency = payment.currency || "INR";

  const orderId = payment.order_id || "";
  if ((!uid || !planId) && orderId) {
    const order = (await razorpay.orders.fetch(orderId)) as {
      amount?: number;
      currency?: string;
      notes?: { uid?: string; planId?: string };
    };
    uid = uid || order?.notes?.uid || "";
    planId = planId || order?.notes?.planId || "";
    amount = amount || order?.amount || 0;
    currency = currency || order?.currency || "INR";
  }
  return { ...payment, order_id: orderId, uid, planId, amount, currency };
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
    const refundEntity = event.payload?.refund?.entity;

    // ── Successful capture: grant the plan ─────────────────────────────
    if (event.event === "payment.captured" && paymentEntity?.order_id && paymentEntity?.id) {
      try {
        // Payment notes are usually empty — uid/planId live on the order.
        // Resolve before recording so the admin ledger never loses a sale.
        const resolved = await resolvePayment(paymentEntity.id, paymentEntity);
        await activatePremiumForOrder(paymentEntity.order_id, paymentEntity.id);
        if (resolved.uid && resolved.planId) {
          await recordPayment({
            uid: resolved.uid,
            orderId: paymentEntity.order_id,
            rzpPaymentId: paymentEntity.id,
            amount: resolved.amount,
            currency: resolved.currency,
            planId: resolved.planId,
            planName: resolved.planId,
            status: "captured",
          });
        }
      } catch (err) {
        // Returning 200 here would permanently lose a paid order after a
        // transient backend failure. Let Razorpay retry the delivery.
        console.error("Webhook activation failed:", err);
        return NextResponse.json({ error: "Activation failed" }, { status: 500 });
      }
      return NextResponse.json({ ok: true });
    }

    // ── Manual-capture accounts: capture, then wait for the captured event ─
    if (event.event === "payment.authorized" && paymentEntity?.id) {
      if (!paymentEntity.amount || !paymentEntity.currency) {
        return NextResponse.json({ error: "Missing amount/currency" }, { status: 400 });
      }
      try {
        await getRazorpayServer().payments.capture(
          paymentEntity.id,
          paymentEntity.amount,
          paymentEntity.currency
        );
      } catch (err) {
        // Already captured / auto-capture account — Razorpay still delivers
        // payment.captured for the real grant. Don't retry forever.
        console.warn("Authorized payment capture skipped:", err instanceof Error ? err.message : err);
      }
      return NextResponse.json({ ok: true });
    }

    // ── Failed attempt: record only, never revoke an active plan ───────
    if (event.event === "payment.failed" && paymentEntity?.id) {
      const uid = paymentEntity.notes?.uid || "";
      const planId = paymentEntity.notes?.planId || "";
      if (uid && planId && paymentEntity.order_id) {
        try {
          await recordPayment({
            uid,
            orderId: paymentEntity.order_id,
            rzpPaymentId: paymentEntity.id,
            amount: paymentEntity.amount || 0,
            currency: paymentEntity.currency || "INR",
            planId,
            planName: planId,
            status: "failed",
          });
        } catch (err) {
          console.error("Failed payment record error:", err);
        }
      }
      return NextResponse.json({ ok: true });
    }

    // ── Refunds: revoke only a fully refunded subscription ─────────────
    if (
      (event.event === "refund.processed" || event.event === "refund.created") &&
      refundEntity?.payment_id
    ) {
      let payment: ResolvedPayment;
      try {
        payment = await resolvePayment(refundEntity.payment_id, paymentEntity);
      } catch (err) {
        // Razorpay retries on 5xx — better to retry than to lose the refund.
        console.error("Refund resolve failed:", err);
        return NextResponse.json({ error: "Refund resolve failed" }, { status: 500 });
      }

      const plan = payment.planId ? PLANS_BY_ID[payment.planId] : undefined;
      const refundedTotal =
        typeof payment.amount_refunded === "number" && payment.amount_refunded > 0
          ? payment.amount_refunded
          : refundEntity.amount || 0;
      const fullyRefunded = payment.amount > 0 && refundedTotal >= payment.amount;
      // refund.created can precede the money movement; only record it.
      const processed = event.event === "refund.processed";

      if (payment.uid && payment.planId && payment.order_id && processed) {
        try {
          // Refund gets its own ledger row with a negative amount so the
          // original capture stays intact and net revenue is correct. Keying
          // it by the capture id would overwrite the sale and null paid_at.
          await recordPayment({
            uid: payment.uid,
            orderId: payment.order_id,
            rzpPaymentId: refundEntity.id || `${refundEntity.payment_id}_refund`,
            amount: -Math.abs(refundEntity.amount || refundedTotal),
            currency: payment.currency || "INR",
            planId: payment.planId,
            planName: payment.planId,
            status: fullyRefunded ? "refunded" : "partially_refunded",
          });
        } catch (err) {
          console.error("Refund record error:", err);
        }
      }

      // Consumable packs never granted a tier — deactivating would wipe an
      // unrelated active subscription. Any refund of a consumable takes its
      // credits back; only full refunds of subscriptions revoke premium.
      if (processed && plan?.type === "consumable" && payment.uid && payment.planId) {
        try {
          await clawbackConsumablePack(payment.uid, payment.planId);
        } catch (err) {
          console.error("Webhook consumable clawback failed:", err);
          return NextResponse.json({ error: "Consumable clawback failed" }, { status: 500 });
        }
      }
      if (processed && fullyRefunded && plan?.type === "subscription" && payment.uid) {
        try {
          await deactivatePremiumForOrder(payment.uid, refundEntity.payment_id, payment.planId);
        } catch (err) {
          console.error("Webhook deactivation failed:", err);
          return NextResponse.json({ error: "Deactivation failed" }, { status: 500 });
        }
      }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Webhook error:", err);
    return NextResponse.json({ error: "Webhook failed" }, { status: 500 });
  }
}
