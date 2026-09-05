#!/usr/bin/env node
// Meetzo release maintenance: remove unreferenced R2 photo objects.

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { config as loadEnv } from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
loadEnv({ path: path.join(ROOT, ".env.local") });
loadEnv({ path: path.join(ROOT, ".env") });

const CONFIRM = process.argv.includes("--confirm");
const apiUrl = process.env.NEXT_PUBLIC_API_URL;
const internalSecret = process.env.INTERNAL_SECRET;

function readKeepList() {
  const keepPath = path.join(ROOT, "keep-users.txt");
  if (!fs.existsSync(keepPath)) return [];
  return fs.readFileSync(keepPath, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim().toLowerCase())
    .filter((line) => line && !line.startsWith("#"));
}

async function main() {
  if (!apiUrl || !internalSecret) throw new Error("NEXT_PUBLIC_API_URL and INTERNAL_SECRET are required");
  const keepUids = readKeepList();
  const response = await fetch(`${apiUrl.replace(/\/$/, "")}/api/internal/storage-cleanup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-internal-secret": internalSecret },
    body: JSON.stringify({ keepUids, confirm: CONFIRM }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Storage cleanup failed (${response.status})`);
  console.log(`Mode: ${CONFIRM ? "delete" : "dry-run"}`);
  console.log(`Keep list: ${keepUids.length}`);
  console.log(`Candidates: ${result.candidateCount ?? 0}`);
  console.log(`Deleted: ${result.deletedObjects ?? 0}`);
  if (!CONFIRM) console.log("No objects were changed. Re-run with --confirm to delete candidates.");
}

main().catch((error) => {
  console.error("Storage cleanup failed:", error.message ?? error);
  process.exit(1);
});
