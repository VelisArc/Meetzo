#!/usr/bin/env node
"use strict";

// Run on the systemd host with permission to manage the configured unit.
// See RECOVERY.md before restoring production data.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const readline = require("node:readline/promises");
const { execFileSync } = require("node:child_process");
const Database = require("better-sqlite3");
const { inspectPhotoArchive, extractPhotoArchive } = require("./backup-archive.cjs");

const backupDir = path.resolve(process.env.BACKUP_DIR || "/opt/meetzo/backups");
const live = path.resolve(process.env.DB_PATH || "data/meetzo.db");
const photos = path.resolve(process.env.PHOTOS_DIR || path.join(path.dirname(live), "photos"));
const unit = process.env.RESTORE_SYSTEMD_UNIT || "meetzo.service";
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const systemctl = (...command) => execFileSync("systemctl", [...command, unit], { encoding: "utf8" }).trim();

function readinessConfig() {
  const url = new URL(process.env.RESTORE_READY_URL || `http://127.0.0.1:${process.env.PORT || 8080}/ready`);
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
    throw new Error("RESTORE_READY_URL must be a loopback HTTP endpoint");
  }
  const timeout = Number(process.env.RESTORE_READY_TIMEOUT_MS || 30000);
  if (!Number.isSafeInteger(timeout) || timeout < 1000 || timeout > 300000) throw new Error("Invalid readiness timeout");
  return { url, timeout };
}

async function waitForReadiness() {
  const { url, timeout } = readinessConfig();
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(Math.min(2000, Math.max(1, deadline - Date.now()))), redirect: "error" });
      if (response.ok) {
        const body = await response.json();
        if (body.ok === true && body.service === "meetzo-api") return;
      }
    } catch { /* service may still be starting */ }
    await new Promise((resolve) => setTimeout(resolve, Math.min(500, Math.max(0, deadline - Date.now()))));
  }
  throw new Error("Restored service did not become ready: " + url);
}

function hash(file) {
  const fd = fs.openSync(file, "r");
  const digest = crypto.createHash("sha256");
  const buffer = Buffer.alloc(1024 * 1024);
  try {
    for (;;) {
      const size = fs.readSync(fd, buffer);
      if (!size) break;
      digest.update(buffer.subarray(0, size));
    }
    return digest.digest("hex");
  } finally { fs.closeSync(fd); }
}

function verifyFile(file, entry) {
  if (!entry?.sha256 || hash(file) !== entry.sha256) throw new Error("Backup checksum mismatch or missing checksum: " + file);
  if (entry.bytes && fs.statSync(file).size !== entry.bytes) throw new Error("Backup size mismatch: " + file);
}

function checkDatabase(file) {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    if (db.pragma("integrity_check", { simple: true }) !== "ok") throw new Error("Database integrity check failed");
    db.prepare("SELECT uid FROM profiles LIMIT 1").all();
  } finally { db.close(); }
}

function setOwner(file, owner) {
  if (process.platform !== "linux" || process.getuid?.() !== 0) return;
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink()) throw new Error("Unexpected symbolic link: " + file);
  fs.chownSync(file, owner.uid, owner.gid);
  if (stat.isDirectory()) for (const child of fs.readdirSync(file)) setOwner(path.join(file, child), owner);
}

function stagePhotos(archive, staging) {
  return extractPhotoArchive(archive, staging).directory;
}

