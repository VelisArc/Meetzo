import { NextRequest, NextResponse } from "next/server";
import { getRazorpayServer, isRazorpayConfigured } from "@/lib/billing";
import { getPlanAmountCents, isValidPlanId, PLANS_BY_ID } from "@/lib/plans";
import { validateCoupon, calculateDiscountedAmount } from "@/lib/coupons";
import { rateLimit } from "@/lib/server/rateLimit";
import { requireUser } from "@/lib/server/requireUser";
import { corsPreflight } from "@/lib/server/cors";

export async function OPTIONS() {
  return corsPreflight("POST, OPTIONS");
}

interface CreateOrderBody {
  planId?: unknown;
  uid?: unknown;
  couponCode?: unknown;
}

const MAX_UID_LENGTH = 128;

export async function POST(req: NextRequest) {
  if (!isRazorpayConfigured()) {
    return NextResponse.json(
      { error: "Razorpay billing is not configured on the server. Please verify RAZORPAY_KEY_SECRET and NEXT_PUBLIC_RAZORPAY_KEY_ID." },
      { status: 503 }
    );
  }

  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const ipLimit = await rateLimit({ key: `billing_create_${ip}`, maxRequests: 10, windowMs: 3600000 });
    if (!ipLimit.allowed) {
      return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429 });
    }

    const body = (await req.json().catch(() => null)) as CreateOrderBody | null;
    const planId = typeof body?.planId === "string" ? body.planId.trim() : "";
    const uid = typeof body?.uid === "string" ? body.uid.trim() : "";
    const couponCode = typeof body?.couponCode === "string" ? body.couponCode.trim().toUpperCase() : "";

    if (!uid || uid.length > MAX_UID_LENGTH) {
      return NextResponse.json({ error: "Invalid account." }, { status: 400 });
    }
    if (!isValidPlanId(planId)) {
      return NextResponse.json({ error: "Invalid plan." }, { status: 400 });
    }

    const authenticatedUser = await requireUser(req);
    if (!authenticatedUser) {
      return NextResponse.json({ error: "Unauthorized access. Please log in again." }, { status: 401 });
    }
    if (authenticatedUser.uid !== uid) {
      return NextResponse.json({ error: "Account mismatch." }, { status: 403 });
    }

    const baseAmount = getPlanAmountCents(planId);
    if (baseAmount == null) {
      return NextResponse.json({ error: "Invalid plan." }, { status: 400 });
    }

    const plan = PLANS_BY_ID[planId];
    let finalAmount = baseAmount;
    let appliedDiscount = 0;
    let validCouponCode = "";

    if (couponCode) {
      const couponCheck = validateCoupon(couponCode, plan?.type, baseAmount);
      // Never silently charge full price for a coupon the user believes is
      // applied — reject the order and let the UI show the reason.
      if (!couponCheck.valid || !couponCheck.discountPercent) {
        return NextResponse.json(
          { error: couponCheck.error || "This promo code is no longer valid." },
          { status: 400 }
        );
      }
      appliedDiscount = couponCheck.discountPercent;
      validCouponCode = couponCheck.code || couponCode;
      finalAmount = calculateDiscountedAmount(baseAmount, appliedDiscount);
    }

    const razorpay = getRazorpayServer();
    const receipt = `meetzo_${uid}_${Date.now()}`.slice(0, 40);
    const notes: Record<string, string | number> = {
      uid,
      planId,
    };
    if (validCouponCode) notes.couponCode = validCouponCode;
    if (appliedDiscount) notes.discountPercent = appliedDiscount;

    const order = (await razorpay.orders.create({
      amount: finalAmount,
      currency: "INR",
      receipt,
      notes,
    })) as { id: string; amount: number; currency: string };

    return NextResponse.json({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      discountPercent: appliedDiscount,
      couponCode: validCouponCode,
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Failed to create order";
    console.error("Create order error:", err);
    return NextResponse.json({ error: errorMsg }, { status: 500 });
  }
}
