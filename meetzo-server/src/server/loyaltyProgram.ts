// Meetzo Loyalty Program Module
// Tiered rewards system, point accumulation, VIP benefits, anniversary gifts

import { Context } from "hono";
import crypto from "node:crypto";
import { getDB, checkRateLimit, json as responseJson, err, type AppVariables } from "./env.js";
import { nowIso, parseDbTimestamp } from "../shared/common.js";
import { createNotification } from "./notifications.js";
import { isPremiumActive } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;
const json = (c: Ctx, data: unknown, status = 200) => responseJson(data, status, c.req.header("origin"));

// Loyalty tiers with progressive benefits
export const LOYALTY_TIERS = [
  { id: "bronze", name: "Bronze", minPoints: 0, multiplier: 1.0, features: ["Profile badges"] },
  { id: "silver", name: "Silver", minPoints: 100, multiplier: 1.2, features: ["Extra boost credits", "Priority matching"] },
  { id: "gold", name: "Gold", minPoints: 500, multiplier: 1.5, features: ["Daily Super Like", "VIP support", "Exclusive events"] },
  { id: "platinum", name: "Platinum", minPoints: 1000, multiplier: 2.0, features: ["Weekly boost", "Free compliments", "Early access features"] },
  { id: "diamond", name: "Diamond", minPoints: 2500, multiplier: 2.5, features: ["Unlimited Super Likes", "Personal matchmaker", "IRL events"] },
] as const;

type LoyaltyTier = typeof LOYALTY_TIERS[number]["id"];

interface LoyaltyUser {
  uid: string;
  points: number;
  tier: LoyaltyTier;
  lastPointsUpdate: string;
  anniversaryStreak: number;
}

