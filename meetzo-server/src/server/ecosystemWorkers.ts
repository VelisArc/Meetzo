import { purgeExpiredStories } from "./videoProfiles.js";
import crypto from "node:crypto";
import { getDB } from "./env.js";
import { deliverScheduledMessage, purgeExpiredMessages } from "./chat.js";
import { sendTransactionalEmail } from "./mailer.js";
import { dispatchPush } from "./pushDispatch.js";
import { processNotificationBroadcasts, processNotificationDigests, processNotificationRetention } from "./notifications.js";
import { processMeetupExpiry, processMeetupReminders } from "./meetupConcierge.js";
import { nowIso } from "../shared/common.js";
import { processWebhookDeliveries } from "./webhookDeliveries.js";
import { processAlbumGrantExpiry, processSpotlightExpiry } from "./relationshipDepth.js";
import { processDueTimeCapsules } from "./timeCapsules.js";
import { processDueDatingPauses } from "./datingPause.js";
import { processExpiredLegalHolds, processDsarSlas, processRetentionPolicies } from "./dataGovernance.js";
import { processDueAccountDeletions } from "./api.js";
import { recordCapturedError } from "./errorTracker.js";

const POLL_MS = 30_000;
const STALE_LOCK_MS = 5 * 60_000;
let timer: NodeJS.Timeout | null = null;
let running = false;

type ScheduledPayload = {
  scheduledId: string;
  messageId: string;
  senderUid: string;
  recipientUid: string;
  matchId: string;
  content: string;
};

async function processDueMessages(now: number): Promise<{ count: number; degraded: boolean }> {
  const db = getDB();
  const current = new Date(now).toISOString();
  const stale = new Date(now - STALE_LOCK_MS).toISOString();
  const due = await db.prepare(`SELECT id,kind,payload_json,attempts,max_attempts FROM durable_jobs
    WHERE kind='scheduled_message' AND ((status='queued' AND run_at<=?) OR (status='running' AND locked_at<=?))
    ORDER BY run_at LIMIT 50`).bind(current, stale).all<{
      id: string; kind: string; payload_json: string; attempts: number; max_attempts: number;
    }>();
  let count = 0, degraded = false;
  for (const row of due.results || []) {
    const attemptAt = new Date().toISOString();
    const claimed = await db.prepare(`UPDATE durable_jobs SET status='running',attempts=attempts+1,locked_at=?,updated_at=?
      WHERE id=? AND ((status='queued' AND run_at<=?) OR (status='running' AND locked_at<=?))`)
      .bind(attemptAt, attemptAt, row.id, current, stale).run();
    if (Number(claimed.meta?.changes ?? 0) !== 1) continue;
    const payload = (() => { try { return JSON.parse(row.payload_json) as ScheduledPayload; } catch { return null; } })();
    if (!payload?.scheduledId || !payload.messageId || !payload.senderUid || !payload.recipientUid || !payload.matchId || typeof payload.content !== "string") {
      await db.prepare("UPDATE durable_jobs SET status='dead',last_error='invalid_payload',updated_at=? WHERE id=?").bind(nowIso(), row.id).run();
      await db.prepare("UPDATE scheduled_messages SET status='failed' WHERE id=? AND status='scheduled'").bind(payload?.scheduledId || "").run();
      degraded = true;
      continue;
    }
    const latest = await db.prepare("SELECT status FROM scheduled_messages WHERE id=?").bind(payload.scheduledId).first<{ status: string }>();
    if (!latest || latest.status !== "scheduled") {
      await db.prepare("UPDATE durable_jobs SET status='dead',last_error='schedule_cancelled_or_missing',updated_at=? WHERE id=?").bind(nowIso(), row.id).run();
      continue;
    }
    const outcome = await deliverScheduledMessage({
      matchId: payload.matchId,
      senderUid: payload.senderUid,
      recipientUid: payload.recipientUid,
      messageId: payload.messageId,
      content: payload.content,
    });
    const finished = nowIso();
    if (outcome === "delivered") {
      await db.batch([
        db.prepare("UPDATE durable_jobs SET status='done',locked_at=NULL,last_error='',updated_at=? WHERE id=?").bind(finished, row.id),
        db.prepare("UPDATE scheduled_messages SET status='delivered',delivered_at=? WHERE id=? AND status='scheduled'").bind(finished, payload.scheduledId),
      ]);
      count++;
      continue;
    }
    if (outcome === "rejected") {
      await db.batch([
        db.prepare("UPDATE durable_jobs SET status='dead',locked_at=NULL,last_error='conversation_no_longer_available',updated_at=? WHERE id=?").bind(finished, row.id),
        db.prepare("UPDATE scheduled_messages SET status='failed' WHERE id=? AND status='scheduled'").bind(payload.scheduledId),
      ]);
      continue;
    }
    const attempts = Number(row.attempts || 0) + 1;
    const dead = attempts >= Number(row.max_attempts || 8);
    const backoff = Math.min(60 * 60_000, 5_000 * 2 ** Math.min(attempts, 9));
    await db.prepare(`UPDATE durable_jobs SET status=?,run_at=?,locked_at=NULL,last_error='delivery_temporarily_unavailable',updated_at=? WHERE id=?`)
      .bind(dead ? "dead" : "queued", new Date(now + backoff).toISOString(), finished, row.id).run();
    if (dead) await db.prepare("UPDATE scheduled_messages SET status='failed' WHERE id=? AND status='scheduled'").bind(payload.scheduledId).run();
    degraded = true;
  }
  return { count, degraded };
}

