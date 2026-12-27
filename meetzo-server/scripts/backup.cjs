#!/usr/bin/env node
"use strict";

/**
 * Meetzo production backup.
 *
 * Snapshots the SQLite database through better-sqlite3's online backup API
 * (a cold `cp` of a WAL database can capture a half-written state) plus the
 * photo directory, verifies each snapshot actually opens and matches its
 * source, then prunes old sets. Writes a machine-readable status file so a
 * monitoring check has something to read, and exits non-zero on any failure
 * so systemd marks the unit failed instead of pretending a backup happened.
 *
 * Env: DB_PATH, PHOTOS_DIR, BACKUP_DIR, BACKUP_RETAIN_DAYS
 */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const Database = require("better-sqlite3");
const { inspectPhotoArchive } = require("./backup-archive.cjs");

const BACKUP_DIR = process.env.BACKUP_DIR || "/opt/meetzo/backups";
const RETAIN_DAYS = Math.max(3, Number(process.env.BACKUP_RETAIN_DAYS || 14));
// Optional second disk / mounted volume. A copy on the same filesystem as the
// live database survives a bad migration but not a lost VM, so operators can
// point this at an attached volume or a synced directory without changing the
// script. The manifest always says where each artefact actually landed.
const OFFSITE_DIR = process.env.BACKUP_OFFSITE_DIR || "";
const ENV_FILE = path.join(__dirname, "..", ".env");

const SOURCES = [
  {
    label: "meetzo",
    file: process.env.DB_PATH || "data/meetzo.db",
    // Profiles, likes and chat messages all live in this one file. Verifying
    // only the table that used to be listed would let a snapshot pass while
    // silently missing the rest of the database, so every table that matters is
    // checked in the copy.
    checks: [
      { table: "profiles", column: "updated_at" },
      { table: "messages", column: "timestamp" },
    ],
  },
];

const PHOTOS_DIR = process.env.PHOTOS_DIR || "data/photos";

function stampNow() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function log(msg) {
  console.log(`[backup] ${msg}`);
}

function fail(message, statusPath) {
  const record = { ok: false, error: message, at: new Date().toISOString() };
  if (statusPath) {
    try {
      fs.writeFileSync(statusPath, JSON.stringify(record, null, 2), { mode: 0o600 });
    } catch {
      /* status file is best effort; the exit code is what systemd reads */
    }
  }
  console.error(`[backup] FAILED: ${message}`);
  process.exit(1);
}

function sha256(file) {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(file, "r");
  const buffer = Buffer.alloc(1024 * 1024);
  try {
    for (;;) {
      const size = fs.readSync(fd, buffer);
      if (!size) break;
      hash.update(buffer.subarray(0, size));
    }
    return hash.digest("hex");
  } finally { fs.closeSync(fd); }
}

/** Opens a database read-only, runs a query, closes it, returns the value. */
function query(file, sql) {
  const db = new Database(file, { readonly: true });
  try {
    return db.prepare(sql).get();
  } finally {
    db.close();
  }
}

async function snapshotDatabase(source, dest) {
  const handle = new Database(source.file, { readonly: true });
  try {
    await handle.backup(dest);
  } finally {
    handle.close();
  }

  // The online backup leaves a -wal/-shm pair beside the snapshot. Checkpoint
  // and close so each set is a single self-contained file: otherwise every
  // run adds two more files that the retention sweep never matches, and a
  // restored .db without its -wal would silently be missing the newest rows.
  const snapshot = new Database(dest);
  try {
    snapshot.pragma("wal_checkpoint(TRUNCATE)");
    snapshot.close();
  } catch (err) {
    snapshot.close();
    throw new Error(`could not checkpoint ${path.basename(dest)}: ${err.message}`);
  }

  for (const stray of [`${dest}-wal`, `${dest}-shm`]) {
    try {
      fs.unlinkSync(stray);
    } catch {
      /* already gone */
    }
  }
  fs.chmodSync(dest, 0o600);
}

