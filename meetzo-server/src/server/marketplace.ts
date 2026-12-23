/**
 * Advanced Marketplace & Creator Economy Platform
 * 
 * Complete e-commerce system for digital goods, services, subscriptions,
 * virtual items, creator monetization, and affiliate programs
 */

import { Context } from "hono";
import { getDB, json, err, checkRateLimit } from "./env.js";
import { nowIso } from "../shared/common.js";
import crypto from "node:crypto";
import { createNotification } from "./notifications.js";

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

export type ProductType = "digital" | "physical" | "service" | "subscription" | "virtual_item" | "course" | "consultation" | "experience";
export type ProductStatus = "draft" | "pending_review" | "active" | "paused" | "rejected" | "archived";
export type OrderStatus = "pending" | "paid" | "processing" | "shipped" | "delivered" | "completed" | "cancelled" | "refunded" | "disputed";
export type TransactionType = "purchase" | "subscription" | "tip" | "commission" | "payout" | "refund" | "fee";
export type PayoutStatus = "pending" | "processing" | "completed" | "failed" | "cancelled";
export type AffiliateStatus = "pending" | "active" | "suspended" | "terminated";

export interface Product {
  id: string;
  creatorId: string;
  title: string;
  description: string;
  type: ProductType;
  status: ProductStatus;
  category: string;
  tags: string[];
  price: number; // in cents
  currency: string;
  compareAtPrice?: number;
  images: string[];
  videos?: string[];
  thumbnailUrl?: string;
  inventory: ProductInventory;
  variants: ProductVariant[];
  digitalAssets: DigitalAsset[];
  seo: ProductSEO;
  settings: ProductSettings;
  stats: ProductStats;
  createdAt: string;
  updatedAt: string;
  publishedAt?: string;
}

export interface ProductInventory {
  trackQuantity: boolean;
  quantity: number;
  lowStockThreshold: number;
  allowBackorder: boolean;
  sku?: string;
  barcode?: string;
  weight?: number; // grams
  dimensions?: { length: number; width: number; height: number }; // cm
}

export interface ProductVariant {
  id: string;
  name: string; // e.g., "Size", "Color"
  options: VariantOption[];
  priceAdjustment: number; // cents, can be negative
}

export interface VariantOption {
  value: string;
  sku?: string;
  quantity: number;
  priceAdjustment: number;
  imageUrl?: string;
}

export interface DigitalAsset {
  id: string;
  name: string;
  type: "file" | "video" | "audio" | "document" | "software" | "license_key" | "download_link";
  url: string;
  size: number; // bytes
  mimeType: string;
  downloadLimit?: number;
  expiryDays?: number;
  isLicenseKey: boolean;
  licenseKeys?: string[];
}

export interface ProductSEO {
  metaTitle?: string;
  metaDescription?: string;
  slug: string;
  keywords: string[];
}

export interface ProductSettings {
  isFeatured: boolean;
  requiresShipping: boolean;
  shippingProfileId?: string;
  taxCategory: string;
  ageRestricted: boolean;
  adultContent: boolean;
  purchaseLimit?: number; // per user
  saleStartDate?: string;
  saleEndDate?: string;
  salePrice?: number;
  visibility: "public" | "unlisted" | "private" | "followers" | "subscribers";
  allowReviews: boolean;
  allowQuestions: boolean;
  autoFulfillDigital: boolean;
}

export interface ProductStats {
  views: number;
  purchases: number;
  revenue: number; // cents
  conversionRate: number;
  averageRating: number;
  reviewCount: number;
  favoriteCount: number;
  shareCount: number;
}

