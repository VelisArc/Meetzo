import { getDB } from "./env.js";
import { FREE_DAILY_LIKES } from "../shared/common.js";

type Provider = "razorpay" | "revenuecat";
type Source = { uid: string; provider: Provider; payment_id: string; plan_id: string; expires_at: string;
  provider_transaction_id: string | null;
  prior_expires_at: string | null; prior_plan_id: string | null; prior_source_id: string | null };
export type SubscriptionSnapshot = { plan: string | null; expiry: string | null; source: string | null };

export function recordSubscriptionReview(id: string, uid: string, provider: Provider, planId: string, reason: string): void {
  getDB().raw.prepare(`INSERT OR IGNORE INTO subscription_billing_reviews
    (id,uid,provider,plan_id,reason,created_at) VALUES(?,?,?,?,?,?)`)
    .run(id, uid, provider, planId, reason, new Date().toISOString());
}

function seconds(value: string | null | undefined): number {
  if (!value) return NaN;
  return Date.parse(value.includes("T") ? value : value.replace(" ", "T") + "Z");
}

export function subscriptionSnapshot(uid: string): SubscriptionSnapshot {
  const raw = getDB().raw;
  const p = raw.prepare("SELECT plan_tier,premium_expires_at FROM profiles WHERE uid=?").get(uid) as
    { plan_tier: string | null; premium_expires_at: string | null } | undefined;
  if (!p || !(seconds(p.premium_expires_at) > Date.now())) return { plan: null, expiry: null, source: null };
  const source = raw.prepare("SELECT payment_id,plan_id,expires_at FROM subscription_billing_sources WHERE uid=?")
    .get(uid) as { payment_id: string; plan_id: string; expires_at: string } | undefined;
  return { plan: p.plan_tier, expiry: p.premium_expires_at,
    source: source && source.plan_id === p.plan_tier && seconds(source.expires_at) === seconds(p.premium_expires_at)
      ? source.payment_id : null };
}

function writeSource(source: Source): void {
  getDB().raw.prepare(`INSERT INTO subscription_billing_sources
    (uid,provider,payment_id,plan_id,expires_at,prior_expires_at,prior_plan_id,prior_source_id,provider_transaction_id,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,datetime('now')) ON CONFLICT(uid) DO UPDATE SET provider=excluded.provider,
    payment_id=excluded.payment_id,plan_id=excluded.plan_id,expires_at=excluded.expires_at,
    prior_expires_at=excluded.prior_expires_at,prior_plan_id=excluded.prior_plan_id,prior_source_id=excluded.prior_source_id,
    provider_transaction_id=excluded.provider_transaction_id,updated_at=excluded.updated_at`).run(source.uid, source.provider, source.payment_id, source.plan_id,
    source.expires_at, source.prior_expires_at, source.prior_plan_id, source.prior_source_id, source.provider_transaction_id);
}

export function recordSubscriptionSource(uid: string, provider: Provider, paymentId: string, planId: string,
  expiresAt: string, prior: SubscriptionSnapshot, transactionId: string | null = null): void {
  const source: Source = { uid, provider, payment_id: paymentId, plan_id: planId, expires_at: expiresAt,
    prior_expires_at: prior.expiry, prior_plan_id: prior.plan, prior_source_id: prior.source, provider_transaction_id: transactionId };
  getDB().raw.prepare(`INSERT INTO subscription_billing_grants
    (payment_id,uid,provider,plan_id,expires_at,prior_expires_at,prior_plan_id,prior_source_id,provider_transaction_id) VALUES(?,?,?,?,?,?,?,?,?)`)
    .run(paymentId, uid, provider, planId, expiresAt, prior.expiry, prior.plan, prior.source, transactionId);
  writeSource(source);
}

/** Restore the preceding paid term only when the current grant is unchanged
 * and its predecessor is still captured. Call inside the caller's transaction. */
export function restoreSubscriptionSource(uid: string, provider: Provider, planId: string, paymentId?: string, transactionId?: string): boolean {
  const raw = getDB().raw;
  const source = raw.prepare("SELECT * FROM subscription_billing_sources WHERE uid=? AND provider=? AND plan_id=?")
    .get(uid, provider, planId) as Source | undefined;
  const profile = raw.prepare("SELECT plan_tier,premium_expires_at FROM profiles WHERE uid=?").get(uid) as
    { plan_tier: string; premium_expires_at: string | null } | undefined;
  if (!source || !profile || (paymentId && source.payment_id !== paymentId) ||
      (transactionId && source.provider_transaction_id !== transactionId) ||
      profile.plan_tier !== planId || seconds(profile.premium_expires_at) !== seconds(source.expires_at)) return false;
  let prior: Source | undefined;
  if (seconds(source.prior_expires_at) > Date.now()) {
    if (!source.prior_source_id) return false;
    prior = raw.prepare(`SELECT g.* FROM subscription_billing_grants g JOIN payments p ON p.id=g.payment_id
      WHERE g.payment_id=? AND g.uid=? AND p.status='captured' AND COALESCE(p.entitlement_revoked,0)=0`)
      .get(source.prior_source_id, uid) as Source | undefined;
    if (!prior) return false;
  }
  raw.prepare("DELETE FROM subscription_billing_sources WHERE uid=?").run(uid);
  if (prior) {
    raw.prepare("UPDATE profiles SET plan_tier=?,premium_status='active',premium_expires_at=?,updated_at=? WHERE uid=?")
      .run(prior.plan_id, prior.expires_at, new Date().toISOString(), uid);
    writeSource(prior);
  } else {
    raw.prepare(`UPDATE profiles SET plan_tier='free',premium_status='inactive',premium_expires_at=NULL,
      likes_remaining=?,boost_active=0,boost_expires_at=NULL,updated_at=? WHERE uid=?`).run(FREE_DAILY_LIKES, new Date().toISOString(), uid);
  }
  return true;
}