type PushNotifyPayload = { uid?: string; toUid?: string; kind: string; title?: string; body?: string; url?: string; matchId?: string; fromUid?: string; name?: string; targetDeviceIds?: string[]; retryLegacyKinds?: Array<"web" | "fcm">; extraData?: Record<string, string> };

/** Delivery jobs from host actions and failed immediate pushes. Retries are
 * scoped to the installations that failed so already-accepted devices do not
 * receive duplicates when one provider target is unavailable. */
async function processPushNotifyJobs(now: number): Promise<{ count: number; degraded: boolean }> {
  const db = getDB();
  const current = new Date(now).toISOString();
  const stale = new Date(now - STALE_LOCK_MS).toISOString();
  const due = await db.prepare(`SELECT id,kind,payload_json,attempts,max_attempts FROM durable_jobs
    WHERE kind='push_notify' AND ((status='queued' AND run_at<=?) OR (status='running' AND locked_at<=?))
    ORDER BY run_at LIMIT 50`).bind(current, stale).all<{
      id: string; kind: string; payload_json: string; attempts: number; max_attempts: number;
    }>();
  let count = 0, degraded = false;
  for (const row of due.results || []) {
    const attemptAt = new Date().toISOString();
    const claimed = await db.prepare(`UPDATE durable_jobs SET status='running',attempts=attempts+1,locked_at=?,updated_at=?
      WHERE id=? AND ((status='queued' AND run_at<=?) OR (status='running' AND locked_at<=?))`)
      .bind(attemptAt, attemptAt, row.id, current, stale).run();
    if (Number(claimed.meta?.changes ?? 0) !== 1) continue;
    const payload = (() => { try { return JSON.parse(row.payload_json) as PushNotifyPayload; } catch { return null; } })();
    const finished = nowIso();
    const toUid = payload?.toUid || payload?.uid;
    if (!payload || !toUid || typeof payload.kind !== "string") {
      await db.prepare("UPDATE durable_jobs SET status='dead',last_error='invalid_payload',updated_at=? WHERE id=?").bind(finished, row.id).run();
      degraded = true;
      continue;
    }
    let deliveredOk = false;
    let retryPayload = payload;
    try {
      const result = await dispatchPush({ toUid, kind: payload.kind, title: payload.title, body: payload.body, url: payload.url, matchId: payload.matchId, fromUid: payload.fromUid, name: payload.name, targetDeviceIds: payload.targetDeviceIds, retryLegacyKinds: payload.retryLegacyKinds, extraData: payload.extraData });
      deliveredOk = result.ok && !result.retryable;
      if (result.retryable) retryPayload = { ...payload, targetDeviceIds: result.retryDeviceIds, retryLegacyKinds: result.retryLegacyKinds };
    } catch {
      deliveredOk = false;
    }
    if (deliveredOk) {
      await db.prepare("UPDATE durable_jobs SET status='done',locked_at=NULL,last_error='',updated_at=? WHERE id=?").bind(finished, row.id).run();
      count++;
      continue;
    }
    const attempts = Number(row.attempts || 0) + 1;
    const dead = attempts >= Number(row.max_attempts || 5);
    const backoff = Math.min(60 * 60_000, 5_000 * 2 ** Math.min(attempts, 9));
    await db.prepare("UPDATE durable_jobs SET status=?,payload_json=?,run_at=?,locked_at=NULL,last_error='push_delivery_temporarily_unavailable',updated_at=? WHERE id=?")
      .bind(dead ? "dead" : "queued", JSON.stringify(retryPayload), new Date(now + backoff).toISOString(), finished, row.id).run();
    degraded = true;
  }
  return { count, degraded };
}

