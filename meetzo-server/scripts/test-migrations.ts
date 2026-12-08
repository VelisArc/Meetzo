/**
 * Migration-chain regression coverage.
 *
 * The production database is built by applying every file in `migrations/` in
 * filename order, so a single broken migration silently blocks every deploy
 * after it. Duplicate numeric prefixes are intentional in this repository
 * (several expansions landed in parallel) and the runner orders by full
 * filename, but a duplicate *filename*, a syntax error, or a statement that
 * only works on an already-populated schema is not.
 *
 * This suite:
 *   1. applies the complete chain to an empty throwaway database;
 *   2. re-runs it and asserts the second pass is a no-op (idempotency);
 *   3. asserts SQLite reports `integrity_check = ok` and no foreign-key
 *      violations;
 *   4. asserts `listPendingMigrations()` is empty afterwards.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";

const tempDir = mkdtempSync(join(tmpdir(), "meetzo-migrations-"));
const dbPath = join(tempDir, "test.sqlite");
const previousDbPath = process.env.DB_PATH;
process.env.DB_PATH = dbPath;

try {
  const { runMigrations, listPendingMigrations } = await import("../src/migrate.js");

  const migrationCount = readdirSync(join(import.meta.dirname, "..", "migrations"))
    .filter((file) => file.endsWith(".sql")).length;
  assert.ok(migrationCount > 0, "expected at least one migration file");

  const first = runMigrations(dbPath);
  assert.equal(first.skipped.length, 0, "a fresh database must not skip migrations");
  assert.equal(first.applied.length, migrationCount, "every migration must apply exactly once");

  const second = runMigrations(dbPath);
  assert.equal(second.applied.length, 0, "the second pass must be a no-op");
  assert.equal(second.skipped.length, migrationCount, "the second pass must skip every migration");

  const db = new Database(dbPath, { readonly: true });
  try {
    assert.equal(db.pragma("integrity_check", { simple: true }), "ok", "integrity_check failed");
    const fkViolations = db.pragma("foreign_key_check") as unknown[];
    assert.equal(fkViolations.length, 0, "foreign_key_check reported violations");

    const recorded = db.prepare("SELECT COUNT(*) AS count FROM _cf_migrations").get() as { count: number };
    assert.equal(recorded.count, migrationCount, "_cf_migrations must record every applied file");
  } finally {
    db.close();
  }

  assert.deepEqual(listPendingMigrations(dbPath), [], "no migration may remain pending");

  console.log(`migrations ok: ${migrationCount} files applied, idempotent, integrity ok`);
} finally {
  if (previousDbPath === undefined) delete process.env.DB_PATH;
  else process.env.DB_PATH = previousDbPath;
  rmSync(tempDir, { recursive: true, force: true });
}