export interface Order {
  id: string;
  buyerId: string;
  items: OrderItem[];
  subtotal: number;
  tax: number;
  shipping: number;
  discount: number;
  total: number;
  currency: string;
  status: OrderStatus;
  paymentId?: string;
  paymentMethod?: string;
  shippingAddress?: ShippingAddress;
  billingAddress?: ShippingAddress;
  notes?: string;
  metadata?: Record<string, unknown>;
  fulfilledAt?: string;
  cancelledAt?: string;
  refundedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrderItem {
  id: string;
  productId: string;
  variantId?: string;
  variantOptions?: Record<string, string>;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  creatorId: string;
  commissionRate: number; // percentage
  commissionAmount: number;
  fulfillmentStatus: "pending" | "processing" | "fulfilled" | "cancelled";
  digitalDelivery?: DigitalDelivery;
}

export interface DigitalDelivery {
  downloadUrl: string;
  downloadCount: number;
  downloadLimit: number;
  expiresAt: string;
  licenseKey?: string;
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
  email?: string;
}

export interface Transaction {
  id: string;
  orderId?: string;
  userId: string;
  creatorId?: string;
  type: TransactionType;
  amount: number; // cents (positive for income, negative for expense)
  currency: string;
  status: "pending" | "completed" | "failed" | "refunded";
  description: string;
  fee: number;
  netAmount: number;
  metadata?: Record<string, unknown>;
  createdAt: string;
  completedAt?: string;
}

export interface Payout {
  id: string;
  creatorId: string;
  amount: number; // cents
  currency: string;
  status: PayoutStatus;
  method: "bank_transfer" | "paypal" | "stripe" | "wise" | "crypto";
  accountDetails: Record<string, string>;
  transactions: string[]; // transaction IDs
  fee: number;
  netAmount: number;
  processedAt?: string;
  failedReason?: string;
  createdAt: string;
}

export interface CreatorProfile {
  uid: string;
  displayName: string;
  bio: string;
  avatarUrl?: string;
  bannerUrl?: string;
  website?: string;
  socialLinks: Record<string, string>;
  categories: string[];
  isVerified: boolean;
  verificationTier: "none" | "basic" | "premium" | "partner";
  stats: CreatorStats;
  payoutSettings: PayoutSettings;
  affiliateProgram: AffiliateProgram;
  createdAt: string;
  updatedAt: string;
}

export interface CreatorStats {
  totalProducts: number;
  activeProducts: number;
  totalSales: number;
  totalRevenue: number; // cents
  totalOrders: number;
  averageRating: number;
  totalFollowers: number;
  monthlyRevenue: number;
  pendingPayout: number;
  lifetimePayout: number;
}

export interface PayoutSettings {
  minimumPayout: number; // cents
  payoutSchedule: "daily" | "weekly" | "biweekly" | "monthly";
  payoutDay: number; // 1-31 for monthly, 0-6 for weekly
  autoPayout: boolean;
  defaultMethod: "bank_transfer" | "paypal" | "stripe" | "wise" | "crypto";
  bankDetails?: BankDetails;
  paypalEmail?: string;
  stripeAccountId?: string;
  wiseAccountId?: string;
  cryptoAddress?: string;
}

export interface BankDetails {
  accountHolderName: string;
  accountNumber: string;
  routingNumber: string;
  bankName: string;
  accountType: "checking" | "savings";
  swiftBic?: string;
  iban?: string;
  country: string;
}

export interface AffiliateProgram {
  isEnabled: boolean;
  commissionRate: number; // percentage
  cookieDuration: number; // days
  minimumPayout: number;
  approvedAffiliates: number;
  totalReferrals: number;
  totalCommissions: number;
}

export interface Affiliate {
  id: string;
  creatorId: string;
  affiliateId: string;
  status: AffiliateStatus;
  commissionRate: number;
  customLinks: AffiliateLink[];
  stats: AffiliateStats;
  joinedAt: string;
}

export interface AffiliateLink {
  id: string;
  productId?: string;
  url: string;
  code: string;
  clicks: number;
  conversions: number;
  revenue: number;
  createdAt: string;
}

export interface AffiliateStats {
  totalClicks: number;
  totalConversions: number;
  totalRevenue: number;
  pendingCommissions: number;
  paidCommissions: number;
  conversionRate: number;
}

export interface Review {
  id: string;
  productId: string;
  buyerId: string;
  orderId: string;
  rating: number; // 1-5
  title: string;
  content: string;
  images: string[];
  isVerifiedPurchase: boolean;
  isAnonymous: boolean;
  helpfulCount: number;
  unhelpfulCount: number;
  creatorResponse?: CreatorReviewResponse;
  createdAt: string;
  updatedAt: string;
}

export interface CreatorReviewResponse {
  content: string;
  respondedAt: string;
}

export interface Question {
  id: string;
  productId: string;
  askerId: string;
  question: string;
  answer?: string;
  answeredBy?: string;
  answeredAt?: string;
  isPublic: boolean;
  upvotes: number;
  createdAt: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  parentId?: string;
  imageUrl?: string;
  sortOrder: number;
  isActive: boolean;
  productCount: number;
}

export interface Collection {
  id: string;
  creatorId: string;
  name: string;
  description: string;
  productIds: string[];
  isPublic: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface Coupon {
  id: string;
  creatorId: string;
  code: string;
  name: string;
  description: string;
  type: "percentage" | "fixed" | "free_shipping";
  value: number;
  currency: string;
  minOrderAmount?: number;
  maxDiscount?: number;
  usageLimit: number;
  usageCount: number;
  perUserLimit: number;
  appliesTo: "all" | "products" | "categories" | "collections";
  targetIds: string[];
  startsAt: string;
  expiresAt?: string;
  isActive: boolean;
  createdAt: string;
}

export interface GiftCard {
  id: string;
  code: string;
  buyerId: string;
  recipientEmail?: string;
  recipientName?: string;
  amount: number;
  currency: string;
  balance: number;
  status: "active" | "redeemed" | "expired" | "cancelled";
  expiresAt?: string;
  message?: string;
  createdAt: string;
  redeemedAt?: string;
}

// ============================================================================
// PRODUCT MANAGEMENT
// ============================================================================

/**
 * Create a new product
 */
export async function createProduct(
  creatorId: string,
  data: {
    title: string;
    description: string;
    type: ProductType;
    category: string;
    tags?: string[];
    price: number;
    currency?: string;
    compareAtPrice?: number;
    images: string[];
    videos?: string[];
    inventory?: Partial<ProductInventory>;
    variants?: ProductVariant[];
    digitalAssets?: DigitalAsset[];
    seo?: Partial<ProductSEO>;
    settings?: Partial<ProductSettings>;
  }
): Promise<Product> {
  const db = getDB();
  const now = nowIso();
  
  // Verify creator
  const creator = await getCreatorProfile(creatorId);
  if (!creator) throw new Error("Creator not found");
  
  const id = `prod_${Date.now()}_${crypto.randomBytes(8).toString("hex")}`;
  const slug = generateSlug(data.title, id);
  
  const defaultInventory: ProductInventory = {
    trackQuantity: data.type !== "digital" && data.type !== "subscription",
    quantity: data.type === "digital" ? 999999 : 0,
    lowStockThreshold: 5,
    allowBackorder: false,
    ...data.inventory
  };
  
  const defaultSettings: ProductSettings = {
    isFeatured: false,
    requiresShipping: data.type === "physical",
    taxCategory: "standard",
    ageRestricted: false,
    adultContent: false,
    visibility: "public",
    allowReviews: true,
    allowQuestions: true,
    autoFulfillDigital: true,
    ...data.settings
  };
  
  const defaultSEO: ProductSEO = {
    slug,
    metaTitle: data.title.slice(0, 60),
    metaDescription: data.description.slice(0, 160),
    keywords: data.tags || [],
    ...data.seo
  };
  
  const product: Product = {
    id,
    creatorId,
    title: data.title,
    description: data.description,
    type: data.type,
    status: "draft",
    category: data.category,
    tags: data.tags || [],
    price: data.price,
    currency: data.currency || "USD",
    compareAtPrice: data.compareAtPrice,
    images: data.images,
    videos: data.videos,
    thumbnailUrl: data.images[0],
    inventory: defaultInventory,
    variants: data.variants || [],
    digitalAssets: data.digitalAssets || [],
    seo: defaultSEO,
    settings: defaultSettings,
    stats: {
      views: 0,
      purchases: 0,
      revenue: 0,
      conversionRate: 0,
      averageRating: 0,
      reviewCount: 0,
      favoriteCount: 0,
      shareCount: 0
    },
    createdAt: now,
    updatedAt: now
  };
  
  await db.prepare(`
    INSERT INTO products (id, creator_id, title, description, type, status, category, tags,
                          price, currency, compare_at_price, images, videos, thumbnail_url,
                          inventory, variants, digital_assets, seo, settings, stats,
                          created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, creatorId, product.title, product.description, product.type, product.status,
    product.category, JSON.stringify(product.tags),
    product.price, product.currency, product.compareAtPrice || null,
    JSON.stringify(product.images), JSON.stringify(product.videos || []), product.thumbnailUrl,
    JSON.stringify(product.inventory), JSON.stringify(product.variants),
    JSON.stringify(product.digitalAssets), JSON.stringify(product.seo),
    JSON.stringify(product.settings), JSON.stringify(product.stats),
    now, now
  ).run();
  
  return product;
}

function generateSlug(title: string, id: string): string {
  return title.toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 50) + "-" + id.slice(-8);
}

/**
 * Get product by ID
 */
export async function getProduct(productId: string): Promise<Product | null> {
  const db = getDB();
  
  const row = await db.prepare("SELECT * FROM products WHERE id = ?").bind(productId).first<Record<string, unknown>>();
  if (!row) return null;
  
  return mapRowToProduct(row);
}

function mapRowToProduct(row: Record<string, unknown>): Product {
  return {
    id: row.id as string,
    creatorId: row.creator_id as string,
    title: row.title as string,
    description: row.description as string,
    type: row.type as ProductType,
    status: row.status as ProductStatus,
    category: row.category as string,
    tags: JSON.parse(row.tags as string || "[]"),
    price: Number(row.price),
    currency: row.currency as string,
    compareAtPrice: row.compare_at_price as number | undefined,
    images: JSON.parse(row.images as string || "[]"),
    videos: JSON.parse(row.videos as string || "[]"),
    thumbnailUrl: row.thumbnail_url as string | undefined,
    inventory: JSON.parse(row.inventory as string || "{}"),
    variants: JSON.parse(row.variants as string || "[]"),
    digitalAssets: JSON.parse(row.digital_assets as string || "[]"),
    seo: JSON.parse(row.seo as string || "{}"),
    settings: JSON.parse(row.settings as string || "{}"),
    stats: JSON.parse(row.stats as string || "{}"),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
    publishedAt: row.published_at as string | undefined
  };
}

/**
 * Update product
 */
export async function updateProduct(
  productId: string,
  creatorId: string,
  updates: Partial<Product>
): Promise<Product | null> {
  const db = getDB();
  
  const product = await getProduct(productId);
  if (!product || product.creatorId !== creatorId) return null;
  if (product.status === "active" && updates.status && updates.status !== "active") {
    // Allow pausing/archiving
  }
  
  const now = nowIso();
  const setParts: string[] = [];
  const params: unknown[] = [];
  
  const allowedFields = ["title", "description", "category", "tags", "price", "currency", "compare_at_price",
    "images", "videos", "thumbnail_url", "inventory", "variants", "digital_assets", "seo", "settings", "status"];
  
  for (const [key, value] of Object.entries(updates)) {
    const dbKey = key.replace(/([A-Z])/g, "_$1").toLowerCase();
    if (allowedFields.includes(dbKey)) {
      setParts.push(`${dbKey} = ?`);
      if (typeof value === "object") {
        params.push(JSON.stringify(value));
      } else {
        params.push(value);
      }
    }
  }
  
  if (updates.status === "active" && !product.publishedAt) {
    setParts.push("published_at = ?");
    params.push(now);
  }
  
  if (setParts.length === 0) return product;
  
  setParts.push("updated_at = ?");
  params.push(now, productId);
  
  await db.prepare(`UPDATE products SET ${setParts.join(", ")} WHERE id = ?`).bind(...params).run();
  
  return getProduct(productId);
}

/**
 * Submit product for review
 */
export async function submitForReview(productId: string, creatorId: string): Promise<Product | null> {
  return updateProduct(productId, creatorId, { status: "pending_review" });
}

/**
 * Approve/reject product (admin)
 */
export async function moderateProduct(productId: string, approved: boolean, reason?: string): Promise<Product | null> {
  const db = getDB();
  const now = nowIso();
  
  const product = await getProduct(productId);
  if (!product) return null;
  
  const newStatus = approved ? "active" : "rejected";
  
  await db.prepare("UPDATE products SET status = ?, updated_at = ?, rejection_reason = ? WHERE id = ?")
    .bind(newStatus, now, reason || null, productId).run();
  
  if (product.status !== newStatus && product.creatorId) {
    const title = approved ? "Your marketplace listing is live" : "Marketplace listing needs changes";
    const body = approved
      ? `“${product.title}” has been approved and is now visible in the marketplace.`
      : `“${product.title}” was not approved.${reason?.trim() ? ` Review note: ${reason.trim().slice(0, 500)}` : " Please review the listing and submit it again."}`;
    await createNotification({
      uid: product.creatorId,
      category: "system",
      kind: approved ? "marketplace_product_approved" : "marketplace_product_rejected",
      title,
      body,
      url: "/ecosystem?module=marketplace",
      entityType: "marketplace_product",
      entityId: productId,
      dedupeKey: `marketplace_review:${productId}:${product.status}:${newStatus}:${now}`,
      priority: 3,
    }).catch(() => console.warn("[marketplace_review_notification_failed]", { productId, status: newStatus }));
  }
  
  return getProduct(productId);
}

/**
 * List products
 */
export async function listProducts(filters: {
  creatorId?: string;
  status?: ProductStatus;
  type?: ProductType;
  category?: string;
  tag?: string;
  search?: string;
  minPrice?: number;
  maxPrice?: number;
  featured?: boolean;
  limit?: number;
  offset?: number;
  sortBy?: "newest" | "popular" | "price_asc" | "price_desc" | "rating" | "trending";
}): Promise<{ products: Product[]; total: number }> {
  const db = getDB();
  
  let where = "WHERE 1=1";
  const params: unknown[] = [];
  
  if (filters.creatorId) { where += " AND creator_id = ?"; params.push(filters.creatorId); }
  if (filters.status) { where += " AND status = ?"; params.push(filters.status); }
  if (filters.type) { where += " AND type = ?"; params.push(filters.type); }
  if (filters.category) { where += " AND category = ?"; params.push(filters.category); }
  if (filters.tag) { where += " AND tags LIKE ?"; params.push(`%${filters.tag}%`); }
  if (filters.search) { where += " AND (title LIKE ? OR description LIKE ?)"; params.push(`%${filters.search}%`, `%${filters.search}%`); }
  if (filters.minPrice) { where += " AND price >= ?"; params.push(filters.minPrice); }
  if (filters.maxPrice) { where += " AND price <= ?"; params.push(filters.maxPrice); }
  if (filters.featured) { where += " AND json_extract(settings, '$.isFeatured') = 1"; }
  
  // Default to active products for public queries
  if (!filters.creatorId && !filters.status) {
    where += " AND status = 'active'";
  }
  
  let orderBy = "created_at DESC";
  if (filters.sortBy === "popular") orderBy = "json_extract(stats, '$.purchases') DESC";
  else if (filters.sortBy === "price_asc") orderBy = "price ASC";
  else if (filters.sortBy === "price_desc") orderBy = "price DESC";
  else if (filters.sortBy === "rating") orderBy = "json_extract(stats, '$.averageRating') DESC";
  else if (filters.sortBy === "trending") orderBy = "(json_extract(stats, '$.views') * 0.3 + json_extract(stats, '$.purchases') * 0.7) DESC";
  
  const limit = Math.min(100, Math.max(1, filters.limit || 20));
  const offset = Math.max(0, filters.offset || 0);
  
  const countRow = await db.prepare(`SELECT COUNT(*) as count FROM products ${where}`).bind(...params).first<{ count: number }>();
  const total = countRow?.count || 0;
  
  const rows = await db.prepare(`SELECT * FROM products ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`).bind(...params, limit, offset).all<Record<string, unknown>>();
  
  return {
    products: (rows.results || []).map(mapRowToProduct),
    total
  };
}

/**
 * Get creator's products
 */
export async function getCreatorProducts(creatorId: string, status?: ProductStatus): Promise<Product[]> {
  return listProducts({ creatorId, status }).then(r => r.products);
}

// ============================================================================
// ORDERS & CHECKOUT
// ============================================================================

/**
 * Create order from cart
 */
export async function createOrder(
  buyerId: string,
  items: Array<{
    productId: string;
    variantId?: string;
    variantOptions?: Record<string, string>;
    quantity: number;
  }>,
  shippingAddress?: ShippingAddress,
  billingAddress?: ShippingAddress,
  couponCode?: string
): Promise<Order | null> {
  const db = getDB();
  const now = nowIso();
  
  // Validate and calculate prices
  let subtotal = 0;
  const orderItems: OrderItem[] = [];
  
  for (const item of items) {
    const product = await getProduct(item.productId);
    if (!product || product.status !== "active") return null;
    if (product.type === "physical" && product.inventory.trackQuantity && product.inventory.quantity < item.quantity) return null;
    
    let unitPrice = product.price;
    
    // Check sale price
    if (product.settings.salePrice && product.settings.saleStartDate && product.settings.saleEndDate) {
      const nowDate = new Date(now);
      const start = new Date(product.settings.saleStartDate);
      const end = new Date(product.settings.saleEndDate);
      if (nowDate >= start && nowDate <= end) {
        unitPrice = product.settings.salePrice;
      }
    }
    
    // Apply variant price adjustment
    if (item.variantId) {
      const variant = product.variants.find(v => v.id === item.variantId);
      if (variant) {
        unitPrice += variant.priceAdjustment;
        if (item.variantOptions) {
          for (const [name, value] of Object.entries(item.variantOptions)) {
            const option = variant.options.find(o => o.value === value);
            if (option) unitPrice += option.priceAdjustment;
          }
        }
      }
    }
    
    const totalPrice = unitPrice * item.quantity;
    subtotal += totalPrice;
    
    const commissionRate = 0.15; // 15% platform fee
    orderItems.push({
      id: `oi_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
      productId: item.productId,
      variantId: item.variantId,
      variantOptions: item.variantOptions,
      quantity: item.quantity,
      unitPrice,
      totalPrice,
      creatorId: product.creatorId,
      commissionRate: commissionRate * 100,
      commissionAmount: Math.round(totalPrice * commissionRate),
      fulfillmentStatus: "pending"
    });
  }
  
