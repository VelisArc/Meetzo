export const SELF_REACTIVATION_DAYS = 30;
export const ACCOUNT_RETENTION_DAYS = 180;
export const DAY_MS = 86_400_000;

export function canSelfReactivate(requestedAt: unknown, now = Date.now()): boolean {
  const requested = Date.parse(String(requestedAt));
  return Number.isFinite(requested) && now >= requested && now < requested + SELF_REACTIVATION_DAYS * DAY_MS;
}
