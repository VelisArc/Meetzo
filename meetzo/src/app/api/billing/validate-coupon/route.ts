import { NextRequest, NextResponse } from "next/server";
import { validateCoupon } from "@/lib/coupons";
import { PLANS_BY_ID } from "@/lib/plans";
import { rateLimit } from "@/lib/server/rateLimit";
import { corsPreflight } from "@/lib/server/cors";

export async function OPTIONS() {
  return corsPreflight("POST, OPTIONS");
}

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const ipLimit = await rateLimit({ key: `coupon_val_${ip}`, maxRequests: 20, windowMs: 3600000 });
    if (!ipLimit.allowed) {
      return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429 });
    }

    const body = (await req.json().catch(() => null)) as { code?: string; planId?: string } | null;
    const code = (body?.code || "").trim();
    const planId = (body?.planId || "").trim();

    if (!code) {
      return NextResponse.json({ valid: false, error: "Please provide a coupon code." }, { status: 400 });
    }

    const plan = planId ? PLANS_BY_ID[planId] : undefined;
    const result = validateCoupon(code, plan?.type, plan?.amount);

    if (!result.valid) {
      return NextResponse.json({ valid: false, error: result.error || "Invalid coupon." }, { status: 200 });
    }

    let discountedAmountPaise: number | undefined;
    let baseAmountPaise: number | undefined;

    if (plan) {
      baseAmountPaise = plan.amount;
      const discount = result.discountPercent || 0;
      discountedAmountPaise = Math.round(baseAmountPaise * Math.max(0, 1 - discount / 100));
    }

    return NextResponse.json({
      valid: true,
      code: result.code,
      discountPercent: result.discountPercent,
      description: result.description,
      baseAmountPaise,
      discountedAmountPaise,
    });
  } catch (err) {
    console.error("Validate coupon error:", err);
    return NextResponse.json({ valid: false, error: "Validation failed." }, { status: 500 });
  }
}