  // Apply coupon
  let discount = 0;
  if (couponCode) {
    const coupon = await validateCoupon(couponCode, buyerId, subtotal, orderItems.map(i => i.productId));
    if (coupon) {
      if (coupon.type === "percentage") {
        discount = Math.round(subtotal * coupon.value / 100);
        if (coupon.maxDiscount) discount = Math.min(discount, coupon.maxDiscount);
      } else if (coupon.type === "fixed") {
        discount = Math.min(coupon.value, subtotal);
      }
    }
  }
  
  // Calculate tax (simplified - 10%)
  const taxableAmount = subtotal - discount;
  const tax = Math.round(taxableAmount * 0.1);
  
  // Calculate shipping
  let shipping = 0;
  const hasPhysical = orderItems.some(item => {
    const prod = getProduct(item.productId);
    return prod.then(p => p?.type === "physical" && p?.settings.requiresShipping);
  });
  if (await hasPhysical) {
    shipping = 999; // $9.99 flat rate
  }
  
  const total = subtotal - discount + tax + shipping;
  
  const id = `ord_${Date.now()}_${crypto.randomBytes(8).toString("hex")}`;
  
  const order: Order = {
    id,
    buyerId,
    items: orderItems,
    subtotal,
    tax,
    shipping,
    discount,
    total,
    currency: "USD",
    status: "pending",
    shippingAddress,
    billingAddress,
    createdAt: now,
    updatedAt: now
  };
  