/**
 * A backup that cannot be opened is not a backup. Checks integrity, and that
 * the snapshot contains at least everything the live database had when the
 * snapshot started. Compared against a *pre*-copy baseline (not a post-copy
 * read), because a write landing between the copy and the check would
 * otherwise fail a perfectly good backup.
 */
function verifyDatabase(source, dest, baseline) {
  const integrity = query(dest, "PRAGMA integrity_check");
  if (!integrity || integrity.integrity_check !== "ok") {
    throw new Error(`integrity_check failed for ${path.basename(dest)}`);
  }

  const tables = source.checks.map((check, index) => {
    const snapCount = query(dest, `SELECT COUNT(*) AS c FROM ${check.table}`).c;
    if (snapCount < baseline[index].rows) {
      throw new Error(`${check.table} snapshot is short: baseline=${baseline[index].rows} snapshot=${snapCount}`);
    }
    const snapNew = query(dest, `SELECT MAX(${check.column}) AS m FROM ${check.table}`).m;
    if (baseline[index].newest && String(snapNew || "") < String(baseline[index].newest)) {
      throw new Error(`${check.table} snapshot is stale: baseline=${baseline[index].newest} snapshot=${snapNew}`);
    }
    return { table: check.table, rows: snapCount, newest: snapNew ?? null };
  });

  return { tables, bytes: fs.statSync(dest).size };
}

function readBaseline(source) {
  return source.checks.map((check) => ({
    rows: query(source.file, `SELECT COUNT(*) AS c FROM ${check.table}`).c,
    newest: query(source.file, `SELECT MAX(${check.column}) AS m FROM ${check.table}`).m,
  }));
}

function snapshotPhotos(stamp) {
  if (!fs.existsSync(PHOTOS_DIR)) return null;
  const dest = path.join(BACKUP_DIR, `photos-${stamp}.tar.gz`);
  const parent = path.dirname(PHOTOS_DIR);
  const base = path.basename(PHOTOS_DIR);
  execFileSync("tar", ["-czf", dest, "-C", parent, base], { stdio: "pipe" });
  fs.chmodSync(dest, 0o600);

  // Listing the archive proves it is readable and counts the stored files.
  // Trim/CRLF-normalize: GNU tar on Linux ends directories with "/", but the
  // Windows build of bsdtar (used for local drills) leaves a trailing "\r" on
  // every line, which made a healthy archive look short.
  const entries = inspectPhotoArchive(dest).names.filter((line) => !line.endsWith("/"));
  const liveFiles = countFiles(PHOTOS_DIR);
  if (entries.length !== liveFiles) {
    throw new Error(`photo archive holds ${entries.length} files, disk has ${liveFiles}`);
  }
  return { file: dest, entries: entries.length, bytes: fs.statSync(dest).size, sha256: sha256(dest) };
}

/**
 * The environment file is as much a part of a restorable deployment as the
 * database: without JWT_SECRET/OTP_SECRET/RAZORPAY_* the API refuses to boot or
 * silently loses payment and email delivery. It is copied 0600 into the same
 * protected directory and recorded in the manifest so a rebuild can prove it
 * has the exact file the backup was taken with.
 */
function snapshotEnv(stamp) {
  if (!fs.existsSync(ENV_FILE)) return null;
  const dest = path.join(BACKUP_DIR, `env-${stamp}.env`);
  fs.copyFileSync(ENV_FILE, dest);
  fs.chmodSync(dest, 0o600);
  return { file: dest, bytes: fs.statSync(dest).size, sha256: sha256(dest) };
}


function countFiles(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) total += countFiles(path.join(dir, entry.name));
    else if (entry.isFile() || entry.isSymbolicLink()) total += 1;
  }
  return total;
}

const ARTIFACT = /^(meetzo|chat|photos|env|manifest)-(\d{8}-\d{6})\.(db|tar\.gz|env|json)$/;

