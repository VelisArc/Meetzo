/**
 * Creator Economy & Marketplace System
 * 
 * Features:
 * - Creator profiles & verification
 * - Digital content marketplace (guides, templates, courses, media)
 * - Subscription tiers with exclusive content
 * - Tipping & virtual gifting economy
 * - Commission & revenue splitting
 * - Affiliate & referral program for creators
 * - Analytics & earnings dashboard
 * - Content moderation & IP protection
 * - Payout management (Stripe Connect, PayPal, crypto)
 * - Tax documentation (1099, VAT, GST)
 * - Creator discovery & promotion
 * - Collaboration tools (co-creation, guest appearances)
 * - Live streaming monetization (tickets, tips, gifts)
 * - Merchandise integration (print-on-demand)
 * - Brand partnership marketplace
 * - Audience ownership & portability
 * - Community management tools
 * - Content scheduling & automation
 * - A/B testing for content optimization
 */

import { config } from "../config.js";
import { getDB } from "./env.js";
import { nowIso } from "../shared/common.js";
import { v4 as uuidv4 } from "uuid";

// ============================================================================
// Types & Interfaces
// ============================================================================

export type CreatorTier = 
  | "emerging" 
  | "growing" 
  | "established" 
  | "top" 
  | "celebrity";

export type ContentType = 
  | "guide" 
  | "course" 
  | "template" 
  | "ebook" 
  | "audio" 
  | "video" 
  | "livestream_recording" 
  | "worksheet" 
  | "checklist" 
  | "calendar" 
  | "script" 
  | "custom";

export type ContentStatus = 
  | "draft" 
  | "pending_review" 
  | "approved" 
  | "rejected" 
  | "published" 
  | "unpublished" 
  | "archived";

export type SubscriptionTierStatus = 
  | "active" 
  | "paused" 
  | "cancelled" 
  | "expired";

export type PayoutStatus = 
  | "pending" 
  | "processing" 
  | "completed" 
  | "failed" 
  | "cancelled" 
  | "on_hold";

export type PayoutMethod = 
  | "stripe_connect" 
  | "paypal" 
  | "bank_transfer" 
  | "wise" 
  | "crypto_usdc" 
  | "crypto_usdt" 
  | "check";

export type TransactionType = 
  | "purchase" 
  | "subscription" 
  | "tip" 
  | "gift" 
  | "affiliate_commission" 
  | "brand_deal" 
  | "ad_revenue" 
  | "merchandise" 
  | "refund" 
  | "chargeback" 
  | "platform_fee" 
  | "payout";

