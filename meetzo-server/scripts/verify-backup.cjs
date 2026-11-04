#!/usr/bin/env node
"use strict";

/**
 * Restore drill for Meetzo backups.
 *
 * A backup job that only proves it wrote a file is not enough — the question
 * is whether the app can boot from that file. This copies the newest snapshot
 * into a temp directory, opens it, then starts the real API against it on an
 * alternate port and polls /api/health. It reads the live database and the
 * backup set, but never writes to either, and never touches the running
 * service. Exit non-zero if the snapshot is not actually bootable.
 *
 * Env: BACKUP_DIR, DB_PATH (for the photo comparison), RESTORE_DRILL_PORT
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn, execFileSync } = require("node:child_process");
const http = require("node:http");
const Database = require("better-sqlite3");

const BACKUP_DIR = process.env.BACKUP_DIR || "/opt/meetzo/backups";
const PORT = process.env.RESTORE_DRILL_PORT || "8099";
const LIVE_DB = process.env.DB_PATH || "data/meetzo.db";

function newest(prefix, ext) {
  const files = fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.startsWith(prefix) && f.endsWith(ext))
    .sort();
  return files.length ? path.join(BACKUP_DIR, files[files.length - 1]) : null;
}

function httpOk(url, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      let body = "";
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => resolve({ status: res.statusCode, body }));
    });
    req.on("error", (err) => resolve({ status: 0, body: String(err.message) }));
    req.setTimeout(timeoutMs, () => { req.destroy(); resolve({ status: 0, body: "timeout" }); });
  });
}

async function main() {
  const results = [];
  const record = (name, ok, detail) => {
    results.push({ name, ok, detail });
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  };

  const snapshot = newest("meetzo-", ".db");
  if (!snapshot) {
    console.error("no database snapshot found in " + BACKUP_DIR);
    process.exit(1);
  }
  console.log(`drilling from ${path.basename(snapshot)}`);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meetzo-restore-"));
  const restored = path.join(dir, "meetzo.db");
  fs.copyFileSync(snapshot, restored);
  fs.chmodSync(restored, 0o600);

  // 1. The copy must open and be structurally sound.
  const integrity = new Database(restored, { readonly: true }).prepare("PRAGMA integrity_check").get().integrity_check;
  record("snapshot integrity", integrity === "ok", integrity);

  // 2. The restored data must match what the live database holds right now.
  const openedRestored = new Database(restored, { readonly: true });
  const openedLive = new Database(LIVE_DB, { readonly: true });
  const count = (db, table) => db.prepare(`SELECT COUNT(*) c FROM ${table}`).get().c;
  const restoredProfiles = count(openedRestored, "profiles");
  const liveProfiles = count(openedLive, "profiles");
  record("profile rows", restoredProfiles >= liveProfiles, `restored=${restoredProfiles} live=${liveProfiles}`);
  // Chat history is in this same file. It is checked separately because the
  // backup used to advertise a second chat database that never existed, and a
  // drill that only counts profiles would pass on a snapshot with no messages.
  const restoredMessages = count(openedRestored, "messages");
  const liveMessages = count(openedLive, "messages");
  record("message rows", restoredMessages >= liveMessages, `restored=${restoredMessages} live=${liveMessages}`);
  openedRestored.close();
  openedLive.close();

  // 3. The photo archive must extract to byte-identical files.
  const photoTar = newest("photos-", ".tar.gz");
  if (photoTar) {
    const extractDir = path.join(dir, "photos");
    fs.mkdirSync(extractDir);
    execFileSync("tar", ["-xzf", photoTar, "-C", extractDir]);
    const entries = execFileSync("tar", ["-tzf", photoTar], { encoding: "utf8" })
      .split("\n")
      .filter((l) => l && !l.endsWith("/"));
    let compared = 0;
    let mismatched = 0;
    for (const entry of entries.slice(0, 5)) {
      const extracted = path.join(extractDir, entry);
      const live = path.join(path.dirname(LIVE_DB), entry);
      if (!fs.existsSync(extracted) || !fs.existsSync(live)) continue;
      compared += 1;
      const hash = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
      if (hash(extracted) !== hash(live)) mismatched += 1;
    }
    record("photo archive extracts", mismatched === 0 && compared > 0, `${entries.length} files, ${compared} compared, ${mismatched} mismatched`);
  } else {
    console.log("SKIP  photo archive (none found)");
  }

  // 4. The real API must boot against the restored file.
  const server = spawn(process.execPath, ["dist/index.mjs"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DB_PATH: restored,
      PORT: PORT,
      HOST: "127.0.0.1",
      AUTO_MIGRATE: "false",
      NODE_ENV: "production",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverLog = "";
  server.stdout.on("data", (d) => { serverLog += d; });
  server.stderr.on("data", (d) => { serverLog += d; });

  let health = { status: 0, body: "" };
  for (let attempt = 0; attempt < 20; attempt++) {
    await new Promise((r) => setTimeout(r, 300));
    health = await httpOk(`http://127.0.0.1:${PORT}/api/health`);
    if (health.status === 200) break;
  }
  record("restored database boots the API", health.status === 200, `${health.status} ${health.body.slice(0, 120)}`);
  server.kill("SIGTERM");

  fs.rmSync(dir, { recursive: true, force: true });

  const failed = results.filter((r) => !r.ok);
  console.log(failed.length ? `\n${failed.length} check(s) failed` : "\nall restore checks passed");
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error("restore drill error:", err && err.message ? err.message : String(err));
  process.exit(1);
});
