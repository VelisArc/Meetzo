/**
 * Database-backed regression coverage for the content moderation engine.
 *
 * The routes existed but pointed at low-level functions with the wrong
 * signatures, and enforcement wrote columns that no table had. These checks
 * pin the reviewer contract:
 *   1. analysis creates a real case and only its owner, reporter or a
 *      moderator can read it;
 *   2. the review queue is moderator-only and a review enforces the action;
 *   3. rule editing is admin-only, while moderators can read rules;
 *   4. an owner can appeal their own case and nobody else's.
 */
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";

const tempDir = mkdtempSync(join(tmpdir(), "meetzo-moderation-"));
process.env.DB_PATH = join(tempDir, "test.sqlite");
process.env.MIGRATIONS_DIR = join(import.meta.dirname, "..", "migrations");
process.env.ADMIN_UIDS = "owner-user";
mkdirSync(tempDir, { recursive: true });

const { closeDB, getDB } = await import("../src/server/env.js");
const { runMigrations } = await import("../src/migrate.js");
const {
  initializeModerationPolicies,
  createModerationCase,
  handleModerationAnalyze,
  handleModerationResult,
  handleModerationQueue,
  handleModerationReview,
  handleModerationAppeal,
  handleGetModerationRules,
  handleUpdateModerationRule,
  handleModerationStats,
  handleResolveModerationAppeal,
  handleListAuthorityReports,
} = await import("../src/server/contentModeration.js");

runMigrations(process.env.DB_PATH);
const db = getDB();
const now = new Date().toISOString();

db.raw.prepare(`INSERT INTO profiles (uid, email, full_name, created_at, updated_at)
  VALUES ('target', 'target@example.com', 'Target', ?, ?),
         ('reporter', 'reporter@example.com', 'Reporter', ?, ?),
         ('stranger', 'stranger@example.com', 'Stranger', ?, ?),
         ('mod', 'mod@example.com', 'Moderator', ?, ?),
         ('admin-user', 'admin@example.com', 'Admin', ?, ?),
         ('owner-user', 'owner@example.com', 'Owner', ?, ?)`)
  .run(now, now, now, now, now, now, now, now, now, now, now, now);
db.raw.prepare(`INSERT INTO admin_roles (uid, role, email, granted_by, granted_at, updated_at)
  VALUES ('mod', 'manager', 'mod@example.com', 'owner-user', ?, ?),
         ('admin-user', 'admin', 'admin@example.com', 'owner-user', ?, ?)`)
  .run(now, now, now, now);

await initializeModerationPolicies();

const base = new Hono();
base.use("*", async (c, next) => {
  const header = c.req.header("x-test-uid");
  if (header) (c as unknown as { set: (k: "user", v: { uid: string }) => void }).set("user", { uid: header });
  await next();
});
base.post("/api/moderation/analyze", handleModerationAnalyze);
base.get("/api/moderation/result/:id", handleModerationResult);
base.get("/api/moderation/queue", handleModerationQueue);
base.post("/api/moderation/queue/review", handleModerationReview);
base.post("/api/moderation/appeal", handleModerationAppeal);
base.post("/api/moderation/appeal/:caseId/resolve", handleResolveModerationAppeal);
base.get("/api/moderation/stats", handleModerationStats);
base.get("/api/moderation/authority-reports", handleListAuthorityReports);
base.get("/api/moderation/rules", handleGetModerationRules);
base.patch("/api/moderation/rules", handleUpdateModerationRule);

