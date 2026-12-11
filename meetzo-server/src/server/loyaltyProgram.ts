// Meetzo Loyalty Program Module
// Tiered rewards system, point accumulation, VIP benefits, anniversary gifts

import crypto from "node:crypto";
import { getDB } from "./env.js";
import { nowIso, parseDbTimestamp } from "../shared/common.js";
import { createNotification } from "./notifications.js";

type LoyaltyDatabase = ReturnType<typeof getDB>["raw"];

// Loyalty tiers with progressive benefits
export const LOYALTY_TIERS = [
  { id: "bronze", name: "Bronze", minPoints: 0, multiplier: 1.0, features: ["Profile badges"] },
  { id: "silver", name: "Silver", minPoints: 100, multiplier: 1.2, features: ["Extra boost credits", "Priority matching"] },
  { id: "gold", name: "Gold", minPoints: 500, multiplier: 1.5, features: ["Daily Super Like", "VIP support", "Exclusive events"] },
  { id: "platinum", name: "Platinum", minPoints: 1000, multiplier: 2.0, features: ["Weekly boost", "Free compliments", "Early access features"] },
  { id: "diamond", name: "Diamond", minPoints: 2500, multiplier: 2.5, features: ["Unlimited Super Likes", "Personal matchmaker", "IRL events"] },
] as const;

type LoyaltyTier = typeof LOYALTY_TIERS[number]["id"];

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
  dailyLoginClaimed: boolean;
  nextDailyLoginReward: number;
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

