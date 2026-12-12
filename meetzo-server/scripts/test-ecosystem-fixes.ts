import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import type { AppVariables } from "../src/server/env.js";

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "meetzo-fixes-"));
process.env.NODE_ENV = "test";
process.env.DB_PATH = path.join(tempDir, "meetzo.db");
process.env.DATA_DIR = tempDir;
process.env.PHOTOS_DIR = path.join(tempDir, "photos");
process.env.JWT_SECRET = "test-jwt-secret-must-be-set-0123456789";
process.env.REFRESH_SECRET = "test-refresh-secret-must-be-set-012345";
process.env.INTERNAL_SECRET = "test-internal-secret-must-be-set-01234";
process.env.OTP_SECRET = "test-otp-secret-must-be-set-0123456789";

const { runMigrations } = await import("../src/migrate.js");
const { getDB, closeDB } = await import("../src/server/env.js");
const { registerEcosystemRoutes } = await import("../src/server/ecosystem.js");
const { registerGamificationRoutes } = await import("../src/server/gamification.js");
const {
  awardLoyaltyPoints,
  processDailyLogin,
  claimAchievementBonus,
  processAnniversaryGift,
  getLoyaltyStatus,
  getLoyaltyTransactions,
} = await import("../src/server/loyaltyProgram.js");
const { initiateCall } = await import("../src/server/voiceVideoMessages.js");
const { assessPasswordStrength } = await import("../src/server/accountSecurity.js");

runMigrations();
const db = getDB();
const now = new Date().toISOString();

// Seed two users (one created 2 years ago for anniversary testing)
const twoYearsAgo = new Date(Date.now() - 2 * 366 * 86_400_000).toISOString();
await db.prepare(
  "INSERT INTO profiles (uid, email, full_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
).bind("user-loyalty-1", "loyalty1@example.com", "Loyalty One", twoYearsAgo, now).run();
await db.prepare(
  "INSERT INTO profiles (uid, email, full_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
).bind("user-loyalty-2", "loyalty2@example.com", "Loyalty Two", now, now).run();

// 1. Loyalty awardLoyaltyPoints (previously crashed with RangeError: Too many parameter values)
const firstAward = await awardLoyaltyPoints("user-loyalty-1", "bonus", 60, "Welcome bonus");
assert.equal(firstAward.newBalance, 60);
const secondAward = await awardLoyaltyPoints("user-loyalty-1", "bonus", 50, "Extra bonus");
assert.equal(secondAward.newBalance, 110);
assert.equal(secondAward.tier, "silver");

const statusAfter = await getLoyaltyStatus("user-loyalty-1");
assert.ok(statusAfter, "loyalty status exists");
assert.equal(statusAfter.points, 110);
assert.equal(statusAfter.totalLifetimePoints, 110, "totalLifetimePoints must not double-count on conflict");

const concurrentAwards = await Promise.all([
  awardLoyaltyPoints("user-loyalty-2", "bonus", 60, "First award"),
  awardLoyaltyPoints("user-loyalty-2", "bonus", 50, "Second award"),
]);
assert.equal(concurrentAwards.at(-1)?.newBalance, 110);
assert.equal((await getLoyaltyStatus("user-loyalty-2")).points, 110, "concurrent awards must both reach the balance");

// 2. Daily login streak & idempotency
const [login1, loginSameDay] = await Promise.all([
  processDailyLogin("user-loyalty-1"),
  processDailyLogin("user-loyalty-1"),
]);
assert.equal(login1.streak, 1);
assert.equal(login1.reward, 10);
assert.equal(loginSameDay.streak, 1);
assert.equal(loginSameDay.reward, 0, "repeat daily login same day must not grant reward");
assert.equal(loginSameDay.alreadyLoggedIn, true);
assert.equal((await getLoyaltyStatus("user-loyalty-1")).dailyLoginClaimed, true);

// Simulate stale login from 3 days ago -> streak resets to 1
const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000).toISOString().split("T")[0];
await db.prepare("UPDATE loyalty_balances SET last_login_date = ?, anniversary_streak = 5 WHERE uid = ?")
  .bind(threeDaysAgo, "user-loyalty-1").run();
assert.equal((await getLoyaltyStatus("user-loyalty-1")).anniversaryStreak, 0, "expired streak is reset in the status response");
const loginAfterGap = await processDailyLogin("user-loyalty-1");
assert.equal(loginAfterGap.streak, 1, "skipped days reset streak to 1");

