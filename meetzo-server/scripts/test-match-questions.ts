/**
 * Regression coverage for question-based matching.
 *
 * The rules that matter and are easy to break:
 *   1. the bank is server-owned and non-trivial;
 *   2. answers only accept option ids that belong to the question;
 *   3. compatibility is two-way: each side's acceptable answers are respected;
 *   4. a mandatory mismatch outweighs a casual agreement;
 *   5. cached scores are reused, and a changed answer invalidates them;
 *   6. public answers are only visible to a matched member.
 *
 * It runs the real routes through `registerMatchQuestionRoutes` against a
 * migrated throwaway database, so a missing registration fails the suite.
 */
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, mkdirSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import type { AppVariables } from '../src/server/env.js';

const tempDir = mkdtempSync(join(tmpdir(), "meetzo-questions-"));
const previousDbPath = process.env.DB_PATH;
const previousMigrationsDir = process.env.MIGRATIONS_DIR;
process.env.DB_PATH = join(tempDir, "test.sqlite");
mkdirSync(tempDir, { recursive: true });

// Question matching only depends on the schema through 0091 (profiles, matches,
// 0048) plus its own indexes. Other migration lines are being written in
// parallel in this workspace, so the suite pins the set it actually needs
// instead of failing because an unrelated, newer migration is mid-edit.
const sourceMigrations = join(import.meta.dirname, "..", "migrations");
const migrationsDir = join(tempDir, "migrations");
mkdirSync(migrationsDir, { recursive: true });
for (const file of readdirSync(sourceMigrations)) {
  if (!file.endsWith(".sql")) continue;
  const number = Number.parseInt(file.slice(0, 4), 10);
  if (number <= 91 || file.startsWith("0099_match_question")) {
    copyFileSync(join(sourceMigrations, file), join(migrationsDir, file));
  }
}
process.env.MIGRATIONS_DIR = migrationsDir;

const { closeDB, getDB } = await import("../src/server/env.js");
const { runMigrations } = await import("../src/migrate.js");
const { registerMatchQuestionRoutes } = await import("../src/server/matchQuestions.js");
const { registerMatchPreferenceRoutes } = await import("../src/server/matchPreferences.js");

runMigrations(process.env.DB_PATH);
const db = getDB();

const now = new Date().toISOString();
db.raw.prepare(`INSERT INTO profiles (uid, email, full_name, created_at, updated_at)
  VALUES ('alice', 'alice@example.com', 'Alice', ?, ?),
         ('bob', 'bob@example.com', 'Bob', ?, ?),
         ('carol', 'carol@example.com', 'Carol', ?, ?)`)
  .run(now, now, now, now, now, now);
db.raw.prepare(`INSERT INTO matches (id, users, created_at) VALUES ('match-ab', '["alice","bob"]', ?)`).run(now);
db.raw.prepare(`INSERT INTO match_participants (match_id, uid) VALUES ('match-ab', 'alice'), ('match-ab', 'bob')`).run();

const app = new Hono<{ Variables: AppVariables }>();
app.use("*", async (c, next) => {
  const uid = c.req.header("x-test-uid");
  if (uid) (c as unknown as { set: (k: "user", v: { uid: string }) => void }).set("user", { uid });
  await next();
});
registerMatchQuestionRoutes(app);
registerMatchPreferenceRoutes(app);

