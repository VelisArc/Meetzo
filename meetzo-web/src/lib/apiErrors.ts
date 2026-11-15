/** Translate API status failures into actionable copy without calling an HTTP
 * response a network failure. A missing route usually means the service has
 * not received the matching feature release yet. */
export function describeApiFailure(status: number | undefined, fallback: string): string {
  if (status === 401) return "Your session expired. Sign in again, then retry.";
  if (status === 404) return "This feature is not available on the current Meetzo service yet. Please try again later.";
  if (status !== undefined && status >= 500) return "Meetzo is temporarily unavailable. Please try again.";
  return fallback;
}
