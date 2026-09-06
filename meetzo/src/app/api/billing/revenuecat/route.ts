import { NextRequest, NextResponse } from "next/server";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
const INTERNAL_SECRET = process.env.INTERNAL_SECRET || "";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const event = body?.event;
    
    if (!event || !event.app_user_id) {
      return NextResponse.json({ error: "Invalid webhook payload" }, { status: 400 });
    }

    const uid = event.app_user_id;
    const type = event.type;
    const productId = event.product_id;
    
    // RevenueCat event types for new purchases and renewals
    if (type === "INITIAL_PURCHASE" || type === "RENEWAL" || type === "NON_RENEWING_PURCHASE") {
      // If it's a premium entitlement
      if (productId && productId.startsWith("premium_")) {
        const expiresAt = event.expiration_at_ms 
          ? new Date(event.expiration_at_ms).toISOString() 
          : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
          
        await fetch(`${API_URL}/api/internal/user/premium`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-internal-secret": INTERNAL_SECRET,
          },
          body: JSON.stringify({
            uid,
            planTier: productId,
            expiresAt,
            likesRemaining: 99999,
            superLikesRemaining: 5,
            superLikesReset: new Date().toISOString(),
            paymentId: event.id,
          }),
        });
      } 
    }
    
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("RevenueCat Webhook error:", err);
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