async function processMissedCheckins(now: number): Promise<{ count: number; degraded: boolean }> {
  const db = getDB();
  const dueBefore = new Date(now - 2 * 60 * 60_000).toISOString();
  const stale = new Date(now - STALE_LOCK_MS).toISOString();
  const rows = await db.prepare(`SELECT p.id,p.owner_uid,p.partner_uid,p.scheduled_at,p.venue_label,p.escalation_sent_at,p.escalation_claimed_at,p.escalation_attempts,c.name AS contact_name,c.email,
      owner.full_name AS owner_name
    FROM date_safety_plans p JOIN trusted_contacts c ON c.id=p.trusted_contact_id
    LEFT JOIN profiles owner ON owner.uid=p.owner_uid
    WHERE p.status='planned' AND p.trusted_contact_approved=1 AND c.revoked_at IS NULL AND c.accepted_at IS NOT NULL
      AND p.scheduled_at<=? AND p.escalation_sent_at IS NULL AND p.escalation_attempts<8
      AND (p.escalation_claimed_at IS NULL OR p.escalation_claimed_at<=?)
    ORDER BY p.scheduled_at LIMIT 25`).bind(dueBefore, stale).all<{
      id: string; owner_uid: string; partner_uid: string; scheduled_at: string; venue_label: string;
      escalation_sent_at: string | null; escalation_claimed_at: string | null; escalation_attempts: number;
      contact_name: string; email: string; owner_name: string | null;
    }>();
  let count = 0, degraded = false;
  for (const row of rows.results || []) {
    const claim = nowIso();
    const updated = await db.prepare(`UPDATE date_safety_plans SET escalation_claimed_at=?,escalation_attempts=escalation_attempts+1,updated_at=?
      WHERE id=? AND status='planned' AND trusted_contact_approved=1 AND escalation_sent_at IS NULL
        AND (escalation_claimed_at IS NULL OR escalation_claimed_at<=?)`)
      .bind(claim, claim, row.id, stale).run();
    if (Number(updated.meta?.changes ?? 0) !== 1) continue;
    const ownerName = row.owner_name || "A Meetzo member";
    const sent = await sendTransactionalEmail({
      to: row.email,
      subject: "Missed date safety check-in",
      heading: "A check-in is overdue",
      paragraphs: [
        `${ownerName} enabled this alert for a specific date plan and has not checked in yet.`,
        `Planned date: ${new Date(row.scheduled_at).toLocaleString("en", { timeZone: "UTC", timeZoneName: "short" })}.`,
        row.venue_label ? `Shared meeting place: ${row.venue_label}.` : "No meeting place was included in the shared plan.",
        "Please contact them directly. If you believe there is immediate danger, contact local emergency services.",
      ],
    });
    if (sent) {
      await db.prepare("UPDATE date_safety_plans SET escalation_sent_at=?,escalation_claimed_at=NULL,updated_at=? WHERE id=? AND escalation_claimed_at=?")
        .bind(nowIso(), nowIso(), row.id, claim).run();
      count++;
    } else {
      const nextAttempt = row.escalation_attempts + 1;
      const retryAt = nextAttempt >= 8 ? new Date(now + 365 * 24 * 60 * 60_000).toISOString() : new Date(now + Math.min(6 * 60 * 60_000, 30_000 * 2 ** Math.min(nextAttempt, 10))).toISOString();
      await db.prepare("UPDATE date_safety_plans SET escalation_claimed_at=?,updated_at=? WHERE id=? AND escalation_claimed_at=?")
        .bind(retryAt, nowIso(), row.id, claim).run();
      degraded = true;
    }
  }
  return { count, degraded };
}

