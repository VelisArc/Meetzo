import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = mkdtempSync(join(tmpdir(), "meetzo-erasure-"));
process.env.DB_PATH = join(directory, "test.sqlite");
process.env.DATA_DIR = directory;
try {
  const { runMigrations } = await import("../src/migrate.js");
  runMigrations(process.env.DB_PATH);
  const { getDB, closeDB } = await import("../src/server/env.js");
  const { isAccountErasureHeld } = await import("../src/server/legalHoldAccess.js");
  const { executePermanentAccountDeletion } = await import("../src/server/api.js");
  const db = getDB();
  try {
    for (const uid of ["a_b", "partner", "acb", "other"]) {
      db.raw.prepare("INSERT INTO profiles(uid) VALUES(?)").run(uid);
    }
    db.raw.prepare("INSERT INTO matches(id,users) VALUES(?,?)").run("shared", JSON.stringify(["a_b", "partner"]));
    db.raw.prepare("INSERT INTO matches(id,users) VALUES(?,?)").run("unrelated", JSON.stringify(["acb", "other"]));
    const now = new Date().toISOString();
    db.raw.prepare(`INSERT INTO legal_holds(id,name,hold_type,scope_json,status,issued_by,effective_from,created_at,updated_at)
      VALUES('hold','Investigation','investigation',?,'active','staff',?,?,?)`)
      .run(JSON.stringify({ uids: ["partner"] }), now, now, now);
    assert.equal(isAccountErasureHeld("a_b"), true);
    assert.equal(isAccountErasureHeld("acb"), false);
    assert.equal((await executePermanentAccountDeletion(db, "a_b")).status, 409);
    assert.ok(db.raw.prepare("SELECT 1 FROM matches WHERE id='shared'").get());
    db.raw.prepare("UPDATE legal_holds SET status='lifted' WHERE id='hold'").run();
    assert.equal(isAccountErasureHeld("a_b"), false);
    const result = await executePermanentAccountDeletion(db, "a_b");
    assert.equal(result.ok, true, result.error);
    assert.deepEqual(result.chatMatchIds, ["shared"]);
    assert.equal(db.raw.prepare("SELECT 1 FROM profiles WHERE uid='a_b'").get(), undefined);
    assert.ok(db.raw.prepare("SELECT 1 FROM matches WHERE id='unrelated'").get());
    console.log("Shared account holds and exact erasure membership verified");
  } finally { closeDB(); }
} finally { rmSync(directory, { recursive: true, force: true }); }