async function call(uid: string, method: "GET" | "PUT" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown) {
  return app.request(path, {
    method,
    headers: { ...(uid ? { "x-test-uid": uid } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}

let failures = 0;
const check = (name: string, fn: () => Promise<void>) =>
  fn().then(
    () => console.log(`ok - ${name}`),
    (error) => { failures++; console.error(`FAIL - ${name}: ${error instanceof Error ? error.message : error}`); },
  );

const bank = async () => {
  const response = await call("alice", "GET", "/api/questions");
  assert.equal(response.status, 200);
  return await response.json() as { questions: Array<{ id: string; options: Array<{ id: string; text: string }>; suggestedAcceptableAnswerIds: string[] }>; bankSize: number };
};

await check("the server publishes a non-trivial question bank", async () => {
  const payload = await bank();
  assert.ok(payload.bankSize >= 20, `expected at least 20 questions, got ${payload.bankSize}`);
  assert.ok(payload.questions.every((question) => question.options.length >= 2));
});

await check("answers reject option ids from another question", async () => {
  const payload = await bank();
  const question = payload.questions[0];
  const other = payload.questions[1];
  const response = await call("alice", "PUT", "/api/questions/answers", {
    answers: [{ questionId: question.id, answerIds: [other.options[0].id], importance: "somewhat" }],
  });
  assert.equal(response.status, 400);
});

await check("a two-way score respects each side's acceptable answers", async () => {
  const payload = await bank();
  const question = payload.questions.find((item) => item.id === "mq_values_core")!;
  const trust = question.options[0].id;
  const laughter = question.options[1].id;

  assert.equal((await call("alice", "PUT", "/api/questions/answers", {
    answers: [{ questionId: question.id, answerIds: [trust], acceptableAnswerIds: [trust], importance: "mandatory", acceptableImportance: "mandatory" }],
  })).status, 200);
  assert.equal((await call("bob", "PUT", "/api/questions/answers", {
    answers: [{ questionId: question.id, answerIds: [laughter], acceptableAnswerIds: [laughter], importance: "mandatory", acceptableImportance: "mandatory" }],
  })).status, 200);

  const first = await call("alice", "GET", `/api/questions/compatibility/bob?refresh=1`);
  assert.equal(first.status, 200);
  const firstPayload = await first.json() as { matchPercentage: number; enemyPercentage: number; compared: number; cached: boolean };
  assert.equal(firstPayload.compared, 1);
  assert.equal(firstPayload.matchPercentage, 0);
  assert.equal(firstPayload.enemyPercentage, 100);
  assert.equal(firstPayload.cached, false);

  // Bob now accepts Alice's answer. Alice still does not accept Bob's, so the
  // two-way score is exactly half rather than the one-way 100%.
  assert.equal((await call("bob", "PUT", "/api/questions/answers", {
    answers: [{ questionId: question.id, answerIds: [laughter], acceptableAnswerIds: [trust, laughter], importance: "mandatory", acceptableImportance: "mandatory" }],
  })).status, 200);
  const second = await call("alice", "GET", `/api/questions/compatibility/bob?refresh=1`);
  const secondPayload = await second.json() as { matchPercentage: number };
  assert.equal(secondPayload.matchPercentage, 50);
});

await check("preferences validate and filter the question match list", async () => {
  const defaults = await call("alice", "GET", "/api/matching/preferences");
  assert.equal(defaults.status, 200);
  const defaultsPayload = await defaults.json() as { preferences: { minQuestionMatchPercentage: number; maxEnemyPercentage: number } };
  assert.equal(defaultsPayload.preferences.minQuestionMatchPercentage, 0);
  assert.equal(defaultsPayload.preferences.maxEnemyPercentage, 100);

  assert.equal((await call("alice", "PUT", "/api/matching/preferences", {
    preferences: { minQuestionMatchPercentage: 60, maxEnemyPercentage: 100 },
  })).status, 200);
  const strict = await call("alice", "GET", "/api/questions/matches");
  const strictPayload = await strict.json() as { matches: Array<{ uid: string }> };
  assert.ok(!strictPayload.matches.some((match) => match.uid === "bob"), "a 50% pair is below a 60% floor");

  assert.equal((await call("alice", "PUT", "/api/matching/preferences", {
    preferences: { minQuestionMatchPercentage: 40 },
  })).status, 200);
  const relaxed = await call("alice", "GET", "/api/questions/matches");
  const relaxedPayload = await relaxed.json() as { matches: Array<{ uid: string; matchPercentage: number }> };
  assert.ok(relaxedPayload.matches.some((match) => match.uid === "bob" && match.matchPercentage === 50));

  const feed = await call("alice", "GET", "/api/matching/discovery-feed");
  assert.equal(feed.status, 200);
  const feedPayload = await feed.json() as { preferences: { weights: Record<string, number> } };
  const sum = Object.values(feedPayload.preferences.weights).reduce((total, value) => total + value, 0);
  assert.ok(Math.abs(sum - 1) < 0.011, "default feed weights add up to one");

  const badFeed = await call("alice", "PUT", "/api/matching/discovery-feed", { weights: { mutualIntent: 1 } });
  assert.equal(badFeed.status, 400, "weights that no longer sum to one are rejected");

  const goodFeed = await call("alice", "PUT", "/api/matching/discovery-feed", {
    weights: { mutualIntent: 0.4, compatibility: 0.2, recency: 0.15, distance: 0.1, popularity: 0.05, boost: 0.1 },
    ageRangeMin: 25,
    ageRangeMax: 40,
    genders: ["woman", "non_binary"],
  });
  assert.equal(goodFeed.status, 200);
  const savedFeed = await goodFeed.json() as { preferences: { ageRangeMin: number; genders: string[] } };
  assert.equal(savedFeed.preferences.ageRangeMin, 25);
  assert.deepEqual(savedFeed.preferences.genders, ["woman", "non_binary"]);
});

await check("cached scores are reused and a changed answer invalidates them", async () => {
  const cached = await call("alice", "GET", "/api/questions/compatibility/bob");
  const cachedPayload = await cached.json() as { cached: boolean; matchPercentage: number };
  assert.equal(cachedPayload.cached, true);
  assert.equal(cachedPayload.matchPercentage, 50);

  assert.equal((await call("alice", "DELETE", "/api/questions/answers/mq_values_core")).status, 200);
  const after = await call("alice", "GET", "/api/questions/compatibility/bob");
  const afterPayload = await after.json() as { compared: number; cached: boolean };
  assert.equal(afterPayload.cached, false);
  assert.equal(afterPayload.compared, 0, "deleting an answer removes the pair from the compared set");
});

await check("public answers are only readable by a matched member", async () => {
  const payload = await bank();
  const question = payload.questions.find((item) => item.id === "mq_fun_vacation")!;
  await call("bob", "PUT", "/api/questions/answers", {
    answers: [{ questionId: question.id, answerIds: [question.options[0].id], importance: "somewhat", isPublic: true }],
  });

  const stranger = await call("carol", "GET", "/api/questions/public/bob");
  assert.equal(stranger.status, 403);

  const matched = await call("alice", "GET", "/api/questions/public/bob");
  assert.equal(matched.status, 200);
  const matchedPayload = await matched.json() as { answers: Array<{ questionId: string; answerTexts: string[] }> };
  const entry = matchedPayload.answers.find((item) => item.questionId === question.id);
  assert.ok(entry, "the public answer is visible to the match");
  assert.deepEqual(entry!.answerTexts, [question.options[0].text ?? entry!.answerTexts[0]]);
});

await check("summary reports per-category coverage", async () => {
  const response = await call("bob", "GET", "/api/questions/summary");
  assert.equal(response.status, 200);
  const payload = await response.json() as { total: number; answered: number; categories: Array<{ category: string; total: number; answered: number }> };
  assert.ok(payload.total >= 20);
  assert.ok(payload.answered >= 1);
  assert.ok(payload.categories.some((row) => row.category === "fun" && row.answered >= 1));
});

closeDB();
if (previousDbPath === undefined) delete process.env.DB_PATH; else process.env.DB_PATH = previousDbPath;
if (previousMigrationsDir === undefined) delete process.env.MIGRATIONS_DIR; else process.env.MIGRATIONS_DIR = previousMigrationsDir;

if (failures > 0) {
  console.error(`\n${failures} question-matching case(s) failed`);
  process.exit(1);
}
console.log("\nall question-matching cases passed");

