import { getDB } from "./env.js";

export const EXPORT_LIFETIME_MS = 7 * 24 * 60 * 60_000;

/** Legacy requests did not always record an expiry. Invalid dates fail closed. */
export function exportExpiresAt(expiresAt: unknown, createdAt: unknown): number {
  if (typeof expiresAt === "string" && expiresAt.length > 0) return Date.parse(expiresAt);
  return typeof createdAt === "string" ? Date.parse(createdAt) + EXPORT_LIFETIME_MS : NaN;
}

export function isExportExpired(expiresAt: unknown, createdAt: unknown, now = Date.now()): boolean {
  const expiry = exportExpiresAt(expiresAt, createdAt);
  return !Number.isFinite(expiry) || expiry <= now;
}

/** Keep request history while disabling expired downloads. Work is bounded per sweep. */
export async function processExportExpiry(now: number): Promise<{ count: number; degraded: boolean }> {
  const db = getDB();
  const result = await db.prepare(`UPDATE data_export_requests SET status='expired',file_key=NULL,updated_at=?
    WHERE id IN (SELECT id FROM data_export_requests WHERE status='completed' AND
      (julianday(COALESCE(NULLIF(expires_at,''), datetime(created_at,'+7 days'))) IS NULL OR
       julianday(COALESCE(NULLIF(expires_at,''), datetime(created_at,'+7 days'))) <= julianday(?))
      ORDER BY created_at LIMIT 100)`)
    .bind(new Date(now).toISOString(), new Date(now).toISOString()).run();
  return { count: Number(result.meta?.changes || 0), degraded: false };
}
