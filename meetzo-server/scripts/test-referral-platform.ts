/**
 * Self-test for the referral platform gate (src/server/referral.ts).
 *
 * The referral offer is app-only: the programme endpoint answers 404 to the
 * website, and only an invite applied from the app can mint the Premium month
 * the offer promises. That used to rest entirely on the `x-meetzo-platform`
 * request header — which any browser can set, and which the server's CORS
 * allows. A member could therefore take the reward from the website, and the
 * fraud ledger recorded "android" for it, so the evidence was corrupted too.
 *
 * The header still names the platform; the request's origin is what
 * corroborates that it came from an app at all, because a browser cannot
 * choose its own origin.
 *
 *   npm run test:referral   (tsx, no network, no database)
 */
import assert from "node:assert/strict";
import { Hono } from "hono";
import type { AppVariables } from "../src/server/env.js";
import { isAppRequest, requestPlatform } from "../src/server/referral.js";

const app = new Hono<{ Variables: AppVariables }>();
app.get("/probe", (c) =>
  c.json({ platform: requestPlatform(c), app: isAppRequest(c) }),
);

type Probe = { platform: string; app: boolean };

async function probe(headers: Record<string, string>): Promise<Probe> {
  const res = await app.request("/probe", { headers });
  assert.equal(res.status, 200);
  return (await res.json()) as Probe;
}

let passed = 0;
let failed = 0;

async function check(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${name} — ${err instanceof Error ? err.message : String(err)}`);
  }
}

await check("a native app request is recognised", async () => {
  const result = await probe({
    origin: "https://localhost",
    "x-meetzo-platform": "android",
  });
  assert.equal(result.platform, "android");
  assert.equal(result.app, true);
});

await check("an iOS app request is recognised", async () => {
  const result = await probe({
    origin: "capacitor://localhost",
    "x-meetzo-platform": "ios",
  });
  assert.equal(result.platform, "ios");
  assert.equal(result.app, true);
});

await check("the website is not an app", async () => {
  const result = await probe({ origin: "https://meetzo.online" });
  assert.equal(result.platform, "web");
  assert.equal(result.app, false);
});

await check("the website cannot claim to be the app", async () => {
  // The header is the claim. A browser can set it; the origin is what it
  // cannot set.
  const result = await probe({
    origin: "https://meetzo.online",
    "x-meetzo-platform": "android",
  });
  assert.equal(result.platform, "web");
  assert.equal(result.app, false);
});

await check("another site cannot claim to be the app either", async () => {
  const result = await probe({
    origin: "https://example.com",
    "x-meetzo-platform": "ios",
  });
  assert.equal(result.platform, "web");
  assert.equal(result.app, false);
});

await check("a request with no origin is not an app", async () => {
  const result = await probe({ "x-meetzo-platform": "android" });
  assert.equal(result.platform, "web");
  assert.equal(result.app, false);
});

await check("an unknown platform header is not an app", async () => {
  const result = await probe({
    origin: "https://localhost",
    "x-meetzo-platform": "windows-phone",
  });
  assert.equal(result.platform, "web");
  assert.equal(result.app, false);
});

await check("no header at all is the web", async () => {
  const result = await probe({ origin: "https://localhost" });
  assert.equal(result.platform, "web");
  assert.equal(result.app, false);
});

await check("a native referer stands in for a missing origin", async () => {
  // Some WebViews omit Origin on a request they treat as same-site.
  const result = await probe({
    referer: "https://localhost/referral",
    "x-meetzo-platform": "android",
  });
  assert.equal(result.platform, "android");
  assert.equal(result.app, true);
});

await check("a web referer does not stand in for a native origin", async () => {
  const result = await probe({
    referer: "https://meetzo.online/referral",
    "x-meetzo-platform": "android",
  });
  assert.equal(result.platform, "web");
  assert.equal(result.app, false);
});

await check("the app in development still counts as the app", async () => {
  // The Capacitor app in development loads the dev server directly.
  const result = await probe({
    origin: "http://localhost:3000",
    "x-meetzo-platform": "android",
  });
  assert.equal(result.platform, "android");
  assert.equal(result.app, true);
});

console.log(`\nreferral-platform: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
