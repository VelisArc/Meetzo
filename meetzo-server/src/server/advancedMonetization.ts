/**
 * Advanced Monetization Engine
 * 
 * Comprehensive monetization platform with:
 * - Dynamic pricing & revenue optimization
 * - Subscription management (tiers, trials, upgrades/downgrades)
 * - Marketplace for digital goods & services
 * - Creator economy (tips, paid content, subscriptions)
 * - Advertising platform (native, programmatic, sponsored)
 * - Virtual currency & wallet system
 * - Promotions, coupons & loyalty programs
 * - Revenue analytics & forecasting
 * - Payment orchestration (multi-provider)
 * - Tax compliance & regulatory reporting
 */

import type { Context } from "hono";
import crypto from "node:crypto";
import { getDB, checkRateLimit, json, err, type AppVariables, type D1DatabaseAdapter } from "./env.js";
import { nowIso } from "../shared/common.js";
import { requireAdminAccess } from "./adminAccess.js";

type AppContext = Context<{ Variables: AppVariables }>;

// ============================================================
// Types
// ============================================================

export type ProductType = 
  | "subscription" 
  | "consumable" 
  | "non_consumable" 
  | "virtual_currency" 
  | "digital_good" 
  | "service" 
  | "advertising" 
  | "sponsorship";

export type SubscriptionStatus = 
  | "active" 
  | "trialing" 
  | "past_due" 
  | "canceled" 
  | "paused" 
  | "expired" 
  | "pending_cancellation";

export type BillingInterval = "day" | "week" | "month" | "quarter" | "year";