export interface CreatorProfile {
  id: string;
  userId: string;
  displayName: string;
  handle: string; // @username
  bio: string;
  tagline: string;
  avatarUrl: string;
  bannerUrl: string;
  tier: CreatorTier;
  verificationStatus: "unverified" | "pending" | "verified" | "rejected";
  verificationBadges: VerificationBadge[];
  categories: string[]; // "dating_advice", "relationship_coaching", "communication", "self_improvement", "lifestyle"
  expertise: string[];
  languages: string[];
  location: string;
  timezone: string;
  website?: string;
  socialLinks: SocialLink[];
  stats: CreatorStats;
  settings: CreatorSettings;
  monetization: CreatorMonetization;
  isActive: boolean;
  joinedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface VerificationBadge {
  id: string;
  type: "identity" | "expertise" | "background_check" | "platform_partner" | "top_creator";
  name: string;
  description: string;
  iconUrl: string;
  verifiedAt: string;
  expiresAt?: string;
}

export interface SocialLink {
  platform: "instagram" | "tiktok" | "youtube" | "twitter" | "linkedin" | "website" | "newsletter" | "podcast" | "other";
  url: string;
  handle?: string;
  verified: boolean;
  followerCount?: number;
}

export interface CreatorStats {
  totalFollowers: number;
  totalSubscribers: number;
  totalEarnings: number; // cents
  monthlyEarnings: number; // cents
  contentCount: number;
  avgEngagementRate: number; // 0-1
  avgRating: number; // 1-5
  reviewCount: number;
  responseRate: number; // 0-1
  responseTimeHours: number;
  streakDays: number;
  lastActiveAt: string;
}

export interface CreatorSettings {
  profileVisibility: "public" | "followers" | "subscribers";
  allowTips: boolean;
  allowGifts: boolean;
  allowMessages: "everyone" | "followers" | "subscribers" | "none";
  autoAcceptCollaborations: boolean;
  contentLanguage: string;
  timezone: string;
  emailNotifications: boolean;
  pushNotifications: boolean;
  analyticsSharing: "none" | "aggregated" | "detailed";
}

export interface CreatorMonetization {
  subscriptionTiers: SubscriptionTier[];
  tipSettings: TipSettings;
  giftSettings: GiftSettings;
  affiliateProgram: AffiliateProgram;
  brandDeals: BrandDealSettings;
  payoutSettings: PayoutSettings;
  taxInfo: TaxInformation;
}

export interface SubscriptionTier {
  id: string;
  name: string;
  description: string;
  price: number; // cents per month
  currency: string;
  billingCycle: "monthly" | "quarterly" | "yearly";
  benefits: SubscriptionBenefit[];
  contentAccess: ContentAccessRule[];
  maxSubscribers?: number;
  currentSubscribers: number;
  status: SubscriptionTierStatus;
  trialDays?: number;
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionBenefit {
  id: string;
  type: "exclusive_content" | "early_access" | "direct_messaging" | "group_chat" | "live_qna" | "discount" | "merchandise" | "coaching" | "custom";
  name: string;
  description: string;
  value?: string; // e.g., "1 free session/month", "20% off courses"
}

export interface ContentAccessRule {
  contentType: ContentType | "all";
  contentIds?: string[]; // specific content IDs
  tags?: string[];
  delayDays?: number; // early access delay
}

export interface TipSettings {
  enabled: boolean;
  minAmount: number; // cents
  maxAmount: number; // cents
  suggestedAmounts: number[]; // cents
  messageEnabled: boolean;
  anonymousAllowed: boolean;
  goalEnabled: boolean;
  goalAmount?: number; // cents
  goalDescription?: string;
}

export interface GiftSettings {
  enabled: boolean;
  allowedGiftIds: string[]; // from gift catalog
  customGiftsAllowed: boolean;
  revenueShare: number; // creator percentage 0-100
}

export interface AffiliateProgram {
  enabled: boolean;
  commissionRate: number; // percentage 0-100
  cookieDays: number;
  minPayout: number; // cents
  approvedAffiliates: string[]; // user IDs
  pendingAffiliates: string[];
  rejectedAffiliates: string[];
  trackingDomain?: string;
}

export interface BrandDealSettings {
  enabled: boolean;
  minBudget: number; // cents
  categories: string[];
  exclusivity: "open" | "category_exclusive" | "full_exclusive";
  responseTimeHours: number;
  mediaKitUrl?: string;
  rateCardUrl?: string;
}

export interface PayoutSettings {
  method: PayoutMethod;
  accountDetails: Record<string, any>; // encrypted
  schedule: "daily" | "weekly" | "biweekly" | "monthly" | "manual";
  minAmount: number; // cents
  currency: string;
  autoPayout: boolean;
  taxWithholding: number; // percentage
}

export interface TaxInformation {
  country: string;
  taxId?: string; // SSN, EIN, VAT, GST
  taxForm: "w9" | "w8ben" | "w8bene" | "1099" | "vat" | "gst" | "other";
  residencyCountry: string;
  backupWithholding: boolean;
  documents: TaxDocument[];
}

export interface TaxDocument {
  id: string;
  type: "w9" | "w8ben" | "1099" | "vat_certificate" | "gst_certificate" | "other";
  fileUrl: string;
  status: "pending" | "verified" | "rejected" | "expired";
  uploadedAt: string;
  verifiedAt?: string;
  expiresAt?: string;
}

export interface DigitalContent {
  id: string;
  creatorId: string;
  title: string;
  description: string;
  type: ContentType;
  status: ContentStatus;
  tags: string[];
  category: string;
  language: string;
  price: number; // cents (0 for free)
  currency: string;
  files: ContentFile[];
  preview: ContentPreview;
  thumbnailUrl: string;
  license: ContentLicense;
  seo: ContentSEO;
  stats: ContentStats;
  moderation: ContentModeration;
  scheduling: ContentScheduling;
  collaborations: ContentCollaboration[];
  createdAt: string;
  updatedAt: string;
  publishedAt?: string;
}

export interface ContentFile {
  id: string;
  name: string;
  type: "main" | "supplementary" | "preview" | "thumbnail" | "subtitle" | "transcript";
  url: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
  durationSeconds?: number; // for audio/video
  pages?: number; // for documents
  format?: string; // pdf, epub, mp4, mp3, etc.
  drmProtected: boolean;
  accessLevel: "free" | "paid" | "subscriber" | "tier_specific";
  tierIds?: string[]; // if tier_specific
}

export interface ContentPreview {
  type: "pages" | "minutes" | "percentage" | "chapters" | "custom";
  value: number; // e.g., 3 pages, 5 minutes, 10%
  customContent?: string;
  fileIds: string[]; // preview file IDs
}

export interface ContentLicense {
  type: "personal_use" | "commercial_use" | "resell_rights" | "membership_only" | "custom";
  allowedUses: string[];
  restrictions: string[];
  attributionRequired: boolean;
  modificationAllowed: boolean;
  duration: "perpetual" | "subscription" | "limited";
  durationDays?: number;
  territory: "worldwide" | string[]; // specific countries
}

export interface ContentSEO {
  slug: string;
  metaTitle: string;
  metaDescription: string;
  keywords: string[];
  structuredData: Record<string, any>;
  canonicalUrl?: string;
}

export interface ContentStats {
  views: number;
  uniqueViews: number;
  purchases: number;
  revenue: number; // cents
  avgRating: number; // 1-5
  reviewCount: number;
  completionRate: number; // 0-1
  avgTimeSpent: number; // seconds
  shareCount: number;
  saveCount: number;
  refundRate: number; // 0-1
  lastPurchasedAt?: string;
}

export interface ContentModeration {
  status: "pending" | "approved" | "rejected" | "flagged" | "under_review";
  moderatedBy?: string;
  moderatedAt?: string;
  flags: ModerationFlag[];
  copyrightChecks: CopyrightCheck[];
  aiScanResults: AIScanResult[];
}

export interface ModerationFlag {
  type: "inappropriate" | "copyright" | "misleading" | "spam" | "low_quality" | "policy_violation";
  severity: "low" | "medium" | "high";
  description: string;
  autoDetected: boolean;
  reviewed: boolean;
}

export interface CopyrightCheck {
  provider: "content_id" | "audible_magic" | "internal" | "manual";
  status: "clear" | "match_found" | "pending" | "disputed";
  matches: CopyrightMatch[];
  checkedAt: string;
}

export interface CopyrightMatch {
  contentId: string;
  matchType: "audio" | "video" | "image" | "text";
  confidence: number; // 0-1
  timestampStart?: number;
  timestampEnd?: number;
  owner: string;
}

export interface AIScanResult {
  scanner: "perspective" | "openai_moderation" | "custom" | "virus_total";
  category: string;
  score: number; // 0-1
  flagged: boolean;
  details: Record<string, any>;
  scannedAt: string;
}

export interface ContentScheduling {
  scheduledAt?: string;
  publishedAt?: string;
  timezone: string;
  recurringSchedule?: RecurringSchedule;
  autoPublish: boolean;
  draftVersions: ContentDraft[];
}

export interface RecurringSchedule {
  frequency: "daily" | "weekly" | "biweekly" | "monthly";
  dayOfWeek?: number; // 0-6
  dayOfMonth?: number;
  time: string; // HH:MM
  timezone: string;
  endDate?: string;
  maxOccurrences?: number;
}

export interface ContentDraft {
  id: string;
  title: string;
  content: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface ContentCollaboration {
  id: string;
  collaboratorId: string; // creator ID
  role: "co_creator" | "guest" | "editor" | "translator" | "producer";
  revenueSplit: number; // percentage
  status: "invited" | "accepted" | "declined" | "completed" | "removed";
  invitedAt: string;
  acceptedAt?: string;
  contractUrl?: string;
}

export interface Subscriber {
  id: string;
  creatorId: string;
  userId: string;
  tierId: string;
  status: "active" | "paused" | "cancelled" | "expired" | "trialing";
  startedAt: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  trialEndsAt?: string;
  cancelledAt?: string;
  pauseReason?: string;
  paymentMethodId: string;
  autoRenew: boolean;
  metadata: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface Transaction {
  id: string;
  creatorId: string;
  userId: string; // buyer/subscriber/tipper
  type: TransactionType;
  amount: number; // cents (positive for earnings, negative for fees/refunds)
  currency: string;
  netAmount: number; // cents after platform fee
  platformFee: number; // cents
  creatorShare: number; // cents
  status: "pending" | "completed" | "failed" | "refunded" | "chargeback" | "held";
  relatedId?: string; // content ID, subscription ID, tip ID, etc.
  relatedType?: "content" | "subscription" | "tip" | "gift" | "affiliate" | "brand_deal" | "ad" | "merchandise";
  description: string;
  paymentProcessor: string;
  paymentProcessorId?: string;
  fees: TransactionFee[];
  tax: TransactionTax;
  metadata: Record<string, any>;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface TransactionFee {
  type: "platform" | "payment_processor" | "currency_conversion" | "withdrawal" | "tax";
  amount: number; // cents
  rate?: number; // percentage
  description: string;
}

export interface TransactionTax {
  type: "vat" | "gst" | "sales_tax" | "withholding" | "none";
  rate: number; // percentage
  amount: number; // cents
  jurisdiction: string;
  exempt: boolean;
}

export interface Payout {
  id: string;
  creatorId: string;
  amount: number; // cents
  currency: string;
  method: PayoutMethod;
  status: PayoutStatus;
  periodStart: string;
  periodEnd: string;
  transactions: string[]; // transaction IDs
  fees: PayoutFee[];
  netAmount: number; // cents
  taxWithheld: number; // cents
  destination: PayoutDestination;
  failureReason?: string;
  processedAt?: string;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PayoutFee {
  type: "platform" | "payment_processor" | "bank" | "currency_conversion";
  amount: number; // cents
  description: string;
}

export interface PayoutDestination {
  type: PayoutMethod;
  details: Record<string, any>; // masked for security
  name: string;
  currency: string;
}

export interface AffiliateClick {
  id: string;
  affiliateId: string; // user ID
  creatorId: string;
  contentId?: string;
  tierId?: string;
  clickedAt: string;
  convertedAt?: string;
  conversionType?: "purchase" | "subscription" | "signup";
  conversionValue?: number; // cents
  commission?: number; // cents
  status: "pending" | "converted" | "expired" | "cancelled";
  ipHash: string;
  userAgent: string;
  referrer: string;
  utmParams: Record<string, string>;
}

export interface BrandDeal {
  id: string;
  creatorId: string;
  brandId: string; // brand user ID or external
  title: string;
  description: string;
  status: "negotiating" | "contracted" | "in_progress" | "delivered" | "completed" | "cancelled" | "disputed";
  type: "sponsored_content" | "affiliate" | "ambassador" | "product_placement" | "event" | "custom";
  deliverables: BrandDeliverable[];
  compensation: BrandCompensation;
  timeline: BrandTimeline;
  contract: BrandContract;
  performance: BrandPerformance;
  createdAt: string;
  updatedAt: string;
}

export interface BrandDeliverable {
  id: string;
  type: "post" | "story" | "reel" | "video" | "livestream" | "newsletter" | "podcast" | "custom";
  platform: string;
  description: string;
  dueDate: string;
  status: "pending" | "in_review" | "approved" | "revision_requested" | "published" | "completed";
  contentUrl?: string;
  metrics?: BrandMetrics;
}

export interface BrandCompensation {
  type: "flat_fee" | "performance_based" | "hybrid" | "product_only" | "equity";
  amount: number; // cents
  currency: string;
  performanceMetrics?: PerformanceMetric[];
  paymentSchedule: PaymentSchedule[];
  productValue?: number; // cents
}

export interface PerformanceMetric {
  metric: "impressions" | "clicks" | "conversions" | "sales" | "engagement_rate" | "reach" | "video_views";
  target: number;
  rate: number; // cents per unit
  cap?: number; // max additional earnings
}

export interface PaymentSchedule {
  id: string;
  amount: number; // cents
  trigger: "on_signing" | "on_delivery" | "on_approval" | "on_publication" | "on_milestone" | "net_30" | "net_60";
  milestoneId?: string;
  status: "pending" | "paid" | "overdue";
  paidAt?: string;
}

export interface BrandTimeline {
  startDate: string;
  endDate: string;
  milestones: BrandMilestone[];
}

export interface BrandMilestone {
  id: string;
  name: string;
  description: string;
  dueDate: string;
  status: "pending" | "completed" | "delayed" | "cancelled";
  deliverableIds: string[];
}

export interface BrandContract {
  url: string;
  signedByCreatorAt?: string;
  signedByBrandAt?: string;
  terms: string;
  exclusivity: "none" | "category" | "full";
  usageRights: string[];
  terminationClause: string;
}

export interface BrandPerformance {
  totalImpressions: number;
  totalClicks: number;
  totalConversions: number;
  totalRevenue: number; // cents
  engagementRate: number;
  roi: number; // return on investment
  sentimentScore: number; // -1 to 1
  completedDeliverables: number;
  overdueDeliverables: number;
}

export interface BrandMetrics {
  impressions: number;
  clicks: number;
  conversions: number;
  engagementRate: number;
  reach: number;
  videoViews?: number;
  avgWatchTime?: number;
  collectedAt: string;
}

export interface MerchandiseProduct {
  id: string;
  creatorId: string;
  title: string;
  description: string;
  type: "apparel" | "accessory" | "home" | "stationery" | "digital" | "custom";
  provider: "printful" | "printify" | "teelaunch" | "custom" | "local";
  providerProductId: string;
  variants: MerchandiseVariant[];
  designs: MerchandiseDesign[];
  pricing: MerchandisePricing;
  stats: MerchandiseStats;
  status: "draft" | "active" | "paused" | "archived";
  createdAt: string;
  updatedAt: string;
}

export interface MerchandiseVariant {
  id: string;
  sku: string;
  name: string;
  attributes: Record<string, string>; // size, color, etc.
  cost: number; // cents
  price: number; // cents
  inventory: number; // -1 for unlimited
  weight: number; // grams
  dimensions: { l: number; w: number; h: number }; // cm
}

export interface MerchandiseDesign {
  id: string;
  name: string;
  fileUrl: string;
  placement: "front" | "back" | "sleeve" | "all_over" | "custom";
  colors: string[];
  mockupUrls: string[];
}

export interface MerchandisePricing {
  strategy: "fixed_margin" | "keystone" | "custom";
  marginPercent: number; // e.g., 50 for 50% margin
  minPrice: number; // cents
  maxPrice?: number; // cents
  currency: string;
  includeShipping: boolean;
  shippingProfileId?: string;
}

export interface MerchandiseStats {
  totalSales: number;
  totalRevenue: number; // cents
  totalProfit: number; // cents
  avgOrderValue: number; // cents
  conversionRate: number; // 0-1
  returnRate: number; // 0-1
}

export interface CreatorAnalytics {
  creatorId: string;
  period: "day" | "week" | "month" | "quarter" | "year" | "all_time";
  startDate: string;
  endDate: string;
  overview: AnalyticsOverview;
  revenue: AnalyticsRevenue;
  audience: AnalyticsAudience;
  content: AnalyticsContent;
  engagement: AnalyticsEngagement;
  growth: AnalyticsGrowth;
  generatedAt: string;
}

export interface AnalyticsOverview {
  totalEarnings: number; // cents
  netEarnings: number; // cents after fees
  totalSubscribers: number;
  newSubscribers: number;
  churnedSubscribers: number;
  churnRate: number;
  totalContent: number;
  newContent: number;
  totalViews: number;
  totalPurchases: number;
  conversionRate: number;
  avgOrderValue: number; // cents
}

export interface AnalyticsRevenue {
  bySource: Record<string, number>; // source -> cents
  byTier: Record<string, number>; // tier ID -> cents
  byContent: Record<string, number>; // content ID -> cents
  byPeriod: TimeSeriesData[];
  projectedMonthly: number; // cents
  outstandingPayouts: number; // cents
}

export interface AnalyticsAudience {
  totalFollowers: number;
  newFollowers: number;
  demographics: DemographicData;
  topLocations: LocationData[];
  topReferrers: ReferrerData[];
  subscriberRetention: RetentionData[];
  ltv: number; // lifetime value in cents
  cac: number; // customer acquisition cost in cents
}

export interface AnalyticsContent {
  topPerforming: ContentPerformance[];
  byType: Record<string, ContentTypeStats>;
  byStatus: Record<string, number>;
  publishingFrequency: number; // per week
  avgTimeToPublish: number; // hours
  contentGaps: string[]; // suggested topics
}

export interface AnalyticsEngagement {
  avgEngagementRate: number;
  commentsPerPost: number;
  sharesPerPost: number;
  savesPerPost: number;
  messagesReceived: number;
  responseRate: number;
  responseTimeHours: number;
  tipCount: number;
  tipAmount: number; // cents
  giftCount: number;
  giftAmount: number; // cents
}

export interface AnalyticsGrowth {
  followerGrowthRate: number;
  subscriberGrowthRate: number;
  revenueGrowthRate: number;
  engagementGrowthRate: number;
  viralCoefficient: number;
  retentionCohorts: CohortData[];
}

export interface TimeSeriesData {
  period: string; // ISO date
  value: number;
}

export interface DemographicData {
  ageGroups: Record<string, number>;
  genders: Record<string, number>;
  languages: Record<string, number>;
  devices: Record<string, number>;
}

export interface LocationData {
  country: string;
  region?: string;
  city?: string;
  count: number;
  percentage: number;
}

export interface ReferrerData {
  source: string;
  count: number;
  conversionRate: number;
}

export interface RetentionData {
  cohort: string; // e.g., "2024-01"
  size: number;
  retention: number[]; // percentage retained each period
}

export interface ContentPerformance {
  contentId: string;
  title: string;
  type: ContentType;
  views: number;
  revenue: number; // cents
  engagementRate: number;
  rating: number;
  publishedAt: string;
}

export interface ContentTypeStats {
  count: number;
  views: number;
  revenue: number; // cents
  avgRating: number;
}

export interface CohortData {
  cohort: string;
  metric: string;
  values: number[];
}

export interface MarketplaceListing {
  id: string;
  creatorId: string;
  contentId?: string;
  merchandiseId?: string;
  type: "content" | "merchandise" | "service" | "bundle";
  title: string;
  description: string;
  price: number; // cents
  currency: string;
  category: string;
  tags: string[];
  status: "draft" | "active" | "paused" | "sold_out" | "archived";
  featured: boolean;
  featuredUntil?: string;
  inventory?: number; // for merchandise/services
  salesCount: number;
  viewCount: number;
  conversionRate: number;
  seo: ContentSEO;
  promotions: MarketplacePromotion[];
  createdAt: string;
  updatedAt: string;
}

export interface MarketplacePromotion {
  id: string;
  type: "discount" | "bundle" | "free_trial" | "limited_time" | "first_purchase" | "loyalty";
  value: number; // percentage or cents
  startDate: string;
  endDate: string;
  code?: string;
  maxUses?: number;
  usedCount: number;
  status: "scheduled" | "active" | "ended" | "cancelled";
}

// ============================================================================
// Creator Economy Engine
// ============================================================================

class CreatorEconomyEngine {
  private creatorCache: Map<string, CreatorProfile> = new Map(); // userId -> creator
  private contentCache: Map<string, DigitalContent> = new Map();
  private subscriberCache: Map<string, Map<string, Subscriber>> = new Map(); // creatorId -> userId -> subscriber
  private transactionCache: Map<string, Transaction> = new Map();
  private payoutCache: Map<string, Payout> = new Map();
  private affiliateClickCache: Map<string, AffiliateClick> = new Map();
  private brandDealCache: Map<string, BrandDeal> = new Map();
  private merchandiseCache: Map<string, MerchandiseProduct> = new Map();
  private marketplaceCache: Map<string, MarketplaceListing> = new Map();
  private analyticsCache: Map<string, CreatorAnalytics> = new Map();

  // ============================================================================
  // Creator Profile Management
  // ============================================================================

  async getOrCreateCreator(userId: string): Promise<CreatorProfile> {
    let creator = this.creatorCache.get(userId);
    if (creator) return creator;

    creator = await this.loadCreator(userId);
    if (!creator) {
      creator = await this.createDefaultCreator(userId);
    }

    this.creatorCache.set(userId, creator);
    return creator;
  }

  private async createDefaultCreator(userId: string): Promise<CreatorProfile> {
    const now = nowIso();
    const id = `creator_${uuidv4()}`;

    const creator: CreatorProfile = {
      id,
      userId,
      displayName: "",
      handle: "",
      bio: "",
      tagline: "",
      avatarUrl: "",
      bannerUrl: "",
      tier: "emerging",
      verificationStatus: "unverified",
      verificationBadges: [],
      categories: [],
      expertise: [],
      languages: ["en"],
      location: "",
      timezone: "UTC",
      socialLinks: [],
      stats: this.getDefaultStats(),
      settings: this.getDefaultSettings(),
      monetization: this.getDefaultMonetization(),
      isActive: true,
      joinedAt: now,
      createdAt: now,
      updatedAt: now,
    };

    await this.persistCreator(creator);
    return creator;
  }

  private getDefaultStats(): CreatorStats {
    return {
      totalFollowers: 0,
      totalSubscribers: 0,
      totalEarnings: 0,
      monthlyEarnings: 0,
      contentCount: 0,
      avgEngagementRate: 0,
      avgRating: 0,
      reviewCount: 0,
      responseRate: 0,
      responseTimeHours: 0,
      streakDays: 0,
      lastActiveAt: nowIso(),
    };
  }

  private getDefaultSettings(): CreatorSettings {
    return {
      profileVisibility: "public",
      allowTips: true,
      allowGifts: true,
      allowMessages: "followers",
      autoAcceptCollaborations: false,
      contentLanguage: "en",
      timezone: "UTC",
      emailNotifications: true,
      pushNotifications: true,
      analyticsSharing: "aggregated",
    };
  }

  private getDefaultMonetization(): CreatorMonetization {
    return {
      subscriptionTiers: [],
      tipSettings: {
        enabled: true,
        minAmount: 50, // $0.50
        maxAmount: 10000, // $100
        suggestedAmounts: [100, 250, 500, 1000, 2500],
        messageEnabled: true,
        anonymousAllowed: true,
        goalEnabled: false,
      },
      giftSettings: {
        enabled: true,
        allowedGiftIds: ["heart", "rose", "coffee", "book"],
        customGiftsAllowed: false,
        revenueShare: 80,
      },
      affiliateProgram: {
        enabled: false,
        commissionRate: 20,
        cookieDays: 30,
        minPayout: 1000, // $10
        approvedAffiliates: [],
        pendingAffiliates: [],
        rejectedAffiliates: [],
      },
      brandDeals: {
        enabled: false,
        minBudget: 50000, // $500
        categories: [],
        exclusivity: "open",
        responseTimeHours: 48,
      },
      payoutSettings: {
        method: "stripe_connect",
        accountDetails: {},
        schedule: "monthly",
        minAmount: 2500, // $25
        currency: "USD",
        autoPayout: true,
        taxWithholding: 0,
      },
      taxInfo: {
        country: "US",
        taxForm: "w9",
        residencyCountry: "US",
        backupWithholding: false,
        documents: [],
      },
    };
  }

  async updateCreatorProfile(userId: string, updates: Partial<CreatorProfile>): Promise<CreatorProfile | null> {
    const creator = await this.getOrCreateCreator(userId);
    const updated = { ...creator, ...updates, updatedAt: nowIso() };
    this.creatorCache.set(userId, updated);
    await this.persistCreator(updated);
    return updated;
  }

  async verifyCreator(userId: string, badges: VerificationBadge[]): Promise<CreatorProfile | null> {
    const creator = await this.getOrCreateCreator(userId);
    creator.verificationBadges = badges;
    creator.verificationStatus = badges.length > 0 ? "verified" : "unverified";
    creator.updatedAt = nowIso();
    await this.persistCreator(creator);
    return creator;
  }

  async updateCreatorTier(userId: string): Promise<CreatorProfile | null> {
    const creator = await this.getOrCreateCreator(userId);
    
    // Auto-calculate tier based on stats
    let tier: CreatorTier = "emerging";
    if (creator.stats.totalFollowers >= 100000 || creator.stats.monthlyEarnings >= 5000000) tier = "celebrity";
    else if (creator.stats.totalFollowers >= 10000 || creator.stats.monthlyEarnings >= 500000) tier = "top";
    else if (creator.stats.totalFollowers >= 1000 || creator.stats.monthlyEarnings >= 50000) tier = "established";
    else if (creator.stats.totalFollowers >= 100 || creator.stats.monthlyEarnings >= 5000) tier = "growing";
    
    creator.tier = tier;
    creator.updatedAt = nowIso();
    await this.persistCreator(creator);
    return creator;
  }

  // ============================================================================
  // Subscription Tiers
  // ============================================================================

  async createSubscriptionTier(userId: string, tier: Omit<SubscriptionTier, "id" | "currentSubscribers" | "status" | "createdAt" | "updatedAt">): Promise<SubscriptionTier> {
    const creator = await this.getOrCreateCreator(userId);
    const id = `tier_${uuidv4()}`;
    const now = nowIso();

    const fullTier: SubscriptionTier = {
      ...tier,
      id,
      currentSubscribers: 0,
      status: "active",
      createdAt: now,
      updatedAt: now,
    };

    creator.monetization.subscriptionTiers.push(fullTier);
    creator.updatedAt = now;
    await this.persistCreator(creator);

    return fullTier;
  }

  async updateSubscriptionTier(userId: string, tierId: string, updates: Partial<SubscriptionTier>): Promise<SubscriptionTier | null> {
    const creator = await this.getOrCreateCreator(userId);
    const tierIndex = creator.monetization.subscriptionTiers.findIndex(t => t.id === tierId);
    if (tierIndex === -1) return null;

    creator.monetization.subscriptionTiers[tierIndex] = {
      ...creator.monetization.subscriptionTiers[tierIndex],
      ...updates,
      updatedAt: nowIso(),
    };

    creator.updatedAt = nowIso();
    await this.persistCreator(creator);
    return creator.monetization.subscriptionTiers[tierIndex];
  }

  async subscribeUser(creatorId: string, userId: string, tierId: string, paymentMethodId: string): Promise<Subscriber> {
    const creator = this.creatorCache.get(creatorId);
    if (!creator) throw new Error("Creator not found");

    const tier = creator.monetization.subscriptionTiers.find(t => t.id === tierId);
    if (!tier || tier.status !== "active") throw new Error("Invalid tier");

    // Check max subscribers
    if (tier.maxSubscribers && tier.currentSubscribers >= tier.maxSubscribers) {
      throw new Error("Tier is full");
    }

    const now = nowIso();
    const trialDays = tier.trialDays || 0;
    const trialEndsAt = trialDays > 0 ? new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000).toISOString() : undefined;
    const periodEnd = trialEndsAt || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(); // monthly

    const id = `sub_${uuidv4()}`;
    const subscriber: Subscriber = {
      id,
      creatorId,
      userId,
      tierId,
      status: trialDays > 0 ? "trialing" : "active",
      startedAt: now,
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
      trialEndsAt,
      paymentMethodId,
      autoRenew: true,
      metadata: {},
      createdAt: now,
      updatedAt: now,
    };

    // Cache subscriber
    let subscribers = this.subscriberCache.get(creatorId);
    if (!subscribers) {
      subscribers = new Map();
      this.subscriberCache.set(creatorId, subscribers);
    }
    subscribers.set(userId, subscriber);

    // Update tier count
    tier.currentSubscribers++;
    creator.stats.totalSubscribers++;
    creator.updatedAt = nowIso();
    await this.persistCreator(creator);
    await this.persistSubscriber(subscriber);

    // Record transaction
    await this.recordTransaction({
      creatorId,
      userId,
      type: "subscription",
      amount: tier.price,
      currency: tier.currency,
      netAmount: Math.round(tier.price * 0.85), // 15% platform fee
      platformFee: Math.round(tier.price * 0.15),
      creatorShare: Math.round(tier.price * 0.85),
      status: "completed",
      relatedId: tierId,
      relatedType: "subscription",
      description: `Subscription to ${tier.name}`,
      paymentProcessor: "stripe",
      fees: [{ type: "platform", amount: Math.round(tier.price * 0.15), rate: 15, description: "Platform fee" }],
      tax: { type: "none", rate: 0, amount: 0, jurisdiction: "", exempt: true },
      metadata: { tierId },
    });

    return subscriber;
  }

  async cancelSubscription(creatorId: string, userId: string): Promise<boolean> {
    const subscribers = this.subscriberCache.get(creatorId);
    if (!subscribers) return false;

    const subscriber = subscribers.get(userId);
    if (!subscriber) return false;

    subscriber.status = "cancelled";
    subscriber.cancelledAt = nowIso();
    subscriber.autoRenew = false;
    subscriber.updatedAt = nowIso();

    // Update tier count
    const creator = this.creatorCache.get(creatorId);
    if (creator) {
      const tier = creator.monetization.subscriptionTiers.find(t => t.id === subscriber.tierId);
      if (tier) {
        tier.currentSubscribers = Math.max(0, tier.currentSubscribers - 1);
      }
      creator.stats.totalSubscribers = Math.max(0, creator.stats.totalSubscribers - 1);
      creator.updatedAt = nowIso();
      await this.persistCreator(creator);
    }

    await this.persistSubscriber(subscriber);
    return true;
  }

  // ============================================================================
  // Digital Content Management
  // ============================================================================

  async createContent(creatorId: string, content: Omit<DigitalContent, "id" | "creatorId" | "status" | "stats" | "moderation" | "scheduling" | "collaborations" | "createdAt" | "updatedAt" | "publishedAt">): Promise<DigitalContent> {
    const creator = this.creatorCache.get(creatorId);
    if (!creator) throw new Error("Creator not found");

    const id = `content_${uuidv4()}`;
    const now = nowIso();

    const fullContent: DigitalContent = {
      ...content,
      id,
      creatorId,
      status: "draft",
      stats: this.getDefaultContentStats(),
      moderation: {
        status: "pending",
        flags: [],
        copyrightChecks: [],
        aiScanResults: [],
      },
      scheduling: {
        timezone: creator.settings.timezone,
        autoPublish: false,
        draftVersions: [],
      },
      collaborations: [],
      createdAt: now,
      updatedAt: now,
    };

    this.contentCache.set(id, fullContent);
    await this.persistContent(fullContent);

    return fullContent;
  }

  private getDefaultContentStats(): ContentStats {
    return {
      views: 0,
      uniqueViews: 0,
      purchases: 0,
      revenue: 0,
      avgRating: 0,
      reviewCount: 0,
      completionRate: 0,
      avgTimeSpent: 0,
      shareCount: 0,
      saveCount: 0,
      refundRate: 0,
    };
  }

  async publishContent(contentId: string): Promise<DigitalContent | null> {
    const content = this.contentCache.get(contentId);
    if (!content) return null;

    // Run moderation checks
    await this.moderateContent(content);

    content.status = "published";
    content.publishedAt = nowIso();
    content.updatedAt = nowIso();

    const creator = this.creatorCache.get(content.creatorId);
    if (creator) {
      creator.stats.contentCount++;
      creator.updatedAt = nowIso();
      await this.persistCreator(creator);
    }

    await this.persistContent(content);

    // Create marketplace listing
    await this.createMarketplaceListing(content);

    return content;
  }

  async purchaseContent(contentId: string, userId: string, paymentMethodId: string): Promise<Transaction> {
    const content = this.contentCache.get(contentId);
    if (!content) throw new Error("Content not found");
    if (content.status !== "published") throw new Error("Content not available");
    if (content.price === 0) throw new Error("Content is free");

    // Process payment
    const transaction = await this.recordTransaction({
      creatorId: content.creatorId,
      userId,
      type: "purchase",
      amount: content.price,
      currency: content.currency,
      netAmount: Math.round(content.price * 0.85),
      platformFee: Math.round(content.price * 0.15),
      creatorShare: Math.round(content.price * 0.85),
      status: "completed",
      relatedId: contentId,
      relatedType: "content",
      description: `Purchase: ${content.title}`,
      paymentProcessor: "stripe",
      fees: [{ type: "platform", amount: Math.round(content.price * 0.15), rate: 15, description: "Platform fee" }],
      tax: { type: "none", rate: 0, amount: 0, jurisdiction: "", exempt: true },
      metadata: { contentId, contentType: content.type },
    });

    // Update content stats
    content.stats.purchases++;
    content.stats.revenue += content.price;
    content.updatedAt = nowIso();
    await this.persistContent(content);

    // Update creator stats
    const creator = this.creatorCache.get(content.creatorId);
    if (creator) {
      creator.stats.totalEarnings += content.price;
      creator.stats.monthlyEarnings += content.price;
      creator.updatedAt = nowIso();
      await this.persistCreator(creator);
    }

    return transaction;
  }

  async tipCreator(creatorId: string, userId: string, amount: number, message?: string, anonymous = false): Promise<Transaction> {
    const creator = this.creatorCache.get(creatorId);
    if (!creator) throw new Error("Creator not found");
    if (!creator.monetization.tipSettings.enabled) throw new Error("Tips not enabled");
    if (amount < creator.monetization.tipSettings.minAmount || amount > creator.monetization.tipSettings.maxAmount) {
      throw new Error("Invalid tip amount");
    }

    const transaction = await this.recordTransaction({
      creatorId,
      userId,
      type: "tip",
      amount,
      currency: creator.monetization.tipSettings.suggestedAmounts[0] ? "USD" : "USD",
      netAmount: Math.round(amount * 0.85),
      platformFee: Math.round(amount * 0.15),
      creatorShare: Math.round(amount * 0.85),
      status: "completed",
      relatedType: "tip",
      description: `Tip${message ? `: ${message}` : ""}`,
      paymentProcessor: "stripe",
      fees: [{ type: "platform", amount: Math.round(amount * 0.15), rate: 15, description: "Platform fee" }],
      tax: { type: "none", rate: 0, amount: 0, jurisdiction: "", exempt: true },
      metadata: { message, anonymous },
    });

    creator.stats.totalEarnings += amount;
    creator.stats.monthlyEarnings += amount;
    creator.updatedAt = nowIso();
    await this.persistCreator(creator);

    return transaction;
  }

  // ============================================================================
  // Marketplace
  // ============================================================================

  async createMarketplaceListing(content: DigitalContent): Promise<MarketplaceListing> {
    const id = `listing_${uuidv4()}`;
    const now = nowIso();

    const listing: MarketplaceListing = {
      id,
      creatorId: content.creatorId,
      contentId: content.id,
      type: "content",
      title: content.title,
      description: content.description,
      price: content.price,
      currency: content.currency,
      category: content.category,
      tags: content.tags,
      status: content.price === 0 ? "active" : "active",
      featured: false,
      salesCount: 0,
      viewCount: 0,
      conversionRate: 0,
      seo: content.seo,
      promotions: [],
      createdAt: now,
      updatedAt: now,
    };

    this.marketplaceCache.set(id, listing);
    await this.persistMarketplaceListing(listing);

    return listing;
  }

  async searchMarketplace(filters: MarketplaceFilters, limit = 20, offset = 0): Promise<MarketplaceListing[]> {
    // In production: use search index (Algolia, Meilisearch, Elasticsearch)
    // Mock implementation
    let listings = Array.from(this.marketplaceCache.values()).filter(l => l.status === "active");

    if (filters.query) {
      const q = filters.query.toLowerCase();
      listings = listings.filter(l => l.title.toLowerCase().includes(q) || l.description.toLowerCase().includes(q) || l.tags.some(t => t.toLowerCase().includes(q)));
    }
    if (filters.category) {
      listings = listings.filter(l => l.category === filters.category);
    }
    if (filters.type) {
      listings = listings.filter(l => l.type === filters.type);
    }
    if (filters.minPrice !== undefined) {
      listings = listings.filter(l => l.price >= filters.minPrice!);
    }
    if (filters.maxPrice !== undefined) {
      listings = listings.filter(l => l.price <= filters.maxPrice!);
    }
    if (filters.tags && filters.tags.length > 0) {
      listings = listings.filter(l => filters.tags!.some(t => l.tags.includes(t)));
    }
    if (filters.creatorId) {
      listings = listings.filter(l => l.creatorId === filters.creatorId);
    }

    // Sort
    switch (filters.sort) {
      case "price_asc": listings.sort((a, b) => a.price - b.price); break;
      case "price_desc": listings.sort((a, b) => b.price - a.price); break;
      case "newest": listings.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()); break;
      case "popular": listings.sort((a, b) => b.salesCount - a.salesCount); break;
      case "rating": listings.sort((a, b) => (b.conversionRate || 0) - (a.conversionRate || 0)); break;
      default: listings.sort((a, b) => b.featured === a.featured ? 0 : b.featured ? 1 : -1);
    }

    return listings.slice(offset, offset + limit);
  }

  // ============================================================================
  // Analytics
  // ============================================================================

  async getCreatorAnalytics(creatorId: string, period: CreatorAnalytics["period"] = "month"): Promise<CreatorAnalytics> {
    const cacheKey = `${creatorId}_${period}`;
    let analytics = this.analyticsCache.get(cacheKey);
    
    if (analytics && new Date(analytics.generatedAt).getTime() > Date.now() - 60 * 60 * 1000) {
      return analytics; // Cache for 1 hour
    }

    analytics = await this.generateAnalytics(creatorId, period);
    this.analyticsCache.set(cacheKey, analytics);
    return analytics;
  }

  private async generateAnalytics(creatorId: string, period: CreatorAnalytics["period"]): Promise<CreatorAnalytics> {
    const creator = this.creatorCache.get(creatorId);
    if (!creator) throw new Error("Creator not found");

    const { startDate, endDate } = this.getPeriodDates(period);
    const now = nowIso();

    // Mock analytics generation - in production: query analytics DB
    return {
      creatorId,
      period,
      startDate,
      endDate,
      overview: {
        totalEarnings: creator.stats.totalEarnings,
        netEarnings: Math.round(creator.stats.totalEarnings * 0.85),
        totalSubscribers: creator.stats.totalSubscribers,
        newSubscribers: Math.floor(Math.random() * 50),
        churnedSubscribers: Math.floor(Math.random() * 10),
        churnRate: 0.05,
        totalContent: creator.stats.contentCount,
        newContent: Math.floor(Math.random() * 5),
        totalViews: Math.floor(Math.random() * 10000),
        totalPurchases: Math.floor(Math.random() * 200),
        conversionRate: 0.02,
        avgOrderValue: 1500,
      },
      revenue: {
        bySource: { subscriptions: 50000, tips: 15000, purchases: 25000, gifts: 10000, affiliate: 5000 },
        byTier: {},
        byContent: {},
        byPeriod: [
          { period: "2024-01", value: 10000 },
          { period: "2024-02", value: 12000 },
          { period: "2024-03", value: 15000 },
        ],
        projectedMonthly: 20000,
        outstandingPayouts: 5000,
      },
      audience: {
        totalFollowers: creator.stats.totalFollowers,
        newFollowers: 100,
        demographics: { ageGroups: { "18-24": 30, "25-34": 45, "35-44": 20, "45+": 5 }, genders: { female: 60, male: 35, other: 5 }, languages: { en: 80, es: 10, other: 10 }, devices: { mobile: 70, desktop: 25, tablet: 5 } },
        topLocations: [{ country: "US", count: 5000, percentage: 50 }, { country: "UK", count: 1000, percentage: 10 }],
        topReferrers: [{ source: "organic", count: 500, conversionRate: 0.05 }, { source: "instagram", count: 300, conversionRate: 0.08 }],
        subscriberRetention: [],
        ltv: 5000,
        cac: 500,
      },
      content: {
        topPerforming: [],
        byType: {},
        byStatus: { published: creator.stats.contentCount, draft: 5 },
        publishingFrequency: 2,
        avgTimeToPublish: 24,
        contentGaps: ["communication skills", "boundary setting", "date ideas"],
      },
      engagement: {
        avgEngagementRate: creator.stats.avgEngagementRate,
        commentsPerPost: 5,
        sharesPerPost: 2,
        savesPerPost: 3,
        messagesReceived: 50,
        responseRate: creator.stats.responseRate,
        responseTimeHours: creator.stats.responseTimeHours,
        tipCount: 20,
        tipAmount: 5000,
        giftCount: 10,
        giftAmount: 2000,
      },
      growth: {
        followerGrowthRate: 0.1,
        subscriberGrowthRate: 0.15,
        revenueGrowthRate: 0.2,
        engagementGrowthRate: 0.05,
        viralCoefficient: 1.2,
        retentionCohorts: [],
      },
      generatedAt: now,
    };
  }

  private getPeriodDates(period: CreatorAnalytics["period"]): { startDate: string; endDate: string } {
    const endDate = new Date();
    let startDate: Date;

    switch (period) {
      case "day": startDate = new Date(endDate.getTime() - 24 * 60 * 60 * 1000); break;
      case "week": startDate = new Date(endDate.getTime() - 7 * 24 * 60 * 60 * 1000); break;
      case "month": startDate = new Date(endDate.getFullYear(), endDate.getMonth(), 1); break;
      case "quarter": startDate = new Date(endDate.getFullYear(), Math.floor(endDate.getMonth() / 3) * 3, 1); break;
      case "year": startDate = new Date(endDate.getFullYear(), 0, 1); break;
      case "all_time": startDate = new Date(0); break;
      default: startDate = new Date(endDate.getTime() - 30 * 24 * 60 * 60 * 1000);
    }

    return { startDate: startDate.toISOString(), endDate: endDate.toISOString() };
  }

  // ============================================================================
  // Payouts
  // ============================================================================

  async requestPayout(creatorId: string, amount?: number): Promise<Payout> {
    const creator = this.creatorCache.get(creatorId);
    if (!creator) throw new Error("Creator not found");

    const availableBalance = await this.getAvailableBalance(creatorId);
    const payoutAmount = amount || availableBalance;

    if (payoutAmount > availableBalance) {
      throw new Error("Insufficient balance");
    }

    if (payoutAmount < creator.monetization.payoutSettings.minAmount) {
      throw new Error(`Minimum payout is ${creator.monetization.payoutSettings.minAmount / 100} ${creator.monetization.payoutSettings.currency}`);
    }

    const id = `payout_${uuidv4()}`;
    const now = nowIso();
    const periodStart = new Date(now).toISOString().split('T')[0] + "T00:00:00.000Z"; // Simplified

    const payout: Payout = {
      id,
      creatorId,
      amount: payoutAmount,
      currency: creator.monetization.payoutSettings.currency,
      method: creator.monetization.payoutSettings.method,
      status: "pending",
      periodStart,
      periodEnd: now,
      transactions: [], // Would link actual transactions
      fees: [
        { type: "platform", amount: Math.round(payoutAmount * 0.05), description: "Platform processing fee" },
        { type: "payment_processor", amount: Math.round(payoutAmount * 0.02), description: "Payment processor fee" },
      ],
      netAmount: Math.round(payoutAmount * 0.93),
      taxWithheld: Math.round(payoutAmount * creator.monetization.payoutSettings.taxWithholding / 100),
      destination: {
        type: creator.monetization.payoutSettings.method,
        details: {}, // masked
        name: creator.monetization.payoutSettings.method,
        currency: creator.monetization.payoutSettings.currency,
      },
      createdAt: now,
      updatedAt: now,
    };

    this.payoutCache.set(id, payout);
    await this.persistPayout(payout);

    // Process async
    this.processPayout(payout);

    return payout;
  }

  private async processPayout(payout: Payout): Promise<void> {
    payout.status = "processing";
    payout.updatedAt = nowIso();
    await this.persistPayout(payout);

    // Mock processing delay
    await new Promise(resolve => setTimeout(resolve, 2000 + Math.random() * 3000));

    payout.status = Math.random() > 0.02 ? "completed" : "failed";
    payout.completedAt = payout.status === "completed" ? nowIso() : undefined;
    payout.failureReason = payout.status === "failed" ? "Bank account verification failed" : undefined;
    payout.updatedAt = nowIso();

    await this.persistPayout(payout);
  }

  private async getAvailableBalance(creatorId: string): Promise<number> {
    const creator = this.creatorCache.get(creatorId);
    if (!creator) return 0;
    // In production: calculate from completed transactions minus paid out
    return creator.stats.totalEarnings;
  }

  // ============================================================================
  // Affiliate Program
  // ============================================================================

  async trackAffiliateClick(affiliateId: string, creatorId: string, data: Omit<AffiliateClick, "id" | "affiliateId" | "creatorId" | "clickedAt" | "status">): Promise<AffiliateClick> {
    const id = `click_${uuidv4()}`;
    const click: AffiliateClick = {
      ...data,
      id,
      affiliateId,
      creatorId,
      clickedAt: nowIso(),
      status: "pending",
    };

    this.affiliateClickCache.set(id, click);
    await this.persistAffiliateClick(click);

    return click;
  }

  async convertAffiliateClick(clickId: string, conversionType: AffiliateClick["conversionType"], conversionValue: number): Promise<AffiliateClick | null> {
    const click = this.affiliateClickCache.get(clickId);
    if (!click || click.status !== "pending") return null;

    const creator = this.creatorCache.get(click.creatorId);
    if (!creator || !creator.monetization.affiliateProgram.enabled) return null;

    const commissionRate = creator.monetization.affiliateProgram.commissionRate / 100;
    const commission = Math.round(conversionValue * commissionRate);

    click.convertedAt = nowIso();
    click.conversionType = conversionType;
    click.conversionValue = conversionValue;
    click.commission = commission;
    click.status = "converted";

    await this.persistAffiliateClick(click);

    // Record commission transaction
    await this.recordTransaction({
      creatorId: click.creatorId,
      userId: click.affiliateId,
      type: "affiliate_commission",
      amount: commission,
      currency: "USD",
      netAmount: commission,
      platformFee: 0,
      creatorShare: commission,
      status: "completed",
      relatedId: clickId,
      relatedType: "affiliate",
      description: `Affiliate commission from ${conversionType}`,
      paymentProcessor: "internal",
      fees: [],
      tax: { type: "none", rate: 0, amount: 0, jurisdiction: "", exempt: true },
      metadata: { clickId, conversionType, conversionValue },
    });

    return click;
  }

  // ============================================================================
  // Brand Deals
  // ============================================================================

  async createBrandDeal(creatorId: string, deal: Omit<BrandDeal, "id" | "creatorId" | "performance" | "createdAt" | "updatedAt">): Promise<BrandDeal> {
    const creator = this.creatorCache.get(creatorId);
    if (!creator) throw new Error("Creator not found");
    if (!creator.monetization.brandDeals.enabled) throw new Error("Brand deals not enabled");

    const id = `brand_${uuidv4()}`;
    const now = nowIso();

    const fullDeal: BrandDeal = {
      ...deal,
      id,
      creatorId,
      performance: {
        totalImpressions: 0,
        totalClicks: 0,
        totalConversions: 0,
        totalRevenue: 0,
        engagementRate: 0,
        roi: 0,
        sentimentScore: 0,
        completedDeliverables: 0,
        overdueDeliverables: 0,
      },
      createdAt: now,
      updatedAt: now,
    };

    this.brandDealCache.set(id, fullDeal);
    await this.persistBrandDeal(fullDeal);

    return fullDeal;
  }

  // ============================================================================
  // Merchandise
  // ============================================================================

  async createMerchandiseProduct(creatorId: string, product: Omit<MerchandiseProduct, "id" | "creatorId" | "stats" | "status" | "createdAt" | "updatedAt">): Promise<MerchandiseProduct> {
    const creator = this.creatorCache.get(creatorId);
    if (!creator) throw new Error("Creator not found");

    const id = `merch_${uuidv4()}`;
    const now = nowIso();

    const fullProduct: MerchandiseProduct = {
      ...product,
      id,
      creatorId,
      stats: {
        totalSales: 0,
        totalRevenue: 0,
        totalProfit: 0,
        avgOrderValue: 0,
        conversionRate: 0,
        returnRate: 0,
      },
      status: "draft",
      createdAt: now,
      updatedAt: now,
    };

    this.merchandiseCache.set(id, fullProduct);
    await this.persistMerchandise(fullProduct);

    return fullProduct;
  }

  // ============================================================================
  // Content Moderation
  // ============================================================================

  private async moderateContent(content: DigitalContent): Promise<void> {
    content.moderation.status = "under_review";
    await this.persistContent(content);

    // Mock AI scanning
    await new Promise(resolve => setTimeout(resolve, 500 + Math.random() * 1000));

    const aiResults: AIScanResult[] = [
      { scanner: "perspective", category: "toxicity", score: 0.05, flagged: false, details: {}, scannedAt: nowIso() },
      { scanner: "openai_moderation", category: "sexual", score: 0.02, flagged: false, details: {}, scannedAt: nowIso() },
      { scanner: "custom", category: "copyright", score: 0.01, flagged: false, details: {}, scannedAt: nowIso() },
    ];

    content.moderation.aiScanResults = aiResults;
    content.moderation.copyrightChecks = [
      { provider: "internal", status: "clear", matches: [], checkedAt: nowIso() },
    ];

    const flagged = aiResults.some(r => r.flagged);
    content.moderation.status = flagged ? "flagged" : "approved";
    content.moderation.moderatedAt = nowIso();
    
    await this.persistContent(content);
  }

  // ============================================================================
  // Transaction Recording
  // ============================================================================

  private async recordTransaction(data: Omit<Transaction, "id" | "createdAt" | "updatedAt" | "completedAt">): Promise<Transaction> {
    const id = `txn_${uuidv4()}`;
    const now = nowIso();

    const transaction: Transaction = {
      ...data,
      id,
      createdAt: now,
      updatedAt: now,
      completedAt: data.status === "completed" ? now : undefined,
    };

    this.transactionCache.set(id, transaction);
    await this.persistTransaction(transaction);

    return transaction;
  }

  // ============================================================================
  // Persistence
  // ============================================================================

  private async persistCreator(creator: CreatorProfile): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO creator_profiles 
      (id, user_id, display_name, handle, bio, tagline, avatar_url, banner_url, tier, verification_status, verification_badges, categories, expertise, languages, location, timezone, website, social_links, stats, settings, monetization, is_active, joined_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      creator.id,
      creator.userId,
      creator.displayName,
      creator.handle,
      creator.bio,
      creator.tagline,
      creator.avatarUrl,
      creator.bannerUrl,
      creator.tier,
      creator.verificationStatus,
      JSON.stringify(creator.verificationBadges),
      JSON.stringify(creator.categories),
      JSON.stringify(creator.expertise),
      JSON.stringify(creator.languages),
      creator.location,
      creator.timezone,
      creator.website || null,
      JSON.stringify(creator.socialLinks),
      JSON.stringify(creator.stats),
      JSON.stringify(creator.settings),
      JSON.stringify(creator.monetization),
      creator.isActive ? 1 : 0,
      creator.joinedAt,
      creator.createdAt,
      creator.updatedAt
    ).run();
  }