/** Deliver a single, durable prompt at the scheduled time, then close unanswered
 * records as missed after a short grace period. The prompt is claimed in the DB
 * first so overlapping API instances do not fan out duplicate notifications. */
async function processScheduledDateCheckins(now: number): Promise<{ count: number; degraded: boolean }> {
  const db = getDB();
  const current = new Date(now).toISOString();
  const stale = new Date(now - STALE_LOCK_MS).toISOString();
  const due = await db.prepare(`SELECT c.id,c.uid,c.checkin_type,p.match_id
    FROM date_checkins c JOIN date_safety_plans p ON p.id=c.date_safety_plan_id
    WHERE p.status='planned' AND c.status='pending' AND c.scheduled_at<=? AND c.reminder_sent_at IS NULL
      AND c.reminder_attempts<3 AND (c.reminder_claimed_at IS NULL OR c.reminder_claimed_at<=?)
    ORDER BY c.scheduled_at LIMIT 50`).bind(current, stale).all<{
      id: string; uid: string; checkin_type: string; match_id: string;
    }>();
  let count = 0, degraded = false;
  for (const row of due.results || []) {
    const claimedAt = nowIso();
    const claim = await db.prepare(`UPDATE date_checkins
      SET reminder_claimed_at=?,reminder_attempts=reminder_attempts+1
      WHERE id=? AND status='pending' AND reminder_sent_at IS NULL AND reminder_attempts<3
        AND (reminder_claimed_at IS NULL OR reminder_claimed_at<=?)`)
      .bind(claimedAt, row.id, stale).run();
    if (Number(claim.meta?.changes ?? 0) !== 1) continue;
    try {
      const matchId = String(row.match_id || "");
      const payload: PushNotifyPayload = {
        toUid: row.uid,
        kind: "safety_checkin",
        matchId: matchId || undefined,
        extraData: { dateCheckinId: row.id, checkinType: row.checkin_type },
      };
      const stamp = nowIso();
      // Queue the notification and mark the check-in in one DB batch. The
      // stable job id makes a worker retry idempotent if the process stops
      // after the batch commits but before it records the result in memory.
      await db.batch([
        db.prepare(`INSERT OR IGNORE INTO durable_jobs
          (id,kind,payload_json,status,attempts,max_attempts,run_at,created_at,updated_at)
          SELECT ?,'push_notify',?,'queued',0,5,?,?,?
          WHERE EXISTS (SELECT 1 FROM date_checkins c
            JOIN date_safety_plans p ON p.id=c.date_safety_plan_id
            WHERE c.id=? AND c.status='pending' AND c.reminder_claimed_at=?
              AND c.reminder_sent_at IS NULL AND p.status='planned')`)
          .bind(`safety-checkin-${row.id}`, JSON.stringify(payload), stamp, stamp, stamp, row.id, claimedAt),
        db.prepare(`UPDATE date_checkins SET reminder_sent_at=?,reminder_claimed_at=NULL
          WHERE id=? AND status='pending' AND reminder_claimed_at=? AND reminder_sent_at IS NULL
            AND EXISTS (SELECT 1 FROM date_safety_plans p
              WHERE p.id=date_checkins.date_safety_plan_id AND p.status='planned')`)
          .bind(stamp, row.id, claimedAt),
      ]);
      count++;
    } catch {
      // Keep the claim so a crashed or failed delivery is retried after the stale-lock window.
      degraded = true;
    }
  }

  const overdueBefore = new Date(now - 15 * 60_000).toISOString();
  const missed = await db.prepare(`UPDATE date_checkins SET status='missed',missed_at=?
    WHERE status='pending' AND scheduled_at<=? AND missed_at IS NULL
      AND EXISTS (SELECT 1 FROM date_safety_plans p
        WHERE p.id=date_checkins.date_safety_plan_id AND p.status='planned')`)
    .bind(current, overdueBefore).run();
  count += Number(missed.meta?.changes ?? 0);
  return { count, degraded };
}

