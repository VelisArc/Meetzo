import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import type { AppVariables } from "../src/server/env.js";

const tempDir = mkdtempSync(join(tmpdir(), "meetzo-ecosystem-bugfixes-"));
process.env.DB_PATH = join(tempDir, "test.sqlite");

let closeDbFn: (() => void) | null = null;
try {
  const { closeDB, getDB } = await import("../src/server/env.js");
  closeDbFn = closeDB;
  const { runMigrations } = await import("../src/migrate.js");
  const { registerSocialFeedRoutes } = await import("../src/server/socialFeed.js");
  const { registerGroupChatRoutes } = await import("../src/server/groupChats.js");
  const { registerVideoCallingRoutes } = await import("../src/server/videoCalling.js");
  const { registerAliasRoutes, checkUsernameAvailability, generateConversationStarters } = await import("../src/server/aliasGenerator.js");
  const { registerSocialFeaturesRoutes } = await import("../src/server/socialFeatures.js");
  const { registerInsightsRoutes } = await import("../src/server/insightsEngine.js");
  runMigrations(process.env.DB_PATH);

  const app = new Hono<{ Variables: AppVariables }>();
  app.use("/api/*", async (c, next) => {
    const uid = c.req.header("x-test-uid");
    if (uid) c.set("user", { uid });
    await next();
  });
  registerSocialFeedRoutes(app);
  registerGroupChatRoutes(app);
  registerVideoCallingRoutes(app);
  registerAliasRoutes(app);
  registerSocialFeaturesRoutes(app);
  registerInsightsRoutes(app);

  const request = async (uid: string | null, path: string, method = "GET", body?: unknown) => {
    const headers: Record<string, string> = {};
    if (uid) headers["x-test-uid"] = uid;
    if (body !== undefined) headers["content-type"] = "application/json";
    const response = await app.request(path, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    let parsed: any = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
    return { status: response.status, body: parsed };
  };

  const db = getDB().raw;
  const alice = "11111111-1111-4111-8111-111111111111";
  const bob = "22222222-2222-4222-8222-222222222222";
  const carol = "33333333-3333-4333-8333-333333333333";
  const now = new Date().toISOString();
  const future = new Date(Date.now() + 24 * 60 * 60_000).toISOString();

  db.prepare(`
    INSERT INTO profiles (uid, full_name, email, age, gender, location, age_min, age_max, bio, interests, photos, moderation_status, incognito)
    VALUES
      (?, 'Alice Rivera', 'alice@meetzo.online', 28, 'woman', 'Mumbai', 22, 35, 'Coffee lover', '["coffee","music"]', '["https://cdn.meetzo.online/alice.jpg"]', 'clear', 0),
      (?, 'Bob Shah', 'bob@alice.com', 31, 'man', 'Delhi', 20, 40, 'Hiker', '["hiking","travel"]', '["https://cdn.meetzo.online/bob.jpg"]', 'clear', 0),
      (?, 'Carol Lee', 'carol@meetzo.online', 26, 'woman', 'Pune', 21, 32, 'Reader', '["books"]', '["https://cdn.meetzo.online/carol.jpg"]', 'clear', 0)
  `).run(alice, bob, carol);

  // Match Alice <-> Bob (not Carol)
  const matchId = "match-alice-bob";
  db.prepare("INSERT INTO matches (id, users, created_at) VALUES (?, ?, ?)").run(matchId, JSON.stringify([alice, bob]), now);
  db.prepare("INSERT INTO match_participants (match_id, uid) VALUES (?, ?), (?, ?)").run(matchId, alice, matchId, bob);

  // 1. Social feed: posts list, author resolution, matches visibility, circle/close_friends protection, preferences upsert, FTS5 snippet & quoting
  const circleId = "44444444-4444-4444-8444-444444444444";
  db.prepare(`
    INSERT INTO circles (id, slug, name, description, topic, tags, owner_uid, visibility, status, member_limit, created_at, updated_at)
    VALUES (?, 'test-circle', 'Test Circle', 'desc', 'coffee', '[]', ?, 'private', 'active', 10, ?, ?)
  `).run(circleId, alice, now, now);
  db.prepare(`
    INSERT INTO circle_members (circle_id, uid, role, status, joined_at, updated_at)
    VALUES (?, ?, 'owner', 'active', ?, ?)
  `).run(circleId, alice, now, now);

  const pubPost = await request(alice, "/api/feed/posts", "POST", { content: "Hello sunny morning #coffee", visibility: "public" });
  assert.equal(pubPost.status, 201);
  const pubPostId = String(pubPost.body.id);

  const matchPost = await request(alice, "/api/feed/posts", "POST", { content: "Secret for matches only", visibility: "matches" });
  assert.equal(matchPost.status, 201);
  const matchPostId = String(matchPost.body.id);

  const circlePost = await request(alice, "/api/feed/posts", "POST", { content: "Circle only note", visibility: "circle", circleId });
  assert.equal(circlePost.status, 201);
  const circlePostId = String(circlePost.body.id);

  const bobFeed = await request(bob, "/api/feed/posts?filter=for_you");
  assert.equal(bobFeed.status, 200, "feed posts query must not crash on matches visibility");
  const bobPostIds = bobFeed.body.posts.map((p: { id: string }) => p.id);
  assert.ok(bobPostIds.includes(pubPostId), "Bob sees public post");
  assert.ok(bobPostIds.includes(matchPostId), "Bob sees matched post");
  assert.ok(!bobPostIds.includes(circlePostId), "Bob must not see private circle post");
  const bobSeenPub = bobFeed.body.posts.find((p: { id: string }) => p.id === pubPostId);
  assert.equal(bobSeenPub.author?.fullName, "Alice Rivera", "feed posts include resolved author");

  // Carol (not matched, not in circle) cannot view/comment/react/share/bookmark restricted posts
  assert.equal((await request(carol, `/api/feed/posts/${circlePostId}`)).status, 404);
  assert.equal((await request(carol, `/api/feed/posts/${circlePostId}/comments`)).status, 404);
  assert.equal((await request(carol, `/api/feed/posts/${circlePostId}/comments`, "POST", { content: "hi" })).status, 404);
  assert.equal((await request(carol, `/api/feed/posts/${circlePostId}/react`, "POST", { emoji: "❤️" })).status, 404);
  assert.equal((await request(carol, `/api/feed/posts/${circlePostId}/share`, "POST", { shareType: "repost" })).status, 404);
  assert.equal((await request(carol, `/api/feed/posts/${circlePostId}/bookmark`, "POST", {})).status, 404);
  assert.equal((await request(carol, `/api/feed/posts/99999999-9999-4999-8999-999999999999/comments`, "POST", { content: "missing" })).status, 404);

  // Feed preferences upsert & validation
  assert.equal((await request(alice, "/api/feed/preferences", "PATCH", { sortOrder: "bogus" })).status, 400);
  const pref1 = await request(alice, "/api/feed/preferences", "PATCH", { sortOrder: "chronological", showSponsored: false });
  assert.equal(pref1.status, 200);
  const pref2 = await request(alice, "/api/feed/preferences", "PATCH", { reducedMotion: true });
  assert.equal(pref2.status, 200);
  const prefGet = await request(alice, "/api/feed/preferences");
  assert.equal(prefGet.status, 200);
  assert.equal(prefGet.body.sort_order, "chronological");
  assert.equal(prefGet.body.show_sponsored, 0);
  assert.equal(prefGet.body.reduced_motion, 1);

  // Feed FTS5 search: proper snippet column + punctuation quoting + resolved author
  const feedSearch = await request(bob, "/api/feed/search?q=sunny&type=posts");
  assert.equal(feedSearch.status, 200);
  assert.equal(feedSearch.body.results.length, 1);
  assert.ok(String(feedSearch.body.results[0].snippet).includes("<mark>sunny</mark>"), `expected highlighted snippet, got ${feedSearch.body.results[0].snippet}`);
  assert.equal(feedSearch.body.results[0].author?.fullName, "Alice Rivera");
  assert.equal((await request(bob, "/api/feed/search?q=" + encodeURIComponent('"sunny" (test) -oops') + "&type=posts")).status, 200, "FTS5 punctuation must not 500");

  // Stories tray with matches visibility and author info
  db.prepare(`
    INSERT INTO stories (id, uid, author_uid, media_url, media_type, visibility, status, created_at, expires_at)
    VALUES ('story-1', ?, ?, 'https://cdn.meetzo.online/s1.jpg', 'image', 'matches', 'active', ?, ?)
  `).run(alice, alice, now, future);
  const bobTray = await request(bob, "/api/stories/tray");
  assert.equal(bobTray.status, 200, "stories tray must not crash on matches visibility");
  assert.equal(bobTray.body.tray.length, 1);
  assert.equal(bobTray.body.tray[0].author.fullName, "Alice Rivera");
  assert.equal((await request(carol, "/api/stories/tray")).body.tray.length, 0);

  // 2. Group chat FTS5 search snippet
  const gc = await request(alice, "/api/group-chats", "POST", { name: "Weekend Club", visibility: "public" });
  assert.equal(gc.status, 201);
  const gcId = String(gc.body.groupChat?.id || gc.body.id);
  const sent = await request(alice, `/api/group-chats/${gcId}/messages`, "POST", { content: "Meet at the botanical garden tomorrow" });
  assert.equal(sent.status, 201);
  const gcSearch = await request(alice, `/api/group-chats/${gcId}/search?q=botanical`);
  assert.equal(gcSearch.status, 200);
  assert.equal(gcSearch.body.results.length, 1);
  assert.ok(String(gcSearch.body.results[0].snippet).includes("<mark>botanical</mark>"), `expected highlighted group snippet, got ${gcSearch.body.results[0].snippet}`);

  // 3. videoCalling: validation, group history, leave only ends when last exits, signal payload cap, exact recording consent
  const callRes = await request(alice, "/api/calls/start", "POST", { type: "group_video", participantUids: [bob, carol, alice] });
  assert.equal(callRes.status, 201);
  const callId = String(callRes.body.call.id);
  assert.equal(callRes.body.call.participantUids.length, 3, "duplicate self UID removed");

  assert.equal((await request(alice, `/api/calls/${callId}/status`, "PATCH", { status: "nonsense" })).status, 400);
  const activePatch = await request(alice, `/api/calls/${callId}/status`, "PATCH", { status: "active" });
  assert.equal(activePatch.status, 200);
  assert.equal(activePatch.body.ended_at, null, "active status must not stamp ended_at");

  assert.equal((await request(bob, `/api/calls/${callId}/join`, "POST", {})).status, 200);
  const carolHistory = await request(carol, "/api/calls/history");
  assert.equal(carolHistory.status, 200);
  assert.ok(carolHistory.body.some((c: { id: string }) => c.id === callId), "group participant sees call in history");

  const leaveBob = await request(bob, `/api/calls/${callId}/leave`, "POST", {});
  assert.equal(leaveBob.status, 200);
  assert.equal(leaveBob.body.remainingParticipants, 1);
  assert.equal((await request(alice, `/api/calls/${callId}`)).body.call.status, "active", "call stays active while Alice remains");
  const leaveAlice = await request(alice, `/api/calls/${callId}/leave`, "POST", {});
  assert.equal(leaveAlice.body.remainingParticipants, 0);
  assert.equal((await request(alice, `/api/calls/${callId}`)).body.call.status, "ended", "call ends when last participant leaves");

  const oversized = await request(alice, `/api/calls/${callId}/signal`, "POST", {
    toUid: bob,
    signalType: "offer",
    payload: { sdp: "x".repeat(70 * 1024) },
  });
  assert.equal(oversized.status, 413, "oversized call signal rejected");

  const recStart = await request(alice, `/api/calls/${callId}/recording/start`, "POST", {});
  assert.equal(recStart.status, 201);
  const recId = String(recStart.body.id);
  const badConsent = await request(carol, `/api/recordings/${recId}/consent`, "POST", {});
  assert.equal(badConsent.status, 200, "Carol is a call participant so can consent");
  db.prepare("UPDATE video_call_recordings SET participant_uids_json = ? WHERE id = ?").run(JSON.stringify([alice, bob]), recId);
  assert.equal((await request(carol, `/api/recordings/${recId}/consent`, "POST", {})).status, 404, "non-participant cannot consent");
  assert.equal((await request(alice, `/api/calls/${callId}/recording/stop`, "POST", {})).status, 200);
  assert.equal((await request(alice, `/api/calls/${callId}/recording/stop`, "POST", {})).status, 404, "already stopped recording returns 404");

  // 4. aliasGenerator: local-part email match, LIKE wildcard escape, conversation starter IDOR
  assert.equal((await checkUsernameAvailability("alice")).available, false, "alice@meetzo.online matches local part");
  assert.equal((await checkUsernameAvailability("alice.com")).available, true, "domain part must not collide");
  assert.equal((await checkUsernameAvailability("%%%")).available, true, "SQL LIKE wildcards are escaped");
  assert.deepEqual(await generateConversationStarters(carol, matchId, 3), [], "non-member cannot generate starters for another pair's match");
  assert.ok((await generateConversationStarters(alice, matchId, 3)).length >= 1, "member receives starters");

  // 5. insightsEngine: uses canonical 'like'/'super_like' and target.age
  db.prepare("INSERT INTO swipes (swiper_uid, target_uid, action, created_at) VALUES (?, ?, 'like', ?), (?, ?, 'super_like', ?)")
    .run(alice, bob, now, alice, carol, now);
  const insightsRes = await request(alice, "/api/insights");
  assert.equal(insightsRes.status, 200);
  assert.equal(insightsRes.body.preferences.preferredAgeRange.min, 26, "uses liked profiles' actual min age");
  assert.equal(insightsRes.body.preferences.preferredAgeRange.max, 31, "uses liked profiles' actual max age");

  // 6. SQLite datetime(col) comparison handles ISO 'T' strings accurately
  const earlierTodayIso = new Date(Date.now() - 2 * 60 * 60_000).toISOString();
  const cmpRow = db.prepare("SELECT (datetime(?) >= datetime('now', '-5 minutes')) AS fixed_recent").get(earlierTodayIso) as { fixed_recent: number };
  assert.equal(cmpRow.fixed_recent, 0, "2h-ago ISO timestamp must not match 5-minute window");

  console.log("ecosystem-bugfixes ok: socialFeed, FTS5 snippets, visibility, videoCalling, aliasGenerator, insights, datetime");
} finally {
  try { closeDbFn?.(); } catch { /* ignore */ }
  try { rmSync(tempDir, { recursive: true, force: true }); } catch { /* ignore Windows temp handle */ }
}
