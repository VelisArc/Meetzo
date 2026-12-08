/**
 * Meetzo Web - Marketplace & Creator Economy Client
 * 
 * TypeScript client for marketplace, products, orders,
 * creator profiles, and monetization features
 */

import { getApiUrl } from "./api";

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

export type ProductType = "digital" | "physical" | "service" | "subscription" | "virtual_item" | "course" | "consultation" | "experience";
export type ProductStatus = "draft" | "pending_review" | "active" | "paused" | "rejected" | "archived";
export type OrderStatus = "pending" | "paid" | "processing" | "shipped" | "delivered" | "completed" | "cancelled" | "refunded" | "disputed";
export type TransactionType = "purchase" | "subscription" | "tip" | "commission" | "payout" | "refund" | "fee";

export interface Product {
  id: string;
  creatorId: string;
  title: string;
  description: string;
  type: ProductType;
  status: ProductStatus;
  category: string;
  tags: string[];
  price: number;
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
  weight?: number;
  dimensions?: { length: number; width: number; height: number };
}

export interface ProductVariant {
  id: string;
  name: string;
  options: VariantOption[];
  priceAdjustment: number;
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
  size: number;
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
  purchaseLimit?: number;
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
  revenue: number;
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
  commissionRate: number;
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
  amount: number;
  currency: string;
  status: "pending" | "completed" | "failed" | "refunded";
  description: string;
  fee: number;
  netAmount: number;
  metadata?: Record<string, unknown>;
  createdAt: string;
  completedAt?: string;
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
  totalRevenue: number;
  totalOrders: number;
  averageRating: number;
  totalFollowers: number;
  monthlyRevenue: number;
  pendingPayout: number;
  lifetimePayout: number;
}

export interface PayoutSettings {
  minimumPayout: number;
  payoutSchedule: "daily" | "weekly" | "biweekly" | "monthly";
  payoutDay: number;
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
  commissionRate: number;
  cookieDuration: number;
  minimumPayout: number;
  approvedAffiliates: number;
  totalReferrals: number;
  totalCommissions: number;
}

export interface Affiliate {
  id: string;
  creatorId: string;
  affiliateId: string;
  status: "pending" | "active" | "suspended" | "terminated";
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
  rating: number;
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

// ============================================================================
// PRODUCT MANAGEMENT
// ============================================================================

/**
 * Create a new product
 */
export async function createProduct(data: {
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
}): Promise<Product> {
  const url = getApiUrl("/api/marketplace/products");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data)
  });
  
  if (!response.ok) throw new Error(`Failed to create product: ${response.status}`);
  const data_ = await response.json();
  return data_.product;
}

/**
 * Get product by ID
 */
export async function getProduct(productId: string): Promise<Product | null> {
  const url = getApiUrl(`/api/marketplace/products/${productId}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  return data.product;
}

/**
 * Update product
 */
export async function updateProduct(productId: string, updates: Partial<Product>): Promise<Product | null> {
  const url = getApiUrl(`/api/marketplace/products/${productId}`);
  const response = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(updates)
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  return data.product;
}

/**
 * Submit product for review
 */
export async function submitProductForReview(productId: string): Promise<Product | null> {
  const url = getApiUrl(`/api/marketplace/products/${productId}/submit`);
  const response = await fetch(url, {
    method: "POST",
    credentials: "include"
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  return data.product;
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
} = {}): Promise<{ products: Product[]; total: number }> {
  const params = new URLSearchParams();
  if (filters.creatorId) params.set("creatorId", filters.creatorId);
  if (filters.status) params.set("status", filters.status);
  if (filters.type) params.set("type", filters.type);
  if (filters.category) params.set("category", filters.category);
  if (filters.tag) params.set("tag", filters.tag);
  if (filters.search) params.set("search", filters.search);
  if (filters.minPrice) params.set("minPrice", filters.minPrice.toString());
  if (filters.maxPrice) params.set("maxPrice", filters.maxPrice.toString());
  if (filters.featured) params.set("featured", "true");
  if (filters.limit) params.set("limit", filters.limit.toString());
  if (filters.offset) params.set("offset", filters.offset.toString());
  if (filters.sortBy) params.set("sortBy", filters.sortBy);
  
  const url = getApiUrl(`/api/marketplace/products?${params.toString()}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to list products: ${response.status}`);
  return response.json();
}

/**
 * Get creator's products
 */
export async function getMyProducts(status?: ProductStatus): Promise<Product[]> {
  const result = await listProducts({ creatorId: await getMyUid(), status });
  return result.products;
}

/**
 * Get featured products
 */
export async function getFeaturedProducts(limit: number = 10): Promise<Product[]> {
  const result = await listProducts({ featured: true, status: "active", limit, sortBy: "trending" });
  return result.products;
}

/**
 * Search products
 */
export async function searchProducts(query: string, filters: {
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  type?: ProductType;
  limit?: number;
} = {}): Promise<Product[]> {
  const result = await listProducts({ search: query, ...filters });
  return result.products;
}

// ============================================================================
// ORDERS & CHECKOUT
// ============================================================================

/**
 * Create order
 */
export async function createOrder(data: {
  items: Array<{
    productId: string;
    variantId?: string;
    variantOptions?: Record<string, string>;
    quantity: number;
  }>;
  shippingAddress?: ShippingAddress;
  billingAddress?: ShippingAddress;
  couponCode?: string;
}): Promise<Order> {
  const url = getApiUrl("/api/marketplace/orders");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data)
  });
  
  if (!response.ok) throw new Error(`Failed to create order: ${response.status}`);
  const data_ = await response.json();
  return data_.order;
}

/**
 * Get order by ID
 */
export async function getOrder(orderId: string): Promise<Order | null> {
  const url = getApiUrl(`/api/marketplace/orders/${orderId}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  return data.order;
}

/**
 * Pay for order
 */
export async function payOrder(orderId: string, paymentId: string, paymentMethod: string): Promise<Order> {
  const url = getApiUrl(`/api/marketplace/orders/${orderId}/pay`);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ paymentId, paymentMethod })
  });
  
  if (!response.ok) throw new Error(`Failed to process payment: ${response.status}`);
  const data = await response.json();
  return data.order;
}

