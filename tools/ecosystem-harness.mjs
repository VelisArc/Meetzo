#!/usr/bin/env node
// Runtime harness for the community & event management expansion.
//
// Boots the built API against a throwaway SQLite database in the OS temp
// directory (never the repo, never production), seeds accounts and a circle
// directly, then drives the real HTTP endpoints:
//   * circle owner can edit their circle; nobody else can,
//   * the member limit cannot drop below the current membership,
//   * hosts can edit their event but never below the attendee count,
//   * hosts can cancel an event (attendees are queued a push job),
//   * the waitlist position is reported to the waiting attendee,
//   * push devices can be listed and revoked, and a member can self-test,
//   * archiving a circle archives its events and enqueues cancel notices.
//
//   node tools/ecosystem-harness.mjs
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
// The export schema version the harness expects. Raised in handleAccountExport:
// whenever a collection is added, and mirrored here so a bump is deliberate.
const EXPORT_SCHEMA_VERSION = 5;

const RUN_ID = `meetzo-ecosystem-${process.pid}-${Date.now()}`;
const DATA_DIR = path.join(os.tmpdir(), RUN_ID);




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
const JWT_SECRET = "qa-ecosystem-harness-secret";
const INTERNAL_SECRET = "qa-ecosystem-harness-internal";
const SERVER_STARTUP_TIMEOUT_MS = 180_000;
const SERVER_STARTUP_POLL_MS = 250;
const DB_PATH = path.join(DATA_DIR, "qa.db");
const require = createRequire(path.join(serverDir, "package.json"));
const BetterSqlite3 = require("better-sqlite3");
const iso = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
const failures = [];
const serverLog = [];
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
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty body */ }
  return { status: res.status, body: json };
}
// ---------------------------------------------------------------------------
// Seeding
// ---------------------------------------------------------------------------
let db;
function seedProfile(uid, email, name) {
  const cols = {
    uid,
    email,
    full_name: name,
    created_at: iso(),
    updated_at: iso(),
    verified: "unverified",
    provider: "email",
    moderation_status: "clear",
    notification_prefs: JSON.stringify({ events: false }),
    incognito: 0,
    plan_tier: "free",
    premium_status: "inactive",
    likes_remaining: 10,
    daily_likes_reset: iso(),
    super_likes_remaining: 0,
    super_likes_reset: null,
    compliments_remaining: 0,
    looking_for: "everyone",
    age: 28,
    gender: "woman",
    location: "Mumbai, India",
    photos: JSON.stringify(["https://api.meetzo.online/photos/qa-avatar.jpg"]),
  };
  const keys = Object.keys(cols);
  db.prepare(`INSERT INTO profiles (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`).run(...keys.map((k) => cols[k]));
}
function seedPushDevice(uid, platform = "web") {
  const token = JSON.stringify({
    endpoint: `https://fcm.googleapis.com/fcm/send/qa-${uid}-${Date.now()}`,
    keys: { p256dh: "BPxWyJBT7qM5yWpBWVbg3oRCr-p8R4bnDQvPvG1eYqDqQqQqQqQqQqQqQqQqQqQqQqQqQqQqQqQqQqQqQqQqQ", auth: "qa-auth-secret-123" },
  });
  const hash = crypto.createHash("sha256").update(`${uid}\0web\0${token}`).digest("hex");
  const stamp = iso();
  db.prepare("INSERT INTO push_devices(id,uid,kind,platform,token_hash,token,created_at,updated_at,last_seen_at) VALUES(?,?,?,?,?,?,?,?,?)")
    .run(hash, uid, "web", platform, hash, token, stamp, stamp, stamp);
  return hash;
}
function seedFeatureFlags() {
  const stamp = iso();
  for (const key of ["circles_events", "speed_dating"]) {
    db.prepare("INSERT INTO platform_feature_flags(key,name,description,enabled,rollout_percent,rules_json,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET name=excluded.name, enabled=1, rollout_percent=100, updated_at=excluded.updated_at")
      .run(key, key, "test", 1, 100, "{}", stamp);
  }
}
// ---------------------------------------------------------------------------
// Server lifecycle
// ---------------------------------------------------------------------------
let child;
let childExit = null;
async function startServer() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  child = spawn(process.execPath, ["dist/index.mjs"], {
    cwd: serverDir,
    env: {
      ...process.env,
      // Never let a local QA run inherit the developer's real push credentials.
      // Seeded recipients opt out of event pushes, and empty provider keys keep
      // any unexpected delivery attempt offline.
      NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY: "",
      WEB_PUSH_PRIVATE_KEY: "",
      VAPID_SUBJECT: "mailto:qa@example.invalid",
      FIREBASE_SERVICE_ACCOUNT: "",
      FIREBASE_SERVICE_ACCOUNT_EXTRA: "",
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
      ADMIN_UIDS: "qa-admin",
      LOG_LEVEL: "error",
      TELEGRAM_BOT_TOKEN: "",
      TELEGRAM_BOT_API_SECRET_TOKEN: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => serverLog.push(String(chunk)));
  child.stderr.on("data", (chunk) => serverLog.push(String(chunk)));
  child.on("exit", (code, signal) => {
    childExit = { code, signal };
    if (code !== 0 && code !== null) {
      console.error(`server exited ${code}:\n${serverLog.join("")}`);
    }
  });
  const attempts = Math.ceil(SERVER_STARTUP_TIMEOUT_MS / SERVER_STARTUP_POLL_MS);
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (childExit) throw new Error(`API process exited before becoming ready: ${JSON.stringify(childExit)}\n${serverLog.join("")}`);
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      // not listening yet
    }
    await sleep(SERVER_STARTUP_POLL_MS);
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
// Scenario
// ---------------------------------------------------------------------------
(async () => {
  console.log(`\necosystem expansion harness — port ${PORT}, db ${DB_PATH}\n`);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  await startServer();
  // Seeding happens after the boot so AUTO_MIGRATE has built the schema.
  db = new BetterSqlite3(DB_PATH);
  db.pragma("busy_timeout = 5000");
  const migrationsTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='_cf_migrations'").get();
  if (!migrationsTable) throw new Error(`API did not initialize the expected database at ${DB_PATH}`);
  const migratedFlags = db.prepare("SELECT key, name, enabled FROM platform_feature_flags").all();
  const migratedFlagMap = new Map(migratedFlags.map((row) => [row.key, Number(row.enabled)]));
  check("clean migrations seed all named platform flags", migratedFlags.length === 15 && migratedFlags.every((row) => row.name?.trim()));
  check("optional provider flags start disabled", migratedFlagMap.get("chat_translation") === 0 && migratedFlagMap.get("voice_transcription") === 0);
  seedProfile("user-a", "a@example.com", "Asha");
  seedProfile("user-b", "b@example.com", "Ben");
  seedProfile("user-c", "c@example.com", "Cara");
  seedProfile("qa-admin", "admin@example.com", "QA Admin");
  const deviceA = seedPushDevice("user-a");
  seedPushDevice("user-b");
  seedFeatureFlags();
  const a = accessToken("user-a", "a@example.com");
  const b = accessToken("user-b", "b@example.com");
  const c = accessToken("user-c", "c@example.com");
  const admin = accessToken("qa-admin", "admin@example.com");

  const flagKey = "qa_rollout";
  db.prepare("INSERT INTO platform_feature_flags(key,name,description,enabled,rollout_percent,rules_json,updated_at) VALUES(?,?,?,1,100,'null',?)")
    .run(flagKey, "QA Rollout", "QA flag", iso());
  const flagListPath = "/api/feature-flags";
  const evaluatePath = "/api/feature-flags/evaluate";
  const overridePath = "/api/feature-flags/overrides";
  const catalog = await api("GET", flagListPath, { token: a });
  const evaluation = await api("POST", evaluatePath, { token: a, body: { flagKeys: [flagKey] } });
  check("flag catalog and evaluation agree with legacy null rules",
    catalog.body?.flags?.[flagKey] === true && catalog.body?.details?.[flagKey]?.rolloutPercentage === 100 &&
    catalog.body?.details?.[flagKey]?.description === "QA flag" && evaluation.body?.evaluations?.[flagKey]?.value === true);
  check("an empty flag evaluation returns 400", (await api("POST", evaluatePath, { token: a, body: null })).status === 400);
  const setOverride = () => api("POST", overridePath, { token: a, body: { flagKey, variantKey: false } });
  const firstOverride = await setOverride();
  const updatedOverride = await setOverride();
  check("updating a flag override keeps the stored id",
    firstOverride.status === 201 && updatedOverride.status === 201 && typeof firstOverride.body?.override?.id === "string" &&
    firstOverride.body.override.id === updatedOverride.body?.override?.id);
  const preview = await api("POST", evaluatePath, { token: a, body: { flagKeys: [flagKey] } });
  const liveFlags = await api("GET", flagListPath, { token: a });
  check("an override changes the preview while the live feature gate still uses the rollout",
    preview.body?.evaluations?.[flagKey]?.reason === "override" &&
    preview.body?.evaluations?.[flagKey]?.value === false && liveFlags.body?.flags?.[flagKey] === true);

  const currenciesPath = "/api/admin/ecosystem/currencies";
  const currency = { name: "QA Currency", symbol: "QA-C", type: "earned" };
  check("currency writes require an administrator", (await api("POST", currenciesPath, { token: a, body: currency })).status === 403);
  const currencyRequests = await Promise.all([
    api("POST", currenciesPath, { token: admin, body: currency }),
    api("POST", currenciesPath, { token: admin, body: { ...currency, name: "Other QA Currency", symbol: "QAC" } }),
  ]);
  check("simultaneous requests for the same currency code create one row",
    currencyRequests.map((result) => result.status).sort().join(",") === "201,409" &&
    db.prepare("SELECT COUNT(*) AS count FROM virtual_currencies WHERE code = 'QAC'").get().count === 1,
    JSON.stringify(currencyRequests));

  const localize = (text) => ({ default: text, translations: {} });
  const templateKey = "qa_in_app";
  const templateResult = await api("POST", "/api/notifications/templates", { token: admin, body: {
    key: templateKey, name: "QA Inbox", category: "system", priority: "normal", channels: ["in_app"],
    inAppTitle: localize("Hello {{name}}"), inAppBody: localize("View your matches."),
    actionUrl: localize("/matches"), variables: [{ name: "name", type: "string", required: true }],
  } });
  check("admin can save a notification template with an action URL", templateResult.status === 201);
  const sendToInbox = () => api("POST", "/api/notifications/send", { token: admin, body: {
    templateKey, targetUids: ["user-a"], channels: ["in_app"], variables: { name: "Asha" },
  } });
  const sentNotification = await sendToInbox();
  const notificationId = sentNotification.body?.notificationIds?.[0];
  const storedNotification = db.prepare("SELECT kind, title, url, priority FROM notifications WHERE id = ?").get(notificationId ?? "");
  check("notification template persists a working inbox URL and numeric priority",
    sentNotification.status === 200 && storedNotification?.kind === "template" && storedNotification?.title === "Hello Asha" &&
    storedNotification?.url === "/matches" && storedNotification?.priority === 2,
    JSON.stringify(sentNotification));
  const duplicateSend = await sendToInbox();
  check("retrying a notification template sends no duplicate",
    duplicateSend.status === 200 && duplicateSend.body?.sent === 0,
    JSON.stringify(duplicateSend));
  if (notificationId) {
    const dismissed = await api("POST", `/api/notifications/${notificationId}/dismiss`, { token: a });
    const inboxRow = db.prepare("SELECT archived_at, dismissed_at FROM notifications WHERE id = ?").get(notificationId);
    check("dismissing a notification archives it in the normal inbox",
      dismissed.status === 200 && Boolean(inboxRow?.archived_at) && Boolean(inboxRow?.dismissed_at));
  }

  // Authenticated story upload and ranking privacy use the real API and migrations.
  const photo = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF6kAAAAASUVORK5CYII=", "base64");
  const upload = await fetch(BASE + "/api/story-media", {
    method: "POST", headers: { Authorization: "Bearer " + a, "Content-Type": "image/png" }, body: photo,
  });
  const uploaded = await upload.json();
  check("authenticated story photo uploads to private media", upload.status === 201 && typeof uploaded.url === "string", String(upload.status));
  const story = await api("POST", "/api/stories", { token: a, body: { mediaUrl: uploaded.url, mediaType: "image", visibility: "matches", caption: "Test crop" } });
  check("uploaded story publishes", story.status === 200 && Boolean(story.body?.story?.id), JSON.stringify(story.body));
  if (story.body?.story?.id) {
    const preview = await fetch(BASE + "/api/stories/" + story.body.story.id + "/media", { headers: { Authorization: "Bearer " + a } });
    check("published private story renders for its owner", preview.ok && Buffer.from(await preview.arrayBuffer()).equals(photo), String(preview.status));
  }

  const stamp = iso();
  db.prepare("INSERT INTO matches(id,users,created_at) VALUES(?,?,?)").run("qa-couple-match", '["user-a","user-b"]', stamp);
  db.prepare("INSERT OR IGNORE INTO match_participants(match_id,uid) VALUES(?,?),(?,?)").run("qa-couple-match", "user-a", "qa-couple-match", "user-b");
  if (story.body?.story?.id) {
    const sid = story.body.story.id;
    const viewRes = await api("POST", `/api/stories/${sid}/view`, { token: b, body: {} });
    check("match partner can record story view", viewRes.status === 200, `got ${viewRes.status}`);
    const reactRes = await api("POST", `/api/stories/${sid}/reply`, { token: b, body: { messageText: "🔥", messageType: "emoji" } });
    check("match partner can react with emoji to story", reactRes.status === 200, `got ${reactRes.status}`);
    const viewsOwner = await api("GET", `/api/stories/${sid}/views`, { token: a });
    check("story owner sees viewer profile info", viewsOwner.status === 200 && viewsOwner.body?.views?.[0]?.viewer_uid === "user-b" && typeof viewsOwner.body?.views?.[0]?.viewer_name === "string", JSON.stringify(viewsOwner.body));
    const viewsOther = await api("GET", `/api/stories/${sid}/views`, { token: b });
    check("non-owner cannot read story viewer list", viewsOther.status === 403, `got ${viewsOther.status}`);
    const repliesOwner = await api("GET", `/api/stories/${sid}/replies`, { token: a });
    check("story owner sees reaction and sender profile", repliesOwner.status === 200 && repliesOwner.body?.replies?.[0]?.sender_uid === "user-b" && repliesOwner.body?.replies?.[0]?.message_type === "emoji", JSON.stringify(repliesOwner.body));
  }
  db.prepare("INSERT INTO couple_spaces(id,match_id,status,requested_by,created_at,updated_at) VALUES(?,?,?,?,?,?)").run("qa-couple", "qa-couple-match", "active", "user-a", stamp, stamp);
  for (const uid of ["user-a", "user-b"]) {
    db.prepare("INSERT INTO couple_members(space_id,uid,consent,created_at,updated_at) VALUES(?,?,?,?,?)").run("qa-couple", uid, "accepted", stamp, stamp);
  }
  const setRanking = (token, shareProfile) => api("POST", "/api/couple/ranking", { token, body: { spaceId: "qa-couple", enabled: true, shareProfile } });
  check("first partner can opt in without publishing either profile", (await setRanking(a, true)).status === 200);
  const onePartner = await api("GET", "/api/couple/ranking", { token: c });
  check("one opt-in creates no leaderboard entry", onePartner.body?.entries?.length === 0, JSON.stringify(onePartner.body));
  check("second partner can opt in anonymously", (await setRanking(b, false)).status === 200);
  for (const uid of ["user-a", "user-b"]) {
    db.prepare("INSERT INTO messages(id,match_id,sender_uid,timestamp) VALUES(?,?,?,?)").run("qa-message-" + uid, "qa-couple-match", uid, iso(50));
  }
  const anonymous = await api("GET", "/api/couple/ranking", { token: c });
  check("real couple chat earns score without exposing profiles", anonymous.body?.entries?.[0]?.score > 0 && anonymous.body.entries[0].profiles.length === 0, JSON.stringify(anonymous.body));
  await setRanking(b, true);
  const named = await api("GET", "/api/couple/ranking?country=India&page=1", { token: c });
  check("dual profile consent enables validated country and links", named.body?.entries?.[0]?.profiles?.length === 2 && named.body.entries[0].countries.includes("India"), JSON.stringify(named.body));
  db.prepare("INSERT INTO matches(id,users,created_at) VALUES(?,?,?)").run("qa-other-match", '["user-a","user-c"]', iso(100));
  db.prepare("INSERT INTO messages(id,match_id,sender_uid,timestamp) VALUES(?,?,?,?)").run("qa-other-message", "qa-other-match", "user-a", iso(100));
  db.prepare("DELETE FROM messages WHERE id = ?").run("qa-other-message");
  db.prepare("DELETE FROM matches WHERE id = ?").run("qa-other-match");
  const penalized = await api("GET", "/api/couple/ranking?period=week", { token: c });
  check("outside match and chat penalty survives deletion", penalized.body?.entries?.[0]?.score === 0 && db.prepare("SELECT count(*) AS n FROM couple_ranking_signal_days").get().n === 2, JSON.stringify(penalized.body));
  await setRanking(b, false);
  const hidden = await api("GET", "/api/couple/ranking?country=India", { token: c });
  check("profile opt-out immediately removes the couple from the country filter", hidden.body?.entries?.length === 0, JSON.stringify(hidden.body));
  // --- Circle lifecycle -----------------------------------------------------
  const created = await api("POST", "/api/communities", { token: a, body: { name: "Mumbai Runners", topic: "Running", description: "City running club", memberLimit: 3 } });
  check("circle created", created.status === 201 && typeof created.body?.id === "string", `got ${created.status} ${JSON.stringify(created.body)}`);
  const circleId = created.body?.id || "";
  const joinedB = await api("POST", `/api/communities/${circleId}/join`, { token: b, body: {} });
  check("member can join public circle", joinedB.status === 200);
  const joinedC = await api("POST", `/api/communities/${circleId}/join`, { token: c, body: {} });
  check("third member can join within limit", joinedC.status === 200 || joinedC.status === 202);
  const denied = await api("PATCH", `/api/communities/${circleId}`, { token: b, body: { name: "Evil Rename" } });
  check("non-owner cannot edit a circle", denied.status === 403, `got ${denied.status}`);
  const tooSmall = await api("PATCH", `/api/communities/${circleId}`, { token: a, body: { memberLimit: 2 } });
  check("member limit cannot drop below current membership", tooSmall.status === 409, `got ${tooSmall.status}`);
  const renamed = await api("PATCH", `/api/communities/${circleId}`, { token: a, body: { name: "Mumbai Runners Club", topic: "Running" } });
  check("owner can edit a circle", renamed.status === 200 && renamed.body?.name === "Mumbai Runners Club", `got ${renamed.status}`);
  const listed = await api("GET", "/api/communities", { token: a });
  const circles = Array.isArray(listed.body?.circles) ? listed.body.circles : [];
  const mine = circles.find((row) => row.id === circleId) || null;
  check("edited circle is reflected in the list", mine?.name === "Mumbai Runners Club", `got ${JSON.stringify(mine?.name)}`);
  // --- Event lifecycle --------------------------------------------------------
  const starts = iso(24 * 3600_000);
  const ends = iso(27 * 3600_000);
  const createdEvent = await api("POST", "/api/community/events", { token: a, body: { title: "Saturday long run", description: "Easy 8k", startsAt: starts, endsAt: ends, venueLabel: "Bandra Promenade", capacity: 2 } });
  check("event created", createdEvent.status === 201 && typeof createdEvent.body?.id === "string", `got ${createdEvent.status} ${JSON.stringify(createdEvent.body)}`);
  const eventId = createdEvent.body?.id || "";
  const rsvpB = await api("POST", `/api/community/events/${eventId}/rsvp`, { token: b, body: { action: "join" } });
  check("second attendee holds one of two going seats", rsvpB.status === 200 && rsvpB.body?.status === "going", `got ${rsvpB.status} ${JSON.stringify(rsvpB.body)}`);
  const rsvpC = await api("POST", `/api/community/events/${eventId}/rsvp`, { token: c, body: { action: "join" } });
  check("third attendee lands on the waitlist", rsvpC.status === 202 && rsvpC.body?.status === "waitlisted", `got ${rsvpC.status} ${JSON.stringify(rsvpC.body)}`);
  const listForC = await api("GET", "/api/community/events", { token: c });
  const eventForC = Array.isArray(listForC.body) ? listForC.body.find((row) => row.id === eventId) : null;
  check("waitlist position is reported to the waiting attendee", eventForC?.my_rsvp === "waitlisted" && eventForC?.my_waitlist_position === 1, `got ${JSON.stringify(eventForC?.my_waitlist_position)}`);
  const resize = await api("PATCH", `/api/community/events/${eventId}`, { token: a, body: { capacity: 3, title: "Saturday community long run" } });
  check("host can resize and rename an event", resize.status === 200, `got ${resize.status} ${JSON.stringify(resize.body)}`);
  check("growing capacity promotes the waitlist in order", resize.body?.promotedFromWaitlist === 1, `got ${JSON.stringify(resize.body)}`);
  const promoJobs = db.prepare("SELECT payload_json FROM durable_jobs WHERE kind='push_notify' AND json_extract(payload_json,'$.uid')='user-c'").all();
  const promoJobPayloads = promoJobs.map((job) => JSON.parse(job.payload_json));
  check("the promoted attendee is queued for a push", promoJobPayloads.some((payload) => String(payload.title || "").toLowerCase().includes("waitlist")), `jobs: ${promoJobPayloads.length}`);
  const listForC2 = await api("GET", "/api/community/events", { token: c });
  const eventForC2 = Array.isArray(listForC2.body) ? listForC2.body.find((row) => row.id === eventId) : null;
  check("the longest-waiting attendee is promoted to going", eventForC2?.my_rsvp === "going", `got ${JSON.stringify(eventForC2?.my_rsvp)}`);
  const shrink = await api("PATCH", `/api/community/events/${eventId}`, { token: a, body: { capacity: 2 } });
  check("capacity cannot drop below the current attendee count", shrink.status === 409, `got ${shrink.status} ${JSON.stringify(shrink.body)}`);
  const editedByOther = await api("PATCH", `/api/community/events/${eventId}`, { token: b, body: { title: "Hijacked run" } });
  check("non-host cannot edit an event", editedByOther.status === 403, `got ${editedByOther.status}`);
  const cancelledByOther = await api("POST", `/api/community/events/${eventId}/cancel`, { token: b, body: {} });
  check("non-host cannot cancel an event", cancelledByOther.status === 403, `got ${cancelledByOther.status}`);
  const cancelled = await api("POST", `/api/community/events/${eventId}/cancel`, { token: a, body: {} });
  check("host can cancel an event and attendees are queued for a push", cancelled.status === 200 && cancelled.body?.notified === 3, `got ${cancelled.status} ${JSON.stringify(cancelled.body)}`);
  const afterCancel = await api("GET", "/api/community/events", { token: b });
  check("cancelled event disappears from the list", !Array.isArray(afterCancel.body) || !afterCancel.body.some((row) => row.id === eventId));
  const rsvpAfterCancel = await api("POST", `/api/community/events/${eventId}/rsvp`, { token: b, body: { action: "join" } });
  check("nobody can join a cancelled event", rsvpAfterCancel.status === 404 || rsvpAfterCancel.status === 409, `got ${rsvpAfterCancel.status}`);
  const checkinAfterCancel = await api("POST", `/api/community/events/${eventId}/checkin`, { token: a, body: { token: "x".repeat(48) } });
  check("check-in is refused after cancellation", checkinAfterCancel.status === 403 || checkinAfterCancel.status === 409, `got ${checkinAfterCancel.status}`);
  const jobs = db.prepare("SELECT payload_json FROM durable_jobs WHERE kind='push_notify'").all().map((row) => JSON.parse(row.payload_json));
  const cancelJobs = jobs.filter((payload) => payload.title === "Event cancelled");
  check("cancel notices were enqueued for exactly the three attendees", cancelJobs.length === 3, `got ${cancelJobs.length} cancel jobs across ${jobs.length} jobs`);
  // The ecosystem worker runs on a 30s cadence; give it time to drain the queue.
  let drained = jobs.length === 0;
  for (let i = 0; i < 60 && !drained; i++) {
    await sleep(1000);
    const pending = db.prepare("SELECT COUNT(*) AS count FROM durable_jobs WHERE kind='push_notify' AND status NOT IN ('done','dead')").get().count;
    drained = pending === 0;
  }
  const finalJobs = db.prepare("SELECT status FROM durable_jobs WHERE kind='push_notify'").all();
  check("the worker drained every cancel-notice job", drained && finalJobs.every((job) => job.status === "done"), `statuses: ${finalJobs.map((j) => j.status).join(",")}`);
  // --- Push devices -----------------------------------------------------------
  const devices = await api("GET", "/api/push/devices", { token: a });
  const deviceRows = devices.body?.devices;
  check("member can list push registrations (and no tokens are returned)", devices.status === 200 && Array.isArray(deviceRows) && deviceRows.length === 1
    && !("token" in deviceRows[0]) && !("token_hash" in deviceRows[0]), `got ${JSON.stringify(deviceRows)}`);
  const deviceId = deviceRows?.[0]?.id || "";
  check("the listed registration belongs to this member", deviceId === deviceA);
  const revoked = await api("DELETE", `/api/push/devices/${deviceId}`, { token: b });
  check("revoking a device belonging to somebody else is refused", revoked.status === 404, `got ${revoked.status}`);
  const revokedMine = await api("DELETE", `/api/push/devices/${deviceId}`, { token: a });
  check("member can revoke their own push registration", revokedMine.status === 200);
  const devicesAfter = await api("GET", "/api/push/devices", { token: a });
  check("revoked registration disappears from the list", Array.isArray(devicesAfter.body?.devices) && devicesAfter.body.devices.length === 0);
  const test = await api("POST", "/api/push/test", { token: a, body: {} });
  check("member can self-test push (skipped with no devices, never an error)", test.status === 200 && test.body?.ok === true, `got ${test.status} ${JSON.stringify(test.body)}`);
  // --- Account data export ---------------------------------------------------
  const exportUnauthenticated = await api("GET", "/api/export");
  check("account export requires authentication", exportUnauthenticated.status === 401, `got ${exportUnauthenticated.status}`);
  const exported = await api("GET", "/api/export", { token: a });
  const exportProfile = exported.body?.profile;
  // The schema version rises whenever a collection is added to the export, so
  // the harness pins the current one rather than "any number": a bump that is
  // not noticed here means a client reading a fixed schema silently stops
  // finding the new collections.
  check("member can download a versioned data export", exported.status === 200
    && exported.body?.exportManifest?.format === "meetzo-account-export"
    && exported.body?.exportManifest?.schemaVersion === EXPORT_SCHEMA_VERSION
    && exportProfile?.uid === "user-a", `got ${exported.status} ${JSON.stringify(exported.body)}`);
  check("data export omits password, push tokens, and legacy key backups", Boolean(exportProfile)
    && !("password_hash" in exportProfile) && !("push_subscription" in exportProfile)
    && !("fcm_token" in exportProfile) && !("e2ee_key_backup" in exportProfile),
  `profile keys: ${Object.keys(exportProfile || {}).join(",")}`);
  // --- Support tickets ---------------------------------------------------------
  const createdTicket = await api("POST", "/api/support/tickets", { token: b, body: { category: "bug", subject: "Crash on profile open", message: "The app closes when I open the profile tab." } });
  check("member can open a support ticket", createdTicket.status === 201 && typeof createdTicket.body?.id === "string", `got ${createdTicket.status}`);
  const ticketId = createdTicket.body?.id || "";
  const closeOwn = await api("POST", `/api/support/tickets/${ticketId}`, { token: b, body: { action: "close" } });
  check("member can close their own ticket", closeOwn.status === 200 && closeOwn.body?.status === "closed", `got ${closeOwn.status} ${JSON.stringify(closeOwn.body)}`);
  const reopenedView = await api("GET", `/api/support/tickets/${ticketId}`, { token: b });
  check("closed ticket reports its status", reopenedView.body?.ticket?.status === "closed", `got ${JSON.stringify(reopenedView.body?.ticket?.status)}`);
  const closeOther = await api("POST", `/api/support/tickets/${ticketId}`, { token: c, body: { action: "close" } });
  check("nobody else can close a member's ticket", closeOther.status === 404, `got ${closeOther.status}`);
  const replyAfterClose = await api("POST", `/api/support/tickets/${ticketId}`, { token: b, body: { message: "one more thing" } });
  check("a closed ticket refuses new replies", replyAfterClose.status === 409, `got ${replyAfterClose.status}`);
  const photoTicket = await api("POST", "/api/support/tickets", {
    token: b,
    body: {
      category: "bug",
      subject: "Screen glitch with photo",
      message: "Attached screenshot of the crash.",
      attachments: ["https://api.meetzo.online/photos/user-b/bug.jpg", "https://api.meetzo.online/photos/user-c/other.jpg"],
    },
  });
  const photoTicketView = await api("GET", `/api/support/tickets/${photoTicket.body?.id || ""}`, { token: b });
  const savedAttachments = photoTicketView.body?.messages?.[0]?.attachments || [];
  check("support ticket persists own photo attachments and strips foreign URLs",
    photoTicket.status === 201 && savedAttachments.length === 1 && savedAttachments[0].includes("/photos/user-b/bug.jpg"),
    `got ${photoTicketView.status} ${JSON.stringify(savedAttachments)}`);
  // --- Notifications bulk select-delete & delete-all --------------------------
  for (const nid of ["notif-bulk-1", "notif-bulk-2", "notif-bulk-3"]) {
    db.prepare("INSERT OR REPLACE INTO notifications (id, uid, category, kind, title, body, url, metadata_json, created_at) VALUES (?, 'user-b', 'system', 'test', 'Notice', 'Body', '/home', '{}', ?)").run(nid, new Date().toISOString());
  }
  const bulkDel = await api("POST", "/api/notifications/delete-selected", { token: b, body: { ids: ["notif-bulk-1", "notif-bulk-2"] } });
  check("notifications delete-selected deletes only targeted ids", bulkDel.status === 200 && bulkDel.body?.deleted === 2, `got ${bulkDel.status} ${JSON.stringify(bulkDel.body)}`);
  const allDel = await api("POST", "/api/notifications/delete-all", { token: b, body: {} });
  const remainingNotifs = db.prepare("SELECT COUNT(*) AS count FROM notifications WHERE uid='user-b' AND archived_at IS NULL").get();
  check("notifications delete-all clears inbox notifications", allDel.status === 200 && Number(remainingNotifs?.count || 0) === 0, `got ${allDel.status} count=${remainingNotifs?.count}`);
  // --- History + language-aware AI conversation starters -----------------------
  db.prepare("INSERT INTO messages (id, match_id, sender_uid, content, timestamp) VALUES (?, 'qa-couple-match', 'user-a', 'Haan bilkul! Weekend pe coffee pe milte hain kya?', ?)").run("msg-hinglish-1", new Date().toISOString());
  const hinglishStarters = await api("POST", "/api/ai/conversation-starters", { token: a, body: { matchId: "qa-couple-match", count: 3 } });
  check("AI starters detect Hinglish history language", hinglishStarters.status === 200 && hinglishStarters.body?.detectedLanguage === "hi-Latn" && Array.isArray(hinglishStarters.body?.starters) && hinglishStarters.body.starters.length > 0, `got ${hinglishStarters.status} ${JSON.stringify(hinglishStarters.body)}`);
  // --- Circle archive ----------------------------------------------------------
  const archived = await api("DELETE", `/api/communities/${circleId}`, { token: a, body: { confirm: true } });
  check("owner can archive a circle", archived.status === 200 && archived.body?.archived === true, `got ${archived.status} ${JSON.stringify(archived.body)}`);
  const listedAfter = await api("GET", "/api/communities", { token: a });
  const circlesAfterArchive = Array.isArray(listedAfter.body?.circles) ? listedAfter.body.circles : [];
  check("archived circle leaves the member's list", !circlesAfterArchive.some((row) => row.id === circleId));
  // --- Internal route auth guard -----------------------------------------------
  const unauthInternal = await api("GET", "/internal/ai/analytics");
  check("internal routes reject unauthenticated external requests", unauthInternal.status === 403, `got ${unauthInternal.status}`);
  const unauthCommunityInternal = await api("GET", "/internal/community/groups");
  check("internal community routes reject external requests", unauthCommunityInternal.status === 403, `got ${unauthCommunityInternal.status}`);
    // --- Virtual gifts & inventory -----------------------------------------------
  // Read the live catalog price instead of hardcoding it: the catalog is the
  // source of truth and has been repriced before (gift_rose 15 -> 75 in 2.35.6).
  const giftCatalog = await api("GET", "/api/gifts/catalog", { token: a });
  const roseGift = (giftCatalog.body?.gifts || []).find((g) => g.id === "gift_rose");
  const rosePrice = Number(roseGift?.price);
  check("gift catalog exposes the rose price", giftCatalog.status === 200 && Number.isFinite(rosePrice) && rosePrice > 0, `got ${giftCatalog.status} ${JSON.stringify(giftCatalog.body)}`);
  const giftBudget = rosePrice + 25;
  db.prepare("UPDATE profiles SET virtual_credits = ? WHERE uid = ?").run(giftBudget, "user-a");
  db.prepare("UPDATE profiles SET virtual_credits = 0 WHERE uid = ?").run("user-b");
  db.prepare("DELETE FROM user_wallets WHERE uid IN ('user-a', 'user-b')").run();
  const selfGift = await api("POST", "/api/gifts/send", { token: a, body: { toUid: "user-a", giftId: "gift_rose" } });
  check("member cannot send a gift to themselves", selfGift.status === 400, `got ${selfGift.status}`);
  const sentGift = await api("POST", "/api/gifts/send", { token: a, body: { toUid: "user-b", giftId: "gift_rose", matchId: "qa-couple-match" } });
  check("sending a virtual gift atomically updates credits & inventory", sentGift.status === 200 && sentGift.body?.senderCredits === giftBudget - rosePrice && sentGift.body?.recipientCredits === rosePrice && typeof sentGift.body?.transactionId === "string", `got ${sentGift.status} ${JSON.stringify(sentGift.body)}`);
  const giftTxId = sentGift.body?.transactionId || "";
  const giftCollection = await api("GET", "/api/gifts/collection", { token: b });
  check("recipient gift collection reflects received gift", giftCollection.status === 200 && giftCollection.body?.totalGifts === 1 && giftCollection.body?.collectedTypes === 1, `got ${giftCollection.status} ${JSON.stringify(giftCollection.body)}`);
  const receivedGift = await api("GET", `/api/gifts/receive/${giftTxId}`, { token: b });
  check("gift receipt lookup returns emoji and sender", receivedGift.status === 200 && Boolean(receivedGift.body?.gift?.emoji), `got ${receivedGift.status} ${JSON.stringify(receivedGift.body)}`);
  // --- Community posts & Mentorship lifecycle ---------------------------------
  const createdPost = await api("POST", "/api/community/post", { token: a, body: { title: "First date coffee spots", content: "Sharing favorite quiet cafes in town.", tags: ["dating", "coffee"] } });
  const postId = createdPost.body?.post?.id || "";
  check("community post creates cleanly", createdPost.status === 200 && Boolean(postId), `got ${createdPost.status}`);
  const likePost1 = await api("POST", `/api/community/post/${postId}/like`, { token: b, body: {} });
  const likePost2 = await api("POST", `/api/community/post/${postId}/like`, { token: b, body: {} });
  check("community post like toggles cleanly", likePost1.status === 200 && likePost1.body?.liked === true && likePost2.status === 200 && likePost2.body?.liked === false, `got ${JSON.stringify(likePost1.body)} / ${JSON.stringify(likePost2.body)}`);
  const selfMentor = await api("POST", "/api/mentorship/request", { token: a, body: { mentorUid: "user-a", goals: ["confidence"] } });
  check("cannot request mentorship from self", selfMentor.status === 400, `got ${selfMentor.status}`);
  const reqMentor = await api("POST", "/api/mentorship/request", { token: b, body: { mentorUid: "user-a", goals: ["first-dates"] } });
  const mentorshipId = reqMentor.body?.request?.id || "";
  check("mentorship request succeeds", reqMentor.status === 200 && Boolean(mentorshipId), `got ${reqMentor.status}`);
  const acceptMentor = await api("POST", `/api/mentorship/${mentorshipId}/accept`, { token: a, body: {} });
  const completeMentor = await api("POST", `/api/mentorship/${mentorshipId}/complete`, { token: a, body: {} });
  check("mentor can accept and complete a mentorship request", acceptMentor.status === 200 && acceptMentor.body?.accepted === true && completeMentor.status === 200 && completeMentor.body?.completed === true, `got ${acceptMentor.status}/${completeMentor.status}`);
  // --- AI insights & Data export lifecycle ------------------------------------
  db.prepare("UPDATE profiles SET bio = ?, photos = ?, interests = ?, occupation = ?, education = ?, verified = 'verified' WHERE uid = ?")
    .run("Travel enthusiast and avid hiker looking for real conversations and good coffee.", '["p1.jpg","p2.jpg","p3.jpg"]', '["hiking","coffee","books"]', "Designer", "B.Des", "user-a");
  const profileInsights = await api("GET", "/api/ai/profile-insights", { token: a });
  check("complete profile reaches 100% strength", profileInsights.status === 200 && profileInsights.body?.profileStrength === 100, `got ${profileInsights.status} ${JSON.stringify(profileInsights.body)}`);
  const matchSuggestion = await api("GET", "/api/ai/suggestions/qa-couple-match?context=icebreaker", { token: a });
  check("AI suggestion resolves participant from match", matchSuggestion.status === 200 && typeof matchSuggestion.body?.suggestion?.suggestion === "string", `got ${matchSuggestion.status} ${JSON.stringify(matchSuggestion.body)}`);
  const dataExportReq = await api("POST", "/api/me/data-export", { token: a, body: { format: "csv" } });
  const dataExportId = dataExportReq.body?.exportId || "";
  check("CSV data export request completes and downloads", dataExportReq.status === 201 && Boolean(dataExportId), `got ${dataExportReq.status}`);
  if (dataExportId) {
    const dlRes = await fetch(`${BASE}/api/me/data-export/${dataExportId}/download`, { headers: { Authorization: `Bearer ${a}` } });
    check("CSV export download returns csv payload", dlRes.status === 200 && (dlRes.headers.get("content-type") || "").includes("text/csv"), `got ${dlRes.status}`);
  }
  console.log(`\necosystem: ${passed} passed, ${failed} failed\n`);
  if (failed) {
    console.log("failures:\n - " + failures.join("\n - "));
    const relevantServerLog = serverLog.filter((line) => /error|exception|sqlite/i.test(line));
    if (relevantServerLog.length) console.log(`\nserver errors:\n${relevantServerLog.slice(-20).join("")}`);
    process.exitCode = 1;
  }
})().catch((err) => {
  console.error("ecosystem harness crashed:", err);
  process.exitCode = 1;
}).finally(() => {
  stopServer();
});
