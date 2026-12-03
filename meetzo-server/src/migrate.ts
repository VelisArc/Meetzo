import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { config } from "./config.js";

export interface MigrationSummary {
  applied: string[];
  skipped: string[];
}

/**
 * Applies pending SQL migrations from the migrations directory, in filename
 * order. Idempotent: already-applied files recorded in `_cf_migrations` are
 * skipped. Throws on the first failing migration so callers decide whether to
 * abort (boot) or report (CLI).
 */
export function runMigrations(dbPath: string = config.dbPath): MigrationSummary {
  const migrationsDir = path.resolve(process.env.MIGRATIONS_DIR || config.migrationsDir);

  const db = new Database(dbPath);
  try {
    db.pragma("journal_mode = WAL");
    db.pragma("synchronous = NORMAL");
    db.pragma("busy_timeout = 5000");
    db.pragma("foreign_keys = ON");

    db.exec(`
      CREATE TABLE IF NOT EXISTS _cf_migrations (
        name TEXT PRIMARY KEY,
        applied_at TEXT DEFAULT (datetime('now'))
      );
    `);

    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    const applied: string[] = [];
    const skipped: string[] = [];

    for (const file of files) {
      const already = db.prepare("SELECT 1 FROM _cf_migrations WHERE name = ?").get(file);
      if (already) {
        skipped.push(file);
        continue;
      }
      const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
      try {
        // Atomic per file: a failure halfway through DDL used to leave the
        // schema skewed while the file stayed unrecorded, so every later boot
        // re-ran it and died at the same statement. Roll the whole file back
        // (SQLite DDL is transactional) and record it only on full success.
        const apply = db.transaction(() => {
          db.exec(sql);
          // Some older SQL files record their own migration name. Keep the
          // runner compatible with both styles without failing on a duplicate.
          db.prepare("INSERT OR IGNORE INTO _cf_migrations (name) VALUES (?)").run(file);
        });
        apply();
        applied.push(file);
      } catch (e) {
        throw new Error(`Failed migration ${file}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    return { applied, skipped };
  } finally {
    db.close();
  }
}

/**
 * Names of migration files not yet recorded in `_cf_migrations`.
 *
 * `/internal/config` used to answer `migrationsApplied: true` unconditionally,
 * which is indistinguishable from a deploy that booted with AUTO_MIGRATE off
 * and never ran the newest SQL. Operators can now see the gap before a query
 * starts failing.
 */
export function listPendingMigrations(dbPath: string = config.dbPath): string[] {
  const migrationsDir = path.resolve(process.env.MIGRATIONS_DIR || config.migrationsDir);
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
  const db = new Database(dbPath, { readonly: true });
  try {
    const applied = new Set(
      db.prepare("SELECT name FROM _cf_migrations").all()
        .map((row) => String((row as { name: string }).name)),
    );
    return files.filter((file) => !applied.has(file));
  } finally {
    db.close();
  }
}
