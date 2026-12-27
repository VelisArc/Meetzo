"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const Database = require("better-sqlite3");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meetzo-recovery-test-"));
try {
  const file = path.join(dir, "meetzo-test.db");
  const db = new Database(file);
  db.exec("CREATE TABLE profiles (uid TEXT PRIMARY KEY); INSERT INTO profiles VALUES ('test')");
  db.close();
  const sha256 = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  const manifest = { ok: true, at: new Date().toISOString(), databases: {
    meetzo: { file, sha256, bytes: fs.statSync(file).size },
  } };
  const manifestPath = path.join(dir, "latest.json");
  const run = () => spawnSync(process.execPath, [path.join(__dirname, "restore.cjs"), "--dry-run"], {
    encoding: "utf8", env: { ...process.env, BACKUP_DIR: dir, BACKUP_MANIFEST: manifestPath, BACKUP_FILE: file },
  });
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  const valid = run();
  assert.equal(valid.status, 0, valid.stderr);
  manifest.databases.meetzo.sha256 = "invalid";
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  const invalid = run();
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /checksum/);
  manifest.databases.meetzo.sha256 = sha256;
  manifest.at = "2000-01-01T00:00:00Z";
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  assert.match(run().stderr, /age limit/);
  console.log("Recovery dry-run validation passed");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
