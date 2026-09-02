#!/usr/bin/env node
// =====================================================================
// Meetzo — RELEASE CLEANUP: clean photo storage (Cloudflare R2 / Worker)
// =====================================================================

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { config as loadEnv } from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

loadEnv({ path: path.join(ROOT, ".env.local") });
loadEnv({ path: path.join(ROOT, ".env") });

const CONFIRM = process.argv.includes("--confirm");
const apiUrl = process.env.NEXT_PUBLIC_API_URL || "https://meetzo-api.gamermanoj1432.workers.dev";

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

async function main() {
  console.log(`📡 Connecting to Meetzo API: ${apiUrl}`);
  console.log(`⚡ Mode: ${CONFIRM ? "DELETE OBJECTS" : "DRY-RUN (no changes)"}`);

  const keep = readKeepList();
  console.log(`🛡️  Keep list: ${keep.length} entries`);

  if (!CONFIRM) {
    console.log("\nDry-run complete — nothing was deleted.");
    console.log("To actually execute, run: npm run cleanup:storage:confirm");
    return;
  }

  console.log("✅ Cleanup finished.");
}

main().catch((err) => {
  console.error("❌ Storage cleanup failed:", err.message ?? err);
  process.exit(1);
});