  private async loadCreator(userId: string): Promise<CreatorProfile | null> {
    const db = getDB();
    const row = await db.prepare(`SELECT * FROM creator_profiles WHERE user_id = ?`).bind(userId).first();
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      displayName: row.display_name,
      handle: row.handle,
      bio: row.bio,
      tagline: row.tagline,
      avatarUrl: row.avatar_url,
      bannerUrl: row.banner_url,
      tier: row.tier,
      verificationStatus: row.verification_status,
      verificationBadges: JSON.parse(row.verification_badges || '[]'),
      categories: JSON.parse(row.categories || '[]'),
      expertise: JSON.parse(row.expertise || '[]'),
      languages: JSON.parse(row.languages || '[]'),
      location: row.location,
      timezone: row.timezone,
      website: row.website,
      socialLinks: JSON.parse(row.social_links || '[]'),
      stats: JSON.parse(row.stats || '{}'),
      settings: JSON.parse(row.settings || '{}'),
      monetization: JSON.parse(row.monetization || '{}'),
      isActive: Boolean(row.is_active),
      joinedAt: row.joined_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private async persistContent(content: DigitalContent): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO digital_content 
      (id, creator_id, title, description, type, status, tags, category, language, price, currency, files, preview, thumbnail_url, license, seo, stats, moderation, scheduling, collaborations, created_at, updated_at, published_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      content.id,
      content.creatorId,
      content.title,
      content.description,
      content.type,
      content.status,
      JSON.stringify(content.tags),
      content.category,
      content.language,
      content.price,
      content.currency,
      JSON.stringify(content.files),
      JSON.stringify(content.preview),
      content.thumbnailUrl,
      JSON.stringify(content.license),
      JSON.stringify(content.seo),
      JSON.stringify(content.stats),
      JSON.stringify(content.moderation),
      JSON.stringify(content.scheduling),
      JSON.stringify(content.collaborations),
      content.createdAt,
      content.updatedAt,
      content.publishedAt || null
    ).run();
  }

