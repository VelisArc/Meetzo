import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { Hono } from "hono";
import { WebSocket, WebSocketServer } from "ws";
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
process.env.AI_PROVIDER = "disabled-for-test";

const { runMigrations } = await import("../src/migrate.js");
const { getDB, closeDB, getPhotos } = await import("../src/server/env.js");
const { registerEcosystemRoutes } = await import("../src/server/ecosystem.js");
const { registerGamificationRoutes } = await import("../src/server/gamification.js");
const { registerVirtualGiftsRoutes } = await import("../src/server/virtualGifts.js");
const { registerAIConversationRoutes } = await import("../src/server/aiConversation.js");
const { registerCoupleSpaceRoutes } = await import("../src/server/coupleSpace.js");
const { registerVideoProfilesRoutes } = await import("../src/server/videoProfiles.js");
const { handleAdminUserUpdate, handlePhotoServe } = await import("../src/server/api.js");
const { optionalUser, requireUser, handleAuthMe, handleAuthToken, handlePasswordLogin } = await import("../src/server/auth.js");
const { handleRevokeOtherSessions } = await import("../src/server/auth.js");
const { hashPassword } = await import("../src/server/passwords.js");
const { isIncompleteProfileMutationAllowed } = await import("../src/server/accountAccess.js");
const { createChatServer } = await import("../src/server/chat.js");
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
await db.prepare(
  "INSERT INTO profiles (uid, email, full_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
).bind("user-incomplete", "incomplete@example.com", "New User", now, now).run();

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
loyaltyApi.use("/api/*", async (c, next) => {
  c.set("user", { uid: c.req.header("X-Test-User") || "user-loyalty-1" });
  await next();
});
registerEcosystemRoutes(loyaltyApi);
assert.equal((await loyaltyApi.request("/api/loyalty/daily-login", {
  method: "POST", headers: { "X-Test-User": "user-incomplete" },
})).status, 403, "incomplete profiles must not claim daily login rewards");
assert.equal((await loyaltyApi.request("/api/loyalty/achievements", {
  method: "POST", headers: { "X-Test-User": "user-incomplete", "content-type": "application/json" },
  body: JSON.stringify({ achievement: "profile_complete" }),
})).status, 403, "incomplete profiles must not claim loyalty achievements");
assert.equal(isIncompleteProfileMutationAllowed("GET", "/api/gamification/dashboard"), true);
assert.equal(isIncompleteProfileMutationAllowed("POST", "/api/profile"), true);
assert.equal(isIncompleteProfileMutationAllowed("POST", "/api/photo"), true);
assert.equal(isIncompleteProfileMutationAllowed("POST", "/api/profile/voice-intro"), false);
assert.equal(isIncompleteProfileMutationAllowed("POST", "/api/profile/verification"), false);
assert.equal(isIncompleteProfileMutationAllowed("POST", "/api/story-media"), false);
assert.equal(isIncompleteProfileMutationAllowed("POST", "/api/stories"), false);
assert.equal(isIncompleteProfileMutationAllowed("POST", "/api/feed/posts"), false);
assert.equal(isIncompleteProfileMutationAllowed("POST", "/api/gamification/wallet/daily-bonus"), false);
assert.equal(isIncompleteProfileMutationAllowed("POST", "/api/couple/spaces"), false);
assert.equal(isIncompleteProfileMutationAllowed("POST", "/api/messages"), false);
db.raw.prepare("UPDATE profiles SET age = 25, gender = 'man', location = 'India', photos = ? WHERE uid IN ('user-loyalty-1', 'user-loyalty-2')")
  .run(JSON.stringify(["https://meetzo.online/test-photo.jpg"]));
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
assert.equal((await shop.request("/api/gamification/wallet/daily-bonus", {
  method: "POST", headers: { "X-Test-User": "user-incomplete" },
})).status, 403, "incomplete profiles must not claim daily bonus");
assert.equal((await shop.request("/api/gamification/rewards/reward_starter_coins/claim", {
  method: "POST", headers: { "X-Test-User": "user-incomplete" },
})).status, 403, "incomplete profiles must not claim rewards");
assert.equal((await shop.request("/api/gamification/shop/purchase", {
  method: "POST", headers: { "Content-Type": "application/json", "X-Test-User": "user-incomplete" },
  body: JSON.stringify({ itemId: "shop_boost_2h", currency: "coins", quantity: 1 }),
})).status, 403, "incomplete profiles must not buy shop items");
assert.equal(db.raw.prepare("SELECT coins_balance FROM user_wallets WHERE uid = ?").pluck().get("user-incomplete"), undefined);
const boostId = "shop_boost_2h";
const catalog = await (await shop.request("/api/gamification/shop")).json() as {
  items: { id: string; coin_price: number; gem_price: number | null; maxPerUser: number | null; purchasedQuantity: number }[];
};
assert.deepEqual(
  Object.fromEntries(catalog.items.map((item) => [item.id, item.coin_price])),
  { shop_boost_2h: 500, shop_boost_6h: 1250, shop_super_likes_3: 900, shop_super_likes_10: 2500 },
);
assert.equal(catalog.items.find((item) => item.id === "shop_vip_pass_7d"), undefined, "coin-purchased premium subscriptions must not appear in shop");
const seedWallet = db.raw.prepare(`INSERT INTO user_wallets (uid, coins_balance, gems_balance, updated_at) VALUES (?, 12000, 200, CURRENT_TIMESTAMP)
  ON CONFLICT(uid) DO UPDATE SET coins_balance = excluded.coins_balance, gems_balance = excluded.gems_balance`);
