import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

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

// 2. Daily login streak & idempotency
const login1 = await processDailyLogin("user-loyalty-1");
assert.equal(login1.streak, 1);
assert.equal(login1.reward, 10);
const loginSameDay = await processDailyLogin("user-loyalty-1");
assert.equal(loginSameDay.streak, 1);
assert.equal(loginSameDay.reward, 0, "repeat daily login same day must not grant reward");

// Simulate stale login from 3 days ago -> streak resets to 1
const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000).toISOString().split("T")[0];
await db.prepare("UPDATE loyalty_balances SET last_login_date = ?, anniversary_streak = 5 WHERE uid = ?")
  .bind(threeDaysAgo, "user-loyalty-1").run();
const loginAfterGap = await processDailyLogin("user-loyalty-1");
assert.equal(loginAfterGap.streak, 1, "skipped days reset streak to 1");

// 3. Achievement bonus updates tier and lifetime points
const ach = await claimAchievementBonus("user-loyalty-1", "profile_complete");
assert.equal(ach.claimed, true);
assert.equal(ach.points, 200);
const statusAfterAch = await getLoyaltyStatus("user-loyalty-1");
assert.equal(statusAfterAch?.points, 330);
assert.equal(statusAfterAch?.totalLifetimePoints, 330);

// 4. Anniversary gift cannot be claimed twice for the same year
const anniv1 = await processAnniversaryGift("user-loyalty-1");
assert.ok(anniv1 && anniv1.points === 100);
const anniv2 = await processAnniversaryGift("user-loyalty-1");
assert.equal(anniv2, null, "anniversary gift for same year cannot be claimed twice");

// 5. Malformed metadata_json does not throw
await db.prepare(
  "INSERT INTO loyalty_transactions (id, uid, amount, type, description, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
).bind("bad-meta-tx", "user-loyalty-1", 5, "bonus", "Bad JSON test", "{not-json", now).run();
const txPage = await getLoyaltyTransactions("user-loyalty-1", 20, 0);
assert.ok(txPage.transactions.some((t) => t.id === "bad-meta-tx" && t.metadata === undefined));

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

closeDB();
fs.rmSync(tempDir, { recursive: true, force: true });
console.log("ecosystem-fixes: all regression assertions passed");