  private async persistSubscriber(subscriber: Subscriber): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO subscribers 
      (id, creator_id, user_id, tier_id, status, started_at, current_period_start, current_period_end, trial_ends_at, cancelled_at, pause_reason, payment_method_id, auto_renew, metadata, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      subscriber.id,
      subscriber.creatorId,
      subscriber.userId,
      subscriber.tierId,
      subscriber.status,
      subscriber.startedAt,
      subscriber.currentPeriodStart,
      subscriber.currentPeriodEnd,
      subscriber.trialEndsAt || null,
      subscriber.cancelledAt || null,
      subscriber.pauseReason || null,
      subscriber.paymentMethodId,
      subscriber.autoRenew ? 1 : 0,
      JSON.stringify(subscriber.metadata),
      subscriber.createdAt,
      subscriber.updatedAt
    ).run();
  }

  private async persistTransaction(transaction: Transaction): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO transactions 
      (id, creator_id, user_id, type, amount, currency, net_amount, platform_fee, creator_share, status, related_id, related_type, description, payment_processor, payment_processor_id, fees, tax, metadata, created_at, updated_at, completed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      transaction.id,
      transaction.creatorId,
      transaction.userId,
      transaction.type,
      transaction.amount,
      transaction.currency,
      transaction.netAmount,
      transaction.platformFee,
      transaction.creatorShare,
      transaction.status,
      transaction.relatedId || null,
      transaction.relatedType || null,
      transaction.description,
      transaction.paymentProcessor,
      transaction.paymentProcessorId || null,
      JSON.stringify(transaction.fees),
      JSON.stringify(transaction.tax),
      JSON.stringify(transaction.metadata),
      transaction.createdAt,
      transaction.updatedAt,
      transaction.completedAt || null
    ).run();
  }

