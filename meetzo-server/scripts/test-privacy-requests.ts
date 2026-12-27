import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";

const directory = mkdtempSync(join(tmpdir(), "meetzo-privacy-"));
process.env.DB_PATH = join(directory, "test.sqlite");
process.env.DATA_DIR = directory;
try {
  const { runMigrations } = await import("../src/migrate.js");
  runMigrations(process.env.DB_PATH);
  const { getDB, closeDB } = await import("../src/server/env.js");
  const { registerDataGovernanceRoutes } = await import("../src/server/dataGovernance.js");
  const db = getDB();
  try {
    db.raw.prepare("INSERT INTO profiles(uid) VALUES(?)").run("owner");
    const app = new Hono<{ Variables: import("../src/server/env.js").AppVariables }>();
    app.use("*", async (c, next) => {
      const uid = c.req.header("x-test-user");
      if (uid) c.set("user", { uid });
      await next();
    });
    registerDataGovernanceRoutes(app);
    const submit = (scope: unknown) => app.request("/api/privacy/dsar", {
      method: "POST", headers: { "content-type": "application/json", "x-test-user": "owner" },
      body: JSON.stringify({ requestType: "access", format: "json", scope }),
    });
    assert.equal((await submit({ categories: ["unknown"] })).status, 400);
    const response = await submit({ categories: ["profile"] });
    assert.equal(response.status, 201);
    const { id } = await response.json() as { id: string };
    const download = (uid: string) => app.request(`/api/privacy/dsar/${id}/download`, { headers: { "x-test-user": uid } });
    assert.equal((await download("other")).status, 404);
    assert.equal((await download("owner")).status, 409);
    db.raw.prepare("UPDATE dsar_requests SET status='verified',verification_method='admin_override' WHERE id=?").run(id);
    db.raw.prepare("UPDATE dsar_requests SET verification_expires_at=? WHERE id=?").run("2000-01-01T00:00:00.000Z", id);
    assert.equal((await download("owner")).status, 409);
    const list = await app.request("/api/privacy/dsar", { headers: { "x-test-user": "owner" } });
    assert.equal(((await list.json()) as { requests: Array<{ download_ready: number }> }).requests[0].download_ready, 0);
    db.raw.prepare("UPDATE dsar_requests SET verification_expires_at='invalid' WHERE id=?").run(id);
    assert.equal((await download("owner")).status, 409);
    db.raw.prepare("UPDATE dsar_requests SET verification_expires_at=NULL WHERE id=?").run(id);
    const exported = await download("owner");
    assert.equal(exported.status, 200);
    const data = await exported.json() as Record<string, unknown>;
    assert.equal((data.profile as { uid: string }).uid, "owner");
    assert.equal(data.messages, undefined);
    assert.equal((db.raw.prepare("SELECT status FROM data_export_jobs WHERE dsar_id=?").get(id) as { status: string }).status, "completed");
    const { executeRetentionPolicy } = await import("../src/server/dataGovernance.js");
    const stamp = new Date().toISOString();
    db.raw.exec("CREATE TABLE probe_records (id TEXT PRIMARY KEY, created_at TEXT NOT NULL)");
    db.raw.prepare("INSERT INTO probe_records VALUES ('old','2000-01-01T00:00:00.000Z')").run();
    db.raw.prepare(`INSERT INTO retention_policies (id,name,category,retention_days,retention_type,created_at,updated_at)
      VALUES ('policy','Probe','custom',30,'legal_hold_aware',?,?)`).run(stamp, stamp);
    db.raw.prepare(`INSERT INTO retention_assignments (id,policy_id,table_name,created_at)
      VALUES ('assignment','policy','probe_records',?)`).run(stamp);
    db.raw.prepare(`INSERT INTO legal_holds (id,name,hold_type,scope_json,issued_by,effective_from,created_at,updated_at)
      VALUES ('hold','Hold','investigation','{"uids":["owner"],"tables":["other"]}','admin',?,?,?)`).run(stamp, stamp, stamp);
    db.raw.prepare(`INSERT INTO legal_hold_entities (id,hold_id,entity_type,entity_id,preserved_at)
      VALUES ('entity','hold','user','owner',?)`).run(stamp);
    const policy = db.raw.prepare("SELECT * FROM retention_policies WHERE id='policy'").get() as import("../src/server/dataGovernance.js").RetentionPolicy;
    db.raw.prepare("UPDATE retention_policies SET scope_json=? WHERE id='policy'").run('{"tables":["other"]}');
    assert.equal((await executeRetentionPolicy(policy, false)).status, "failed");
    db.raw.prepare("UPDATE retention_policies SET scope_json='{}',applies_to_regions='EU' WHERE id='policy'").run();
    assert.equal((await executeRetentionPolicy(policy, false)).status, "failed");
    db.raw.prepare("UPDATE retention_policies SET applies_to_regions='global' WHERE id='policy'").run();
    const held = await executeRetentionPolicy(policy, false);
    assert.equal(held.details[0].status, "skipped_hold");
    assert.equal((db.raw.prepare("SELECT COUNT(*) AS n FROM probe_records").get() as { n: number }).n, 1);
    db.raw.prepare("UPDATE legal_holds SET status='lifted' WHERE id='hold'").run();
    const deleted = await executeRetentionPolicy(policy, false);
    assert.equal(deleted.recordsAffected, 1);
    const detail = db.raw.prepare("SELECT records_affected,status FROM retention_execution_details WHERE execution_id=?")
      .get(deleted.executionId) as { records_affected: number; status: string };
    assert.deepEqual(detail, { records_affected: 1, status: "completed" });
    db.raw.exec(`CREATE TABLE probe_consent_data (id TEXT PRIMARY KEY, uid TEXT, created_at TEXT);
      INSERT INTO probe_consent_data VALUES
        ('old-owner','owner','1999-01-01T00:00:00.000Z'),
        ('new-owner','owner','2001-01-01T00:00:00.000Z'),
        ('other','other','1999-01-01T00:00:00.000Z');
      INSERT INTO consent_records (id,uid,consent_type,status,withdrawn_at,created_at,updated_at) VALUES
        ('consent-owner','owner','analytics','withdrawn','2000-01-01T00:00:00.000Z','2000-01-01','2000-01-01'),
        ('consent-other','other','analytics','granted',NULL,'2000-01-01','2000-01-01');
      UPDATE retention_policies SET retention_type='consent_based',event_trigger='consent_withdrawn:analytics' WHERE id='policy';
      UPDATE retention_assignments SET table_name='probe_consent_data' WHERE id='assignment';`);
    const consentResult = await executeRetentionPolicy(policy, false);
    assert.equal(consentResult.recordsAffected, 1);
    assert.deepEqual((db.raw.prepare("SELECT id FROM probe_consent_data ORDER BY id").all() as { id: string }[]).map(r => r.id), ["new-owner", "other"]);
    db.raw.exec(`UPDATE consent_records SET status='granted' WHERE uid='owner';
      INSERT INTO probe_consent_data VALUES ('restored','owner','1999-01-01T00:00:00.000Z');`);
    assert.equal((await executeRetentionPolicy(policy, false)).recordsAffected, 0);
    db.raw.exec(`UPDATE retention_policies SET retention_type='event_based',event_trigger='event:case.closed' WHERE id='policy';
      INSERT INTO retention_trigger_events (id,event_name,uid,source_id,occurred_at,recorded_by,created_at) VALUES
        ('event-1','case.closed','owner','case-1','2000-01-01T00:00:00.000Z','admin','2000-01-01'),
        ('event-2','case.closed','other','case-2','2999-01-01T00:00:00.000Z','admin','2000-01-01');`);
    assert.equal((await executeRetentionPolicy(policy, false)).recordsAffected, 1);
    assert.deepEqual((db.raw.prepare("SELECT id FROM probe_consent_data ORDER BY id").all() as { id: string }[]).map(r => r.id), ["new-owner", "other"]);
    db.raw.exec(`UPDATE retention_policies SET retention_type='legal_hold_aware',event_trigger=NULL,applies_to_regions='EU' WHERE id='policy';
      INSERT INTO retention_jurisdictions (id,uid,code,source_reference,assigned_by,effective_at,expires_at,created_at) VALUES
        ('j1','owner','EU','case','admin','2000-01-01',NULL,'2000-01-01'),
        ('j2','other','EU','case','admin','2000-01-01','2001-01-01','2000-01-01');`);
    assert.equal((await executeRetentionPolicy(policy, false)).recordsAffected, 1);
    assert.deepEqual((db.raw.prepare("SELECT id FROM probe_consent_data ORDER BY id").all() as { id: string }[]).map(r => r.id), ["other"]);
    console.log("privacy request and retention hold audit verified");
  } finally { closeDB(); }
} finally { rmSync(directory, { recursive: true, force: true }); }
