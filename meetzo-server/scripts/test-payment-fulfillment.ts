import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";

const directory = mkdtempSync(join(tmpdir(), "meetzo-fulfillment-"));
process.env.DB_PATH = join(directory, "test.sqlite");
process.env.DATA_DIR = directory;

try {
  const { runMigrations } = await import("../src/migrate.js");
  runMigrations(process.env.DB_PATH);
  const db = new Database(process.env.DB_PATH);
  try {
    db.prepare("INSERT INTO profiles (uid, super_likes_remaining) VALUES ('owner', 0)").run();
  } finally {
    db.close();
  }
  const { fulfillRazorpayPayment, notifyPlan, revokePlanEntitlements } = await import("../src/server/billing.js");
  const { getDB, closeDB } = await import("../src/server/env.js");
  const payment = { uid: "owner", orderId: "order", paymentId: "payment", planId: "pack_superlikes_5", amount: 4900, currency: "INR" };
  try {
    const attempts = await Promise.all([fulfillRazorpayPayment(payment), fulfillRazorpayPayment(payment)]);
    assert.equal(attempts.filter(Boolean).length, 1);
    const profile = await getDB().prepare("SELECT super_likes_remaining FROM profiles WHERE uid='owner'")
      .first<{ super_likes_remaining: number }>();
    assert.equal(profile?.super_likes_remaining, 5);
    await assert.rejects(() => fulfillRazorpayPayment({ ...payment, paymentId: "invalid", planId: "missing" }));
    const claim = await getDB().prepare("SELECT payment_id FROM payment_fulfillments WHERE payment_id='invalid'").first();
    const ledger = await getDB().prepare("SELECT id FROM payments WHERE rzp_payment_id='invalid'").first();
    assert.equal(claim, null);
    assert.equal(ledger, null);
    await getDB().prepare("DELETE FROM notifications WHERE uid='owner' AND category='billing'").run();
    await getDB().prepare("UPDATE payments SET status='refunded' WHERE rzp_payment_id='payment'").run();
    await notifyPlan("owner", payment.planId, payment.paymentId, "2027-01-01T00:00:00Z");
    const stale = await getDB().prepare("SELECT COUNT(*) AS n FROM notifications WHERE uid='owner' AND category='billing'").first<{ n: number }>();
    assert.equal(stale?.n, 0, "refunded purchases must not generate delayed activation notifications");
    const subscription = { ...payment, planId: "premium_monthly", orderId: "sub-order", paymentId: "sub-one" };
    assert.equal(await fulfillRazorpayPayment(subscription), true);
    const first = await getDB().prepare("SELECT premium_expires_at FROM profiles WHERE uid='owner'").first<{ premium_expires_at: string }>();
    assert.equal(await fulfillRazorpayPayment({ ...subscription, orderId: "sub-order-2", paymentId: "sub-two" }), true);
    const older = await revokePlanEntitlements("owner", "premium_monthly", { paymentRowId: "sub-order_sub-one" });
    assert.equal(older.skipped, "subscription_source_requires_review");
    await getDB().prepare("UPDATE payments SET status='refunded' WHERE id='sub-order-2_sub-two'").run();
    const latest = await revokePlanEntitlements("owner", "premium_monthly", { paymentRowId: "sub-order-2_sub-two" });
    assert.equal(latest.subscriptionRevoked, true);
    const restored = await getDB().prepare("SELECT premium_expires_at FROM profiles WHERE uid='owner'").first<{ premium_expires_at: string }>();
    assert.equal(restored?.premium_expires_at, first?.premium_expires_at);
    const final = await revokePlanEntitlements("owner", "premium_monthly", { paymentRowId: "sub-order_sub-one" });
    assert.equal(final.subscriptionRevoked, true);
    console.log("payment fulfillment: duplicate and rollback checks passed");
  } finally {
    closeDB();
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
