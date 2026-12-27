import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";

const directory = mkdtempSync(join(tmpdir(), "meetzo-worker-"));
process.env.DB_PATH = join(directory, "test.sqlite");
process.env.DATA_DIR = directory;
try {
  const { runMigrations } = await import("../src/migrate.js");
  runMigrations(process.env.DB_PATH);
  const db = new Database(process.env.DB_PATH);
  const { processEcosystemWorkers, runSingleEcosystemWorker } = await import("../src/server/ecosystemWorkers.js");
  const { closeDB } = await import("../src/server/env.js");
  const { retryDurableJobs } = await import("../src/server/durableJobRecovery.js");
  const { executeRetentionPolicy } = await import("../src/server/dataGovernance.js");
  const { isAccountHeld } = await import("../src/server/legalHoldAccess.js");
  const { executePermanentAccountDeletion } = await import("../src/server/api.js");
  const { getDB } = await import("../src/server/env.js");
  try {
    db.prepare("INSERT INTO ecosystem_worker_leases(name,owner_id,expires_at) VALUES('sweep','other',?)")
      .run(Date.now() + 60_000);
    assert.equal((await processEcosystemWorkers()).status, "busy");
    db.prepare("DELETE FROM ecosystem_worker_leases WHERE name='sweep'").run();
    const insert = db.prepare("INSERT INTO ecosystem_job_runs(id,worker,started_at,status,processed,error_code) VALUES(?,'test',?,?,0,'')");
    insert.run("old-ok", new Date(Date.now() - 8 * 86400_000).toISOString(), "ok");
    insert.run("recent-failure", new Date(Date.now() - 8 * 86400_000).toISOString(), "failed");
    insert.run("old-failure", new Date(Date.now() - 31 * 86400_000).toISOString(), "failed");
    assert.equal((await runSingleEcosystemWorker("run_history_retention")).processed, 2);
    assert.ok(db.prepare("SELECT 1 FROM ecosystem_job_runs WHERE id='recent-failure'").get());
    assert.equal(db.prepare("SELECT 1 FROM ecosystem_job_runs WHERE id='old-ok'").get(), undefined);
    assert.equal(db.prepare("SELECT 1 FROM ecosystem_job_runs WHERE id='old-failure'").get(), undefined);
    const stamp = new Date().toISOString();
    db.prepare(`INSERT INTO scheduled_messages
      (id,sender_uid,recipient_uid,match_id,message_id,content,deliver_at,created_at)
      VALUES('schedule','sender','recipient','match','message','hello',?,?)`).run(stamp, stamp);
    db.prepare(`INSERT INTO durable_jobs(id,kind,payload_json,run_at,created_at,updated_at)
      VALUES('invalid-job','scheduled_message','{"scheduledId":"schedule"}',?,?,?)`).run(stamp, stamp, stamp);
    await runSingleEcosystemWorker("messages");
    assert.equal((db.prepare("SELECT status FROM durable_jobs WHERE id='invalid-job'").get() as { status: string }).status, "dead");
    assert.equal((db.prepare("SELECT status FROM scheduled_messages WHERE id='schedule'").get() as { status: string }).status, "failed");
    const deadJob = db.prepare(`INSERT INTO durable_jobs(id,kind,payload_json,status,last_error,run_at,created_at,updated_at)
      VALUES(?,?,?,'dead',?,?,?,?)`);
    deadJob.run("transient", "scheduled_message", JSON.stringify({ scheduledId: "schedule" }), "delivery_temporarily_unavailable", stamp, stamp, stamp);
    deadJob.run("cancelled", "scheduled_message", JSON.stringify({ scheduledId: "schedule" }), "schedule_cancelled_or_missing", stamp, stamp, stamp);
    deadJob.run("notification", "billing_notification", "{}", "notification_delivery_temporarily_unavailable", stamp, stamp, stamp);
    assert.equal(retryDurableJobs("cancelled"), 0);
    assert.equal(retryDurableJobs(), 2);
    assert.equal((db.prepare("SELECT status FROM scheduled_messages WHERE id='schedule'").get() as { status: string }).status, "scheduled");
    assert.equal((db.prepare("SELECT status FROM durable_jobs WHERE id='cancelled'").get() as { status: string }).status, "dead");
    assert.equal(retryDurableJobs(), 0);
    db.prepare(`INSERT INTO retention_policies(id,name,category,retention_days,retention_type,created_at,updated_at)
      VALUES('policy','test','logs',1,'legal_hold_aware',?,?)`).run(stamp, stamp);
    const policy = db.prepare("SELECT * FROM retention_policies WHERE id='policy'").get() as import("../src/server/dataGovernance.js").RetentionPolicy;
    db.prepare(`INSERT INTO retention_assignments(id,policy_id,table_name,condition_json,created_at)
      VALUES('assignment','policy','traffic_log',?,?)`).run('{"path":"/keep"}', stamp);
    const traffic = db.prepare("INSERT INTO traffic_log(method,path,status,created_at) VALUES('GET',?,200,?)");
    traffic.run("/keep", "2000-01-01T00:00:00.000Z");
    traffic.run("/other", "2000-01-01T00:00:00.000Z");
    assert.equal((await executeRetentionPolicy(policy, true)).recordsAffected, 1);
    db.prepare("UPDATE retention_assignments SET condition_json='invalid' WHERE id='assignment'").run();
    assert.equal((await executeRetentionPolicy(policy, false)).status, "failed");
    db.prepare("UPDATE retention_assignments SET condition_json=? WHERE id='assignment'").run('{"path":"/keep"}');
    db.prepare(`INSERT INTO legal_holds(id,name,hold_type,scope_json,issued_by,effective_from,created_at,updated_at)
      VALUES('hold','test','investigation','{"uids":["member"]}','admin',?,?,?)`).run(stamp, stamp, stamp);
    assert.equal(isAccountHeld("member"), true);
    assert.equal(isAccountHeld("another"), false);
    assert.equal((await executePermanentAccountDeletion(getDB(), "member")).status, 409);
    assert.equal((await executeRetentionPolicy(policy, false)).status, "skipped_hold");
    db.prepare("UPDATE legal_holds SET status='lifted' WHERE id='hold'").run();
    assert.equal(isAccountHeld("member"), false);
    assert.equal((await executeRetentionPolicy(policy, false)).recordsAffected, 1);
    assert.equal((db.prepare("SELECT COUNT(*) AS count FROM traffic_log WHERE path='/other'").get() as { count: number }).count, 1);
    console.log("worker lease, retention and recovery verified");
  } finally {
    closeDB();
    db.close();
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
