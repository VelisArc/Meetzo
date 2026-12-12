// Meetzo Gamification Module
// Achievements, challenges, streaks, leaderboards, badges, virtual economy

import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { isPremiumActive, nowIso, parseDbTimestamp, PREMIUM_WEEKLY_SUPER_LIKES } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;
const SHOP_PURCHASE_HISTORY = "('completed', 'expired', 'refunded')";
type ActivityAction = "like_sent" | "message_sent" | "match_made" | "event_checkin" | "gift_sent" | "post_created" | "story_created";
const safeObject = (value: unknown): Record<string, unknown> => {
  try {
    const parsed: unknown = JSON.parse(String(value || "{}"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
};
const safeArray = (value: unknown): unknown[] => {
  try {
    const parsed: unknown = JSON.parse(String(value || "[]"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

/**
 * Record only server-confirmed actions. The event ledger arbitrates socket and
 * HTTP retries; its attempt id gates the streak and challenge writes in the
 * same database batch, so replayed requests cannot advance progress twice.
 */
export async function recordGamificationActivity(uid: string, action: ActivityAction, sourceId: string): Promise<void> {
  if (!uid || !sourceId || sourceId.length > 160) return;
  const db = getDB();
  const stamp = nowIso();
  const today = stamp.slice(0, 10);
  const yesterday = new Date(Date.parse(`${today}T00:00:00.000Z`) - 86400000).toISOString().slice(0, 10);
  const attemptId = crypto.randomUUID();
  const eventId = crypto.randomUUID();
  const active = await db.prepare(
    "SELECT id, criteria_json FROM challenges WHERE is_active = 1 AND starts_at <= ? AND ends_at >= ?"
  ).bind(stamp, stamp).all<{ id: string; criteria_json: string }>();
  const matchingChallenges = (active.results || []).filter((challenge) => safeObject(challenge.criteria_json).action === action);

  const streakType = action === "gift_sent" ? null : action === "like_sent" ? "swipe" : action === "message_sent" ? "chat" : action === "match_made" ? "match" : "event";
  const statements = [db.prepare(
    `INSERT OR IGNORE INTO gamification_activity_events (id, attempt_id, uid, action, source_id, occurred_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).bind(eventId, attemptId, uid, action, sourceId, stamp)];

  for (const challenge of matchingChallenges) {
    statements.push(db.prepare(
      `INSERT OR IGNORE INTO user_challenge_progress (uid, challenge_id, progress, completions, claimed_rewards_json, started_at, updated_at)
       SELECT ?, ?, 0, 0, '[]', ?, ?
       WHERE EXISTS (SELECT 1 FROM gamification_activity_events WHERE attempt_id = ?)`
    ).bind(uid, challenge.id, stamp, stamp, attemptId));
    statements.push(db.prepare(
      `UPDATE user_challenge_progress SET progress = progress + 1, updated_at = ?
       WHERE uid = ? AND challenge_id = ?
         AND EXISTS (SELECT 1 FROM gamification_activity_events WHERE attempt_id = ?)`
    ).bind(stamp, uid, challenge.id, attemptId));
  }

  if (streakType) {
    const streakField = `${streakType}_streak`;
    const bestField = `${streakType}_streak_best`;
    const lastField = `last_${streakType}_date`;
    statements.push(db.prepare(
      `INSERT OR IGNORE INTO user_streaks (uid, updated_at)
       SELECT ?, ? WHERE EXISTS (SELECT 1 FROM gamification_activity_events WHERE attempt_id = ?)`
    ).bind(uid, stamp, attemptId));
    statements.push(db.prepare(
      `UPDATE user_streaks SET
         ${streakField} = CASE WHEN ${lastField} = ? THEN ${streakField} WHEN ${lastField} = ? THEN ${streakField} + 1 ELSE 1 END,
         ${bestField} = MAX(${bestField}, CASE WHEN ${lastField} = ? THEN ${streakField} WHEN ${lastField} = ? THEN ${streakField} + 1 ELSE 1 END),
         ${lastField} = CASE WHEN ${lastField} = ? THEN ${lastField} ELSE ? END,
         updated_at = ?
       WHERE uid = ? AND EXISTS (SELECT 1 FROM gamification_activity_events WHERE attempt_id = ?)`
    ).bind(today, yesterday, today, yesterday, today, today, stamp, uid, attemptId));
  }

  const results = await db.batch(statements);
  if (Number(results[0]?.meta?.changes ?? 0) === 0) return;

  if (streakType) {
    const streakField = `${streakType}_streak`;
    const streaks = await db.prepare(`SELECT ${streakField} AS current_streak FROM user_streaks WHERE uid = ?`)
      .bind(uid).first<{ current_streak: number }>();
    if (streaks) await checkStreakAchievements(uid, streakType, Number(streaks.current_streak || 0));
  }

  const earned = await db.prepare("SELECT id, criteria_json, xp_reward, coin_reward FROM achievements")
    .all<{ id: string; criteria_json: string; xp_reward: number; coin_reward: number }>();
  const matchingAchievements = (earned.results || []).filter((achievement) => safeObject(achievement.criteria_json).action === action);
  for (const achievement of matchingAchievements) {
    const required = Math.max(1, Math.floor(Number(safeObject(achievement.criteria_json).count || 1)));
    const count = await db.prepare("SELECT COUNT(*) AS total FROM gamification_activity_events WHERE uid = ? AND action = ?")
      .bind(uid, action).first<{ total: number }>();
    if (Number(count?.total || 0) < required) continue;
    const inserted = await db.prepare(
      "INSERT OR IGNORE INTO user_achievements (uid, achievement_id, earned_at, progress_json) VALUES (?, ?, ?, ?)")
      .bind(uid, achievement.id, stamp, JSON.stringify({ source: "confirmed_activity" })).run();
    if (Number(inserted.meta?.changes ?? 0) === 0) continue;
    if (Number(achievement.xp_reward) > 0) await grantXP(uid, Number(achievement.xp_reward));
    if (Number(achievement.coin_reward) > 0) await grantCoins(uid, Number(achievement.coin_reward), `achievement:${achievement.id}`);
  }
}

/**
 * Award an achievement that is driven by a feature module rather than the
 * four canonical activity actions. The unique insert makes retries safe; XP
 * and coins are only granted by the request that actually created the row.
 */
export async function grantAchievementByKey(uid: string, key: string, source = "feature"): Promise<boolean> {
  if (!uid || !key) return false;
  const db = getDB();
  const achievement = await db
    .prepare("SELECT id, xp_reward, coin_reward FROM achievements WHERE key = ?")
    .bind(key)
    .first<{ id: string; xp_reward: number; coin_reward: number }>();
  if (!achievement) return false;
  const inserted = await db
    .prepare("INSERT OR IGNORE INTO user_achievements (uid, achievement_id, earned_at, progress_json) VALUES (?, ?, ?, ?)")
    .bind(uid, achievement.id, nowIso(), JSON.stringify({ source }))
    .run();
  if (Number(inserted.meta?.changes ?? 0) === 0) return false;
  if (Number(achievement.xp_reward) > 0) await grantXP(uid, Number(achievement.xp_reward));
  if (Number(achievement.coin_reward) > 0) {
    await grantCoins(uid, Number(achievement.coin_reward), `achievement:${achievement.id}`);
  }
  return true;
}

export async function handleGamificationDashboard(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const db = getDB();
  const now = nowIso();
  const today = now.slice(0, 10);
  await Promise.all([ensureUserWallet(auth.uid), ensureUserStreaks(auth.uid)]);

  const [wallet, streaks, challengeRows, achievementRows, transactionRows, giftRows, seasonRow, leaderboardRows, shopRows] = await Promise.all([
    db.prepare("SELECT * FROM user_wallets WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>(),
    db.prepare("SELECT * FROM user_streaks WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>(),
    db.prepare("SELECT * FROM challenges WHERE is_active = 1 AND starts_at <= ? AND ends_at >= ? ORDER BY type, starts_at").bind(now, now).all<Record<string, unknown>>(),
    db.prepare(`SELECT a.*, ua.earned_at, ua.progress_json AS earned_progress
      FROM achievements a LEFT JOIN user_achievements ua ON ua.achievement_id = a.id AND ua.uid = ?
      WHERE a.is_hidden = 0 ORDER BY a.category, a.tier, a.name`).bind(auth.uid).all<Record<string, unknown>>(),
    db.prepare("SELECT id, type, currency, amount, balance_after, description, created_at FROM wallet_transactions WHERE uid = ? ORDER BY created_at DESC LIMIT 8").bind(auth.uid).all<Record<string, unknown>>(),
    db.prepare(`SELECT gi.gift_id, gi.quantity, vg.name, vg.emoji, vg.rarity
      FROM user_virtual_gift_inventory gi LEFT JOIN virtual_gifts vg ON vg.id = gi.gift_id
      WHERE gi.uid = ? AND gi.quantity > 0 ORDER BY gi.updated_at DESC LIMIT 12`).bind(auth.uid).all<Record<string, unknown>>(),
    db.prepare("SELECT * FROM seasons WHERE is_active = 1 AND starts_at <= ? AND ends_at >= ? ORDER BY starts_at DESC LIMIT 1").bind(now, now).first<Record<string, unknown>>(),
    db.prepare("SELECT * FROM leaderboards WHERE is_active = 1 AND metric = 'xp' AND period = 'all_time' ORDER BY created_at LIMIT 1").all<Record<string, unknown>>(),
    db.prepare(`SELECT si.id, si.key, si.name, si.description, si.category, si.icon, si.coin_price, si.gem_price, si.max_per_user,
        COALESCE(SUM(up.quantity), 0) AS purchased_quantity
      FROM shop_items si
      LEFT JOIN user_purchases up ON up.shop_item_id = si.id AND up.uid = ? AND up.status IN ${SHOP_PURCHASE_HISTORY}
      WHERE si.is_active = 1
      GROUP BY si.id
      ORDER BY si.category, si.sort_order, si.coin_price`)
      .bind(auth.uid).all<Record<string, unknown>>(),
  ]);

  const challengeIds = (challengeRows.results || []).map((row) => row.id);
  const progressRows = challengeIds.length
    ? await db.prepare(`SELECT challenge_id, progress, completions, claimed_rewards_json FROM user_challenge_progress
        WHERE uid = ? AND challenge_id IN (${challengeIds.map(() => "?").join(",")})`).bind(auth.uid, ...challengeIds).all<Record<string, unknown>>()
    : { results: [] as Record<string, unknown>[] };
  const progressById = new Map((progressRows.results || []).map((row) => [String(row.challenge_id), row]));
  const challenges = (challengeRows.results || []).map((row) => ({
    id: row.id,
    key: row.key,
    type: row.type,
    name: row.name,
    description: row.description,
    criteria: safeObject(row.criteria_json),
    reward: safeObject(row.reward_json),
    xp_reward: Number(row.xp_reward || 0),
    coin_reward: Number(row.coin_reward || 0),
    max_completions: Number(row.max_completions || 1),
    progress: progressById.get(String(row.id)) || { progress: 0, completions: 0, claimed_rewards_json: "[]" },
  }));
  const achievements = (achievementRows.results || []).map((row) => ({
    id: row.id,
    key: row.key,
    name: row.name,
    description: row.description,
    category: row.category,
    tier: row.tier,
    icon: row.icon,
    earnedAt: row.earned_at || null,
    xpReward: Number(row.xp_reward || 0),
    coinReward: Number(row.coin_reward || 0),
  }));

  let leaderboard: Record<string, unknown> | null = null;
  const definition = leaderboardRows.results?.[0];
  if (definition) {
    const entries = await db.prepare(`SELECT s.uid, s.level, s.total_xp, p.full_name, p.photos, p.verified
      FROM user_streaks s JOIN profiles p ON p.uid = s.uid
      WHERE p.incognito = 0 AND COALESCE(p.moderation_status, 'clear') = 'clear'
      ORDER BY s.level DESC, s.total_xp DESC, s.uid ASC LIMIT 20`).all<Record<string, unknown>>();
    const rows = entries.results || [];
    const rankRow = await db.prepare(`SELECT COUNT(*) + 1 AS rank FROM user_streaks s JOIN profiles p ON p.uid = s.uid
      WHERE p.incognito = 0 AND COALESCE(p.moderation_status, 'clear') = 'clear'
        AND (s.level > ? OR (s.level = ? AND (s.total_xp > ? OR (s.total_xp = ? AND s.uid < ?))))`)
      .bind(Number(streaks?.level || 1), Number(streaks?.level || 1), Number(streaks?.total_xp || 0), Number(streaks?.total_xp || 0), auth.uid)
      .first<{ rank: number }>();
    leaderboard = {
      id: definition.id,
      name: definition.name,
      description: definition.description,
      entries: rows.map((row, index) => ({ ...row, rank: index + 1, score: Number(row.level || 0) })),
      userRank: rankRow ? { rank: Number(rankRow.rank), score: Number(streaks?.level || 1) } : null,
    };
  }

  let season: Record<string, unknown> | null = null;
  if (seasonRow) {
    const progress = await db.prepare("SELECT tier, xp, has_premium_pass, claimed_tiers_json FROM user_season_progress WHERE uid = ? AND season_id = ?")
      .bind(auth.uid, seasonRow.id).first<Record<string, unknown>>();
    season = {
      id: seasonRow.id,
      name: seasonRow.name,
      theme: seasonRow.theme,
      description: seasonRow.description,
      starts_at: seasonRow.starts_at,
      ends_at: seasonRow.ends_at,
      tiers: safeArray(seasonRow.battle_pass_tiers_json),
      progress: progress || { tier: 0, xp: 0, has_premium_pass: 0, claimed_tiers_json: "[]" },
    };
  }

  return json({
    wallet: {
      coins: Number(wallet?.coins_balance || 0),
      gems: Number(wallet?.gems_balance || 0),
      dailyBonusStreak: Number(wallet?.daily_bonus_streak || 0),
      dailyBonusClaimed: String(wallet?.last_daily_bonus_at || "").slice(0, 10) === today,
      transactions: transactionRows.results || [],
    },
    streaks: streaks || {},
    challenges,
    achievements,
    leaderboard,
    season,
    giftInventory: giftRows.results || [],
    shopItems: (shopRows.results || []).map((row) => ({
      id: row.id,
      key: row.key,
      name: row.name,
      description: row.description,
      category: row.category,
      icon: row.icon,
      coinPrice: row.coin_price == null ? null : Number(row.coin_price),
      gemPrice: row.gem_price == null ? null : Number(row.gem_price),
      maxPerUser: row.max_per_user == null ? null : Number(row.max_per_user),
      purchasedQuantity: Number(row.purchased_quantity || 0),
    })),
  });
}

// ---------------------------------------------------------------------------
// Achievements
// ---------------------------------------------------------------------------

export async function handleGetAchievements(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const category = c.req.query("category");
  const includeHidden = c.req.query("include_hidden") === "true";

  let sql = "SELECT * FROM achievements WHERE 1 = 1";
  const params: unknown[] = [];

  if (category) { sql += " AND category = ?"; params.push(category); }
  if (!includeHidden) { sql += " AND is_hidden = 0"; }

  sql += " ORDER BY category, tier, name";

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
  const claimNow = nowIso();
  if (String(challenge.starts_at) > claimNow || String(challenge.ends_at) < claimNow) return err("Challenge is not active", 410);

  const progress = await getDB().prepare("SELECT * FROM user_challenge_progress WHERE uid = ? AND challenge_id = ?").bind(auth.uid, challengeId).first<Record<string, unknown>>();
  if (!progress) return err("Challenge not started", 400);

  const criteria = safeObject(challenge.criteria_json);
  const requiredProgress = Math.max(1, Math.floor(Number(criteria.count || 1)));
  const currentProgress = Number(progress.progress || 0);
  const completions = Number(progress.completions || 0);
  const maxCompletions = Math.max(1, Number(challenge.max_completions ?? 1));

  if (currentProgress < requiredProgress) return err("Challenge not completed", 400);
  if (completions >= maxCompletions) return err("Challenge already claimed max times", 400);

  const claimedRewards = safeArray(progress.claimed_rewards_json).map(String);
  const rewardKey = `${completions}`;
  if (claimedRewards.includes(rewardKey)) return err("Reward already claimed", 409);

  // Grant rewards
  const reward = JSON.parse(challenge.reward_json as string);
  const xpReward = Number(challenge.xp_reward || 0);
  const coinReward = Number(challenge.coin_reward || 0);
  if (![xpReward, coinReward].every((value) => Number.isSafeInteger(value) && value >= 0)) return err("Challenge reward configuration is invalid", 500);
  if (reward.virtual_gift) {
    const gift = await getDB().prepare("SELECT id FROM virtual_gifts WHERE id = ? AND is_active = 1").bind(reward.virtual_gift).first<{ id: string }>();
    if (!gift) return err("The configured challenge gift is unavailable", 503);
  }

  // Update progress
  const claim = await getDB().prepare(`
    UPDATE user_challenge_progress
    SET completions = completions + 1, last_completed_at = ?, claimed_rewards_json = ?, updated_at = ?
    WHERE uid = ? AND challenge_id = ? AND progress >= ? AND completions = ? AND claimed_rewards_json = ?
  `).bind(nowIso(), JSON.stringify([...claimedRewards, rewardKey]), nowIso(), auth.uid, challengeId,
    requiredProgress, completions, String(progress.claimed_rewards_json || "[]")).run();
  if (Number(claim.meta?.changes ?? 0) === 0) return err("Challenge reward was already claimed", 409);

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
  if (targetUid !== auth.uid) return err("Not found", 404);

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

  const sourceAction: Partial<Record<typeof type, ActivityAction>> = {
    swipe: "like_sent",
    chat: "message_sent",
    match: "match_made",
    event: "event_checkin",
  };
  const confirmedAction = sourceAction[type];
  if (!confirmedAction) return err("A confirmed activity is required to update this streak", 403);
  const utcToday = new Date().toISOString().slice(0, 10);
  const confirmed = await getDB().prepare(`SELECT 1 FROM gamification_activity_events
    WHERE uid = ? AND action = ? AND occurred_at >= ? AND occurred_at < ? LIMIT 1`)
    .bind(auth.uid, confirmedAction, `${utcToday}T00:00:00.000Z`, `${new Date(Date.parse(`${utcToday}T00:00:00.000Z`) + 86400000).toISOString().slice(0, 10)}T00:00:00.000Z`)
    .first();
  if (!confirmed) return err("A confirmed activity is required to update this streak", 403);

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

  let sql = "SELECT * FROM badges WHERE 1 = 1";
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

  if (!Array.isArray(badgeIds) || badgeIds.some((id) => typeof id !== "string") || new Set(badgeIds).size !== badgeIds.length) return err("badgeIds must be a unique string array", 400);
  if (badgeIds.length > 6) return err("Maximum 6 badges can be displayed", 400);

  // Verify ownership
  const owned = badgeIds.length
    ? await getDB().prepare(`SELECT ub.badge_id FROM user_badges ub JOIN badges b ON b.id = ub.badge_id
        WHERE ub.uid = ? AND b.is_selectable = 1 AND ub.badge_id IN (${badgeIds.map(() => '?').join(',')})`)
      .bind(auth.uid, ...badgeIds).all<{ badge_id: string }>()
    : { results: [] as { badge_id: string }[] };
  if (owned.results?.length !== badgeIds.length) return err("Some badges are not available to display", 400);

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
  if (!isOwn) return err("Not found", 404);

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
  let purchases = new Map<unknown, { shop_item_id: string; quantity: number; expires_at: string | null; status: string }>();
  if (itemIds.length > 0) {
    const userPurchases = await getDB().prepare(`
      SELECT shop_item_id, SUM(quantity) AS quantity, MAX(expires_at) AS expires_at, MAX(status) AS status
      FROM user_purchases
      WHERE uid = ? AND shop_item_id IN (${itemIds.map(() => '?').join(',')}) AND status IN ${SHOP_PURCHASE_HISTORY}
      GROUP BY shop_item_id
    `).bind(auth.uid, ...itemIds).all<{ shop_item_id: string; quantity: number; expires_at: string | null; status: string }>();
    purchases = new Map(userPurchases.results?.map(p => [p.shop_item_id, p]) || []);
  }

  return json({
    items: (items.results || []).map(i => ({
      ...i,
      effect: JSON.parse(i.effect_json as string),
      maxPerUser: i.max_per_user ?? null,
      purchasedQuantity: purchases.get(i.id)?.quantity ?? 0,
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

  const { uid } = auth;
  await ensureUserWallet(uid);
  const db = getDB().raw;
  const balanceColumn = currency === "coins" ? "coins_balance" : "gems_balance";
  const spentColumn = currency === "coins" ? "total_coins_spent" : "total_gems_spent";
  const priceColumn = currency === "coins" ? "coin_price" : "gem_price";

  // Lock purchase history and balance through the entitlement and receipt writes.
  return db.transaction(() => {
    const item = db.prepare(`SELECT *, ${priceColumn} AS price FROM shop_items WHERE id = ? AND is_active = 1`).get(itemId) as {
      key: string;
      name: string;
      price: number | null;
      max_per_user: number | null;
      duration_days: number | null;
      is_premium_only: number;
      effect_json: string;
    } | undefined;
    if (!item) return err("Item not found", 404);

    const profile = db.prepare("SELECT plan_tier, premium_status, premium_expires_at FROM profiles WHERE uid = ?").get(uid) as
      { plan_tier: string; premium_status: string; premium_expires_at: string | null } | undefined;
    if (!profile) return err("Profile not found", 404);
    if (item.is_premium_only && !isPremiumActive(profile)) return err("Premium required", 403);

    if (item.max_per_user !== null) {
      const history = db.prepare(`SELECT COALESCE(SUM(quantity), 0) AS total FROM user_purchases
        WHERE uid = ? AND shop_item_id = ? AND status IN ${SHOP_PURCHASE_HISTORY}`).get(uid, itemId) as { total: number };
      if (history.total + quantity > item.max_per_user) {
        return err(item.key === "vip_pass_7d" ? "The 7-day trial can only be purchased once per account" : "Purchase limit reached", 400);
      }
    }

    const effect = JSON.parse(item.effect_json) as Record<string, unknown>;
    if (effect.type === "profile_boost") {
      const hours = Number(effect.duration_hours ?? 24);
      if (!Number.isSafeInteger(hours) || hours < 1 || hours * quantity > 168) return err("This shop item's boost duration is invalid", 503);
    } else if (effect.type === "super_likes") {
      const count = Number(effect.count ?? 1);
      if (!Number.isSafeInteger(count) || count < 1 || count > 100) return err("This shop item's super-like amount is invalid", 503);
    } else if (effect.type === "premium_time") {
      const days = Number(effect.days ?? 30);
      if (!Number.isSafeInteger(days) || days < 1 || days * quantity > 365) return err("This shop item's premium duration is invalid", 503);
    } else if (effect.type != null) {
      return err("This shop item's effect is not configured", 503);
    }

    if (item.price === null || !Number.isSafeInteger(item.price) || item.price <= 0) return err("Item not purchasable with this currency", 400);
    const totalPrice = item.price * quantity;
    if (!Number.isSafeInteger(totalPrice)) return err("This shop item's price is invalid", 503);
    const wallet = db.prepare(`SELECT ${balanceColumn} AS balance FROM user_wallets WHERE uid = ?`).get(uid) as { balance: number } | undefined;
    if (!wallet) return err("Wallet not found", 404);
    if (wallet.balance < totalPrice) return err("Insufficient balance", 402);

    const purchaseId = crypto.randomUUID();
    const stamp = nowIso();
    const durationDays = item.duration_days ?? 0;
    let expiresAt = durationDays > 0 ? new Date(Date.parse(stamp) + durationDays * 86400000).toISOString() : null;
    if (effect.type === "premium_time") {
      const active = isPremiumActive(profile);
      const startsAt = active ? parseDbTimestamp(profile.premium_expires_at) : Date.parse(stamp);
      const days = Number(effect.days ?? 30) * quantity;
      expiresAt = new Date(startsAt + days * 86400000).toISOString();
      db.prepare(`UPDATE profiles SET premium_status = 'active', premium_expires_at = ?, plan_tier = ?,
          likes_remaining = 99999, super_likes_remaining = MAX(COALESCE(super_likes_remaining, 0), ?),
          super_likes_reset = CASE WHEN ? = 1 THEN super_likes_reset ELSE ? END, updated_at = ? WHERE uid = ?`)
        .run(expiresAt, active ? profile.plan_tier : "premium_weekly",
          active ? 0 : PREMIUM_WEEKLY_SUPER_LIKES, active ? 1 : 0, stamp, stamp, uid);
    } else if (effect.type) {
      applyItemEffect(uid, effect, quantity);
    }

    db.prepare(`UPDATE user_wallets SET ${balanceColumn} = ${balanceColumn} - ?,
      ${spentColumn} = ${spentColumn} + ?, updated_at = ? WHERE uid = ?`).run(totalPrice, totalPrice, stamp, uid);
    db.prepare(`
      INSERT INTO wallet_transactions (id, uid, type, currency, amount, balance_after, description, reference_id, reference_type, created_at)
      VALUES (?, ?, 'spend', ?, ?, ?, ?, ?, 'purchase', ?)
    `).run(crypto.randomUUID(), uid, currency, -totalPrice, wallet.balance - totalPrice, `Purchased ${item.name}`, itemId, stamp);
    db.prepare(`
      INSERT INTO user_purchases (id, uid, shop_item_id, quantity, currency, amount_paid, status, expires_at, activated_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?)
    `).run(purchaseId, uid, itemId, quantity, currency, totalPrice, expiresAt, stamp, stamp);

    return json({ purchase: { id: purchaseId, itemId, quantity, currency, totalPrice, expiresAt } });
  }).immediate();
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

    if ((entries.results?.length || 0) > 0) {
      const userEntry = await getDB().prepare("SELECT rank, score FROM leaderboard_entries WHERE leaderboard_id = ? AND uid = ?").bind(lb.id, auth.uid).first<{ rank: number; score: number }>();
      results.push({
        ...lb,
        entries: entries.results || [],
        userRank: userEntry || null
      });
      continue;
    }

    if (lb.metric === "xp") {
      // Live XP/level standings fallback when materialized entries have not been populated yet.
      const daysWindow = lb.period === "weekly" ? "-7 days" : lb.period === "monthly" ? "-30 days" : null;
      if (daysWindow) {
        const windowed = await getDB().prepare(`
          SELECT s.uid, s.level, s.total_xp, p.full_name, p.photos, p.verified
          FROM user_streaks s JOIN profiles p ON p.uid = s.uid
          WHERE s.updated_at >= datetime('now', ?)
            AND p.incognito = 0 AND COALESCE(p.moderation_status, 'clear') = 'clear'
          ORDER BY s.total_xp DESC, s.level DESC, s.uid ASC
          LIMIT 100
        `).bind(daysWindow).all<Record<string, unknown>>();
        if ((windowed.results?.length || 0) > 0) {
          const rows = windowed.results || [];
          const myIdx = rows.findIndex((r) => String(r.uid) === auth.uid);
          results.push({
            ...lb,
            entries: rows.map((row, index) => ({ ...row, rank: index + 1, score: Number(row.total_xp || row.level || 0) })),
            userRank: myIdx >= 0 ? { rank: myIdx + 1, score: Number(rows[myIdx].total_xp || rows[myIdx].level || 0) } : null,
          });
          continue;
        }
      }

      const fallbackEntries = await getDB().prepare(`
        SELECT s.uid, s.level, s.total_xp, p.full_name, p.photos, p.verified
        FROM user_streaks s JOIN profiles p ON p.uid = s.uid
        WHERE p.incognito = 0 AND COALESCE(p.moderation_status, 'clear') = 'clear'
        ORDER BY s.level DESC, s.total_xp DESC, s.uid ASC LIMIT 100
      `).all<Record<string, unknown>>();
      const rows = fallbackEntries.results || [];
      const own = await getDB().prepare("SELECT level, total_xp FROM user_streaks WHERE uid = ?")
        .bind(auth.uid).first<{ level: number; total_xp: number }>();
      const userRank = own ? await getDB().prepare(`
        SELECT COUNT(*) + 1 AS rank FROM user_streaks s JOIN profiles p ON p.uid = s.uid
        WHERE p.incognito = 0 AND COALESCE(p.moderation_status, 'clear') = 'clear'
          AND (s.level > ? OR (s.level = ? AND (s.total_xp > ? OR (s.total_xp = ? AND s.uid < ?))))
      `).bind(own.level, own.level, own.total_xp, own.total_xp, auth.uid).first<{ rank: number }>() : null;
      results.push({
        ...lb,
        entries: rows.map((row, index) => ({ ...row, rank: index + 1, score: Number(row.total_xp || row.level || 0) })),
        userRank: userRank ? { rank: Number(userRank.rank), score: Number(own?.total_xp || own?.level || 1) } : null,
      });
      continue;
    }

    results.push({
      ...lb,
      entries: [],
      userRank: null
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
  const db = getDB();
  for (let attempt = 0; attempt < 8; attempt++) {
    const streaks = await db.prepare("SELECT total_xp, level, xp_to_next_level FROM user_streaks WHERE uid = ?").bind(uid).first<{ total_xp: number; level: number; xp_to_next_level: number }>();
    if (!streaks) return;
    let newXp = (streaks.total_xp || 0) + amount;
    let newLevel = streaks.level || 1;
    let xpToNext = streaks.xp_to_next_level || 1000;
    while (newXp >= xpToNext) {
      newXp -= xpToNext;
      newLevel++;
      xpToNext = Math.floor(xpToNext * 1.5);
    }
    const updated = await db.prepare(`UPDATE user_streaks SET total_xp = ?, level = ?, xp_to_next_level = ?, updated_at = ?
      WHERE uid = ? AND total_xp = ? AND level = ? AND xp_to_next_level = ?`)
      .bind(newXp, newLevel, xpToNext, nowIso(), uid, streaks.total_xp, streaks.level, streaks.xp_to_next_level).run();
    if (Number(updated.meta?.changes ?? 0) === 1) return;
  }
  throw new Error("Could not safely add experience after concurrent updates");
}

async function deductXP(uid: string, amount: number): Promise<void> {
  if (!Number.isSafeInteger(amount) || amount <= 0) return;
  await ensureUserStreaks(uid);
  const db = getDB();
  for (let attempt = 0; attempt < 8; attempt++) {
    const streaks = await db.prepare("SELECT total_xp, level, xp_to_next_level FROM user_streaks WHERE uid = ?").bind(uid).first<{ total_xp: number; level: number; xp_to_next_level: number }>();
    if (!streaks) return;
    let remaining = amount;
    let newXp = Math.max(0, Math.floor(streaks.total_xp || 0));
    let newLevel = Math.max(1, Math.floor(streaks.level || 1));
    let xpToNext = Math.max(1, Math.floor(streaks.xp_to_next_level || 1000));
    while (newLevel > 1 && remaining > newXp) {
      remaining -= newXp;
      newLevel--;
      xpToNext = Math.max(1, Math.floor(xpToNext / 1.5));
      newXp = xpToNext;
    }
    newXp = Math.max(0, newXp - remaining);
    const updated = await db.prepare(`UPDATE user_streaks SET total_xp = ?, level = ?, xp_to_next_level = ?, updated_at = ?
      WHERE uid = ? AND total_xp = ? AND level = ? AND xp_to_next_level = ?`)
      .bind(newXp, newLevel, xpToNext, nowIso(), uid, streaks.total_xp, streaks.level, streaks.xp_to_next_level).run();
    if (Number(updated.meta?.changes ?? 0) === 1) return;
  }
  throw new Error("Could not safely deduct experience after concurrent updates");
}

async function grantCoins(uid: string, amount: number, reference: string): Promise<void> {
  if (!Number.isSafeInteger(amount) || amount <= 0) return;
  await ensureUserWallet(uid);
  const db = getDB();
  const update = await db.prepare(`UPDATE user_wallets SET coins_balance = coins_balance + ?,
      total_coins_earned = total_coins_earned + ?, updated_at = ? WHERE uid = ?`)
    .bind(amount, amount, nowIso(), uid).run();
  if (Number(update.meta?.changes ?? 0) === 0) return;
  const wallet = await db.prepare("SELECT coins_balance FROM user_wallets WHERE uid = ?").bind(uid).first<{ coins_balance: number }>();
  if (!wallet) return;

  await getDB().prepare(`
    INSERT INTO wallet_transactions (id, uid, type, currency, amount, balance_after, description, reference_id, reference_type, created_at)
    VALUES (?, ?, 'earn', 'coins', ?, ?, ?, ?, 'grant', ?)
  `).bind(crypto.randomUUID(), uid, amount, wallet.coins_balance, `Earned ${amount} coins`, reference, nowIso()).run();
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

function applyItemEffect(uid: string, effect: Record<string, unknown>, quantity: number): void {
  const db = getDB().raw;
  switch (effect.type) {
    case "profile_boost": {
      const hours = Number(effect.duration_hours ?? 24) * quantity;
      if (!Number.isSafeInteger(hours) || hours < 1 || hours > 168) throw new Error("Invalid profile boost duration");
      db.prepare(`UPDATE profiles SET boost_active = 1,
        boost_expires_at = datetime(MAX(COALESCE(strftime('%s', boost_expires_at), 0), strftime('%s', 'now')) + ?, 'unixepoch')
        WHERE uid = ?`).run(hours * 3600, uid);
      break;
    }
    case "super_likes": {
      const count = Number(effect.count ?? 1);
      if (!Number.isSafeInteger(count) || count < 1 || count > 100) throw new Error("Invalid super-like amount");
      db.prepare("UPDATE profiles SET super_likes_remaining = COALESCE(super_likes_remaining, 0) + ? WHERE uid = ?")
        .run(count * quantity, uid);
      break;
    }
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
      applyItemEffect(uid, { type: 'profile_boost', duration_hours: data.hours || 24 }, 1);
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
  app.get("/api/gamification/dashboard", handleGamificationDashboard);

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