const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
await db.prepare("UPDATE loyalty_balances SET last_login_date = ?, anniversary_streak = 6 WHERE uid = ?")
  .bind(yesterday, "user-loyalty-2").run();
assert.equal((await getLoyaltyStatus("user-loyalty-2")).nextDailyLoginReward, 50);
assert.equal((await processDailyLogin("user-loyalty-2")).reward, 50);

// 3. Achievement bonus updates tier and lifetime points
const [ach, repeatAchievement] = await Promise.all([
  claimAchievementBonus("user-loyalty-1", "profile_complete"),
  claimAchievementBonus("user-loyalty-1", "profile_complete"),
]);
assert.equal(ach.claimed, true);
assert.equal(ach.points, 200);
assert.equal(repeatAchievement.claimed, false);
const statusAfterAch = await getLoyaltyStatus("user-loyalty-1");
assert.equal(statusAfterAch?.points, 330);
assert.equal(statusAfterAch?.totalLifetimePoints, 330);

// 4. Anniversary gift cannot be claimed twice for the same year
db.raw.exec(`
  CREATE TEMP TRIGGER fail_anniversary_award BEFORE INSERT ON loyalty_transactions
  WHEN NEW.type = 'anniversary' BEGIN
    SELECT RAISE(ABORT, 'Test ledger failure');
  END
`);
await assert.rejects(() => processAnniversaryGift("user-loyalty-1"), /Test ledger failure/);
db.raw.exec("DROP TRIGGER fail_anniversary_award");
assert.equal((await getLoyaltyStatus("user-loyalty-1")).points, 330, "failed ledger write rolls back the balance");
const [anniv1, anniv2] = await Promise.all([
  processAnniversaryGift("user-loyalty-1"),
  processAnniversaryGift("user-loyalty-1"),
]);
assert.ok(anniv1 && anniv1.points === 100);
assert.equal(anniv2, null, "anniversary gift for same year cannot be claimed twice");

// 5. Malformed metadata_json does not throw
await db.prepare(
  "INSERT INTO loyalty_transactions (id, uid, amount, type, description, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
).bind("bad-meta-tx", "user-loyalty-1", 5, "bonus", "Bad JSON test", "{not-json", now).run();
const txPage = await getLoyaltyTransactions("user-loyalty-1", 20, 0);
assert.ok(txPage.transactions.some((t) => t.id === "bad-meta-tx" && t.metadata === undefined));
assert.equal(txPage.transactions.length, 7);
assert.equal((await getLoyaltyTransactions("user-loyalty-1", 6)).hasMore, true);
assert.equal((await getLoyaltyTransactions("user-loyalty-1", 7)).hasMore, false);

const loyaltyApi = new Hono<{ Variables: AppVariables }>();
loyaltyApi.use("/api/loyalty/*", async (c, next) => {
  c.set("user", { uid: "user-loyalty-1" });
  await next();
});
registerEcosystemRoutes(loyaltyApi);
const statusResponse = await loyaltyApi.request("/api/loyalty/status");
assert.equal(statusResponse.status, 200);
const statusPayload = await statusResponse.json() as Awaited<ReturnType<typeof getLoyaltyStatus>>;
assert.equal(statusPayload.dailyLoginClaimed, true);
const replayResponse = await loyaltyApi.request("/api/loyalty/daily-login", { method: "POST" });
assert.equal(replayResponse.status, 200);
assert.deepEqual(await replayResponse.json(), { streak: 1, reward: 0, alreadyLoggedIn: true });
const historyResponse = await loyaltyApi.request("/api/loyalty/transactions?limit=invalid&offset=invalid");
assert.equal(historyResponse.status, 200);
const historyPayload = await historyResponse.json() as Awaited<ReturnType<typeof getLoyaltyTransactions>>;
assert.equal(historyPayload.transactions.length, 7);

// 6. Voice/video call session creation (previously had 20 ? vs 21 bind args)
const callSession = await initiateCall("user-loyalty-1", {
  type: "video",
  participantUids: ["user-loyalty-2"],
});
assert.ok(callSession, "call session created");
assert.equal(callSession.status, "ringing");
assert.equal(callSession.participants.length, 2);

// 7. Password strength policy sanity
assert.equal(assessPasswordStrength("password123").label, "very_weak");
assert.ok(["strong", "excellent"].includes(assessPasswordStrength("M3etzo!StrongPass#2026").label));