seedWallet.run("user-loyalty-1");
seedWallet.run("user-loyalty-2");
const buyItem = (itemId: string, currency: string, quantity = 1, uid = "user-loyalty-1") => shop.request("/api/gamification/shop/purchase", {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-Test-User": uid },
  body: JSON.stringify({ itemId, currency, quantity }),
});
assert.equal((await buyItem("shop_vip_pass_7d", "coins", 1)).status, 404);
db.raw.exec(`CREATE TEMP TRIGGER fail_shop_purchase BEFORE INSERT ON user_purchases
  BEGIN SELECT RAISE(ABORT, 'Test shop receipt failure'); END`);
assert.equal((await buyItem(boostId, "coins")).status, 500);
db.raw.exec("DROP TRIGGER fail_shop_purchase");
assert.deepEqual(db.raw.prepare("SELECT coins_balance, gems_balance FROM user_wallets WHERE uid = ?").get("user-loyalty-1"),
  { coins_balance: 12000, gems_balance: 200 });
assert.equal(db.raw.prepare("SELECT premium_status FROM profiles WHERE uid = ?").pluck().get("user-loyalty-1"), "inactive");

assert.equal((await buyItem(boostId, "gems")).status, 400);
assert.equal((await buyItem(boostId, "coins", 1, "user-loyalty-1")).status, 200);
assert.equal((await buyItem(boostId, "coins", 1, "user-loyalty-2")).status, 200);
assert.deepEqual(db.raw.prepare("SELECT coins_balance, gems_balance FROM user_wallets WHERE uid = ?").get("user-loyalty-1"),
  { coins_balance: 11500, gems_balance: 200 });
assert.equal(db.raw.prepare("SELECT COUNT(*) FROM wallet_transactions WHERE uid = ? AND reference_id = ?").pluck()
  .get("user-loyalty-1", boostId), 1);
const history = await (await shop.request("/api/gamification/shop")).json() as typeof catalog;
assert.equal(history.items.find((item) => item.id === boostId)?.purchasedQuantity, 1);

const rewardCatalog = await (await shop.request("/api/gamification/rewards")).json() as {
  rewards: Array<{ id: string; cost_xp: number; cost_coins: number }>;
};
assert.equal(rewardCatalog.rewards.find((item: { id: string }) => item.id === "reward_vip_3d"), undefined, "premium trial rewards must not be claimable from catalog");
assert.equal(rewardCatalog.rewards.find((item: { id: string }) => item.id === "reward_starter_coins").cost_xp, 1000);
assert.equal(rewardCatalog.rewards.find((item: { id: string }) => item.id === "reward_super_like_pair").cost_coins, 6000);
const lowXp = await shop.request("/api/gamification/rewards/reward_starter_coins/claim", { method: "POST" });
assert.equal(lowXp.status, 402);
assert.equal((await lowXp.json() as { currency: string }).currency, "xp");
assert.equal((await shop.request("/api/gamification/rewards/reward_starter_coins/claim", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ costXp: 100, costCoins: 0 }),
})).status, 409, "a stale price cannot debit the account");

db.raw.prepare("INSERT INTO user_streaks (uid, total_xp, level, xp_to_next_level, updated_at) VALUES (?, 0, 2, 1500, ?) ON CONFLICT(uid) DO UPDATE SET total_xp=0, level=2, xp_to_next_level=1500")
  .run("user-loyalty-1", now);
