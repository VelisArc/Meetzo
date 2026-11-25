// Meetzo Gamification Module
// Achievements, challenges, streaks, leaderboards, badges, virtual economy

import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;

// ---------------------------------------------------------------------------
// Achievements
// ---------------------------------------------------------------------------

export async function handleGetAchievements(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const category = c.req.query("category");
  const includeHidden = c.req.query("include_hidden") === "true";

  let sql = "SELECT * FROM achievements WHERE is_active = 1";
  const params: unknown[] = [];

  if (category) { sql += " AND category = ?"; params.push(category); }
  if (!includeHidden) { sql += " AND is_hidden = 0"; }

  sql += " ORDER BY category, tier, display_order";

  const achievements = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  // Get user's earned achievements
  const earned = await getDB().prepare("SELECT achievement_id, earned_at, progress_json FROM user_achievements WHERE uid = ?").bind(auth.uid).all<{ achievement_id: string; earned_at: string; progress_json: string }>();
  const earnedMap = new Map<string, { earnedAt: string; progress: unknown }>((earned.results || []).map(e => [e.achievement_id, { earnedAt: e.earned_at, progress: JSON.parse(e.progress_json) }] as const));

  return json({
    achievements: (achievements.results || []).map(a => ({
      ...a,
      criteria: JSON.parse(a.criteria_json as string),
      reward: JSON.parse(a.reward_json as string),
      prerequisites: JSON.parse(a.prerequisite_achievement_ids_json as string),
      earned: earnedMap.has(String(a.id)) ? earnedMap.get(String(a.id)) : null
    }))
  });
}

export async function handleGetUserAchievements(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const targetUid = c.req.query("uid") || auth.uid;

  const achievements = await getDB().prepare(`
    SELECT ua.*, a.name, a.description, a.icon, a.category, a.tier, a.xp_reward, a.coin_reward
    FROM user_achievements ua
    JOIN achievements a ON a.id = ua.achievement_id
    WHERE ua.uid = ?
    ORDER BY ua.earned_at DESC
  `).bind(targetUid).all<Record<string, unknown>>();

  return json({ achievements: achievements.results || [] });
}

// ---------------------------------------------------------------------------
// Challenges
// ---------------------------------------------------------------------------

export async function handleGetChallenges(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const type = c.req.query("type");
  const category = c.req.query("category");
  const now = nowIso();

  let sql = "SELECT * FROM challenges WHERE is_active = 1 AND starts_at <= ? AND ends_at >= ?";
  const params: unknown[] = [now, now];

  if (type) { sql += " AND type = ?"; params.push(type); }
  if (category) { sql += " AND category = ?"; params.push(category); }

  sql += " ORDER BY type, starts_at";

  const challenges = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  // Get user progress
  const challengeIds = (challenges.results || []).map(c => c.id);
  let progressMap = new Map();
  if (challengeIds.length > 0) {
    const progress = await getDB().prepare(`SELECT * FROM user_challenge_progress WHERE uid = ? AND challenge_id IN (${challengeIds.map(() => '?').join(',')})`).bind(auth.uid, ...challengeIds).all<Record<string, unknown>>();
    progressMap = new Map(progress.results?.map(p => [p.challenge_id, p]) || []);
  }

  return json({
    challenges: (challenges.results || []).map(c => ({
      ...c,
      criteria: JSON.parse(c.criteria_json as string),
      reward: JSON.parse(c.reward_json as string),
      progress: progressMap.get(c.id) || { progress: 0, completions: 0 }
    }))
  });
}

export async function handleClaimChallengeReward(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const challengeId = c.req.param("challengeId");

  const challenge = await getDB().prepare("SELECT * FROM challenges WHERE id = ? AND is_active = 1").bind(challengeId).first<Record<string, unknown>>();
  if (!challenge) return err("Challenge not found", 404);

  const progress = await getDB().prepare("SELECT * FROM user_challenge_progress WHERE uid = ? AND challenge_id = ?").bind(auth.uid, challengeId).first<Record<string, unknown>>();
  if (!progress) return err("Challenge not started", 400);

  const criteria = JSON.parse(challenge.criteria_json as string);
  const requiredProgress = criteria.count || 1;
  const currentProgress = progress.progress as number;
  const completions = progress.completions as number;
  const maxCompletions = challenge.max_completions as number || 1;

  if (currentProgress < requiredProgress) return err("Challenge not completed", 400);
  if (completions >= maxCompletions) return err("Challenge already claimed max times", 400);

  const claimedRewards = JSON.parse(progress.claimed_rewards_json as string || '[]');
  const rewardKey = `${completions}`;
  if (claimedRewards.includes(rewardKey)) return err("Reward already claimed", 409);

  // Grant rewards
  const reward = JSON.parse(challenge.reward_json as string);
  const xpReward = challenge.xp_reward as number;
  const coinReward = challenge.coin_reward as number;
  if (reward.virtual_gift) {
    const gift = await getDB().prepare("SELECT id FROM virtual_gifts WHERE id = ? AND is_active = 1").bind(reward.virtual_gift).first<{ id: string }>();
    if (!gift) return err("The configured challenge gift is unavailable", 503);
  }

  // Update progress
  await getDB().prepare(`
    UPDATE user_challenge_progress
    SET completions = completions + 1, last_completed_at = ?, claimed_rewards_json = ?, updated_at = ?
    WHERE uid = ? AND challenge_id = ?
  `).bind(nowIso(), JSON.stringify([...claimedRewards, rewardKey]), nowIso(), auth.uid, challengeId).run();

  // Grant XP and coins
  if (xpReward > 0) await grantXP(auth.uid, xpReward);
  if (coinReward > 0) await grantCoins(auth.uid, coinReward, `challenge_reward:${challengeId}`);

  // Grant other rewards (virtual gifts, etc.)
  if (reward.virtual_gift) {
    await grantVirtualGift(auth.uid, reward.virtual_gift);
  }

  return json({ ok: true, rewards: { xp: xpReward, coins: coinReward, ...reward } });
}

