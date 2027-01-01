/**
 * Self-test for the payment surface: the signature gate and the coupon
 * catalogue (src/server/billing.ts, src/server/adminEcosystem.ts).
 *
 * Why this exists now: the PayU hosted checkout was removed, and with it the
 * only test that covered a payment signature. That left the Razorpay
 * signature — the gate that decides whether a client's "I paid" claim grants a
 * plan — with no coverage at all. It also guards the coupon catalogue, which
 * is the other place where the amount charged and the amount previewed can
 * disagree.
 *
 *   npm run test:payment-surface   (tsx, no network, no database server)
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
const { validateCouponFromDb } = await import("../src/server/adminEcosystem.js");
const { D1DatabaseAdapter } = await import("../src/db/d1.js");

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

// ---------------------------------------------------------------------------
// The signature gate.
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// The routes that remain.
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// The coupon catalogue.
//
// The database is the catalogue. The console creates, changes, pauses and
// deletes coupons, and what it does has to be what the buyer gets.
// ---------------------------------------------------------------------------

function couponDb() {
  const db = new D1DatabaseAdapter(":memory:");
  db.raw.exec(`
    create table admin_coupons (
      code text primary key,
      discount_percent integer not null,
      description text not null default '',
      min_amount_paise integer,
      plan_types text,
      expires_at text,
      active integer not null default 1,
      created_by text,
      created_at text not null,
      updated_at text not null
    );
  `);
  return db;
}

{
  const db = couponDb();
  const now = new Date().toISOString();
  const insert = (sql: string, ...vals: unknown[]) => db.prepare(sql).bind(...vals).run();

  insert(
    `insert into admin_coupons (code, discount_percent, description, min_amount_paise, plan_types, expires_at, active, created_by, created_at, updated_at)
     values ('SAVE30', 30, '30% off', null, null, null, 1, 'admin', ?, ?)`,
    now,
    now,
  );

  await check("a coupon in the catalogue is accepted", async () => {
    const result = await validateCouponFromDb(db as never, "save30", "subscription", 10000);
    assert.equal(result.valid, true);
    assert.equal(result.discountPercent, 30);
  });

  await check("a coupon that is not in the catalogue is rejected", async () => {
    const result = await validateCouponFromDb(db as never, "NOPE", "subscription", 10000);
    assert.equal(result.valid, false);
  });

  await check("a deleted coupon stops working", async () => {
    // The console's delete button removes the row. It used to leave the
    // static catalogue to hand the same discount straight back, so the button
    // was a no-op for any code the static copy knew.
    const scratch = couponDb();
    const stamp = new Date().toISOString();
    scratch.prepare(
      `insert into admin_coupons (code, discount_percent, description, min_amount_paise, plan_types, expires_at, active, created_by, created_at, updated_at)
       values ('WELCOME2026', 20, '20% off', null, null, null, 1, 'admin', ?, ?)`,
    ).bind(stamp, stamp).run();

    const before = await validateCouponFromDb(scratch as never, "WELCOME2026", "subscription", 10000);
    assert.equal(before.valid, true, "the seeded coupon should work");

    scratch.prepare("delete from admin_coupons where code = ?").bind("WELCOME2026").run();

    const after = await validateCouponFromDb(scratch as never, "WELCOME2026", "subscription", 10000);
    assert.equal(after.valid, false, "a deleted coupon must not still discount");
    scratch.close();
  });

  await check("a paused coupon is rejected", async () => {
    const scratch = couponDb();
    const stamp = new Date().toISOString();
    scratch.prepare(
      `insert into admin_coupons (code, discount_percent, description, min_amount_paise, plan_types, expires_at, active, created_by, created_at, updated_at)
       values ('PAUSED', 50, 'half off', null, null, null, 0, 'admin', ?, ?)`,
    ).bind(stamp, stamp).run();
    const result = await validateCouponFromDb(scratch as never, "PAUSED", "subscription", 10000);
    assert.equal(result.valid, false);
    scratch.close();
  });

  await check("an expired coupon is rejected", async () => {
    const scratch = couponDb();
    const stamp = new Date().toISOString();
    scratch.prepare(
      `insert into admin_coupons (code, discount_percent, description, min_amount_paise, plan_types, expires_at, active, created_by, created_at, updated_at)
       values ('OLD', 50, 'half off', null, null, '2020-01-01T00:00:00.000Z', 1, 'admin', ?, ?)`,
    ).bind(stamp, stamp).run();
    const result = await validateCouponFromDb(scratch as never, "OLD", "subscription", 10000);
    assert.equal(result.valid, false);
    scratch.close();
  });

  await check("a coupon below its minimum purchase is rejected", async () => {
    const scratch = couponDb();
    const stamp = new Date().toISOString();
    scratch.prepare(
      `insert into admin_coupons (code, discount_percent, description, min_amount_paise, plan_types, expires_at, active, created_by, created_at, updated_at)
       values ('BIG', 50, 'half off', 50000, null, null, 1, 'admin', ?, ?)`,
    ).bind(stamp, stamp).run();
    assert.equal((await validateCouponFromDb(scratch as never, "BIG", "subscription", 1000)).valid, false);
    assert.equal((await validateCouponFromDb(scratch as never, "BIG", "subscription", 50000)).valid, true);
    scratch.close();
  });

  await check("a coupon limited to one plan type is rejected for the other", async () => {
    const scratch = couponDb();
    const stamp = new Date().toISOString();
    scratch.prepare(
      `insert into admin_coupons (code, discount_percent, description, min_amount_paise, plan_types, expires_at, active, created_by, created_at, updated_at)
       values ('SUBONLY', 50, 'half off', null, '["subscription"]', null, 1, 'admin', ?, ?)`,
    ).bind(stamp, stamp).run();
    assert.equal((await validateCouponFromDb(scratch as never, "SUBONLY", "consumable", 10000)).valid, false);
    assert.equal((await validateCouponFromDb(scratch as never, "SUBONLY", "subscription", 10000)).valid, true);
    scratch.close();
  });

  await check("an empty code is rejected", async () => {
    const result = await validateCouponFromDb(db as never, "   ", "subscription", 10000);
    assert.equal(result.valid, false);
  });

  await check("the static catalogue is the fallback only when the table is missing", async () => {
    // No admin_coupons table at all - the migration has not run yet. The
    // static catalogue is the only answer available, so it answers.
    const bare = new D1DatabaseAdapter(":memory:");
    const originalNow = Date.now;
    try {
      Date.now = () => Date.parse("2026-12-31T23:59:58.000Z");
      const result = await validateCouponFromDb(bare as never, "WELCOME2026", "subscription", 10000);
      assert.equal(result.valid, true);
      assert.equal(result.discountPercent, 20);
      Date.now = () => Date.parse("2027-01-01T00:00:00.000Z");
      const expired = await validateCouponFromDb(bare as never, "WELCOME2026", "subscription", 10000);
      assert.equal(expired.valid, false, "expired welcome coupon must stay expired");
    } finally {
      Date.now = originalNow;
      bare.close();
    }
  });

  db.close();
}

console.log(`\npayment-surface: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
