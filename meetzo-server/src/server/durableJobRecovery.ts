import { getDB } from "./env.js";
import { nowIso } from "../shared/common.js";

type FailedJob = { id: string; kind: string; payload_json: string; last_error: string };

export const RETRYABLE_JOB_SQL = `(
  (kind='scheduled_message' AND last_error='delivery_temporarily_unavailable'
    AND EXISTS (SELECT 1 FROM scheduled_messages m WHERE m.id=json_extract(
      CASE WHEN json_valid(payload_json) THEN payload_json ELSE '{}' END,'$.scheduledId')
      AND m.status IN ('failed','scheduled')))
  OR (kind IN ('push_notify','notification_email','billing_notification') AND last_error='notification_delivery_temporarily_unavailable')
  OR (kind='media_delete' AND last_error='media_delete_failed')
)`;

// Terminal failures such as cancelled messages and invalid payloads must never
// be revived by an operator retry. Keep this list aligned with worker errors.
const retryable = (job: FailedJob): boolean =>
  (job.kind === "scheduled_message" && job.last_error === "delivery_temporarily_unavailable") ||
  (["push_notify", "notification_email", "billing_notification"].includes(job.kind) &&
    job.last_error === "notification_delivery_temporarily_unavailable") ||
  (job.kind === "media_delete" && job.last_error === "media_delete_failed");

/** Requeue recoverable jobs and restore their associated message atomically.
 * A bounded batch keeps the admin request from locking the database indefinitely. */
export function retryDurableJobs(id?: string): number {
  const db = getDB().raw;
  return db.transaction(() => {
    const jobs = db.prepare(`SELECT id,kind,payload_json,last_error FROM durable_jobs
      WHERE status IN ('failed','dead') AND ${RETRYABLE_JOB_SQL} ${id ? "AND id=?" : ""}
      ORDER BY updated_at ASC LIMIT 500`).all(...(id ? [id] : [])) as FailedJob[];
    const requeue = db.prepare(`UPDATE durable_jobs SET status='queued',attempts=0,run_at=?,
      locked_at=NULL,last_error='',updated_at=? WHERE id=? AND status IN ('failed','dead')`);
    let count = 0;
    const stamp = nowIso();
    for (const job of jobs) {
      if (!retryable(job)) continue;
      if (job.kind === "scheduled_message") {
        let scheduledId = "";
        try { scheduledId = String(JSON.parse(job.payload_json).scheduledId || ""); } catch { continue; }
        if (!scheduledId) continue;
        const message = db.prepare("SELECT status FROM scheduled_messages WHERE id=?").get(scheduledId) as { status: string } | undefined;
        if (!message || !["failed", "scheduled"].includes(message.status)) continue;
        db.prepare("UPDATE scheduled_messages SET status='scheduled' WHERE id=? AND status='failed'").run(scheduledId);
      }
      count += Number(requeue.run(stamp, stamp, job.id).changes);
    }
    return count;
  })();
}