// ---------------------------------------------------------------------------
// Streaks
// ---------------------------------------------------------------------------

export async function handleGetStreaks(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const targetUid = c.req.query("uid") || auth.uid;

  const streaks = await getDB().prepare("SELECT * FROM user_streaks WHERE uid = ?").bind(targetUid).first<Record<string, unknown>>();

  if (!streaks) {
    // Initialize streaks
    await getDB().prepare(`
      INSERT INTO user_streaks (uid, login_streak, login_streak_best, swipe_streak, swipe_streak_best, chat_streak, chat_streak_best, match_streak, match_streak_best, event_streak, event_streak_best, total_xp, level, xp_to_next_level, updated_at)
      VALUES (?, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1000, ?)
    `).bind(targetUid, nowIso()).run();

    return json({ streaks: { login_streak: 0, login_streak_best: 0, swipe_streak: 0, swipe_streak_best: 0, chat_streak: 0, chat_streak_best: 0, match_streak: 0, match_streak_best: 0, event_streak: 0, event_streak_best: 0, total_xp: 0, level: 1, xp_to_next_level: 1000 } });
  }

  return json({ streaks });
}

export async function handleUpdateStreak(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as { type: 'login' | 'swipe' | 'chat' | 'match' | 'event' };
  const { type } = body;

  if (!['login', 'swipe', 'chat', 'match', 'event'].includes(type)) return err("Invalid streak type", 400);

  const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  const streakField = `${type}_streak`;
  const bestField = `${type}_streak_best`;
  const lastDateField = `last_${type}_date`;

  await ensureUserStreaks(auth.uid);
  const streaks = await getDB().prepare("SELECT * FROM user_streaks WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>();
  if (!streaks) return err("Streaks not initialized", 404);

  const lastDate = streaks[lastDateField] as string;
  const currentStreak = streaks[streakField] as number;
  const bestStreak = streaks[bestField] as number;

  let newStreak = currentStreak;
  if (lastDate === today) {
    // Already updated today
    return json({ streaks: { [streakField]: currentStreak, [bestField]: bestStreak, alreadyUpdated: true } });
  } else if (lastDate === new Date(Date.now() - 86400000).toISOString().slice(0, 10)) {
    // Consecutive day
    newStreak = currentStreak + 1;
  } else {
    // Streak broken
    newStreak = 1;
  }

  const newBest = Math.max(bestStreak, newStreak);

  await getDB().prepare(`
    UPDATE user_streaks
    SET ${streakField} = ?, ${bestField} = ?, ${lastDateField} = ?, updated_at = ?
    WHERE uid = ?
  `).bind(newStreak, newBest, today, nowIso(), auth.uid).run();

  // Check for streak achievements
  await checkStreakAchievements(auth.uid, type, newStreak);

  return json({ streaks: { [streakField]: newStreak, [bestField]: newBest } });
}

// ---------------------------------------------------------------------------
// Badges
// ---------------------------------------------------------------------------

export async function handleGetBadges(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const category = c.req.query("category");

  let sql = "SELECT * FROM badges WHERE is_active = 1";
  const params: unknown[] = [];

  if (category) { sql += " AND category = ?"; params.push(category); }

  sql += " ORDER BY category, rarity, display_priority DESC";

  const badges = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  // Get user's badges
  const targetUid = c.req.query("uid") || auth.uid;
  const userBadges = await getDB().prepare("SELECT badge_id, is_displayed, display_order, earned_at, expires_at FROM user_badges WHERE uid = ?").bind(targetUid).all<Record<string, unknown>>();
  const userBadgeMap = new Map(userBadges.results?.map(b => [b.badge_id, b]) || []);

  return json({
    badges: (badges.results || []).map(b => ({
      ...b,
      owned: userBadgeMap.has(b.id),
      ...(userBadgeMap.get(b.id) || {})
    }))
  });
}

export async function handleSetDisplayedBadges(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as { badgeIds: string[] };
  const { badgeIds } = body;

  if (!Array.isArray(badgeIds)) return err("badgeIds must be array", 400);
  if (badgeIds.length > 6) return err("Maximum 6 badges can be displayed", 400);

  // Verify ownership
  const owned = await getDB().prepare(`SELECT badge_id FROM user_badges WHERE uid = ? AND badge_id IN (${badgeIds.map(() => '?').join(',')})`).bind(auth.uid, ...badgeIds).all<{ badge_id: string }>();
  if (owned.results?.length !== badgeIds.length) return err("Some badges not owned", 400);

  // Update display status
  await getDB().prepare("UPDATE user_badges SET is_displayed = 0 WHERE uid = ?").bind(auth.uid).run();

  for (let i = 0; i < badgeIds.length; i++) {
    await getDB().prepare("UPDATE user_badges SET is_displayed = 1, display_order = ? WHERE uid = ? AND badge_id = ?").bind(i, auth.uid, badgeIds[i]).run();
  }

  return json({ ok: true });
}

// ---------------------------------------------------------------------------
// Virtual Economy: Wallet
// ---------------------------------------------------------------------------

export async function handleGetWallet(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const targetUid = c.req.query("uid") || auth.uid;
  const isOwn = targetUid === auth.uid;

  let wallet = await getDB().prepare("SELECT * FROM user_wallets WHERE uid = ?").bind(targetUid).first<Record<string, unknown>>();

  if (!wallet) {
    // Initialize wallet
    await ensureUserWallet(targetUid);
    wallet = await getDB().prepare("SELECT * FROM user_wallets WHERE uid = ?").bind(targetUid).first<Record<string, unknown>>();
  }
  if (!wallet) {
    return err("Wallet could not be initialized", 503);
  }

  // Don't show detailed transaction history to other users
  let transactions: Record<string, unknown>[] = [];
  if (isOwn) {
    transactions = (await getDB().prepare("SELECT * FROM wallet_transactions WHERE uid = ? ORDER BY created_at DESC LIMIT 50").bind(targetUid).all<Record<string, unknown>>()).results || [];
  }

  return json({
    wallet: {
      ...wallet,
      transactions: isOwn ? transactions : undefined
    }
  });
}

export async function handleClaimDailyBonus(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  await ensureUserWallet(auth.uid);
  const wallet = await getDB().prepare("SELECT * FROM user_wallets WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>();
  if (!wallet) return err("Wallet not found", 404);

  const today = new Date().toISOString().slice(0, 10);
  const lastBonus = wallet.last_daily_bonus_at as string;

  if (lastBonus === today) return err("Daily bonus already claimed", 409);

  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const streak = lastBonus === yesterday ? (wallet.daily_bonus_streak as number) + 1 : 1;

  // Calculate bonus (base + streak bonus, capped)
  const baseBonus = 50;
  const streakBonus = Math.min(streak * 10, 200); // max 200 streak bonus
  const totalBonus = baseBonus + streakBonus;

  // Reserve today's claim atomically so parallel requests cannot pay it twice.
  const claimed = await getDB().prepare(`
    UPDATE user_wallets
    SET last_daily_bonus_at = ?, daily_bonus_streak = ?, updated_at = ?
    WHERE uid = ? AND (last_daily_bonus_at IS NULL OR last_daily_bonus_at <> ?)
  `).bind(today, streak, nowIso(), auth.uid, today).run();
  if (Number(claimed.meta?.changes ?? 0) === 0) return err("Daily bonus already claimed", 409);

  // Grant coins
  await grantCoins(auth.uid, totalBonus, 'daily_bonus');

  return json({ bonus: totalBonus, streak, baseBonus, streakBonus });
}

// ---------------------------------------------------------------------------
// Shop
// ---------------------------------------------------------------------------

export async function handleGetShopItems(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const category = c.req.query("category");

  let sql = "SELECT * FROM shop_items WHERE is_active = 1";
  const params: unknown[] = [];

  if (category) { sql += " AND category = ?"; params.push(category); }

  sql += " ORDER BY category, sort_order, coin_price";

  const items = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  // Get user's purchase status for limited items
  const itemIds = (items.results || []).map(i => i.id);
  let purchases = new Map();
  if (itemIds.length > 0) {
    const userPurchases = await getDB().prepare(`SELECT shop_item_id, quantity, status, expires_at FROM user_purchases WHERE uid = ? AND shop_item_id IN (${itemIds.map(() => '?').join(',')}) AND status = 'completed'`).bind(auth.uid, ...itemIds).all<Record<string, unknown>>();
    purchases = new Map(userPurchases.results?.map(p => [p.shop_item_id, p]) || []);
  }

  return json({
    items: (items.results || []).map(i => ({
      ...i,
      effect: JSON.parse(i.effect_json as string),
      purchase: purchases.get(i.id) || null
    }))
  });
}

export async function handlePurchaseShopItem(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as { itemId: string; quantity?: number; currency: 'coins' | 'gems' };
  const { itemId, quantity = 1, currency } = body;

  if (typeof itemId !== "string" || !itemId || !Number.isInteger(quantity) || quantity < 1 || quantity > 10) return err("Invalid item or quantity", 400);
  if (currency !== "coins" && currency !== "gems") return err("Invalid currency", 400);

  const item = await getDB().prepare("SELECT * FROM shop_items WHERE id = ? AND is_active = 1").bind(itemId).first<Record<string, unknown>>();
  if (!item) return err("Item not found", 404);

  if (item.is_premium_only) {
    const profile = await getDB().prepare("SELECT premium_status FROM profiles WHERE uid = ?").bind(auth.uid).first<{ premium_status: string }>();
    if (!profile || profile.premium_status !== 'active') return err("Premium required", 403);
  }

  if (item.max_per_user) {
    const existing = await getDB().prepare("SELECT SUM(quantity) as total FROM user_purchases WHERE uid = ? AND shop_item_id = ? AND status = 'completed'").bind(auth.uid, itemId).first<{ total: number }>();
    if ((existing?.total || 0) + quantity > (item.max_per_user as number)) return err("Purchase limit reached", 400);
  }

  const effect = JSON.parse(item.effect_json as string) as Record<string, unknown>;
  if (typeof effect.type === "string" && !["profile_boost", "super_likes", "premium_time"].includes(effect.type)) {
    return err("This shop item's effect is not configured", 503);
  }

  const price = currency === 'coins' ? (item.coin_price as number) : (item.gem_price as number);
  if (!Number.isSafeInteger(price) || price <= 0) return err("Item not purchasable with this currency", 400);
  const totalPrice = price * quantity;

  const wallet = await getDB().prepare("SELECT coins_balance, gems_balance FROM user_wallets WHERE uid = ?").bind(auth.uid).first<{ coins_balance: number; gems_balance: number }>();
  if (!wallet) return err("Wallet not found", 404);

  const balance = currency === 'coins' ? wallet.coins_balance : wallet.gems_balance;
  if (balance < totalPrice) return err("Insufficient balance", 402);

  // Keep concurrent purchases from spending the same balance twice.
  const balanceColumn = currency === 'coins' ? "coins_balance" : "gems_balance";
  const spentColumn = currency === 'coins' ? "total_coins_spent" : "total_gems_spent";
  const debit = await getDB().prepare(`UPDATE user_wallets SET ${balanceColumn} = ${balanceColumn} - ?, ${spentColumn} = ${spentColumn} + ? WHERE uid = ? AND ${balanceColumn} >= ?`)
    .bind(totalPrice, totalPrice, auth.uid, totalPrice).run();
  if (Number(debit.meta?.changes ?? 0) === 0) return err("Insufficient balance", 402);
  const updatedWallet = await getDB().prepare(`SELECT ${balanceColumn} AS balance FROM user_wallets WHERE uid = ?`).bind(auth.uid).first<{ balance: number }>();
  if (!updatedWallet) return err("Wallet not found", 404);

  // Record transaction
  await getDB().prepare(`
    INSERT INTO wallet_transactions (id, uid, type, currency, amount, balance_after, description, reference_id, reference_type, created_at)
    VALUES (?, ?, 'spend', ?, ?, ?, ?, ?, 'purchase', ?)
  `).bind(crypto.randomUUID(), auth.uid, currency, -totalPrice, updatedWallet.balance, `Purchased ${item.name}`, itemId, nowIso()).run();

  // Create purchase record
  const purchaseId = crypto.randomUUID();
  const durationDays = Number(item.duration_days || 0);
  const expiresAt = durationDays > 0 ? new Date(Date.now() + durationDays * 86400000).toISOString() : null;

  await getDB().prepare(`
    INSERT INTO user_purchases (id, uid, shop_item_id, quantity, currency, amount_paid, status, expires_at, activated_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?)
  `).bind(purchaseId, auth.uid, itemId, quantity, currency, totalPrice, expiresAt, nowIso(), nowIso()).run();

  // Apply effect immediately for instant items
  if (effect.type && !item.duration_days) {
    await applyItemEffect(auth.uid, effect, quantity);
  }

  return json({ purchase: { id: purchaseId, itemId, quantity, currency, totalPrice, expiresAt } });
}

// ---------------------------------------------------------------------------
// Leaderboards
// ---------------------------------------------------------------------------

export async function handleGetLeaderboards(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const period = c.req.query("period") || "weekly";

  const leaderboards = await getDB().prepare("SELECT * FROM leaderboards WHERE is_active = 1 AND period = ? ORDER BY created_at").bind(period).all<Record<string, unknown>>();

  const results = [];
  for (const lb of leaderboards.results || []) {
    const entries = await getDB().prepare(`
      SELECT le.*, p.full_name, p.photos, p.verified
      FROM leaderboard_entries le
      JOIN profiles p ON p.uid = le.uid
      WHERE le.leaderboard_id = ?
      ORDER BY le.rank
      LIMIT 100
    `).bind(lb.id).all<Record<string, unknown>>();

    // Find user's rank
    const userEntry = await getDB().prepare("SELECT rank, score FROM leaderboard_entries WHERE leaderboard_id = ? AND uid = ?").bind(lb.id, auth.uid).first<{ rank: number; score: number }>();

    results.push({
      ...lb,
      entries: entries.results || [],
      userRank: userEntry || null
    });
  }

  return json({ leaderboards: results });
}

// ---------------------------------------------------------------------------
// Rewards Catalog
// ---------------------------------------------------------------------------

export async function handleGetRewards(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const rewards = await getDB().prepare("SELECT * FROM rewards_catalog WHERE is_active = 1 ORDER BY type, cost_xp, cost_coins").all<Record<string, unknown>>();

  // Get claimed status
  const rewardIds = (rewards.results || []).map(r => r.id);
  let claimed = new Set();
  if (rewardIds.length > 0) {
    const claimedRewards = await getDB().prepare(`SELECT reward_id FROM user_claimed_rewards WHERE uid = ? AND reward_id IN (${rewardIds.map(() => '?').join(',')})`).bind(auth.uid, ...rewardIds).all<{ reward_id: string }>();
    claimed = new Set(claimedRewards.results?.map(r => r.reward_id) || []);
  }

  return json({
    rewards: (rewards.results || []).map(r => ({
      ...r,
      rewardData: JSON.parse(r.reward_data_json as string),
      claimed: claimed.has(r.id)
    }))
  });
}

export async function handleClaimReward(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const rewardId = c.req.param("rewardId");

  const reward = await getDB().prepare("SELECT * FROM rewards_catalog WHERE id = ? AND is_active = 1").bind(rewardId).first<Record<string, unknown>>();
  if (!reward) return err("Reward not found", 404);

  const rewardType = String(reward.type || "");
  if (!isSupportedRewardType(rewardType)) return err("This reward type is not configured", 503);
  let rewardData: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(String(reward.reward_data_json || "{}"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return err("Reward configuration is invalid", 500);
    rewardData = parsed as Record<string, unknown>;
  } catch {
    return err("Reward configuration is invalid", 500);
  }
  const rewardConfigError = await validateRewardConfiguration(rewardType, rewardData);
  if (rewardConfigError) return err(rewardConfigError.message, rewardConfigError.status);

  // Check if already claimed
  const existing = await getDB().prepare("SELECT * FROM user_claimed_rewards WHERE uid = ? AND reward_id = ?").bind(auth.uid, rewardId).first<Record<string, unknown>>();
  if (existing) return err("Already claimed", 409);

  // Check per-user limit
  if (reward.per_user_limit) {
    const count = await getDB().prepare("SELECT COUNT(*) as cnt FROM user_claimed_rewards WHERE uid = ? AND reward_id = ?").bind(auth.uid, rewardId).first<{ cnt: number }>();
    if ((count?.cnt || 0) >= (reward.per_user_limit as number)) return err("Claim limit reached", 400);
  }

  // Check stock
  if (reward.stock) {
    const claimed = await getDB().prepare("SELECT COUNT(*) as cnt FROM user_claimed_rewards WHERE reward_id = ?").bind(rewardId).first<{ cnt: number }>();
    if ((claimed?.cnt || 0) >= (reward.stock as number)) return err("Out of stock", 400);
  }

  // Check costs
  const costXp = reward.cost_xp as number;
  const costCoins = reward.cost_coins as number;
  const costGems = reward.cost_gems as number;
  if ([costXp, costCoins, costGems].some((cost) => !Number.isSafeInteger(cost) || cost < 0)) return err("Reward cost configuration is invalid", 500);

  if (costXp > 0) {
    const streaks = await getDB().prepare("SELECT total_xp FROM user_streaks WHERE uid = ?").bind(auth.uid).first<{ total_xp: number }>();
    if (!streaks || (streaks.total_xp || 0) < costXp) return err("Insufficient XP", 402);
  }
  if (costCoins > 0) {
    const wallet = await getDB().prepare("SELECT coins_balance FROM user_wallets WHERE uid = ?").bind(auth.uid).first<{ coins_balance: number }>();
    if (!wallet || (wallet.coins_balance || 0) < costCoins) return err("Insufficient coins", 402);
  }
  if (costGems > 0) {
    const wallet = await getDB().prepare("SELECT gems_balance FROM user_wallets WHERE uid = ?").bind(auth.uid).first<{ gems_balance: number }>();
    if (!wallet || (wallet.gems_balance || 0) < costGems) return err("Insufficient gems", 402);
  }

  // Deduct costs
  if (costXp > 0) await deductXP(auth.uid, costXp);
  if (costCoins > 0) await getDB().prepare("UPDATE user_wallets SET coins_balance = coins_balance - ?, total_coins_spent = total_coins_spent + ? WHERE uid = ?").bind(costCoins, costCoins, auth.uid).run();
  if (costGems > 0) await getDB().prepare("UPDATE user_wallets SET gems_balance = gems_balance - ?, total_gems_spent = total_gems_spent + ? WHERE uid = ?").bind(costGems, costGems, auth.uid).run();

  // Record claim
  await getDB().prepare(`
    INSERT INTO user_claimed_rewards (uid, reward_id, claimed_at, cost_paid_json)
    VALUES (?, ?, ?, ?)
  `).bind(auth.uid, rewardId, nowIso(), JSON.stringify({ xp: costXp, coins: costCoins, gems: costGems })).run();

  // Grant reward
  await grantReward(auth.uid, rewardType, rewardData);

  return json({ ok: true, reward: rewardData });
}

// ---------------------------------------------------------------------------
// Seasons / Battle Pass
// ---------------------------------------------------------------------------

export async function handleGetCurrentSeason(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const now = nowIso();
  const season = await getDB().prepare("SELECT * FROM seasons WHERE is_active = 1 AND starts_at <= ? AND ends_at >= ? ORDER BY starts_at DESC LIMIT 1").bind(now, now).first<Record<string, unknown>>();

  if (!season) return json({ season: null });

  const progress = await getDB().prepare("SELECT * FROM user_season_progress WHERE uid = ? AND season_id = ?").bind(auth.uid, season.id).first<Record<string, unknown>>();

  return json({
    season: {
      ...season,
      battlePassTiers: JSON.parse(season.battle_pass_tiers_json as string),
      progress: progress || { tier: 0, xp: 0, hasPremiumPass: 0, claimedTiers: [] }
    }
  });
}

export async function handlePurchaseSeasonPass(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const seasonId = c.req.param("seasonId");

  const season = await getDB().prepare("SELECT * FROM seasons WHERE id = ? AND is_active = 1").bind(seasonId).first<Record<string, unknown>>();
  if (!season) return err("Season not found", 404);

  const progress = await getDB().prepare("SELECT * FROM user_season_progress WHERE uid = ? AND season_id = ?").bind(auth.uid, seasonId).first<Record<string, unknown>>();
  if (progress && progress.has_premium_pass) return err("Already have premium pass", 409);

  let tiers: Array<{ premium_reward?: Record<string, unknown> }>;
  try {
    const parsed: unknown = JSON.parse(String(season.battle_pass_tiers_json || "[]"));
    if (!Array.isArray(parsed)) return err("Season reward configuration is invalid", 500);
    tiers = parsed as Array<{ premium_reward?: Record<string, unknown> }>;
  } catch {
    return err("Season reward configuration is invalid", 500);
  }
  const currentTier = Math.max(0, Math.floor(Number(progress?.tier || 0)));
  const premiumRewards: Array<{ type: string; data: Record<string, unknown> }> = [];
  for (const tier of tiers.slice(0, currentTier + 1)) {
    if (!tier?.premium_reward) continue;
    const type = typeof tier.premium_reward.type === "string" ? tier.premium_reward.type : "";
    const rawData = tier.premium_reward.data;
    const data = rawData && typeof rawData === "object" && !Array.isArray(rawData)
      ? rawData as Record<string, unknown>
      : tier.premium_reward;
    if (!isSupportedRewardType(type)) return err("This season contains a reward type that is not configured", 503);
    const rewardConfigError = await validateRewardConfiguration(type, data);
    if (rewardConfigError) return err(rewardConfigError.message, rewardConfigError.status);
    premiumRewards.push({ type, data });
  }

  const wallet = await getDB().prepare("SELECT gems_balance FROM user_wallets WHERE uid = ?").bind(auth.uid).first<{ gems_balance: number }>();
  if (!wallet || (wallet.gems_balance || 0) < (season.premium_price_gems as number)) return err("Insufficient gems", 402);

  // Deduct gems
  const price = Number(season.premium_price_gems);
  if (!Number.isSafeInteger(price) || price < 0) return err("Season price is invalid", 500);
  const debit = await getDB().prepare("UPDATE user_wallets SET gems_balance = gems_balance - ?, total_gems_spent = total_gems_spent + ? WHERE uid = ? AND gems_balance >= ?").bind(price, price, auth.uid, price).run();
  if (Number(debit.meta?.changes ?? 0) === 0) return err("Insufficient gems", 402);
  const updatedWallet = await getDB().prepare("SELECT gems_balance FROM user_wallets WHERE uid = ?").bind(auth.uid).first<{ gems_balance: number }>();
  if (!updatedWallet) return err("Wallet not found", 404);

  // Record transaction
  await getDB().prepare(`
    INSERT INTO wallet_transactions (id, uid, type, currency, amount, balance_after, description, reference_id, reference_type, created_at)
    VALUES (?, ?, 'spend', 'gems', ?, ?, ?, ?, 'season_pass', ?)
  `).bind(crypto.randomUUID(), auth.uid, -price, updatedWallet.gems_balance, `Season pass: ${season.name}`, seasonId, nowIso()).run();

  // Grant premium pass
  if (progress) {
    await getDB().prepare("UPDATE user_season_progress SET has_premium_pass = 1, updated_at = ? WHERE uid = ? AND season_id = ?").bind(nowIso(), auth.uid, seasonId).run();
  } else {
    await getDB().prepare("INSERT INTO user_season_progress (uid, season_id, tier, xp, has_premium_pass, claimed_tiers_json, weekly_challenges_completed, updated_at) VALUES (?, ?, 0, 0, 1, '[]', 0, ?)").bind(auth.uid, seasonId, nowIso()).run();
  }

  // Grant immediate premium rewards for current tier
  for (const reward of premiumRewards) await grantReward(auth.uid, reward.type, reward.data);

  return json({ ok: true });
}

// ---------------------------------------------------------------------------
// Helper Functions
// ---------------------------------------------------------------------------

async function grantXP(uid: string, amount: number): Promise<void> {
  if (!Number.isSafeInteger(amount) || amount <= 0) return;
  await ensureUserStreaks(uid);
  const streaks = await getDB().prepare("SELECT total_xp, level, xp_to_next_level FROM user_streaks WHERE uid = ?").bind(uid).first<{ total_xp: number; level: number; xp_to_next_level: number }>();
  if (!streaks) return;

  let newXp = (streaks.total_xp || 0) + amount;
  let newLevel = streaks.level || 1;
  let xpToNext = streaks.xp_to_next_level || 1000;

  // Level up logic
  while (newXp >= xpToNext) {
    newXp -= xpToNext;
    newLevel++;
    xpToNext = Math.floor(xpToNext * 1.5); // Increasing XP requirement
  }

  await getDB().prepare("UPDATE user_streaks SET total_xp = ?, level = ?, xp_to_next_level = ?, updated_at = ? WHERE uid = ?").bind(newXp, newLevel, xpToNext, nowIso(), uid).run();
}

async function deductXP(uid: string, amount: number): Promise<void> {
  if (!Number.isSafeInteger(amount) || amount <= 0) return;
  await ensureUserStreaks(uid);
  const streaks = await getDB().prepare("SELECT total_xp, level, xp_to_next_level FROM user_streaks WHERE uid = ?").bind(uid).first<{ total_xp: number; level: number; xp_to_next_level: number }>();
  if (!streaks) return;

  let remaining = amount;
  let newXp = Math.max(0, Math.floor(streaks.total_xp || 0));
  let newLevel = Math.max(1, Math.floor(streaks.level || 1));
  let xpToNext = Math.max(1, Math.floor(streaks.xp_to_next_level || 1000));

  // `total_xp` stores progress within the current level. If a deduction
  // exceeds that progress, step down and begin from the previous level's cap.
  while (newLevel > 1 && remaining > newXp) {
    remaining -= newXp;
    newLevel--;
    xpToNext = Math.max(1, Math.floor(xpToNext / 1.5));
    newXp = xpToNext;
  }
  newXp = Math.max(0, newXp - remaining);

  await getDB().prepare("UPDATE user_streaks SET total_xp = ?, level = ?, xp_to_next_level = ?, updated_at = ? WHERE uid = ?").bind(newXp, newLevel, xpToNext, nowIso(), uid).run();
}

async function grantCoins(uid: string, amount: number, reference: string): Promise<void> {
  if (!Number.isSafeInteger(amount) || amount <= 0) return;
  await ensureUserWallet(uid);
  const wallet = await getDB().prepare("SELECT coins_balance FROM user_wallets WHERE uid = ?").bind(uid).first<{ coins_balance: number }>();
  if (!wallet) return;

  const newBalance = (wallet.coins_balance || 0) + amount;
  await getDB().prepare("UPDATE user_wallets SET coins_balance = ?, total_coins_earned = total_coins_earned + ?, updated_at = ? WHERE uid = ?").bind(newBalance, amount, nowIso(), uid).run();

  await getDB().prepare(`
    INSERT INTO wallet_transactions (id, uid, type, currency, amount, balance_after, description, reference_id, reference_type, created_at)
    VALUES (?, ?, 'earn', 'coins', ?, ?, ?, ?, 'grant', ?)
  `).bind(crypto.randomUUID(), uid, amount, newBalance, `Earned ${amount} coins`, reference, nowIso()).run();
}

async function grantVirtualGift(uid: string, giftId: string): Promise<void> {
  if (typeof giftId !== "string" || !giftId) throw new Error("Invalid virtual gift ID");
  const gift = await getDB().prepare("SELECT id FROM virtual_gifts WHERE id = ? AND is_active = 1").bind(giftId).first<{ id: string }>();
  if (!gift) throw new Error("Virtual gift is unavailable");
  await getDB().prepare(`
    INSERT INTO user_virtual_gift_inventory (uid, gift_id, quantity, updated_at)
    VALUES (?, ?, 1, ?)
    ON CONFLICT(uid, gift_id) DO UPDATE SET quantity = user_virtual_gift_inventory.quantity + 1, updated_at = excluded.updated_at
  `).bind(uid, giftId, nowIso()).run();
}

const SUPPORTED_REWARD_TYPES = new Set([
  "virtual_gift", "profile_badge", "premium_trial", "boost", "coins", "gems", "super_likes", "experience",
]);

function isSupportedRewardType(type: string): boolean {
  return SUPPORTED_REWARD_TYPES.has(type);
}

async function validateRewardConfiguration(type: string, data: Record<string, unknown>): Promise<{ message: string; status: number } | null> {
  if (!isSupportedRewardType(type)) return { message: "This reward type is not configured", status: 503 };
  if (type === "virtual_gift") {
    const gift = typeof data.giftId === "string"
      ? await getDB().prepare("SELECT id FROM virtual_gifts WHERE id = ? AND is_active = 1").bind(data.giftId).first<{ id: string }>()
      : null;
    if (!gift) return { message: "The configured reward gift is unavailable", status: 503 };
  } else if (type === "profile_badge") {
    const badge = typeof data.badgeId === "string"
      ? await getDB().prepare("SELECT id FROM badges WHERE id = ?").bind(data.badgeId).first<{ id: string }>()
      : null;
    if (!badge) return { message: "The configured reward badge is unavailable", status: 503 };
  } else if (["coins", "gems", "experience"].includes(type)) {
    const amount = Number(data.amount);
    if (!Number.isSafeInteger(amount) || amount <= 0) return { message: "Reward amount is invalid", status: 500 };
  } else if (type === "super_likes") {
    const count = Number(data.count ?? 1);
    if (!Number.isSafeInteger(count) || count <= 0 || count > 500) return { message: "Super-like reward amount is invalid", status: 500 };
  } else if (type === "premium_trial") {
    const days = Number(data.days ?? 7);
    if (!Number.isSafeInteger(days) || days <= 0 || days > 365) return { message: "Premium trial duration is invalid", status: 500 };
  } else if (type === "boost") {
    const hours = Number(data.hours ?? 24);
    if (!Number.isSafeInteger(hours) || hours <= 0 || hours > 720) return { message: "Boost duration is invalid", status: 500 };
  }
  return null;
}

async function ensureUserWallet(uid: string): Promise<void> {
  await getDB().prepare("INSERT OR IGNORE INTO user_wallets (uid, updated_at) VALUES (?, ?)").bind(uid, nowIso()).run();
}

async function ensureUserStreaks(uid: string): Promise<void> {
  await getDB().prepare("INSERT OR IGNORE INTO user_streaks (uid, updated_at) VALUES (?, ?)").bind(uid, nowIso()).run();
}

async function applyItemEffect(uid: string, effect: Record<string, unknown>, quantity: number): Promise<void> {
  switch (effect.type) {
    case 'profile_boost':
      // Activate boost
      const durationHours = (effect.duration_hours as number) || 24;
      const expiresAt = new Date(Date.now() + durationHours * 3600000).toISOString();
      await getDB().prepare("UPDATE profiles SET boost_active = 1, boost_expires_at = ? WHERE uid = ?").bind(expiresAt, uid).run();
      break;
    case 'super_likes':
      const count = (effect.count as number) || 1;
      await getDB().prepare("UPDATE profiles SET super_likes_remaining = super_likes_remaining + ? WHERE uid = ?").bind(count * quantity, uid).run();
      break;
    case 'premium_time':
      const days = (effect.days as number) || 30;
      const expires = new Date(Date.now() + days * 86400000).toISOString();
      await getDB().prepare("UPDATE profiles SET premium_status = 'active', premium_expires_at = ?, plan_tier = 'premium_monthly' WHERE uid = ?").bind(expires, uid).run();
      break;
    default:
      throw new Error(`Shop effect ${String(effect.type)} is not configured`);
  }
}

async function grantReward(uid: string, type: string, data: Record<string, unknown>): Promise<void> {
  switch (type) {
    case 'virtual_gift':
      await grantVirtualGift(uid, data.giftId as string);
      break;
    case 'profile_badge':
      await getDB().prepare("INSERT OR IGNORE INTO user_badges (uid, badge_id, earned_at, earned_reason, is_displayed, display_order) VALUES (?, ?, ?, ?, 1, 0)").bind(uid, data.badgeId, nowIso(), 'Reward claim').run();
      break;
    case 'premium_trial':
      const days = (data.days as number) || 7;
      const expires = new Date(Date.now() + days * 86400000).toISOString();
      await getDB().prepare("UPDATE profiles SET premium_status = 'active', premium_expires_at = ?, plan_tier = 'premium_weekly' WHERE uid = ?").bind(expires, uid).run();
      break;
    case 'boost':
      await applyItemEffect(uid, { type: 'profile_boost', duration_hours: data.hours || 24 }, 1);
      break;
    case 'coins':
      await grantCoins(uid, data.amount as number, 'reward');
      break;
    case 'gems':
      const gemAmount = Number(data.amount);
      if (!Number.isSafeInteger(gemAmount) || gemAmount <= 0) throw new Error("Invalid gem reward amount");
      await ensureUserWallet(uid);
      await getDB().prepare("UPDATE user_wallets SET gems_balance = gems_balance + ?, total_gems_earned = total_gems_earned + ?, updated_at = ? WHERE uid = ?").bind(gemAmount, gemAmount, nowIso(), uid).run();
      const gemWallet = await getDB().prepare("SELECT gems_balance FROM user_wallets WHERE uid = ?").bind(uid).first<{ gems_balance: number }>();
      await getDB().prepare(`
        INSERT INTO wallet_transactions (id, uid, type, currency, amount, balance_after, description, reference_type, created_at)
        VALUES (?, ?, 'earn', 'gems', ?, ?, 'Reward gems', 'reward', ?)
      `).bind(crypto.randomUUID(), uid, gemAmount, gemWallet?.gems_balance ?? gemAmount, nowIso()).run();
      break;
    case 'super_likes': {
      const count = Number(data.count ?? 1);
      if (!Number.isSafeInteger(count) || count <= 0) throw new Error("Invalid super-like reward amount");
      await getDB().prepare("UPDATE profiles SET super_likes_remaining = super_likes_remaining + ? WHERE uid = ?").bind(count, uid).run();
      break;
    }
    case 'experience': {
      const amount = Number(data.amount);
      if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error("Invalid experience reward amount");
      await grantXP(uid, amount);
      break;
    }
    default:
      throw new Error(`Reward type ${type} is not configured`);
  }
}

async function checkStreakAchievements(uid: string, type: string, streak: number): Promise<void> {
  const milestones = [3, 7, 14, 30, 60, 100, 365];
  for (const m of milestones) {
    if (streak === m) {
      const achievementKey = `streak_${type}_${m}`;
      const achievement = await getDB().prepare("SELECT id FROM achievements WHERE key = ?").bind(achievementKey).first<{ id: string }>();
      if (achievement) {
        const existing = await getDB().prepare("SELECT * FROM user_achievements WHERE uid = ? AND achievement_id = ?").bind(uid, achievement.id).first<Record<string, unknown>>();
        if (!existing) {
          await getDB().prepare("INSERT INTO user_achievements (uid, achievement_id, earned_at, progress_json) VALUES (?, ?, ?, '{}')").bind(uid, achievement.id, nowIso()).run();
          // Grant achievement rewards
          const ach = await getDB().prepare("SELECT xp_reward, coin_reward, reward_json FROM achievements WHERE id = ?").bind(achievement.id).first<{ xp_reward: number; coin_reward: number; reward_json: string }>();
          if (ach) {
            if (ach.xp_reward > 0) await grantXP(uid, ach.xp_reward);
            if (ach.coin_reward > 0) await grantCoins(uid, ach.coin_reward, `achievement:${achievement.id}`);
          }
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Register Routes
// ---------------------------------------------------------------------------

export function registerGamificationRoutes(app: any): void {
  // Achievements
  app.get("/api/gamification/achievements", handleGetAchievements);
  app.get("/api/gamification/achievements/user", handleGetUserAchievements);

  // Challenges
  app.get("/api/gamification/challenges", handleGetChallenges);
  app.post("/api/gamification/challenges/:challengeId/claim", handleClaimChallengeReward);

  // Streaks
  app.get("/api/gamification/streaks", handleGetStreaks);
  app.post("/api/gamification/streaks/update", handleUpdateStreak);

  // Badges
  app.get("/api/gamification/badges", handleGetBadges);
  app.put("/api/gamification/badges/display", handleSetDisplayedBadges);

  // Wallet
  app.get("/api/gamification/wallet", handleGetWallet);
  app.post("/api/gamification/wallet/daily-bonus", handleClaimDailyBonus);

  // Shop
  app.get("/api/gamification/shop", handleGetShopItems);
  app.post("/api/gamification/shop/purchase", handlePurchaseShopItem);

  // Leaderboards
  app.get("/api/gamification/leaderboards", handleGetLeaderboards);

  // Rewards
  app.get("/api/gamification/rewards", handleGetRewards);
  app.post("/api/gamification/rewards/:rewardId/claim", handleClaimReward);

  // Seasons
  app.get("/api/gamification/season", handleGetCurrentSeason);
  app.post("/api/gamification/season/:seasonId/pass", handlePurchaseSeasonPass);
}
