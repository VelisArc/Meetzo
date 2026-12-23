import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import type { AppVariables } from "../src/server/env.js";

const tempDir = mkdtempSync(join(tmpdir(), "meetzo-auth-otp-media-"));
process.env.DB_PATH = join(tempDir, "test.sqlite");
process.env.PHOTOS_DIR = join(tempDir, "photos");
process.env.RESEND_API_KEY = "re_test_key_only";
process.env.OTP_FROM_EMAIL = "Meetzo <no-reply@meetzo.online>";
process.env.PUBLIC_API_URL = "https://api.meetzo.online";

const rlKey = (raw: string) => createHash("sha256").update(raw).digest("hex");

let closeDbFn: (() => void) | null = null;
const originalFetch = globalThis.fetch;

try {
  const { closeDB, getDB, getPhotos, EXPOSED_HEADERS, corsHeaders } = await import("../src/server/env.js");
  closeDbFn = closeDB;
  const { runMigrations } = await import("../src/migrate.js");
  const { handleEmailSend, handlePasswordReset } = await import("../src/server/auth.js");
  const { registerVideoProfilesRoutes } = await import("../src/server/videoProfiles.js");
  const { handlePhotoServe } = await import("../src/server/api.js");
  runMigrations(process.env.DB_PATH);

  // Verify CORS expose headers include media Range & rate-limit headers.
  for (const h of ["Accept-Ranges", "Content-Range", "Content-Length", "ETag", "Retry-After"]) {
    assert.ok(EXPOSED_HEADERS.includes(h), `EXPOSED_HEADERS should include ${h}`);
  }
  const ch = corsHeaders("https://meetzo.online");
  assert.ok(ch["Access-Control-Expose-Headers"]?.includes("Content-Range"), "corsHeaders should expose Content-Range");
  assert.ok(ch["Access-Control-Expose-Headers"]?.includes("Retry-After"), "corsHeaders should expose Retry-After");

  const app = new Hono<{ Variables: AppVariables }>();
  app.use("/api/stories/*", async (c, next) => {
    const uid = c.req.header("x-test-uid");
    if (uid) c.set("user", { uid });
    await next();
  });
  app.post("/api/auth/email/send", handleEmailSend);
  app.post("/api/auth/password/reset", handlePasswordReset);
  app.get("/photos/*", handlePhotoServe);
  app.on(["HEAD"], "/photos/*", handlePhotoServe);
  registerVideoProfilesRoutes(app);

  const db = getDB().raw;
  const alice = "11111111-1111-4111-8111-111111111111";
  const bob = "22222222-2222-4222-8222-222222222222";
  const banned = "33333333-3333-4333-8333-333333333333";
  const now = new Date().toISOString();
  const future = new Date(Date.now() + 24 * 60 * 60_000).toISOString();

  db.prepare(`
    INSERT INTO profiles (uid, full_name, email, age, gender, location, moderation_status, incognito)
    VALUES
      (?, 'Alice Rivera', 'alice@meetzo.online', 27, 'woman', 'Mumbai', 'clear', 0),
      (?, 'Bob Shah', 'bob@meetzo.online', 29, 'man', 'Delhi', 'clear', 0),
      (?, 'Banned User', 'banned@meetzo.online', 30, 'man', 'Pune', 'banned', 0)
  `).run(alice, bob, banned);

  const sentEmails: Array<{ to: string[]; subject: string }> = [];
  let resendStatus = 200;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://api.resend.com/emails") {
      const parsed = JSON.parse(String(init?.body || "{}"));
      if (resendStatus === 200) {
        sentEmails.push({ to: parsed.to, subject: parsed.subject });
        return new Response(JSON.stringify({ id: "email-test-id" }), { status: 200 });
      }
      return new Response("provider error", { status: resendStatus });
    }
    throw new Error(`Unexpected external fetch in test: ${url}`);
  }) as typeof fetch;

  const postJson = (path: string, body: unknown) =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://meetzo.online" },
      body: JSON.stringify(body),
    });

  // 1) Non-existent email password reset: neutral 200, zero OTP rows, zero emails, zero global budget spent.
  const missingRes = await postJson("/api/auth/email/send", { email: "nobody@example.com", reset: true });
  assert.equal(missingRes.status, 200);
  assert.deepEqual(await missingRes.json(), { ok: true, delivered: "email", purpose: "reset" });
  assert.equal(sentEmails.length, 0, "must not send reset OTP to non-existent account");
  assert.equal(
    (db.prepare("SELECT COUNT(*) AS n FROM otps WHERE email = ?").get("nobody@example.com") as { n: number }).n,
    0,
    "must not persist OTP row for non-existent account",
  );
  assert.equal(
    db.prepare("SELECT count FROM rate_limits WHERE key = ?").get(rlKey("auth-otp-global-hour")),
    undefined,
    "must not drain global OTP budget for non-existent reset target",
  );

  // 2) Submitting a password reset for that non-existent email returns 400 (no valid OTP), not 404.
  const resetMissing = await postJson("/api/auth/password/reset", {
    email: "nobody@example.com",
    code: "123456",
    password: "StrongPassword!123",
  });
  assert.equal(resetMissing.status, 400);

  // 3) Banned account password reset: neutral 200, zero OTP rows, zero emails, zero global budget spent.
  const bannedRes = await postJson("/api/auth/email/send", { email: "banned@meetzo.online", reset: true });
  assert.equal(bannedRes.status, 200);
  assert.equal(sentEmails.length, 0, "must not send reset OTP to banned account");
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM otps WHERE email = ?").get("banned@meetzo.online") as { n: number }).n, 0);
  assert.equal(db.prepare("SELECT count FROM rate_limits WHERE key = ?").get(rlKey("auth-otp-global-hour")), undefined);

  // 4) Active account password reset sends 1 email, stores purpose='reset', charges global budget by 1.
  const aliceRes = await postJson("/api/auth/email/send", { email: "alice@meetzo.online", reset: true });
  assert.equal(aliceRes.status, 200);
  assert.equal(sentEmails.length, 1);
  assert.deepEqual(sentEmails[0].to, ["alice@meetzo.online"]);
  assert.equal((db.prepare("SELECT purpose FROM otps WHERE email = ?").get("alice@meetzo.online") as { purpose: string } | undefined)?.purpose, "reset");
  assert.equal((db.prepare("SELECT count FROM rate_limits WHERE key = ?").get(rlKey("auth-otp-global-hour")) as { count: number } | undefined)?.count, 1);

  // 5) Shared 60s cooldown blocks immediate resend even when switching reset -> login.
  const cooldownRes = await postJson("/api/auth/email/send", { email: "alice@meetzo.online", reset: false });
  assert.equal(cooldownRes.status, 429);
  assert.ok(Number(cooldownRes.headers.get("retry-after")) >= 1, "429 cooldown must include Retry-After");
  assert.equal(sentEmails.length, 1);

  // 6) Reset hourly cap blocks 4th request within 1 hour (even after cooldown expires).
  db.prepare("DELETE FROM rate_limits WHERE key = ?").run(rlKey("otp-cooldown:alice@meetzo.online"));
  assert.equal((await postJson("/api/auth/email/send", { email: "alice@meetzo.online", reset: true })).status, 200);
  db.prepare("DELETE FROM rate_limits WHERE key = ?").run(rlKey("otp-cooldown:alice@meetzo.online"));
  assert.equal((await postJson("/api/auth/email/send", { email: "alice@meetzo.online", reset: true })).status, 200);
  db.prepare("DELETE FROM rate_limits WHERE key = ?").run(rlKey("otp-cooldown:alice@meetzo.online"));
  const capRes = await postJson("/api/auth/email/send", { email: "alice@meetzo.online", reset: true });
  assert.equal(capRes.status, 429);
  assert.ok(Number(capRes.headers.get("retry-after")) >= 1, "429 reset-hour cap must include Retry-After");
  assert.equal(sentEmails.length, 3);

  // 7) Provider failure cleans up the newly inserted OTP row.
  resendStatus = 500;
  const bobFailRes = await postJson("/api/auth/email/send", { email: "bob@meetzo.online", reset: true });
  assert.equal(bobFailRes.status, 502);
  assert.equal(
    (db.prepare("SELECT COUNT(*) AS n FROM otps WHERE email = ?").get("bob@meetzo.online") as { n: number }).n,
    0,
    "failed Resend send must delete inserted OTP row",
  );
  resendStatus = 200;

  // 8) Story media streaming: 2 MB open-ended Range cap, explicit Range, 416, ETag/304, If-Range, HEAD, privacy.
  const photos = getPhotos();
  const videoBytes = Buffer.alloc(5 * 1024 * 1024, 0x41); // 5 MB
  const storyKey = `${alice}/stories/clip.mp4`;
  await photos.put(storyKey, videoBytes, {
    httpMetadata: { contentType: "video/mp4" },
    customMetadata: { uid: alice, mediaKind: "story-video" },
  });
  const storyId = "story-video-1";
  db.prepare(`
    INSERT INTO stories (id, uid, media_url, media_type, visibility, status, custom_viewers_json, expires_at, created_at)
    VALUES (?, ?, ?, 'video', 'close_friends', 'active', '[]', ?, ?)
  `).run(storyId, alice, `https://api.meetzo.online/photos/${storyKey}`, future, now);

  // Non-owner blocked from close_friends story media.
  const denied = await app.request(`/api/stories/${storyId}/media`, {
    headers: { "x-test-uid": bob, origin: "https://meetzo.online" },
  });
  assert.equal(denied.status, 404);

  // Private story video must never leak via /photos/*.
  const leaked = await app.request(`/photos/${storyKey}`, {
    headers: { origin: "https://meetzo.online" },
  });
  assert.equal(leaked.status, 404);

  // Open-ended Range: bytes=0- capped to 2 MB chunk.
  const openRange = await app.request(`/api/stories/${storyId}/media`, {
    headers: { "x-test-uid": alice, origin: "https://meetzo.online", range: "bytes=0-" },
  });
  assert.equal(openRange.status, 206);
  assert.equal(openRange.headers.get("content-range"), `bytes 0-${2 * 1024 * 1024 - 1}/${videoBytes.length}`);
  assert.equal(openRange.headers.get("content-length"), String(2 * 1024 * 1024));
  assert.equal(openRange.headers.get("cache-control"), "private, max-age=300, stale-while-revalidate=60");
  assert.equal(openRange.headers.get("vary"), "Origin, Range");
  assert.equal(openRange.headers.get("accept-ranges"), "bytes");
  const storyEtag = openRange.headers.get("etag");
  assert.ok(storyEtag, "story media must include ETag");
  assert.equal((await openRange.arrayBuffer()).byteLength, 2 * 1024 * 1024);

  // Explicit bounded Range honored verbatim.
  const explicitRange = await app.request(`/api/stories/${storyId}/media`, {
    headers: { "x-test-uid": alice, range: "bytes=10-25" },
  });
  assert.equal(explicitRange.status, 206);
  assert.equal(explicitRange.headers.get("content-range"), `bytes 10-25/${videoBytes.length}`);
  assert.equal((await explicitRange.arrayBuffer()).byteLength, 16);

  // Unsatisfiable Range returns 416.
  const badRange = await app.request(`/api/stories/${storyId}/media`, {
    headers: { "x-test-uid": alice, range: "bytes=99999999-" },
  });
  assert.equal(badRange.status, 416);
  assert.equal(badRange.headers.get("content-range"), `bytes */${videoBytes.length}`);

  // If-None-Match returns 304 with empty body.
  const notModified = await app.request(`/api/stories/${storyId}/media`, {
    headers: { "x-test-uid": alice, "if-none-match": storyEtag! },
  });
  assert.equal(notModified.status, 304);
  assert.equal((await notModified.arrayBuffer()).byteLength, 0);

  // Mismatching If-Range serves full 200.
  const staleIfRange = await app.request(`/api/stories/${storyId}/media`, {
    headers: { "x-test-uid": alice, range: "bytes=0-10", "if-range": '"stale-etag"' },
  });
  assert.equal(staleIfRange.status, 200);
  assert.equal(staleIfRange.headers.get("content-length"), String(videoBytes.length));
  await staleIfRange.arrayBuffer();

  // HEAD returns headers with empty body.
  const headStory = await app.request(`/api/stories/${storyId}/media`, {
    method: "HEAD",
    headers: { "x-test-uid": alice, range: "bytes=0-" },
  });
  assert.equal(headStory.status, 206);
  assert.equal(headStory.headers.get("content-length"), String(2 * 1024 * 1024));
  assert.equal((await headStory.arrayBuffer()).byteLength, 0);

  // 9) /photos/* public video streaming supports Range, 2 MB cap, 416, 304, If-Range, and HEAD.
  const publicVideoKey = `${alice}/profile/intro.mp4`;
  await photos.put(publicVideoKey, videoBytes, {
    httpMetadata: { contentType: "video/mp4" },
  });
  const pubRange = await app.request(`/photos/${publicVideoKey}`, {
    headers: { origin: "https://meetzo.online", range: "bytes=0-" },
  });
  assert.equal(pubRange.status, 206);
  assert.equal(pubRange.headers.get("accept-ranges"), "bytes");
  assert.equal(pubRange.headers.get("vary"), "Origin, Range");
  assert.equal(pubRange.headers.get("content-range"), `bytes 0-${2 * 1024 * 1024 - 1}/${videoBytes.length}`);
  const pubEtag = pubRange.headers.get("etag");
  assert.ok(pubEtag);
  assert.equal((await pubRange.arrayBuffer()).byteLength, 2 * 1024 * 1024);

  const pub416 = await app.request(`/photos/${publicVideoKey}`, { headers: { range: "bytes=99999999-" } });
  assert.equal(pub416.status, 416);

  const pub304 = await app.request(`/photos/${publicVideoKey}`, { headers: { "if-none-match": pubEtag! } });
  assert.equal(pub304.status, 304);
  assert.equal((await pub304.arrayBuffer()).byteLength, 0);

  const pubHead = await app.request(`/photos/${publicVideoKey}`, { method: "HEAD" });
  assert.equal(pubHead.status, 200);
  assert.equal(pubHead.headers.get("content-length"), String(videoBytes.length));
  assert.equal((await pubHead.arrayBuffer()).byteLength, 0);

  console.log("auth-otp-and-story-media: all OTP anti-abuse, existence, CORS, Range chunking, ETag/304, If-Range, HEAD and privacy checks passed");
} finally {
  globalThis.fetch = originalFetch;
  try { closeDbFn?.(); } catch { /* ignore */ }
  rmSync(tempDir, { recursive: true, force: true });
}