/**
 * Keeps the newest RETAIN_DAYS days of sets and never leaves fewer than three
 * complete sets, so a run of failures (or a clock jump) cannot delete every
 * copy. A "set" is every artifact that shares one timestamp: the database,
 * the photo archive and the environment file must be restored together.
 *
 * `dir` is also used for the optional offsite copy; only names matching the
 * backup pattern are touched, so anything else an operator stores there is
 * left alone.
 */
function pruneDir(dir, { sweepWal = false } = {}) {
  const sets = new Map();
  for (const file of fs.readdirSync(dir)) {
    const match = file.match(ARTIFACT);
    if (!match) continue;
    const list = sets.get(match[2]) || [];
    list.push(path.join(dir, file));
    sets.set(match[2], list);
  }

  const cutoff = Date.now() - RETAIN_DAYS * 86400_000;
  const stamps = [...sets.keys()].sort();
  const floor = new Set(stamps.slice(-3));
  let removedFiles = 0;
  let removedSets = 0;
  for (const stamp of stamps) {
    if (floor.has(stamp)) continue;
    const files = sets.get(stamp);
    const newest = Math.max(...files.map((file) => fs.statSync(file).mtimeMs));
    if (newest >= cutoff) continue;
    for (const file of files) fs.unlinkSync(file);
    removedFiles += files.length;
    removedSets += 1;
  }

  if (sweepWal) {
    // Snapshots are single-file now; sweep anything an older run may have left.
    for (const file of fs.readdirSync(dir)) {
      if (/\.(db-wal|db-shm)$/.test(file)) fs.unlinkSync(path.join(dir, file));
    }
  }

  return {
    removed: removedFiles,
    removedSets,
    remainingSets: sets.size - removedSets,
    note: removedSets === 0 && stamps.length <= 3 ? "retention floor reached" : undefined,
  };
}

function prune() {
  return pruneDir(BACKUP_DIR, { sweepWal: true });
}

/**
 * A failed run can leave a newer snapshot that the manifest does not mention;
 * the restore drill rightly refuses to trust it, turning one backup failure
 * into a second, confusing weekly alarm. Remove everything this run managed to
 * write before reporting the original error.
 */
function cleanupStamp(stamp) {
  if (!stamp) return;
  for (const dir of [BACKUP_DIR, OFFSITE_DIR].filter(Boolean)) {
    let files = [];
    try {
      files = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const file of files) {
      const match = file.match(ARTIFACT);
      if (match && match[2] === stamp) {
        for (const target of [file, `${file}-wal`, `${file}-shm`]) {
          try {
            fs.unlinkSync(path.join(dir, target));
          } catch {
            /* best effort */
          }
        }
      }
    }
  }
}

/**
 * Optional second location (attached volume, synced folder). Copies are read
 * back and hashed, so a truncated offsite artefact fails the run instead of
 * looking like a backup.
 */
function copyOffsite(artifacts) {
  if (!OFFSITE_DIR) return null;
  if (path.resolve(OFFSITE_DIR) === path.resolve(BACKUP_DIR)) {
    throw new Error("BACKUP_OFFSITE_DIR must differ from BACKUP_DIR");
  }
  fs.mkdirSync(OFFSITE_DIR, { recursive: true, mode: 0o700 });
  const copied = [];
  for (const artifact of artifacts) {
    if (!artifact || !artifact.file) continue;
    const dest = path.join(OFFSITE_DIR, path.basename(artifact.file));
    fs.copyFileSync(artifact.file, dest);
    fs.chmodSync(dest, 0o600);
    const want = artifact.sha256 || sha256(artifact.file);
    if (sha256(dest) !== want) {
      throw new Error(`offsite copy mismatch for ${path.basename(dest)}`);
    }
    copied.push({ file: dest, sha256: want });
  }
  return copied;
}

