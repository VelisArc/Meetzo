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

const BACKUP_DIR = process.env.BACKUP_DIR || "/opt/meetzo/backups";
const RETAIN_DAYS = Math.max(3, Number(process.env.BACKUP_RETAIN_DAYS || 14));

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
  hash.update(fs.readFileSync(file));
  return hash.digest("hex");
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
  const listing = execFileSync("tar", ["-tzf", dest], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const entries = listing.split("\n").filter((line) => line && !line.endsWith("/"));
  const liveFiles = countFiles(PHOTOS_DIR);
  if (entries.length !== liveFiles) {
    throw new Error(`photo archive holds ${entries.length} files, disk has ${liveFiles}`);
  }
  return { file: dest, entries: entries.length, bytes: fs.statSync(dest).size };
}

function countFiles(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) total += countFiles(path.join(dir, entry.name));
    else if (entry.isFile()) total += 1;
  }
  return total;
}

/**
 * Keeps the newest RETAIN_DAYS days of sets and never leaves the directory
 * with fewer than three, so a run of failures cannot delete every copy.
 */
function prune() {
  const cutoff = Date.now() - RETAIN_DAYS * 86400_000;
  // "chat-" stays in the pattern even though nothing writes one any more: the
  // sets from the old two-database layout have to remain matchable or they sit
  // in the backup directory forever and never count toward retention.
  const files = fs.readdirSync(BACKUP_DIR).filter((f) => /^(meetzo|chat|photos)-\d{8}-\d{6}\.(db|tar\.gz)$/.test(f));
  const doomed = [];
  for (const file of files) {
    const full = path.join(BACKUP_DIR, file);
    if (fs.statSync(full).mtimeMs < cutoff) doomed.push(full);
  }
  const remaining = files.length - doomed.length;
  if (remaining < 3) return { removed: 0, note: `retention floor reached (remaining=${remaining})` };
  for (const full of doomed) fs.unlinkSync(full);

  // Snapshots are single-file now; sweep anything an older run may have left.
  for (const file of fs.readdirSync(BACKUP_DIR)) {
    if (/^.*\.(db-wal|db-shm)$/.test(file)) fs.unlinkSync(path.join(BACKUP_DIR, file));
  }

  return { removed: doomed.length, remaining };
}

async function main() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
  const statusPath = path.join(BACKUP_DIR, "last-status.json");
  const stamp = stampNow();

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

  if (!Object.keys(sets).length) fail("no databases were found to back up", statusPath);

  const photos = snapshotPhotos(stamp);
  if (photos) log(`photos: ${photos.entries} files, ${photos.bytes} bytes`);

  const pruning = prune();
  const record = {
    ok: true,
    at: new Date().toISOString(),
    stamp,
    databases: sets,
    photos: photos || null,
    retentionDays: RETAIN_DAYS,
    pruned: pruning,
  };
  fs.writeFileSync(statusPath, JSON.stringify(record, null, 2), { mode: 0o600 });
  fs.writeFileSync(path.join(BACKUP_DIR, "latest.json"), JSON.stringify(record, null, 2), { mode: 0o600 });

  log(`done: ${Object.keys(sets).join(", ")}${photos ? ", photos" : ""} -> ${BACKUP_DIR}`);
}

main().catch((err) => fail(err && err.message ? err.message : String(err), path.join(BACKUP_DIR, "last-status.json")));
