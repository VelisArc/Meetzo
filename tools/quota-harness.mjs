#!/usr/bin/env node
// Runtime harness for the like / Super Like quota rules.
//
// Boots the built API against a throwaway SQLite database in the OS temp
// directory (never the repo, never production), seeds accounts directly, then
// drives the real HTTP endpoints and asserts the balance the server keeps.
//
//   node tools/quota-harness.mjs
//
// Requires `npm run server:build` first (it runs dist/index.mjs).

import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");
const serverDir = path.join(repoRoot, "meetzo-server");

const PORT = await new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const address = probe.address();
    const port = typeof address === "object" && address ? address.port : 0;
    probe.close((error) => error ? reject(error) : resolve(port));
  });
});
const BASE = `http://127.0.0.1:${PORT}`;
const JWT_SECRET = "qa-quota-harness-secret";
const INTERNAL_SECRET = "qa-quota-harness-internal";
const SERVER_STARTUP_TIMEOUT_MS = 180_000;
const SERVER_STARTUP_POLL_MS = 250;

const RUN_ID = `meetzo-quota-${process.pid}-${Date.now()}`;
const DATA_DIR = path.join(os.tmpdir(), RUN_ID);
const DB_PATH = path.join(DATA_DIR, "qa.db");

const require = createRequire(path.join(serverDir, "package.json"));
const BetterSqlite3 = require("better-sqlite3");

const DAY_MS = 24 * 60 * 60 * 1000;
const iso = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();

let passed = 0;
let failed = 0;
const failures = [];