async function main() {
  const manifestPath = path.resolve(process.env.BACKUP_MANIFEST || path.join(backupDir, "latest.json"));
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (!manifest.ok || !manifest.databases?.meetzo?.file) throw new Error("A successful backup manifest is required");
  const age = (Date.now() - Date.parse(manifest.at)) / 3600000;
  const maxAge = Number(process.env.BACKUP_MAX_AGE_HOURS || 36);
  if (!Number.isFinite(age) || age < 0 || !Number.isFinite(maxAge) || maxAge <= 0) throw new Error("Invalid backup age");
  if (age > maxAge && !flag("--allow-old")) throw new Error("Backup exceeds age limit; use --allow-old to override");
  const entry = manifest.databases.meetzo;
  const source = path.join(path.dirname(manifestPath), path.basename(entry.file));
  if (process.env.BACKUP_FILE && path.resolve(process.env.BACKUP_FILE) !== source) throw new Error("BACKUP_FILE must match the manifest");
  if (args.find((arg) => !arg.startsWith("-")) && args.find((arg) => !arg.startsWith("-")) !== "latest" &&
      path.basename(source) !== "meetzo-" + args.find((arg) => !arg.startsWith("-")) + ".db") throw new Error("Timestamp does not match the manifest");
  verifyFile(source, entry);
  checkDatabase(source);
  const photoEntry = flag("--database-only") ? null : manifest.photos;
  const archive = photoEntry ? path.join(path.dirname(manifestPath), path.basename(photoEntry.file)) : null;
  if (archive) {
    verifyFile(archive, photoEntry);
    inspectPhotoArchive(archive);
  }
  console.log("Validated backup", source, "age hours", age.toFixed(1), archive ? "with photos" : "database only");
  if (flag("--dry-run")) return;
  if (!/^[a-zA-Z0-9_.@-]+\.service$/.test(unit)) throw new Error("Invalid systemd service name");
  if (!flag("--force")) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question("Replace production data? Type yes: ");
    rl.close();
    if (answer !== "yes") return console.log("Restore cancelled");
  }
  fs.mkdirSync(path.dirname(live), { recursive: true });
  const staging = fs.mkdtempSync(path.join(path.dirname(live), ".restore-"));
  let photoStage;
  let stopped = false;
  let swapped = false;
  let photoMoved = false;
  let photoInstalled = false;
  let wasActive = false;
  const stamp = Date.now();
  const rollback = live + ".before-restore-" + stamp;
  const oldPhotos = photos + ".before-restore-" + stamp;
  const existed = fs.existsSync(live);
  const owner = fs.statSync(existed ? live : path.dirname(live));
  const photoOwner = fs.statSync(fs.existsSync(photos) ? photos : path.dirname(live));
  try {
    const stagedDb = path.join(staging, "database.db");
    fs.copyFileSync(source, stagedDb);
    fs.chmodSync(stagedDb, 0o600);
    verifyFile(stagedDb, entry);
    checkDatabase(stagedDb);
    setOwner(stagedDb, owner);
    let stagedPhotos;
    if (archive) {
      fs.mkdirSync(path.dirname(photos), { recursive: true });
      photoStage = fs.mkdtempSync(path.join(path.dirname(photos), ".restore-photos-"));
      stagedPhotos = stagePhotos(archive, photoStage);
      setOwner(stagedPhotos, photoOwner);
    }
    const state = systemctl("show", "--property=ActiveState", "--value");
    if (!["active", "inactive", "failed"].includes(state)) throw new Error("Service is transitioning: " + state);
    wasActive = state === "active";
    if (wasActive) readinessConfig();
    systemctl("stop");
    stopped = true;
    if (!["inactive", "failed"].includes(systemctl("show", "--property=ActiveState", "--value"))) throw new Error("Service did not stop");
    if (existed) {
      const db = new Database(live, { fileMustExist: true });
      try {
        await db.backup(rollback);
        const checkpoint = db.pragma("wal_checkpoint(TRUNCATE)")[0];
        if (checkpoint && checkpoint.busy) throw new Error("Live database is still in use");
      } finally { db.close(); }
      fs.chmodSync(rollback, 0o600);
      checkDatabase(rollback);
    }
    for (const suffix of ["-wal", "-shm"]) {
      if (fs.existsSync(live + suffix)) throw new Error("SQLite sidecar remains; inspect before restoring: " + live + suffix);
    }
    fs.renameSync(stagedDb, live);
    swapped = true;
    if (stagedPhotos) {
      if (fs.existsSync(photos)) { fs.renameSync(photos, oldPhotos); photoMoved = true; }
      fs.renameSync(stagedPhotos, photos);
      photoInstalled = true;
    }
    checkDatabase(live);
    if (wasActive) {
      systemctl("start");
      await waitForReadiness();
    }
    console.log("Restore complete. Rollback database:", existed ? rollback : "(none)", "Previous photos:", photoMoved ? oldPhotos : "(none)");
  } catch (error) {
    if (swapped) {
      // Stop any newly started service before attempting rollback.
      systemctl("stop");
      for (const suffix of ["-wal", "-shm"]) {
        if (fs.existsSync(live + suffix)) throw new Error("Rollback requires manual inspection of SQLite sidecars; backup: " + rollback);
      }
      if (existed) fs.copyFileSync(rollback, live);
      else fs.unlinkSync(live);
      if (photoInstalled) fs.renameSync(photos, path.join(photoStage, "failed-restore"));
      if (photoMoved) fs.renameSync(oldPhotos, photos);
      if (wasActive) systemctl("start");
    } else if (stopped && wasActive) systemctl("start");
    throw error;
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
    if (photoStage) fs.rmSync(photoStage, { recursive: true, force: true });
  }
}

main().catch((error) => { console.error("Restore failed:", error.message); process.exitCode = 1; });