assert.equal((await shop.request("/api/gamification/rewards/reward_starter_coins/claim", { method: "POST" })).status, 200);
assert.equal(db.raw.prepare("SELECT claim_count FROM user_claimed_rewards WHERE uid=? AND reward_id='reward_starter_coins'").pluck().get("user-loyalty-1"), 1);
assert.equal(db.raw.prepare("SELECT coins_balance FROM user_wallets WHERE uid=?").pluck().get("user-loyalty-1"), 11700);

db.raw.exec("UPDATE rewards_catalog SET stock = 1 WHERE id = 'reward_super_like_pair'");
const claims = await Promise.all(["user-loyalty-1", "user-loyalty-2"].map((uid) =>
  shop.request("/api/gamification/rewards/reward_super_like_pair/claim", { method: "POST", headers: { "X-Test-User": uid } })));
assert.deepEqual(claims.map((response) => response.status).sort(), [200, 409]);
assert.equal(db.raw.prepare("SELECT SUM(claim_count) FROM user_claimed_rewards WHERE reward_id='reward_super_like_pair'").pluck().get(), 1);

const gifts = new Hono<{ Variables: AppVariables }>();
gifts.use("*", async (c, next) => { c.set("user", { uid: c.req.header("X-Test-User") || "user-loyalty-1" }); await next(); });
registerVirtualGiftsRoutes(gifts);
db.raw.prepare("INSERT INTO friend_connections (id, requester_uid, addressee_uid, status, initiated_at) VALUES (?, ?, ?, 'accepted', ?)")
  .run("gift-test-connection", "user-loyalty-1", "user-loyalty-2", now);
db.raw.prepare("INSERT INTO friend_connections (id, requester_uid, addressee_uid, status, initiated_at) VALUES (?, ?, ?, 'accepted', ?)")
  .run("gift-test-incomplete", "user-incomplete", "user-loyalty-2", now);
const blockedIncompleteGift = await gifts.request("/api/gifts/send", {
  method: "POST", headers: { "content-type": "application/json", "X-Test-User": "user-incomplete" },
  body: JSON.stringify({ toUid: "user-loyalty-2", giftId: "gift_heart", message: "Incomplete profile test" }),
});
assert.equal(blockedIncompleteGift.status, 403);
assert.equal((await blockedIncompleteGift.json() as { code: string }).code, "profile_incomplete");
const recipients = await (await gifts.request("/api/gifts/recipients")).json() as { recipients: Array<{ uid: string }> };
assert.ok(recipients.recipients.some((recipient: { uid: string }) => recipient.uid === "user-loyalty-2"));
const giftCatalog = await (await gifts.request("/api/gifts/catalog")).json() as { gifts: Array<{ id: string; price: number }> };
assert.equal(giftCatalog.gifts.find((item: { id: string }) => item.id === "gift_heart").price, 25);
const sendGift = () => gifts.request("/api/gifts/send", {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ toUid: "user-loyalty-2", giftId: "gift_heart", message: "Thank you", expectedPrice: 25, requestId: "test-gift-receipt-01" }),
});
const firstGift = await sendGift();
const repeatedGift = await sendGift();
assert.equal(firstGift.status, 200);
assert.equal(repeatedGift.status, 200);
assert.equal((await firstGift.json() as { transactionId: string }).transactionId,
  (await repeatedGift.json() as { transactionId: string }).transactionId);
assert.equal(db.raw.prepare("SELECT COUNT(*) FROM gift_transactions WHERE request_id = ?").pluck().get("test-gift-receipt-01"), 1);
const giftHistory = await (await gifts.request("/api/gifts/history")).json() as {
  transactions: { message: string; giftName: string }[];
};
assert.equal(giftHistory.transactions[0].message, "Thank you");
assert.equal(giftHistory.transactions[0].giftName, "Red Heart");

const password = "M3etzo!LocalRegression#2026";
db.raw.prepare("UPDATE profiles SET password_hash = ? WHERE uid = ?")
  .run(await hashPassword(password), "user-loyalty-2");
