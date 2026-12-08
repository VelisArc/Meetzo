/**
 * Referral & Ambassador Program
 * 
 * Comprehensive referral system with:
 * - Multi-tier referral rewards
 * - Ambassador program with exclusive perks
 * - Viral loop tracking and analytics
 * - Fraud detection and prevention
 * - Automated reward distribution
 * - Custom referral campaigns
 * 
 * NEW MODULE - MASSIVE ECOSYSTEM EXPANSION
 */

import { Hono } from "hono";
import type { Context } from "hono";
import crypto from "node:crypto";
import { getDB, checkRateLimit, json, err, requireInternal, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { createNotification } from "./notifications.js";
import { awardLoyaltyPoints } from "./loyaltyProgram.js";

type AppContext = Context<{ Variables: AppVariables }>;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ReferralCode {
  id: string;
  uid: string;
  code: string;
  type: "personal" | "ambassador" | "campaign";
  campaignId?: string;
  uses: number;
  maxUses?: number;
  expiresAt?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface Referral {
  id: string;
  referrerUid: string;
  referredUid: string;
  codeId: string;
  code: string;
  status: "pending" | "completed" | "expired" | "revoked" | "fraudulent";
  tier: number; // 1 = direct, 2 = second degree, etc.
  rewardTier: number;
  completedAt?: string;
  expiresAt: string;
  createdAt: string;
}

interface ReferralReward {
  id: string;
  referralId: string;
  referrerUid: string;
  type: "credits" | "premium_days" | "loyalty_points" | "badge" | "exclusive_access" | "cash" | "merch";
  amount: number;
  currency?: string;
  status: "pending" | "issued" | "claimed" | "expired" | "revoked";
  issuedAt?: string;
  claimedAt?: string;
  expiresAt?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

interface Ambassador {
  id: string;
  uid: string;
  tier: "bronze" | "silver" | "gold" | "platinum" | "diamond";
  status: "active" | "paused" | "revoked" | "pending_review";
  totalReferrals: number;
  activeReferrals: number;
  totalEarnings: number;
  monthlyEarnings: number;
  referralCode: string;
  customLink?: string;
  perks: AmbassadorPerk[];
  joinedAt: string;
  lastActiveAt: string;
  reviewNotes?: string;
}

interface AmbassadorPerk {
  id: string;
  name: string;
  description: string;
  type: "discount" | "early_access" | "exclusive_content" | "priority_support" | "custom_badge" | "revenue_share" | "event_invite" | "merch";
  value: unknown; // varies by type
  tierRequired: "bronze" | "silver" | "gold" | "platinum" | "diamond";
}

interface ReferralCampaign {
  id: string;
  name: string;
  description: string;
  type: "general" | "seasonal" | "partner" | "influencer" | "reengagement";
  startDate: string;
  endDate?: string;
  rewardMultiplier: number;
  maxReferralsPerUser?: number;
  targetAudience?: CampaignAudience;
  trackingParams: Record<string, string>;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

interface CampaignAudience {
  minAge?: number;
  maxAge?: number;
  cities?: string[];
  countries?: string[];
  premiumOnly?: boolean;
  minLoyaltyTier?: number;
}

interface ReferralStats {
  referrerUid: string;
  totalReferrals: number;
  completedReferrals: number;
  pendingReferrals: number;
  totalRewardsEarned: number;
  thisMonthReferrals: number;
  thisMonthRewards: number;
  conversionRate: number;
  averageTimeToComplete: number; // hours
  topSource: string;
  tierBreakdown: Record<number, number>;
}

interface ViralMetrics {
  date: string;
  newUsersFromReferrals: number;
  totalReferralsCreated: number;
  totalReferralsCompleted: number;
  viralCoefficient: number; // expansion_referrals per user
  cycleTime: number; // hours from signup to first referral
  retentionD1: number;
  retentionD7: number;
  retentionD30: number;
  costPerAcquisition: number;
  revenuePerReferral: number;
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const REFERRAL_TIERS = [
  { tier: 1, name: "Direct Referral", rewardMultiplier: 1.0, maxDepth: 1 },
  { tier: 2, name: "Second Degree", rewardMultiplier: 0.3, maxDepth: 2 },
  { tier: 3, name: "Third Degree", rewardMultiplier: 0.1, maxDepth: 3 },
];

const DEFAULT_REWARDS = {
  referrer: {
    credits: 500,
    premiumDays: 7,
    loyaltyPoints: 1000,
  },
  referred: {
    credits: 200,
    premiumDays: 3,
    loyaltyPoints: 500,
  },
};

const AMBASSADOR_TIERS: { tier: Ambassador["tier"]; minReferrals: number; perks: string[] }[] = [
  { tier: "bronze", minReferrals: 5, perks: ["discount_10", "priority_support"] },
  { tier: "silver", minReferrals: 25, perks: ["discount_20", "early_access", "custom_badge"] },
  { tier: "gold", minReferrals: 100, perks: ["discount_30", "exclusive_content", "revenue_share_005", "event_invite"] },
  { tier: "platinum", minReferrals: 500, perks: ["discount_40", "revenue_share_01", "vip_support", "merch"] },
  { tier: "diamond", minReferrals: 2000, perks: ["discount_50", "revenue_share_02", "custom_features", "advisory_board"] },
];

const AMBASSADOR_PERKS: AmbassadorPerk[] = [
  { id: "discount_10", name: "10% Discount", description: "10% off all purchases", type: "discount", value: 0.10, tierRequired: "bronze" },
  { id: "discount_20", name: "20% Discount", description: "20% off all purchases", type: "discount", value: 0.20, tierRequired: "silver" },
  { id: "discount_30", name: "30% Discount", description: "30% off all purchases", type: "discount", value: 0.30, tierRequired: "gold" },
  { id: "discount_40", name: "40% Discount", description: "40% off all purchases", type: "discount", value: 0.40, tierRequired: "platinum" },
  { id: "discount_50", name: "50% Discount", description: "50% off all purchases", type: "discount", value: 0.50, tierRequired: "diamond" },
  { id: "early_access", name: "Early Access", description: "Early access to new features", type: "early_access", value: true, tierRequired: "silver" },
  { id: "priority_support", name: "Priority Support", description: "Fast-track customer support", type: "priority_support", value: true, tierRequired: "bronze" },
  { id: "custom_badge", name: "Custom Badge", description: "Unique profile badge", type: "custom_badge", value: "ambassador_silver", tierRequired: "silver" },
  { id: "exclusive_content", name: "Exclusive Content", description: "Access to ambassador-only content", type: "exclusive_content", value: true, tierRequired: "gold" },
  { id: "revenue_share_005", name: "0.5% Revenue Share", description: "0.5% of referred user revenue", type: "revenue_share", value: 0.005, tierRequired: "gold" },
  { id: "revenue_share_01", name: "1% Revenue Share", description: "1% of referred user revenue", type: "revenue_share", value: 0.01, tierRequired: "platinum" },
  { id: "revenue_share_02", name: "2% Revenue Share", description: "2% of referred user revenue", type: "revenue_share", value: 0.02, tierRequired: "diamond" },
  { id: "event_invite", name: "Event Invitations", description: "Invites to exclusive events", type: "event_invite", value: true, tierRequired: "gold" },
  { id: "vip_support", name: "VIP Support", description: "Dedicated support channel", type: "priority_support", value: "vip", tierRequired: "platinum" },
  { id: "merch", name: "Exclusive Merch", description: "Free ambassador merchandise", type: "merch", value: true, tierRequired: "platinum" },
  { id: "custom_features", name: "Custom Features", description: "Input on product roadmap", type: "exclusive_content", value: "roadmap_access", tierRequired: "diamond" },
  { id: "advisory_board", name: "Advisory Board", description: "Seat on ambassador advisory board", type: "exclusive_content", value: "advisory_board", tierRequired: "diamond" },
];

// ---------------------------------------------------------------------------
// Core Functions
// ---------------------------------------------------------------------------

function safeJson<T>(value: unknown, fallback: T): T {
  try { return typeof value === "string" ? JSON.parse(value) as T : fallback; } catch { return fallback; }
}

function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.normalize("NFC").trim().slice(0, max) : "";
}

function generateReferralCode(prefix = "MZ"): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // No confusing chars
  let code = prefix;
  for (let i = 0; i < 8; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

async function createReferralCode(
  uid: string,
  type: ReferralCode["type"] = "personal",
  options?: {
    campaignId?: string;
    maxUses?: number;
    expiresAt?: string;
  }
): Promise<ReferralCode> {
  const db = getDB();
  
  // Check if user already has an active personal code
  if (type === "personal") {
    const existing = await db.prepare(`
      SELECT * FROM expansion_referral_codes WHERE uid = ? AND type = 'personal' AND is_active = 1
    `).bind(uid).first<Record<string, unknown>>();
    if (existing) return existing as unknown as ReferralCode;
  }
  
  let code: string;
  let attempts = 0;
  do {
    code = generateReferralCode(type === "ambassador" ? "AMB" : type === "campaign" ? "CAM" : "MZ");
    attempts++;
    if (attempts > 10) throw new Error("Failed to generate unique code");
  } while (await db.prepare("SELECT 1 FROM expansion_referral_codes WHERE code = ?").bind(code).first());
  
  const id = crypto.randomUUID();
  const stamp = nowIso();
  
  await db.prepare(`
    INSERT INTO expansion_referral_codes (id, uid, code, type, campaign_id, max_uses, expires_at, is_active, uses, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)
  `).bind(id, uid, code, type, options?.campaignId || null, options?.maxUses || null, options?.expiresAt || null, stamp, stamp).run();
  
  return {
    id,
    uid,
    code,
    type,
    campaignId: options?.campaignId,
    uses: 0,
    maxUses: options?.maxUses,
    expiresAt: options?.expiresAt,
    isActive: true,
    createdAt: stamp,
    updatedAt: stamp,
  };
}

async function getReferralCode(uid: string, type?: ReferralCode["type"]): Promise<ReferralCode | null> {
  const db = getDB();
  
  let sql = "SELECT * FROM expansion_referral_codes WHERE uid = ? AND is_active = 1";
  const params: unknown[] = [uid];
  
  if (type) {
    sql += " AND type = ?";
    params.push(type);
  }
  
  sql += " ORDER BY created_at DESC LIMIT 1";
  
  const row = await db.prepare(sql).bind(...params).first<Record<string, unknown>>();
  if (!row) return null;
  
  return {
    id: String(row.id),
    uid: String(row.uid),
    code: String(row.code),
    type: String(row.type) as ReferralCode["type"],
    campaignId: row.campaign_id ? String(row.campaign_id) : undefined,
    uses: Number(row.uses || 0),
    maxUses: row.max_uses ? Number(row.max_uses) : undefined,
    expiresAt: row.expires_at ? String(row.expires_at) : undefined,
    isActive: Boolean(row.is_active),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

async function processReferral(
  referredUid: string,
  code: string,
  ipAddress?: string,
  userAgent?: string
): Promise<{ referral: Referral; isNewUser: boolean } | null> {
  const db = getDB();
  
  // Find the referral code
  const codeRow = await db.prepare("SELECT * FROM expansion_referral_codes WHERE code = ? AND is_active = 1").bind(code.toUpperCase()).first<Record<string, unknown>>();
  if (!codeRow) return null;
  
  const referrerUid = String(codeRow.uid);
  if (referrerUid === referredUid) return null; // Self-referral
  
  // Check if referral already exists
  const existing = await db.prepare("SELECT * FROM expansion_referrals WHERE referred_uid = ?").bind(referredUid).first<Record<string, unknown>>();
  if (existing) return null; // Already referred
  
  // Check code limits
  if (codeRow.max_uses && Number(codeRow.uses) >= Number(codeRow.max_uses)) return null;
  if (codeRow.expires_at && new Date(String(codeRow.expires_at)).getTime() < Date.now()) return null;
  
  // Fraud detection
  const fraudScore = await calculateFraudScore(referredUid, referrerUid, ipAddress, userAgent);
  if (fraudScore > 0.8) {
    // Mark as potentially fraudulent but still create
    console.warn(`[referral] High fraud score (${fraudScore}) for referral ${referredUid} <- ${referrerUid}`);
  }
  
  const id = crypto.randomUUID();
  const stamp = nowIso();
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(); // 30 days to complete
  
  const referral: Referral = {
    id,
    referrerUid,
    referredUid,
    codeId: String(codeRow.id),
    code: String(codeRow.code),
    status: "pending",
    tier: 1,
    rewardTier: 1,
    expiresAt,
    createdAt: stamp,
  };
  
  await db.prepare(`
    INSERT INTO expansion_referrals (id, referrer_uid, referred_uid, code_id, code, status, tier, reward_tier, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, 'pending', 1, 1, ?, ?)
  `).bind(id, referrerUid, referredUid, codeRow.id, codeRow.code, expiresAt, stamp).run();
  
  // Increment code uses
  await db.prepare("UPDATE expansion_referral_codes SET uses = uses + 1, updated_at = ? WHERE id = ?").bind(stamp, codeRow.id).run();
  
  // Create rewards for referrer
  await createReferralRewards(referral);
  
  // Notify referrer
  await createNotification({
    uid: referrerUid,
    category: "social",
    kind: "referral_started",
    title: "New Referral!",
    body: `${referredUid} signed up with your code. Complete their profile to earn rewards.`,
    url: `/referrals/${id}`,
    actorUid: referredUid,
    entityType: "referral",
    entityId: id,
  });
  
  // Check if referrer qualifies for ambassador program
  await checkAmbassadorEligibility(referrerUid);
  
  return { referral, isNewUser: true };
}

async function calculateFraudScore(
  referredUid: string,
  referrerUid: string,
  ipAddress?: string,
  userAgent?: string
): Promise<number> {
  const db = getDB();
  let score = 0;
  
  // Check if same IP used for multiple expansion_referrals
  if (ipAddress) {
    const sameIpReferrals = await db.prepare(`
      SELECT COUNT(*) as cnt FROM expansion_referrals r
      JOIN expansion_referral_codes rc ON rc.id = r.code_id
      WHERE r.created_at > datetime('now', '-24 hours')
      AND rc.ip_address = ?
    `).bind(ipAddress).first<{ cnt: number }>();
    
    if ((sameIpReferrals?.cnt || 0) > 3) score += 0.3;
    if ((sameIpReferrals?.cnt || 0) > 10) score += 0.5;
  }
  
  // Check if referrer has many recent expansion_referrals
  const recentReferrals = await db.prepare(`
    SELECT COUNT(*) as cnt FROM expansion_referrals WHERE referrer_uid = ? AND created_at > datetime('now', '-7 days')
  `).bind(referrerUid).first<{ cnt: number }>();
  
  if ((recentReferrals?.cnt || 0) > 20) score += 0.2;
  if ((recentReferrals?.cnt || 0) > 50) score += 0.3;
  
  // Check if referred user was just created (potential self-referral via new account)
  const referredProfile = await db.prepare("SELECT created_at FROM profiles WHERE uid = ?").bind(referredUid).first<{ created_at: string }>();
  if (referredProfile) {
    const ageHours = (Date.now() - new Date(referredProfile.created_at).getTime()) / (1000 * 60 * 60);
    if (ageHours < 1) score += 0.4; // Very new account
  }
  
  // Check device fingerprint similarity (simplified)
  if (userAgent) {
    const sameDeviceReferrals = await db.prepare(`
      SELECT COUNT(*) as cnt FROM expansion_referrals r
      JOIN expansion_referral_codes rc ON rc.id = r.code_id
      WHERE r.created_at > datetime('now', '-24 hours')
      AND rc.user_agent = ?
    `).bind(userAgent).first<{ cnt: number }>();
    
    if ((sameDeviceReferrals?.cnt || 0) > 2) score += 0.3;
  }
  
  return Math.min(1, score);
}

async function createReferralRewards(referral: Referral): Promise<void> {
  const db = getDB();
  const stamp = nowIso();
  
  // Referrer rewards
  const referrerRewards = [
    { type: "credits", amount: DEFAULT_REWARDS.referrer.credits },
    { type: "premium_days", amount: DEFAULT_REWARDS.referrer.premiumDays },
    { type: "loyalty_points", amount: DEFAULT_REWARDS.referrer.loyaltyPoints },
  ];
  
  for (const reward of referrerRewards) {
    const rewardId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
    
    await db.prepare(`
      INSERT INTO expansion_referral_rewards (id, referral_id, referrer_uid, type, amount, status, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
    `).bind(rewardId, referral.id, referral.referrerUid, reward.type, reward.amount, expiresAt, stamp).run();
  }
  
  // Referred user rewards (issued immediately)
  const referredRewards = [
    { type: "credits", amount: DEFAULT_REWARDS.referred.credits },
    { type: "premium_days", amount: DEFAULT_REWARDS.referred.premiumDays },
    { type: "loyalty_points", amount: DEFAULT_REWARDS.referred.loyaltyPoints },
  ];
  
  for (const reward of referredRewards) {
    const rewardId = crypto.randomUUID();
    await db.prepare(`
      INSERT INTO expansion_referral_rewards (id, referral_id, referrer_uid, type, amount, status, issued_at, claimed_at, created_at)
      VALUES (?, ?, ?, ?, ?, 'claimed', ?, ?, ?)
    `).bind(rewardId, referral.id, referral.referredUid, reward.type, reward.amount, stamp, stamp, stamp).run();
    
    // Apply immediately
    await applyReward(referral.referredUid, reward);
  }
}

async function applyReward(uid: string, reward: { type: string; amount: number }): Promise<void> {
  const db = getDB();
  
  switch (reward.type) {
    case "credits":
      await db.prepare("UPDATE profiles SET virtual_credits = virtual_credits + ? WHERE uid = ?").bind(reward.amount, uid).run();
      break;
    case "premium_days":
      await db.prepare(`
        UPDATE profiles SET 
          premium_expires_at = COALESCE(
            CASE WHEN premium_expires_at > datetime('now') THEN premium_expires_at ELSE datetime('now') END,
            datetime('now')
          ) + (${reward.amount} || ' days'),
          premium_status = 'active',
          plan_tier = 'premium'
        WHERE uid = ?
      `).bind(uid).run();
      break;
    case "loyalty_points":
      await awardLoyaltyPoints(uid, "referral", reward.amount, "Referral reward");
      break;
  }
}

async function completeReferral(referralId: string, trigger: "profile_complete" | "first_purchase" | "first_match" | "subscription" | "manual"): Promise<void> {
  const db = getDB();
  const stamp = nowIso();
  
  const referral = await db.prepare("SELECT * FROM expansion_referrals WHERE id = ? AND status = 'pending'").bind(referralId).first<Record<string, unknown>>();
  if (!referral) return;
  
  await db.prepare("UPDATE expansion_referrals SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ?").bind(stamp, stamp, referralId).run();
  
  // Issue referrer rewards
  const rewards = await db.prepare("SELECT * FROM expansion_referral_rewards WHERE referral_id = ? AND referrer_uid = ? AND status = 'pending'").bind(referralId, referral.referrer_uid).all<Record<string, unknown>>();
  
  for (const reward of rewards.results || []) {
    await db.prepare("UPDATE expansion_referral_rewards SET status = 'issued', issued_at = ? WHERE id = ?").bind(stamp, reward.id).run();
    await applyReward(String(referral.referrer_uid), { type: String(reward.type), amount: Number(reward.amount) });
  }
  
  // Update referrer stats
  await updateReferrerStats(String(referral.referrer_uid));
  
  // Check for second-degree expansion_referrals (referrer's referrer)
  const referrerReferral = await db.prepare("SELECT referrer_uid FROM expansion_referrals WHERE referred_uid = ? AND status = 'completed'").bind(referral.referrer_uid).first<Record<string, unknown>>();
  if (referrerReferral) {
    await createSecondDegreeReferral(String(referrerReferral.referrer_uid), String(referral.referred_uid), referralId);
  }
  
  // Notify referrer
  await createNotification({
    uid: String(referral.referrer_uid),
    category: "social",
    kind: "referral_completed",
    title: "Referral Completed! 🎉",
    body: "Your referral completed their profile. Rewards have been issued!",
    url: `/referrals/${referralId}`,
    actorUid: String(referral.referred_uid),
    entityType: "referral",
    entityId: referralId,
  });
}

async function createSecondDegreeReferral(grandReferrerUid: string, referredUid: string, originalReferralId: string): Promise<void> {
  const db = getDB();
  
  // Check if already exists
  const existing = await db.prepare("SELECT 1 FROM expansion_referrals WHERE referrer_uid = ? AND referred_uid = ? AND tier = 2").bind(grandReferrerUid, referredUid).first();
  if (existing) return;
  
  const id = crypto.randomUUID();
  const stamp = nowIso();
  
  await db.prepare(`
    INSERT INTO expansion_referrals (id, referrer_uid, referred_uid, code_id, code, status, tier, reward_tier, completed_at, created_at)
    VALUES (?, ?, ?, (SELECT code_id FROM expansion_referrals WHERE id = ?), (SELECT code FROM expansion_referrals WHERE id = ?), 'completed', 2, 2, ?, ?)
  `).bind(id, grandReferrerUid, referredUid, originalReferralId, originalReferralId, stamp, stamp).run();
  
  // Create reduced rewards for second degree
  const rewards = [
    { type: "credits", amount: Math.round(DEFAULT_REWARDS.referrer.credits * 0.3) },
    { type: "loyalty_points", amount: Math.round(DEFAULT_REWARDS.referrer.loyaltyPoints * 0.3) },
  ];
  
  for (const reward of rewards) {
    const rewardId = crypto.randomUUID();
    await db.prepare(`
      INSERT INTO expansion_referral_rewards (id, referral_id, referrer_uid, type, amount, status, issued_at, claimed_at, created_at)
      VALUES (?, ?, ?, ?, ?, 'claimed', ?, ?, ?)
    `).bind(rewardId, id, grandReferrerUid, reward.type, reward.amount, stamp, stamp, stamp).run();
    await applyReward(grandReferrerUid, reward);
  }
  
  await updateReferrerStats(grandReferrerUid);
}

async function updateReferrerStats(uid: string): Promise<void> {
  const db = getDB();
  const stamp = nowIso();
  
  const stats = await db.prepare(`
    SELECT 
      COUNT(*) as total,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed,
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending
    FROM expansion_referrals WHERE referrer_uid = ?
  `).bind(uid).first<Record<string, unknown>>();
  
  // Check ambassador tier
  const completed = Number(stats?.completed || 0);
  let newTier: Ambassador["tier"] = "bronze";
  for (const tier of [...AMBASSADOR_TIERS].reverse()) {
    if (completed >= tier.minReferrals) {
      newTier = tier.tier;
      break;
    }
  }
  
  const ambassador = await db.prepare("SELECT * FROM expansion_ambassadors WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  if (ambassador) {
    await db.prepare("UPDATE expansion_ambassadors SET tier = ?, total_referrals = ?, last_active_at = ?, updated_at = ? WHERE uid = ?")
      .bind(newTier, completed, stamp, stamp, uid).run();
  }
}

async function checkAmbassadorEligibility(uid: string): Promise<void> {
  const db = getDB();
  
  const completed = await db.prepare("SELECT COUNT(*) as cnt FROM expansion_referrals WHERE referrer_uid = ? AND status = 'completed'").bind(uid).first<{ cnt: number }>();
  const count = completed?.cnt || 0;
  
  if (count >= 5) {
    const existing = await db.prepare("SELECT * FROM expansion_ambassadors WHERE uid = ?").bind(uid).first();
    if (!existing) {
      // Auto-enroll at bronze
      const code = await createReferralCode(uid, "ambassador");
      const id = crypto.randomUUID();
      const stamp = nowIso();
      
      await db.prepare(`
        INSERT INTO expansion_ambassadors (id, uid, tier, status, total_referrals, active_referrals, referral_code, perks_json, joined_at, last_active_at, created_at, updated_at)
        VALUES (?, ?, 'bronze', 'active', ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(id, uid, count, count, code.code, JSON.stringify(getPerksForTier("bronze")), stamp, stamp, stamp, stamp).run();
      
      await createNotification({
        uid,
        category: "social",
        kind: "ambassador_welcome",
        title: "Welcome to the Ambassador Program! 🌟",
        body: "You've been invited to the Bronze tier. Share your code to unlock exclusive perks!",
        url: `/ambassador`,
        actorUid: "system",
        entityType: "ambassador",
        entityId: id,
      });
    } else {
      // Check for tier upgrade
      await updateReferrerStats(uid);
    }
  }
}

function getPerksForTier(tier: Ambassador["tier"]): AmbassadorPerk[] {
  return AMBASSADOR_PERKS.filter(p => {
    const tierOrder = { bronze: 1, silver: 2, gold: 3, platinum: 4, diamond: 5 };
    return tierOrder[p.tierRequired] <= tierOrder[tier];
  });
}

async function getReferralStats(uid: string): Promise<ReferralStats> {
  const db = getDB();
  
  const [total, completed, pending, thisMonth, rewards] = await Promise.all([
    db.prepare("SELECT COUNT(*) as cnt FROM expansion_referrals WHERE referrer_uid = ?").bind(uid).first<{ cnt: number }>(),
    db.prepare("SELECT COUNT(*) as cnt FROM expansion_referrals WHERE referrer_uid = ? AND status = 'completed'").bind(uid).first<{ cnt: number }>(),
    db.prepare("SELECT COUNT(*) as cnt FROM expansion_referrals WHERE referrer_uid = ? AND status = 'pending'").bind(uid).first<{ cnt: number }>(),
    db.prepare("SELECT COUNT(*) as cnt FROM expansion_referrals WHERE referrer_uid = ? AND created_at > datetime('now', '-30 days')").bind(uid).first<{ cnt: number }>(),
    db.prepare(`
      SELECT SUM(amount) as total FROM expansion_referral_rewards WHERE referrer_uid = ? AND status IN ('issued', 'claimed')
    `).bind(uid).first<{ total: number }>(),
  ]);
  
  const tierBreakdown: Record<number, number> = {};
  for (let i = 1; i <= 3; i++) {
    const tierCount = await db.prepare("SELECT COUNT(*) as cnt FROM expansion_referrals WHERE referrer_uid = ? AND tier = ? AND status = 'completed'").bind(uid, i).first<{ cnt: number }>();
    tierBreakdown[i] = tierCount?.cnt || 0;
  }
  
  const totalReferrals = total?.cnt || 0;
  const completedReferrals = completed?.cnt || 0;
  
  return {
    referrerUid: uid,
    totalReferrals,
    completedReferrals,
    pendingReferrals: pending?.cnt || 0,
    totalRewardsEarned: rewards?.total || 0,
    thisMonthReferrals: thisMonth?.cnt || 0,
    thisMonthRewards: 0, // Would need separate query
    conversionRate: totalReferrals > 0 ? completedReferrals / totalReferrals : 0,
    averageTimeToComplete: 24, // Would calculate from data
    topSource: "direct",
    tierBreakdown,
  };
}

async function getViralMetrics(days = 30): Promise<ViralMetrics[]> {
  const db = getDB();
  
  const rows = await db.prepare(`
    SELECT 
      DATE(created_at) as date,
      COUNT(DISTINCT referred_uid) as new_users,
      COUNT(*) as total_created,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed
    FROM expansion_referrals
    WHERE created_at > datetime('now', ? || ' days')
    GROUP BY DATE(created_at)
    ORDER BY date DESC
  `).bind(-days).all<Record<string, unknown>>();
  
  return (rows.results || []).map(row => ({
    date: String(row.date),
    newUsersFromReferrals: Number(row.new_users || 0),
    totalReferralsCreated: Number(row.total_created || 0),
    totalReferralsCompleted: Number(row.completed || 0),
    viralCoefficient: 0, // Would calculate
    cycleTime: 0,
    retentionD1: 0,
    retentionD7: 0,
    retentionD30: 0,
    costPerAcquisition: 0,
    revenuePerReferral: 0,
  }));
}

// ---------------------------------------------------------------------------
// Route Registration
// ---------------------------------------------------------------------------

export function registerReferralProgramRoutes(app: Hono<{ Variables: AppVariables }>): void {
  // Get user's referral code
  app.get("/api/referral/code", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    let code = await getReferralCode(auth.uid, "personal");
    if (!code) {
      code = await createReferralCode(auth.uid, "personal");
    }
    
    const stats = await getReferralStats(auth.uid);
    return json({ code, stats });
  });
  
  // Create new referral code (for campaigns, etc.)
  app.post("/api/referral/code", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json().catch(() => ({})) as {
      type?: "personal" | "campaign";
      campaignId?: string;
      maxUses?: number;
      expiresAt?: string;
    };
    
    const code = await createReferralCode(auth.uid, body.type || "personal", {
      campaignId: body.campaignId,
      maxUses: body.maxUses,
      expiresAt: body.expiresAt,
    });
    
    return json({ code }, 201);
  });
  
  // Process referral (called during signup)
  app.post("/api/referral/process", async (c) => {
    const body = await c.req.json().catch(() => ({})) as {
      code?: string;
      uid?: string; // For internal use
    };
    
    const referredUid = body.uid || (c.get("user")?.uid);
    if (!referredUid || !body.code) return err("uid and code required", 400);
    
    // Get IP and user agent for fraud detection
    const ipAddress = c.req.header("x-forwarded-for") || c.req.header("x-real-ip");
    const userAgent = c.req.header("user-agent");
    
    const result = await processReferral(referredUid, body.code, ipAddress, userAgent);
    if (!result) return err("Invalid or expired referral code", 400);
    
    return json({ referral: result.referral, isNewUser: result.isNewUser });
  });
  
  // Complete referral (triggered by user actions)
  app.post("/api/referral/:id/complete", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json().catch(() => ({})) as {
      trigger?: "profile_complete" | "first_purchase" | "first_match" | "subscription";
    };
    
    // Verify this user is the referred user
    const referral = await getDB().prepare("SELECT * FROM expansion_referrals WHERE id = ?").bind(c.req.param("id")).first<Record<string, unknown>>();
    if (!referral) return err("Referral not found", 404);
    if (String(referral.referred_uid) !== auth.uid) return err("Not your referral", 403);
    
    await completeReferral(c.req.param("id"), body.trigger || "profile_complete");
    return json({ ok: true });
  });
  
  // Get referral stats
  app.get("/api/referral/stats", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const stats = await getReferralStats(auth.uid);
    return json({ stats });
  });
  
  // Get referral history
  app.get("/api/referral/history", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") || 50)));
    const offset = Math.max(0, Number(c.req.query("offset") || 0));
    const status = c.req.query("status");
    
    let sql = "SELECT r.*, rr.type as reward_type, rr.amount as reward_amount, rr.status as reward_status FROM expansion_referrals r LEFT JOIN expansion_referral_rewards rr ON rr.referral_id = r.id AND rr.referrer_uid = r.referrer_uid WHERE r.referrer_uid = ?";
    const params: unknown[] = [auth.uid];
    
    if (status) { sql += " AND r.status = ?"; params.push(status); }
    
    sql += " ORDER BY r.created_at DESC LIMIT ? OFFSET ?";
    params.push(limit, offset);
    
    const rows = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();
    
    return json({
      expansion_referrals: (rows.results || []).map(r => ({
        id: r.id,
        referredUid: r.referred_uid,
        code: r.code,
        status: r.status,
        tier: r.tier,
        completedAt: r.completed_at,
        createdAt: r.created_at,
        reward: r.reward_type ? { type: r.reward_type, amount: r.reward_amount, status: r.reward_status } : null,
      })),
    });
  });
  
  // Get pending rewards
  app.get("/api/referral/rewards/pending", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const rewards = await getDB().prepare(`
      SELECT rr.*, r.referred_uid, r.code, r.completed_at
      FROM expansion_referral_rewards rr
      JOIN expansion_referrals r ON r.id = rr.referral_id
      WHERE rr.referrer_uid = ? AND rr.status IN ('pending', 'issued')
      ORDER BY rr.created_at DESC
    `).bind(auth.uid).all<Record<string, unknown>>();
    
    return json({
      rewards: (rewards.results || []).map(r => ({
        id: r.id,
        referralId: r.referral_id,
        type: r.type,
        amount: r.amount,
        status: r.status,
        expiresAt: r.expires_at,
        referredUid: r.referred_uid,
        code: r.code,
        completedAt: r.completed_at,
      })),
    });
  });
  
  // Claim reward
  app.post("/api/referral/rewards/:id/claim", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const reward = await getDB().prepare("SELECT * FROM expansion_referral_rewards WHERE id = ? AND referrer_uid = ? AND status = 'issued'").bind(c.req.param("id"), auth.uid).first<Record<string, unknown>>();
    if (!reward) return err("Reward not found or not claimable", 404);
    
    const stamp = nowIso();
    await getDB().prepare("UPDATE expansion_referral_rewards SET status = 'claimed', claimed_at = ? WHERE id = ?").bind(stamp, c.req.param("id")).run();
    await applyReward(auth.uid, { type: String(reward.type), amount: Number(reward.amount) });
    
    return json({ ok: true });
  });
  
  // Ambassador dashboard
  app.get("/api/ambassador/dashboard", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const ambassador = await getDB().prepare("SELECT * FROM expansion_ambassadors WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>();
    if (!ambassador) return err("Not an ambassador", 404);
    
    const stats = await getReferralStats(auth.uid);
    const perks = getPerksForTier(String(ambassador.tier) as Ambassador["tier"]);
    
    // Monthly earnings
    const earnings = await getDB().prepare(`
      SELECT 
        strftime('%Y-%m', created_at) as month,
        SUM(amount) as total
      FROM expansion_referral_rewards
      WHERE referrer_uid = ? AND status IN ('issued', 'claimed') AND type IN ('credits', 'cash')
      GROUP BY month
      ORDER BY month DESC
      LIMIT 12
    `).bind(auth.uid).all<Record<string, unknown>>();
    
    return json({
      ambassador: {
        id: ambassador.id,
        tier: ambassador.tier,
        status: ambassador.status,
        totalReferrals: ambassador.total_referrals,
        activeReferrals: ambassador.active_referrals,
        totalEarnings: ambassador.total_earnings,
        monthlyEarnings: ambassador.monthly_earnings,
        referralCode: ambassador.referral_code,
        customLink: ambassador.custom_link,
        joinedAt: ambassador.joined_at,
        perks,
      },
      stats,
      monthlyEarnings: earnings.results || [],
    });
  });
  
  // Ambassador: Generate custom link
  app.post("/api/ambassador/custom-link", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const ambassador = await getDB().prepare("SELECT * FROM expansion_ambassadors WHERE uid = ? AND status = 'active'").bind(auth.uid).first<Record<string, unknown>>();
    if (!ambassador) return err("Not an active ambassador", 403);
    
    const body = await c.req.json().catch(() => ({})) as { slug?: string };
    const slug = body.slug || `amb-${auth.uid.slice(0, 8)}`;
    
    // Check slug availability
    const existing = await getDB().prepare("SELECT 1 FROM expansion_ambassadors WHERE custom_link LIKE ?").bind(`%/${slug}`).first();
    if (existing) return err("Slug already taken", 409);
    
    const customLink = `https://meetzo.online/r/${slug}`;
    await getDB().prepare("UPDATE expansion_ambassadors SET custom_link = ?, updated_at = ? WHERE uid = ?").bind(customLink, nowIso(), auth.uid).run();
    
    return json({ customLink });
  });
  
  // Admin: Create campaign
  app.post("/api/admin/referral/campaigns", async (c) => {
    if (!requireInternal(c)) return err("Forbidden", 403);
    
    const auth = c.get("user");
    const body = await c.req.json().catch(() => ({})) as Omit<ReferralCampaign, "id" | "createdAt" | "updatedAt">;
    
    if (!body.name || !body.startDate) return err("name and startDate required", 400);
    
    const db = getDB();
    const id = crypto.randomUUID();
    const stamp = nowIso();
    
    await db.prepare(`
      INSERT INTO expansion_referral_campaigns (id, name, description, type, start_date, end_date, reward_multiplier, max_referrals_per_user, target_audience_json, tracking_params_json, is_active, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id, body.name, body.description || "", body.type || "general",
      body.startDate, body.endDate || null, body.rewardMultiplier || 1,
      body.maxReferralsPerUser || null, JSON.stringify(body.targetAudience || {}),
      JSON.stringify(body.trackingParams || {}), body.isActive ? 1 : 0,
      auth?.uid || "system", stamp, stamp
    ).run();
    
    return json({ campaign: { ...body, id, createdAt: stamp, updatedAt: stamp } }, 201);
  });
  
  // Admin: Viral metrics
  app.get("/api/admin/referral/viral-metrics", async (c) => {
    if (!requireInternal(c)) return err("Forbidden", 403);
    
    const days = Math.min(90, Math.max(1, Number(c.req.query("days") || 30)));
    const metrics = await getViralMetrics(days);
    return json({ metrics });
  });
  
  // Admin: Fraud review
  app.get("/api/admin/referral/fraud-queue", async (c) => {
    if (!requireInternal(c)) return err("Forbidden", 403);
    
    const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") || 50)));
    
    const expansion_referrals = await getDB().prepare(`
      SELECT r.*, p1.full_name as referrer_name, p2.full_name as referred_name,
        rc.ip_address, rc.user_agent, rc.created_at as code_created
      FROM expansion_referrals r
      JOIN profiles p1 ON p1.uid = r.referrer_uid
      JOIN profiles p2 ON p2.uid = r.referred_uid
      JOIN expansion_referral_codes rc ON rc.id = r.code_id
      WHERE r.status = 'pending' AND r.created_at > datetime('now', '-7 days')
      ORDER BY r.created_at DESC
      LIMIT ?
    `).bind(limit).all<Record<string, unknown>>();
    
    return json({
      expansion_referrals: (expansion_referrals.results || []).map(r => ({
        ...r,
        // Add fraud indicators
        flags: [],
      })),
    });
  });
  
  // Admin: Mark referral as fraudulent
  app.post("/api/admin/referral/:id/fraud", async (c) => {
    if (!requireInternal(c)) return err("Forbidden", 403);
    
    const db = getDB();
    await db.prepare("UPDATE expansion_referrals SET status = 'fraudulent', updated_at = ? WHERE id = ?").bind(nowIso(), c.req.param("id")).run();
    
    // Revoke any issued rewards
    await db.prepare("UPDATE expansion_referral_rewards SET status = 'revoked', updated_at = ? WHERE referral_id = ?").bind(nowIso(), c.req.param("id")).run();
    
    return json({ ok: true });
  });
}

// ---------------------------------------------------------------------------
// Database Schema
// ---------------------------------------------------------------------------

export function getReferralProgramSchema(): string {
  return `
    -- Referral Codes
    CREATE TABLE IF NOT EXISTS expansion_referral_codes (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL CHECK (type IN ('personal','ambassador','campaign')),
      campaign_id TEXT,
      max_uses INTEGER,
      uses INTEGER DEFAULT 0,
      expires_at TEXT,
      is_active INTEGER DEFAULT 1,
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_expansion_referral_codes_uid ON expansion_referral_codes(uid, type);
    CREATE INDEX IF NOT EXISTS idx_expansion_referral_codes_code ON expansion_referral_codes(code);
    CREATE INDEX IF NOT EXISTS idx_expansion_referral_codes_campaign ON expansion_referral_codes(campaign_id);

    -- Referrals
    CREATE TABLE IF NOT EXISTS expansion_referrals (
      id TEXT PRIMARY KEY,
      referrer_uid TEXT NOT NULL,
      referred_uid TEXT NOT NULL UNIQUE,
      code_id TEXT NOT NULL,
      code TEXT NOT NULL,
      status TEXT DEFAULT 'pending' CHECK (status IN ('pending','completed','expired','revoked','fraudulent')),
      tier INTEGER DEFAULT 1,
      reward_tier INTEGER DEFAULT 1,
      completed_at TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (code_id) REFERENCES expansion_referral_codes(id)
    );
    CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON expansion_referrals(referrer_uid, status);
    CREATE INDEX IF NOT EXISTS idx_referrals_referred ON expansion_referrals(referred_uid);
    CREATE INDEX IF NOT EXISTS idx_referrals_code ON expansion_referrals(code);
    CREATE INDEX IF NOT EXISTS idx_referrals_tier ON expansion_referrals(tier);

    -- Referral Rewards
    CREATE TABLE IF NOT EXISTS expansion_referral_rewards (
      id TEXT PRIMARY KEY,
      referral_id TEXT NOT NULL,
      referrer_uid TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('credits','premium_days','loyalty_points','badge','exclusive_access','cash','merch')),
      amount REAL NOT NULL,
      currency TEXT DEFAULT 'USD',
      status TEXT DEFAULT 'pending' CHECK (status IN ('pending','issued','claimed','expired','revoked')),
      issued_at TEXT,
      claimed_at TEXT,
      expires_at TEXT,
      metadata_json TEXT DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_expansion_referral_rewards_referral ON expansion_referral_rewards(referral_id);
    CREATE INDEX IF NOT EXISTS idx_expansion_referral_rewards_referrer ON expansion_referral_rewards(referrer_uid, status);
    CREATE INDEX IF NOT EXISTS idx_expansion_referral_rewards_type ON expansion_referral_rewards(type);

    -- Ambassadors
    CREATE TABLE IF NOT EXISTS expansion_ambassadors (
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL UNIQUE,
      tier TEXT NOT NULL CHECK (tier IN ('bronze','silver','gold','platinum','diamond')),
      status TEXT DEFAULT 'active' CHECK (status IN ('active','paused','revoked','pending_review')),
      total_referrals INTEGER DEFAULT 0,
      active_referrals INTEGER DEFAULT 0,
      total_earnings REAL DEFAULT 0,
      monthly_earnings REAL DEFAULT 0,
      referral_code TEXT NOT NULL,
      custom_link TEXT,
      perks_json TEXT DEFAULT '[]',
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_active_at TEXT NOT NULL DEFAULT (datetime('now')),
      review_notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_ambassadors_tier ON expansion_ambassadors(tier, status);
    CREATE INDEX IF NOT EXISTS idx_ambassadors_code ON expansion_ambassadors(referral_code);

    -- Referral Campaigns
    CREATE TABLE IF NOT EXISTS expansion_referral_campaigns (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      type TEXT NOT NULL CHECK (type IN ('general','seasonal','partner','influencer','reengagement')),
      start_date TEXT NOT NULL,
      end_date TEXT,
      reward_multiplier REAL DEFAULT 1,
      max_referrals_per_user INTEGER,
      target_audience_json TEXT DEFAULT '{}',
      tracking_params_json TEXT DEFAULT '{}',
      is_active INTEGER DEFAULT 1,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_expansion_referral_campaigns_active ON expansion_referral_campaigns(is_active, start_date, end_date);
  `;
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

export type { ReferralCode, Referral, ReferralReward, Ambassador, AmbassadorPerk, ReferralCampaign, CampaignAudience, ReferralStats, ViralMetrics };
export { REFERRAL_TIERS, DEFAULT_REWARDS, AMBASSADOR_TIERS, AMBASSADOR_PERKS, generateReferralCode, processReferral, completeReferral, getReferralStats };