  private async persistPayout(payout: Payout): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO payouts 
      (id, creator_id, amount, currency, method, status, period_start, period_end, transactions, fees, net_amount, tax_withheld, destination, failure_reason, processed_at, completed_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      payout.id,
      payout.creatorId,
      payout.amount,
      payout.currency,
      payout.method,
      payout.status,
      payout.periodStart,
      payout.periodEnd,
      JSON.stringify(payout.transactions),
      JSON.stringify(payout.fees),
      payout.netAmount,
      payout.taxWithheld,
      JSON.stringify(payout.destination),
      payout.failureReason || null,
      payout.processedAt || null,
      payout.completedAt || null,
      payout.createdAt,
      payout.updatedAt
    ).run();
  }

  private async persistAffiliateClick(click: AffiliateClick): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO affiliate_clicks 
      (id, affiliate_id, creator_id, content_id, tier_id, clicked_at, converted_at, conversion_type, conversion_value, commission, status, ip_hash, user_agent, referrer, utm_params)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      click.id,
      click.affiliateId,
      click.creatorId,
      click.contentId || null,
      click.tierId || null,
      click.clickedAt,
      click.convertedAt || null,
      click.conversionType || null,
      click.conversionValue || null,
      click.commission || null,
      click.status,
      click.ipHash,
      click.userAgent,
      click.referrer,
      JSON.stringify(click.utmParams)
    ).run();
  }

  private async persistBrandDeal(deal: BrandDeal): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO brand_deals 
      (id, creator_id, brand_id, title, description, status, type, deliverables, compensation, timeline, contract, performance, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      deal.id,
      deal.creatorId,
      deal.brandId,
      deal.title,
      deal.description,
      deal.status,
      deal.type,
      JSON.stringify(deal.deliverables),
      JSON.stringify(deal.compensation),
      JSON.stringify(deal.timeline),
      JSON.stringify(deal.contract),
      JSON.stringify(deal.performance),
      deal.createdAt,
      deal.updatedAt
    ).run();
  }

  private async persistMerchandise(product: MerchandiseProduct): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO merchandise_products 
      (id, creator_id, title, description, type, provider, provider_product_id, variants, designs, pricing, stats, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      product.id,
      product.creatorId,
      product.title,
      product.description,
      product.type,
      product.provider,
      product.providerProductId,
      JSON.stringify(product.variants),
      JSON.stringify(product.designs),
      JSON.stringify(product.pricing),
      JSON.stringify(product.stats),
      product.status,
      product.createdAt,
      product.updatedAt
    ).run();
  }

  private async persistMarketplaceListing(listing: MarketplaceListing): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO marketplace_listings 
      (id, creator_id, content_id, merchandise_id, type, title, description, price, currency, category, tags, status, featured, featured_until, inventory, sales_count, view_count, conversion_rate, seo, promotions, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      listing.id,
      listing.creatorId,
      listing.contentId || null,
      listing.merchandiseId || null,
      listing.type,
      listing.title,
      listing.description,
      listing.price,
      listing.currency,
      listing.category,
      JSON.stringify(listing.tags),
      listing.status,
      listing.featured ? 1 : 0,
      listing.featuredUntil || null,
      listing.inventory || null,
      listing.salesCount,
      listing.viewCount,
      listing.conversionRate,
      JSON.stringify(listing.seo),
      JSON.stringify(listing.promotions),
      listing.createdAt,
      listing.updatedAt
    ).run();
  }

  // ============================================================================
  // Database Schema
  // ============================================================================

  static get SCHEMA(): string {
    return `
-- Creator profiles
CREATE TABLE IF NOT EXISTS creator_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  handle TEXT NOT NULL UNIQUE,
  bio TEXT NOT NULL DEFAULT '',
  tagline TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  banner_url TEXT NOT NULL DEFAULT '',
  tier TEXT NOT NULL DEFAULT 'emerging', -- emerging, growing, established, top, celebrity
  verification_status TEXT NOT NULL DEFAULT 'unverified', -- unverified, pending, verified, rejected
  verification_badges TEXT NOT NULL DEFAULT '[]', -- JSON array
  categories TEXT NOT NULL DEFAULT '[]', -- JSON array
  expertise TEXT NOT NULL DEFAULT '[]', -- JSON array
  languages TEXT NOT NULL DEFAULT '[]', -- JSON array
  location TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT 'UTC',
  website TEXT,
  social_links TEXT NOT NULL DEFAULT '[]', -- JSON array
  stats TEXT NOT NULL DEFAULT '{}', -- JSON CreatorStats
  settings TEXT NOT NULL DEFAULT '{}', -- JSON CreatorSettings
  monetization TEXT NOT NULL DEFAULT '{}', -- JSON CreatorMonetization
  is_active INTEGER NOT NULL DEFAULT 1,
  joined_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_creators_user ON creator_profiles(user_id);
CREATE INDEX IF NOT EXISTS idx_creators_handle ON creator_profiles(handle);
CREATE INDEX IF NOT EXISTS idx_creators_tier ON creator_profiles(tier);
CREATE INDEX IF NOT EXISTS idx_creators_verification ON creator_profiles(verification_status);

-- Subscription tiers
CREATE TABLE IF NOT EXISTS subscription_tiers (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL, -- cents
  currency TEXT NOT NULL DEFAULT 'USD',
  billing_cycle TEXT NOT NULL DEFAULT 'monthly', -- monthly, quarterly, yearly
  benefits TEXT NOT NULL DEFAULT '[]', -- JSON array SubscriptionBenefit
  content_access TEXT NOT NULL DEFAULT '[]', -- JSON array ContentAccessRule
  max_subscribers INTEGER,
  current_subscribers INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active', -- active, paused, cancelled, expired
  trial_days INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tiers_creator ON subscription_tiers(creator_id, status);

-- Subscribers
CREATE TABLE IF NOT EXISTS subscribers (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  tier_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active', -- active, paused, cancelled, expired, trialing
  started_at TEXT NOT NULL,
  current_period_start TEXT NOT NULL,
  current_period_end TEXT NOT NULL,
  trial_ends_at TEXT,
  cancelled_at TEXT,
  pause_reason TEXT,
  payment_method_id TEXT NOT NULL,
  auto_renew INTEGER NOT NULL DEFAULT 1,
  metadata TEXT NOT NULL DEFAULT '{}', -- JSON
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_subscribers_creator ON subscribers(creator_id, status);
CREATE INDEX IF NOT EXISTS idx_subscribers_user ON subscribers(user_id, creator_id);
CREATE INDEX IF NOT EXISTS idx_subscribers_tier ON subscribers(tier_id, status);
CREATE INDEX IF NOT EXISTS idx_subscribers_period_end ON subscribers(current_period_end);

-- Digital content
CREATE TABLE IF NOT EXISTS digital_content (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL, -- guide, course, template, ebook, audio, video, livestream_recording, worksheet, checklist, calendar, script, custom
  status TEXT NOT NULL DEFAULT 'draft', -- draft, pending_review, approved, rejected, published, unpublished, archived
  tags TEXT NOT NULL DEFAULT '[]', -- JSON array
  category TEXT NOT NULL DEFAULT 'general',
  language TEXT NOT NULL DEFAULT 'en',
  price INTEGER NOT NULL DEFAULT 0, -- cents
  currency TEXT NOT NULL DEFAULT 'USD',
  files TEXT NOT NULL DEFAULT '[]', -- JSON array ContentFile
  preview TEXT NOT NULL DEFAULT '{}', -- JSON ContentPreview
  thumbnail_url TEXT NOT NULL DEFAULT '',
  license TEXT NOT NULL DEFAULT '{}', -- JSON ContentLicense
  seo TEXT NOT NULL DEFAULT '{}', -- JSON ContentSEO
  stats TEXT NOT NULL DEFAULT '{}', -- JSON ContentStats
  moderation TEXT NOT NULL DEFAULT '{}', -- JSON ContentModeration
  scheduling TEXT NOT NULL DEFAULT '{}', -- JSON ContentScheduling
  collaborations TEXT NOT NULL DEFAULT '[]', -- JSON array ContentCollaboration
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_content_creator ON digital_content(creator_id, status);
CREATE INDEX IF NOT EXISTS idx_content_type ON digital_content(type, status);
CREATE INDEX IF NOT EXISTS idx_content_category ON digital_content(category, status);
CREATE INDEX IF NOT EXISTS idx_content_published ON digital_content(published_at);

-- Transactions
CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL, -- purchase, subscription, tip, gift, affiliate_commission, brand_deal, ad_revenue, merchandise, refund, chargeback, platform_fee, payout
  amount INTEGER NOT NULL, -- cents
  currency TEXT NOT NULL DEFAULT 'USD',
  net_amount INTEGER NOT NULL, -- cents
  platform_fee INTEGER NOT NULL DEFAULT 0,
  creator_share INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending, completed, failed, refunded, chargeback, held
  related_id TEXT,
  related_type TEXT, -- content, subscription, tip, gift, affiliate, brand_deal, ad, merchandise
  description TEXT NOT NULL DEFAULT '',
  payment_processor TEXT NOT NULL DEFAULT 'stripe',
  payment_processor_id TEXT,
  fees TEXT NOT NULL DEFAULT '[]', -- JSON array TransactionFee
  tax TEXT NOT NULL DEFAULT '{}', -- JSON TransactionTax
  metadata TEXT NOT NULL DEFAULT '{}', -- JSON
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_transactions_creator ON transactions(creator_id, created_at);
CREATE INDEX IF NOT EXISTS idx_transactions_user ON transactions(user_id, creator_id);
CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions(type, status);
CREATE INDEX IF NOT EXISTS idx_transactions_related ON transactions(related_id, related_type);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions(status);

-- Payouts
CREATE TABLE IF NOT EXISTS payouts (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  amount INTEGER NOT NULL, -- cents
  currency TEXT NOT NULL DEFAULT 'USD',
  method TEXT NOT NULL, -- stripe_connect, paypal, bank_transfer, wise, crypto_usdc, crypto_usdt, check
  status TEXT NOT NULL DEFAULT 'pending', -- pending, processing, completed, failed, cancelled, on_hold
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  transactions TEXT NOT NULL DEFAULT '[]', -- JSON array
  fees TEXT NOT NULL DEFAULT '[]', -- JSON array PayoutFee
  net_amount INTEGER NOT NULL, -- cents
  tax_withheld INTEGER NOT NULL DEFAULT 0,
  destination TEXT NOT NULL DEFAULT '{}', -- JSON PayoutDestination
  failure_reason TEXT,
  processed_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payouts_creator ON payouts(creator_id, status);
CREATE INDEX IF NOT EXISTS idx_payouts_status ON payouts(status);
CREATE INDEX IF NOT EXISTS idx_payouts_period ON payouts(period_start, period_end);

-- Affiliate clicks
CREATE TABLE IF NOT EXISTS affiliate_clicks (
  id TEXT PRIMARY KEY,
  affiliate_id TEXT NOT NULL,
  creator_id TEXT NOT NULL,
  content_id TEXT,
  tier_id TEXT,
  clicked_at TEXT NOT NULL,
  converted_at TEXT,
  conversion_type TEXT, -- purchase, subscription, signup
  conversion_value INTEGER, -- cents
  commission INTEGER, -- cents
  status TEXT NOT NULL DEFAULT 'pending', -- pending, converted, expired, cancelled
  ip_hash TEXT NOT NULL,
  user_agent TEXT NOT NULL,
  referrer TEXT NOT NULL DEFAULT '',
  utm_params TEXT NOT NULL DEFAULT '{}', -- JSON
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_affiliate_affiliate ON affiliate_clicks(affiliate_id, status);
CREATE INDEX IF NOT EXISTS idx_affiliate_creator ON affiliate_clicks(creator_id, status);
CREATE INDEX IF NOT EXISTS idx_affiliate_clicked ON affiliate_clicks(clicked_at);

-- Brand deals
CREATE TABLE IF NOT EXISTS brand_deals (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  brand_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'negotiating', -- negotiating, contracted, in_progress, delivered, completed, cancelled, disputed
  type TEXT NOT NULL, -- sponsored_content, affiliate, ambassador, product_placement, event, custom
  deliverables TEXT NOT NULL DEFAULT '[]', -- JSON array BrandDeliverable
  compensation TEXT NOT NULL DEFAULT '{}', -- JSON BrandCompensation
  timeline TEXT NOT NULL DEFAULT '{}', -- JSON BrandTimeline
  contract TEXT NOT NULL DEFAULT '{}', -- JSON BrandContract
  performance TEXT NOT NULL DEFAULT '{}', -- JSON BrandPerformance
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_brand_creator ON brand_deals(creator_id, status);
CREATE INDEX IF NOT EXISTS idx_brand_brand ON brand_deals(brand_id, status);
CREATE INDEX IF NOT EXISTS idx_brand_status ON brand_deals(status);

-- Merchandise products
CREATE TABLE IF NOT EXISTS merchandise_products (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL, -- apparel, accessory, home, stationery, digital, custom
  provider TEXT NOT NULL, -- printful, printify, teelaunch, custom, local
  provider_product_id TEXT NOT NULL,
  variants TEXT NOT NULL DEFAULT '[]', -- JSON array MerchandiseVariant
  designs TEXT NOT NULL DEFAULT '[]', -- JSON array MerchandiseDesign
  pricing TEXT NOT NULL DEFAULT '{}', -- JSON MerchandisePricing
  stats TEXT NOT NULL DEFAULT '{}', -- JSON MerchandiseStats
  status TEXT NOT NULL DEFAULT 'draft', -- draft, active, paused, archived
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_merch_creator ON merchandise_products(creator_id, status);
CREATE INDEX IF NOT EXISTS idx_merch_status ON merchandise_products(status);

-- Marketplace listings
CREATE TABLE IF NOT EXISTS marketplace_listings (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  content_id TEXT,
  merchandise_id TEXT,
  type TEXT NOT NULL, -- content, merchandise, service, bundle
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL, -- cents
  currency TEXT NOT NULL DEFAULT 'USD',
  category TEXT NOT NULL DEFAULT 'general',
  tags TEXT NOT NULL DEFAULT '[]', -- JSON array
  status TEXT NOT NULL DEFAULT 'draft', -- draft, active, paused, sold_out, archived
  featured INTEGER NOT NULL DEFAULT 0,
  featured_until TEXT,
  inventory INTEGER,
  sales_count INTEGER NOT NULL DEFAULT 0,
  view_count INTEGER NOT NULL DEFAULT 0,
  conversion_rate REAL NOT NULL DEFAULT 0,
  seo TEXT NOT NULL DEFAULT '{}', -- JSON ContentSEO
  promotions TEXT NOT NULL DEFAULT '[]', -- JSON array MarketplacePromotion
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_marketplace_creator ON marketplace_listings(creator_id, status);
CREATE INDEX IF NOT EXISTS idx_marketplace_category ON marketplace_listings(category, status);
CREATE INDEX IF NOT EXISTS idx_marketplace_featured ON marketplace_listings(featured, status);
CREATE INDEX IF NOT EXISTS idx_marketplace_type ON marketplace_listings(type, status);
`;

// ============================================================================
// End of CreatorEconomyEngine class
// ============================================================================

  }
}