  await db.prepare(`
    INSERT INTO orders (id, buyer_id, items, subtotal, tax, shipping, discount, total, currency, status,
                        shipping_address, billing_address, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, buyerId, JSON.stringify(orderItems), subtotal, tax, shipping, discount, total,
    "USD", "pending",
    JSON.stringify(shippingAddress || {}), JSON.stringify(billingAddress || {}),
    now, now
  ).run();
  
  // Reserve inventory
  for (const item of orderItems) {
    const product = await getProduct(item.productId);
    if (product && product.inventory.trackQuantity) {
      await db.prepare("UPDATE products SET inventory = json_set(inventory, '$.quantity', json_extract(inventory, '$.quantity') - ?) WHERE id = ?")
        .bind(item.quantity, item.productId).run();
    }
  }
  
  return order;
}

/**
 * Get order by ID
 */
export async function getOrder(orderId: string): Promise<Order | null> {
  const db = getDB();
  
  const row = await db.prepare("SELECT * FROM orders WHERE id = ?").bind(orderId).first<Record<string, unknown>>();
  if (!row) return null;
  
  return {
    id: row.id as string,
    buyerId: row.buyer_id as string,
    items: JSON.parse(row.items as string),
    subtotal: Number(row.subtotal),
    tax: Number(row.tax),
    shipping: Number(row.shipping),
    discount: Number(row.discount),
    total: Number(row.total),
    currency: row.currency as string,
    status: row.status as OrderStatus,
    paymentId: row.payment_id as string | undefined,
    paymentMethod: row.payment_method as string | undefined,
    shippingAddress: JSON.parse(row.shipping_address as string || "{}"),
    billingAddress: JSON.parse(row.billing_address as string || "{}"),
    notes: row.notes as string | undefined,
    metadata: JSON.parse(row.metadata as string || "{}"),
    fulfilledAt: row.fulfilled_at as string | undefined,
    cancelledAt: row.cancelled_at as string | undefined,
    refundedAt: row.refunded_at as string | undefined,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string
  };
}

/**
 * Process payment for order
 */
export async function processOrderPayment(
  orderId: string,
  paymentId: string,
  paymentMethod: string
): Promise<Order | null> {
  const db = getDB();
  const now = nowIso();
  
  const order = await getOrder(orderId);
  if (!order || order.status !== "pending") return null;
  
  await db.prepare(`
    UPDATE orders SET status = 'paid', payment_id = ?, payment_method = ?, updated_at = ? WHERE id = ?
  `).bind(paymentId, paymentMethod, now, orderId).run();
  
  // Create transactions for each creator
  for (const item of order.items) {
    await createTransaction({
      orderId,
      userId: order.buyerId,
      creatorId: item.creatorId,
      type: "purchase",
      amount: item.totalPrice,
      currency: order.currency,
      status: "completed",
      description: `Purchase of ${item.quantity}x product`,
      fee: item.commissionAmount,
      netAmount: item.totalPrice - item.commissionAmount,
      metadata: { productId: item.productId, quantity: item.quantity }
    });
  }
  
  // Fulfill digital products
  for (const item of order.items) {
    const product = await getProduct(item.productId);
    if (product && product.type === "digital" && product.settings.autoFulfillDigital) {
      await fulfillDigitalOrder(orderId, item.id);
    }
  }
  
  return getOrder(orderId);
}

async function fulfillDigitalOrder(orderId: string, itemId: string): Promise<void> {
  const db = getDB();
  const now = nowIso();
  
  const order = await getOrder(orderId);
  if (!order) return;
  
  const item = order.items.find(i => i.id === itemId);
  if (!item) return;
  
  const product = await getProduct(item.productId);
  if (!product) return;
  
  const licenseAsset = product.digitalAssets.find(a => a.isLicenseKey && Array.isArray(a.licenseKeys) && a.licenseKeys.length > 0);
  const licenseKey = licenseAsset?.licenseKeys?.pop();
  if (licenseAsset && licenseKey) {
    await db.prepare("UPDATE products SET digital_assets = ?, updated_at = ? WHERE id = ?")
      .bind(JSON.stringify(product.digitalAssets), now, product.id).run();
  }
  const digitalDelivery: DigitalDelivery = {
    downloadUrl: `${process.env.CDN_URL || "https://cdn.meetzo.online"}/orders/${orderId}/${itemId}/download`,
    downloadCount: 0,
    downloadLimit: product.digitalAssets[0]?.downloadLimit || 5,
    expiresAt: new Date(Date.now() + (product.digitalAssets[0]?.expiryDays || 30) * 24 * 60 * 60 * 1000).toISOString(),
    licenseKey
  };
  
  // Update order item (JSON array index must be part of the SQLite JSON path literal)
  const itemIndex = order.items.indexOf(item);
  if (!Number.isInteger(itemIndex) || itemIndex < 0) return;
  await db.prepare(`UPDATE orders SET items = json_set(items, '$[${itemIndex}].digitalDelivery', ?) WHERE id = ?`)
    .bind(JSON.stringify(digitalDelivery), orderId).run();
  
  await db.prepare(`UPDATE orders SET items = json_set(items, '$[${itemIndex}].fulfillmentStatus', 'fulfilled') WHERE id = ?`)
    .bind(orderId).run();
}

/**
 * Cancel order
 */
export async function cancelOrder(orderId: string, actorId: string, reason?: string): Promise<Order | null> {
  const db = getDB();
  const now = nowIso();
  
  const order = await getOrder(orderId);
  if (!order) return null;
  if (order.buyerId !== actorId && !order.items.some(i => i.creatorId === actorId)) return null;
  if (["completed", "cancelled", "refunded"].includes(order.status)) return null;
  
  // Restore inventory
  for (const item of order.items) {
    const product = await getProduct(item.productId);
    if (product && product.inventory.trackQuantity) {
      await db.prepare("UPDATE products SET inventory = json_set(inventory, '$.quantity', json_extract(inventory, '$.quantity') + ?) WHERE id = ?")
        .bind(item.quantity, item.productId).run();
    }
  }
  
  await db.prepare("UPDATE orders SET status = 'cancelled', cancelled_at = ?, updated_at = ? WHERE id = ?")
    .bind(now, now, orderId).run();
  
  return getOrder(orderId);
}

// ============================================================================
// TRANSACTIONS & PAYOUTS
// ============================================================================

async function createTransaction(data: {
  orderId?: string;
  userId: string;
  creatorId?: string;
  type: TransactionType;
  amount: number;
  currency: string;
  status: "pending" | "completed" | "failed" | "refunded";
  description: string;
  fee: number;
  netAmount: number;
  metadata?: Record<string, unknown>;
}): Promise<Transaction> {
  const db = getDB();
  const now = nowIso();
  
  const id = `txn_${Date.now()}_${crypto.randomBytes(8).toString("hex")}`;
  
  await db.prepare(`
    INSERT INTO transactions (id, order_id, user_id, creator_id, type, amount, currency, status,
                              description, fee, net_amount, metadata, created_at, completed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, data.orderId || null, data.userId, data.creatorId || null, data.type,
    data.amount, data.currency, data.status, data.description, data.fee,
    data.netAmount, JSON.stringify(data.metadata || {}), now,
    data.status === "completed" ? now : null
  ).run();
  
  return {
    id,
    orderId: data.orderId,
    userId: data.userId,
    creatorId: data.creatorId,
    type: data.type,
    amount: data.amount,
    currency: data.currency,
    status: data.status,
    description: data.description,
    fee: data.fee,
    netAmount: data.netAmount,
    metadata: data.metadata,
    createdAt: now,
    completedAt: data.status === "completed" ? now : undefined
  };
}

export async function getCreatorTransactions(creatorId: string, limit: number = 50): Promise<Transaction[]> {
  const db = getDB();
  
  const rows = await db.prepare(`
    SELECT * FROM transactions WHERE creator_id = ? ORDER BY created_at DESC LIMIT ?
  `).bind(creatorId, limit).all<Record<string, unknown>>();
  
  return (rows.results || []).map(row => ({
    id: row.id as string,
    orderId: row.order_id as string | undefined,
    userId: row.user_id as string,
    creatorId: row.creator_id as string | undefined,
    type: row.type as TransactionType,
    amount: Number(row.amount),
    currency: row.currency as string,
    status: row.status as Transaction["status"],
    description: row.description as string,
    fee: Number(row.fee),
    netAmount: Number(row.net_amount),
    metadata: JSON.parse(row.metadata as string || "{}"),
    createdAt: row.created_at as string,
    completedAt: row.completed_at as string | undefined
  }));
}

export async function requestPayout(creatorId: string, amount: number, method?: string): Promise<Payout | null> {
  const db = getDB();
  const now = nowIso();
  
  const creator = await getCreatorProfile(creatorId);
  if (!creator) return null;
  
  const availableBalance = creator.stats.totalRevenue - creator.stats.lifetimePayout - creator.stats.pendingPayout;
  if (amount > availableBalance) return null;
  if (amount < creator.payoutSettings.minimumPayout) return null;
  
  const payoutMethods = ["bank_transfer", "paypal", "stripe", "wise", "crypto"] as const;
  const payoutMethod: Payout["method"] = (payoutMethods as readonly string[]).includes(method || "")
    ? (method as Payout["method"])
    : (creator.payoutSettings.defaultMethod as Payout["method"]);
  
  const id = `payout_${Date.now()}_${crypto.randomBytes(8).toString("hex")}`;
  const fee = Math.round(amount * 0.02); // 2% payout fee
  const netAmount = amount - fee;
  
  await db.prepare(`
    INSERT INTO payouts (id, creator_id, amount, currency, status, method, account_details,
                         transactions, fee, net_amount, created_at)
    VALUES (?, ?, ?, 'USD', 'pending', ?, '{}', '[]', ?, ?, ?)
  `).bind(id, creatorId, amount, payoutMethod, fee, netAmount, now).run();
  
  // Update pending payout
  await db.prepare("UPDATE creator_profiles SET stats = json_set(stats, '$.pendingPayout', json_extract(stats, '$.pendingPayout') + ?) WHERE uid = ?")
    .bind(amount, creatorId).run();
  
  return {
    id,
    creatorId,
    amount,
    currency: "USD",
    status: "pending",
    method: payoutMethod,
    accountDetails: {},
    transactions: [],
    fee,
    netAmount,
    createdAt: now
  };
}

export async function processPayout(payoutId: string): Promise<Payout | null> {
  const db = getDB();
  const now = nowIso();
  
  const row = await db.prepare("SELECT * FROM payouts WHERE id = ? AND status = 'pending'").bind(payoutId).first<Record<string, unknown>>();
  if (!row) return null;
  
  // In production, integrate with payment provider
  // For now, mark as completed
  
  await db.prepare("UPDATE payouts SET status = 'completed', processed_at = ? WHERE id = ?").bind(now, payoutId).run();
  
  const creatorId = row.creator_id as string;
  const amount = Number(row.amount);
  
  // Update creator stats
  await db.prepare("UPDATE creator_profiles SET stats = json_set(stats, '$.pendingPayout', json_extract(stats, '$.pendingPayout') - ?, '$.lifetimePayout', json_extract(stats, '$.lifetimePayout') + ?) WHERE uid = ?")
    .bind(amount, amount, creatorId).run();
  
  // Create payout transaction
  await createTransaction({
    userId: creatorId,
    creatorId,
    type: "payout",
    amount: -amount, // negative for payout
    currency: "USD",
    status: "completed",
    description: "Payout to creator",
    fee: Number(row.fee),
    netAmount: -Number(row.net_amount)
  });
  
  return {
    id: row.id as string,
    creatorId: row.creator_id as string,
    amount: Number(row.amount),
    currency: row.currency as string,
    status: "completed",
    method: row.method as Payout["method"],
    accountDetails: JSON.parse(row.account_details as string || "{}"),
    transactions: JSON.parse(row.transactions as string || "[]"),
    fee: Number(row.fee),
    netAmount: Number(row.net_amount),
    processedAt: now,
    createdAt: row.created_at as string
  };
}

// ============================================================================
// CREATOR PROFILE
// ============================================================================

export async function getCreatorProfile(uid: string): Promise<CreatorProfile | null> {
  const db = getDB();
  
  const row = await db.prepare("SELECT * FROM creator_profiles WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  if (!row) return null;
  
  return {
    uid: row.uid as string,
    displayName: row.display_name as string,
    bio: row.bio as string,
    avatarUrl: row.avatar_url as string | undefined,
    bannerUrl: row.banner_url as string | undefined,
    website: row.website as string | undefined,
    socialLinks: JSON.parse(row.social_links as string || "{}"),
    categories: JSON.parse(row.categories as string || "[]"),
    isVerified: Boolean(row.is_verified),
    verificationTier: row.verification_tier as CreatorProfile["verificationTier"],
    stats: JSON.parse(row.stats as string || "{}"),
    payoutSettings: JSON.parse(row.payout_settings as string || "{}"),
    affiliateProgram: JSON.parse(row.affiliate_program as string || "{}"),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string
  };
}

export async function createCreatorProfile(uid: string, data: {
  displayName: string;
  bio: string;
  categories: string[];
  payoutSettings?: Partial<PayoutSettings>;
}): Promise<CreatorProfile> {
  const db = getDB();
  const now = nowIso();
  
  const defaultPayout: PayoutSettings = {
    minimumPayout: 5000, // $50
    payoutSchedule: "monthly",
    payoutDay: 1,
    autoPayout: true,
    defaultMethod: "bank_transfer",
    ...data.payoutSettings
  };
  
  const defaultAffiliate: AffiliateProgram = {
    isEnabled: true,
    commissionRate: 10,
    cookieDuration: 30,
    minimumPayout: 1000,
    approvedAffiliates: 0,
    totalReferrals: 0,
    totalCommissions: 0
  };
  
  const defaultStats: CreatorStats = {
    totalProducts: 0,
    activeProducts: 0,
    totalSales: 0,
    totalRevenue: 0,
    totalOrders: 0,
    averageRating: 0,
    totalFollowers: 0,
    monthlyRevenue: 0,
    pendingPayout: 0,
    lifetimePayout: 0
  };
  
  const profile: CreatorProfile = {
    uid,
    displayName: data.displayName,
    bio: data.bio,
    categories: data.categories,
    isVerified: false,
    verificationTier: "none",
    stats: defaultStats,
    payoutSettings: defaultPayout,
    affiliateProgram: defaultAffiliate,
    socialLinks: {},
    createdAt: now,
    updatedAt: now
  };
  
  await db.prepare(`
    INSERT INTO creator_profiles (uid, display_name, bio, avatar_url, banner_url, website,
                                  social_links, categories, is_verified, verification_tier,
                                  stats, payout_settings, affiliate_program, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, '{}', ?, 0, 'none', ?, ?, ?, ?, ?)
  `).bind(
    uid, profile.displayName, profile.bio, null, null, null,
    JSON.stringify(profile.categories), JSON.stringify(profile.stats),
    JSON.stringify(profile.payoutSettings), JSON.stringify(profile.affiliateProgram),
    now, now
  ).run();
  
  return profile;
}

export async function updateCreatorProfile(uid: string, updates: Partial<CreatorProfile>): Promise<CreatorProfile | null> {
  const db = getDB();
  const now = nowIso();
  
  const setParts: string[] = [];
  const params: unknown[] = [];
  
  const allowedFields = ["display_name", "bio", "avatar_url", "banner_url", "website", "social_links", "categories", "payout_settings"];
  
  for (const [key, value] of Object.entries(updates)) {
    const dbKey = key.replace(/([A-Z])/g, "_$1").toLowerCase();
    if (allowedFields.includes(dbKey)) {
      setParts.push(`${dbKey} = ?`);
      if (typeof value === "object") {
        params.push(JSON.stringify(value));
      } else {
        params.push(value);
      }
    }
  }
  
  if (setParts.length === 0) return getCreatorProfile(uid);
  
  setParts.push("updated_at = ?");
  params.push(now, uid);
  
  await db.prepare(`UPDATE creator_profiles SET ${setParts.join(", ")} WHERE uid = ?`).bind(...params).run();
  
  return getCreatorProfile(uid);
}

// ============================================================================
// AFFILIATE PROGRAM
// ============================================================================

export async function joinAffiliateProgram(creatorId: string, affiliateId: string): Promise<Affiliate | null> {
  const db = getDB();
  const now = nowIso();
  
  const creator = await getCreatorProfile(creatorId);
  if (!creator || !creator.affiliateProgram.isEnabled) return null;
  
  const existing = await db.prepare("SELECT * FROM affiliates WHERE creator_id = ? AND affiliate_id = ?").bind(creatorId, affiliateId).first();
  if (existing) return null;
  
  const id = `aff_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  const code = crypto.randomBytes(6).toString("hex").toUpperCase();
  
  await db.prepare(`
    INSERT INTO affiliates (id, creator_id, affiliate_id, status, commission_rate, custom_links, stats, joined_at)
    VALUES (?, ?, ?, 'pending', ?, '[]', '{"totalClicks":0,"totalConversions":0,"totalRevenue":0,"pendingCommissions":0,"paidCommissions":0,"conversionRate":0}', ?)
  `).bind(id, creatorId, affiliateId, creator.affiliateProgram.commissionRate, now).run();
  
  return {
    id,
    creatorId,
    affiliateId,
    status: "pending",
    commissionRate: creator.affiliateProgram.commissionRate,
    customLinks: [],
    stats: { totalClicks: 0, totalConversions: 0, totalRevenue: 0, pendingCommissions: 0, paidCommissions: 0, conversionRate: 0 },
    joinedAt: now
  };
}

export async function createAffiliateLink(affiliateId: string, productId?: string): Promise<AffiliateLink | null> {
  const db = getDB();
  const now = nowIso();
  
  const affiliate = await db.prepare("SELECT * FROM affiliates WHERE id = ? AND status = 'active'").bind(affiliateId).first<Record<string, unknown>>();
  if (!affiliate) return null;
  
  const code = crypto.randomBytes(8).toString("hex").toUpperCase();
  const baseUrl = process.env.APP_URL || "https://meetzo.online";
  const url = productId ? `${baseUrl}/products/${productId}?ref=${code}` : `${baseUrl}/ref/${code}`;
  
  const id = `afl_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  
  const link: AffiliateLink = {
    id,
    productId,
    url,
    code,
    clicks: 0,
    conversions: 0,
    revenue: 0,
    createdAt: now
  };
  
  const links = JSON.parse(affiliate.custom_links as string || "[]");
  links.push(link);
  
  await db.prepare("UPDATE affiliates SET custom_links = ? WHERE id = ?").bind(JSON.stringify(links), affiliateId).run();
  
  return link;
}

export async function trackAffiliateClick(code: string): Promise<void> {
  const db = getDB();
  
  const affiliate = await db.prepare("SELECT * FROM affiliates WHERE custom_links LIKE ?").bind(`%"code":"${code}"%`).first<Record<string, unknown>>();
  if (!affiliate) return;
  
  const links = JSON.parse(affiliate.custom_links as string);
  const link = links.find((l: AffiliateLink) => l.code === code);
  if (link) {
    link.clicks++;
    await db.prepare("UPDATE affiliates SET custom_links = ? WHERE id = ?").bind(JSON.stringify(links), affiliate.id).run();
  }
}

export async function trackAffiliateConversion(code: string, orderId: string, amount: number): Promise<void> {
  const db = getDB();
  
  const affiliate = await db.prepare("SELECT * FROM affiliates WHERE custom_links LIKE ?").bind(`%"code":"${code}"%`).first<Record<string, unknown>>();
  if (!affiliate) return;
  
  const links = JSON.parse(affiliate.custom_links as string);
  const link = links.find((l: AffiliateLink) => l.code === code);
  if (link) {
    link.conversions++;
    link.revenue += amount;
    
    const stats = JSON.parse(affiliate.stats as string);
    stats.totalConversions++;
    stats.totalRevenue += amount;
    stats.pendingCommissions += Math.round(amount * (affiliate.commission_rate as number) / 100);
    stats.conversionRate = stats.totalConversions / Math.max(1, stats.totalClicks);
    
    await db.prepare("UPDATE affiliates SET custom_links = ?, stats = ? WHERE id = ?")
      .bind(JSON.stringify(links), JSON.stringify(stats), affiliate.id).run();
  }
}

// ============================================================================
// COUPONS
// ============================================================================

export async function createCoupon(creatorId: string, data: {
  code: string;
  name: string;
  description: string;
  type: "percentage" | "fixed" | "free_shipping";
  value: number;
  currency: string;
  minOrderAmount?: number;
  maxDiscount?: number;
  usageLimit: number;
  perUserLimit: number;
  appliesTo: "all" | "products" | "categories" | "collections";
  targetIds: string[];
  startsAt: string;
  expiresAt?: string;
}): Promise<Coupon> {
  const db = getDB();
  const now = nowIso();
  
  const creator = await getCreatorProfile(creatorId);
  if (!creator) throw new Error("Creator not found");
  
  const id = `coup_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  
  await db.prepare(`
    INSERT INTO coupons (id, creator_id, code, name, description, type, value, currency,
                         min_order_amount, max_discount, usage_limit, usage_count, per_user_limit,
                         applies_to, target_ids, starts_at, expires_at, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 1, ?)
  `).bind(
    id, creatorId, data.code.toUpperCase(), data.name, data.description, data.type,
    data.value, data.currency, data.minOrderAmount || null, data.maxDiscount || null,
    data.usageLimit, data.perUserLimit, data.appliesTo, JSON.stringify(data.targetIds),
    data.startsAt, data.expiresAt || null, now
  ).run();
  
  return {
    id,
    creatorId,
    code: data.code.toUpperCase(),
    name: data.name,
    description: data.description,
    type: data.type,
    value: data.value,
    currency: data.currency,
    minOrderAmount: data.minOrderAmount,
    maxDiscount: data.maxDiscount,
    usageLimit: data.usageLimit,
    usageCount: 0,
    perUserLimit: data.perUserLimit,
    appliesTo: data.appliesTo,
    targetIds: data.targetIds,
    startsAt: data.startsAt,
    expiresAt: data.expiresAt,
    isActive: true,
    createdAt: now
  };
}

async function validateCoupon(code: string, buyerId: string, subtotal: number, productIds: string[]): Promise<Coupon | null> {
  const db = getDB();
  
  const row = await db.prepare("SELECT * FROM coupons WHERE code = ? AND is_active = 1").bind(code.toUpperCase()).first<Record<string, unknown>>();
  if (!row) return null;
  
  const coupon: Coupon = {
    id: row.id as string,
    creatorId: row.creator_id as string,
    code: row.code as string,
    name: row.name as string,
    description: row.description as string,
    type: row.type as Coupon["type"],
    value: Number(row.value),
    currency: row.currency as string,
    minOrderAmount: row.min_order_amount as number | undefined,
    maxDiscount: row.max_discount as number | undefined,
    usageLimit: Number(row.usage_limit),
    usageCount: Number(row.usage_count),
    perUserLimit: Number(row.per_user_limit),
    appliesTo: row.applies_to as Coupon["appliesTo"],
    targetIds: JSON.parse(row.target_ids as string || "[]"),
    startsAt: row.starts_at as string,
    expiresAt: row.expires_at as string | undefined,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at as string
  };
  
  const now = new Date(nowIso());
  if (new Date(coupon.startsAt) > now) return null;
  if (coupon.expiresAt && new Date(coupon.expiresAt) < now) return null;
  if (coupon.usageCount >= coupon.usageLimit) return null;
  if (coupon.minOrderAmount && subtotal < coupon.minOrderAmount) return null;
  
  // Check per-user limit
  const userUsage = await db.prepare("SELECT COUNT(*) as count FROM coupon_usage WHERE coupon_id = ? AND user_id = ?").bind(coupon.id, buyerId).first<{ count: number }>();
  if (userUsage && userUsage.count >= coupon.perUserLimit) return null;
  
  // Check target applicability
  if (coupon.appliesTo !== "all") {
    const hasTarget = productIds.some(pid => coupon.targetIds.includes(pid));
    if (!hasTarget) return null;
  }
  
  return coupon;
}

export async function applyCoupon(code: string, buyerId: string): Promise<void> {
  const db = getDB();
  const now = nowIso();
  
  const row = await db.prepare("SELECT * FROM coupons WHERE code = ?").bind(code.toUpperCase()).first<Record<string, unknown>>();
  if (!row) return;
  
  await db.prepare(`
    INSERT INTO coupon_usage (id, coupon_id, user_id, used_at)
    VALUES (?, ?, ?, ?)
  `).bind(`cu_${Date.now()}`, row.id, buyerId, now).run();
  
  await db.prepare("UPDATE coupons SET usage_count = usage_count + 1 WHERE id = ?").bind(row.id).run();
}

// ============================================================================
// REVIEWS & QUESTIONS
// ============================================================================

export async function createReview(buyerId: string, data: {
  productId: string;
  orderId: string;
  rating: number;
  title: string;
  content: string;
  images?: string[];
  isAnonymous?: boolean;
}): Promise<Review | null> {
  const db = getDB();
  const now = nowIso();
  
  // Verify purchase
  const order = await getOrder(data.orderId);
  if (!order || order.buyerId !== buyerId) return null;
  if (!order.items.some(i => i.productId === data.productId)) return null;
  
  const product = await getProduct(data.productId);
  if (!product || !product.settings.allowReviews) return null;
  
  const id = `rev_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  
  await db.prepare(`
    INSERT INTO reviews (id, product_id, buyer_id, order_id, rating, title, content,
                         images, is_verified_purchase, is_anonymous, helpful_count, unhelpful_count, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, 0, ?, ?)
  `).bind(id, data.productId, buyerId, data.orderId, data.rating, data.title, data.content,
    JSON.stringify(data.images || []), data.isAnonymous ? 1 : 0, now, now).run();
  
  // Update product stats
  await updateProductStats(data.productId);
  
  return {
    id,
    productId: data.productId,
    buyerId,
    orderId: data.orderId,
    rating: data.rating,
    title: data.title,
    content: data.content,
    images: data.images || [],
    isVerifiedPurchase: true,
    isAnonymous: data.isAnonymous || false,
    helpfulCount: 0,
    unhelpfulCount: 0,
    createdAt: now,
    updatedAt: now
  };
}

async function updateProductStats(productId: string): Promise<void> {
  const db = getDB();
  
  const stats = await db.prepare(`
    SELECT 
      COUNT(*) as review_count,
      AVG(rating) as avg_rating,
      SUM(CASE WHEN is_verified_purchase = 1 THEN 1 ELSE 0 END) as verified_count
    FROM reviews WHERE product_id = ?
  `).bind(productId).first<{ review_count: number; avg_rating: number; verified_count: number }>();
  
  const purchaseStats = await db.prepare(`
    SELECT COUNT(*) as purchases, SUM(total_price) as revenue
    FROM orders o, json_each(o.items) i
    WHERE i.value->>'$.productId' = ? AND o.status IN ('paid', 'completed', 'delivered')
  `).bind(productId).first<{ purchases: number; revenue: number }>();
  
  const viewStats = await db.prepare("SELECT views FROM products WHERE id = ?").bind(productId).first<{ views: number }>();
  
  const views = viewStats?.views || 0;
  const purchases = purchaseStats?.purchases || 0;
  const conversionRate = views > 0 ? (purchases / views) * 100 : 0;
  
  await db.prepare(`
    UPDATE products SET stats = json_set(stats, '$.reviewCount', ?, '$.averageRating', ?, '$.purchases', ?, '$.revenue', ?, '$.conversionRate', ?)
    WHERE id = ?
  `).bind(stats?.review_count || 0, stats?.avg_rating || 0, purchases, purchaseStats?.revenue || 0, conversionRate, productId).run();
}

export async function getProductReviews(productId: string, limit: number = 20): Promise<Review[]> {
  const db = getDB();
  
  const rows = await db.prepare(`
    SELECT * FROM reviews WHERE product_id = ? ORDER BY created_at DESC LIMIT ?
  `).bind(productId, limit).all<Record<string, unknown>>();
  
  return (rows.results || []).map(row => ({
    id: row.id as string,
    productId: row.product_id as string,
    buyerId: row.buyer_id as string,
    orderId: row.order_id as string,
    rating: Number(row.rating),
    title: row.title as string,
    content: row.content as string,
    images: JSON.parse(row.images as string || "[]"),
    isVerifiedPurchase: Boolean(row.is_verified_purchase),
    isAnonymous: Boolean(row.is_anonymous),
    helpfulCount: Number(row.helpful_count),
    unhelpfulCount: Number(row.unhelpful_count),
    creatorResponse: row.creator_response ? JSON.parse(row.creator_response as string) : undefined,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string
  }));
}

// ============================================================================
// CATEGORIES
// ============================================================================

export async function getCategories(parentId?: string): Promise<Category[]> {
  const db = getDB();
  
  let query = "SELECT * FROM categories WHERE is_active = 1";
  const params: unknown[] = [];
  
  if (parentId) {
    query += " AND parent_id = ?";
    params.push(parentId);
  } else {
    query += " AND parent_id IS NULL";
  }
  
  query += " ORDER BY sort_order ASC, name ASC";
  
  const rows = await db.prepare(query).bind(...params).all<Record<string, unknown>>();
  
  return (rows.results || []).map(row => ({
    id: row.id as string,
    name: row.name as string,
    slug: row.slug as string,
    description: row.description as string,
    parentId: row.parent_id as string | undefined,
    imageUrl: row.image_url as string | undefined,
    sortOrder: Number(row.sort_order),
    isActive: Boolean(row.is_active),
    productCount: Number(row.product_count)
  }));
}

// ============================================================================
// ROUTE REGISTRATION
// ============================================================================

export function registerMarketplaceRoutes(app: { 
  get: (path: string, handler: (c: Context) => Promise<Response>) => void; 
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
  delete: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // Products
  app.post("/api/marketplace/products", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const product = await createProduct(auth.uid, body);
    return json({ product }, 201);
  });
  
  app.get("/api/marketplace/products", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const creatorId = c.req.query("creatorId");
    const status = c.req.query("status") as ProductStatus | undefined;
    const type = c.req.query("type") as ProductType | undefined;
    const category = c.req.query("category");
    const search = c.req.query("search");
    const featured = c.req.query("featured") === "true";
    const limit = Math.min(100, Math.max(1, parseInt(c.req.query("limit") || "20")));
    const offset = Math.max(0, parseInt(c.req.query("offset") || "0"));
    const sortBy = c.req.query("sortBy") as "newest" | "popular" | "price_asc" | "price_desc" | "rating" | "trending" | undefined;
    
    const result = await listProducts({ creatorId, status, type, category, search, featured, limit, offset, sortBy });
    return json(result);
  });
  
  app.get("/api/marketplace/products/:id", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const product = await getProduct(c.req.param("id"));
    if (!product) return err("Product not found", 404);
    
    // Increment view count
    await getDB().prepare("UPDATE products SET stats = json_set(stats, '$.views', json_extract(stats, '$.views') + 1) WHERE id = ?").bind(c.req.param("id")).run();
    
    return json({ product });
  });
  