export async function processEcosystemWorkers(now = Date.now()): Promise<{ processed: number; status: string }> {
  const db = getDB();
  const id = crypto.randomUUID(), started = new Date(now).toISOString();
  await db.prepare("INSERT INTO ecosystem_job_runs(id,worker,started_at,status,processed,error_code) VALUES(?,'ecosystem',?,'running',0,'')")
    .bind(id, started).run();
  try {
    const [messages, checkins, scheduledCheckins, retention, pushNotify, broadcasts, digests, notificationRetention, meetupReminders, meetupExpiry, webhooks, spotlightExpiry, albumGrantExpiry, storyRetention, capsules, datingPauses, legalHolds, dsarSlas, retentionPolicies] = await Promise.all([
      processDueMessages(now),
      processMissedCheckins(now),
      processScheduledDateCheckins(now),
      purgeExpiredMessages(now),
      processPushNotifyJobs(now),
      processNotificationBroadcasts(now),
      processNotificationDigests(now),
      processNotificationRetention(now),
      processMeetupReminders(now),
      processMeetupExpiry(now),
      processWebhookDeliveries(now),
      processSpotlightExpiry(now),
      processAlbumGrantExpiry(now),
      purgeExpiredStories(now),
      processDueTimeCapsules().then((count) => ({ count, degraded: false })),
      processDueDatingPauses().then((count) => ({ count, degraded: false })).catch(() => ({ count: 0, degraded: true })),
      processExpiredLegalHolds(now).catch(() => ({ count: 0, degraded: true })),
      processDsarSlas(now).catch(() => ({ count: 0, degraded: true })),
      processRetentionPolicies(now).catch(() => ({ count: 0, degraded: true })),
      processDueAccountDeletions(now).catch(() => ({ count: 0, degraded: true })),
    ]);
    const processed =
      messages.count + checkins.count + scheduledCheckins.count + retention.count + pushNotify.count + broadcasts.count + digests.count + notificationRetention.count + meetupReminders.count + meetupExpiry.count + webhooks.count + spotlightExpiry.count + albumGrantExpiry.count + storyRetention.count + capsules.count + datingPauses.count + legalHolds.count + dsarSlas.count + retentionPolicies.count;
    const status =
      messages.degraded || checkins.degraded || scheduledCheckins.degraded || retention.degraded || pushNotify.degraded || broadcasts.degraded || digests.degraded || notificationRetention.degraded || meetupReminders.degraded || meetupExpiry.degraded || webhooks.degraded || spotlightExpiry.degraded || albumGrantExpiry.degraded || datingPauses.degraded || legalHolds.degraded || dsarSlas.degraded || retentionPolicies.degraded
        ? "degraded"
        : "ok";
    await db.prepare("UPDATE ecosystem_job_runs SET finished_at=?,status=?,processed=? WHERE id=?")
      .bind(nowIso(), status, processed, id).run();
    return { processed, status };
  } catch (error) {
    const code = error instanceof Error ? error.name.slice(0, 80) : "unknown";
    await db.prepare("UPDATE ecosystem_job_runs SET finished_at=?,status='failed',error_code=? WHERE id=?")
      .bind(nowIso(), code, id).run().catch(() => {});
    console.error("ecosystem worker sweep failed:", code);
    void recordCapturedError({
      level: "error",
      source: "worker",
      error,
      httpPath: "ecosystemWorkers:sweep",
      message: error instanceof Error ? error.message : String(error),
    });
    return { processed: 0, status: "failed" };
  }
}

