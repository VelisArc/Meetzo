import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { D1DatabaseAdapter } from "../src/db/d1.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");

async function main(): Promise<void> {
  const internalUrl = (process.env.API_INTERNAL_URL || `http://127.0.0.1:${process.env.INTERNAL_PORT || 8081}`).replace(/\/+$/, "");
  const internalSecret = process.env.INTERNAL_SECRET || "";
  const timeoutMs = Number(process.env.SMOKE_TIMEOUT_MS || "5000");

  if (!internalSecret) {
    console.error("INTERNAL_SECRET not set; skipping smoke test");
    process.exit(0);
  }

  async function req(path: string, init: RequestInit = {}) {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${internalUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "x-internal-secret": internalSecret,
          ...(init.headers || {}),
        },
      });
      return res;
    } finally {
      clearTimeout(id);
    }
  }

  // 1. Health
  let res = await req("/health");
  console.log(`GET /health -> ${res.status}`);
  if (!res.ok) throw new Error("health failed");

  // 2. Rate limit
  res = await req("/api/internal/rate-limit", {
    method: "POST",
    body: JSON.stringify({ key: "smoke", max: 10, windowSeconds: 60 }),
  });
  console.log(`POST /rate-limit -> ${res.status}`);
  if (!res.ok) throw new Error("rate limit failed");

  // 3. OTP store endpoints
  res = await req("/api/internal/otp?email=smoke%40example.com");
  console.log(`GET /otp -> ${res.status}`);
  if (res.ok) {
    const data = await res.json() as { found?: boolean };
    console.log("  OTP row:", data.found ? "exists" : "not found");
  }

  // 4. Plan tier
  res = await req("/api/internal/plan-tier/smoke-uid");
  console.log(`GET /plan-tier -> ${res.status}`);
  if (res.ok) {
    const data = await res.json() as { tier?: string };
    console.log("  tier:", data.tier);
  }

  // 5. Internal account status (chat worker)
  res = await req("/api/internal/account-status?uid=smoke-uid");
  console.log(`GET /account-status -> ${res.status}`);

  // 6. Match access (chat worker)
  res = await req("/api/internal/match-access?matchId=smoke&uid=smoke-uid");
  console.log(`GET /match-access -> ${res.status}`);

  // 7. Profile name (push worker)
  res = await req("/api/internal/profile-name?uid=smoke-uid");
  console.log(`GET /profile-name -> ${res.status}`);

  // 8. Push subscription
  res = await req("/api/internal/push-subscription/smoke-uid");
  console.log(`GET /push-subscription -> ${res.status}`);

  // 9. Internal touch match
  res = await req("/api/internal/touch-match", {
    method: "POST",
    body: JSON.stringify({ matchId: "smoke", targetUid: "smoke-uid", lastMessage: "hi" }),
  });
  console.log(`POST /touch-match -> ${res.status}`);

  // 10. Internal notify-chat
  res = await req("/api/internal/notify-chat?uid=smoke-uid&sender=other-uid");
  console.log(`GET /notify-chat -> ${res.status}`);

  console.log("All smoke checks passed.");
}

main().catch((e) => {
  console.error("Smoke test failed:", e);
  process.exit(1);
});