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
        db.exec(sql);
        db.prepare("INSERT INTO _cf_migrations (name) VALUES (?)").run(file);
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
