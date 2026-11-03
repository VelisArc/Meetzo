// Coupon catalogue shared by the VM API. Keep this in sync with
// meetzo-web/src/lib/coupons.ts so the client preview and the charged amount
// always agree.

export interface Coupon {
  code: string;
  discountPercent: number;
  description: string;
  minAmountPaise?: number;
  applicablePlanTypes?: ("subscription" | "consumable")[];
  expiresAt?: string;
  active: boolean;
}

export const VALID_COUPONS: Record<string, Coupon> = {
  WELCOME2026: {
    code: "WELCOME2026",
    discountPercent: 20,
    description: "20% off on all plans and packs",
    expiresAt: "2026-12-31T23:59:59.000Z",
    active: true,
  },
};

export interface CouponValidationResult {
  valid: boolean;
  code?: string;
  discountPercent?: number;
  description?: string;
  error?: string;
}

export function validateCoupon(
  code: string,
  planType?: "subscription" | "consumable",
  amountPaise?: number
): CouponValidationResult {
  const normalized = (code || "").trim().toUpperCase();
  if (!normalized) {
    return { valid: false, error: "Please enter a promo code." };
  }

  const coupon = VALID_COUPONS[normalized];
  if (!coupon || !coupon.active) {
    return { valid: false, error: "Invalid or expired promo code." };
  }

  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < Date.now()) {
    return { valid: false, error: "This promo code has expired." };
  }

  if (planType && coupon.applicablePlanTypes && !coupon.applicablePlanTypes.includes(planType)) {
    return { valid: false, error: "This promo code is only valid for subscriptions." };
  }

  if (
    typeof amountPaise === "number" &&
    typeof coupon.minAmountPaise === "number" &&
    amountPaise < coupon.minAmountPaise
  ) {
    return {
      valid: false,
      error: `This promo code requires a minimum purchase of ₹${Math.ceil(coupon.minAmountPaise / 100)}.`,
    };
  }

  return {
    valid: true,
    code: coupon.code,
    discountPercent: coupon.discountPercent,
    description: coupon.description,
  };
}

export function calculateDiscountedAmount(baseAmountPaise: number, discountPercent: number): number {
  if (discountPercent <= 0) return baseAmountPaise;
  const multiplier = Math.max(0, 1 - discountPercent / 100);
  return Math.round(baseAmountPaise * multiplier);
}
