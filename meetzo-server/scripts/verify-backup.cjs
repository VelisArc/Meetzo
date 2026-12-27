#!/usr/bin/env node
"use strict";

/**
 * Restore drill for Meetzo backups.
 *
 * A backup job that only proves it wrote a file is not enough — the question
 * is whether the app can boot from that file. This copies the newest snapshot
 * into a temp directory, checks it against the manifest the backup wrote (size,
 * SHA-256, table counts), then starts the real API against it on an alternate
 * port in isolated drill mode and polls /ready. It reads the live database only to report drift;
 * it never writes to the live data or touches the running service.
 *
 * The manifest is the baseline, not the live database: a nightly snapshot is
 * *supposed* to be older than production, so comparing restored rows with live
 * rows failed the weekly drill whenever a single message or profile arrived
 * between 01:40 and the drill. That is a false alarm on a healthy backup.
 *
 * Env: BACKUP_DIR, DB_PATH, RESTORE_DRILL_PORT, BACKUP_MAX_AGE_HOURS
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const http = require("node:http");
const Database = require("better-sqlite3");
const { extractPhotoArchive } = require("./backup-archive.cjs");

const BACKUP_DIR = process.env.BACKUP_DIR || "/opt/meetzo/backups";
const MANIFEST_DIR = process.env.BACKUP_MANIFEST ? path.dirname(path.resolve(process.env.BACKUP_MANIFEST)) : BACKUP_DIR;
const PORT = process.env.RESTORE_DRILL_PORT || "8099";
const LIVE_DB = process.env.DB_PATH || "data/meetzo.db";
const LIVE_PHOTOS = process.env.PHOTOS_DIR || path.join(path.dirname(LIVE_DB), "photos");
const MAX_AGE_HOURS = Math.max(6, Number(process.env.BACKUP_MAX_AGE_HOURS || 36));
// Resolve the app from this script's location, not from whoever's shell ran it:
// the drill must find the built API even when invoked from the repo root.
const SERVER_DIR = path.resolve(__dirname, "..");
const SERVER_ENTRY = path.join(SERVER_DIR, "dist", "index.mjs");

function readManifest() {
  if (process.env.BACKUP_MANIFEST) {
    return JSON.parse(fs.readFileSync(path.resolve(process.env.BACKUP_MANIFEST), "utf8"));
  }
  for (const name of ["latest.json", "last-status.json"]) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, name), "utf8"));
      if (parsed && parsed.databases) return parsed;
    } catch {
      /* try the next file */
    }
  }
  return null;
}