/**
 * Cancel order
 */
export async function cancelOrder(orderId: string, reason?: string): Promise<Order> {
  const url = getApiUrl(`/api/marketplace/orders/${orderId}/cancel`);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ reason })
  });
  
  if (!response.ok) throw new Error(`Failed to cancel order: ${response.status}`);
  const data = await response.json();
  return data.order;
}

/**
 * Get my orders
 */
export async function getMyOrders(status?: OrderStatus, _limit: number = 20): Promise<Order[]> {
  // This would need a dedicated endpoint
  // For now, return empty array
  return [];
}

/**
 * Get orders as creator
 */
export async function getCreatorOrders(status?: OrderStatus, _limit: number = 20): Promise<Order[]> {
  // This would need a dedicated endpoint
  return [];
}

// ============================================================================
// CREATOR PROFILE
// ============================================================================

/**
 * Get my creator profile
 */
export async function getMyCreatorProfile(): Promise<CreatorProfile> {
  const url = getApiUrl("/api/marketplace/creator/me");
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to get creator profile: ${response.status}`);
  const data = await response.json();
  return data.profile;
}

/**
 * Update creator profile
 */
export async function updateCreatorProfile(updates: Partial<CreatorProfile>): Promise<CreatorProfile> {
  const url = getApiUrl("/api/marketplace/creator/me");
  const response = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(updates)
  });
  
  if (!response.ok) throw new Error(`Failed to update profile: ${response.status}`);
  const data = await response.json();
  return data.profile;
}

/**
 * Get creator transactions
 */
export async function getCreatorTransactions(limit: number = 50): Promise<Transaction[]> {
  const url = getApiUrl(`/api/marketplace/creator/me/transactions?limit=${limit}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return [];
  const data = await response.json();
  return data.transactions || [];
}

/**
 * Request payout
 */
export async function requestPayout(amount: number, method?: string): Promise<{ id: string }> {
  const url = getApiUrl("/api/marketplace/creator/me/payout");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ amount, method })
  });
  
  if (!response.ok) throw new Error(`Failed to request payout: ${response.status}`);
  const data = await response.json();
  return data.payout;
}

/**
 * Get payout history
 */
export interface PayoutRecord {
  id: string;
  amount: number;
  currency: string;
  status: string;
  method?: string;
  requestedAt: string;
  processedAt?: string;
}

export async function getPayoutHistory(_limit: number = 20): Promise<PayoutRecord[]> {
  // Would need dedicated endpoint
  return [];
}

// ============================================================================
// AFFILIATE PROGRAM
// ============================================================================

/**
 * Join affiliate program
 */
export async function joinAffiliateProgram(creatorId: string): Promise<Affiliate> {
  const url = getApiUrl("/api/marketplace/affiliate/join");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ creatorId })
  });
  
  if (!response.ok) throw new Error(`Failed to join affiliate program: ${response.status}`);
  const data = await response.json();
  return data.affiliate;
}

