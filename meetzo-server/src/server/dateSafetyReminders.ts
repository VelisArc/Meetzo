import { config } from "../config.js";
import { getDB } from "./env.js";

const REMINDER_DELAY_MS = 2 * 60 * 60_000;
const CHECKIN_PROMPT_DELAY_MS = 60 * 60_000;
const SHARE_LIFETIME_MS = 24 * 60 * 60_000;
const CLAIM_STALE_MS = 5 * 60_000;
const POLL_INTERVAL_MS = 60_000;
let reminderTimer: NodeJS.Timeout | null = null;
let pollRunning = false;

/**
 * Prompts the owner to check in one hour into a planned date, then sends one
 * follow-up two hours after the date if the plan is still active. Each phase
 * has independent persisted claims and retries, so multiple API workers do
 * not duplicate pushes. Checking in or cancelling suppresses the follow-up.
 */
export async function dispatchDueDateSafetyReminders(now = Date.now()): Promise<number> {
  if (!config.internalSecret || !config.internalApiUrl) return 0;
  const db = getDB();
  const currentIso = new Date(now).toISOString();
  const checkinDueBefore = new Date(now - CHECKIN_PROMPT_DELAY_MS).toISOString();
  const followupDueAfter = new Date(now - REMINDER_DELAY_MS).toISOString();
  const dueBefore = new Date(now - REMINDER_DELAY_MS).toISOString();
  const dueAfter = new Date(now - REMINDER_DELAY_MS - SHARE_LIFETIME_MS).toISOString();
  const staleClaimBefore = new Date(now - CLAIM_STALE_MS).toISOString();

  // Restrict this prompt to the first hour after it becomes due. If the worker
  // was offline for longer, the existing overdue reminder below handles the
  // plan without sending two pushes back-to-back when the worker returns.
  const checkinRows = await db.prepare(
    `SELECT id, owner_uid, match_id FROM date_safety_plans
     WHERE status = 'planned'
       AND scheduled_at <= ? AND scheduled_at > ?
       AND checkin_prompt_sent_at IS NULL AND checkin_prompt_attempts < 3
       AND (checkin_prompt_claimed_at IS NULL OR checkin_prompt_claimed_at <= ?)
     ORDER BY scheduled_at ASC LIMIT 50`
  ).bind(checkinDueBefore, followupDueAfter, staleClaimBefore).all<{ id: string; owner_uid: string; match_id: string }>();

  let completed = 0;
  for (const row of checkinRows.results || []) {
    const claimed = await db.prepare(
      `UPDATE date_safety_plans
       SET checkin_prompt_claimed_at = ?, checkin_prompt_attempts = checkin_prompt_attempts + 1, updated_at = ?
       WHERE id = ? AND status = 'planned' AND checkin_prompt_sent_at IS NULL
         AND checkin_prompt_attempts < 3
         AND (checkin_prompt_claimed_at IS NULL OR checkin_prompt_claimed_at <= ?)`
    ).bind(currentIso, currentIso, row.id, staleClaimBefore).run();
    if (Number(claimed.meta?.changes ?? 0) !== 1) continue;

    try {
      const response = await fetch(`${config.internalApiUrl}/api/internal/push-send`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-internal-secret": config.internalSecret },
        body: JSON.stringify({
          toUid: row.owner_uid,
          kind: "safety_checkin",
          matchId: row.match_id,
          title: "Date safety check-in",
          body: "Please take a moment to confirm you are safe. Open Meetzo to check in.",
          url: `/chat?match=${encodeURIComponent(row.match_id)}&safetyPlan=1`,
        }),
        signal: AbortSignal.timeout(8_000),
      });
      if (response.ok) {
        await db.prepare(
          "UPDATE date_safety_plans SET checkin_prompt_sent_at = ?, updated_at = ? WHERE id = ? AND checkin_prompt_sent_at IS NULL AND status = 'planned'"
        ).bind(new Date().toISOString(), new Date().toISOString(), row.id).run();
        completed++;
      } else {
        console.warn("date safety check-in prompt delivery returned a non-success status");
      }
    } catch {
      console.warn("date safety check-in prompt delivery failed");
    }
  }

  const rows = await db.prepare(
    `SELECT id, owner_uid, match_id FROM date_safety_plans
     WHERE status = 'planned'
       AND scheduled_at <= ? AND scheduled_at > ?
       AND reminder_sent_at IS NULL AND reminder_attempts < 3
       AND (reminder_claimed_at IS NULL OR reminder_claimed_at <= ?)
     ORDER BY scheduled_at ASC LIMIT 50`
  ).bind(dueBefore, dueAfter, staleClaimBefore).all<{ id: string; owner_uid: string; match_id: string }>();

  for (const row of rows.results || []) {
    const claimed = await db.prepare(
      `UPDATE date_safety_plans
       SET reminder_claimed_at = ?, reminder_attempts = reminder_attempts + 1, updated_at = ?
       WHERE id = ? AND status = 'planned' AND reminder_sent_at IS NULL
         AND reminder_attempts < 3
         AND (reminder_claimed_at IS NULL OR reminder_claimed_at <= ?)`
    ).bind(currentIso, currentIso, row.id, staleClaimBefore).run();
    if (Number(claimed.meta?.changes ?? 0) !== 1) continue;

    try {
      const response = await fetch(`${config.internalApiUrl}/api/internal/push-send`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-internal-secret": config.internalSecret },
        body: JSON.stringify({
          toUid: row.owner_uid,
          kind: "safety_checkin",
          matchId: row.match_id,
          title: "Date safety check-in",
          body: "Let someone you trust know you are safe. Open your date plan to check in.",
          url: `/chat?match=${encodeURIComponent(row.match_id)}&safetyPlan=1`,
        }),
        signal: AbortSignal.timeout(8_000),
      });
      if (response.ok) {
        await db.prepare(
          "UPDATE date_safety_plans SET reminder_sent_at = ?, updated_at = ? WHERE id = ? AND reminder_sent_at IS NULL"
        ).bind(new Date().toISOString(), new Date().toISOString(), row.id).run();
        completed++;
      } else {
        console.warn("date safety reminder delivery returned a non-success status");
      }
    } catch {
      // Leave the claim timestamp in place. The worker will retry after the
      // stale-claim interval and stop after three recorded attempts.
      console.warn("date safety reminder delivery failed");
    }
  }
  return completed;
}

export function startDateSafetyReminders(): void {
  if (reminderTimer) return;
  void dispatchDueDateSafetyReminders().catch((error) => {
    console.warn("date safety reminder sweep failed:", error instanceof Error ? error.message : String(error));
  });
  reminderTimer = setInterval(() => {
    if (pollRunning) return;
    pollRunning = true;
    void dispatchDueDateSafetyReminders()
      .catch((error) => console.warn("date safety reminder sweep failed:", error instanceof Error ? error.message : String(error)))
      .finally(() => { pollRunning = false; });
  }, POLL_INTERVAL_MS);
  reminderTimer.unref?.();
}

export function stopDateSafetyReminders(): void {
  if (reminderTimer) clearInterval(reminderTimer);
  reminderTimer = null;
  pollRunning = false;
}