const shop = new Hono<{ Variables: AppVariables }>();
shop.use("/api/gamification/*", async (c, next) => {
  c.set("user", { uid: c.req.header("X-Test-User") || "user-loyalty-1" });
  await next();
});
shop.onError((error, c) => {
  assert.match(error.message, /Test shop receipt failure/);
  return c.json({ error: "Test shop receipt failure" }, 500);
});
registerGamificationRoutes(shop);
const trialId = "shop_vip_pass_7d";
const catalog = await (await shop.request("/api/gamification/shop")).json() as {
  items: { id: string; coin_price: number; gem_price: number | null; maxPerUser: number | null; purchasedQuantity: number }[];
};
assert.deepEqual(
  Object.fromEntries(catalog.items.map((item) => [item.id, item.coin_price])),
  { shop_boost_2h: 500, shop_boost_6h: 1250, shop_super_likes_3: 900, shop_super_likes_10: 2500, shop_vip_pass_7d: 6000 },
);
assert.equal(catalog.items.find((item) => item.id === trialId)?.gem_price, 90);
assert.equal(catalog.items.find((item) => item.id === trialId)?.maxPerUser, 1);
const seedWallet = db.raw.prepare(`INSERT INTO user_wallets (uid, coins_balance, gems_balance, updated_at) VALUES (?, 12000, 200, CURRENT_TIMESTAMP)
  ON CONFLICT(uid) DO UPDATE SET coins_balance = excluded.coins_balance, gems_balance = excluded.gems_balance`);
seedWallet.run("user-loyalty-1");
seedWallet.run("user-loyalty-2");
const buyTrial = (currency: string, quantity = 1, uid = "user-loyalty-1") => shop.request("/api/gamification/shop/purchase", {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-Test-User": uid },
  body: JSON.stringify({ itemId: trialId, currency, quantity }),
});
assert.equal((await buyTrial("coins", 2)).status, 400);
db.raw.exec(`CREATE TEMP TRIGGER fail_shop_purchase BEFORE INSERT ON user_purchases
  BEGIN SELECT RAISE(ABORT, 'Test shop receipt failure'); END`);
assert.equal((await buyTrial("coins")).status, 500);
db.raw.exec("DROP TRIGGER fail_shop_purchase");
assert.deepEqual(db.raw.prepare("SELECT coins_balance, gems_balance FROM user_wallets WHERE uid = ?").get("user-loyalty-1"),
  { coins_balance: 12000, gems_balance: 200 });
assert.equal(db.raw.prepare("SELECT premium_status FROM profiles WHERE uid = ?").pluck().get("user-loyalty-1"), "inactive");

const attempts = await Promise.all([buyTrial("coins"), buyTrial("gems")]);
assert.deepEqual(attempts.map((response) => response.status).sort(), [200, 400]);
const winningCurrency = attempts[0].ok ? "coins" : "gems";
const profile = db.raw.prepare("SELECT plan_tier, premium_status, premium_expires_at FROM profiles WHERE uid = ?").get("user-loyalty-1") as
  { plan_tier: string; premium_status: string; premium_expires_at: string };
assert.equal(profile.plan_tier, "premium_weekly");
assert.equal(profile.premium_status, "active");
assert.ok(Math.abs(Date.parse(profile.premium_expires_at) - Date.now() - 7 * 86400000) < 30_000);
assert.deepEqual(db.raw.prepare("SELECT coins_balance, gems_balance FROM user_wallets WHERE uid = ?").get("user-loyalty-1"),
  winningCurrency === "coins" ? { coins_balance: 6000, gems_balance: 200 } : { coins_balance: 12000, gems_balance: 110 });
assert.equal(db.raw.prepare("SELECT COUNT(*) FROM wallet_transactions WHERE uid = ? AND reference_id = ?").pluck()
  .get("user-loyalty-1", trialId), 1);

db.raw.prepare("UPDATE user_purchases SET status = 'expired', expires_at = ? WHERE uid = ? AND shop_item_id = ?")
  .run(yesterday, "user-loyalty-1", trialId);
assert.equal((await buyTrial("coins")).status, 400);
const history = await (await shop.request("/api/gamification/shop")).json() as typeof catalog;
assert.equal(history.items.find((item) => item.id === trialId)?.purchasedQuantity, 1);
assert.equal((await buyTrial("coins", 1, "user-loyalty-2")).status, 200);

closeDB();
fs.rmSync(tempDir, { recursive: true, force: true });
console.log("ecosystem-fixes: all regression assertions passed");
