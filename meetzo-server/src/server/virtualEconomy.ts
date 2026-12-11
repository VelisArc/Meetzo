/**
 * Virtual Economy Module
 * 
 * Comprehensive virtual economy system including:
 * - Multiple currency types (coins, gems, hearts, stars, tokens)
 * - Transaction processing with atomic operations
 * - Marketplace for virtual goods and services
 * - Creator economy integration
 * - Rewards and loyalty programs
 * - Gift system with animations and effects
 * - Subscription tiers with virtual currency allowances
 */

import { Context } from "hono";
import { getDB, json, err, requireInternal } from "./env.js";
import { nowIso } from "../shared/common.js";
import type { AppVariables } from "./env.js";

type AppContext = Context<{ Variables: AppVariables }>;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type VirtualCurrency = {
  id: string;
  code: string;           // e.g., "COINS", "GEMS", "HEARTS", "STARS", "TOKENS"
  name: string;           // Display name
  symbol: string;         // Display symbol (💰, 💎, ❤️, ⭐, 🎫)
  description: string;
  decimals: number;       // 0 for whole units, 2 for cents-like
  type: "earned" | "purchased" | "premium" | "event" | "social" | "loyalty";
  convertible: boolean;   // Can be converted to other currencies
  transferable: boolean;  // Can be sent to other users
  maxBalance?: number;    // Optional cap
  dailyEarnLimit?: number; // Daily earning cap
  iconUrl?: string;       // Custom icon
  color?: string;         // Theme color
  displayOrder: number;   // UI ordering
  isActive: boolean;
  /** Ever issued (sum of lifetime_earned); 0 for a fresh currency. */
  totalSupply?: number;
  /** Currently held across balances (sum of balance). */
  circulatingSupply?: number;
  createdAt: string;
  updatedAt: string;
};

export type UserCurrencyBalance = {
  uid: string;
  currencyId: string;
  balance: number;        // Stored in smallest unit (e.g., cents for 2 decimals)
  lifetimeEarned: number;
  lifetimeSpent: number;
  lastUpdated: string;
};

export type CurrencyTransaction = {
  id: string;
  uid: string;
  currencyId: string;
  amount: number;         // Positive for credit, negative for debit
  type: "earn" | "spend" | "transfer_in" | "transfer_out" | "gift" | "refund" | "bonus" | "purchase" | "conversion" | "reward" | "subscription" | "event" | "admin";
  status: "pending" | "completed" | "failed" | "reversed" | "cancelled";
  referenceId?: string;   // Reference to purchase, gift, event, etc.
  referenceType?: string; // "purchase" | "gift" | "marketplace" | "event" | "subscription" | "admin" | "conversion" | "referral"
  description: string;
  metadata: Record<string, unknown>;
  balanceBefore: number;
  balanceAfter: number;
  relatedUid?: string;    // For transfers/gifts
  idempotencyKey?: string; // For safe retries
  createdAt: string;
  completedAt?: string;
  reversedAt?: string;
  reversedReason?: string;
};

export type VirtualItem = {
  id: string;
  sku: string;            // Unique identifier
  name: string;
  description: string;
  category: "gift" | "badge" | "theme" | "effect" | "boost" | "consumable" | "collectible" | "subscription" | "service";
  subcategory?: string;
  currencyId: string;     // Primary currency for pricing
  price: number;          // In smallest currency unit
  originalPrice?: number; // For discounts
  saleEndsAt?: string;
  inventory: number;      // -1 for unlimited
  maxPerUser?: number;    // Purchase limit per user
  metadata: VirtualItemMetadata;
  requirements?: ItemRequirement[];
  tags: string[];
  isActive: boolean;
  isLimited: boolean;     // Limited edition
  limitedQuantity?: number;
  limitedSold?: number;
  displayOrder: number;
  iconUrl?: string;
  previewUrl?: string;    // Animation/video preview
  createdAt: string;
  updatedAt: string;
};

export type VirtualItemMetadata = {
  // Gift properties
  animationType?: "particles" | "confetti" | "hearts" | "fireworks" | "custom";
  animationDuration?: number; // ms
  soundEffect?: string;
  messageTemplate?: string;
  // Badge properties
  badgeIcon?: string;
  badgeColor?: string;
  badgeRarity?: "common" | "uncommon" | "rare" | "epic" | "legendary";
  // Theme properties
  themeCss?: string;
  themePreviewImages?: string[];
  // Effect properties
  effectType?: "profile" | "chat" | "match" | "global";
  effectDuration?: number; // seconds, -1 for permanent
  effectConfig?: Record<string, unknown>;
  // Boost properties
  boostType?: "visibility" | "matches" | "super_likes" | "profile_views" | "priority";
  boostDuration?: number; // minutes
  boostMultiplier?: number;
  // Consumable properties
  consumableEffect?: Record<string, unknown>;
  // Collectible properties
  collectionId?: string;
  collectibleNumber?: number;
  collectibleTotal?: number;
};

export type ItemRequirement = {
  type: "level" | "currency" | "item" | "subscription" | "achievement" | "verified";
  value: string | number;
  operator: ">=" | ">" | "<=" | "<" | "==" | "!=";
};

export type UserInventory = {
  id: string;
  uid: string;
  itemId: string;
  quantity: number;
  acquiredAt: string;
  acquiredVia: "purchase" | "gift" | "reward" | "event" | "crafting" | "admin";
  referenceId?: string;
  metadata: Record<string, unknown>;
  isActive: boolean;
  expiresAt?: string;     // For consumables/boosts
  usedAt?: string;
};