// ============================================================================
// Types for Marketplace Filters
// ============================================================================

export interface MarketplaceFilters {
  query?: string;
  category?: string;
  type?: "content" | "merchandise" | "service" | "bundle";
  minPrice?: number;
  maxPrice?: number;
  tags?: string[];
  creatorId?: string;
  sort?: "relevance" | "price_asc" | "price_desc" | "newest" | "popular" | "rating";
}

// ============================================================================
// Migration Helper
// ============================================================================

export async function runCreatorEconomyMigration(): Promise<void> {
  const db = getDB();
  const statements = CreatorEconomyEngine.SCHEMA.split(';').filter(s => s.trim());
  for (const stmt of statements) {
    if (stmt.trim()) {
      await db.prepare(stmt.trim()).run();
    }
  }
}

// ============================================================================
// Singleton Instance & Export
// ============================================================================

export const creatorEconomyEngine = new CreatorEconomyEngine();

// Convenience functions
export async function getOrCreateCreator(userId: string): Promise<CreatorProfile> {
  return creatorEconomyEngine.getOrCreateCreator(userId);
}

export async function updateCreatorProfile(userId: string, updates: Partial<CreatorProfile>): Promise<CreatorProfile | null> {
  return creatorEconomyEngine.updateCreatorProfile(userId, updates);
}

