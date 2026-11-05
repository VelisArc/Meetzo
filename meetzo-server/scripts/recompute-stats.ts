/**
 * Rebuilds profile_stats from the event tables: `npm run stats:recompute`.
 *
 * The API refreshes the table at boot, so this exists for two other cases: a
 * backfill after a migration, and a scheduled run once the pool is big enough
 * that boot-time alone goes stale between deploys. It is idempotent and derived
 * — running it twice changes nothing, and deleting the table loses no data that
 * is not still in swipes / likes / matches / profile_views.
 */
import "dotenv/config";
import { initEnv, getDB, closeDB } from "../src/server/env.js";
import { recomputeProfileStats } from "../src/server/stats.js";

async function main(): Promise<void> {
  await initEnv();
  const startedAt = Date.now();
  const summary = await recomputeProfileStats(getDB());
  console.log(
    `profile_stats rebuilt: ${summary.profiles} profiles, ` +
    `${summary.swipes} inbound swipe events, ${summary.tookMs}ms ` +
    `(total ${Date.now() - startedAt}ms with startup)`,
  );
}

main()
  .catch((err) => {
    console.error("stats recompute failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => {
    try { closeDB(); } catch { /* already closed */ }
  });