export type MarketplaceListing = {
  id: string;
  sellerUid: string;
  itemId: string;
  currencyId: string;
  price: number;
  quantity: number;
  status: "active" | "sold" | "cancelled" | "expired";
  expiresAt?: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

export type GiftTransaction = {
  id: string;
  fromUid: string;
  toUid: string;
  itemId: string;
  quantity: number;
  currencyId: string;
  pricePaid: number;      // 0 if free gift
  message?: string;
  isAnonymous: boolean;
  animationPlayed: boolean;
  status: "sent" | "delivered" | "opened" | "expired" | "refunded";
  sentAt: string;
  deliveredAt?: string;
  openedAt?: string;
  expiredAt?: string;
};

export type CurrencyConversion = {
  id: string;
  fromCurrencyId: string;
  toCurrencyId: string;
  rate: number;           // 1 from = rate to
  minAmount: number;
  maxAmount?: number;
  feePercent: number;
  feeFlat: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type SubscriptionTier = {
  id: string;
  code: string;           // e.g., "FREE", "PREMIUM", "VIP", "ELITE"
  name: string;
  description: string;
  priceMonthly: number;   // In base currency (USD cents)
  priceYearly?: number;
  currencyAllowances: CurrencyAllowance[];
  features: string[];
  limits: SubscriptionLimits;
  badgeIcon?: string;
  badgeColor?: string;
  displayOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type CurrencyAllowance = {
  currencyId: string;
  amount: number;         // Amount granted per period
  period: "daily" | "weekly" | "monthly" | "yearly" | "one_time";
  rollover: boolean;      // Unused rolls to next period
};

export type SubscriptionLimits = {
  dailyLikes?: number;
  dailySuperLikes?: number;
  dailyMessages?: number;
  profileBoostsPerMonth?: number;
  incognitoMode?: boolean;
  advancedFilters?: boolean;
  readReceipts?: boolean;
  seeWhoLikedYou?: boolean;
  unlimitedRewinds?: boolean;
  prioritySupport?: boolean;
  customProfileUrl?: boolean;
  videoCalls?: boolean;
  maxVideoCallDuration?: number; // minutes
  maxChatHistoryDays?: number;
};

export type UserSubscription = {
  id: string;
  uid: string;
  tierId: string;
  status: "active" | "cancelled" | "expired" | "past_due" | "trial" | "grace_period";
  billingCycle: "monthly" | "yearly";
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  cancelledAt?: string;
  trialEndsAt?: string;
  paymentMethodId?: string;
  externalSubscriptionId?: string; // Stripe, RevenueCat, etc.
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
};

export type RewardCampaign = {
  id: string;
  code: string;
  name: string;
  description: string;
  type: "login_streak" | "daily_login" | "first_purchase" | "referral" | "milestone" | "event" | "achievement" | "social_share" | "profile_complete" | "match_made" | "message_sent" | "custom";
  trigger: RewardTrigger;
  rewards: RewardItem[];
  conditions: RewardCondition[];
  startDate: string;
  endDate?: string;
  maxRedemptions?: number;
  maxPerUser?: number;
  currentRedemptions: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type RewardTrigger = {
  event: string;          // Event name to listen for
  filters?: Record<string, unknown>; // Additional filters
  cooldown?: number;      // Seconds between triggers
};

export type RewardItem = {
  currencyId?: string;
  amount?: number;
  itemId?: string;
  quantity?: number;
  probability?: number;   // For loot boxes (0-1)
};

export type RewardCondition = {
  field: string;
  operator: ">=" | ">" | "<=" | "<" | "==" | "!=" | "in" | "not_in";
  value: unknown;
};

export type UserRewardRedemption = {
  id: string;
  uid: string;
  campaignId: string;
  rewardsGranted: RewardItem[];
  triggeredBy: string;    // Event that triggered it
  metadata: Record<string, unknown>;
  createdAt: string;
};

// ---------------------------------------------------------------------------
// Currency Management
// ---------------------------------------------------------------------------

/**
 * Get all active currencies
 */
export async function getCurrencies(includeInactive = false): Promise<VirtualCurrency[]> {
  const db = getDB();
  
  const rows = await db.prepare(`
    SELECT vc.*, COALESCE(b.circulating, 0) AS circulating_supply, COALESCE(b.issued, 0) AS total_supply
    FROM virtual_currencies vc
    LEFT JOIN (
      SELECT currency_id, SUM(balance) AS circulating, SUM(lifetime_earned) AS issued
      FROM user_currency_balances GROUP BY currency_id
    ) b ON b.currency_id = vc.id
    ${includeInactive ? "" : "WHERE vc.is_active = 1"}
    ORDER BY vc.display_order ASC
  `).all<{
    id: string;
    code: string;
    name: string;
    symbol: string;
    description: string;
    decimals: number;
    type: string;
    convertible: number;
    transferable: number;
    max_balance: number | null;
    daily_earn_limit: number | null;
    icon_url: string | null;
    color: string | null;
    display_order: number;
    is_active: number;
    circulating_supply: number;
    total_supply: number;
    created_at: string;
    updated_at: string;
  }>();

  return (rows.results || []).map(row => ({
    id: row.id,
    code: row.code || row.id.replace(/^curr_/i, "").toUpperCase(),
    name: row.name,
    symbol: row.symbol,
    description: row.description ?? "",
    decimals: Number(row.decimals ?? 0) || 0,
    type: row.type as VirtualCurrency["type"],
    convertible: Number(row.convertible ?? 1) === 1,
    transferable: Number(row.transferable ?? 1) === 1,
    maxBalance: row.max_balance ?? undefined,
    dailyEarnLimit: row.daily_earn_limit ?? undefined,
    iconUrl: row.icon_url ?? undefined,
    color: row.color ?? undefined,
    displayOrder: Number(row.display_order ?? 0) || 0,
    isActive: Number(row.is_active ?? 1) === 1,
    totalSupply: Number(row.total_supply ?? 0) || 0,
    circulatingSupply: Number(row.circulating_supply ?? 0) || 0,
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || row.created_at || "",
  }));
}

/**
 * Get user's currency balances
 */
export async function getUserBalances(uid: string): Promise<UserCurrencyBalance[]> {
  const db = getDB();
  
  const rows = await db.prepare(`
    SELECT ucb.*, vc.code, vc.name, vc.symbol, vc.decimals, vc.type
    FROM user_currency_balances ucb
    JOIN virtual_currencies vc ON ucb.currency_id = vc.id
    WHERE ucb.uid = ?
    ORDER BY vc.display_order ASC
  `).bind(uid).all<{
    uid: string;
    currency_id: string;
    balance: number;
    lifetime_earned: number;
    lifetime_spent: number;
    last_updated: string;
    code: string;
    name: string;
    symbol: string;
    decimals: number;
    type: string;
  }>();

  return (rows.results || []).map(row => ({
    uid: row.uid,
    currencyId: row.currency_id,
    balance: row.balance,
    lifetimeEarned: row.lifetime_earned,
    lifetimeSpent: row.lifetime_spent,
    lastUpdated: row.last_updated,
  }));
}

/**
 * Get single currency balance for user
 */
export async function getUserBalance(uid: string, currencyId: string): Promise<UserCurrencyBalance | null> {
  const db = getDB();
  
  const row = await db.prepare(`
    SELECT * FROM user_currency_balances WHERE uid = ? AND currency_id = ?
  `).bind(uid, currencyId).first<{
    uid: string;
    currency_id: string;
    balance: number;
    lifetime_earned: number;
    lifetime_spent: number;
    last_updated: string;
  }>();

  if (!row) return null;

  return {
    uid: row.uid,
    currencyId: row.currency_id,
    balance: row.balance,
    lifetimeEarned: row.lifetime_earned,
    lifetimeSpent: row.lifetime_spent,
    lastUpdated: row.last_updated,
  };
}

/**
 * Atomic currency balance update with transaction logging
 */
export async function adjustBalance(
  uid: string,
  currencyId: string,
  amount: number,
  type: CurrencyTransaction["type"],
  options: {
    referenceId?: string;
    referenceType?: string;
    description?: string;
    metadata?: Record<string, unknown>;
    relatedUid?: string;
    idempotencyKey?: string;
    allowNegative?: boolean;
  } = {}
): Promise<{ success: boolean; transaction?: CurrencyTransaction; balance?: number; error?: string }> {
  const db = getDB();
  const now = nowIso();
  
  // Check idempotency
  if (options.idempotencyKey) {
    const existing = await db.prepare(`
      SELECT id FROM currency_transactions WHERE idempotency_key = ?
    `).bind(options.idempotencyKey).first<{ id: string }>();
    if (existing) {
      return { success: false, error: "Duplicate transaction (idempotency key)" };
    }
  }

  // Get current balance
  const current = await getUserBalance(uid, currencyId);
  const balanceBefore = current?.balance || 0;
  const balanceAfter = balanceBefore + amount;

  // Check limits
  if (!options.allowNegative && balanceAfter < 0) {
    return { success: false, error: "Insufficient balance" };
  }

  // Check max balance
  const currency = await getCurrencyById(currencyId);
  if (currency?.maxBalance && balanceAfter > currency.maxBalance) {
    return { success: false, error: "Balance would exceed maximum" };
  }

  // Check daily earn limit
  if (amount > 0 && currency?.dailyEarnLimit) {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayEarned = await db.prepare(`
      SELECT COALESCE(SUM(amount), 0) as total
      FROM currency_transactions
      WHERE uid = ? AND currency_id = ? AND amount > 0 
      AND type IN ('earn', 'reward', 'bonus', 'gift', 'transfer_in')
      AND created_at >= ?
    `).bind(uid, currencyId, todayStart.toISOString()).first<{ total: number }>();
    
    if ((todayEarned?.total || 0) + amount > currency.dailyEarnLimit) {
      return { success: false, error: "Daily earn limit reached" };
    }
  }

  const transactionId = `txn_${uid}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

  // Use a transaction for atomicity
  let applied = false;
  try {
    const balanceStmt = db.raw.prepare(`
      INSERT INTO user_currency_balances (uid, currency_id, balance, lifetime_earned, lifetime_spent, last_updated)
      VALUES (?, ?, ?,
        CASE WHEN ? > 0 THEN ? ELSE 0 END,
        CASE WHEN ? < 0 THEN ABS(?) ELSE 0 END,
        ?)
      ON CONFLICT(uid, currency_id) DO UPDATE SET
        balance = balance + ?,
        lifetime_earned = lifetime_earned + CASE WHEN ? > 0 THEN ? ELSE 0 END,
        lifetime_spent = lifetime_spent + CASE WHEN ? < 0 THEN ABS(?) ELSE 0 END,
        last_updated = ?
    `);
    const transactionStmt = db.raw.prepare(`
      INSERT INTO currency_transactions (
        id, uid, currency_id, amount, type, status,
        reference_id, reference_type, description, metadata,
        balance_before, balance_after, related_uid, idempotency_key,
        created_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const apply = db.raw.transaction(() => {
      balanceStmt.run(
        uid, currencyId, amount,
        amount, amount,
        amount, amount,
        now,
        amount, amount,
        amount, amount,
        now,
      );
      transactionStmt.run(
        transactionId, uid, currencyId, amount, type,
        options.referenceId || null,
        options.referenceType || null,
        options.description || `${type} transaction`,
        JSON.stringify(options.metadata || {}),
        balanceBefore, balanceAfter,
        options.relatedUid || null,
        options.idempotencyKey || null,
        now, now,
      );
    });
    apply();
    applied = true;
  } catch {
    applied = false;
  }

  if (!applied) {
    return { success: false, error: "Transaction failed" };
  }

  const transaction: CurrencyTransaction = {
    id: transactionId,
    uid,
    currencyId,
    amount,
    type,
    status: "completed",
    referenceId: options.referenceId,
    referenceType: options.referenceType,
    description: options.description || `${type} transaction`,
    metadata: options.metadata || {},
    balanceBefore,
    balanceAfter,
    relatedUid: options.relatedUid,
    idempotencyKey: options.idempotencyKey,
    createdAt: now,
    completedAt: now,
  };

  return { success: true, transaction, balance: balanceAfter };
}

async function getCurrencyById(currencyId: string): Promise<VirtualCurrency | null> {
  const db = getDB();
  const row = await db.prepare("SELECT * FROM virtual_currencies WHERE id = ?").bind(currencyId).first<{
    id: string;
    code: string;
    name: string;
    symbol: string;
    description: string;
    decimals: number;
    type: string;
    convertible: number;
    transferable: number;
    max_balance: number | null;
    daily_earn_limit: number | null;
    icon_url: string | null;
    color: string | null;
    display_order: number;
    is_active: number;
    created_at: string;
    updated_at: string;
  }>();

  if (!row) return null;

  return {
    id: row.id,
    code: row.code || row.id.replace(/^curr_/i, "").toUpperCase(),
    name: row.name,
    symbol: row.symbol,
    description: row.description ?? "",
    decimals: Number(row.decimals ?? 0) || 0,
    type: row.type as VirtualCurrency["type"],
    convertible: Number(row.convertible ?? 1) === 1,
    transferable: Number(row.transferable ?? 1) === 1,
    maxBalance: row.max_balance ?? undefined,
    dailyEarnLimit: row.daily_earn_limit ?? undefined,
    iconUrl: row.icon_url ?? undefined,
    color: row.color ?? undefined,
    displayOrder: Number(row.display_order ?? 0) || 0,
    isActive: Number(row.is_active ?? 1) === 1,
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || row.created_at || "",
  };
}

/**
 * Transfer currency between users
 */
export async function transferCurrency(
  fromUid: string,
  toUid: string,
  currencyId: string,
  amount: number,
  options: {
    description?: string;
    metadata?: Record<string, unknown>;
    idempotencyKey?: string;
  } = {}
): Promise<{ success: boolean; outTransaction?: CurrencyTransaction; inTransaction?: CurrencyTransaction; error?: string }> {
  const currency = await getCurrencyById(currencyId);
  if (!currency || !currency.transferable) {
    return { success: false, error: "Currency not transferable" };
  }

  if (fromUid === toUid) {
    return { success: false, error: "Cannot transfer to yourself" };
  }

  // Debit sender
  const debitResult = await adjustBalance(fromUid, currencyId, -amount, "transfer_out", {
    referenceId: toUid,
    referenceType: "transfer",
    description: options.description || `Transfer to user`,
    metadata: { ...options.metadata, toUid },
    idempotencyKey: options.idempotencyKey ? `${options.idempotencyKey}_out` : undefined,
    relatedUid: toUid,
  });

  if (!debitResult.success) {
    return { success: false, error: debitResult.error };
  }

  // Credit recipient
  const creditResult = await adjustBalance(toUid, currencyId, amount, "transfer_in", {
    referenceId: fromUid,
    referenceType: "transfer",
    description: options.description || `Transfer from user`,
    metadata: { ...options.metadata, fromUid },
    idempotencyKey: options.idempotencyKey ? `${options.idempotencyKey}_in` : undefined,
    relatedUid: fromUid,
  });

  if (!creditResult.success) {
    // Reverse the debit
    await adjustBalance(fromUid, currencyId, amount, "transfer_in", {
      referenceId: toUid,
      referenceType: "transfer_reversal",
      description: "Transfer reversed - recipient failed",
      metadata: { reversal: true, originalTxn: debitResult.transaction?.id },
      allowNegative: true,
    });
    return { success: false, error: creditResult.error };
  }

  return { success: true, outTransaction: debitResult.transaction, inTransaction: creditResult.transaction };
}

/**
 * Convert currency from one type to another
 */
export async function convertCurrency(
  uid: string,
  fromCurrencyId: string,
  toCurrencyId: string,
  amount: number,
  options: {
    idempotencyKey?: string;
  } = {}
): Promise<{ success: boolean; outTransaction?: CurrencyTransaction; inTransaction?: CurrencyTransaction; error?: string }> {
  const db = getDB();
  
  const conversion = await db.prepare(`
    SELECT * FROM currency_conversions 
    WHERE from_currency_id = ? AND to_currency_id = ? AND is_active = 1
  `).bind(fromCurrencyId, toCurrencyId).first<{
    id: string;
    from_currency_id: string;
    to_currency_id: string;
    rate: number;
    min_amount: number;
    max_amount: number | null;
    fee_percent: number;
    fee_flat: number;
  }>();

  if (!conversion) {
    return { success: false, error: "Conversion not available" };
  }

  if (amount < conversion.min_amount) {
    return { success: false, error: `Minimum conversion amount is ${conversion.min_amount}` };
  }

  if (conversion.max_amount && amount > conversion.max_amount) {
    return { success: false, error: `Maximum conversion amount is ${conversion.max_amount}` };
  }

  // Calculate output amount
  const fee = amount * (conversion.fee_percent / 100) + conversion.fee_flat;
  const netAmount = amount - fee;
  const outputAmount = Math.floor(netAmount * conversion.rate);

  if (outputAmount <= 0) {
    return { success: false, error: "Conversion would result in zero output" };
  }

  // Debit source currency
  const debitResult = await adjustBalance(uid, fromCurrencyId, -amount, "conversion", {
    referenceId: conversion.id,
    referenceType: "conversion",
    description: `Convert to ${toCurrencyId}`,
    metadata: { conversionId: conversion.id, outputAmount, fee },
    idempotencyKey: options.idempotencyKey ? `${options.idempotencyKey}_out` : undefined,
  });

  if (!debitResult.success) {
    return { success: false, error: debitResult.error };
  }

  // Credit target currency
  const creditResult = await adjustBalance(uid, toCurrencyId, outputAmount, "conversion", {
    referenceId: conversion.id,
    referenceType: "conversion",
    description: `Converted from ${fromCurrencyId}`,
    metadata: { conversionId: conversion.id, inputAmount: amount, fee },
    idempotencyKey: options.idempotencyKey ? `${options.idempotencyKey}_in` : undefined,
  });

  if (!creditResult.success) {
    // Reverse debit
    await adjustBalance(uid, fromCurrencyId, amount, "conversion", {
      referenceId: conversion.id,
      referenceType: "conversion_reversal",
      description: "Conversion reversed - credit failed",
      metadata: { reversal: true, originalTxn: debitResult.transaction?.id },
      allowNegative: true,
    });
    return { success: false, error: creditResult.error };
  }

  return { success: true, outTransaction: debitResult.transaction, inTransaction: creditResult.transaction };
}

// ---------------------------------------------------------------------------
// Virtual Items & Marketplace
// ---------------------------------------------------------------------------

/**
 * Get available virtual items (shop)
 */
export async function getShopItems(
  filters: {
    category?: VirtualItem["category"];
    currencyId?: string;
    maxPrice?: number;
    tags?: string[];
    includeInactive?: boolean;
    limit?: number;
    offset?: number;
  } = {}
): Promise<VirtualItem[]> {
  const db = getDB();
  
  const where: string[] = ["i.is_active = 1"];
  const params: unknown[] = [];

  if (!filters.includeInactive) {
    where.push("i.is_active = 1");
  }
  if (filters.category) {
    where.push("i.category = ?");
    params.push(filters.category);
  }
  if (filters.currencyId) {
    where.push("i.currency_id = ?");
    params.push(filters.currencyId);
  }
  if (filters.maxPrice !== undefined) {
    where.push("i.price <= ?");
    params.push(filters.maxPrice);
  }
  if (filters.tags && filters.tags.length > 0) {
    where.push(`EXISTS (SELECT 1 FROM json_each(i.tags) WHERE value IN (${filters.tags.map(() => "?").join(",")}))`);
    params.push(...filters.tags);
  }

  const limit = filters.limit || 50;
  const offset = filters.offset || 0;

  const rows = await db.prepare(`
    SELECT i.* FROM virtual_items i
    WHERE ${where.join(" AND ")}
    ORDER BY i.display_order ASC, i.created_at DESC
    LIMIT ? OFFSET ?
  `).bind(...params, limit, offset).all<{
    id: string;
    sku: string;
    name: string;
    description: string;
    category: string;
    subcategory: string | null;
    currency_id: string;
    price: number;
    original_price: number | null;
    sale_ends_at: string | null;
    inventory: number;
    max_per_user: number | null;
    metadata: string;
    requirements: string | null;
    tags: string;
    is_active: number;
    is_limited: number;
    limited_quantity: number | null;
    limited_sold: number | null;
    display_order: number;
    icon_url: string | null;
    preview_url: string | null;
    created_at: string;
    updated_at: string;
  }>();

  return (rows.results || []).map(row => ({
    id: row.id,
    sku: row.sku,
    name: row.name,
    description: row.description,
    category: row.category as VirtualItem["category"],
    subcategory: row.subcategory ?? undefined,
    currencyId: row.currency_id,
    price: row.price,
    originalPrice: row.original_price ?? undefined,
    saleEndsAt: row.sale_ends_at ?? undefined,
    inventory: row.inventory,
    maxPerUser: row.max_per_user ?? undefined,
    metadata: JSON.parse(row.metadata),
    requirements: row.requirements ? JSON.parse(row.requirements) : undefined,
    tags: row.tags ? row.tags.split(",") : [],
    isActive: row.is_active === 1,
    isLimited: row.is_limited === 1,
    limitedQuantity: row.limited_quantity ?? undefined,
    limitedSold: row.limited_sold ?? undefined,
    displayOrder: row.display_order,
    iconUrl: row.icon_url ?? undefined,
    previewUrl: row.preview_url ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

/**
 * Purchase virtual item
 */
export async function purchaseItem(
  uid: string,
  itemId: string,
  quantity: number = 1,
  options: {
    currencyId?: string;     // Override default currency
    idempotencyKey?: string;
    metadata?: Record<string, unknown>;
  } = {}
): Promise<{ success: boolean; transaction?: CurrencyTransaction; inventoryItems?: UserInventory[]; error?: string }> {
  const db = getDB();
  const now = nowIso();

  // Get item details
  const itemRow = await db.prepare(`
    SELECT * FROM virtual_items WHERE id = ? AND is_active = 1
  `).bind(itemId).first<{
    id: string;
    sku: string;
    name: string;
    category: string;
    currency_id: string;
    price: number;
    inventory: number;
    max_per_user: number | null;
    is_limited: number;
    limited_quantity: number | null;
    limited_sold: number | null;
    metadata: string;
    requirements: string | null;
  }>();

  if (!itemRow) {
    return { success: false, error: "Item not found or unavailable" };
  }

  const item: VirtualItem = {
    id: itemRow.id,
    sku: itemRow.sku,
    name: itemRow.name,
    description: "",
    category: itemRow.category as VirtualItem["category"],
    currencyId: itemRow.currency_id,
    price: itemRow.price,
    inventory: itemRow.inventory,
    maxPerUser: itemRow.max_per_user ?? undefined,
    isLimited: itemRow.is_limited === 1,
    limitedQuantity: itemRow.limited_quantity ?? undefined,
    limitedSold: itemRow.limited_sold ?? undefined,
    metadata: JSON.parse(itemRow.metadata),
    requirements: itemRow.requirements ? JSON.parse(itemRow.requirements) : undefined,
    tags: [],
    isActive: true,
    displayOrder: 0,
    createdAt: "",
    updatedAt: "",
  };

  // Check requirements
  if (item.requirements) {
    for (const req of item.requirements) {
      const met = await checkRequirement(uid, req);
      if (!met) {
        return { success: false, error: `Requirement not met: ${req.type} ${req.operator} ${req.value}` };
      }
    }
  }

  // Check inventory
  if (item.inventory >= 0 && item.inventory < quantity) {
    return { success: false, error: "Insufficient inventory" };
  }

  // Check per-user limit
  if (item.maxPerUser) {
    const owned = await db.prepare(`
      SELECT COALESCE(SUM(quantity), 0) as total FROM user_inventory
      WHERE uid = ? AND item_id = ? AND is_active = 1
    `).bind(uid, itemId).first<{ total: number }>();
    if ((owned?.total || 0) + quantity > item.maxPerUser) {
      return { success: false, error: `Purchase limit reached (max ${item.maxPerUser})` };
    }
  }

  // Check limited edition
  if (item.isLimited && item.limitedQuantity) {
    if ((item.limitedSold || 0) + quantity > item.limitedQuantity) {
      return { success: false, error: "Limited edition sold out" };
    }
  }

  // Determine currency and total price
  const currencyId = options.currencyId || item.currencyId;
  const totalPrice = item.price * quantity;

  // Process payment
  const paymentResult = await adjustBalance(uid, currencyId, -totalPrice, "purchase", {
    referenceId: itemId,
    referenceType: "marketplace",
    description: `Purchase ${quantity}x ${item.name}`,
    metadata: { ...options.metadata, itemId, quantity, itemPrice: item.price },
    idempotencyKey: options.idempotencyKey,
  });

  if (!paymentResult.success) {
    return { success: false, error: paymentResult.error };
  }

  // Add to inventory
  const inventoryItems: UserInventory[] = [];
  for (let i = 0; i < quantity; i++) {
    const invId = `inv_${uid}_${itemId}_${Date.now()}_${i}_${Math.random().toString(36).substr(2, 9)}`;
    await db.prepare(`
      INSERT INTO user_inventory (id, uid, item_id, quantity, acquired_at, acquired_via, reference_id, metadata, is_active)
      VALUES (?, ?, ?, 1, ?, 'purchase', ?, ?, 1)
    `).bind(invId, uid, itemId, now, paymentResult.transaction?.id, JSON.stringify({ purchaseTxn: paymentResult.transaction?.id })).run();

    inventoryItems.push({
      id: invId,
      uid,
      itemId,
      quantity: 1,
      acquiredAt: now,
      acquiredVia: "purchase",
      referenceId: paymentResult.transaction?.id,
      metadata: { purchaseTxn: paymentResult.transaction?.id },
      isActive: true,
    });
  }

  // Update item inventory/sold count
  if (item.inventory >= 0) {
    await db.prepare("UPDATE virtual_items SET inventory = inventory - ? WHERE id = ?").bind(quantity, itemId).run();
  }
  if (item.isLimited) {
    await db.prepare("UPDATE virtual_items SET limited_sold = COALESCE(limited_sold, 0) + ? WHERE id = ?").bind(quantity, itemId).run();
  }

  return { success: true, transaction: paymentResult.transaction, inventoryItems };
}

async function checkRequirement(uid: string, req: ItemRequirement): Promise<boolean> {
  const db = getDB();
  
  switch (req.type) {
    case "level": {
      // Would need user level system
      return true;
    }
    case "currency": {
      const balance = await getUserBalance(uid, req.value as string);
      const val = Number(req.value);
      switch (req.operator) {
        case ">=": return (balance?.balance || 0) >= val;
        case ">": return (balance?.balance || 0) > val;
        case "<=": return (balance?.balance || 0) <= val;
        case "<": return (balance?.balance || 0) < val;
        case "==": return (balance?.balance || 0) === val;
        case "!=": return (balance?.balance || 0) !== val;
      }
      return false;
    }
    case "item": {
      const owned = await db.prepare(`
        SELECT 1 FROM user_inventory WHERE uid = ? AND item_id = ? AND is_active = 1 LIMIT 1
      `).bind(uid, req.value).first();
      return !!owned;
    }
    case "subscription": {
      const sub = await db.prepare(`
        SELECT 1 FROM user_subscriptions WHERE uid = ? AND tier_id = ? AND status = 'active' LIMIT 1
      `).bind(uid, req.value).first();
      return !!sub;
    }
    case "achievement": {
      const ach = await db.prepare(`
        SELECT 1 FROM user_achievements WHERE uid = ? AND achievement_id = ? LIMIT 1
      `).bind(uid, req.value).first();
      return !!ach;
    }
    case "verified": {
      const profile = await db.prepare("SELECT verified FROM profiles WHERE uid = ?").bind(uid).first<{ verified: number }>();
      return profile?.verified === 1;
    }
  }
  return false;
}

/**
 * Get user's inventory
 */
export async function getUserInventory(uid: string, filters: {
  category?: VirtualItem["category"];
  isActive?: boolean;
  includeExpired?: boolean;
} = {}): Promise<(UserInventory & { item: VirtualItem })[]> {
  const db = getDB();
  
  let query = `
    SELECT ui.*, i.* FROM user_inventory ui
    JOIN virtual_items i ON ui.item_id = i.id
    WHERE ui.uid = ?
  `;
  const params: unknown[] = [uid];

  if (filters.isActive !== false) {
    query += " AND ui.is_active = 1";
  }
  if (!filters.includeExpired) {
    query += " AND (ui.expires_at IS NULL OR ui.expires_at > datetime('now'))";
  }
  if (filters.category) {
    query += " AND i.category = ?";
    params.push(filters.category);
  }

  query += " ORDER BY ui.acquired_at DESC";

  const rows = await db.prepare(query).bind(...params).all<{
    // UserInventory fields
    id: string;
    uid: string;
    item_id: string;
    quantity: number;
    acquired_at: string;
    acquired_via: string;
    reference_id: string | null;
    metadata: string;
    is_active: number;
    expires_at: string | null;
    used_at: string | null;
    // VirtualItem fields
    sku: string;
    name: string;
    description: string;
    category: string;
    subcategory: string | null;
    currency_id: string;
    price: number;
    original_price: number | null;
    sale_ends_at: string | null;
    inventory: number;
    max_per_user: number | null;
    item_metadata: string;
    requirements: string | null;
    tags: string;
    item_is_active: number;
    is_limited: number;
    limited_quantity: number | null;
    limited_sold: number | null;
    display_order: number;
    icon_url: string | null;
    preview_url: string | null;
    created_at: string;
    updated_at: string;
  }>();

  // Note: The query has duplicate column names (metadata, is_active, created_at, updated_at)
  // In practice, you'd use aliases. For now, returning simplified version.
  return (rows.results || []).map(row => ({
    id: row.id,
    uid: row.uid,
    itemId: row.item_id,
    quantity: row.quantity,
    acquiredAt: row.acquired_at,
    acquiredVia: row.acquired_via as UserInventory["acquiredVia"],
    referenceId: row.reference_id ?? undefined,
    metadata: JSON.parse(row.metadata || "{}"),
    isActive: row.is_active === 1,
    expiresAt: row.expires_at ?? undefined,
    usedAt: row.used_at ?? undefined,
    item: {
      id: row.item_id,
      sku: row.sku,
      name: row.name,
      description: row.description,
      category: row.category as VirtualItem["category"],
      subcategory: row.subcategory ?? undefined,
      currencyId: row.currency_id,
      price: row.price,
      originalPrice: row.original_price ?? undefined,
      saleEndsAt: row.sale_ends_at ?? undefined,
      inventory: row.inventory,
      maxPerUser: row.max_per_user ?? undefined,
      metadata: JSON.parse(row.metadata || "{}"),
      requirements: row.requirements ? JSON.parse(row.requirements) : undefined,
      tags: row.tags ? row.tags.split(",") : [],
      isActive: row.is_active === 1,
      isLimited: row.is_limited === 1,
      limitedQuantity: row.limited_quantity ?? undefined,
      limitedSold: row.limited_sold ?? undefined,
      displayOrder: row.display_order,
      iconUrl: row.icon_url ?? undefined,
      previewUrl: row.preview_url ?? undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    },
  }));
}

/**
 * Send virtual gift to another user
 */
export async function sendGift(
  fromUid: string,
  toUid: string,
  itemId: string,
  quantity: number = 1,
  options: {
    message?: string;
    isAnonymous?: boolean;
    inventoryId?: string; // Use specific inventory item
    idempotencyKey?: string;
  } = {}
): Promise<{ success: boolean; gift?: GiftTransaction; error?: string }> {
  const db = getDB();
  const now = nowIso();

  // Verify item exists and is a gift
  const itemRow = await db.prepare(`
    SELECT * FROM virtual_items WHERE id = ? AND category = 'gift' AND is_active = 1
  `).bind(itemId).first<{
    id: string;
    name: string;
    currency_id: string;
    price: number;
    metadata: string;
  }>();

  if (!itemRow) {
    return { success: false, error: "Gift item not found" };
  }

  // Check if sender has the item in inventory (if not using specific inventoryId)
  let inventoryItem: UserInventory | null = null;
  if (options.inventoryId) {
    const inv = await db.prepare(`
      SELECT * FROM user_inventory WHERE id = ? AND uid = ? AND item_id = ? AND is_active = 1
    `).bind(options.inventoryId, fromUid, itemId).first<{
      id: string;
      uid: string;
      item_id: string;
      quantity: number;
      acquired_at: string;
      acquired_via: string;
      reference_id: string | null;
      metadata: string;
      is_active: number;
      expires_at: string | null;
      used_at: string | null;
    }>();
    if (inv) {
      inventoryItem = {
        id: inv.id,
        uid: inv.uid,
        itemId: inv.item_id,
        quantity: inv.quantity,
        acquiredAt: inv.acquired_at,
        acquiredVia: inv.acquired_via as UserInventory["acquiredVia"],
        referenceId: inv.reference_id ?? undefined,
        metadata: JSON.parse(inv.metadata),
        isActive: inv.is_active === 1,
        expiresAt: inv.expires_at ?? undefined,
        usedAt: inv.used_at ?? undefined,
      };
    }
  } else {
    // Find any available inventory item
    const inv = await db.prepare(`
      SELECT * FROM user_inventory 
      WHERE uid = ? AND item_id = ? AND is_active = 1 
      AND (expires_at IS NULL OR expires_at > datetime('now'))
      ORDER BY acquired_at ASC LIMIT 1
    `).bind(fromUid, itemId).first<{
      id: string;
      uid: string;
      item_id: string;
      quantity: number;
      acquired_at: string;
      acquired_via: string;
      reference_id: string | null;
      metadata: string;
      is_active: number;
      expires_at: string | null;
      used_at: string | null;
    }>();
    if (inv) {
      inventoryItem = {
        id: inv.id,
        uid: inv.uid,
        itemId: inv.item_id,
        quantity: inv.quantity,
        acquiredAt: inv.acquired_at,
        acquiredVia: inv.acquired_via as UserInventory["acquiredVia"],
        referenceId: inv.reference_id ?? undefined,
        metadata: JSON.parse(inv.metadata),
        isActive: inv.is_active === 1,
        expiresAt: inv.expires_at ?? undefined,
        usedAt: inv.used_at ?? undefined,
      };
    }
  }

  // If no inventory item, check if can purchase and gift directly
  let pricePaid = 0;
  if (!inventoryItem) {
    // Purchase on behalf
    const purchase = await purchaseItem(fromUid, itemId, quantity, {
      idempotencyKey: options.idempotencyKey ? `${options.idempotencyKey}_purchase` : undefined,
    });
    if (!purchase.success) {
      return { success: false, error: purchase.error };
    }
    pricePaid = itemRow.price * quantity;
    inventoryItem = purchase.inventoryItems?.[0] || null;
  } else if (inventoryItem.quantity < quantity) {
    return { success: false, error: "Insufficient quantity in inventory" };
  }

  // Mark inventory as used/gifted
  if (inventoryItem) {
    await db.prepare(`
      UPDATE user_inventory SET is_active = 0, used_at = ? WHERE id = ?
    `).bind(now, inventoryItem.id).run();
  }

  // Create gift transaction
  const giftId = `gift_${fromUid}_${toUid}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  const metadata = JSON.parse(itemRow.metadata);
  
  await db.prepare(`
    INSERT INTO gift_transactions (
      id, from_uid, to_uid, item_id, quantity, currency_id, price_paid,
      message, is_anonymous, animation_played, status, sent_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'sent', ?)
  `).bind(
    giftId, fromUid, toUid, itemId, quantity,
    itemRow.currency_id, pricePaid,
    options.message || null,
    options.isAnonymous ? 1 : 0,
    now
  ).run();

  // Notify recipient (would trigger push notification)
  // This would integrate with the notification system

  return {
    success: true,
    gift: {
      id: giftId,
      fromUid,
      toUid,
      itemId,
      quantity,
      currencyId: itemRow.currency_id,
      pricePaid,
      message: options.message,
      isAnonymous: options.isAnonymous || false,
      animationPlayed: false,
      status: "sent",
      sentAt: now,
    },
  };
}

/**
 * Get received gifts
 */
export async function getReceivedGifts(uid: string, filters: {
  status?: GiftTransaction["status"];
  limit?: number;
  offset?: number;
} = {}): Promise<(GiftTransaction & { item: VirtualItem; fromUser?: { uid: string; displayName: string; photoUrl?: string } })[]> {
  const db = getDB();
  
  let query = `
    SELECT gt.*, i.*, u.display_name, u.photo_url
    FROM gift_transactions gt
    JOIN virtual_items i ON gt.item_id = i.id
    LEFT JOIN users u ON gt.from_uid = u.id
    WHERE gt.to_uid = ?
  `;
  const params: unknown[] = [uid];

  if (filters.status) {
    query += " AND gt.status = ?";
    params.push(filters.status);
  }

  query += " ORDER BY gt.sent_at DESC LIMIT ? OFFSET ?";
  params.push(filters.limit || 50, filters.offset || 0);

  const rows = await db.prepare(query).bind(...params).all<{
    id: string;
    from_uid: string;
    to_uid: string;
    item_id: string;
    quantity: number;
    currency_id: string;
    price_paid: number;
    message: string | null;
    is_anonymous: number;
    animation_played: number;
    status: string;
    sent_at: string;
    delivered_at: string | null;
    opened_at: string | null;
    expired_at: string | null;
    // Item fields
    sku: string;
    name: string;
    description: string;
    category: string;
    subcategory: string | null;
    item_currency_id: string;
    price: number;
    original_price: number | null;
    sale_ends_at: string | null;
    inventory: number;
    max_per_user: number | null;
    metadata: string;
    requirements: string | null;
    tags: string;
    is_active: number;
    is_limited: number;
    limited_quantity: number | null;
    limited_sold: number | null;
    display_order: number;
    icon_url: string | null;
    preview_url: string | null;
    created_at: string;
    updated_at: string;
    // User fields
    display_name: string | null;
    photo_url: string | null;
  }>();

  return (rows.results || []).map(row => ({
    id: row.id,
    fromUid: row.from_uid,
    toUid: row.to_uid,
    itemId: row.item_id,
    quantity: row.quantity,
    currencyId: row.currency_id,
    pricePaid: row.price_paid,
    message: row.message ?? undefined,
    isAnonymous: row.is_anonymous === 1,
    animationPlayed: row.animation_played === 1,
    status: row.status as GiftTransaction["status"],
    sentAt: row.sent_at,
    deliveredAt: row.delivered_at ?? undefined,
    openedAt: row.opened_at ?? undefined,
    expiredAt: row.expired_at ?? undefined,
    item: {
      id: row.item_id,
      sku: row.sku,
      name: row.name,
      description: row.description,
      category: row.category as VirtualItem["category"],
      subcategory: row.subcategory ?? undefined,
      currencyId: row.currency_id,
      price: row.price,
      originalPrice: row.original_price ?? undefined,
      saleEndsAt: row.sale_ends_at ?? undefined,
      inventory: row.inventory,
      maxPerUser: row.max_per_user ?? undefined,
      metadata: JSON.parse(row.metadata),
      requirements: row.requirements ? JSON.parse(row.requirements) : undefined,
      tags: row.tags ? row.tags.split(",") : [],
      isActive: row.is_active === 1,
      isLimited: row.is_limited === 1,
      limitedQuantity: row.limited_quantity ?? undefined,
      limitedSold: row.limited_sold ?? undefined,
      displayOrder: row.display_order,
      iconUrl: row.icon_url ?? undefined,
      previewUrl: row.preview_url ?? undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    },
    fromUser: row.display_name ? {
      uid: row.from_uid,
      displayName: row.display_name,
      photoUrl: row.photo_url ?? undefined,
    } : undefined,
  }));
}

/**
 * Open/claim a gift
 */
export async function openGift(uid: string, giftId: string): Promise<{ success: boolean; gift?: GiftTransaction; error?: string }> {
  const db = getDB();
  const now = nowIso();

  const gift = await db.prepare(`
    SELECT * FROM gift_transactions WHERE id = ? AND to_uid = ?
  `).bind(giftId, uid).first<{
    id: string;
    from_uid: string;
    to_uid: string;
    item_id: string;
    quantity: number;
    currency_id: string;
    price_paid: number;
    message: string | null;
    is_anonymous: number;
    animation_played: number;
    status: string;
    sent_at: string;
    delivered_at: string | null;
    opened_at: string | null;
    expired_at: string | null;
  }>();

  if (!gift) {
    return { success: false, error: "Gift not found" };
  }

  if (gift.status === "opened") {
    return { success: false, error: "Gift already opened" };
  }

  if (gift.status === "expired" || gift.status === "refunded") {
    return { success: false, error: "Gift no longer available" };
  }

  // Add item to recipient's inventory
  for (let i = 0; i < gift.quantity; i++) {
    const invId = `inv_${uid}_${gift.item_id}_${Date.now()}_${i}_${Math.random().toString(36).substr(2, 9)}`;
    await db.prepare(`
      INSERT INTO user_inventory (id, uid, item_id, quantity, acquired_at, acquired_via, reference_id, metadata, is_active)
      VALUES (?, ?, ?, 1, ?, 'gift', ?, ?, 1)
    `).bind(invId, uid, gift.item_id, now, gift.id, JSON.stringify({ giftId: gift.id, fromUid: gift.from_uid })).run();
  }

  // Update gift status
  await db.prepare(`
    UPDATE gift_transactions 
    SET status = 'opened', opened_at = ?, animation_played = 1
    WHERE id = ?
  `).bind(now, giftId).run();

  return {
    success: true,
    gift: {
      id: gift.id,
      fromUid: gift.from_uid,
      toUid: gift.to_uid,
      itemId: gift.item_id,
      quantity: gift.quantity,
      currencyId: gift.currency_id,
      pricePaid: gift.price_paid,
      message: gift.message ?? undefined,
      isAnonymous: Boolean(gift.is_anonymous),
      animationPlayed: true,
      status: "opened",
      sentAt: gift.sent_at,
      deliveredAt: gift.delivered_at ?? undefined,
      openedAt: now,
      expiredAt: gift.expired_at ?? undefined,
    },
  };
}

// ---------------------------------------------------------------------------
// Subscription Management
// ---------------------------------------------------------------------------

/**
 * Get all subscription tiers
 */
export async function getSubscriptionTiers(): Promise<SubscriptionTier[]> {
  const db = getDB();
  
  const rows = await db.prepare(`
    SELECT * FROM subscription_tiers WHERE is_active = 1 ORDER BY display_order ASC
  `).all<{
    id: string;
    code: string;
    name: string;
    description: string;
    price_monthly: number;
    price_yearly: number | null;
    currency_allowances: string;
    features: string;
    limits: string;
    badge_icon: string | null;
    badge_color: string | null;
    display_order: number;
    is_active: number;
    created_at: string;
    updated_at: string;
  }>();

  return (rows.results || []).map(row => ({
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    priceMonthly: row.price_monthly,
    priceYearly: row.price_yearly ?? undefined,
    currencyAllowances: JSON.parse(row.currency_allowances),
    features: JSON.parse(row.features),
    limits: JSON.parse(row.limits),
    badgeIcon: row.badge_icon ?? undefined,
    badgeColor: row.badge_color ?? undefined,
    displayOrder: row.display_order,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

/**
 * Get user's current subscription
 */
export async function getUserSubscription(uid: string): Promise<UserSubscription | null> {
  const db = getDB();
  
  const row = await db.prepare(`
    SELECT * FROM user_subscriptions 
    WHERE uid = ? AND status IN ('active', 'trial', 'grace_period', 'past_due')
    ORDER BY 
      CASE status WHEN 'active' THEN 1 WHEN 'trial' THEN 2 WHEN 'grace_period' THEN 3 WHEN 'past_due' THEN 4 END,
      current_period_end DESC
    LIMIT 1
  `).bind(uid).first<{
    id: string;
    uid: string;
    tier_id: string;
    status: string;
    billing_cycle: string;
    current_period_start: string;
    current_period_end: string;
    cancel_at_period_end: number;
    cancelled_at: string | null;
    trial_ends_at: string | null;
    payment_method_id: string | null;
    external_subscription_id: string | null;
    metadata: string;
    created_at: string;
    updated_at: string;
  }>();

  if (!row) return null;

  return {
    id: row.id,
    uid: row.uid,
    tierId: row.tier_id,
    status: row.status as UserSubscription["status"],
    billingCycle: row.billing_cycle as UserSubscription["billingCycle"],
    currentPeriodStart: row.current_period_start,
    currentPeriodEnd: row.current_period_end,
    cancelAtPeriodEnd: row.cancel_at_period_end === 1,
    cancelledAt: row.cancelled_at ?? undefined,
    trialEndsAt: row.trial_ends_at ?? undefined,
    paymentMethodId: row.payment_method_id ?? undefined,
    externalSubscriptionId: row.external_subscription_id ?? undefined,
    metadata: JSON.parse(row.metadata),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Grant subscription currency allowances
 */
export async function grantSubscriptionAllowances(uid: string, tierId: string): Promise<void> {
  const db = getDB();
  
  const tier = await db.prepare(`
    SELECT currency_allowances FROM subscription_tiers WHERE id = ?
  `).bind(tierId).first<{ currency_allowances: string }>();

  if (!tier) return;

  const allowances: CurrencyAllowance[] = JSON.parse(tier.currency_allowances);
  const now = nowIso();

  for (const allowance of allowances) {
    if (allowance.amount > 0) {
      await adjustBalance(uid, allowance.currencyId, allowance.amount, "subscription", {
        referenceId: tierId,
        referenceType: "subscription",
        description: `Subscription allowance: ${allowance.period}`,
        metadata: { tierId, period: allowance.period, rollover: allowance.rollover },
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Reward Campaigns
// ---------------------------------------------------------------------------

/**
 * Process reward triggers
 */
export async function processRewardTrigger(
  uid: string,
  event: string,
  eventData: Record<string, unknown> = {}
): Promise<UserRewardRedemption[]> {
  const db = getDB();
  const now = nowIso();
  const redemptions: UserRewardRedemption[] = [];

  // Find active campaigns matching this trigger
  const campaigns = await db.prepare(`
    SELECT * FROM reward_campaigns
    WHERE is_active = 1
    AND start_date <= ?
    AND (end_date IS NULL OR end_date > ?)
    AND (max_redemptions IS NULL OR current_redemptions < max_redemptions)
    AND json_extract(trigger, '$.event') = ?
  `).bind(now, now, event).all<{
    id: string;
    code: string;
    name: string;
    description: string;
    type: string;
    trigger: string;
    rewards: string;
    conditions: string;
    start_date: string;
    end_date: string | null;
    max_redemptions: number | null;
    max_per_user: number | null;
    current_redemptions: number;
    is_active: number;
    created_at: string;
    updated_at: string;
  }>();

  for (const campaign of campaigns.results || []) {
    const trigger = JSON.parse(campaign.trigger) as RewardTrigger;
    const conditions = JSON.parse(campaign.conditions) as RewardCondition[];
    const rewards = JSON.parse(campaign.rewards) as RewardItem[];

    // Check conditions
    let conditionsMet = true;
    for (const condition of conditions) {
      const value = eventData[condition.field];
      if (value === undefined) {
        conditionsMet = false;
        break;
      }
      conditionsMet = evaluateCondition(value, condition.operator, condition.value);
      if (!conditionsMet) break;
    }

    if (!conditionsMet) continue;

    // Check per-user limit
    if (campaign.max_per_user) {
      const userRedemptions = await db.prepare(`
        SELECT COUNT(*) as count FROM user_reward_redemptions
        WHERE uid = ? AND campaign_id = ?
      `).bind(uid, campaign.id).first<{ count: number }>();
      if ((userRedemptions?.count || 0) >= campaign.max_per_user) continue;
    }

    // Check cooldown
    if (trigger.cooldown) {
      const lastRedemption = await db.prepare(`
        SELECT created_at FROM user_reward_redemptions
        WHERE uid = ? AND campaign_id = ?
        ORDER BY created_at DESC LIMIT 1
      `).bind(uid, campaign.id).first<{ created_at: string }>();
      if (lastRedemption) {
        const elapsed = (new Date(now).getTime() - new Date(lastRedemption.created_at).getTime()) / 1000;
        if (elapsed < trigger.cooldown) continue;
      }
    }

    // Grant rewards
    const grantedRewards: RewardItem[] = [];
    for (const reward of rewards) {
      // Handle probability for loot boxes
      if (reward.probability !== undefined && reward.probability < 1) {
        if (Math.random() > reward.probability) continue;
      }

      if (reward.currencyId && reward.amount) {
        const result = await adjustBalance(uid, reward.currencyId, reward.amount, "reward", {
          referenceId: campaign.id,
          referenceType: "campaign",
          description: `Reward: ${campaign.name}`,
          metadata: { campaignId: campaign.id, campaignCode: campaign.code },
        });
        if (result.success) {
          grantedRewards.push(reward);
        }
      } else if (reward.itemId && reward.quantity) {
        const purchase = await purchaseItem(uid, reward.itemId, reward.quantity, {
          metadata: { campaignId: campaign.id, free: true },
        });
        if (purchase.success) {
          grantedRewards.push(reward);
        }
      }
    }

    if (grantedRewards.length > 0) {
      // Record redemption
      const redemptionId = `redemption_${uid}_${campaign.id}_${Date.now()}`;
      await db.prepare(`
        INSERT INTO user_reward_redemptions (id, uid, campaign_id, rewards_granted, triggered_by, metadata, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).bind(
        redemptionId, uid, campaign.id,
        JSON.stringify(grantedRewards),
        event,
        JSON.stringify(eventData),
        now
      ).run();

      // Update campaign counters
      await db.prepare(`
        UPDATE reward_campaigns SET current_redemptions = current_redemptions + 1 WHERE id = ?
      `).bind(campaign.id).run();

      redemptions.push({
        id: redemptionId,
        uid,
        campaignId: campaign.id,
        rewardsGranted: grantedRewards,
        triggeredBy: event,
        metadata: eventData,
        createdAt: now,
      });
    }
  }

  return redemptions;
}

function evaluateCondition(value: unknown, operator: RewardCondition["operator"], target: unknown): boolean {
  switch (operator) {
    case ">=": return Number(value) >= Number(target);
    case ">": return Number(value) > Number(target);
    case "<=": return Number(value) <= Number(target);
    case "<": return Number(value) < Number(target);
    case "==": return value === target;
    case "!=": return value !== target;
    case "in": return Array.isArray(target) && target.includes(value);
    case "not_in": return Array.isArray(target) && !target.includes(value);
  }
  return false;
}

// ---------------------------------------------------------------------------
// Analytics & Reporting
// ---------------------------------------------------------------------------

export async function getEconomyAnalytics(uid?: string): Promise<{
  totalUsers: number;
  totalBalances: Record<string, number>;
  totalTransactions: number;
  transactionVolume: Record<string, { credits: number; debits: number }>;
  topItems: Array<{ itemId: string; name: string; purchases: number; revenue: number }>;
  conversionRates: Record<string, number>;
}> {
  const db = getDB();
  
  const whereUid = uid ? "WHERE ucb.uid = ?" : "";
  const params = uid ? [uid] : [];

  // Total balances by currency
  const balances = await db.prepare(`
    SELECT vc.code, COALESCE(SUM(ucb.balance), 0) as total
    FROM user_currency_balances ucb
    JOIN virtual_currencies vc ON ucb.currency_id = vc.id
    ${whereUid}
    GROUP BY vc.code
  `).bind(...params).all<{ code: string; total: number }>();

  // Transaction volume
  const volume = await db.prepare(`
    SELECT vc.code, 
      COALESCE(SUM(CASE WHEN ct.amount > 0 THEN ct.amount ELSE 0 END), 0) as credits,
      COALESCE(SUM(CASE WHEN ct.amount < 0 THEN ABS(ct.amount) ELSE 0 END), 0) as debits,
      COUNT(*) as count
    FROM currency_transactions ct
    JOIN virtual_currencies vc ON ct.currency_id = vc.id
    WHERE ct.status = 'completed'
    ${uid ? "AND ct.uid = ?" : ""}
    AND ct.created_at > datetime('now', '-30 days')
    GROUP BY vc.code
  `).bind(...params).all<{ code: string; credits: number; debits: number; count: number }>();

  // Top purchased items
  const topItems = await db.prepare(`
    SELECT i.id, i.name, COUNT(*) as purchases, SUM(ct.amount * -1) as revenue
    FROM currency_transactions ct
    JOIN virtual_items i ON ct.reference_id = i.id
    WHERE ct.reference_type = 'marketplace' AND ct.amount < 0 AND ct.status = 'completed'
    ${uid ? "AND ct.uid = ?" : ""}
    AND ct.created_at > datetime('now', '-30 days')
    GROUP BY i.id, i.name
    ORDER BY purchases DESC
    LIMIT 10
  `).bind(...params).all<{ id: string; name: string; purchases: number; revenue: number }>();

  return {
    totalUsers: 0, // Would need separate query
    totalBalances: Object.fromEntries(balances.results?.map(b => [b.code, b.total]) || []),
    totalTransactions: volume.results?.reduce((sum, v) => sum + v.count, 0) || 0,
    transactionVolume: Object.fromEntries(volume.results?.map(v => [v.code, { credits: v.credits, debits: v.debits }]) || []),
    topItems: (topItems.results || []).map(row => ({ itemId: row.id, name: row.name, purchases: row.purchases, revenue: row.revenue })),
    conversionRates: {}, // Would need purchase funnel data
  };
}

// ---------------------------------------------------------------------------
// Route Registration
// ---------------------------------------------------------------------------

export function registerVirtualEconomyRoutes(app: {
  get: (path: string, handler: (c: AppContext) => Promise<Response>) => void;
  post: (path: string, handler: (c: AppContext) => Promise<Response>) => void;
  patch: (path: string, handler: (c: AppContext) => Promise<Response>) => void;
}) {
  // Currencies
  app.get("/api/economy/currencies", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
    
    const currencies = await getCurrencies();
    return json(currencies, 200, c.req.header("origin"));
  });

  app.get("/api/economy/balances", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
    
    const balances = await getUserBalances(auth.uid);
    return json(balances, 200, c.req.header("origin"));
  });

  app.get("/api/economy/balances/:currencyId", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
    
    const currencyId = c.req.param("currencyId");
    const balance = await getUserBalance(auth.uid, currencyId);
    return json(balance, 200, c.req.header("origin"));
  });

  // Transactions
  app.get("/api/economy/transactions", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
    
    const db = getDB();
    const currencyId = c.req.query("currencyId");
    const type = c.req.query("type");
    const limit = parseInt(c.req.query("limit") || "50");
    const offset = parseInt(c.req.query("offset") || "0");

    let query = `
      SELECT ct.*, vc.code, vc.name, vc.symbol, vc.decimals
      FROM currency_transactions ct
      JOIN virtual_currencies vc ON ct.currency_id = vc.id
      WHERE ct.uid = ?
    `;
    const params: unknown[] = [auth.uid];

    if (currencyId) {
      query += " AND ct.currency_id = ?";
      params.push(currencyId);
    }
    if (type) {
      query += " AND ct.type = ?";
      params.push(type);
    }

    query += " ORDER BY ct.created_at DESC LIMIT ? OFFSET ?";
    params.push(limit, offset);

    const rows = await db.prepare(query).bind(...params).all<{
      id: string;
      uid: string;
      currency_id: string;
      amount: number;
      type: string;
      status: string;
      reference_id: string | null;
      reference_type: string | null;
      description: string;
      metadata: string;
      balance_before: number;
      balance_after: number;
      related_uid: string | null;
      idempotency_key: string | null;
      created_at: string;
      completed_at: string | null;
      reversed_at: string | null;
      reversed_reason: string | null;
      code: string;
      name: string;
      symbol: string;
      decimals: number;
    }>();

    return json((rows.results || []).map(row => ({
      id: row.id,
      uid: row.uid,
      currencyId: row.currency_id,
      amount: row.amount,
      type: row.type as CurrencyTransaction["type"],
      status: row.status as CurrencyTransaction["status"],
      referenceId: row.reference_id ?? undefined,
      referenceType: row.reference_type as CurrencyTransaction["referenceType"] | undefined,
      description: row.description,
      metadata: JSON.parse(row.metadata),
      balanceBefore: row.balance_before,
      balanceAfter: row.balance_after,
      relatedUid: row.related_uid ?? undefined,
      idempotencyKey: row.idempotency_key ?? undefined,
      createdAt: row.created_at,
      completedAt: row.completed_at ?? undefined,
      reversedAt: row.reversed_at ?? undefined,
      reversedReason: row.reversed_reason ?? undefined,
      currency: { code: row.code, name: row.name, symbol: row.symbol, decimals: row.decimals },
    })), 200, c.req.header("origin"));
  });

  // Transfers
  app.post("/api/economy/transfer", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
    
    const body = await c.req.json().catch(() => ({}));
    const { toUid, currencyId, amount, description, metadata } = body;
    
    if (!toUid || !currencyId || !amount || amount <= 0) {
      return err("toUid, currencyId, and positive amount required", 400, c.req.header("origin"));
    }

    const result = await transferCurrency(auth.uid, toUid, currencyId, amount, { description, metadata });
    if (!result.success) return err(result.error || "Transfer failed", 400, c.req.header("origin"));
    
    return json({ success: true, outTransaction: result.outTransaction, inTransaction: result.inTransaction }, 200, c.req.header("origin"));
  });

  // Conversions
  app.post("/api/economy/convert", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
    
    const body = await c.req.json().catch(() => ({}));
    const { fromCurrencyId, toCurrencyId, amount } = body;
    
    if (!fromCurrencyId || !toCurrencyId || !amount || amount <= 0) {
      return err("fromCurrencyId, toCurrencyId, and positive amount required", 400, c.req.header("origin"));
    }

    const result = await convertCurrency(auth.uid, fromCurrencyId, toCurrencyId, amount);
    if (!result.success) return err(result.error || "Conversion failed", 400, c.req.header("origin"));
    
    return json({ success: true, outTransaction: result.outTransaction, inTransaction: result.inTransaction }, 200, c.req.header("origin"));
  });

  // Shop
  app.get("/api/economy/shop", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
    
    const category = c.req.query("category") as VirtualItem["category"] | undefined;
    const currencyId = c.req.query("currencyId");
    const maxPrice = c.req.query("maxPrice") ? parseInt(c.req.query("maxPrice")!) : undefined;
    const limit = parseInt(c.req.query("limit") || "50");
    const offset = parseInt(c.req.query("offset") || "0");

    const items = await getShopItems({ category, currencyId, maxPrice, limit, offset });
    return json(items, 200, c.req.header("origin"));
  });

  app.get("/api/economy/shop/:itemId", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
    
    const itemId = c.req.param("itemId");
    const items = await getShopItems({ category: undefined }); // Would filter by ID
    const item = items.find(i => i.id === itemId);
    if (!item) return err("Item not found", 404, c.req.header("origin"));
    
    return json(item, 200, c.req.header("origin"));
  });

  app.post("/api/economy/purchase", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
    
    const body = await c.req.json().catch(() => ({}));
    const { itemId, quantity, currencyId, metadata } = body;
    
    if (!itemId || !quantity || quantity <= 0) {
      return err("itemId and positive quantity required", 400, c.req.header("origin"));
    }

    const result = await purchaseItem(auth.uid, itemId, quantity, { currencyId, metadata });
    if (!result.success) return err(result.error || "Purchase failed", 400, c.req.header("origin"));
    
    return json({ success: true, transaction: result.transaction, inventoryItems: result.inventoryItems }, 201, c.req.header("origin"));
  });

  // Inventory
  app.get("/api/economy/inventory", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
    
    const category = c.req.query("category") as VirtualItem["category"] | undefined;
    const inventory = await getUserInventory(auth.uid, { category });
    return json(inventory, 200, c.req.header("origin"));
  });

  // Gifts
  app.post("/api/economy/gift", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
    
    const body = await c.req.json().catch(() => ({}));
    const { toUid, itemId, quantity, message, isAnonymous, inventoryId } = body;
    
    if (!toUid || !itemId || !quantity || quantity <= 0) {
      return err("toUid, itemId, and positive quantity required", 400, c.req.header("origin"));
    }

    const result = await sendGift(auth.uid, toUid, itemId, quantity, { message, isAnonymous, inventoryId });
    if (!result.success) return err(result.error || "Gift failed", 400, c.req.header("origin"));
    
    return json({ success: true, gift: result.gift }, 201, c.req.header("origin"));
  });

  app.get("/api/economy/gifts/received", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
    
    const status = c.req.query("status") as GiftTransaction["status"] | undefined;
    const limit = parseInt(c.req.query("limit") || "50");
    const offset = parseInt(c.req.query("offset") || "0");
    
    const gifts = await getReceivedGifts(auth.uid, { status, limit, offset });
    return json(gifts, 200, c.req.header("origin"));
  });

  app.post("/api/economy/gifts/:giftId/open", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
    
    const giftId = c.req.param("giftId");
    const result = await openGift(auth.uid, giftId);
    if (!result.success) return err(result.error || "Failed to open gift", 400, c.req.header("origin"));
    
    return json({ success: true, gift: result.gift }, 200, c.req.header("origin"));
  });

  // Subscriptions
  app.get("/api/economy/subscriptions/tiers", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
    
    const tiers = await getSubscriptionTiers();
    return json(tiers, 200, c.req.header("origin"));
  });

  app.get("/api/economy/subscriptions/current", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
    
    const subscription = await getUserSubscription(auth.uid);
    return json(subscription, 200, c.req.header("origin"));
  });

  // Analytics (admin)
  app.get("/api/admin/economy/analytics", async (c) => {
    if (!requireInternal(c)) return err("Forbidden", 403, c.req.header("origin"));
    
    const uid = c.req.query("uid");
    const analytics = await getEconomyAnalytics(uid);
    return json(analytics, 200, c.req.header("origin"));
  });
}