export type EcosystemWorkerKey =
  | "all"
  | "messages"
  | "checkins"
  | "push_notify"
  | "notifications"
  | "meetups"
  | "webhooks"
  | "spotlight"
  | "stories"
  | "time_capsules"
  | "dating_pauses"
  | "legal_holds"
  | "dsar_slas"
  | "retention_policies";

export async function runSingleEcosystemWorker(
  worker: EcosystemWorkerKey,
  now = Date.now(),
): Promise<{ worker: EcosystemWorkerKey; processed: number; status: string }> {
  if (worker === "all") {
    const res = await processEcosystemWorkers(now);
    return { worker, ...res };
  }
  const db = getDB();
  const id = crypto.randomUUID();
  const started = new Date(now).toISOString();
  await db
    .prepare("INSERT INTO ecosystem_job_runs(id,worker,started_at,status,processed,error_code) VALUES(?,?,?,'running',0,'')")
    .bind(id, `manual:${worker}`, started)
    .run();
  try {
    let result: { count: number; degraded: boolean } = { count: 0, degraded: false };
    switch (worker) {
      case "messages": {
        const [due, expired] = await Promise.all([processDueMessages(now), purgeExpiredMessages(now)]);
        result = { count: due.count + expired.count, degraded: due.degraded || expired.degraded };
        break;
      }
      case "checkins": {
        const [missed, scheduled] = await Promise.all([processMissedCheckins(now), processScheduledDateCheckins(now)]);
        result = { count: missed.count + scheduled.count, degraded: missed.degraded || scheduled.degraded };
        break;
      }
      case "push_notify":
        result = await processPushNotifyJobs(now);
        break;
      case "notifications": {
        const [b, d, r] = await Promise.all([
          processNotificationBroadcasts(now),
          processNotificationDigests(now),
          processNotificationRetention(now),
        ]);
        result = { count: b.count + d.count + r.count, degraded: b.degraded || d.degraded || r.degraded };
        break;
      }
      case "meetups": {
        const [rem, exp] = await Promise.all([processMeetupReminders(now), processMeetupExpiry(now)]);
        result = { count: rem.count + exp.count, degraded: rem.degraded || exp.degraded };
        break;
      }
      case "webhooks":
        result = await processWebhookDeliveries(now);
        break;
      case "spotlight": {
        const [sp, al] = await Promise.all([processSpotlightExpiry(now), processAlbumGrantExpiry(now)]);
        result = { count: sp.count + al.count, degraded: sp.degraded || al.degraded };
        break;
      }
      case "stories":
        result = await purgeExpiredStories(now);
        break;
      case "time_capsules":
        result = { count: await processDueTimeCapsules(), degraded: false };
        break;
      case "dating_pauses":
        result = { count: await processDueDatingPauses(), degraded: false };
        break;
      case "legal_holds":
        result = await processExpiredLegalHolds(now);
        break;
      case "dsar_slas":
        result = await processDsarSlas(now);
        break;
      case "retention_policies":
        result = await processRetentionPolicies(now);
        break;
    }
    const status = result.degraded ? "degraded" : "ok";
    await db
      .prepare("UPDATE ecosystem_job_runs SET finished_at=?,status=?,processed=? WHERE id=?")
      .bind(nowIso(), status, result.count, id)
      .run();
    return { worker, processed: result.count, status };
  } catch (error) {
    const code = error instanceof Error ? error.name.slice(0, 80) : "unknown";
    await db
      .prepare("UPDATE ecosystem_job_runs SET finished_at=?,status='failed',error_code=? WHERE id=?")
      .bind(nowIso(), code, id)
      .run()
      .catch(() => {});
    return { worker, processed: 0, status: "failed" };
  }
}

export function startEcosystemWorkers(): void {
  if (timer) return;
  const run = () => {
    if (running) return;
    running = true;
    void processEcosystemWorkers().finally(() => { running = false; });
  };
  run();
  timer = setInterval(run, POLL_MS);
  timer.unref?.();
}

export function stopEcosystemWorkers(): void {
  if (timer) clearInterval(timer);
  timer = null;
  running = false;
}
