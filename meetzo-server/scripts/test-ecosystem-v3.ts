/** Regression & integration suite for Ecosystem Expansion v3 (Travel Mode, AI Personality, Connection Intelligence). */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";

const previousDbPath = process.env.DB_PATH;
const previousMigrationsDir = process.env.MIGRATIONS_DIR;
const tempDir = mkdtempSync(join(tmpdir(), "meetzo-eco-v3-"));
process.env.DB_PATH = join(tempDir, "test.sqlite");
process.env.MIGRATIONS_DIR = join(import.meta.dirname, "..", "migrations");

let closeDB: (() => void) | undefined;

try {
  const [
    { runMigrations },
    database,
    { registerTravelModeRoutes },
    { registerAIPersonalityRoutes },
    { registerConnectionIntelligenceRoutes },
    { registerMobileEcosystemRoutes },
    { registerMobileEcosystemExpansionRoutes },
    { registerAdvancedSafetyPlatformRoutes },
    { registerEcosystemRoutes },
  ] = await Promise.all([
    import("../src/migrate.js"),
    import("../src/server/env.js"),
    import("../src/server/travelMode.js"),
    import("../src/server/aiPersonality.js"),
    import("../src/server/connectionIntelligence.js"),
    import("../src/server/mobileEcosystem.js"),
    import("../src/server/mobileEcosystemExpansion.js"),
    import("../src/server/advancedSafetyPlatform.js"),
    import("../src/server/ecosystem.js"),
  ]);

  closeDB = database.closeDB;
  runMigrations(process.env.DB_PATH as string);
  const db = database.getDB();
  const now = new Date().toISOString();

  db.raw
    .prepare(`INSERT OR IGNORE INTO users (uid, id) VALUES ('alice', 'alice'), ('bob', 'bob'), ('carol', 'carol')`)
    .run();
  db.raw
    .prepare(
      `INSERT INTO profiles (uid, email, full_name, city, country, interests, verified, created_at, updated_at)
       VALUES ('alice', 'alice@example.test', 'Alice', 'Mumbai', 'India', '["coffee","hiking","music"]', 'verified', ?, ?),
              ('bob', 'bob@example.test', 'Bob', 'Bengaluru', 'India', '["coffee","music","cinema"]', 'verified', ?, ?),
              ('carol', 'carol@example.test', 'Carol', 'Bengaluru', 'India', '["art"]', 'unverified', ?, ?)`,
    )
    .run(now, now, now, now, now, now);

  // Carol blocked Alice so destination discovery must exclude Carol
  db.raw
    .prepare(`INSERT INTO blocks (blocker_uid, blocked_uid, created_at) VALUES ('carol', 'alice', ?)`)
    .run(now);

  // Alice and Bob are matched and have exchanged messages
  db.raw
    .prepare(`INSERT INTO matches (id, users, created_at, last_message_at) VALUES ('m-alice-bob', '["alice","bob"]', ?, ?)`)
    .run(now, now);
  db.raw
    .prepare(
      `INSERT INTO messages (id, match_id, sender_uid, content, timestamp)
       VALUES ('msg1', 'm-alice-bob', 'alice', 'Hey Bob!', ?),
              ('msg2', 'm-alice-bob', 'bob', 'Hey Alice!', ?)`,
    )
    .run(now, now);

  const app = new Hono();
  app.use("*", async (c, next) => {
    const uid = c.req.header("x-test-uid");
    if (uid) c.set("user" as never, { uid, email: `${uid}@example.test`, provider: "email" } as never);
    await next();
  });
  registerTravelModeRoutes(app as never);
  registerAIPersonalityRoutes(app as never);
  registerConnectionIntelligenceRoutes(app as never);
  registerMobileEcosystemRoutes(app as never);
  registerMobileEcosystemExpansionRoutes(app as never);
  registerAdvancedSafetyPlatformRoutes(app as never);
  registerEcosystemRoutes(app as never);

  async function call(uid: string, method: string, path: string, body?: unknown): Promise<Response> {
    return app.request(path, {
      method,
      headers: {
        ...(uid ? { "x-test-uid": uid } : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  // 1. Travel Mode lifecycle & safety check-in & block isolation
  const unauthTravel = await call("", "GET", "/api/travel/summary");
  assert.equal(unauthTravel.status, 401);

  const createTripRes = await call("alice", "POST", "/api/travel/trips", {
    title: "Bengaluru Tech Weekend",
    destination_city: "Bengaluru",
    destination_country: "India",
    start_date: "2026-12-20",
    end_date: "2026-12-24",
    purpose: "dating",
    is_public: true,
  });
  assert.equal(createTripRes.status, 201);
  const createdTrip = (await createTripRes.json()) as { id: string; status: string };
  assert.equal(createdTrip.status, "planned");

  const alertsRes = await call("alice", "GET", `/api/travel/trips/${createdTrip.id}/alerts`);
  assert.equal(alertsRes.status, 200);
  const alerts = (await alertsRes.json()) as Array<{ id: string; is_read: number }>;
  assert.equal(alerts.length, 1, "creating a trip seeds a safety checklist alert");

  // Other user cannot read or update Alice's trip
  const bobStealTrip = await call("bob", "PATCH", `/api/travel/trips/${createdTrip.id}`, { status: "ongoing" });
  assert.equal(bobStealTrip.status, 404);

  const activateTrip = await call("alice", "PATCH", `/api/travel/trips/${createdTrip.id}`, { status: "ongoing" });
  assert.equal(activateTrip.status, 200);
  const profileAfterActivate = (await (await call("alice", "GET", "/api/travel/profile")).json()) as {
    travel_mode: number;
    current_city: string;
  };
  assert.equal(profileAfterActivate.travel_mode, 1);
  assert.equal(profileAfterActivate.current_city, "Bengaluru");

  const checkinRes = await call("alice", "POST", `/api/travel/trips/${createdTrip.id}/checkin`, {
    status: "need_help",
    note: "Running late",
  });
  assert.equal(checkinRes.status, 201);
  const alertsAfterCheckin = (await (await call("alice", "GET", `/api/travel/trips/${createdTrip.id}/alerts`)).json()) as Array<{ id: string }>;
  assert.equal(alertsAfterCheckin.length, 2, "need_help check-in creates a safety alert");

  const discoverRes = await call("alice", "GET", "/api/travel/discover?city=Bengaluru");
  assert.equal(discoverRes.status, 200);
  const discover = (await discoverRes.json()) as { matches: Array<{ uid: string }> };
  assert.ok(discover.matches.some((m) => m.uid === "bob"), "destination discovery finds Bob in Bengaluru");
  assert.ok(!discover.matches.some((m) => m.uid === "carol"), "destination discovery excludes blocked Carol");

  const deleteTripRes = await call("alice", "DELETE", `/api/travel/trips/${createdTrip.id}`);
  assert.equal(deleteTripRes.status, 200);

  // 2. AI Personality questions, raw answers -> MBTI + auto-insights + mark read
  const catRes = await call("alice", "GET", "/api/personality/questions");
  assert.equal(catRes.status, 200);
  const cat = (await catRes.json()) as { questions: Array<{ id: string }> };
  assert.equal(cat.questions.length, 15);

  const answerMap = Object.fromEntries(cat.questions.map((q) => [q.id, 4]));
  const submitAliceP = await call("alice", "POST", "/api/personality/assessment", {
    answers: answerMap,
    attachment_style: "secure",
    love_language_primary: "quality_time",
    conflict_style: "collaborative",
  });
  assert.equal(submitAliceP.status, 201);
  const aliceP = (await submitAliceP.json()) as { mbti_type: string };
  assert.match(aliceP.mbti_type, /^[EI][NS][FT][JP]$/);

  const insightsRes = await call("alice", "GET", "/api/personality/insights");
  const insights = (await insightsRes.json()) as Array<{ id: string; is_read: number }>;
  assert.equal(insights.length, 4);
  const readRes = await call("alice", "PATCH", `/api/personality/insights/${insights[0].id}/read`, {});
  assert.equal(readRes.status, 200);

  await call("bob", "POST", "/api/personality/assessment", {
    answers: answerMap,
    attachment_style: "secure",
    love_language_primary: "quality_time",
    conflict_style: "collaborative",
  });

  // 3. Connection Intelligence: Values Quiz + Blended Compatibility + Pulse Insights + Slow Dating
  const vqRes = await call("alice", "GET", "/api/connection/values-quiz/questions");
  assert.equal(vqRes.status, 200);
  const vq = (await vqRes.json()) as { questions: Array<{ id: string }> };
  const vAnswers = vq.questions.map((q) => ({ id: q.id, value: 3 }));
  assert.equal((await call("alice", "PUT", "/api/connection/values-quiz", { answers: vAnswers })).status, 200);
  assert.equal((await call("bob", "PUT", "/api/connection/values-quiz", { answers: vAnswers })).status, 200);

  const compatRes = await call("alice", "GET", "/api/connection/compatibility/m-alice-bob");
  assert.equal(compatRes.status, 200);
  const compat = (await compatRes.json()) as {
    overall: number;
    valuesAlignment: number;
    personalityCompatibility: { score: number; loveLanguageMatch: boolean } | null;
    actionableTips: string[];
  };
  assert.equal(compat.valuesAlignment, 100);
  assert.ok(compat.personalityCompatibility && compat.personalityCompatibility.loveLanguageMatch);
  assert.ok(compat.overall >= 80);
  assert.ok(compat.actionableTips.length > 0);

  const pulseRes = await call("alice", "GET", "/api/connection/pulse-insights");
  assert.equal(pulseRes.status, 200);
  const pulse = (await pulseRes.json()) as { activeThreads: number; avgReciprocity: number; overallMomentumScore: number };
  assert.equal(pulse.activeThreads, 1);
  assert.equal(pulse.avgReciprocity, 100);
  assert.ok(pulse.overallMomentumScore > 0);

  const slowRes = await call("alice", "PUT", "/api/connection/slow-dating", {
    enabled: true,
    maxNewConversationsPerWeek: 4,
    minDaysBetweenNewMatches: 2,
  });
  assert.equal(slowRes.status, 200);

  const summaryRes = await call("alice", "GET", "/api/connection/summary");
  assert.equal(summaryRes.status, 200);
  const summary = (await summaryRes.json()) as { quiz: { completed: boolean }; compatibilityReports: number };
  assert.equal(summary.quiz.completed, true);
  assert.equal(summary.compatibilityReports, 1);

  // 4. Mobile Ecosystem & Expansion: device security, location, analytics, sync, push prefs & moderation
  db.raw
    .prepare(
      `INSERT INTO profile_devices (uid, device_id, platform, first_seen, last_seen, app_version, os_version, is_active)
       VALUES ('alice', 'dev-alice-1', 'android', ?, ?, 'v2.35.7', '14', 1)`,
    )
    .run(now, now);
  db.raw
    .prepare(`INSERT INTO swipes (swiper_uid, target_uid, action, created_at) VALUES ('alice', 'bob', 'like', ?)`)
    .run(now);
  db.raw
    .prepare(`INSERT INTO user_2fa (uid, enabled, method, verified, created_at) VALUES ('alice', 1, 'totp', 1, ?)`)
    .run(now);

  const secGet = await call("alice", "GET", "/api/mobile/security/dev-alice-1");
  assert.equal(secGet.status, 200);
  const secJson = (await secGet.json()) as { profile: { appVersionStatus: string; osVersionStatus: string; securityScore: number } };
  assert.equal(secJson.profile.appVersionStatus, "up_to_date", "v2.35.7 must parse as up_to_date");
  assert.equal(secJson.profile.osVersionStatus, "up_to_date");
  assert.ok(secJson.profile.securityScore >= 70, "2FA + Android 14 raises security score");

  const secBob = await call("bob", "GET", "/api/mobile/security/dev-alice-1");
  assert.equal(secBob.status, 404, "another member cannot inspect Alice's device");

  const secUpd = await call("alice", "POST", "/api/mobile/security/dev-alice-1", {
    biometricsStatus: "disabled",
    notificationSettings: "banner_only",
  });
  assert.equal(secUpd.status, 200);
  const secAfter = (await (await call("alice", "GET", "/api/mobile/security/dev-alice-1")).json()) as {
    profile: { biometricsStatus: string; notificationSettings: string };
  };
  assert.equal(secAfter.profile.biometricsStatus, "disabled");
  assert.equal(secAfter.profile.notificationSettings, "banner_only");

  const locPost = await call("alice", "POST", "/api/mobile/location", {
    lastKnownLocation: { city: "Bengaluru", country: "India", accuracy: 25 },
  });
  assert.equal(locPost.status, 200);
  const locJson = (await locPost.json()) as { intelligence: { lastKnownLocation: { city: string }; frequentPlaces: Array<{ city: string }> } };
  assert.equal(locJson.intelligence.lastKnownLocation.city, "Bengaluru");
  assert.ok(locJson.intelligence.frequentPlaces.some((p) => p.city === "Bengaluru"));

  const mobAnalytics = (await (await call("alice", "GET", "/api/mobile/analytics")).json()) as {
    analytics: { featureUsage: { swiping: number; messaging: number } };
  };
  assert.equal(mobAnalytics.analytics.featureUsage.swiping, 1);
  assert.equal(mobAnalytics.analytics.featureUsage.messaging, 1);

  const acctAnalytics = (await (await call("alice", "GET", "/api/mobile/account-analytics")).json()) as {
    analytics: { overview: { totalSwipes: number }; security: { twoFactor: boolean; recoveryMethods: number } };
  };
  assert.equal(acctAnalytics.analytics.overview.totalSwipes, 1);
  assert.equal(acctAnalytics.analytics.security.twoFactor, true);
  assert.ok(acctAnalytics.analytics.security.recoveryMethods >= 1);

  const badPush = await call("alice", "POST", "/api/mobile/push/schedule", { title: "Missing body" });
  assert.equal(badPush.status, 400);
  const futureIso = new Date(Date.now() + 3600_000).toISOString();
  const okPush = await call("alice", "POST", "/api/mobile/push/schedule", {
    title: "Date Reminder",
    body: "Meet Bob at 6 PM",
    scheduledFor: futureIso,
    channel: "reminder",
    priority: "high",
  });
  assert.equal(okPush.status, 201);
  const createdPush = (await okPush.json()) as { id: string };
  const listPush = (await (await call("alice", "GET", "/api/mobile/push/schedule")).json()) as {
    scheduledNotifications: Array<{ id: string; scheduledFor: string }>;
  };
  assert.equal(listPush.scheduledNotifications[0]?.scheduledFor, futureIso);
  assert.equal((await call("alice", "DELETE", `/api/mobile/push/schedule/${createdPush.id}`)).status, 200);

  const syncSave = await call("alice", "PATCH", "/api/mobile/sync/preferences", {
    theme: "dark",
    language: "hi",
    swipeSensitivity: 75,
  });
  assert.equal(syncSave.status, 200);
  const syncGet = (await (await call("alice", "GET", "/api/mobile/sync")).json()) as {
    sync: { devices: Array<{ deviceId: string }>; unifiedPreferences: { theme: string; language: string; swipeSensitivity: number } };
  };
  assert.equal(syncGet.sync.devices[0]?.deviceId, "dev-alice-1");
  assert.equal(syncGet.sync.unifiedPreferences.theme, "dark");
  assert.equal(syncGet.sync.unifiedPreferences.language, "hi");
  assert.equal(syncGet.sync.unifiedPreferences.swipeSensitivity, 75);

  const devList = (await (await call("alice", "GET", "/api/mobile/devices")).json()) as {
    devices: Array<{ id: string; deviceId: string; appVersion: string; registeredAt: string }>;
  };
  assert.equal(devList.devices[0]?.deviceId, "dev-alice-1");
  assert.equal(devList.devices[0]?.appVersion, "v2.35.7");
  assert.ok(Boolean(devList.devices[0]?.registeredAt));

  const pushPrefsPatch = await call("alice", "PATCH", "/api/mobile/push-prefs", {
    enabled: true,
    channels: { matches: true, messages: false, events: true, gifts: false, anniversary: true },
  });
  assert.equal(pushPrefsPatch.status, 200);
  const pushPrefsGet = (await (await call("alice", "GET", "/api/mobile/push-prefs")).json()) as {
    enabled: boolean;
    channels: { matches: boolean; messages: boolean; gifts: boolean };
  };
  assert.equal(pushPrefsGet.enabled, true);
  assert.equal(pushPrefsGet.channels.matches, true);
  assert.equal(pushPrefsGet.channels.messages, false);
  assert.equal(pushPrefsGet.channels.gifts, false);

  const modRes = await call("alice", "POST", "/api/safety/moderate", {
    content: "Send money now for guaranteed returns!",
    contentType: "message",
  });
  assert.equal(modRes.status, 200);
  const modJson = (await modRes.json()) as { flagged: boolean; results: Array<{ category: string; flagged: boolean }> };
  assert.equal(modJson.flagged, true);
  assert.ok(modJson.results.some((r) => r.category === "scam" && r.flagged));

  const ecoMember = await call("alice", "GET", "/api/ecosystem/member");
  assert.equal(ecoMember.status, 200);
  const ecoEarnings = await call("alice", "GET", "/api/ecosystem/earnings");
  assert.equal(ecoEarnings.status, 200);

  console.log("test-ecosystem-v3: ALL ASSERTIONS PASSED");
} finally {
  closeDB?.();
  if (previousDbPath === undefined) delete process.env.DB_PATH;
  else process.env.DB_PATH = previousDbPath;
  if (previousMigrationsDir === undefined) delete process.env.MIGRATIONS_DIR;
  else process.env.MIGRATIONS_DIR = previousMigrationsDir;
  rmSync(tempDir, { recursive: true, force: true });
}
