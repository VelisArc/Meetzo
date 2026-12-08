import { getDB } from "./env.js";

export const DEVELOPER_API_USAGE_RETENTION_DAYS = 90;
const CLEANUP_INTERVAL_MS = 6 * 60 * 60_000;
let nextCleanupAt = 0;

/** Aggregate one API response without recording request contents or caller IPs. */
export async function recordDeveloperApiUsage(keyId: string, endpoint: string, statusCode: number): Promise<void> {
  const requestedAt = new Date().toISOString();
  await getDB().prepare(`
    INSERT INTO developer_api_usage_daily
      (key_id, usage_date, endpoint, status_code, request_count, last_request_at)
    VALUES (?, ?, ?, ?, 1, ?)
    ON CONFLICT(key_id, usage_date, endpoint, status_code) DO UPDATE SET
      request_count = developer_api_usage_daily.request_count + 1,
      last_request_at = MAX(developer_api_usage_daily.last_request_at, excluded.last_request_at)
  `).bind(keyId, requestedAt.slice(0, 10), endpoint, statusCode, requestedAt).run();
}

/** Purge history beyond its retention window on the recurring ecosystem worker. */
export async function purgeExpiredDeveloperApiUsage(now = Date.now()): Promise<{ count: number; degraded: boolean }> {
  if (now < nextCleanupAt) return { count: 0, degraded: false };
  nextCleanupAt = now + CLEANUP_INTERVAL_MS;
  const cutoff = new Date(now - (DEVELOPER_API_USAGE_RETENTION_DAYS - 1) * 24 * 60 * 60_000)
    .toISOString().slice(0, 10);
  try {
    const result = await getDB().prepare("DELETE FROM developer_api_usage_daily WHERE usage_date < ?")
      .bind(cutoff).run();
    return { count: Number(result.meta?.changes ?? 0), degraded: false };
  } catch {
    nextCleanupAt = 0;
    return { count: 0, degraded: true };
  }
}