export interface Product {
  id: string;
  name: string;
  description: string;
  type: ProductType;
  priceCents: number;
  currency: string;
  billingInterval?: BillingInterval;
  trialDays?: number;
  metadata: Record<string, unknown>;
  isActive: boolean;
  isPublic: boolean;
  tags: string[];
  category: string;
  limits?: Record<string, number>; // Usage limits
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionTier {
  id: string;
  productId: string;
  name: string;
  description: string;
  priceCents: number;
  currency: string;
  interval: BillingInterval;
  trialDays: number;
  features: string[];
  limits: Record<string, number>;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserSubscription {
  id: string;
  userId: string;
  productId: string;
  tierId?: string;
  status: SubscriptionStatus;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  trialEnd?: string;
  cancelAtPeriodEnd: boolean;
  canceledAt?: string;
  pausedAt?: string;
  paymentMethodId?: string;
  latestInvoiceId?: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface Invoice {
  id: string;
  userId: string;
  subscriptionId?: string;
  amountCents: number;
  currency: string;
  status: "draft" | "open" | "paid" | "void" | "uncollectible";
  items: InvoiceItem[];
  subtotalCents: number;
  taxCents: number;
  discountCents: number;
  totalCents: number;
  paidAt?: string;
  dueDate: string;
  attemptCount: number;
  nextPaymentAttempt?: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceItem {
  id: string;
  invoiceId: string;
  productId: string;
  description: string;
  quantity: number;
  unitPriceCents: number;
  amountCents: number;
  taxRate: number;
  taxCents: number;
  periodStart?: string;
  periodEnd?: string;
}

export interface PaymentMethod {
  id: string;
  userId: string;
  type: "card" | "bank_account" | "wallet" | "apple_pay" | "google_pay" | "paypal" | "crypto";
  provider: "stripe" | "razorpay" | "paypal" | "braintree" | "adyen" | "internal";
  providerId: string;
  details: Record<string, unknown>;
  isDefault: boolean;
  isVerified: boolean;
  lastFour?: string;
  brand?: string;
  expiryMonth?: number;
  expiryYear?: number;
  createdAt: string;
  updatedAt: string;
}

export interface Wallet {
  userId: string;
  balanceCents: number;
  currency: string;
  pendingCents: number;
  heldCents: number;
  lifetimeEarnedCents: number;
  lifetimeSpentCents: number;
  version: number;
  updatedAt: string;
}

export interface WalletTransaction {
  id: string;
  userId: string;
  type: "credit" | "debit" | "hold" | "release" | "refund" | "payout" | "fee" | "bonus";
  amountCents: number;
  currency: string;
  balanceAfterCents: number;
  description: string;
  referenceId?: string;
  referenceType?: string;
  status: "pending" | "completed" | "failed" | "reversed";
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface Coupon {
  id: string;
  code: string;
  name: string;
  description: string;
  type: "percentage" | "fixed_amount" | "free_trial" | "free_month";
  value: number; // Percentage (0-100) or cents
  currency: string;
  maxUses?: number;
  maxUsesPerUser: number;
  usedCount: number;
  validFrom: string;
  validUntil?: string;
  applicableProducts: string[]; // Empty = all
  applicableTiers: string[];
  minAmountCents?: number;
  firstPurchaseOnly: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Promotion {
  id: string;
  name: string;
  description: string;
  type: "discount" | "bundle" | "loyalty" | "referral" | "seasonal" | "flash_sale";
  config: Record<string, unknown>;
  startDate: string;
  endDate?: string;
  targetAudience: TargetAudience;
  budgetCents?: number;
  spentCents: number;
  maxRedemptions?: number;
  redemptions: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TargetAudience {
  segments: string[];
  minLtvCents?: number;
  maxLtvCents?: number;
  countries?: string[];
  tiers?: string[];
  isNewUser?: boolean;
  customRules?: Record<string, unknown>;
}

export interface MarketplaceListing {
  id: string;
  sellerId: string;
  productId: string;
  title: string;
  description: string;
  priceCents: number;
  currency: string;
  category: string;
  tags: string[];
  media: MarketplaceMedia[];
  inventory: number;
  status: "draft" | "active" | "paused" | "sold_out" | "removed";
  metrics: {
    views: number;
    purchases: number;
    revenueCents: number;
    conversionRate: number;
  };
  createdAt: string;
  updatedAt: string;
}

export interface MarketplaceMedia {
  id: string;
  type: "image" | "video" | "3d" | "audio";
  url: string;
  thumbnailUrl?: string;
  position: number;
}

export interface MarketplaceOrder {
  id: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
  feeCents: number;
  sellerAmountCents: number;
  status: "pending" | "confirmed" | "processing" | "shipped" | "delivered" | "completed" | "cancelled" | "refunded" | "disputed";
  shippingAddress?: ShippingAddress;
  trackingNumber?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ShippingAddress {
  name: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  phone?: string;
}

export interface AdvertisingCampaign {
  id: string;
  advertiserId: string;
  name: string;
  objective: "impressions" | "clicks" | "conversions" | "installs" | "engagement";
  targeting: AdTargeting;
  creative: AdCreative;
  budgetCents: number;
  spentCents: number;
  bidStrategy: "cpm" | "cpc" | "cpa" | "maximize_conversions";
  bidAmountCents?: number;
  schedule: { startDate: string; endDate?: string; timezone: string };
  status: "draft" | "pending_review" | "active" | "paused" | "completed" | "rejected";
  metrics: AdMetrics;
  createdAt: string;
  updatedAt: string;
}

export interface AdTargeting {
  demographics?: { ageMin?: number; ageMax?: number; genders?: string[]; locations?: string[] };
  interests?: string[];
  behaviors?: string[];
  customAudiences?: string[];
  lookalikeAudiences?: string[];
  placements?: string[];
  devices?: string[];
  os?: string[];
}

export interface AdCreative {
  id: string;
  type: "image" | "video" | "carousel" | "story" | "native" | "sponsored_content";
  headline: string;
  body: string;
  callToAction: string;
  mediaUrls: string[];
  destinationUrl: string;
  trackingParams: Record<string, string>;
}

export interface AdMetrics {
  impressions: number;
  clicks: number;
  ctr: number;
  cpm: number;
  cpc: number;
  conversions: number;
  cpa: number;
  roas: number;
  spendCents: number;
}

export interface RevenueForecast {
  period: string;
  predictedRevenueCents: number;
  confidenceInterval: { lower: number; upper: number };
  breakdown: Record<string, number>;
  assumptions: string[];
  generatedAt: string;
}

// ============================================================
// In-Memory Caches
// ============================================================

const productCache = new Map<string, Product>();
const subscriptionCache = new Map<string, UserSubscription>();
const walletCache = new Map<string, Wallet>();
const couponCache = new Map<string, Coupon>();
const promotionCache = new Map<string, Promotion>();
const CACHE_TTL_MS = 5 * 60 * 1000;

// ============================================================
// Product & Subscription Management
// ============================================================

export async function createProduct(product: Omit<Product, "id" | "createdAt" | "updatedAt">): Promise<Product> {
  const db = getDB();
  
  const id = `prod_${crypto.randomUUID()}`;
  const now = nowIso();
  
  const fullProduct: Product = {
    ...product,
    id,
    createdAt: now,
    updatedAt: now,
  };
  
  await db.prepare(`
    INSERT INTO products (
      id, name, description, type, price_cents, currency, billing_interval,
      trial_days, metadata_json, is_active, is_public, tags_json, category,
      limits_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    fullProduct.name,
    fullProduct.description,
    fullProduct.type,
    fullProduct.priceCents,
    fullProduct.currency,
    fullProduct.billingInterval || null,
    fullProduct.trialDays || null,
    JSON.stringify(fullProduct.metadata),
    fullProduct.isActive ? 1 : 0,
    fullProduct.isPublic ? 1 : 0,
    JSON.stringify(fullProduct.tags),
    fullProduct.category,
    JSON.stringify(fullProduct.limits || {}),
    now,
    now
  ).run();
  
  productCache.set(id, fullProduct);
  return fullProduct;
}

export async function getProduct(productId: string): Promise<Product | null> {
  if (productCache.has(productId)) {
    return productCache.get(productId)!;
  }
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM products WHERE id = ?").bind(productId).first();
  
  if (!row) return null;
  
  const product = mapProductRow(row);
  productCache.set(productId, product);
  return product;
}

export async function listProducts(filters?: {
  type?: ProductType;
  category?: string;
  isActive?: boolean;
  isPublic?: boolean;
  limit?: number;
  offset?: number;
}): Promise<{ items: Product[]; total: number }> {
  const db = getDB();
  
  let where = "WHERE 1=1";
  const params: unknown[] = [];
  
  if (filters?.type) {
    where += " AND type = ?";
    params.push(filters.type);
  }
  if (filters?.category) {
    where += " AND category = ?";
    params.push(filters.category);
  }
  if (filters?.isActive !== undefined) {
    where += " AND is_active = ?";
    params.push(filters.isActive ? 1 : 0);
  }
  if (filters?.isPublic !== undefined) {
    where += " AND is_public = ?";
    params.push(filters.isPublic ? 1 : 0);
  }
  
  const countRow = await db.prepare(`SELECT COUNT(*) as c FROM products ${where}`)
    .bind(...params).first();
  const total = countRow?.c || 0;
  
  const limit = Math.min(100, Math.max(1, filters?.limit || 20));
  const offset = Math.max(0, filters?.offset || 0);
  
  const rows = await db.prepare(`
    SELECT * FROM products ${where}
    ORDER BY created_at DESC
    LIMIT ? OFFSET ?
  `).bind(...params, limit, offset).all();
  
  const items = (rows.results || []).map(mapProductRow);
  return { items, total };
}

function mapProductRow(row: any): Product {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    type: row.type,
    priceCents: row.price_cents,
    currency: row.currency,
    billingInterval: row.billing_interval,
    trialDays: row.trial_days,
    metadata: JSON.parse(row.metadata_json || "{}"),
    isActive: row.is_active === 1,
    isPublic: row.is_public === 1,
    tags: JSON.parse(row.tags_json || "[]"),
    category: row.category,
    limits: JSON.parse(row.limits_json || "{}"),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function createSubscriptionTier(tier: Omit<SubscriptionTier, "id" | "createdAt" | "updatedAt">): Promise<SubscriptionTier> {
  const db = getDB();
  
  const id = `tier_${crypto.randomUUID()}`;
  const now = nowIso();
  
  const fullTier: SubscriptionTier = {
    ...tier,
    id,
    createdAt: now,
    updatedAt: now,
  };
  
  await db.prepare(`
    INSERT INTO subscription_tiers (
      id, product_id, name, description, price_cents, currency, interval,
      trial_days, features_json, limits_json, sort_order, is_active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    fullTier.productId,
    fullTier.name,
    fullTier.description,
    fullTier.priceCents,
    fullTier.currency,
    fullTier.interval,
    fullTier.trialDays,
    JSON.stringify(fullTier.features),
    JSON.stringify(fullTier.limits),
    fullTier.sortOrder,
    fullTier.isActive ? 1 : 0,
    now,
    now
  ).run();
  
  return fullTier;
}

export async function getSubscriptionTiers(productId: string): Promise<SubscriptionTier[]> {
  const db = getDB();
  const rows = await db.prepare(`
    SELECT * FROM subscription_tiers WHERE product_id = ? AND is_active = 1
    ORDER BY sort_order
  `).bind(productId).all();
  
  return (rows.results || []).map(row => ({
    id: row.id,
    productId: row.product_id,
    name: row.name,
    description: row.description,
    priceCents: row.price_cents,
    currency: row.currency,
    interval: row.interval,
    trialDays: row.trial_days,
    features: JSON.parse(row.features_json || "[]"),
    limits: JSON.parse(row.limits_json || "{}"),
    sortOrder: row.sort_order,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

// ============================================================
// Subscription Lifecycle
// ============================================================

export async function createSubscription(
  userId: string,
  productId: string,
  options: {
    tierId?: string;
    paymentMethodId?: string;
    trialDays?: number;
    metadata?: Record<string, unknown>;
  } = {}
): Promise<UserSubscription> {
  const db = getDB();
  
  const product = await getProduct(productId);
  if (!product || product.type !== "subscription") {
    throw new Error("Invalid subscription product");
  }
  
  const tier = options.tierId 
    ? (await getSubscriptionTiers(productId)).find(t => t.id === options.tierId)
    : (await getSubscriptionTiers(productId))[0];
  
  if (!tier) throw new Error("No tier available");
  
  const now = new Date();
  const trialDays = options.trialDays ?? tier.trialDays;
  const trialEnd = trialDays > 0 ? new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000).toISOString() : undefined;
  
  // Calculate period end based on interval
  let periodEnd = new Date(now);
  switch (tier.interval) {
    case "day": periodEnd.setDate(periodEnd.getDate() + 1); break;
    case "week": periodEnd.setDate(periodEnd.getDate() + 7); break;
    case "month": periodEnd.setMonth(periodEnd.getMonth() + 1); break;
    case "quarter": periodEnd.setMonth(periodEnd.getMonth() + 3); break;
    case "year": periodEnd.setFullYear(periodEnd.getFullYear() + 1); break;
  }
  
  const id = `sub_${crypto.randomUUID()}`;
  const status: SubscriptionStatus = trialDays > 0 ? "trialing" : "active";
  
  const subscription: UserSubscription = {
    id,
    userId,
    productId,
    tierId: tier.id,
    status,
    currentPeriodStart: now.toISOString(),
    currentPeriodEnd: periodEnd.toISOString(),
    trialEnd,
    cancelAtPeriodEnd: false,
    metadata: options.metadata || {},
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  
  await db.prepare(`
    INSERT INTO user_subscriptions (
      id, user_id, product_id, tier_id, status, current_period_start,
      current_period_end, trial_end, cancel_at_period_end, metadata_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    subscription.userId,
    subscription.productId,
    subscription.tierId,
    subscription.status,
    subscription.currentPeriodStart,
    subscription.currentPeriodEnd,
    subscription.trialEnd || null,
    subscription.cancelAtPeriodEnd ? 1 : 0,
    JSON.stringify(subscription.metadata),
    subscription.createdAt,
    subscription.updatedAt
  ).run();
  
  // Create initial invoice
  await createInvoice({
    userId,
    subscriptionId: id,
    amountCents: trialDays > 0 ? 0 : tier.priceCents,
    currency: tier.currency,
    items: [{
      productId: productId,
      description: `${tier.name} ${trialDays > 0 ? "Trial" : "Subscription"}`,
      quantity: 1,
      unitPriceCents: trialDays > 0 ? 0 : tier.priceCents,
      amountCents: trialDays > 0 ? 0 : tier.priceCents,
      taxRate: 0,
      taxCents: 0,
      periodStart: now.toISOString(),
      periodEnd: periodEnd.toISOString(),
    }],
    dueDate: now.toISOString(),
  });
  
  subscriptionCache.set(id, subscription);
  return subscription;
}

export async function getSubscription(subscriptionId: string): Promise<UserSubscription | null> {
  if (subscriptionCache.has(subscriptionId)) {
    return subscriptionCache.get(subscriptionId)!;
  }
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM user_subscriptions WHERE id = ?").bind(subscriptionId).first();
  
  if (!row) return null;
  
  const sub = mapSubscriptionRow(row);
  subscriptionCache.set(subscriptionId, sub);
  return sub;
}

export async function getUserSubscriptions(userId: string): Promise<UserSubscription[]> {
  const db = getDB();
  const rows = await db.prepare(`
    SELECT * FROM user_subscriptions WHERE user_id = ?
    ORDER BY created_at DESC
  `).bind(userId).all();
  
  return (rows.results || []).map(mapSubscriptionRow);
}

function mapSubscriptionRow(row: any): UserSubscription {
  return {
    id: row.id,
    userId: row.user_id,
    productId: row.product_id,
    tierId: row.tier_id,
    status: row.status,
    currentPeriodStart: row.current_period_start,
    currentPeriodEnd: row.current_period_end,
    trialEnd: row.trial_end,
    cancelAtPeriodEnd: row.cancel_at_period_end === 1,
    canceledAt: row.canceled_at,
    pausedAt: row.paused_at,
    paymentMethodId: row.payment_method_id,
    latestInvoiceId: row.latest_invoice_id,
    metadata: JSON.parse(row.metadata_json || "{}"),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function cancelSubscription(
  subscriptionId: string,
  options: { immediate?: boolean; reason?: string } = {}
): Promise<UserSubscription> {
  const db = getDB();
  
  const sub = await getSubscription(subscriptionId);
  if (!sub) throw new Error("Subscription not found");
  
  const now = nowIso();
  
  if (options.immediate) {
    await db.prepare(`
      UPDATE user_subscriptions SET
        status = 'canceled',
        canceled_at = ?,
        cancel_at_period_end = 0,
        updated_at = ?
      WHERE id = ?
    `).bind(now, now, subscriptionId).run();
  } else {
    await db.prepare(`
      UPDATE user_subscriptions SET
        cancel_at_period_end = 1,
        updated_at = ?
      WHERE id = ?
    `).bind(now, subscriptionId).run();
  }
  
  subscriptionCache.delete(subscriptionId);
  return { ...sub, status: options.immediate ? "canceled" : "pending_cancellation", canceledAt: options.immediate ? now : undefined };
}

export async function pauseSubscription(subscriptionId: string): Promise<UserSubscription> {
  const db = getDB();
  
  const sub = await getSubscription(subscriptionId);
  if (!sub) throw new Error("Subscription not found");
  if (sub.status !== "active" && sub.status !== "trialing") {
    throw new Error("Can only pause active subscriptions");
  }
  
  const now = nowIso();
  await db.prepare(`
    UPDATE user_subscriptions SET
      status = 'paused',
      paused_at = ?,
      updated_at = ?
    WHERE id = ?
  `).bind(now, now, subscriptionId).run();
  
  subscriptionCache.delete(subscriptionId);
  return { ...sub, status: "paused", pausedAt: now };
}

export async function resumeSubscription(subscriptionId: string): Promise<UserSubscription> {
  const db = getDB();
  
  const sub = await getSubscription(subscriptionId);
  if (!sub) throw new Error("Subscription not found");
  if (sub.status !== "paused") {
    throw new Error("Can only resume paused subscriptions");
  }
  
  const now = nowIso();
  await db.prepare(`
    UPDATE user_subscriptions SET
      status = 'active',
      paused_at = NULL,
      updated_at = ?
    WHERE id = ?
  `).bind(now, subscriptionId).run();
  
  subscriptionCache.delete(subscriptionId);
  return { ...sub, status: "active", pausedAt: undefined };
}

export async function changeSubscriptionTier(
  subscriptionId: string,
  newTierId: string,
  options: { prorate?: boolean; immediate?: boolean } = {}
): Promise<UserSubscription> {
  const db = getDB();
  
  const sub = await getSubscription(subscriptionId);
  if (!sub) throw new Error("Subscription not found");
  
  const product = await getProduct(sub.productId);
  if (!product) throw new Error("Product not found");
  
  const tiers = await getSubscriptionTiers(product.id);
  const newTier = tiers.find(t => t.id === newTierId);
  if (!newTier) throw new Error("Tier not found");
  
  const oldTier = tiers.find(t => t.id === sub.tierId);
  const isUpgrade = newTier.priceCents > (oldTier?.priceCents || 0);
  
  const now = nowIso();
  
  if (options.immediate || isUpgrade) {
    // Immediate change with proration
    await db.prepare(`
      UPDATE user_subscriptions SET
        tier_id = ?,
        updated_at = ?
      WHERE id = ?
    `).bind(newTierId, now, subscriptionId).run();
    
    // Create proration invoice if needed
    if (options.prorate && !isUpgrade) {
      // Credit for unused time on old tier
      const unusedDays = (new Date(sub.currentPeriodEnd).getTime() - Date.now()) / (1000 * 60 * 60 * 24);
      const totalDays = (new Date(sub.currentPeriodEnd).getTime() - new Date(sub.currentPeriodStart).getTime()) / (1000 * 60 * 60 * 24);
      const creditCents = Math.round((oldTier?.priceCents || 0) * (unusedDays / totalDays));
      
      if (creditCents > 0) {
        await createWalletTransaction(sub.userId, {
          type: "credit",
          amountCents: creditCents,
          currency: newTier.currency,
          description: `Proration credit for tier change from ${oldTier?.name} to ${newTier.name}`,
          referenceId: subscriptionId,
          referenceType: "subscription_change",
        });
      }
    }
  } else {
    // Schedule change at period end
    await db.prepare(`
      UPDATE user_subscriptions SET
        metadata_json = json_set(metadata_json, '$.pending_tier_id', ?),
        updated_at = ?
      WHERE id = ?
    `).bind(newTierId, now, subscriptionId).run();
  }
  
  subscriptionCache.delete(subscriptionId);
  return { ...sub, tierId: newTierId };
}

// ============================================================
// Invoicing & Payments
// ============================================================

export async function createInvoice(data: {
  userId: string;
  subscriptionId?: string;
  amountCents: number;
  currency: string;
  items: Omit<InvoiceItem, "id" | "invoiceId">[];
  dueDate: string;
  metadata?: Record<string, unknown>;
}): Promise<Invoice> {
  const db = getDB();
  
  const id = `inv_${crypto.randomUUID()}`;
  const now = nowIso();
  
  const subtotalCents = data.items.reduce((sum, item) => sum + item.amountCents, 0);
  const taxCents = data.items.reduce((sum, item) => sum + item.taxCents, 0);
  const discountCents = 0; // Would apply coupons
  const totalCents = subtotalCents + taxCents - discountCents;
  
  const invoice: Invoice = {
    id,
    userId: data.userId,
    subscriptionId: data.subscriptionId,
    amountCents: totalCents,
    currency: data.currency,
    status: totalCents === 0 ? "paid" : "open",
    items: data.items.map((item, i) => ({
      ...item,
      id: `item_${crypto.randomUUID()}`,
      invoiceId: id,
    })),
    subtotalCents,
    taxCents,
    discountCents,
    totalCents,
    paidAt: totalCents === 0 ? now : undefined,
    dueDate: data.dueDate,
    attemptCount: 0,
    metadata: data.metadata || {},
    createdAt: now,
    updatedAt: now,
  };
  
  await db.prepare(`
    INSERT INTO invoices (
      id, user_id, subscription_id, amount_cents, currency, status,
      items_json, subtotal_cents, tax_cents, discount_cents, total_cents,
      paid_at, due_date, attempt_count, metadata_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    invoice.userId,
    invoice.subscriptionId || null,
    invoice.amountCents,
    invoice.currency,
    invoice.status,
    JSON.stringify(invoice.items),
    invoice.subtotalCents,
    invoice.taxCents,
    invoice.discountCents,
    invoice.totalCents,
    invoice.paidAt || null,
    invoice.dueDate,
    invoice.attemptCount,
    JSON.stringify(invoice.metadata),
    invoice.createdAt,
    invoice.updatedAt
  ).run();
  
  return invoice;
}

export async function processPayment(
  invoiceId: string,
  paymentMethodId: string
): Promise<{ success: boolean; transactionId?: string; error?: string }> {
  const db = getDB();
  
  const invoice = await db.prepare("SELECT * FROM invoices WHERE id = ?").bind(invoiceId).first();
  if (!invoice) return { success: false, error: "Invoice not found" };
  
  if (invoice.status === "paid") return { success: true };
  if (invoice.status === "void" || invoice.status === "uncollectible") {
    return { success: false, error: "Invoice cannot be paid" };
  }
  
  const paymentMethod = await db.prepare("SELECT * FROM payment_methods WHERE id = ?").bind(paymentMethodId).first();
  if (!paymentMethod) return { success: false, error: "Payment method not found" };

  // Ownership + verification gates. This module previously settled invoices by
  // drawing Math.random() against a 95% success rate — marking real invoices
  // paid without any money moving, and letting one member pay another's
  // invoice with their own saved method. Real settlement goes through the
  // provider-verified Razorpay flow in billing.ts, which writes the `payments`
  // ledger that fulfilment actually reads; this module has no provider charge
  // integration, so it must fail closed instead of simulating success.
  if (paymentMethod.user_id !== invoice.user_id) {
    return { success: false, error: "Payment method does not belong to the invoice owner" };
  }
  if (!paymentMethod.is_verified) {
    return { success: false, error: "Payment method is not verified" };
  }
  return { success: false, error: "Automated charging is not configured for this payment method; complete checkout through the provider-verified billing flow" };
}
async function scheduleNextInvoice(subscriptionId: string): Promise<void> {
  const sub = await getSubscription(subscriptionId);
  if (!sub) return;
  
  const product = await getProduct(sub.productId);
  if (!product) return;
  
  const tiers = await getSubscriptionTiers(product.id);
  const tier = tiers.find(t => t.id === sub.tierId);
  if (!tier) return;
  
  // Calculate next period
  const periodStart = new Date(sub.currentPeriodEnd);
  let periodEnd = new Date(periodStart);
  
  switch (tier.interval) {
    case "day": periodEnd.setDate(periodEnd.getDate() + 1); break;
    case "week": periodEnd.setDate(periodEnd.getDate() + 7); break;
    case "month": periodEnd.setMonth(periodEnd.getMonth() + 1); break;
    case "quarter": periodEnd.setMonth(periodEnd.getMonth() + 3); break;
    case "year": periodEnd.setFullYear(periodEnd.getFullYear() + 1); break;
  }
  
  await createInvoice({
    userId: sub.userId,
    subscriptionId: sub.id,
    amountCents: tier.priceCents,
    currency: tier.currency,
    items: [{
      productId: product.id,
      description: `${tier.name} Subscription`,
      quantity: 1,
      unitPriceCents: tier.priceCents,
      amountCents: tier.priceCents,
      taxRate: 0,
      taxCents: 0,
      periodStart: periodStart.toISOString(),
      periodEnd: periodEnd.toISOString(),
    }],
    dueDate: periodStart.toISOString(),
  });
}

// ============================================================
// Wallet System
// ============================================================

export async function getWallet(userId: string): Promise<Wallet> {
  if (walletCache.has(userId)) {
    return walletCache.get(userId)!;
  }
  
  const db = getDB();
  let row = await db.prepare("SELECT * FROM wallets WHERE user_id = ?").bind(userId).first();
  
  if (!row) {
    // Create wallet
    const now = nowIso();
    await db.prepare(`
      INSERT INTO wallets (user_id, balance_cents, currency, pending_cents, held_cents, lifetime_earned_cents, lifetime_spent_cents, version, updated_at)
      VALUES (?, 0, 'USD', 0, 0, 0, 0, 1, ?)
    `).bind(userId, now).run();
    
    row = await db.prepare("SELECT * FROM wallets WHERE user_id = ?").bind(userId).first();
  }
  
  const wallet: Wallet = {
    userId: row.user_id,
    balanceCents: row.balance_cents,
    currency: row.currency,
    pendingCents: row.pending_cents,
    heldCents: row.held_cents,
    lifetimeEarnedCents: row.lifetime_earned_cents,
    lifetimeSpentCents: row.lifetime_spent_cents,
    version: row.version,
    updatedAt: row.updated_at,
  };
  
  walletCache.set(userId, wallet);
  return wallet;
}

export async function createWalletTransaction(
  userId: string,
  data: {
    type: WalletTransaction["type"];
    amountCents: number;
    currency: string;
    description: string;
    referenceId?: string;
    referenceType?: string;
    metadata?: Record<string, unknown>;
  }
): Promise<WalletTransaction> {
  const db = getDB();
  
  const wallet = await getWallet(userId);
  const id = `wtxn_${crypto.randomUUID()}`;
  const now = nowIso();
  
  let newBalance = wallet.balanceCents;
  let newPending = wallet.pendingCents;
  let newHeld = wallet.heldCents;
  let newEarned = wallet.lifetimeEarnedCents;
  let newSpent = wallet.lifetimeSpentCents;
  
  switch (data.type) {
    case "credit":
      newBalance += data.amountCents;
      newEarned += data.amountCents;
      break;
    case "debit":
      if (wallet.balanceCents < data.amountCents) {
        throw new Error("Insufficient balance");
      }
      newBalance -= data.amountCents;
      newSpent += data.amountCents;
      break;
    case "hold":
      if (wallet.balanceCents < data.amountCents) {
        throw new Error("Insufficient balance for hold");
      }
      newBalance -= data.amountCents;
      newHeld += data.amountCents;
      break;
    case "release":
      if (wallet.heldCents < data.amountCents) {
        throw new Error("Insufficient held balance");
      }
      newHeld -= data.amountCents;
      newBalance += data.amountCents;
      break;
    case "refund":
      newBalance += data.amountCents;
      newEarned += data.amountCents;
      break;
    case "payout":
      if (wallet.balanceCents < data.amountCents) {
        throw new Error("Insufficient balance for payout");
      }
      newBalance -= data.amountCents;
      newSpent += data.amountCents;
      break;
    case "fee":
      if (wallet.balanceCents < data.amountCents) {
        throw new Error("Insufficient balance for fee");
      }
      newBalance -= data.amountCents;
      newSpent += data.amountCents;
      break;
    case "bonus":
      newBalance += data.amountCents;
      newEarned += data.amountCents;
      break;
  }
  
  const transaction: WalletTransaction = {
    id,
    userId,
    type: data.type,
    amountCents: data.amountCents,
    currency: data.currency,
    balanceAfterCents: newBalance,
    description: data.description,
    referenceId: data.referenceId,
    referenceType: data.referenceType,
    status: "completed",
    metadata: data.metadata || {},
    createdAt: now,
  };
  
  await db.prepare(`
    INSERT INTO wallet_transactions (
      id, user_id, type, amount_cents, currency, balance_after_cents,
      description, reference_id, reference_type, status, metadata_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    userId,
    data.type,
    data.amountCents,
    data.currency,
    newBalance,
    data.description,
    data.referenceId || null,
    data.referenceType || null,
    transaction.status,
    JSON.stringify(transaction.metadata),
    now
  ).run();
  
  // Update wallet
  const newVersion = wallet.version + 1;
  await db.prepare(`
    UPDATE wallets SET
      balance_cents = ?,
      pending_cents = ?,
      held_cents = ?,
      lifetime_earned_cents = ?,
      lifetime_spent_cents = ?,
      version = ?,
      updated_at = ?
    WHERE user_id = ?
  `).bind(
    newBalance,
    newPending,
    newHeld,
    newEarned,
    newSpent,
    newVersion,
    now,
    userId
  ).run();
  
  walletCache.set(userId, {
    ...wallet,
    balanceCents: newBalance,
    pendingCents: newPending,
    heldCents: newHeld,
    lifetimeEarnedCents: newEarned,
    lifetimeSpentCents: newSpent,
    version: newVersion,
    updatedAt: now,
  });
  
  return transaction;
}

// ============================================================
// Coupons & Promotions
// ============================================================

export async function createCoupon(coupon: Omit<Coupon, "id" | "usedCount" | "createdAt" | "updatedAt">): Promise<Coupon> {
  const db = getDB();
  
  const id = `coupon_${crypto.randomUUID()}`;
  const now = nowIso();
  
  const fullCoupon: Coupon = {
    ...coupon,
    id,
    usedCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  
  await db.prepare(`
    INSERT INTO coupons (
      id, code, name, description, type, value, currency, max_uses,
      max_uses_per_user, used_count, valid_from, valid_until,
      applicable_products_json, applicable_tiers_json, min_amount_cents,
      first_purchase_only, is_active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    fullCoupon.code.toUpperCase(),
    fullCoupon.name,
    fullCoupon.description,
    fullCoupon.type,
    fullCoupon.value,
    fullCoupon.currency,
    fullCoupon.maxUses || null,
    fullCoupon.maxUsesPerUser,
    fullCoupon.usedCount,
    fullCoupon.validFrom,
    fullCoupon.validUntil || null,
    JSON.stringify(fullCoupon.applicableProducts),
    JSON.stringify(fullCoupon.applicableTiers),
    fullCoupon.minAmountCents || null,
    fullCoupon.firstPurchaseOnly ? 1 : 0,
    fullCoupon.isActive ? 1 : 0,
    now,
    now
  ).run();
  
  couponCache.set(fullCoupon.code.toUpperCase(), fullCoupon);
  return fullCoupon;
}

export async function validateCoupon(
  code: string,
  userId: string,
  items: { productId: string; tierId?: string; amountCents: number }[]
): Promise<{ valid: boolean; coupon?: Coupon; discountCents: number; error?: string }> {
  const db = getDB();
  
  const upperCode = code.toUpperCase();
  let coupon = couponCache.get(upperCode);
  
  if (!coupon) {
    const row = await db.prepare("SELECT * FROM coupons WHERE code = ?").bind(upperCode).first();
    if (!row) return { valid: false, discountCents: 0, error: "Invalid coupon code" };
    coupon = mapCouponRow(row);
    couponCache.set(upperCode, coupon);
  }
  
  if (!coupon.isActive) return { valid: false, discountCents: 0, error: "Coupon is not active" };
  
  const now = new Date();
  if (new Date(coupon.validFrom) > now) return { valid: false, discountCents: 0, error: "Coupon not yet valid" };
  if (coupon.validUntil && new Date(coupon.validUntil) < now) return { valid: false, discountCents: 0, error: "Coupon has expired" };
  
  if (coupon.maxUses && coupon.usedCount >= coupon.maxUses) {
    return { valid: false, discountCents: 0, error: "Coupon usage limit reached" };
  }
  
  // Check per-user usage
  const userUsage = await db.prepare(`
    SELECT COUNT(*) as c FROM coupon_redemptions WHERE coupon_id = ? AND user_id = ?
  `).bind(coupon.id, userId).first();
  
  if (userUsage && userUsage.c >= coupon.maxUsesPerUser) {
    return { valid: false, discountCents: 0, error: "You have already used this coupon the maximum number of times" };
  }
  
  // Check first purchase only
  if (coupon.firstPurchaseOnly) {
    const hasPurchased = await db.prepare(`
      SELECT 1 FROM invoices WHERE user_id = ? AND status = 'paid' LIMIT 1
    `).bind(userId).first();
    if (hasPurchased) return { valid: false, discountCents: 0, error: "Coupon valid for first purchase only" };
  }
  
  // Check applicable products/tiers
  if (coupon.applicableProducts.length > 0) {
    const hasApplicable = items.some(item => coupon!.applicableProducts.includes(item.productId));
    if (!hasApplicable) return { valid: false, discountCents: 0, error: "Coupon not applicable to selected items" };
  }
  
  if (coupon.applicableTiers.length > 0) {
    const hasApplicable = items.some(item => item.tierId && coupon!.applicableTiers.includes(item.tierId));
    if (!hasApplicable) return { valid: false, discountCents: 0, error: "Coupon not applicable to selected tier" };
  }
  
  // Check minimum amount
  const totalAmount = items.reduce((sum, item) => sum + item.amountCents, 0);
  if (coupon.minAmountCents && totalAmount < coupon.minAmountCents) {
    return { valid: false, discountCents: 0, error: `Minimum purchase of ${coupon.minAmountCents / 100} required` };
  }
  
  // Calculate discount
  let discountCents = 0;
  switch (coupon.type) {
    case "percentage":
      discountCents = Math.round(totalAmount * coupon.value / 100);
      break;
    case "fixed_amount":
      discountCents = Math.min(coupon.value, totalAmount);
      break;
    case "free_trial":
    case "free_month":
      // Handled at subscription level
      discountCents = totalAmount;
      break;
  }
  
  return { valid: true, coupon, discountCents };
}

export async function redeemCoupon(couponId: string, userId: string, invoiceId: string, discountCents: number): Promise<void> {
  const db = getDB();
  
  const id = `redemption_${crypto.randomUUID()}`;
  const now = nowIso();
  
  await db.prepare(`
    INSERT INTO coupon_redemptions (id, coupon_id, user_id, invoice_id, discount_cents, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(id, couponId, userId, invoiceId, discountCents, now).run();
  
  await db.prepare(`
    UPDATE coupons SET used_count = used_count + 1, updated_at = ? WHERE id = ?
  `).bind(now, couponId).run();
  
  couponCache.delete(couponId); // Invalidate cache
}

function mapCouponRow(row: any): Coupon {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    type: row.type,
    value: row.value,
    currency: row.currency,
    maxUses: row.max_uses,
    maxUsesPerUser: row.max_uses_per_user,
    usedCount: row.used_count,
    validFrom: row.valid_from,
    validUntil: row.valid_until,
    applicableProducts: JSON.parse(row.applicable_products_json || "[]"),
    applicableTiers: JSON.parse(row.applicable_tiers_json || "[]"),
    minAmountCents: row.min_amount_cents,
    firstPurchaseOnly: row.first_purchase_only === 1,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ============================================================
// Marketplace
// ============================================================

export async function createMarketplaceListing(
  sellerId: string,
  data: Omit<MarketplaceListing, "id" | "sellerId" | "metrics" | "createdAt" | "updatedAt">
): Promise<MarketplaceListing> {
  const db = getDB();
  
  const id = `listing_${crypto.randomUUID()}`;
  const now = nowIso();
  
  const listing: MarketplaceListing = {
    ...data,
    id,
    sellerId,
    metrics: { views: 0, purchases: 0, revenueCents: 0, conversionRate: 0 },
    createdAt: now,
    updatedAt: now,
  };
  
  await db.prepare(`
    INSERT INTO marketplace_listings (
      id, seller_id, product_id, title, description, price_cents, currency,
      category, tags_json, media_json, inventory, status, metrics_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    sellerId,
    listing.productId,
    listing.title,
    listing.description,
    listing.priceCents,
    listing.currency,
    listing.category,
    JSON.stringify(listing.tags),
    JSON.stringify(listing.media),
    listing.inventory,
    listing.status,
    JSON.stringify(listing.metrics),
    now,
    now
  ).run();
  
  return listing;
}

export async function getMarketplaceListing(listingId: string): Promise<MarketplaceListing | null> {
  const db = getDB();
  const row = await db.prepare("SELECT * FROM marketplace_listings WHERE id = ?").bind(listingId).first();
  if (!row) return null;
  return mapListingRow(row);
}

export async function searchMarketplace(filters: {
  query?: string;
  category?: string;
  tags?: string[];
  minPrice?: number;
  maxPrice?: number;
  status?: MarketplaceListing["status"];
  sellerId?: string;
  sortBy?: "relevance" | "price_asc" | "price_desc" | "newest" | "popular";
  limit?: number;
  offset?: number;
}): Promise<{ items: MarketplaceListing[]; total: number }> {
  const db = getDB();
  
  let where = "WHERE 1=1";
  const params: unknown[] = [];
  
  if (filters.query) {
    where += " AND (title LIKE ? OR description LIKE ?)";
    params.push(`%${filters.query}%`, `%${filters.query}%`);
  }
  if (filters.category) {
    where += " AND category = ?";
    params.push(filters.category);
  }
  if (filters.tags && filters.tags.length > 0) {
    where += ` AND tags_json LIKE ?`; // Simplified
    params.push(`%${filters.tags[0]}%`);
  }
  if (filters.minPrice) {
    where += " AND price_cents >= ?";
    params.push(filters.minPrice);
  }
  if (filters.maxPrice) {
    where += " AND price_cents <= ?";
    params.push(filters.maxPrice);
  }
  if (filters.status) {
    where += " AND status = ?";
    params.push(filters.status);
  }
  if (filters.sellerId) {
    where += " AND seller_id = ?";
    params.push(filters.sellerId);
  }
  
  const countRow = await db.prepare(`SELECT COUNT(*) as c FROM marketplace_listings ${where}`)
    .bind(...params).first();
  const total = countRow?.c || 0;
  
  const sortColumn = filters.sortBy === "price_asc" ? "price_cents ASC" :
                     filters.sortBy === "price_desc" ? "price_cents DESC" :
                     filters.sortBy === "newest" ? "created_at DESC" :
                     filters.sortBy === "popular" ? "json_extract(metrics_json, '$.purchases') DESC" :
                     "created_at DESC";
  
  const limit = Math.min(100, Math.max(1, filters.limit || 20));
  const offset = Math.max(0, filters.offset || 0);
  
  const rows = await db.prepare(`
    SELECT * FROM marketplace_listings ${where}
    ORDER BY ${sortColumn}
    LIMIT ? OFFSET ?
  `).bind(...params, limit, offset).all();
  
  const items = (rows.results || []).map(mapListingRow);
  return { items, total };
}

function mapListingRow(row: any): MarketplaceListing {
  return {
    id: row.id,
    sellerId: row.seller_id,
    productId: row.product_id,
    title: row.title,
    description: row.description,
    priceCents: row.price_cents,
    currency: row.currency,
    category: row.category,
    tags: JSON.parse(row.tags_json || "[]"),
    media: JSON.parse(row.media_json || "[]"),
    inventory: row.inventory,
    status: row.status,
    metrics: JSON.parse(row.metrics_json || "{}"),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function createMarketplaceOrder(
  buyerId: string,
  listingId: string,
  quantity: number,
  shippingAddress?: ShippingAddress
): Promise<MarketplaceOrder> {
  const db = getDB();
  
  const listing = await getMarketplaceListing(listingId);
  if (!listing) throw new Error("Listing not found");
  if (listing.status !== "active") throw new Error("Listing not available");
  if (listing.inventory < quantity) throw new Error("Insufficient inventory");
  if (listing.sellerId === buyerId) throw new Error("Cannot buy own listing");
  
  const platformFeeRate = 0.10; // 10%
  const totalCents = listing.priceCents * quantity;
  const feeCents = Math.round(totalCents * platformFeeRate);
  const sellerAmountCents = totalCents - feeCents;
  
  const id = `order_${crypto.randomUUID()}`;
  const now = nowIso();
  
  const order: MarketplaceOrder = {
    id,
    listingId,
    buyerId,
    sellerId: listing.sellerId,
    quantity,
    unitPriceCents: listing.priceCents,
    totalCents,
    feeCents,
    sellerAmountCents,
    status: "pending",
    shippingAddress,
    createdAt: now,
    updatedAt: now,
  };
  
  await db.prepare(`
    INSERT INTO marketplace_orders (
      id, listing_id, buyer_id, seller_id, quantity, unit_price_cents,
      total_cents, fee_cents, seller_amount_cents, status, shipping_address_json,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    listingId,
    buyerId,
    listing.sellerId,
    quantity,
    listing.priceCents,
    totalCents,
    feeCents,
    sellerAmountCents,
    order.status,
    JSON.stringify(shippingAddress || null),
    now,
    now
  ).run();
  
  // Update inventory
  await db.prepare(`
    UPDATE marketplace_listings SET inventory = inventory - ?, updated_at = ? WHERE id = ?
  `).bind(quantity, now, listingId).run();
  
  // Charge buyer
  await createWalletTransaction(buyerId, {
    type: "debit",
    amountCents: totalCents,
    currency: listing.currency,
    description: `Purchase: ${listing.title} x${quantity}`,
    referenceId: id,
    referenceType: "marketplace_order",
  });
  
  // Hold seller amount
  await createWalletTransaction(listing.sellerId, {
    type: "hold",
    amountCents: sellerAmountCents,
    currency: listing.currency,
    description: `Sale held: ${listing.title} x${quantity}`,
    referenceId: id,
    referenceType: "marketplace_order",
  });
  
  return order;
}

export async function completeMarketplaceOrder(orderId: string, sellerId: string): Promise<MarketplaceOrder> {
  const db = getDB();
  
  const row = await db.prepare("SELECT * FROM marketplace_orders WHERE id = ?").bind(orderId).first();
  if (!row) throw new Error("Order not found");
  if (row.seller_id !== sellerId) throw new Error("Unauthorized");
  
  const now = nowIso();
  await db.prepare(`
    UPDATE marketplace_orders SET status = 'completed', updated_at = ? WHERE id = ?
  `).bind(now, orderId).run();
  
  // Release hold to seller
  await createWalletTransaction(sellerId, {
    type: "release",
    amountCents: row.seller_amount_cents,
    currency: row.currency || "USD",
    description: `Sale completed: Order ${orderId}`,
    referenceId: orderId,
    referenceType: "marketplace_order",
  });
  
  // Update listing metrics
  await db.prepare(`
    UPDATE marketplace_listings SET
      metrics_json = json_set(metrics_json, '$.purchases', json_extract(metrics_json, '$.purchases') + 1),
      metrics_json = json_set(metrics_json, '$.revenue_cents', json_extract(metrics_json, '$.revenue_cents') + ?),
      updated_at = ?
    WHERE id = ?
  `).bind(row.seller_amount_cents, now, row.listing_id).run();
  
  return { ...mapOrderRow(row), status: "completed" };
}

function mapOrderRow(row: any): MarketplaceOrder {
  return {
    id: row.id,
    listingId: row.listing_id,
    buyerId: row.buyer_id,
    sellerId: row.seller_id,
    quantity: row.quantity,
    unitPriceCents: row.unit_price_cents,
    totalCents: row.total_cents,
    feeCents: row.fee_cents,
    sellerAmountCents: row.seller_amount_cents,
    status: row.status,
    shippingAddress: row.shipping_address_json ? JSON.parse(row.shipping_address_json) : undefined,
    trackingNumber: row.tracking_number,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ============================================================
// Advertising
// ============================================================

export async function createAdCampaign(
  advertiserId: string,
  data: Omit<AdvertisingCampaign, "id" | "advertiserId" | "spentCents" | "metrics" | "createdAt" | "updatedAt">
): Promise<AdvertisingCampaign> {
  const db = getDB();
  
  const id = `campaign_${crypto.randomUUID()}`;
  const now = nowIso();
  
  const campaign: AdvertisingCampaign = {
    ...data,
    id,
    advertiserId,
    spentCents: 0,
    metrics: {
      impressions: 0,
      clicks: 0,
      ctr: 0,
      cpm: 0,
      cpc: 0,
      conversions: 0,
      cpa: 0,
      roas: 0,
      spendCents: 0,
    },
    createdAt: now,
    updatedAt: now,
  };
  
  await db.prepare(`
    INSERT INTO ad_campaigns (
      id, advertiser_id, name, objective, targeting_json, creative_json,
      budget_cents, spent_cents, bid_strategy, bid_amount_cents,
      schedule_json, status, metrics_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    campaign.advertiserId,
    campaign.name,
    campaign.objective,
    JSON.stringify(campaign.targeting),
    JSON.stringify(campaign.creative),
    campaign.budgetCents,
    campaign.spentCents,
    campaign.bidStrategy,
    campaign.bidAmountCents || null,
    JSON.stringify(campaign.schedule),
    campaign.status,
    JSON.stringify(campaign.metrics),
    now,
    now
  ).run();
  
  return campaign;
}

export async function getAdCampaign(campaignId: string): Promise<AdvertisingCampaign | null> {
  const db = getDB();
  const row = await db.prepare("SELECT * FROM ad_campaigns WHERE id = ?").bind(campaignId).first();
  if (!row) return null;
  return mapCampaignRow(row);
}

export async function listAdCampaigns(filters?: {
  advertiserId?: string;
  status?: AdvertisingCampaign["status"];
  limit?: number;
  offset?: number;
}): Promise<{ items: AdvertisingCampaign[]; total: number }> {
  const db = getDB();
  
  let where = "WHERE 1=1";
  const params: unknown[] = [];
  
  if (filters?.advertiserId) {
    where += " AND advertiser_id = ?";
    params.push(filters.advertiserId);
  }
  if (filters?.status) {
    where += " AND status = ?";
    params.push(filters.status);
  }
  
  const countRow = await db.prepare(`SELECT COUNT(*) as c FROM ad_campaigns ${where}`)
    .bind(...params).first();
  const total = countRow?.c || 0;
  
  const limit = Math.min(100, Math.max(1, filters?.limit || 20));
  const offset = Math.max(0, filters?.offset || 0);
  
  const rows = await db.prepare(`
    SELECT * FROM ad_campaigns ${where}
    ORDER BY created_at DESC
    LIMIT ? OFFSET ?
  `).bind(...params, limit, offset).all();
  
  const items = (rows.results || []).map(mapCampaignRow);
  return { items, total };
}

function mapCampaignRow(row: any): AdvertisingCampaign {
  return {
    id: row.id,
    advertiserId: row.advertiser_id,
    name: row.name,
    objective: row.objective,
    targeting: JSON.parse(row.targeting_json || "{}"),
    creative: JSON.parse(row.creative_json || "{}"),
    budgetCents: row.budget_cents,
    spentCents: row.spent_cents,
    bidStrategy: row.bid_strategy,
    bidAmountCents: row.bid_amount_cents,
    schedule: JSON.parse(row.schedule_json || "{}"),
    status: row.status,
    metrics: JSON.parse(row.metrics_json || "{}"),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ============================================================
// Revenue Analytics & Forecasting
// ============================================================

export async function getRevenueAnalytics(filters: {
  startDate: string;
  endDate: string;
  groupBy?: "day" | "week" | "month";
  productType?: ProductType;
}): Promise<{
  summary: { totalRevenueCents: number; totalTransactions: number; avgOrderValue: number; growthRate: number };
  timeseries: Array<{ period: string; revenueCents: number; transactions: number }>;
  breakdown: Record<string, number>;
  topProducts: Array<{ productId: string; name: string; revenueCents: number; transactions: number }>;
}> {
  const db = getDB();
  
  const groupBy = filters.groupBy || "day";
  let dateFormat: string;
  switch (groupBy) {
    case "day": dateFormat = "%Y-%m-%d"; break;
    case "week": dateFormat = "%Y-%W"; break;
    case "month": dateFormat = "%Y-%m"; break;
  }
  
  let where = "WHERE status = 'paid' AND paid_at >= ? AND paid_at <= ?";
  const params: unknown[] = [filters.startDate, filters.endDate];
  
  if (filters.productType) {
    where += " AND EXISTS (SELECT 1 FROM products p WHERE p.id = i.product_id AND p.type = ?)";
    params.push(filters.productType);
  }
  
  // Summary
  const summaryRow = await db.prepare(`
    SELECT 
      SUM(total_cents) as total_revenue,
      COUNT(*) as transactions,
      AVG(total_cents) as avg_order
    FROM invoices ${where}
  `).bind(...params).first();
  
  // Previous period for growth
  const periodStart = new Date(filters.startDate);
  const periodEnd = new Date(filters.endDate);
  const periodDays = (periodEnd.getTime() - periodStart.getTime()) / (1000 * 60 * 60 * 24);
  const prevStart = new Date(periodStart.getTime() - periodDays * 24 * 60 * 60 * 1000).toISOString();
  const prevEnd = filters.startDate;
  
  const prevRow = await db.prepare(`
    SELECT SUM(total_cents) as total_revenue FROM invoices
    WHERE status = 'paid' AND paid_at >= ? AND paid_at <= ?
  `).bind(prevStart, prevEnd).first();
  
  const currentRevenue = summaryRow?.total_revenue || 0;
  const previousRevenue = prevRow?.total_revenue || 0;
  const growthRate = previousRevenue > 0 ? (currentRevenue - previousRevenue) / previousRevenue : 0;
  
  // Timeseries
  const tsRows = await db.prepare(`
    SELECT 
      strftime('${dateFormat}', paid_at) as period,
      SUM(total_cents) as revenue,
      COUNT(*) as transactions
    FROM invoices ${where}
    GROUP BY period
    ORDER BY period
  `).bind(...params).all();
  
  // Breakdown by product type (derived from invoices.items_json)
  const breakdownRows = await db.prepare(`
    SELECT
      COALESCE(p.type, json_extract(item.value, '$.type'), 'other') as type,
      SUM(COALESCE(CAST(json_extract(item.value, '$.amountCents') AS INTEGER), CAST(json_extract(item.value, '$.amount_cents') AS INTEGER), i.total_cents, 0)) as revenue
    FROM invoices i
    LEFT JOIN json_each(CASE WHEN json_valid(i.items_json) THEN i.items_json ELSE '[]' END) item
    LEFT JOIN products p ON p.id = COALESCE(json_extract(item.value, '$.productId'), json_extract(item.value, '$.product_id'))
    ${where}
    GROUP BY COALESCE(p.type, json_extract(item.value, '$.type'), 'other')
  `).bind(...params).all();
  
  const breakdown: Record<string, number> = {};
  for (const row of breakdownRows.results || []) {
    breakdown[String(row.type || "other")] = Number(row.revenue || 0);
  }
  
  // Top products
  const topRows = await db.prepare(`
    SELECT
      p.id,
      COALESCE(p.name, p.title, 'Product') as name,
      SUM(COALESCE(CAST(json_extract(item.value, '$.amountCents') AS INTEGER), CAST(json_extract(item.value, '$.amount_cents') AS INTEGER), i.total_cents, 0)) as revenue,
      COUNT(*) as transactions
    FROM invoices i
    JOIN json_each(CASE WHEN json_valid(i.items_json) THEN i.items_json ELSE '[]' END) item
    JOIN products p ON p.id = COALESCE(json_extract(item.value, '$.productId'), json_extract(item.value, '$.product_id'))
    ${where}
    GROUP BY p.id, name
    ORDER BY revenue DESC
    LIMIT 10
  `).bind(...params).all();
  
  return {
    summary: {
      totalRevenueCents: currentRevenue,
      totalTransactions: summaryRow?.transactions || 0,
      avgOrderValue: Math.round(summaryRow?.avg_order || 0),
      growthRate: Math.round(growthRate * 10000) / 100,
    },
    timeseries: (tsRows.results || []).map(r => ({
      period: r.period,
      revenueCents: r.revenue,
      transactions: r.transactions,
    })),
    breakdown,
    topProducts: (topRows.results || []).map(r => ({
      productId: r.id,
      name: r.name,
      revenueCents: r.revenue,
      transactions: r.transactions,
    })),
  };
}

export async function forecastRevenue(
  horizonDays: number = 30,
  method: "linear" | "seasonal" | "ml" = "linear"
): Promise<RevenueForecast> {
  const db = getDB();
  
  // Get historical data (last 90 days)
  const rows = await db.prepare(`
    SELECT 
      strftime('%Y-%m-%d', paid_at) as date,
      SUM(total_cents) as revenue
    FROM invoices
    WHERE status = 'paid' AND datetime(paid_at) >= datetime('now', '-90 days')
    GROUP BY date
    ORDER BY date
  `).all();
  
  const historical = (rows.results || []).map(r => ({
    date: r.date,
    revenue: r.revenue,
  }));
  
  // Simple linear regression forecast
  let predictedRevenue = 0;
  let trend = 0;
  
  if (historical.length >= 2) {
    const n = historical.length;
    const x = Array.from({ length: n }, (_, i) => i);
    const y = historical.map(h => h.revenue);
    
    const sumX = x.reduce((a, b) => a + b, 0);
    const sumY = y.reduce((a, b) => a + b, 0);
    const sumXY = x.reduce((sum, xi, i) => sum + xi * y[i], 0);
    const sumX2 = x.reduce((sum, xi) => sum + xi * xi, 0);
    
    const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
    const intercept = (sumY - slope * sumX) / n;
    
    trend = slope;
    predictedRevenue = slope * (n + horizonDays) + intercept;
  } else if (historical.length === 1) {
    predictedRevenue = historical[0].revenue * horizonDays;
  }
  
  // Confidence interval (simplified)
  const stdDev = historical.length > 1 
    ? Math.sqrt(historical.reduce((sum, h) => sum + Math.pow(h.revenue - historical.reduce((s, h2) => s + h2.revenue, 0) / historical.length, 2), 0) / historical.length)
    : predictedRevenue * 0.2;
  
  return {
    period: `${horizonDays}d`,
    predictedRevenueCents: Math.max(0, Math.round(predictedRevenue)),
    confidenceInterval: {
      lower: Math.max(0, Math.round(predictedRevenue - 1.96 * stdDev)),
      upper: Math.round(predictedRevenue + 1.96 * stdDev),
    },
    breakdown: { subscription: predictedRevenue * 0.6, marketplace: predictedRevenue * 0.2, advertising: predictedRevenue * 0.15, other: predictedRevenue * 0.05 },
    assumptions: [
      "Linear trend continuation",
      "No major market changes",
      "Seasonal patterns remain stable",
      "Customer acquisition rate constant",
    ],
    generatedAt: nowIso(),
  };
}

// ============================================================
// Route Registration
// ============================================================

export function registerAdvancedMonetizationRoutes(app: any): void {
  // Products
  app.post("/api/monetization/products", async (c: AppContext) => {
    const auth = await requireAdminAccess(c);
    if (!auth) return err("Admin access required", 403);
    
    const body = await c.req.json();
    const product = await createProduct(body);
    return json({ product }, 201);
  });
  
  app.get("/api/monetization/products", async (c: AppContext) => {
    const result = await listProducts({
      type: c.req.query("type") as ProductType,
      category: c.req.query("category"),
      isActive: c.req.query("is_active") === "true",
      isPublic: c.req.query("is_public") === "true",
      limit: Number(c.req.query("limit") || 20),
      offset: Number(c.req.query("offset") || 0),
    });
    return json(result);
  });
  
  app.get("/api/monetization/products/:id", async (c: AppContext) => {
    const product = await getProduct(c.req.param("id"));
    if (!product) return err("Product not found", 404);
    return json({ product });
  });
  
  // Subscription Tiers
  app.post("/api/monetization/products/:productId/tiers", async (c: AppContext) => {
    const auth = await requireAdminAccess(c);
    if (!auth) return err("Admin access required", 403);
    
    const body = await c.req.json();
    const tier = await createSubscriptionTier({ ...body, productId: c.req.param("productId") });
    return json({ tier }, 201);
  });
  
  app.get("/api/monetization/products/:productId/tiers", async (c: AppContext) => {
    const tiers = await getSubscriptionTiers(c.req.param("productId"));
    return json({ tiers });
  });
  
  // Subscriptions
  app.post("/api/monetization/subscriptions", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const { product_id, tier_id, payment_method_id, trial_days, metadata } = await c.req.json();
    const subscription = await createSubscription(auth.uid, product_id, { tierId: tier_id, paymentMethodId: payment_method_id, trialDays: trial_days, metadata });
    return json({ subscription }, 201);
  });
  
  app.get("/api/monetization/subscriptions", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const subscriptions = await getUserSubscriptions(auth.uid);
    return json({ subscriptions });
  });
  
  app.get("/api/monetization/subscriptions/:id", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const subscription = await getSubscription(c.req.param("id"));
    if (!subscription || subscription.userId !== auth.uid) return err("Not found", 404);
    return json({ subscription });
  });
  
  app.post("/api/monetization/subscriptions/:id/cancel", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const { immediate, reason } = await c.req.json();
    const sub = await getSubscription(c.req.param("id"));
    if (!sub || sub.userId !== auth.uid) return err("Not found", 404);
    
    const updated = await cancelSubscription(c.req.param("id"), { immediate, reason });
    return json({ subscription: updated });
  });
  
  app.post("/api/monetization/subscriptions/:id/pause", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const sub = await getSubscription(c.req.param("id"));
    if (!sub || sub.userId !== auth.uid) return err("Not found", 404);
    
    const updated = await pauseSubscription(c.req.param("id"));
    return json({ subscription: updated });
  });
  
  app.post("/api/monetization/subscriptions/:id/resume", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const sub = await getSubscription(c.req.param("id"));
    if (!sub || sub.userId !== auth.uid) return err("Not found", 404);
    
    const updated = await resumeSubscription(c.req.param("id"));
    return json({ subscription: updated });
  });
  
  app.post("/api/monetization/subscriptions/:id/change-tier", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const { tier_id, prorate, immediate } = await c.req.json();
    const sub = await getSubscription(c.req.param("id"));
    if (!sub || sub.userId !== auth.uid) return err("Not found", 404);
    
    const updated = await changeSubscriptionTier(c.req.param("id"), tier_id, { prorate, immediate });
    return json({ subscription: updated });
  });
  
  // Wallet
  app.get("/api/monetization/wallet", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const wallet = await getWallet(auth.uid);
    return json({ wallet });
  });
  
  app.post("/api/monetization/wallet/transactions", async (c: AppContext) => {
    // Wallet credits/refunds/bonuses mint balance: this endpoint was letting
    // any authenticated user credit their own wallet arbitrary amountCents
    // with no payment verification. Restrict to admins (manual adjustments);
    // real purchases flow through the Razorpay-verified billing paths.
    const auth = await requireAdminAccess(c);
    if (!auth) return err("Admin access required", 403);

    const data = await c.req.json().catch(() => ({}));
    const { type, amountCents } = data ?? {};
    const WALLET_TYPES = ["credit", "debit", "hold", "release", "refund", "payout", "fee", "bonus"];
    if (!WALLET_TYPES.includes(type)) return err("Invalid wallet transaction type", 400);
    if (!Number.isInteger(amountCents) || amountCents <= 0 || amountCents > 1_000_000_000) {
      return err("amountCents must be a positive integer", 400);
    }
    if (data.currency !== undefined && !/^[A-Z]{3}$/.test(String(data.currency))) {
      return err("currency must be a three-letter code", 400);
    }
    try {
      const transaction = await createWalletTransaction(auth.uid, { ...data, currency: data.currency || "USD" });
      return json({ transaction }, 201);
    } catch (error) {
      return err(error instanceof Error ? error.message : "Wallet transaction failed", 400);
    }
  });
  
  // Coupons
  app.post("/api/monetization/coupons", async (c: AppContext) => {
    const auth = await requireAdminAccess(c);
    if (!auth) return err("Admin access required", 403);
    
    const body = await c.req.json();
    const coupon = await createCoupon(body);
    return json({ coupon }, 201);
  });
  
  app.post("/api/monetization/coupons/validate", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const { code, items } = await c.req.json();
    const result = await validateCoupon(code, auth.uid, items);
    return json(result);
  });
  
  // Marketplace
  app.post("/api/marketplace/listings", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const listing = await createMarketplaceListing(auth.uid, body);
    return json({ listing }, 201);
  });
  
  app.get("/api/marketplace/listings", async (c: AppContext) => {
    const result = await searchMarketplace({
      query: c.req.query("q"),
      category: c.req.query("category"),
      tags: c.req.query("tags")?.split(","),
      minPrice: Number(c.req.query("min_price") || 0),
      maxPrice: Number(c.req.query("max_price") || 0),
      status: c.req.query("status") as MarketplaceListing["status"],
      sellerId: c.req.query("seller_id"),
      sortBy: c.req.query("sort") as "relevance" | "price_asc" | "price_desc" | "newest" | "popular",
      limit: Number(c.req.query("limit") || 20),
      offset: Number(c.req.query("offset") || 0),
    });
    return json(result);
  });
  
  app.get("/api/marketplace/listings/:id", async (c: AppContext) => {
    const listing = await getMarketplaceListing(c.req.param("id"));
    if (!listing) return err("Listing not found", 404);
    return json({ listing });
  });

  // `POST /api/marketplace/orders` is owned by marketplace.ts (mounted earlier).
  app.post("/api/marketplace/orders/:id/complete", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const order = await completeMarketplaceOrder(c.req.param("id"), auth.uid);
    return json({ order });
  });
  
  // Advertising
  app.post("/api/ads/campaigns", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const campaign = await createAdCampaign(auth.uid, body);
    return json({ campaign }, 201);
  });
  
  app.get("/api/ads/campaigns", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const result = await listAdCampaigns({
      advertiserId: auth.uid,
      status: c.req.query("status") as AdvertisingCampaign["status"],
      limit: Number(c.req.query("limit") || 20),
      offset: Number(c.req.query("offset") || 0),
    });
    return json(result);
  });
  
  app.get("/api/ads/campaigns/:id", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const campaign = await getAdCampaign(c.req.param("id"));
    if (!campaign || campaign.advertiserId !== auth.uid) return err("Not found", 404);
    return json({ campaign });
  });
  
  // Analytics
  app.get("/api/monetization/analytics/revenue", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const analytics = await getRevenueAnalytics({
      startDate: c.req.query("start_date") || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
      endDate: c.req.query("end_date") || new Date().toISOString().split("T")[0],
      groupBy: c.req.query("group_by") as "day" | "week" | "month",
      productType: c.req.query("product_type") as ProductType,
    });
    return json({ analytics });
  });
  
  app.get("/api/monetization/analytics/forecast", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const forecast = await forecastRevenue(
      Number(c.req.query("horizon_days") || 30),
      c.req.query("method") as "linear" | "seasonal" | "ml"
    );
    return json({ forecast });
  });
}