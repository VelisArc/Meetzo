import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";

const originalMigrationsDir = process.env.MIGRATIONS_DIR;
const originalDbPath = process.env.DB_PATH;
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "meetzo-feature-flags-"));
const migrationsDir = path.join(tempDir, "migrations");
fs.mkdirSync(migrationsDir);
fs.copyFileSync(
  path.resolve(process.cwd(), "migrations", "0084_platform_feature_flag_seed_repair.sql"),
  path.join(migrationsDir, "0084_platform_feature_flag_seed_repair.sql"),
);
process.env.MIGRATIONS_DIR = migrationsDir;
process.env.DB_PATH = path.join(tempDir, "managed.db");
const { runMigrations } = await import("../src/migrate.js");
const { applyMigration } = await import("../src/server/migrations.js");

const schemas = [
  {
    name: "required-name schema",
    sql: `CREATE TABLE platform_feature_flags (
      key TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 0,
      rollout_percent INTEGER NOT NULL DEFAULT 0,
      rules_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL
    )`,
    insertExisting: `INSERT INTO platform_feature_flags
      (key, name, description, enabled, rollout_percent, rules_json, updated_at)
      VALUES ('circles_events', 'Custom name', 'Custom setting', 0, 37, '{}', 'preserve')`,
  },
  {
    name: "legacy schema without name",
    sql: `CREATE TABLE platform_feature_flags (
      key TEXT PRIMARY KEY,
      description TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 0,
      rollout_percent INTEGER NOT NULL DEFAULT 0,
      rules_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL
    )`,
    insertExisting: `INSERT INTO platform_feature_flags
      (key, description, enabled, rollout_percent, rules_json, updated_at)
      VALUES ('circles_events', 'Custom setting', 0, 37, '{}', 'preserve')`,
  },
];

function verifyShape(shape: (typeof schemas)[number]): void {
  const dbPath = path.join(tempDir, `${shape.name.replaceAll(" ", "-")}.db`);
  const setup = new Database(dbPath);
  setup.exec(shape.sql);
  setup.exec(shape.insertExisting);
  setup.close();

  const result = runMigrations(dbPath);
  assert.deepEqual(result.applied, ["0084_platform_feature_flag_seed_repair.sql"]);

  const migrated = new Database(dbPath, { readonly: true });
  try {
    const rows = migrated.prepare("SELECT key, description, enabled, rollout_percent, updated_at FROM platform_feature_flags").all() as Array<{
      key: string;
      description: string;
      enabled: number;
      rollout_percent: number;
      updated_at: string;
    }>;
    assert.equal(rows.length, 15, `${shape.name}: all defaults should exist`);
    const preserved = rows.find((row) => row.key === "circles_events");
    assert.equal(preserved?.description, "Custom setting", `${shape.name}: existing policy should win`);
    assert.equal(preserved?.enabled, 0, `${shape.name}: migration must not re-enable an admin-disabled flag`);
    assert.equal(preserved?.rollout_percent, 37, `${shape.name}: migration must preserve rollout settings`);
    assert.equal(preserved?.updated_at, "preserve", `${shape.name}: migration must preserve its audit timestamp`);

    const optional = migrated.prepare(
      "SELECT key, enabled FROM platform_feature_flags WHERE key IN ('chat_translation', 'voice_transcription')",
    ).all() as Array<{ key: string; enabled: number }>;
    assert.equal(optional.length, 2);
    assert.ok(optional.every((row) => row.enabled === 0), "provider-backed features should stay opt-in");

    if (shape.name === "required-name schema") {
      const names = migrated.prepare("SELECT name FROM platform_feature_flags").all() as Array<{ name: string }>;
      assert.ok(names.every((row) => Boolean(row.name.trim())), "flag names must be populated");
    }
  } finally {
    migrated.close();
  }

  const rerun = runMigrations(dbPath);
  assert.deepEqual(rerun.applied, []);
  assert.deepEqual(rerun.skipped, ["0084_platform_feature_flag_seed_repair.sql"]);
}

try {
  for (const shape of schemas) verifyShape(shape);
  const managedSetup = new Database(process.env.DB_PATH!);
  managedSetup.exec(schemas[0].sql);
  managedSetup.exec(schemas[0].insertExisting);
  managedSetup.exec(`CREATE TABLE _cf_migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT DEFAULT (datetime('now'))
  )`);
  managedSetup.close();

  assert.equal(applyMigration("0084_platform_feature_flag_seed_repair.sql").success, true);
  assert.equal(applyMigration("0084_platform_feature_flag_seed_repair.sql").success, true);
  const managedResult = new Database(process.env.DB_PATH!, { readonly: true });
  try {
    const rows = managedResult.prepare("SELECT key, description, enabled, rollout_percent FROM platform_feature_flags").all() as Array<{
      key: string;
      description: string;
      enabled: number;
      rollout_percent: number;
    }>;
    assert.equal(rows.length, 15, "the manual migration manager should seed every flag once");
    assert.deepEqual(rows.find((row) => row.key === "circles_events"), {
      key: "circles_events",
      description: "Custom setting",
      enabled: 0,
      rollout_percent: 37,
    }, "manual migration application must preserve existing policy");
    const migrationRow = managedResult.prepare("SELECT COUNT(*) AS count FROM _cf_migrations WHERE name = ?")
      .get("0084_platform_feature_flag_seed_repair.sql") as { count: number } | undefined;
    assert.equal(migrationRow?.count, 1);
  } finally {
    managedResult.close();
  }

  console.log("feature-flag migration: both schema generations, both runners, preserved policy and idempotency passed");
} finally {
  if (originalMigrationsDir === undefined) delete process.env.MIGRATIONS_DIR;
  else process.env.MIGRATIONS_DIR = originalMigrationsDir;
  if (originalDbPath === undefined) delete process.env.DB_PATH;
  else process.env.DB_PATH = originalDbPath;
  fs.rmSync(tempDir, { recursive: true, force: true });
}
