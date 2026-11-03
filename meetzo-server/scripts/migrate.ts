import "dotenv/config";
import { runMigrations } from "../src/migrate.js";

try {
  const { applied, skipped } = runMigrations();
  for (const file of applied) console.log(`Applied: ${file}`);
  console.log(`Done. Applied: ${applied.length}, Skipped: ${skipped.length}`);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
