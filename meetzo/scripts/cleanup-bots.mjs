#!/usr/bin/env node
import dotenv from "dotenv";
dotenv.config();

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "https://meetzo-api.gamermanoj1432.workers.dev";
const internalSecret = process.env.INTERNAL_SECRET || "meetzo-internal-2026";

const BOTS = [
  "efF9QXhciGP94twawaFXCDENijI3",
  "QvPYluGBWsSuEBOEPYhVcoNeER83",
  "q7V4hlFwAgZm1NMiicxpYQvUvTt1",
];

async function main() {
  console.log(`Connecting to Meetzo API: ${apiUrl}`);
  for (const uid of BOTS) {
    console.log(`== Cleaning bot UID: ${uid} ==`);
    try {
      const res = await fetch(`${apiUrl}/api/account`, {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          "x-internal-secret": internalSecret,
        },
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
