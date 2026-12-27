import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import type { AppVariables } from "../src/server/env.js";

const dir = mkdtempSync(join(tmpdir(), "meetzo-member-360-"));
process.env.DB_PATH = join(dir, "test.sqlite");
process.env.ADMIN_UIDS = "owner";
const { getDB, closeDB } = await import("../src/server/env.js");
try {
  const { runMigrations } = await import("../src/migrate.js");
  const { registerAdminEcosystemRoutes } = await import("../src/server/adminEcosystemRoutes.js");
  runMigrations(process.env.DB_PATH);
  const db = getDB().raw;
  db.prepare("INSERT INTO profiles(uid,full_name,created_at,updated_at) VALUES('member','Member',datetime('now'),datetime('now'))").run();
  db.prepare("INSERT INTO admin_roles(uid,role,granted_by,granted_at,updated_at) VALUES('viewer','viewer','owner',datetime('now'),datetime('now'))").run();
  db.prepare("INSERT INTO consent_preferences(uid,marketing_emails,updated_at) VALUES('member',1,datetime('now'))").run();
  db.prepare("INSERT INTO trust_scores(uid,score,level,last_updated) VALUES('member',75,'standard',datetime('now'))").run();
  const app = new Hono<{ Variables: AppVariables }>();
  app.use("*", async (c, next) => { const uid = c.req.header("x-test-uid"); if (uid) c.set("user", { uid }); await next(); });
  registerAdminEcosystemRoutes(app);
  const request = (uid: string, target = "member") => app.request(`/api/admin/ecosystem/user-360/${target}`, { headers: { "x-test-uid": uid } });
  assert.equal((await request("outsider")).status, 403);
  assert.equal((await request("owner", "missing")).status, 404);
  const viewer = await (await request("viewer")).json() as { restrictedSections: string[]; consent: unknown; trust: unknown; balances: unknown[] };
  assert.ok(viewer.restrictedSections.includes("consent") && viewer.restrictedSections.includes("balances"));
  assert.equal(viewer.consent, null);
  assert.equal(viewer.trust, null);
  const response = await request("owner");
  assert.equal(response.headers.get("cache-control"), "no-store");
  const owner = await response.json() as { consent: { marketing_emails: number }; trust: { score: number }; unavailableSections: string[] };
  assert.equal(owner.consent.marketing_emails, 1);
  assert.equal(owner.trust.score, 75);
  assert.deepEqual(owner.unavailableSections, []);
  const audit = db.prepare("SELECT COUNT(*) AS n FROM admin_audit_log WHERE action='member_360_read' AND target_id='member'").get() as { n: number };
  assert.equal(audit.n, 1);
  console.log("Member 360 permissions, telemetry and audit passed");
} finally {
  closeDB();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