const authApp = new Hono<{ Variables: AppVariables }>();
authApp.post("/login", handlePasswordLogin);
authApp.get("/me", optionalUser, handleAuthMe);
authApp.post("/token", handleAuthToken);
authApp.get("/private", requireUser, (c) => c.json({ ok: true }));
authApp.post("/revoke-others", requireUser, handleRevokeOtherSessions);
const credentials = () => authApp.request("/login", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "loyalty2@example.com", password }),
});
const loggedIn = await credentials();
assert.equal(loggedIn.status, 200);
const session = await loggedIn.json() as { accessToken: string; refreshToken: string };
const headers = { Authorization: "Bearer " + session.accessToken };
assert.equal((await authApp.request("/private", { headers })).status, 200);
db.raw.exec("UPDATE profiles SET moderation_status='banned' WHERE uid='user-loyalty-2'");
const denied = await authApp.request("/private", { headers });
assert.equal(denied.status, 401);
assert.equal((await denied.json() as { reason: string }).reason, "account_suspended");
assert.equal((await authApp.request("/me", { headers })).status, 401);
assert.equal((await credentials()).status, 403);
const refresh = () => authApp.request("/token", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refreshToken: session.refreshToken }),
});
assert.equal((await refresh()).status, 401);
assert.ok(db.raw.prepare("SELECT revoked_at FROM user_sessions WHERE uid=?").pluck().get("user-loyalty-2"));
db.raw.exec("UPDATE profiles SET moderation_status='clear' WHERE uid='user-loyalty-2'");
assert.equal((await authApp.request("/private", { headers })).status, 401);
assert.equal((await refresh()).status, 401);
const signedInAgain = await credentials();
assert.equal(signedInAgain.status, 200);
const freshSession = await signedInAgain.json() as { accessToken: string };

db.raw.prepare("INSERT INTO admin_roles (uid, role, granted_at, updated_at) VALUES (?, 'admin', ?, ?)")
  .run("user-loyalty-1", now, now);
const admin = new Hono<{ Variables: AppVariables }>();
admin.use("*", async (c, next) => { c.set("user", { uid: "user-loyalty-1" }); await next(); });
admin.patch("/api/admin/user/:uid", handleAdminUserUpdate);
const setModerationStatus = (moderationStatus: "banned" | "clear") => admin.request("/api/admin/user/user-loyalty-2", {
  method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ moderationStatus }),
});

const sockets = new WebSocketServer({ port: 0, host: "127.0.0.1" });
createChatServer(sockets);
await once(sockets, "listening", { signal: AbortSignal.timeout(5000) });
const address = sockets.address();
assert.ok(address && typeof address !== "string");
const socket = new WebSocket("ws://127.0.0.1:" + address.port + "/chat");
try {
  await once(socket, "open", { signal: AbortSignal.timeout(5000) });
  const accepted = once(socket, "message", { signal: AbortSignal.timeout(5000) });
  socket.send(JSON.stringify({ event: "authenticate", payload: { idToken: freshSession.accessToken } }));
  const [frame] = await accepted;
  assert.equal(JSON.parse(String(frame)).event, "authenticated");
  const otherLogin = await credentials();
  assert.equal(otherLogin.status, 200);
  const otherSession = await otherLogin.json() as { accessToken: string };
  const otherSocket = new WebSocket("ws://127.0.0.1:" + address.port + "/chat");
  try {
    await once(otherSocket, "open", { signal: AbortSignal.timeout(5000) });
    const otherAccepted = once(otherSocket, "message", { signal: AbortSignal.timeout(5000) });
    otherSocket.send(JSON.stringify({ event: "authenticate", payload: { idToken: otherSession.accessToken } }));
    assert.equal(JSON.parse(String((await otherAccepted)[0])).event, "authenticated");
    const otherClosed = once(otherSocket, "close", { signal: AbortSignal.timeout(5000) });
    assert.equal((await authApp.request("/revoke-others", {
      method: "POST", headers: { Authorization: "Bearer " + freshSession.accessToken },
    })).status, 200);
    assert.equal((await otherClosed)[0], 4001);
    assert.equal(socket.readyState, WebSocket.OPEN, "the current device remains connected");
    assert.ok(db.raw.prepare("SELECT 1 FROM security_events WHERE uid=? AND type='sessions_revoked' LIMIT 1")
      .get("user-loyalty-2"), "device revocation is recorded in the security history");
    assert.equal((await authApp.request("/private", { headers: { Authorization: "Bearer " + otherSession.accessToken } })).status, 401);
  } finally { otherSocket.terminate(); }
  const revoked = once(socket, "close", { signal: AbortSignal.timeout(5000) });
  assert.equal((await setModerationStatus("banned")).status, 200);
  const [code, reason] = await revoked;
  assert.equal(code, 4003);
  assert.equal(String(reason), "account_suspended");
  assert.equal((await setModerationStatus("clear")).status, 200);
} finally {
  socket.terminate();
  await new Promise<void>((resolve) => sockets.close(() => resolve()));
}

db.raw.prepare("INSERT INTO matches (id, users, created_at) VALUES (?, ?, ?)")
  .run("starter-regression", JSON.stringify(["user-loyalty-1", "user-loyalty-2"]), now);
