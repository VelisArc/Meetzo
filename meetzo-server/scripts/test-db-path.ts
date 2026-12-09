import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const tempRoot = mkdtempSync(path.join(os.tmpdir(), "meetzo-db-path-"));
const dataDir = path.join(tempRoot, "not-created-yet", "data");
const dbPath = path.join(dataDir, "meetzo.db");
const previousDataDir = process.env.DATA_DIR;
const previousDbPath = process.env.DB_PATH;
let closeDatabase: (() => void) | undefined;

try {
  process.env.DATA_DIR = dataDir;
  process.env.DB_PATH = dbPath;

  // Import after setting the path: config is evaluated once at module load.
  const { closeDB, getDB } = await import("../src/server/env.js");
  closeDatabase = closeDB;
  const database = getDB();

  assert.ok(existsSync(dataDir), "getDB creates a missing data directory");
  assert.ok(existsSync(dbPath), "getDB opens the configured SQLite file");
  assert.equal(database.raw.pragma("quick_check", { simple: true }), "ok");
  console.log("db-path: lazy getDB creates missing directories before opening SQLite");
} finally {
  closeDatabase?.();
  if (previousDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = previousDataDir;
  if (previousDbPath === undefined) delete process.env.DB_PATH;
  else process.env.DB_PATH = previousDbPath;
  rmSync(tempRoot, { recursive: true, force: true });
}