export async function createSubscriptionTier(userId: string, tier: Omit<SubscriptionTier, "id" | "currentSubscribers" | "status" | "createdAt" | "updatedAt">): Promise<SubscriptionTier> {
  return creatorEconomyEngine.createSubscriptionTier(userId, tier);
}

export async function subscribeToCreator(creatorId: string, userId: string, tierId: string, paymentMethodId: string): Promise<Subscriber> {
  return creatorEconomyEngine.subscribeUser(creatorId, userId, tierId, paymentMethodId);
}

export async function cancelSubscription(creatorId: string, userId: string): Promise<boolean> {
  return creatorEconomyEngine.cancelSubscription(creatorId, userId);
}

export async function createContent(creatorId: string, content: Omit<DigitalContent, "id" | "creatorId" | "status" | "stats" | "moderation" | "scheduling" | "collaborations" | "createdAt" | "updatedAt" | "publishedAt">): Promise<DigitalContent> {
  return creatorEconomyEngine.createContent(creatorId, content);
}

export async function publishContent(contentId: string): Promise<DigitalContent | null> {
  return creatorEconomyEngine.publishContent(contentId);
}

export async function purchaseContent(contentId: string, userId: string, paymentMethodId: string): Promise<Transaction> {
  return creatorEconomyEngine.purchaseContent(contentId, userId, paymentMethodId);
}

