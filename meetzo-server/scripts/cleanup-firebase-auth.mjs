#!/usr/bin/env node
// =====================================================================
// Meetzo — RELEASE CLEANUP: delete ALL Firebase Auth users
// =====================================================================
// Profiles in the SQLite database are linked by Firebase UID. For a clean release
// you must also remove the Firebase Auth accounts (otherwise test users
// can sign in again and re-create profiles).
//
// Usage (run from the meetzo-server/ folder, or anywhere):
//   node scripts/cleanup-firebase-auth.mjs             # DRY-RUN: only counts
//   node scripts/cleanup-firebase-auth.mjs --confirm   # actually delete
//   npm --prefix meetzo-server run cleanup:auth        # dry-run
//
// Credentials (check in this order):
//   1. FIREBASE_SERVICE_ACCOUNT env var = full service-account JSON string
//      (the same service account the API verifies native Google tokens with)
//   2. FIREBASE_SERVICE_ACCOUNT_FILE env var = path to the JSON file
//   3. serviceAccountKey.json next to meetzo-server/.env
// Easiest: download the key from Firebase Console and save it as
//   meetzo-server/serviceAccountKey.json  (already git-ignored)
//
// KEEP YOUR ACCOUNT:
//   Add your email (or UID) to meetzo-server/keep-users.txt, one per line.
//   Those accounts are NEVER deleted.
// =====================================================================

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { config as loadEnv } from "dotenv";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

loadEnv({ path: path.join(ROOT, ".env.local") });
loadEnv({ path: path.join(ROOT, ".env") });

function readKeepList() {
  const p = path.join(ROOT, "keep-users.txt");
  if (!fs.existsSync(p)) return [];
  return fs
    .readFileSync(p, "utf8")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => l.toLowerCase());
}

function normalizePrivateKey(account) {
  // .env values sometimes store the PEM key double-escaped ("\\n" instead of
  // a real newline). firebaseAdmin.ts applies the same fix at runtime, so
  // mirror it here or cert() throws "Invalid PEM formatted message".
  if (account && typeof account.private_key === "string") {
    account.private_key = account.private_key.replace(/\\n/g, "\n");
  }
  return account;
}

function readServiceAccount() {
  // 1. Env var (JSON string).
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    try {
      return {
        account: normalizePrivateKey(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)),
        source: "FIREBASE_SERVICE_ACCOUNT env",
      };
    } catch {
      throw new Error("FIREBASE_SERVICE_ACCOUNT is not valid JSON.");
    }
  }
  // 2. Explicit file path.
  if (process.env.FIREBASE_SERVICE_ACCOUNT_FILE) {
    const p = path.resolve(ROOT, process.env.FIREBASE_SERVICE_ACCOUNT_FILE);
    if (!fs.existsSync(p)) throw new Error(`FIREBASE_SERVICE_ACCOUNT_FILE not found: ${p}`);
    return { account: normalizePrivateKey(JSON.parse(fs.readFileSync(p, "utf8"))), source: p };
  }
  // 3. Default file in the meetzo-web/ folder.
  const def = path.join(ROOT, "serviceAccountKey.json");
  if (fs.existsSync(def)) {
    return { account: normalizePrivateKey(JSON.parse(fs.readFileSync(def, "utf8"))), source: def };
  }
  throw new Error(
    "No service account found. Easiest: save the Firebase key as meetzo-web/serviceAccountKey.json " +
      "(Firebase Console -> Project settings -> Service accounts -> Generate new private key), " +
      "or set FIREBASE_SERVICE_ACCOUNT / FIREBASE_SERVICE_ACCOUNT_FILE."
  );
}

let serviceAccount;
try {
  const { account, source } = readServiceAccount();
  serviceAccount = account;
  console.log(`🔑 Service account loaded from: ${source}`);
} catch (err) {
  console.error(`❌ ${err.message}`);
  process.exit(1);
}

const CONFIRM = process.argv.includes("--confirm");
const KEEP = readKeepList();

const existing = getApps().find((a) => a.name === "cleanup");
const app = existing ?? initializeApp({ credential: cert(serviceAccount) }, "cleanup");
const auth = getAuth(app);

function isKept(user) {
  if (!KEEP.length) return false;
  const email = (user.email || "").toLowerCase();
  return KEEP.includes(email) || KEEP.includes(user.uid);
}

async function allUsers() {
  const users = [];
  let token;
  do {
    const page = await auth.listUsers(1000, token);
    users.push(...page.users);
    token = page.pageToken;
  } while (token);
  return users;
}

async function main() {
  console.log(`🔐 Firebase project: ${serviceAccount.project_id}`);
  console.log(`⚡ Mode: ${CONFIRM ? "DELETE USERS" : "DRY-RUN (no changes)"}`);

  const users = await allUsers();
  const kept = users.filter(isKept);
  const toDelete = users.filter((u) => !isKept(u));

  console.log(`👥 Total Firebase Auth users found: ${users.length}`);
  console.log(`🛡️  Kept (not deleted): ${kept.length}`);
  for (const u of kept) {
    console.log(`      - ${u.email ?? u.uid}`);
  }
  console.log(`🗑️  Will delete: ${toDelete.length}`);

  if (!KEEP.length) {
    console.warn("\n⚠️  keep-users.txt is empty or missing — EVERY account will be deleted, including yours!");
    console.warn("    Add your email to keep-users.txt first if you want to keep your account.");
  }

  if (!CONFIRM) {
    console.log("\nDry-run complete — nothing was deleted.");
    console.log("To actually delete, re-run with:  --confirm");
    return;
  }

  // Delete in batches of 1000 (Firebase's max for deleteUsers), skipping kept.
  let deleted = 0;
  for (let i = 0; i < toDelete.length; i += 1000) {
    const uids = toDelete.slice(i, i + 1000).map((u) => u.uid);
    const res = await auth.deleteUsers(uids);
    deleted += res.successCount;
    if (res.failureCount > 0) {
      console.warn(`⚠️  ${res.failureCount} users failed to delete. Errors:`, res.errors.slice(0, 5));
    }
    console.log(`  ...deleted ${deleted}/${toDelete.length}`);
  }

  console.log(`\n✅ Deleted ${deleted} Firebase Auth users.`);
  if (kept.length) console.log(`🛡️  Kept ${kept.length} account(s): ${kept.map((u) => u.email ?? u.uid).join(", ")}`);
  console.log("   Cloudflare D1 profiles/matches/etc. are wiped via Cloudflare D1 console.");
}

main().catch((err) => {
  console.error("❌ Cleanup failed:", err.message ?? err);
  process.exit(1);
});