interface PointTransaction {
  id: string;
  uid: string;
  amount: number;
  type: "daily_login" | "match" | "like_sent" | "like_received" | "super_like_sent" | "message_sent" | "referral" | "purchase" | "achievement" | "anniversary" | "bonus";
  description: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

interface LoyaltyBalance {
  uid: string;
  points: number;
  tier: LoyaltyTier;
  tierProgress: number; // 0-100
  nextTierPoints: number;
  totalLifetimePoints: number;
  anniversaryStreak: number;
  monthlyEarnings: number;
  features: string[];
  nextTierName: string;
}

// Calculate user's current tier
function getCurrentTier(points: number): LoyaltyTier {
  for (let i = LOYALTY_TIERS.length - 1; i >= 0; i--) {
    if (points >= LOYALTY_TIERS[i].minPoints) return LOYALTY_TIERS[i].id;
  }
  return "bronze";
}

// Award points for various actions
export async function awardLoyaltyPoints(
  uid: string,
  type: PointTransaction["type"],
  amount: number,
  description: string,
  metadata?: Record<string, unknown>
): Promise<{ success: boolean; newBalance: number; tier: string }> {
  const db = getDB();
  const stamp = nowIso();

  // Get current points
  const current = await db.prepare(
    "SELECT points FROM loyalty_balances WHERE uid = ?"
  ).bind(uid).first<{ points: number }>();

  const currentPoints = current?.points || 0;
  const newBalance = currentPoints + amount;
  const newTier = getCurrentTier(newBalance);

  const lifetimeDelta = amount > 0 ? amount : 0;

  // Upsert balance
  await db.batch([
    db.prepare(`
      INSERT INTO loyalty_balances (uid, points, tier, last_points_update, total_lifetime_points, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(uid) DO UPDATE SET
        points = excluded.points,
        tier = excluded.tier,
        last_points_update = excluded.last_points_update,
        total_lifetime_points = loyalty_balances.total_lifetime_points + excluded.total_lifetime_points,
        updated_at = excluded.updated_at
    `).bind(uid, newBalance, newTier, stamp, lifetimeDelta, stamp),
    db.prepare(`
      INSERT INTO loyalty_transactions (id, uid, amount, type, description, metadata_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(crypto.randomUUID(), uid, amount, type, description, metadata ? JSON.stringify(metadata) : null, stamp),
  ]);

  return { success: true, newBalance, tier: newTier };
}

// Process daily login streak
export async function processDailyLogin(uid: string): Promise<{ streak: number; reward: number }> {
  const db = getDB();
  const now = new Date();
  const today = now.toISOString().split("T")[0];
  const yesterday = new Date(now.getTime() - 86_400_000).toISOString().split("T")[0];

  const lastLogin = await db.prepare(
    "SELECT last_login_date, anniversary_streak FROM loyalty_balances WHERE uid = ?"
  ).bind(uid).first<{ last_login_date: string | null; anniversary_streak: number }>();

  const existingStreak = Number(lastLogin?.anniversary_streak || 0);
  if (lastLogin?.last_login_date === today) {
    return { streak: existingStreak, reward: 0 };
  }

  const streak = lastLogin?.last_login_date === yesterday ? existingStreak + 1 : 1;
  let reward = 10;
  // Weekly streak bonus
  if (streak % 7 === 0) reward = 50;
  // Monthly streak bonus
  if (streak % 30 === 0) reward = 200;
  // 100-day milestone
  if (streak === 100) reward = 1000;

  await awardLoyaltyPoints(uid, "daily_login", reward, `Day ${streak} login streak`);

  await db.prepare(`
    UPDATE loyalty_balances SET last_login_date = ?, anniversary_streak = ? WHERE uid = ?
  `).bind(today, streak, uid).run();

  return { streak, reward };
}

// Claim a one-time bonus for reaching a milestone
export async function claimAchievementBonus(uid: string, achievement: string): Promise<{ claimed: boolean; points: number; reason: string }> {
  const db = getDB();
  const stamp = nowIso();

  // Check if already claimed
  const existing = await db.prepare(
    "SELECT id FROM loyalty_achievements WHERE uid = ? AND achievement_key = ?"
  ).bind(uid, achievement).first<{ id: string }>();

  if (existing) {
    return { claimed: false, points: 0, reason: "Achievement already claimed" };
  }

  // Define achievement rewards
  const achievements: Record<string, { points: number; reason: string }> = {
    "first_match": { points: 50, reason: "First match achieved" },
    "first_super_like": { points: 30, reason: "First Super Like sent" },
    "100_total_likes": { points: 100, reason: "Sent 100 likes" },
    "500_total_likes": { points: 250, reason: "Sent 500 likes" },
    "1000_total_likes": { points: 500, reason: "Sent 1000 likes" },
    "first_message": { points: 20, reason: "First message sent" },
    "100_messages": { points: 150, reason: "Sent 100 messages" },
    "50_messages": { points: 75, reason: "Sent 50 messages" },
    "profile_complete": { points: 200, reason: "Profile completed (all sections filled)" },
    "verified_account": { points: 150, reason: "Account verified" },
    "first_referral": { points: 100, reason: "First successful referral" },
    "5_referrals": { points: 500, reason: "5 successful referrals" },
    "monthly_active_30": { points: 300, reason: "30 days monthly active" },
    "profile_boost": { points: 50, reason: "Used profile boost" },
    "premium_trial": { points: 200, reason: "Completed premium trial" },
  };

  const achievementData = achievements[achievement];
  if (!achievementData) {
    return { claimed: false, points: 0, reason: "Unknown achievement" };
  }

  const currentRow = await db.prepare("SELECT points FROM loyalty_balances WHERE uid = ?")
    .bind(uid).first<{ points: number }>();
  const newBalance = Number(currentRow?.points || 0) + achievementData.points;
  const newTier = getCurrentTier(newBalance);

  await db.batch([
    db.prepare(`
      INSERT INTO loyalty_balances (uid, points, tier, last_points_update, total_lifetime_points, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(uid) DO UPDATE SET
        points = excluded.points,
        tier = excluded.tier,
        last_points_update = excluded.last_points_update,
        total_lifetime_points = loyalty_balances.total_lifetime_points + excluded.total_lifetime_points,
        updated_at = excluded.updated_at
    `).bind(
      uid, newBalance, newTier, stamp, achievementData.points, stamp
    ),
    db.prepare(`
      INSERT INTO loyalty_achievements (id, uid, achievement_key, points_awarded, claimed_at)
      VALUES (?, ?, ?, ?, ?)
    `).bind(crypto.randomUUID(), uid, achievement, achievementData.points, stamp),
    db.prepare(`
      INSERT INTO loyalty_transactions (id, uid, amount, type, description, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(crypto.randomUUID(), uid, achievementData.points, "achievement", achievementData.reason, stamp),
  ]);

  return { claimed: true, points: achievementData.points, reason: achievementData.reason };
}

// Get user's loyalty status
export async function getLoyaltyStatus(uid: string): Promise<LoyaltyBalance | null> {
  const db = getDB();

  const row = await db.prepare(`
    SELECT uid, points, tier, last_points_update, anniversary_streak, total_lifetime_points, updated_at
    FROM loyalty_balances WHERE uid = ?
  `).bind(uid).first<Record<string, unknown>>();

  if (!row) return null;

  const points = Number(row.points || 0);
  const tier = getCurrentTier(points);
  const tierData = LOYALTY_TIERS.find(t => t.id === tier);
  const nextTier = LOYALTY_TIERS.find(t => t.minPoints > points);

  const span = tierData && nextTier ? Math.max(1, nextTier.minPoints - tierData.minPoints) : 1;
  const tierProgress = tierData && nextTier ? ((points - tierData.minPoints) / span) * 100 : 100;

  const monthRow = await db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total
    FROM loyalty_transactions
    WHERE uid = ? AND amount > 0 AND created_at >= datetime('now', '-30 days')
  `).bind(uid).first<{ total: number }>().catch(() => ({ total: 0 }));

  return {
    uid: row.uid as string,
    points,
    tier,
    tierProgress: Math.min(100, Math.max(0, tierProgress)),
    nextTierPoints: nextTier?.minPoints || tierData?.minPoints || 0,
    totalLifetimePoints: Number(row.total_lifetime_points || 0),
    anniversaryStreak: Number(row.anniversary_streak || 0),
    monthlyEarnings: Number(monthRow?.total || 0),
    features: [...(tierData?.features || [])] as string[],
    nextTierName: nextTier?.name || tierData?.name || "Diamond",
  };
}

// Get transaction history
export async function getLoyaltyTransactions(uid: string, limit = 20, offset = 0): Promise<{ transactions: PointTransaction[]; hasMore: boolean }> {
  const db = getDB();

  const result = await db.prepare(`
    SELECT id, uid, amount, type, description, metadata_json, created_at
    FROM loyalty_transactions WHERE uid = ? ORDER BY created_at DESC LIMIT ? OFFSET ?
  `).bind(uid, limit, offset).all<Record<string, unknown>>();

  const transactions = (result.results || []).map(row => {
    let metadata: Record<string, unknown> | undefined;
    if (typeof row.metadata_json === "string" && row.metadata_json) {
      try { metadata = JSON.parse(row.metadata_json) as Record<string, unknown>; } catch { metadata = undefined; }
    }
    return {
      id: row.id as string,
      uid: row.uid as string,
      amount: Number(row.amount),
      type: row.type as PointTransaction["type"],
      description: row.description as string,
      metadata,
      createdAt: row.created_at as string,
    };
  });

  return {
    transactions,
    hasMore: transactions.length === limit,
  };
}

// VIP tier benefits - special features for diamond members
export async function grantVIPBenefits(uid: string): Promise<boolean> {
  const db = getDB();
  const stamp = nowIso();

  // Check if user is diamond tier
  const status = await getLoyaltyStatus(uid);
  if (!status || status.tier !== "diamond") return false;

  // Grant special VIP benefits
  await db.batch([
    // Extra compliments
    db.prepare("UPDATE profiles SET compliments_remaining = COALESCE(compliments_remaining, 0) + 10 WHERE uid = ?")
      .bind(uid),
    // Bonus super likes
    db.prepare("UPDATE profiles SET super_likes_remaining = COALESCE(super_likes_remaining, 0) + 5 WHERE uid = ?")
      .bind(uid),
  ]);

  await createNotification({
    uid,
    category: "gamification",
    kind: "vip_benefits",
    title: "VIP Benefits Unlocked!",
    body: "As a Diamond member, you've received bonus Super Likes and compliments!",
    url: "/loyalty",
    entityType: "loyalty",
    entityId: uid,
    dedupeKey: `vip:${uid}:${stamp}`,
  }).catch(() => {});

  return true;
}

// Anniversary gift calculation
export async function processAnniversaryGift(uid: string): Promise<{ giftType: string; points: number } | null> {
  const db = getDB();
  const stamp = nowIso();

  const profile = await db.prepare("SELECT created_at FROM profiles WHERE uid = ?").bind(uid).first<{ created_at: string }>();
  if (!profile?.created_at) return null;

  const created = new Date(profile.created_at);
  const now = new Date();
  const years = Math.floor((now.getTime() - created.getTime()) / (365.25 * 24 * 60 * 60 * 1000));

  if (years < 1) return null;

  const achievementKey = `anniversary_year_${years}`;
  const claimed = await db.prepare("SELECT id FROM loyalty_achievements WHERE uid = ? AND achievement_key = ?")
    .bind(uid, achievementKey).first<{ id: string }>();
  if (claimed) return null;

  // Anniversary gifts based on membership years
  let giftPoints = 100;
  if (years >= 3) giftPoints = 500;
  if (years >= 5) giftPoints = 1000;
  if (years >= 10) giftPoints = 2500;

  await db.prepare("INSERT INTO loyalty_achievements (id, uid, achievement_key, points_awarded, claimed_at) VALUES (?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), uid, achievementKey, giftPoints, stamp).run();

  await awardLoyaltyPoints(uid, "anniversary", giftPoints, `${years}-year membership anniversary`, { years });

  return { giftType: "anniversary", points: giftPoints };
}

// ---------------------------------------------------------------------------
// HTTP Handlers
// ---------------------------------------------------------------------------

export async function handleLoyaltyStatus(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const status = await getLoyaltyStatus(auth.uid);
  if (!status) return json(c, { points: 0, tier: "bronze", tierProgress: 0, nextTierPoints: 0, totalLifetimePoints: 0, anniversaryStreak: 0, monthlyEarnings: 0, features: [], nextTierName: "Bronze" });
  return json(c, status);
}

export async function handleLoyaltyTransactions(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const limit = Math.min(Math.max(1, parseInt(c.req.query("limit") || "20")), 100);
  const offset = Math.max(0, parseInt(c.req.query("offset") || "0"));
  const result = await getLoyaltyTransactions(auth.uid, limit, offset);
  return json(c, result);
}

export async function handleDailyLogin(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const result = await processDailyLogin(auth.uid);
  return json(c, result);
}

export async function handleClaimAchievement(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as { achievement?: string };
  if (!body.achievement || typeof body.achievement !== "string") return err("achievement is required", 400);

  const result = await claimAchievementBonus(auth.uid, body.achievement);
  return json(c, result);
}

export async function handleAnniversaryGift(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const result = await processAnniversaryGift(auth.uid);
  if (!result) return err("No anniversary gift available.", 404);
  return json(c, result);
}