const chat = new Hono<{ Variables: AppVariables }>();
chat.use("*", async (c, next) => { c.set("user", { uid: "user-loyalty-1" }); await next(); });
registerAIConversationRoutes(chat);
let excludeStarterIds: string[] = [];
for (let index = 0; index < 6; index++) {
  const response = await chat.request("/api/ai/conversation-starters", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ matchId: "starter-regression", count: 4, locale: "en", excludeStarterIds }),
  });
  assert.equal(response.status, 200);
  const data = await response.json() as { starters: Array<{ id: string }> };
  assert.equal(data.starters.length, 4, "fresh suggestions remain available without the external AI provider");
  excludeStarterIds = data.starters.map((item: { id: string }) => item.id);
}

const couple = new Hono<{ Variables: AppVariables }>();
couple.use("/api/*", async (c, next) => {
  c.set("user", { uid: c.req.header("X-Test-User") || "user-loyalty-1" });
  await next();
});
registerCoupleSpaceRoutes(couple);
registerVideoProfilesRoutes(couple);
couple.get("/photos/*", handlePhotoServe);
db.raw.prepare("INSERT INTO couple_spaces (id, match_id, status, requested_by, created_at, updated_at) VALUES (?, ?, 'active', ?, ?, ?)")
  .run("couple-regression", "starter-regression", "user-loyalty-1", now, now);
const insertMember = db.raw.prepare("INSERT INTO couple_members (space_id, uid, consent, created_at, updated_at) VALUES ('couple-regression', ?, 'accepted', ?, ?)");
insertMember.run("user-loyalty-1", now, now);
insertMember.run("user-loyalty-2", now, now);
const memoryPath = "/api/couple/spaces/couple-regression/memories";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9vwAAAAASUVORK5CYII=", "base64");
const form = new FormData();
form.set("title", "Shared memory");
form.set("memoryOn", "2026-12-12");
form.set("file", new File([new Uint8Array(png)], "memory.png", { type: "image/png" }));
const savedMemory = await couple.request(memoryPath, { method: "POST", body: form });
assert.equal(savedMemory.status, 201, await savedMemory.clone().text());
const saved = await savedMemory.json() as { memory: { id: string; photoUrl: string } };
const partnerPhoto = await couple.request(saved.memory.photoUrl, { headers: { "X-Test-User": "user-loyalty-2" } });
assert.equal(partnerPhoto.status, 200);
assert.deepEqual(Buffer.from(await partnerPhoto.arrayBuffer()), png);
assert.equal((await couple.request(saved.memory.photoUrl, { headers: { "X-Test-User": "another-member" } })).status, 404);
const privateKey = db.raw.prepare("SELECT photo_url FROM couple_memories WHERE id=?").pluck().get(saved.memory.id);
assert.equal((await couple.request("/photos/" + privateKey)).status, 404);

assert.equal((await couple.request("/api/couple/spaces/couple-regression/pause", { method: "POST" })).status, 200);
assert.equal((await couple.request(memoryPath, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Another memory" }),
})).status, 409);
assert.equal((await couple.request("/api/couple/spaces/couple-regression/resume", {
  method: "POST", headers: { "X-Test-User": "user-loyalty-2" },
})).status, 200);
assert.equal((await couple.request("/api/couple/spaces/couple-regression/milestones", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
    title: "First trip", happenedOn: "2026-12-12", recurrence: "yearly", description: "A real milestone", category: "first_trip",
  }),
})).status, 201);

const sampleVideo = Buffer.from("story-video-byte-range-fixture");
const sampleKey = "user-loyalty-1/stories/sample.mp4";
await getPhotos().put(sampleKey, sampleVideo, {
  httpMetadata: { contentType: "video/mp4" },
  customMetadata: { uid: "user-loyalty-1", mediaKind: "story-video" },
});
db.raw.prepare("INSERT INTO stories (id, uid, media_url, media_type, visibility, status, created_at, expires_at) VALUES (?, ?, ?, 'video', 'matches', 'active', ?, ?)")
  .run("video-regression", "user-loyalty-1", "/photos/" + sampleKey, now, new Date(Date.now() + 86_400_000).toISOString());
const partial = await couple.request("/api/stories/video-regression/media", { headers: { Range: "bytes=2-5" } });
assert.equal(partial.status, 206);
assert.equal(partial.headers.get("content-range"), "bytes 2-5/" + sampleVideo.length);
assert.deepEqual(Buffer.from(await partial.arrayBuffer()), sampleVideo.subarray(2, 6));
assert.equal((await couple.request("/api/stories/video-regression/media", { headers: { Range: "bytes=1000-" } })).status, 416);

closeDB();
fs.rmSync(tempDir, { recursive: true, force: true });
console.log("ecosystem-fixes: all regression assertions passed");