// Call within an immediate transaction so the balance and ledger update together.
function recordLoyaltyAward(
  db: LoyaltyDatabase,
  uid: string,
  type: PointTransaction["type"],
  amount: number,
  description: string,
  stamp: string,
  metadata?: Record<string, unknown>
): { success: boolean; newBalance: number; tier: string } {
  const current = db.prepare<[string], { points: number | null }>(
    "SELECT points FROM loyalty_balances WHERE uid = ?"
  ).get(uid);
  const newBalance = (current?.points ?? 0) + amount;
  const tier = getCurrentTier(newBalance);
  const lifetimeDelta = Math.max(0, amount);

  db.prepare(`
    INSERT INTO loyalty_balances (uid, points, tier, last_points_update, total_lifetime_points, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      points = excluded.points,
      tier = excluded.tier,
      last_points_update = excluded.last_points_update,
      total_lifetime_points = COALESCE(loyalty_balances.total_lifetime_points, 0) + excluded.total_lifetime_points,
      updated_at = excluded.updated_at
  `).run(uid, newBalance, tier, stamp, lifetimeDelta, stamp);
  db.prepare(`
    INSERT INTO loyalty_transactions (id, uid, amount, type, description, metadata_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(crypto.randomUUID(), uid, amount, type, description, metadata ? JSON.stringify(metadata) : null, stamp);

  return { success: true, newBalance, tier };
}

export async function awardLoyaltyPoints(
  uid: string,
  type: PointTransaction["type"],
  amount: number,
  description: string,
  metadata?: Record<string, unknown>
): Promise<{ success: boolean; newBalance: number; tier: string }> {
  const db = getDB().raw;
  return db.transaction(() => recordLoyaltyAward(db, uid, type, amount, description, nowIso(), metadata)).immediate();
}

interface DailyLoginRow {
  last_login_date: string | null;
  anniversary_streak: number | null;
}

function getDailyLoginReward(streak: number): number {
  if (streak === 100) return 1000;
  if (streak % 30 === 0) return 200;
  if (streak % 7 === 0) return 50;
  return 10;
}

function dailyLoginStatus(row: DailyLoginRow | undefined | null, now: Date) {
  const today = now.toISOString().slice(0, 10);
  const yesterday = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
  const dailyLoginClaimed = row?.last_login_date === today;
  const anniversaryStreak = dailyLoginClaimed || row?.last_login_date === yesterday
    ? Math.max(0, row?.anniversary_streak ?? 0)
    : 0;
  return {
    anniversaryStreak,
    dailyLoginClaimed,
    nextDailyLoginReward: dailyLoginClaimed ? 0 : getDailyLoginReward(anniversaryStreak + 1),
  };
}

export async function processDailyLogin(uid: string): Promise<{ streak: number; reward: number; alreadyLoggedIn: boolean }> {
  const db = getDB().raw;
  return db.transaction(() => {
    const now = new Date();
    const stamp = now.toISOString();
    const row = db.prepare<[string], DailyLoginRow>(
      "SELECT last_login_date, anniversary_streak FROM loyalty_balances WHERE uid = ?"
    ).get(uid);
    const status = dailyLoginStatus(row, now);
    if (status.dailyLoginClaimed) {
      return { streak: status.anniversaryStreak, reward: 0, alreadyLoggedIn: true };
    }

    const streak = status.anniversaryStreak + 1;
    const reward = status.nextDailyLoginReward;
    recordLoyaltyAward(db, uid, "daily_login", reward, `Day ${streak} login streak`, stamp);
    db.prepare("UPDATE loyalty_balances SET last_login_date = ?, anniversary_streak = ? WHERE uid = ?")
      .run(stamp.slice(0, 10), streak, uid);
    return { streak, reward, alreadyLoggedIn: false };
  }).immediate();
}

function insertLoyaltyClaim(db: LoyaltyDatabase, uid: string, key: string, amount: number, stamp: string): boolean {
  const result = db.prepare(`
    INSERT INTO loyalty_achievements (id, uid, achievement_key, points_awarded, claimed_at)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT(uid, achievement_key) DO NOTHING
  `).run(crypto.randomUUID(), uid, key, amount, stamp);
  return result.changes > 0;
}

// Claim a one-time bonus for reaching a milestone
export async function claimAchievementBonus(uid: string, achievement: string): Promise<{ claimed: boolean; points: number; reason: string }> {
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

  if (!Object.hasOwn(achievements, achievement)) return { claimed: false, points: 0, reason: "Unknown achievement" };
  const { points, reason } = achievements[achievement];
  const db = getDB().raw;
  return db.transaction(() => {
    const stamp = nowIso();
    if (!insertLoyaltyClaim(db, uid, achievement, points, stamp)) {
      return { claimed: false, points: 0, reason: "Achievement already claimed" };
    }
    recordLoyaltyAward(db, uid, "achievement", points, reason, stamp);
    return { claimed: true, points, reason };
  }).immediate();
}

// Get user's loyalty status
export async function getLoyaltyStatus(uid: string): Promise<LoyaltyBalance> {
  const db = getDB();

  const row = await db.prepare(`
    SELECT points, anniversary_streak, last_login_date, total_lifetime_points
    FROM loyalty_balances WHERE uid = ?
  `).bind(uid).first<DailyLoginRow & { points: number | null; total_lifetime_points: number | null }>();

  const points = row?.points ?? 0;
  const tier = getCurrentTier(points);
  const tierData = LOYALTY_TIERS.find(t => t.id === tier);
  const nextTier = LOYALTY_TIERS.find(t => t.minPoints > points);

  const span = tierData && nextTier ? Math.max(1, nextTier.minPoints - tierData.minPoints) : 1;
  const tierProgress = tierData && nextTier ? ((points - tierData.minPoints) / span) * 100 : 100;

  const monthRow = await db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total
    FROM loyalty_transactions
    WHERE uid = ? AND amount > 0 AND datetime(created_at) >= datetime('now', '-30 days')
  `).bind(uid).first<{ total: number }>().catch(() => ({ total: 0 }));

  return {
    uid,
    points,
    tier,
    tierProgress: Math.min(100, Math.max(0, tierProgress)),
    nextTierPoints: nextTier?.minPoints || tierData?.minPoints || 0,
    totalLifetimePoints: row?.total_lifetime_points ?? 0,
    ...dailyLoginStatus(row, new Date()),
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
    FROM loyalty_transactions WHERE uid = ? ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?
  `).bind(uid, limit + 1, offset).all<Record<string, unknown>>();

  const rows = result.results;
  const transactions = rows.slice(0, limit).map(row => {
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
    hasMore: rows.length > limit,
  };
}

// VIP tier benefits - special features for diamond members
export async function grantVIPBenefits(uid: string): Promise<boolean> {
  const db = getDB();
  const stamp = nowIso();

  // Check if user is diamond tier
  const status = await getLoyaltyStatus(uid);
  if (status.tier !== "diamond") return false;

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
  const db = getDB().raw;
  return db.transaction(() => {
    const now = new Date();
    const profile = db.prepare<[string], { created_at: string }>("SELECT created_at FROM profiles WHERE uid = ?").get(uid);
    const createdAt = parseDbTimestamp(profile?.created_at);
    if (!Number.isFinite(createdAt)) return null;

    const anniversary = new Date(createdAt);
    let years = now.getUTCFullYear() - anniversary.getUTCFullYear();
    anniversary.setUTCFullYear(now.getUTCFullYear());
    if (anniversary.getTime() > now.getTime()) years--;
    if (years < 1) return null;

    let points = 100;
    if (years >= 10) points = 2500;
    else if (years >= 5) points = 1000;
    else if (years >= 3) points = 500;

    const stamp = now.toISOString();
    if (!insertLoyaltyClaim(db, uid, `anniversary_year_${years}`, points, stamp)) return null;
    recordLoyaltyAward(db, uid, "anniversary", points, `${years}-year membership anniversary`, stamp, { years });
    return { giftType: "anniversary", points };
  }).immediate();
}
