import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");
const migrationsDir = path.resolve(process.env.MIGRATIONS_DIR || path.join(root, "migrations"));

async function main(): Promise<void> {
  const dbPath = process.env.DB_PATH || path.join(root, "data", "meetzo.db");
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("busy_timeout = 5000");
  db.pragma("foreign_keys = ON");

  // Ensure migrations table exists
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

  let applied = 0;
  let skipped = 0;

  for (const file of files) {
    const already = db.prepare("SELECT 1 FROM _cf_migrations WHERE name = ?").get(file);
    if (already) {
      skipped++;
      continue;
    }
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    try {
      db.exec(sql);
      db.prepare("INSERT INTO _cf_migrations (name) VALUES (?)").run(file);
      applied++;
      console.log(`Applied: ${file}`);
    } catch (e) {
      console.error(`Failed migration ${file}:`, e);
      process.exitCode = 1;
      break;
    }
  }

  console.log(`Done. Applied: ${applied}, Skipped: ${skipped}`);
  db.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});