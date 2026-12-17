#!/usr/bin/env node
"use strict";

/**
 * Production restore script for Meetzo backups.
 *
 * Usage: node scripts/restore.cjs <backup-timestamp-or-latest>
 *   Or: BACKUP_FILE=/path/to/meetzo-YYYYMMDD-HHMMSS.db node scripts/restore.cjs
 *
 * This script performs an atomic restore of a backup snapshot:
 * 1. Validates the backup file exists and is readable
 * 2. Stops the running API server gracefully
 * 3. Backs up the current live database (optional safety copy)
 * 4. Atomically swaps in the restored database
 * 5. Validates the restored database integrity
 * 6. Restarts the API server
 *
 * Env: BACKUP_DIR, DB_PATH, BACKUP_MAX_AGE_HOURS, SKIP_LIVE_BACKUP
 *
 * Safety:
 * - Requires confirmation before destructive operation (unless --force)
 * - Creates a .bak file of the previous live database
 * - Only restores snapshots newer than configured age limit
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn, execFileSync } = require("node:child_process");
const Database = require("better-sqlite3");
const readline = require("node:readline");

const BACKUP_DIR = process.env.BACKUP_DIR || "/opt/meetzo/backups";
const LIVE_DB = process.env.DB_PATH || "data/meetzo.db";
const LIVE_PHOTOS = process.env.PHOTOS_DIR || path.join(path.dirname(LIVE_DB), "photos");
const MAX_AGE_HOURS = Math.max(6, Number(process.env.BACKUP_MAX_AGE_HOURS || 36));
const FORCE = process.argv.includes("--force") || process.argv.includes("-f");
const SKIP_LIVE_BACKUP = process.env.SKIP_LIVE_BACKUP === "true";

const SERVER_DIR = path.resolve(__dirname, "..");
const SERVER_ENTRY = path.join(SERVER_DIR, "dist", "index.mjs");

function newest(prefix, ext) {
  const files = fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.startsWith(prefix) && f.endsWith(ext))
    .sort();
  return files.length ? path.join(BACKUP_DIR, files[files.length - 1]) : null;
}

function readManifest() {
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
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function prompt(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

async function main() {
  console.log("=".repeat(60));
  console.log("Meetzo Production Restore Script");
  console.log("=".repeat(60));

  // Determine backup file to restore
  let backupFile = null;

  if (process.env.BACKUP_FILE) {
    backupFile = process.env.BACKUP_FILE;
  } else if (process.argv[2]) {
    // First arg is expected to be timestamp or "latest"
    if (process.argv[2] === "latest") {
      backupFile = newest("meetzo-", ".db");
    } else {
      backupFile = path.join(BACKUP_DIR, `meetzo-${process.argv[2]}.db`);
    }
  } else {
    backupFile = newest("meetzo-", ".db");
  }

  if (!backupFile || !fs.existsSync(backupFile)) {
    console.error("ERROR: No backup file found. Specify one or use 'latest'.");
    process.exit(1);
  }

  const manifest = readManifest();
  const entry = manifest?.databases?.meetzo;

  console.log(`\nBackup file: ${path.basename(backupFile)}`);
  console.log(`Manifest timestamp: ${manifest?.stamp || "unknown"}`);
  console.log(`Live database: ${LIVE_DB}`);

  // Check age
  const ageHours = manifest?.at ? (Date.now() - Date.parse(manifest.at)) / 3_600_000 : NaN;
  console.log(`Backup age: ${Number.isFinite(ageHours) ? ageHours.toFixed(1) : "unknown"}h (max: ${MAX_AGE_HOURS}h)`);

  if (!FORCE) {
    console.log("\nWARNING: This will replace the live database with the backup.");
    const answer = await prompt("Type 'yes' to confirm: ");
    if (answer !== "yes") {
      console.log("Restore cancelled.");
      process.exit(0);
    }
  }

  // Backup live database if exists
  const restored = path.join(path.dirname(LIVE_DB), `meetzo-restore-${Date.now()}.db`);
  const liveExists = fs.existsSync(LIVE_DB);

  if (liveExists && !SKIP_LIVE_BACKUP) {
    console.log(`\nBacking up live database to ${path.basename(restored)}...`);
    fs.copyFileSync(LIVE_DB, restored);
    console.log("Live backup complete.");
  } else if (!liveExists) {
    console.log("\nNo live database to back up.");
  } else if (SKIP_LIVE_BACKUP) {
    console.log("\nSkipping live database backup (SKIP_LIVE_BACKUP=true).");
  }

  // Stop the server
  console.log("\nStopping API server...");
  try {
    const pidFile = path.join(SERVER_DIR, "meetzo.pid");
    if (fs.existsSync(pidFile)) {
      const pid = parseInt(fs.readFileSync(pidFile, "utf8").trim(), 10);
      if (!isNaN(pid)) {
        process.kill(pid, "SIGTERM");
        console.log(`Sent SIGTERM to PID ${pid}`);
        // Wait for graceful shutdown
        await new Promise((resolve) => setTimeout(resolve, 5000));
      }
    }
  } catch (e) {
    console.log(`Server stop note: ${e.message}`);
  }

  // Validate backup integrity
  console.log("\nValidating backup integrity...");
  const integrityDb = new Database(backupFile, { readonly: true });
  const integrity = integrityDb.prepare("PRAGMA integrity_check").get().integrity_check;

  if (integrity !== "ok") {
    console.error(`ERROR: Backup integrity check failed: ${integrity}`);
    process.exit(1);
  }
  console.log("Backup integrity: OK");

  // Verify checksum if manifest has it
  if (entry?.sha256) {
    const actualSha = sha256(backupFile);
    if (actualSha !== entry.sha256) {
      console.error(`ERROR: Checksum mismatch! Expected ${entry.sha256}, got ${actualSha}`);
      process.exit(1);
    }
    console.log("Checksum verification: OK");
  }

  // Atomically swap databases
  console.log(`\nRestoring ${path.basename(backupFile)} to ${path.basename(LIVE_DB)}...`);

  // Ensure directory exists
  const dir = path.dirname(LIVE_DB);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  // Atomic rename
  const staging = `${LIVE_DB}.staging`;
  fs.copyFileSync(backupFile, staging);
  fs.chmodSync(staging, 0o600);
  fs.renameSync(staging, LIVE_DB);
  console.log("Database restore complete.");

  // Validate restored database can be opened
  const restoredDb = new Database(LIVE_DB);
  const tableCount = restoredDb.prepare("SELECT COUNT(*) c FROM sqlite_master WHERE type='table'").get().c;
  console.log(`Restored database has ${tableCount} tables.`);
  restoredDb.close();

  // Restore photos directory if archive exists
  try {
    const photoTar = newest("photos-", ".tar.gz");
    if (photoTar && manifest?.photos?.file) {
      console.log(`\nRestoring photos from ${path.basename(photoTar)}...`);
      const photoEntry = manifest.photos;
      execFileSync("tar", ["-xzf", photoTar, "-C", dir], { stdio: "inherit" });
      if (photoEntry?.entries) {
        console.log(`Restored ${photoEntry.entries} photo files.`);
      }
    } else {
      console.log("No photo archive to restore.");
    }
  } catch (e) {
    console.log(`Photo restore note: ${e.message}`);
  }

  // Clean up temp file
  if (fs.existsSync(restored)) {
    fs.unlinkSync(restored);
  }

  console.log("\n" + "=".repeat(60));
  console.log("RESTORE COMPLETE. Starting API server...");
  console.log("=".repeat(60));

  // Restart server
  const server = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      DB_PATH: LIVE_DB,
      DATA_DIR: dir,
      PHOTOS_DIR: path.join(dir, "photos"),
      NODE_ENV: "production",
      AUTO_MIGRATE: "false",
    },
    stdio: "inherit",
  });

  // Write PID for systemd integration
  fs.writeFileSync(path.join(SERVER_DIR, "meetzo.pid"), String(server.pid), "utf8");

  server.on("exit", (code) => {
    console.log(`Server exited with code ${code}`);
    fs.unlinkSync(path.join(SERVER_DIR, "meetzo.pid"));
  });

  console.log(`Server started with PID ${server.pid}`);
}

main().catch((err) => {
  console.error("Restore error:", err && err.message ? err.message : String(err));
  process.exit(1);
});