let runStamp = null;
let lockFd = null;
const lockPath = path.join(BACKUP_DIR, ".backup.lock");

async function main() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
  // Do not let overlapping manual and scheduled runs prune or overwrite
  // each other's artifacts. A stale lock requires operator inspection.
  lockFd = fs.openSync(lockPath, "wx", 0o600);
  fs.writeFileSync(lockFd, String(process.pid));
  const statusPath = path.join(BACKUP_DIR, "last-status.json");
  const stamp = stampNow();
  if (["meetzo-" + stamp + ".db", "manifest-" + stamp + ".json"].some((name) => fs.existsSync(path.join(BACKUP_DIR, name)))) {
    throw new Error("A backup already exists for this timestamp; retry in the next second");
  }
  runStamp = stamp;

  const sets = {};
  for (const source of SOURCES) {
    if (!fs.existsSync(source.file)) {
      log(`skipping ${source.label}: ${source.file} not present`);
      continue;
    }
    const baseline = readBaseline(source);
    const dest = path.join(BACKUP_DIR, `${source.label}-${stamp}.db`);
    await snapshotDatabase(source, dest);
    sets[source.label] = { file: dest, ...verifyDatabase(source, dest, baseline), sha256: sha256(dest) };
    const counted = sets[source.label].tables.map((t) => `${t.table}=${t.rows}`).join(", ");
    log(`${source.label}: ${sets[source.label].bytes} bytes, ${counted}`);
  }

  if (!Object.keys(sets).length) throw new Error("no databases were found to back up");

  const photos = snapshotPhotos(stamp);
  if (photos) log(`photos: ${photos.entries} files, ${photos.bytes} bytes`);
  const env = snapshotEnv(stamp);
  if (env) log(`env: ${env.bytes} bytes (0600)`);

  const offsite = copyOffsite([...Object.values(sets), photos, env]);
  if (offsite) log(`offsite: ${offsite.length} file(s) verified -> ${OFFSITE_DIR}`);

  const pruning = prune();
  const offsitePruning = OFFSITE_DIR ? pruneDir(OFFSITE_DIR) : null;
  const record = {
    ok: true,
    manifestVersion: 2,
    at: new Date().toISOString(),
    stamp,
    databases: sets,
    photos: photos || null,
    env: env || null,
    offsite,
    retentionDays: RETAIN_DAYS,
    pruned: pruning,
    offsitePruned: offsitePruning,
  };
  const manifest = JSON.stringify(record, null, 2);
  const writeManifest = (file) => {
    const temp = file + ".tmp";
    fs.writeFileSync(temp, manifest, { mode: 0o600 });
    fs.renameSync(temp, file);
  };
  writeManifest(path.join(BACKUP_DIR, `manifest-${stamp}.json`));
  if (OFFSITE_DIR) writeManifest(path.join(OFFSITE_DIR, `manifest-${stamp}.json`));
  writeManifest(path.join(BACKUP_DIR, "latest.json"));
  writeManifest(statusPath);
  runStamp = null;

  log(`done: ${Object.keys(sets).join(", ")}${photos ? ", photos" : ""} -> ${BACKUP_DIR}`);
}

main().catch((err) => {
  cleanupStamp(runStamp);
  if (lockFd === null) {
    console.error("[backup] Could not acquire backup lock:", err.message);
    process.exitCode = 1;
    return;
  }
  console.error("[backup] FAILED:", err && err.message ? err.message : String(err));
  try {
    fs.writeFileSync(path.join(BACKUP_DIR, "last-status.json"), JSON.stringify({
      ok: false, error: String(err?.message || err), at: new Date().toISOString(),
    }), { mode: 0o600 });
  } catch { /* exit status still reports failure */ }
  process.exitCode = 1;
}).finally(() => {
  if (lockFd !== null) {
    fs.closeSync(lockFd);
    fs.unlinkSync(lockPath);
  }
});
