import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { config } from "./config.js";
import { seedPlatformFeatureFlags } from "./platformFeatureFlags.js";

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
          if (
            file === "0083_saved_search_filters.sql" ||
            file === "0135_schema_reconciliation.sql" ||
            file === "0136_missing_schema_repair.sql"
          ) {
            // These repair migrations run against databases created by several
            // schema generations. SQLite has no ADD COLUMN IF NOT EXISTS, so
            // skip only ALTERs whose column is already present in that live
            // schema; all missing fields and other statements still run.
            const strippedSql = sql.replace(/^\s*--.*$/gm, "");
            for (const rawStatement of strippedSql.split(";")) {
              const statement = rawStatement.trim();
              if (!statement) continue;
              const normalized = statement;

              const addColumn = normalized.match(
                /^ALTER\s+TABLE\s+"?([A-Za-z_][A-Za-z0-9_]*)"?\s+ADD\s+COLUMN\s+"?([A-Za-z_][A-Za-z0-9_]*)"?/i,
              );
              if (addColumn) {
                const [, table, column] = addColumn;
                const columns = db.pragma(`table_info("${table}")`) as Array<{ name: string }>;
                if (columns.some((item) => item.name === column)) continue;
              }

              if (/^UPDATE\s+experiment_results\s+SET\s+mean\s*=\s*value\b/i.test(normalized)) {
                const columns = db.pragma("table_info(experiment_results)") as Array<{ name: string }>;
                if (!columns.some((item) => item.name === "value")) continue;
              }

              db.exec(`${statement};`);
            }
          } else if (file === "0084_platform_feature_flag_seed_repair.sql") {
            seedPlatformFeatureFlags(db);
          } else {
            // Production databases from earlier schema generations may already
            // hold legacy feature_flags (is_active) or trust_scores (score)
            // tables; add the indexed columns before those expansion files
            // execute CREATE INDEX IF NOT EXISTS against them.
            if (file === "0107_advanced_ecosystem.sql") {
              const cols = db.pragma("table_info(feature_flags)") as Array<{ name: string }>;
              if (cols.length > 0 && !cols.some((c) => c.name === "enabled")) {
                db.exec("ALTER TABLE feature_flags ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1;");
              }
            } else if (file === "0108_social_proof.sql") {
              const cols = db.pragma("table_info(trust_scores)") as Array<{ name: string }>;
              if (cols.length > 0 && !cols.some((c) => c.name === "overall_score")) {
                db.exec("ALTER TABLE trust_scores ADD COLUMN overall_score INTEGER NOT NULL DEFAULT 0;");
              }
            }
            db.exec(sql);
          }
          // Preserve platform assignments written by releases that shared
          // the admin A/B table. Clean installs have no legacy `variant`
          // column, so they simply start with the separate platform table.
          if (file === "0082_platform_experiment_assignments.sql") {
            const columns = db.pragma("table_info(experiment_assignments)") as Array<{ name: string }>;
            if (columns.some((column) => column.name === "variant_id")) {
              db.exec(`
                INSERT OR IGNORE INTO platform_experiment_assignments (experiment_id, uid, variant, assigned_at)
                SELECT old.experiment_id, old.uid, old.variant_id, old.assigned_at
                FROM experiment_assignments AS old
                JOIN platform_experiments AS experiment ON experiment.id = old.experiment_id
                WHERE old.variant_id IS NOT NULL AND trim(old.variant_id) <> '';
              `);
            }
          }
          if (file === "0081_admin_feature_flags.sql") {
            const columns = db.pragma("table_info(feature_flags)") as Array<{ name: string }>;
            if (columns.some((column) => column.name === "key")) {
              const rows = db.prepare("SELECT * FROM feature_flags").all() as Array<Record<string, unknown>>;
              const insert = db.prepare(`
                INSERT OR IGNORE INTO admin_feature_flags (
                  key, name, description, category, type, default_value_json,
                  targeting_rules_json, variants_json, dependencies_json, conflicts_json,
                  is_active, is_archived, owner_uid, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              `);
              for (const row of rows) {
                const key = String(row.key || row.feature_key || row.id || "").trim();
                if (!key) continue;
                const enabled = Number(row.enabled ?? 1) ? 1 : 0;
                const rollout = Number(row.rollout_percent ?? row.rollout_percentage ?? 100);
                insert.run(
                  key,
                  String(row.name || key),
                  row.description == null ? null : String(row.description),
                  String(row.category || "experimental"),
                  String(row.type || "boolean"),
                  String(row.default_value_json ?? JSON.stringify(Boolean(enabled))),
                  String(row.targeting_rules_json || row.rules_json || JSON.stringify({ rollout_percent: rollout })),
                  String(row.variants_json || "[]"),
                  String(row.dependencies_json || "[]"),
                  String(row.conflicts_json || "[]"),
                  Number(row.is_active ?? enabled) ? 1 : 0,
                  Number(row.is_archived ?? 0) ? 1 : 0,
                  row.owner_uid == null ? null : String(row.owner_uid),
                  String(row.created_at || new Date().toISOString()),
                  String(row.updated_at || new Date().toISOString()),
                );
              }
            }
          }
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