async function call(uid: string, method: string, path: string, body?: unknown) {
  return base.request(path, {
    method,
    headers: { ...(uid ? { "x-test-uid": uid } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
}

const row = (sql: string, ...params: unknown[]) => db.raw.prepare(sql).get(...params) as Record<string, unknown> | undefined;

let failures = 0;
const check = (name: string, fn: () => Promise<void>) =>
  fn().then(
    () => console.log(`ok — ${name}`),
    (error) => { failures++; console.error(`FAIL — ${name}: ${error instanceof Error ? error.message : error}`); },
  );

let caseId = "";

await check("analysis detects a policy violation and opens a case", async () => {
  const response = await call("target", "POST", "/api/moderation/analyze", {
    content: "i will kill you tonight",
    contentType: "message",
    context: "message",
    createCase: true,
  });
  assert.equal(response.status, 200);
  const payload = await response.json() as { violations: Array<{ category: string; confidence: number }>; case: { id: string; status: string } };
  assert.ok(payload.violations.length >= 1, "a violation is reported");
  assert.equal(payload.violations[0].category, "violence");
  assert.ok(payload.case?.id, "a case is created when requested");
  caseId = payload.case.id;
});

await check("case detail is visible to the owner and moderators only", async () => {
  const ownerView = await call("target", "GET", `/api/moderation/result/${caseId}`);
  assert.equal(ownerView.status, 200);
  const ownerPayload = await ownerView.json() as { case: { id: string }; actions: unknown[] };
  assert.equal(ownerPayload.case.id, caseId);
  assert.ok(Array.isArray(ownerPayload.actions));

  const strangerView = await call("stranger", "GET", `/api/moderation/result/${caseId}`);
  assert.equal(strangerView.status, 403);

  const modView = await call("mod", "GET", `/api/moderation/result/${caseId}`);
  assert.equal(modView.status, 200);
});

await check("the review queue is moderator-only", async () => {
  const stranger = await call("stranger", "GET", "/api/moderation/queue");
  assert.equal(stranger.status, 403);
  const mod = await call("mod", "GET", "/api/moderation/queue");
  assert.equal(mod.status, 200);
  const payload = await mod.json() as { queue: unknown[] };
  assert.ok(Array.isArray(payload.queue));
});

await check("rules are readable by moderators and editable by admins only", async () => {
  const modRead = await call("mod", "GET", "/api/moderation/rules");
  assert.equal(modRead.status, 200);
  const rules = (await modRead.json() as { policies: Array<{ id: string; threshold: number; category: string }> }).policies;
  assert.ok(rules.length >= 5);
  const violence = rules.find((rule) => rule.category === "violence")!;

  const modWrite = await call("mod", "PATCH", "/api/moderation/rules", { id: violence.id, threshold: 50 });
  assert.equal(modWrite.status, 403);

  const adminWrite = await call("admin-user", "PATCH", "/api/moderation/rules", { id: violence.id, threshold: 88 });
  assert.equal(adminWrite.status, 200);
  assert.equal(Number(row("SELECT threshold FROM cm_policies WHERE id = ?", violence.id)?.threshold), 88);
});

await check("a review enforces the action against the account", async () => {
  const selfHarm = row("SELECT id FROM cm_policies WHERE category = 'self_harm'")!;
  const pending = await createModerationCase(
    "content-1", "message", "target", "reporter", String(selfHarm.id), 92, ["suicide"], { contentPreview: "..." },
  );
  assert.equal(pending.status, "pending");

  const review = await call("mod", "POST", "/api/moderation/queue/review", {
    caseId: pending.id,
    action: "suspend",
    reasoning: "Repeated threats after review",
    duration: 3_600_000,
  });
  assert.equal(review.status, 200);
  assert.equal(row("SELECT moderation_status FROM profiles WHERE uid = 'target'")?.moderation_status, "suspended");
  assert.ok(row("SELECT id FROM cm_actions WHERE case_id = ?", pending.id), "the action is audited");
  assert.ok(row("SELECT id FROM notifications WHERE uid = 'target' AND entity_id IS NOT NULL").id, "the member is notified");
});

await check("a reviewer can dismiss a case without an action", async () => {
  const spam = row("SELECT id FROM cm_policies WHERE category = 'spam'")!;
  const pending = await createModerationCase(
    "content-2", "message", "target", "reporter", String(spam.id), 71, ["buy now"], { contentPreview: "..." },
  );
  const dismiss = await call("mod", "POST", "/api/moderation/queue/review", { caseId: pending.id, decision: "dismiss" });
  assert.equal(dismiss.status, 200);
  assert.equal(row("SELECT status FROM cm_cases WHERE id = ?", pending.id)?.status, "dismissed");
});

await check("an owner can appeal their case and a stranger cannot", async () => {
  const stranger = await call("stranger", "POST", "/api/moderation/appeal", { caseId, reason: "not mine" });
  assert.equal(stranger.status, 404);

  const owner = await call("target", "POST", "/api/moderation/appeal", { caseId, reason: "It was a quoted movie line." });
  assert.equal(owner.status, 200);
  assert.equal(row("SELECT status FROM cm_cases WHERE id = ?", caseId)?.status, "appealed");
});

await check("transparency stats and appeal resolution are privileged", async () => {
  const stranger = await call("stranger", "GET", "/api/moderation/stats");
  assert.equal(stranger.status, 403);
  const stats = await call("mod", "GET", "/api/moderation/stats");
  assert.equal(stats.status, 200);
  const payload = await stats.json() as { cases: { byStatus: Record<string, number> }; appeals: { pending: number; total: number }; policiesActive: number };
  assert.ok(payload.policiesActive >= 5);
  assert.equal(payload.appeals.pending, 1, "the open appeal is counted");
  assert.ok(payload.cases.byStatus.appealed >= 1);

  const modResolve = await call("mod", "POST", `/api/moderation/appeal/${caseId}/resolve`, { decision: "overturned" });
  assert.equal(modResolve.status, 403);

  const adminResolve = await call("admin-user", "POST", `/api/moderation/appeal/${caseId}/resolve`, {
    decision: "overturned",
    reasoning: "Quoted movie line, no threat.",
  });
  assert.equal(adminResolve.status, 200);
  assert.equal(row("SELECT status FROM cm_cases WHERE id = ?", caseId)?.status, "dismissed");

  const reportsStranger = await call("stranger", "GET", "/api/moderation/authority-reports");
  assert.equal(reportsStranger.status, 403);
  const reportsAdmin = await call("admin-user", "GET", "/api/moderation/authority-reports");
  assert.equal(reportsAdmin.status, 200);
  const reportsPayload = await reportsAdmin.json() as { reports: unknown[] };
  assert.ok(Array.isArray(reportsPayload.reports));
});

await check("unauthenticated requests are refused", async () => {
  assert.equal((await call("", "GET", "/api/moderation/queue")).status, 401);
  assert.equal((await call("", "POST", "/api/moderation/analyze", { content: "x" })).status, 401);
});

closeDB();
if (failures) {
  console.error(`\n${failures} moderation check(s) failed`);
  process.exit(1);
}
console.log("\nAll moderation checks passed");
process.exit(0);