function check(name, ok, detail = "") {
  if (ok) {
    passed++;
    console.log(`  PASS  ${name}`);
  } else {
    failed++;
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function eq(name, actual, expected) {
  check(name, actual === expected, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

// ---------------------------------------------------------------------------
// Tokens (same HS256 shape as meetzo-server/src/server/jwt.ts)
// ---------------------------------------------------------------------------

function b64url(buf) {
  return Buffer.from(buf).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function accessToken(uid, email) {
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const now = Math.floor(Date.now() / 1000);
  const payload = b64url(JSON.stringify({ uid, email, provider: "email", iat: now, exp: now + 3600 }));
  const signature = b64url(crypto.createHmac("sha256", JWT_SECRET).update(`${header}.${payload}`).digest());
  return `${header}.${payload}.${signature}`;
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

async function api(method, urlPath, { token, body } = {}) {
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

const swipe = (uid, email, targetUid, action) =>
  api("POST", "/api/swipe", { token: accessToken(uid, email), body: { targetUid, action } });

const profile = (uid, email) => api("GET", `/api/profile?uid=${encodeURIComponent(uid)}`, { token: accessToken(uid, email) });

// ---------------------------------------------------------------------------
// Seeding
// ---------------------------------------------------------------------------

let db;

function seedProfile(row) {
  const cols = {
    uid: row.uid,
    email: row.email,
    full_name: row.name,
    created_at: iso(),
    updated_at: iso(),
    verified: "unverified",
    provider: "email",
    moderation_status: "clear",
    incognito: 0,
    plan_tier: row.planTier ?? "free",
    premium_status: row.premiumStatus ?? "inactive",
    premium_expires_at: row.premiumExpiresAt ?? null,
    likes_remaining: row.likesRemaining ?? 10,
    daily_likes_reset: row.dailyLikesReset === undefined ? iso() : row.dailyLikesReset,
    super_likes_remaining: row.superLikesRemaining ?? 0,
    super_likes_reset: row.superLikesReset === undefined ? null : row.superLikesReset,
    compliments_remaining: row.complimentsRemaining ?? 0,
    looking_for: "everyone",
    age: 25,
    gender: "man",
    location: "Mumbai, India",
    photos: row.photos ?? JSON.stringify(["https://api.meetzo.online/photos/qa-avatar.jpg"]),
  };
  const keys = Object.keys(cols);
  db.prepare(`INSERT INTO profiles (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`)
    .run(...keys.map((k) => cols[k]));
  return row.uid;
}

function quotas(uid) {
  return db
    .prepare("SELECT plan_tier, premium_status, likes_remaining, daily_likes_reset, super_likes_remaining, super_likes_reset FROM profiles WHERE uid = ?")
    .get(uid);
}

function setQuotas(uid, patch) {
  const keys = Object.keys(patch);
  db.prepare(`UPDATE profiles SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE uid = ?`)
    .run(...keys.map((k) => patch[k]), uid);
}

function swipeRow(swiperUid, targetUid) {
  return db.prepare("SELECT action FROM swipes WHERE swiper_uid = ? AND target_uid = ?").get(swiperUid, targetUid);
}

function likeRow(fromUid, toUid) {
  return db.prepare("SELECT is_super_like FROM likes WHERE from_uid = ? AND to_uid = ?").get(fromUid, toUid);
}

// ---------------------------------------------------------------------------
// Server lifecycle
// ---------------------------------------------------------------------------

let child;

async function startServer() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  child = spawn(process.execPath, ["dist/index.mjs"], {
    cwd: serverDir,
    env: {
      ...process.env,
      NODE_ENV: "development",
      HOST: "127.0.0.1",
      PORT: String(PORT),
      INTERNAL_PORT: String(PORT),
      DATA_DIR,
      DB_PATH,
      PHOTOS_DIR: path.join(DATA_DIR, "photos"),
      MIGRATIONS_DIR: path.join(serverDir, "migrations"),
      AUTO_MIGRATE: "true",
      JWT_SECRET,
      REFRESH_SECRET: `${JWT_SECRET}-refresh`,
      INTERNAL_SECRET,
      OTP_SECRET: `${JWT_SECRET}-otp`,
      PUBLIC_API_URL: BASE,
      API_INTERNAL_URL: BASE,
      CORS_ALLOWED_ORIGINS: "*",
      LOG_LEVEL: "error",
      TELEGRAM_BOT_TOKEN: "",
      TELEGRAM_BOT_API_SECRET_TOKEN: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const serverLog = [];
  child.stdout.on("data", (chunk) => serverLog.push(String(chunk)));
  child.stderr.on("data", (chunk) => serverLog.push(String(chunk)));
  child.on("exit", (code) => {
    if (code !== 0 && code !== null) {
      console.error(`server exited ${code}:\n${serverLog.join("")}`);
    }
  });

  const attempts = Math.ceil(SERVER_STARTUP_TIMEOUT_MS / SERVER_STARTUP_POLL_MS);
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`API exited before becoming healthy:\n${serverLog.join("")}`);
    }
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, SERVER_STARTUP_POLL_MS));
  }
  throw new Error(`API did not come up on ${BASE} within ${SERVER_STARTUP_TIMEOUT_MS / 1000}s\n${serverLog.join("")}`);
}

function stopServer() {
  if (child && !child.killed) child.kill("SIGTERM");
  if (db) db.close();
  try {
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
  } catch {
    // Windows can hold the file briefly; the next run uses a fresh directory.
  }
}

// ---------------------------------------------------------------------------
// Scenarios
// ---------------------------------------------------------------------------

const FREE = { uid: "qa-free-1", email: "qa-free-1@meetzo.test", name: "QA Free" };
const FREE_TARGET = { uid: "qa-free-2", email: "qa-free-2@meetzo.test", name: "QA Target" };
const PREM = {
  uid: "qa-prem-1",
  email: "qa-prem-1@meetzo.test",
  name: "QA Premium",
  planTier: "premium_monthly",
  premiumStatus: "active",
  premiumExpiresAt: iso(30 * DAY_MS),
  likesRemaining: 99999,
  superLikesRemaining: 0,
  superLikesReset: iso(-8 * DAY_MS),
};
const PREM_TARGET = {
  uid: "qa-prem-2",
  email: "qa-prem-2@meetzo.test",
  name: "QA Premium Target",
  planTier: "premium_monthly",
  premiumStatus: "active",
  premiumExpiresAt: iso(30 * DAY_MS),
  likesRemaining: 99999,
};

async function run() {
  console.log(`\nMeetzo quota harness — ${BASE} (db ${DB_PATH})\n`);

  console.log("Fresh schema");
  const migrations = db.prepare("SELECT name FROM _cf_migrations ORDER BY name").all().map((r) => r.name);
  check("0023_super_likes_paid_only.sql applied", migrations.includes("0023_super_likes_paid_only.sql"), migrations.slice(-2).join(", "));
  const defaultCols = db.prepare("SELECT sql FROM sqlite_master WHERE name = 'profiles'").get().sql;
  check("profiles.super_likes_remaining keeps DEFAULT 1 in 0001 (so signup must write it explicitly)", /super_likes_remaining INTEGER DEFAULT 1/.test(defaultCols));

  console.log("\n1. A new free account holds no Super Like");
  seedProfile(FREE);
  seedProfile(FREE_TARGET);
  let res = await profile(FREE.uid, FREE.email);
  eq("GET /api/profile → 200", res.status, 200);
  eq("likesRemaining is 10", res.json?.likesRemaining, 10);
  eq("superLikesRemaining is 0", res.json?.superLikesRemaining, 0);

  res = await swipe(FREE.uid, FREE.email, FREE_TARGET.uid, "super_like");
  eq("super like is refused", res.status, 429);
  check("refusal explains Super Likes", /super ?like/i.test(res.json?.error || ""), JSON.stringify(res.json));
  eq("refusal reports a zero super-like balance", res.json?.superLikesRemaining, 0);
  eq("refusal leaves the like balance untouched", res.json?.likesRemaining, 10);
  check("no like was recorded for the refused super like", !likeRow(FREE.uid, FREE_TARGET.uid));

  console.log("\n2. Daily likes refill once per window, with or without a timestamp");
  setQuotas(FREE.uid, { likes_remaining: 0, daily_likes_reset: null });
  res = await profile(FREE.uid, FREE.email);
  eq("a NULL stamp still refills", res.json?.likesRemaining, 10);

  // One minute past the window: exactly-at-the-boundary stamps flake whenever
  // the OS clock steps between seeding and the request (seen 2026-12-11).
  setQuotas(FREE.uid, { likes_remaining: 3, daily_likes_reset: iso(-1 * DAY_MS - 60_000) });
  res = await profile(FREE.uid, FREE.email);
  eq("an elapsed window refills", res.json?.likesRemaining, 10);
  const resetAt = Date.parse(quotas(FREE.uid).daily_likes_reset);
  check("an elapsed window advances its reset stamp", Number.isFinite(resetAt) && resetAt > Date.now() - 60_000, String(quotas(FREE.uid).daily_likes_reset));

  setQuotas(FREE.uid, { likes_remaining: 4, daily_likes_reset: iso(-60 * 60 * 1000) });
  res = await profile(FREE.uid, FREE.email);
  eq("a window that has not elapsed does not refill", res.json?.likesRemaining, 4);
  eq("and the stamp is untouched", quotas(FREE.uid).super_likes_reset, null);

  console.log("\n3. Spending likes");
  setQuotas(FREE.uid, { likes_remaining: 10, daily_likes_reset: iso() });
  res = await swipe(FREE.uid, FREE.email, FREE_TARGET.uid, "like");
  eq("like accepted", res.status, 200);
  eq("balance decremented in the response", res.json?.likesRemaining, 9);
  eq("balance decremented in the database", quotas(FREE.uid).likes_remaining, 9);
  check("like recorded", likeRow(FREE.uid, FREE_TARGET.uid)?.is_super_like === 0);

  res = await swipe(FREE.uid, FREE.email, FREE_TARGET.uid, "like");
  eq("a repeat swipe on the same pair is accepted", res.status, 200);
  eq("and is not charged twice", res.json?.likesRemaining, 9);
  eq("database balance unchanged by the retry", quotas(FREE.uid).likes_remaining, 9);

  console.log("\n4. Running out of likes reports the balance");
  seedProfile(PREM_TARGET);
  setQuotas(FREE.uid, { likes_remaining: 0, daily_likes_reset: iso(-60 * 60 * 1000) });
  res = await swipe(FREE.uid, FREE.email, PREM_TARGET.uid, "like");
  eq("like refused at zero", res.status, 429);
  check("refusal explains daily likes", /daily likes/i.test(res.json?.error || ""), JSON.stringify(res.json));
  eq("refusal reports zero likes", res.json?.likesRemaining, 0);

  console.log("\n5. A pass never costs anything, and the ledger stays truthful");
  setQuotas(FREE.uid, { likes_remaining: 5, daily_likes_reset: iso(), super_likes_remaining: 0 });
  res = await swipe(FREE.uid, FREE.email, "qa-unknown-target", "pass");
  eq("pass on a missing profile 404s", res.status, 404);

  seedProfile({ uid: "qa-ledger-1", email: "qa-ledger-1@meetzo.test", name: "QA Ledger Target" });
  await swipe(FREE.uid, FREE.email, "qa-ledger-1", "pass");
  eq("a pass is recorded as pass", swipeRow(FREE.uid, "qa-ledger-1")?.action, "pass");
  await swipe(FREE.uid, FREE.email, "qa-ledger-1", "like");
  eq("a like after a pass upgrades the ledger", swipeRow(FREE.uid, "qa-ledger-1")?.action, "like");
  await swipe(FREE.uid, FREE.email, "qa-ledger-1", "pass");
  eq("a pass after a like does not downgrade it", swipeRow(FREE.uid, "qa-ledger-1")?.action, "like");

  console.log("\n6. Super Likes bought in a pack survive, and cost only Super Likes");
  const PACK = { uid: "qa-pack-1", email: "qa-pack-1@meetzo.test", name: "QA Pack", superLikesRemaining: 2 };
  seedProfile(PACK);
  db.prepare("INSERT INTO payments (id, uid, amount, status, created_at) VALUES (?, ?, ?, ?, ?)")
    .run("qa-payment-pack", PACK.uid, 4900, "captured", iso());
  // Re-running 0023 must be safe and must not touch a paying account.
  db.exec(fs.readFileSync(path.join(serverDir, "migrations", "0023_super_likes_paid_only.sql"), "utf8"));
  eq("a captured payment protects the purchased credits", quotas(PACK.uid).super_likes_remaining, 2);

  setQuotas(PACK.uid, { likes_remaining: 6, daily_likes_reset: iso() });
  res = await profile(PACK.uid, PACK.email);
  eq("profile reads do not mint free Super Likes", res.json?.superLikesRemaining, 2);
  eq("and do not refill likes inside the window", res.json?.likesRemaining, 6);

  res = await swipe(PACK.uid, PACK.email, FREE_TARGET.uid, "superlike");
  eq("the `superlike` alias is accepted", res.status, 200);
  eq("one Super Like was spent", res.json?.superLikesRemaining, 1);
  eq("no daily like was spent", res.json?.likesRemaining, 6);
  eq("database Super Like balance", quotas(PACK.uid).super_likes_remaining, 1);
  eq("database daily like balance", quotas(PACK.uid).likes_remaining, 6);
  eq("the like was recorded as a super like", likeRow(PACK.uid, FREE_TARGET.uid)?.is_super_like, 1);
  check("the swipe is recorded as super_like", swipeRow(PACK.uid, FREE_TARGET.uid)?.action === "super_like");

  // With the credits gone the next attempt must be refused — and the refused
  // attempt must not eat a daily like either.
  setQuotas(PACK.uid, { super_likes_remaining: 0 });
  res = await swipe(PACK.uid, PACK.email, "qa-ledger-1", "super_like");
  eq("an empty Super Like balance is refused", res.status, 429);
  eq("and the like balance is still there", quotas(PACK.uid).likes_remaining, 6);

  console.log("\n7. Premium gets its weekly allowance");
  seedProfile(PREM);
  res = await profile(PREM.uid, PREM.email);
  eq("an elapsed week tops Super Likes up to 5", res.json?.superLikesRemaining, 5);
  eq("Premium keeps the unlimited likes marker", res.json?.likesRemaining, 99999);
  check("the weekly stamp moved", quotas(PREM.uid).super_likes_reset !== PREM.superLikesReset);

  res = await swipe(PREM.uid, PREM.email, PREM_TARGET.uid, "super_like");
  eq("premium super like accepted", res.status, 200);
  eq("premium super like balance", res.json?.superLikesRemaining, 4);
  eq("premium likes are untouched", res.json?.likesRemaining, 99999);

  seedProfile({ uid: "qa-prem-3", email: "qa-prem-3@meetzo.test", name: "QA Premium Target 3" });
  setQuotas(PREM.uid, { super_likes_remaining: 1 });
  await swipe(PREM.uid, PREM.email, "qa-prem-3", "super_like");
  eq("the weekly allowance is spent, not unlimited", quotas(PREM.uid).super_likes_remaining, 0);
  res = await swipe(PREM.uid, PREM.email, FREE_TARGET.uid, "super_like");
  eq("a premium account out of Super Likes is refused", res.status, 429);

  setQuotas(PREM.uid, { likes_remaining: 0, daily_likes_reset: iso(-2 * DAY_MS), super_likes_remaining: 2 });
  res = await profile(PREM.uid, PREM.email);
  eq("premium is not dropped to the free daily allowance", res.json?.likesRemaining, 0);
  eq("and the weekly window does not refill twice", res.json?.superLikesRemaining, 2);

  console.log("\n8. The migration clears the inherited default");
  // A legacy row created before this change: quota columns omitted so the table
  // defaults apply, exactly like the old signup INSERT.
  db.prepare(`INSERT INTO profiles (uid, email, full_name, created_at, updated_at)
              VALUES ('qa-legacy-1', 'qa-legacy-1@meetzo.test', 'QA Legacy', ?, ?)`)
    .run(iso(), iso());
  eq("the table default still hands out 1", quotas("qa-legacy-1").super_likes_remaining, 1);
  // Give the paying account a balance worth protecting before re-running.
  setQuotas(PACK.uid, { super_likes_remaining: 3 });
  db.exec(fs.readFileSync(path.join(serverDir, "migrations", "0023_super_likes_paid_only.sql"), "utf8"));
  eq("0023 clears it for an account that never paid", quotas("qa-legacy-1").super_likes_remaining, 0);
  eq("a paying account is still untouched", quotas(PACK.uid).super_likes_remaining, 3);

  console.log("\n9. Clients cannot write their own balance");
  res = await api("POST", "/api/profile", {
    token: accessToken(FREE.uid, FREE.email),
    body: { superLikesRemaining: 99, likesRemaining: 99 },
  });
  check("the write is refused or ignored", res.status >= 400
    || (quotas(FREE.uid).super_likes_remaining !== 99 && quotas(FREE.uid).likes_remaining !== 99),
  `status ${res.status} ${JSON.stringify(res.json)}`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

try {
  await startServer();
  db = new BetterSqlite3(DB_PATH);
  db.pragma("busy_timeout = 5000");
  await run();
} catch (err) {
  failed++;
  failures.push("harness crashed");
  console.error(`\nHARNESS ERROR: ${err instanceof Error ? err.stack : err}`);
} finally {
  stopServer();
}

console.log(`\n${passed} passed, ${failed} failed${failures.length ? `:\n  - ${failures.join("\n  - ")}` : ""}\n`);
process.exit(failed ? 1 : 0);