/**
 * Create affiliate link
 */
export async function createAffiliateLink(productId?: string): Promise<AffiliateLink> {
  const url = getApiUrl("/api/marketplace/affiliate/links");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ productId })
  });
  
  if (!response.ok) throw new Error(`Failed to create affiliate link: ${response.status}`);
  const data = await response.json();
  return data.link;
}

/**
 * Get my affiliate links
 */
export async function getMyAffiliateLinks(): Promise<AffiliateLink[]> {
  // Would need dedicated endpoint
  return [];
}

/**
 * Get affiliate stats
 */
export async function getAffiliateStats(): Promise<AffiliateStats> {
  // Would need dedicated endpoint
  return {
    totalClicks: 0,
    totalConversions: 0,
    totalRevenue: 0,
    pendingCommissions: 0,
    paidCommissions: 0,
    conversionRate: 0
  };
}

// ============================================================================
// COUPONS
// ============================================================================

/**
 * Create coupon
 */
export async function createCoupon(data: {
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
  const url = getApiUrl("/api/marketplace/coupons");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data)
  });
  
  if (!response.ok) throw new Error(`Failed to create coupon: ${response.status}`);
  const data_ = await response.json();
  return data_.coupon;
}

/**
 * Apply coupon
 */
export async function applyCoupon(code: string): Promise<void> {
  const url = getApiUrl("/api/marketplace/coupons/apply");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ code })
  });
  
  if (!response.ok) throw new Error(`Failed to apply coupon: ${response.status}`);
}

/**
 * Validate coupon
 */
export async function validateCoupon(_code: string): Promise<{ valid: boolean; discount: number }> {
  // This would be done during checkout
  return { valid: true, discount: 0 };
}

// ============================================================================
// REVIEWS
// ============================================================================

/**
 * Create review
 */
export async function createReview(data: {
  productId: string;
  orderId: string;
  rating: number;
  title: string;
  content: string;
  images?: string[];
  isAnonymous?: boolean;
}): Promise<Review> {
  const url = getApiUrl("/api/marketplace/reviews");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data)
  });
  
  if (!response.ok) throw new Error(`Failed to create review: ${response.status}`);
  const data_ = await response.json();
  return data_.review;
}

/**
 * Get product reviews
 */
