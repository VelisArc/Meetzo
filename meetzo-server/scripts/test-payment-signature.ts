/**
 * Self-test for the payment signature gate (src/server/billing.ts).
 *
 * Why this exists now: the PayU hosted checkout was removed, and with it the
 * only test that covered a payment signature. That left the Razorpay
 * signature — the thing that decides whether a client's "I paid" claim is
 * allowed to grant a plan — with no coverage at all. This is that coverage.
 *
 * It also guards the removal itself: the PayU routes must not come back.
 *
 *   npm run test:payment-signature   (tsx, no network, no database)
 *
 * The secrets are read at module load, so they are set before the module is
 * imported.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";

process.env.RAZORPAY_KEY_SECRET = "test-razorpay-key-secret";
process.env.RAZORPAY_WEBHOOK_SECRET = "test-razorpay-webhook-secret";

const { verifyPaymentSignature, verifyWebhookSignature, registerBillingRoutes } =
  await import("../src/server/billing.js");

const KEY_SECRET = "test-razorpay-key-secret";
const WEBHOOK_SECRET = "test-razorpay-webhook-secret";

const sign = (secret: string, payload: string) =>
  crypto.createHmac("sha256", secret).update(payload).digest("hex");

let passed = 0;
let failed = 0;

async function check(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${name} — ${err instanceof Error ? err.message : String(err)}`);
  }
}

await check("a genuine payment signature is accepted", () => {
  const signature = sign(KEY_SECRET, "order_1|pay_1");
  assert.equal(verifyPaymentSignature("order_1", "pay_1", signature), true);
});

await check("a signature made with the wrong secret is rejected", () => {
  const signature = sign("not-the-secret", "order_1|pay_1");
  assert.equal(verifyPaymentSignature("order_1", "pay_1", signature), false);
});

await check("a signature for another order is rejected", () => {
  const signature = sign(KEY_SECRET, "order_2|pay_1");
  assert.equal(verifyPaymentSignature("order_1", "pay_1", signature), false);
});

await check("a signature for another payment is rejected", () => {
  const signature = sign(KEY_SECRET, "order_1|pay_2");
  assert.equal(verifyPaymentSignature("order_1", "pay_1", signature), false);
});

await check("swapping the order and the payment is rejected", () => {
  // The signature covers `orderId|paymentId`, so the pair cannot be swapped
  // to make one order pay for another payment.
  const signature = sign(KEY_SECRET, "pay_1|order_1");
  assert.equal(verifyPaymentSignature("order_1", "pay_1", signature), false);
});

await check("an empty signature is rejected", () => {
  assert.equal(verifyPaymentSignature("order_1", "pay_1", ""), false);
});

await check("a truncated signature is rejected", () => {
  const signature = sign(KEY_SECRET, "order_1|pay_1");
  assert.equal(verifyPaymentSignature("order_1", "pay_1", signature.slice(0, 10)), false);
});

await check("a non-hex signature is rejected", () => {
  assert.equal(verifyPaymentSignature("order_1", "pay_1", "z".repeat(64)), false);
});

await check("a genuine webhook signature is accepted", () => {
  const body = JSON.stringify({ event: "payment.captured", payload: { id: { id: "pay_9" } } });
  assert.equal(verifyWebhookSignature(body, sign(WEBHOOK_SECRET, body)), true);
});

await check("a webhook signature for another body is rejected", () => {
  const body = JSON.stringify({ event: "payment.captured" });
  const other = JSON.stringify({ event: "refund.processed" });
  assert.equal(verifyWebhookSignature(body, sign(WEBHOOK_SECRET, other)), false);
});

await check("a tampered webhook body is rejected", () => {
  const body = JSON.stringify({ event: "payment.captured", amount: 100 });
  const signature = sign(WEBHOOK_SECRET, body);
  const tampered = JSON.stringify({ event: "payment.captured", amount: 1 });
  assert.equal(verifyWebhookSignature(tampered, signature), false);
});

await check("the PayU routes do not come back", async () => {
  const { Hono } = await import("hono");
  const app = new Hono();
  registerBillingRoutes(app as never);
  const paths = app.routes.map((r) => r.path);
  const payu = paths.filter((p) => p.toLowerCase().includes("payu"));
  assert.deepEqual(payu, [], `PayU routes are registered again: ${payu.join(", ")}`);
});

await check("the payment routes that remain are the ones we expect", async () => {
  const { Hono } = await import("hono");
  const app = new Hono();
  registerBillingRoutes(app as never);
  const paths = app.routes.map((r) => r.path).sort();
  assert.deepEqual(paths, [
    "/api/billing/create-order",
    "/api/billing/providers",
    "/api/billing/revenuecat/webhook",
    "/api/billing/validate-coupon",
    "/api/billing/verify-payment",
    "/api/billing/webhook",
  ]);
});

console.log(`\npayment-signature: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
