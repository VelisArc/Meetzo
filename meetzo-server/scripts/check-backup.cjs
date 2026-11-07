#!/usr/bin/env node
"use strict";

/**
 * Backup freshness and integrity gate (`npm run check:backup`).
 *
 * The backup unit only fails when the script itself fails. It cannot notice
 * that the timer stopped firing, that an operator deleted a file, or that the
 * manifest points at a snapshot that is no longer on disk. This check runs on
 * its own daily timer, reads the manifest, re-hashes every artefact and exits
 * non-zero so systemd's OnFailure alert reaches the operator before the
 * retention window has pruned the last good copy.
 *
 * Env: BACKUP_DIR, BACKUP_MAX_AGE_HOURS (default 30)
 */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const BACKUP_DIR = process.env.BACKUP_DIR || "/opt/meetzo/backups";
const MAX_AGE_HOURS = Math.max(6, Number(process.env.BACKUP_MAX_AGE_HOURS || 30));

const failures = [];
const pass = (name, detail) => console.log(`PASS  ${name}${detail ? ` — ${detail}` : ""}`);
const fail = (name, detail) => {
  failures.push(name);
  console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
};
const sha256 = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

function readManifest() {
  try {
    return JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, "latest.json"), "utf8"));
  } catch {
    return null;
  }
}

function checkArtefact(label, entry, checkSha = true) {
  if (!entry || !entry.file) {
    fail(`${label} recorded in manifest`, "no manifest entry");
    return;
  }
  const file = path.join(BACKUP_DIR, path.basename(entry.file));
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    fail(`${label} exists`, file);
    return;
  }
  if (!stat.isFile() || stat.size === 0) {
    fail(`${label} exists`, `${file} is empty or not a file`);
    return;
  }
  if (entry.bytes && stat.size !== entry.bytes) {
    fail(`${label} size`, `manifest=${entry.bytes} disk=${stat.size}`);
    return;
  }
  if (checkSha && entry.sha256) {
    const actual = sha256(file);
    if (actual !== entry.sha256) {
      fail(`${label} checksum`, `${actual.slice(0, 16)}… != ${entry.sha256.slice(0, 16)}…`);
      return;
    }
  }
  pass(`${label} intact`, `${(stat.size / 1024).toFixed(0)} KB${entry.sha256 ? `, sha ${entry.sha256.slice(0, 12)}…` : ""}`);
}

function main() {
  const manifest = readManifest();
  if (!manifest) {
    fail("manifest readable", path.join(BACKUP_DIR, "latest.json"));
    return finish();
  }
  if (manifest.ok !== true) {
    fail("last backup succeeded", manifest.error || "manifest says ok=false");
    return finish();
  }
  pass("last backup succeeded", manifest.stamp || manifest.at || "");

  const ageHours = (Date.now() - Date.parse(manifest.at)) / 3_600_000;
  if (!Number.isFinite(ageHours) || ageHours < 0) {
    fail("backup age", "manifest has no usable timestamp");
  } else if (ageHours > MAX_AGE_HOURS) {
    fail("backup age", `${ageHours.toFixed(1)}h > ${MAX_AGE_HOURS}h — a scheduled run was missed`);
  } else {
    pass("backup age", `${ageHours.toFixed(1)}h (limit ${MAX_AGE_HOURS}h)`);
  }

  const databases = Object.entries(manifest.databases || {});
  if (databases.length === 0) fail("manifest lists a database", "no databases recorded");
  for (const [label, entry] of databases) {
    checkArtefact(`database ${label}`, entry);
  }

  // A failed run that left a newer snapshot behind must not be mistaken for a
  // good backup. The backup script cleans these up itself; this catches files
  // left by an interrupted process (SIGKILL, power loss).
  const newestDb = fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => /^meetzo-\d{8}-\d{6}\.db$/.test(f))
    .sort()
    .pop();
  const manifestDb = databases[0]?.[1]?.file ? path.basename(databases[0][1].file) : null;
  if (newestDb && manifestDb && newestDb !== manifestDb) {
    fail("newest snapshot is the manifest one", `${newestDb} is newer than ${manifestDb} (did a run die mid-way?)`);
  }
  if (manifest.photos) checkArtefact("photo archive", manifest.photos);
  if (manifest.env) checkArtefact("environment file", manifest.env);

  for (const item of manifest.offsite || []) {
    const entry = typeof item === "string" ? { file: item } : item;
    const file = entry.file;
    if (!file) continue;
    try {
      const stat = fs.statSync(file);
      if (!stat.size) fail("offsite copy", `${file} is empty`);
      else if (entry.sha256 && sha256(file) !== entry.sha256) fail("offsite copy", `${file} checksum mismatch`);
      else pass("offsite copy intact", `${path.basename(file)} (${(stat.size / 1024).toFixed(0)} KB)`);
    } catch {
      fail("offsite copy exists", file);
    }
  }

  finish();
}

function finish() {
  if (failures.length) {
    console.error(`\nbackup check failed: ${failures.length} problem(s)`);
    process.exit(1);
  }
  console.log("\nbackup is healthy");
  process.exit(0);
}

main();