function sha256(file) {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(file, "r");
  const buffer = Buffer.alloc(1024 * 1024);
  try {
    for (;;) {
      const length = fs.readSync(fd, buffer);
      if (!length) break;
      hash.update(buffer.subarray(0, length));
    }
    return hash.digest("hex");
  } finally { fs.closeSync(fd); }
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

  const manifest = readManifest();
  const entry = manifest?.databases?.["meetzo"];
  if (!manifest?.ok || !entry?.file || !entry.sha256) throw new Error("A successful database manifest is required");
  const snapshot = path.join(MANIFEST_DIR, path.basename(entry.file));
  if (!fs.existsSync(snapshot)) throw new Error("Manifest database snapshot is missing");
  console.log(`drilling from ${path.basename(snapshot)}`);
  record("snapshot has a manifest", true, `stamp ${manifest.stamp || "unknown"}`);

  const ageHours = manifest?.at ? (Date.now() - Date.parse(manifest.at)) / 3_600_000 : NaN;
  record(
    "snapshot is recent",
    Number.isFinite(ageHours) && ageHours >= 0 && ageHours <= MAX_AGE_HOURS,
    Number.isFinite(ageHours) ? `${ageHours.toFixed(1)}h old (limit ${MAX_AGE_HOURS}h)` : "manifest has no usable timestamp",
  );

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meetzo-restore-"));
  const restored = path.join(dir, "meetzo.db");
  fs.copyFileSync(snapshot, restored);
  fs.chmodSync(restored, 0o600);

  let server = null;
  try {
    const actualSha = sha256(restored);
    const checksumValid = actualSha === entry.sha256;
    record("snapshot checksum", checksumValid, actualSha.slice(0, 16) + "…");
    if (!checksumValid) throw new Error("Database snapshot does not match its manifest checksum");
    // 1. The copy must open and be structurally sound.
    const integrityDb = new Database(restored, { readonly: true });
    const integrity = integrityDb.prepare("PRAGMA integrity_check").get().integrity_check;
    integrityDb.close();
    record("snapshot integrity", integrity === "ok", integrity);

    // 3. The restored rows must match what the backup recorded at copy time.
    const openedRestored = new Database(restored, { readonly: true });
    const count = (db, table) => {
      if (typeof table !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(table)) throw new Error("Invalid manifest table");
      return db.prepare(`SELECT COUNT(*) c FROM "${table}"`).get().c;
    };
    for (const table of entry?.tables || []) {
      let actual = null;
      try { actual = count(openedRestored, table.table); } catch { actual = null; }
      record(
        `${table.table} rows`,
        actual !== null && actual >= Number(table.rows || 0),
        `restored=${actual} manifest=${table.rows}`,
      );
    }

    // Live drift is information, not a failure: the snapshot predates it.
    try {
      const openedLive = new Database(LIVE_DB, { readonly: true });
      const liveProfiles = count(openedLive, "profiles");
      const liveMessages = count(openedLive, "messages");
      const restoredProfiles = count(openedRestored, "profiles");
      const restoredMessages = count(openedRestored, "messages");
      console.log(`INFO  live now: profiles=${liveProfiles} messages=${liveMessages}; restored: profiles=${restoredProfiles} messages=${restoredMessages}`);
      openedLive.close();
    } catch (err) {
      console.log(`INFO  live database not readable (${err.message}); skipped drift report`);
    }
    openedRestored.close();

    // 4. The photo archive must be the recorded file and extract to identical
    //    bytes for the files that still exist live.
    const photoTar = manifest?.photos?.file ? path.join(MANIFEST_DIR, path.basename(manifest.photos.file)) : null;
    if (photoTar) {
      const photoEntry = manifest?.photos;
      if (!fs.existsSync(photoTar) || !photoEntry?.sha256 || sha256(photoTar) !== photoEntry.sha256) {
        throw new Error("Photo archive is missing or does not match its manifest checksum");
      }
      record("photo archive checksum", true, photoEntry.sha256.slice(0, 16) + "…");

      const extractDir = path.join(dir, "photos");
      fs.mkdirSync(extractDir);
      const { names, root } = extractPhotoArchive(photoTar, extractDir);
      const entries = names.filter((name) => !name.endsWith("/"));
      if (photoEntry?.entries) {
        record("photo archive file count", entries.length === photoEntry.entries, `archive=${entries.length} manifest=${photoEntry.entries}`);
      }
      let compared = 0;
      let mismatched = 0;
      for (const item of entries.slice(0, 5)) {
        const extracted = path.join(extractDir, item);
        const live = path.join(LIVE_PHOTOS, path.relative(root, item));
        if (!fs.existsSync(extracted) || !fs.existsSync(live)) continue;
        compared += 1;
        if (sha256(extracted) !== sha256(live)) mismatched += 1;
      }
      const missing = entries.filter((item) => {
        try { return !fs.lstatSync(path.join(extractDir, item)).isFile(); } catch { return true; }
      }).length;
      // Live photos may have been changed or deleted since the snapshot.
      // Their drift is informational; the manifest and extracted archive are
      // the recovery baseline.
      record(
        "photo archive extracts",
        missing === 0,
        `${entries.length} files, ${missing} missing; live sample: ${compared} compared, ${mismatched} changed`,
      );
    } else {
      console.log("SKIP  photo archive (none found)");
    }

    // 5. The .env snapshot must be present when the manifest lists one. Losing
    //    it means a restore can read the data but cannot boot the same build.
    if (manifest?.env?.file) {
      const envFile = path.join(MANIFEST_DIR, path.basename(manifest.env.file));
      const envExists = fs.existsSync(envFile);
      const envSha = envExists ? sha256(envFile) : "";
      record(
        "environment snapshot",
        envExists && (!manifest.env.sha256 || envSha === manifest.env.sha256),
        envExists ? (manifest.env.sha256 ? envSha.slice(0, 16) + "…" : `${fs.statSync(envFile).size} bytes`) : "missing",
      );
    }

    // 6. The real API must boot against the restored file. Point the internal
    //    self-calls at the drill port so a probe cannot reach production.
    if (!fs.existsSync(SERVER_ENTRY)) {
      record("restored database boots the API", false, `${SERVER_ENTRY} missing — run npm run build first`);
    } else {
      const drillId = crypto.randomUUID();
      server = spawn(process.execPath, [SERVER_ENTRY], {
        cwd: SERVER_DIR,
        env: {
          ...process.env,
          DB_PATH: restored,
          DATA_DIR: dir,
          PHOTOS_DIR: path.join(dir, "photos"),
          PORT,
          HOST: "127.0.0.1",
          API_INTERNAL_URL: `http://127.0.0.1:${PORT}`,
          AUTO_MIGRATE: "false",
          RESTORE_DRILL_MODE: "true",
          RESTORE_DRILL_ID: drillId,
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
        health = await httpOk(`http://127.0.0.1:${PORT}/ready`);
        if (health.status === 200 && health.body.includes(drillId)) break;
        if (health.status === 200) health = { status: 0, body: "Readiness response belongs to another process" };
        if (server.exitCode !== null) break;
      }
      record(
        "restored database boots the API",
        health.status === 200 && health.body.includes(drillId),
        health.status === 200 ? health.body.slice(0, 120) : `${health.status} ${health.body.slice(0, 120)} ${serverLog.slice(-300)}`,
      );
    }
  } finally {
    if (server && server.exitCode === null) {
      server.kill("SIGTERM");
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 3000);
        server.once("exit", () => { clearTimeout(timer); resolve(); });
      });
      if (server.exitCode === null) server.kill("SIGKILL");
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }

  const failed = results.filter((r) => !r.ok);
  console.log(failed.length ? `\n${failed.length} check(s) failed` : "\nall restore checks passed");
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error("restore drill error:", err && err.message ? err.message : String(err));
  process.exit(1);
});
