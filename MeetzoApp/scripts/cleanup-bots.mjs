#!/usr/bin/env node
import dotenv from "dotenv";
dotenv.config();

const apiUrl = process.env.NEXT_PUBLIC_API_URL;
const internalSecret = process.env.INTERNAL_SECRET;

const BOTS = (process.env.MEETZO_CLEANUP_UIDS || "").split(",").map((uid) => uid.trim()).filter(Boolean);
const CONFIRM = process.argv.includes("--confirm");

async function main() {
  if (!apiUrl || !internalSecret) throw new Error("NEXT_PUBLIC_API_URL and INTERNAL_SECRET are required");
  if (BOTS.length === 0) throw new Error("Set MEETZO_CLEANUP_UIDS to a comma-separated list of UIDs");
  if (!CONFIRM) {
    console.log(`Dry run: ${BOTS.length} account(s) selected. Re-run with --confirm to delete.`);
    return;
  }
  console.log(`Connecting to Meetzo API: ${apiUrl}`);
  for (const uid of BOTS) {
    console.log(`== Cleaning bot UID: ${uid} ==`);
    try {
      const res = await fetch(`${apiUrl}/api/internal/account-cleanup`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-internal-secret": internalSecret,
        },
        body: JSON.stringify({ uid, confirm: true }),
      });
      console.log(`  Result: ${res.status} ${res.statusText}`);
    } catch (err) {
      console.error(`  Failed to delete bot ${uid}:`, err);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