  app.patch("/api/marketplace/products/:id", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const product = await updateProduct(c.req.param("id"), auth.uid, body);
    if (!product) return err("Not found or insufficient permissions", 403);
    return json({ product });
  });
  
  app.post("/api/marketplace/products/:id/submit", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const product = await submitForReview(c.req.param("id"), auth.uid);
    if (!product) return err("Cannot submit for review", 400);
    return json({ product });
  });
  
  // Orders
  app.post("/api/marketplace/orders", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const order = await createOrder(auth.uid, body.items, body.shippingAddress, body.billingAddress, body.couponCode);
    if (!order) return err("Cannot create order", 400);
    return json({ order }, 201);
  });
  
  app.get("/api/marketplace/orders/:id", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const order = await getOrder(c.req.param("id"));
    if (!order) return err("Order not found", 404);
    if (order.buyerId !== auth.uid && !order.items.some(i => i.creatorId === auth.uid)) {
      return err("Forbidden", 403);
    }
    return json({ order });
  });
  
  app.post("/api/marketplace/orders/:id/pay", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const order = await processOrderPayment(c.req.param("id"), body.paymentId, body.paymentMethod);
    if (!order) return err("Cannot process payment", 400);
    return json({ order });
  });
  
  app.post("/api/marketplace/orders/:id/cancel", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json().catch(() => ({}));
    const order = await cancelOrder(c.req.param("id"), auth.uid, body.reason);
    if (!order) return err("Cannot cancel order", 400);
    return json({ order });
  });
  
  // Creator profile
  app.get("/api/marketplace/creator/me", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    let profile = await getCreatorProfile(auth.uid);
    if (!profile) {
      profile = await createCreatorProfile(auth.uid, { displayName: "", bio: "", categories: [] });
    }
    return json({ profile });
  });
  
  app.patch("/api/marketplace/creator/me", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const profile = await updateCreatorProfile(auth.uid, body);
    return json({ profile });
  });
  
  app.get("/api/marketplace/creator/me/transactions", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const limit = Math.min(100, Math.max(1, parseInt(c.req.query("limit") || "50")));
    const transactions = await getCreatorTransactions(auth.uid, limit);
    return json({ transactions });
  });
  
  app.post("/api/marketplace/creator/me/payout", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const payout = await requestPayout(auth.uid, body.amount, body.method);
    if (!payout) return err("Cannot request payout", 400);
    return json({ payout }, 201);
  });
  
  // Affiliate
  app.post("/api/marketplace/affiliate/join", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const affiliate = await joinAffiliateProgram(body.creatorId, auth.uid);
    if (!affiliate) return err("Cannot join affiliate program", 400);
    return json({ affiliate }, 201);
  });
  
  app.post("/api/marketplace/affiliate/links", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const link = await createAffiliateLink(auth.uid, body.productId);
    if (!link) return err("Cannot create affiliate link", 400);
    return json({ link }, 201);
  });
  
  // Coupons
  app.post("/api/marketplace/coupons", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const coupon = await createCoupon(auth.uid, body);
    return json({ coupon }, 201);
  });
  
  app.post("/api/marketplace/coupons/apply", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    await applyCoupon(body.code, auth.uid);
    return json({ ok: true });
  });
  
  // Reviews
  app.post("/api/marketplace/reviews", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const review = await createReview(auth.uid, body);
    if (!review) return err("Cannot create review", 400);
    return json({ review }, 201);
  });
  
  app.get("/api/marketplace/products/:id/reviews", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const limit = Math.min(100, Math.max(1, parseInt(c.req.query("limit") || "20")));
    const reviews = await getProductReviews(c.req.param("id"), limit);
    return json({ reviews });
  });
  
  // Categories
  app.get("/api/marketplace/categories", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const parentId = c.req.query("parentId");
    const categories = await getCategories(parentId);
    return json({ categories });
  });
}