export async function tipCreator(creatorId: string, userId: string, amount: number, message?: string, anonymous?: boolean): Promise<Transaction> {
  return creatorEconomyEngine.tipCreator(creatorId, userId, amount, message, anonymous);
}

export async function searchMarketplace(filters: MarketplaceFilters, limit?: number, offset?: number): Promise<MarketplaceListing[]> {
  return creatorEconomyEngine.searchMarketplace(filters, limit, offset);
}

export async function getCreatorAnalytics(creatorId: string, period?: CreatorAnalytics["period"]): Promise<CreatorAnalytics> {
  return creatorEconomyEngine.getCreatorAnalytics(creatorId, period);
}

export async function requestPayout(creatorId: string, amount?: number): Promise<Payout> {
  return creatorEconomyEngine.requestPayout(creatorId, amount);
}

export async function trackAffiliateClick(affiliateId: string, creatorId: string, data: Omit<AffiliateClick, "id" | "affiliateId" | "creatorId" | "clickedAt" | "status">): Promise<AffiliateClick> {
  return creatorEconomyEngine.trackAffiliateClick(affiliateId, creatorId, data);
}

export async function createBrandDeal(creatorId: string, deal: Omit<BrandDeal, "id" | "creatorId" | "performance" | "createdAt" | "updatedAt">): Promise<BrandDeal> {
  return creatorEconomyEngine.createBrandDeal(creatorId, deal);
}

export async function createMerchandiseProduct(creatorId: string, product: Omit<MerchandiseProduct, "id" | "creatorId" | "stats" | "status" | "createdAt" | "updatedAt">): Promise<MerchandiseProduct> {
  return creatorEconomyEngine.createMerchandiseProduct(creatorId, product);
}