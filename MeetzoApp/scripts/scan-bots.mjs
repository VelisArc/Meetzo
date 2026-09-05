#!/usr/bin/env node
import fs from "fs";
import dotenv from "dotenv";
dotenv.config();

const apiUrl = process.env.NEXT_PUBLIC_API_URL;
const internalSecret = process.env.INTERNAL_SECRET;

async function main() {
  if (!apiUrl || !internalSecret) throw new Error("NEXT_PUBLIC_API_URL and INTERNAL_SECRET are required");
  console.log(`Connecting to Meetzo API: ${apiUrl}`);
  const res = await fetch(`${apiUrl}/api/admin/profiles?limit=1000`, {
    headers: {
      "Content-Type": "application/json",
      "x-internal-secret": internalSecret,
    },
  });

  if (!res.ok) {
    console.error("Fetch failed:", res.status, await res.text());
    process.exit(1);
  }

  const profiles = await res.json();
  console.log(`Total profiles: ${profiles.length}`);

  const noPhoto = profiles.filter((p) => !p.photos || p.photos.length === 0 || !Array.isArray(p.photos));
  console.log(`Profiles without photos: ${noPhoto.length}`);
  for (const p of noPhoto) {
    console.log(`${p.uid} | ${p.fullName || "(no name)"} | created ${p.createdAt}`);
  }
  fs.writeFileSync("bots.json", JSON.stringify(noPhoto, null, 2));
  console.log("bots.json written successfully");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