export async function getProductReviews(productId: string, limit: number = 20): Promise<Review[]> {
  const url = getApiUrl(`/api/marketplace/products/${productId}/reviews?limit=${limit}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return [];
  const data = await response.json();
  return data.reviews || [];
}

/**
 * Get my reviews
 */
export async function getMyReviews(_limit: number = 20): Promise<Review[]> {
  // Would need dedicated endpoint
  return [];
}

// ============================================================================
// CATEGORIES
// ============================================================================

/**
 * Get categories
 */
export async function getCategories(parentId?: string): Promise<Category[]> {
  const params = new URLSearchParams();
  if (parentId) params.set("parentId", parentId);
  
  const url = getApiUrl(`/api/marketplace/categories?${params.toString()}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return [];
  const data = await response.json();
  return data.categories || [];
}

/**
 * Get all categories tree
 */
export async function getCategoryTree(): Promise<Category[]> {
  return getCategories();
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

let myUidCache: string | null = null;

export function setMyUid(uid: string): void {
  myUidCache = uid;
}

async function getMyUid(): Promise<string> {
  if (myUidCache) return myUidCache;
  throw new Error("User ID not set - call setMyUid() first");
}

/**
 * Format product type for display
 */
export function formatProductType(type: ProductType): string {
  const labels: Record<ProductType, string> = {
    digital: "Digital Product",
    physical: "Physical Product",
    service: "Service",
    subscription: "Subscription",
    virtual_item: "Virtual Item",
    course: "Course",
    consultation: "Consultation",
    experience: "Experience"
  };
  return labels[type] || type;
}

/**
 * Format product status for display
 */
export function formatProductStatus(status: ProductStatus): { label: string; color: string } {
  const styles: Record<ProductStatus, { label: string; color: string }> = {
    draft: { label: "Draft", color: "text-gray-600 bg-gray-50" },
    pending_review: { label: "Pending Review", color: "text-yellow-600 bg-yellow-50" },
    active: { label: "Active", color: "text-green-600 bg-green-50" },
    paused: { label: "Paused", color: "text-orange-600 bg-orange-50" },
    rejected: { label: "Rejected", color: "text-red-600 bg-red-50" },
    archived: { label: "Archived", color: "text-gray-500 bg-gray-50" }
  };
  return styles[status] || styles.draft;
}

/**
 * Format order status for display
 */
export function formatOrderStatus(status: OrderStatus): { label: string; color: string } {
  const styles: Record<OrderStatus, { label: string; color: string }> = {
    pending: { label: "Pending", color: "text-yellow-600 bg-yellow-50" },
    paid: { label: "Paid", color: "text-blue-600 bg-blue-50" },
    processing: { label: "Processing", color: "text-purple-600 bg-purple-50" },
    shipped: { label: "Shipped", color: "text-indigo-600 bg-indigo-50" },
    delivered: { label: "Delivered", color: "text-green-600 bg-green-50" },
    completed: { label: "Completed", color: "text-green-600 bg-green-50" },
    cancelled: { label: "Cancelled", color: "text-red-600 bg-red-50" },
    refunded: { label: "Refunded", color: "text-orange-600 bg-orange-50" },
    disputed: { label: "Disputed", color: "text-red-600 bg-red-50" }
  };
  return styles[status] || styles.pending;
}

/**
 * Format price for display
 */
export function formatPrice(price: number, currency: string = "USD"): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(price / 100);
}

/**
 * Calculate discount percentage
 */
export function calculateDiscount(originalPrice: number, salePrice: number): number {
  if (originalPrice <= 0) return 0;
  return Math.round(((originalPrice - salePrice) / originalPrice) * 100);
}

/**
 * Check if product is on sale
 */
export function isOnSale(product: Product): boolean {
  return Boolean(
    product.settings.salePrice &&
    product.settings.saleStartDate &&
    product.settings.saleEndDate &&
    new Date(product.settings.saleStartDate) <= new Date() &&
    new Date(product.settings.saleEndDate) >= new Date()
  );
}

/**
 * Get sale price or regular price
 */
export function getEffectivePrice(product: Product): number {
  if (isOnSale(product) && product.settings.salePrice) {
    return product.settings.salePrice;
  }
  return product.price;
}

/**
 * Format rating for display
 */
export function formatRating(rating: number, maxRating: number = 5): string {
  return `${rating.toFixed(1)}/${maxRating}`;
}

/**
 * Get star rating string
 */
export function getStarRating(rating: number, maxRating: number = 5): string {
  const fullStars = Math.floor(rating);
  const hasHalfStar = rating % 1 >= 0.5;
  const emptyStars = maxRating - fullStars - (hasHalfStar ? 1 : 0);
  
  return "★".repeat(fullStars) + (hasHalfStar ? "☆" : "") + "☆".repeat(emptyStars);
}

/**
 * Calculate commission
 */
export function calculateCommission(amount: number, rate: number): number {
  return Math.round(amount * rate / 100);
}

/**
 * Calculate net earnings
 */
export function calculateNetEarnings(amount: number, commissionRate: number): number {
  return amount - calculateCommission(amount, commissionRate);
}

/**
 * Format transaction type for display
 */
export function formatTransactionType(type: TransactionType): string {
  const labels: Record<TransactionType, string> = {
    purchase: "Purchase",
    subscription: "Subscription",
    tip: "Tip",
    commission: "Commission",
    payout: "Payout",
    refund: "Refund",
    fee: "Fee"
  };
  return labels[type] || type;
}

/**
 * Get verification tier badge
 */
export function getVerificationTierBadge(tier: CreatorProfile["verificationTier"]): { label: string; color: string; icon: string } {
  const badges: Record<CreatorProfile["verificationTier"], { label: string; color: string; icon: string }> = {
    none: { label: "Unverified", color: "text-gray-500", icon: "❓" },
    basic: { label: "Verified", color: "text-blue-600", icon: "✅" },
    premium: { label: "Premium Verified", color: "text-purple-600", icon: "💎" },
    partner: { label: "Partner", color: "text-gold-600", icon: "🤝" }
  };
  return badges[tier] || badges.none;
}

/**
 * Check if creator can withdraw
 */
export function canWithdraw(creator: CreatorProfile): boolean {
  return creator.stats.pendingPayout >= creator.payoutSettings.minimumPayout;
}

/**
 * Format affiliate stats
 */
export function formatAffiliateStats(stats: AffiliateStats): string {
  return `${stats.totalConversions} conversions • $${(stats.totalRevenue / 100).toFixed(2)} revenue • ${stats.conversionRate.toFixed(1)}% rate`;
}

export type {
};