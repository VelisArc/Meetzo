import { purgeExpiredStories } from "./videoProfiles.js";
import crypto from "node:crypto";
import { getDB, getPhotos } from "./env.js";
import { isProfilePhotoReferenced, ownedProfilePhotoKey } from "./profileMediaCleanup.js";
import { reconcileVerificationMedia } from "./verificationMediaReconciliation.js";
import { isAccountHeld } from "./legalHoldAccess.js";
import { deliverScheduledMessage, purgeExpiredMessages } from "./chat.js";
import { sendTransactionalEmail } from "./mailer.js";
import { dispatchPush } from "./pushDispatch.js";
import { canDeliverNotificationPush, deliverNotificationEmail, processNotificationBroadcasts, processNotificationDigests, processNotificationRetention } from "./notifications.js";
import { processMeetupExpiry, processMeetupReminders } from "./meetupConcierge.js";
import { nowIso } from "../shared/common.js";
import { processWebhookDeliveries } from "./webhookDeliveries.js";
import { processAlbumGrantExpiry, processSpotlightExpiry } from "./relationshipDepth.js";
import { processDueTimeCapsules } from "./timeCapsules.js";
import { processDueDatingPauses } from "./datingPause.js";
import { processExpiredLegalHolds, processDsarSlas, processRetentionPolicies } from "./dataGovernance.js";
import { processDueAccountDeletions } from "./api.js";
import { recordCapturedError } from "./errorTracker.js";
import { notifyPlan } from "./billing.js";
import { processExportExpiry } from "./dataExportLifecycle.js";

const POLL_MS = 30_000;
const STALE_LOCK_MS = 5 * 60_000;
let timer: NodeJS.Timeout | null = null;
let running = false;
let activeSweep: Promise<unknown> | null = null;

/** Retry physical deletion after the application has removed its reference. */
async function processMediaDeletionJobs(now: number): Promise<{
  count: number; degraded: boolean; reconciliationQueued: number; errorCode?: string;
}> {
  let reconciliationFailed = false;
  let reconciliationQueued = 0;
  try { reconciliationQueued = await reconcileVerificationMedia(now); }
  catch { reconciliationFailed = true; }
  const db = getDB();
  const current = new Date(now).toISOString();
  const stale = new Date(now - STALE_LOCK_MS).toISOString();
  const due = await db.prepare(`SELECT id,payload_json,attempts,max_attempts FROM durable_jobs
    WHERE kind='media_delete' AND ((status='queued' AND run_at<=?) OR (status='running' AND locked_at<=?))
    ORDER BY run_at LIMIT 50`).bind(current, stale).all<{ id: string; payload_json: string; attempts: number; max_attempts: number }>();
  let count = 0, degraded = reconciliationFailed;
  for (const job of due.results || []) {
    const lock = nowIso();
    const claim = await db.prepare(`UPDATE durable_jobs SET status='running',attempts=attempts+1,locked_at=?,updated_at=?
      WHERE id=? AND ((status='queued' AND run_at<=?) OR (status='running' AND locked_at<=?))`)
      .bind(lock, lock, job.id, current, stale).run();
    if (Number(claim.meta?.changes) !== 1) continue;
    let key = "";
    try { key = String(JSON.parse(job.payload_json).key || ""); } catch { /* invalid job */ }
    const capsuleKey = /^time-capsules\/[A-Za-z0-9_.@-]+\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+$/.test(key);
    const voiceKey = /^voice-intros\/[A-Za-z0-9_.@-]+\/[A-Za-z0-9_-]+\.(?:webm|ogg|m4a|mp3|mp4)$/.test(key);
    const verificationKey = /^verification-selfies\/[A-Za-z0-9_.@-]+\/[A-Za-z0-9_-]+\.(?:jpg|png|webp|gif)$/.test(key);
    const photoKey = ownedProfilePhotoKey(key, key.split("/")[0]);
    if ((!capsuleKey && !voiceKey && !verificationKey && !photoKey) || key.includes("..")) {
      await db.prepare("UPDATE durable_jobs SET status='dead',locked_at=NULL,last_error='invalid_media_key',updated_at=? WHERE id=? AND locked_at=?")
        .bind(nowIso(), job.id, lock).run();
      degraded = true;
      continue;
    }
    if (verificationKey && isAccountHeld(key.split("/")[1])) {
      await db.prepare(`UPDATE durable_jobs SET status='queued',attempts=MAX(0,attempts-1),locked_at=NULL,
        run_at=?,last_error='legal_hold',updated_at=? WHERE id=? AND locked_at=?`)
        .bind(new Date(now + 60 * 60_000).toISOString(), nowIso(), job.id, lock).run();
      continue;
    }
    try {
      // A newer reference must never be removed by a delayed cleanup job.
      const suffix = `/photos/${key}`;
      const referenced = verificationKey ? await db.prepare("SELECT uid FROM profiles WHERE verified_photo_url=? LIMIT 1").bind(key).first()
        : photoKey ? await isProfilePhotoReferenced(key) : capsuleKey
        ? await db.prepare("SELECT id FROM time_capsules WHERE media_key=? LIMIT 1").bind(key).first()
        : await db.prepare("SELECT uid FROM profiles WHERE substr(voice_intro_url,-length(?))=? LIMIT 1").bind(suffix, suffix).first();
      if (!referenced) await getPhotos().delete(key);
      await db.prepare("UPDATE durable_jobs SET status='done',locked_at=NULL,last_error='',updated_at=? WHERE id=? AND locked_at=?")
        .bind(nowIso(), job.id, lock).run();
      count++;
    } catch {
      const dead = Number(job.attempts) + 1 >= Number(job.max_attempts);
      const retry = new Date(now + Math.min(3_600_000, 5_000 * 2 ** Math.min(Number(job.attempts) + 1, 9))).toISOString();
      await db.prepare(`UPDATE durable_jobs SET status=?,run_at=?,locked_at=NULL,last_error='media_delete_failed',updated_at=?
        WHERE id=? AND locked_at=?`).bind(dead ? "dead" : "queued", retry, nowIso(), job.id, lock).run();
      degraded = true;
    }
  }
  return { count, degraded, reconciliationQueued,
    ...(reconciliationFailed ? { errorCode: "verification_reconciliation_failed" } : {}) };
}

type ScheduledPayload = {
  scheduledId: string;
  messageId: string;
  senderUid: string;
  recipientUid: string;
  matchId: string;
  content: string;
  replyTo?: string | null;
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
      const failed = await db.batch([
        db.prepare("UPDATE durable_jobs SET status='dead',locked_at=NULL,last_error='invalid_payload',updated_at=? WHERE id=? AND locked_at=?").bind(nowIso(), row.id, attemptAt),
        db.prepare("UPDATE scheduled_messages SET status='failed' WHERE id=? AND status='scheduled' AND changes()=1").bind(payload?.scheduledId || ""),
      ]);
      if (!failed[0]?.meta?.changes) continue;
      degraded = true;
      continue;
    }
    const latest = await db.prepare("SELECT status FROM scheduled_messages WHERE id=?").bind(payload.scheduledId).first<{ status: string }>();
    if (!latest || latest.status !== "scheduled") {
      await db.prepare("UPDATE durable_jobs SET status='dead',locked_at=NULL,last_error='schedule_cancelled_or_missing',updated_at=? WHERE id=? AND locked_at=?").bind(nowIso(), row.id, attemptAt).run();
      continue;
    }
    const outcome = await deliverScheduledMessage({
      matchId: payload.matchId,
      senderUid: payload.senderUid,
      recipientUid: payload.recipientUid,
      messageId: payload.messageId,
      content: payload.content,
      replyTo: payload.replyTo,
    });
    const finished = nowIso();
    if (outcome === "delivered") {
      const completed = await db.batch([
        db.prepare("UPDATE durable_jobs SET status='done',locked_at=NULL,last_error='',updated_at=? WHERE id=? AND locked_at=?").bind(finished, row.id, attemptAt),
        db.prepare("UPDATE scheduled_messages SET status='delivered',delivered_at=? WHERE id=? AND status='scheduled' AND changes()=1").bind(finished, payload.scheduledId),
      ]);
      if (completed[0]?.meta?.changes) count++;
      continue;
    }
    if (outcome === "rejected") {
      await db.batch([
        db.prepare("UPDATE durable_jobs SET status='dead',locked_at=NULL,last_error='conversation_no_longer_available',updated_at=? WHERE id=? AND locked_at=?").bind(finished, row.id, attemptAt),
        db.prepare("UPDATE scheduled_messages SET status='failed' WHERE id=? AND status='scheduled' AND changes()=1").bind(payload.scheduledId),
      ]);
      continue;
    }
    const attempts = Number(row.attempts || 0) + 1;
    const dead = attempts >= Number(row.max_attempts || 8);
    const backoff = Math.min(60 * 60_000, 5_000 * 2 ** Math.min(attempts, 9));
    const retried = await db.batch([
      db.prepare(`UPDATE durable_jobs SET status=?,run_at=?,locked_at=NULL,last_error='delivery_temporarily_unavailable',updated_at=? WHERE id=? AND locked_at=?`)
        .bind(dead ? "dead" : "queued", new Date(now + backoff).toISOString(), finished, row.id, attemptAt),
      db.prepare("UPDATE scheduled_messages SET status='failed' WHERE id=? AND status='scheduled' AND changes()=1 AND ?=1").bind(payload.scheduledId, dead ? 1 : 0),
    ]);
    if (!retried[0]?.meta?.changes) continue;
    degraded = true;
  }
  return { count, degraded };
}

type PushNotifyPayload = { uid?: string; toUid?: string; kind: string; notificationId?: string; supportMessageId?: string; notificationCategory?: string; title?: string; body?: string; url?: string; matchId?: string; fromUid?: string; name?: string; planId?: string; paymentId?: string; expiresAt?: string; targetDeviceIds?: string[]; retryLegacyKinds?: Array<"web" | "fcm">; extraData?: Record<string, string> };

/** Delivery jobs for notification email, host actions and failed pushes. Retries are
 * scoped to the installations that failed so already-accepted devices do not
 * receive duplicates when one provider target is unavailable. */
async function processNotificationDeliveryJobs(now: number, kind: "push_notify" | "notification_email" | "billing_notification"): Promise<{ count: number; degraded: boolean }> {
  const db = getDB();
  const current = new Date(now).toISOString();
  const stale = new Date(now - STALE_LOCK_MS).toISOString();
  const due = await db.prepare(`SELECT id,kind,payload_json,attempts,max_attempts FROM durable_jobs
    WHERE kind=? AND ((status='queued' AND run_at<=?) OR (status='running' AND locked_at<=?))
    ORDER BY run_at LIMIT 50`).bind(kind, current, stale).all<{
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
    if (!payload || !toUid || (kind === "push_notify" ? typeof payload.kind !== "string" :
      kind === "billing_notification" ? !payload.planId || !payload.paymentId || !payload.expiresAt :
        !(typeof payload.notificationId === "string" || (payload.kind === "support_reply" && typeof payload.supportMessageId === "string")))) {
      await db.prepare("UPDATE durable_jobs SET status='dead',locked_at=NULL,last_error='invalid_payload',updated_at=? WHERE id=? AND locked_at=?").bind(finished, row.id, attemptAt).run();
      degraded = true;
      continue;
    }
    let deliveredOk = false;
    let retryPayload = payload;
    try {
      if (kind === "billing_notification") {
        const member = await db.prepare("SELECT 1 FROM profiles WHERE uid=?").bind(toUid).first();
        if (member) await notifyPlan(toUid, payload.planId!, payload.paymentId!, payload.expiresAt!);
        deliveredOk = true;
      } else if (kind === "notification_email") {
        if (payload.kind === "support_reply" && payload.supportMessageId) {
          const reply = await db.prepare(`SELECT m.message,m.ticket_id,p.email FROM support_ticket_messages m
            JOIN support_tickets t ON t.id=m.ticket_id JOIN profiles p ON p.uid=t.uid
            WHERE m.id=? AND m.author_role='support' AND t.uid=?`)
            .bind(payload.supportMessageId, toUid).first<{ message: string; ticket_id: string; email: string | null }>();
          deliveredOk = !reply?.email || await sendTransactionalEmail({
            to: reply.email, subject: "Your Meetzo support request", heading: "Meetzo support replied",
            paragraphs: [`Ticket: ${reply.ticket_id}`, reply.message],
            idempotencyKey: `support-reply/${payload.supportMessageId}`,
          });
        } else {
          deliveredOk = await deliverNotificationEmail(toUid, payload.notificationId!);
        }
      } else if (payload.notificationId && !(await canDeliverNotificationPush(toUid, payload.notificationCategory, payload.notificationId))) {
        deliveredOk = true;
      } else {
        const result = await dispatchPush({ toUid, kind: payload.kind, title: payload.title, body: payload.body, url: payload.url, matchId: payload.matchId, fromUid: payload.fromUid, name: payload.name, targetDeviceIds: payload.targetDeviceIds, retryLegacyKinds: payload.retryLegacyKinds, extraData: payload.extraData, categoryPreferencesChecked: Boolean(payload.notificationId) });
        if (result.deferUntil) {
          await db.prepare("UPDATE durable_jobs SET status='queued',attempts=MAX(0,attempts-1),run_at=?,locked_at=NULL,last_error='',updated_at=? WHERE id=? AND locked_at=?")
            .bind(result.deferUntil, finished, row.id, attemptAt).run();
          continue;
        }
        deliveredOk = result.ok && !result.retryable;
        if (result.retryable) retryPayload = { ...payload, targetDeviceIds: result.retryDeviceIds, retryLegacyKinds: result.retryLegacyKinds };
      }
    } catch {
      deliveredOk = false;
    }
    if (deliveredOk) {
      const completed = await db.prepare("UPDATE durable_jobs SET status='done',locked_at=NULL,last_error='',updated_at=? WHERE id=? AND locked_at=?").bind(finished, row.id, attemptAt).run();
      if (completed.meta?.changes) count++;
      continue;
    }
    const attempts = Number(row.attempts || 0) + 1;
    const dead = attempts >= Number(row.max_attempts || 5);
    const backoff = Math.min(60 * 60_000, 5_000 * 2 ** Math.min(attempts, 9));
    await db.prepare("UPDATE durable_jobs SET status=?,payload_json=?,run_at=?,locked_at=NULL,last_error='notification_delivery_temporarily_unavailable',updated_at=? WHERE id=? AND locked_at=?")
      .bind(dead ? "dead" : "queued", JSON.stringify(retryPayload), new Date(now + backoff).toISOString(), finished, row.id, attemptAt).run();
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
    FROM date_safety_plans p JOIN trusted_contacts c ON c.id=p.trusted_contact_id AND c.owner_uid=p.owner_uid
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
    // Consent and contact ownership can change after the due-list query.
    // Recheck them immediately before disclosing any plan details.
    const currentPlan = await db.prepare(`SELECT p.scheduled_at,p.venue_label,c.email,owner.full_name AS owner_name
      FROM date_safety_plans p
      JOIN trusted_contacts c ON c.id=p.trusted_contact_id AND c.owner_uid=p.owner_uid
      LEFT JOIN profiles owner ON owner.uid=p.owner_uid
      WHERE p.id=? AND p.escalation_claimed_at=? AND p.status='planned'
        AND p.trusted_contact_approved=1 AND p.escalation_sent_at IS NULL
        AND p.scheduled_at<=? AND c.revoked_at IS NULL AND c.accepted_at IS NOT NULL`)
      .bind(row.id, claim, dueBefore).first<{
        scheduled_at: string; venue_label: string | null; email: string; owner_name: string | null;
      }>();
    if (!currentPlan) {
      await db.prepare("UPDATE date_safety_plans SET escalation_claimed_at=NULL,updated_at=? WHERE id=? AND escalation_claimed_at=?")
        .bind(nowIso(), row.id, claim).run();
      continue;
    }
    const ownerName = currentPlan.owner_name || "A Meetzo member";
    const sent = await sendTransactionalEmail({
      to: currentPlan.email,
      subject: "Missed date safety check-in",
      heading: "A check-in is overdue",
      paragraphs: [
        `${ownerName} enabled this alert for a specific date plan and has not checked in yet.`,
        `Planned date: ${new Date(currentPlan.scheduled_at).toLocaleString("en", { timeZone: "UTC", timeZoneName: "short" })}.`,
        currentPlan.venue_label ? `Shared meeting place: ${currentPlan.venue_label}.` : "No meeting place was included in the shared plan.",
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

async function pruneWorkerHistory(now: number): Promise<{ count: number; degraded: boolean }> {
  const cutoff = new Date(now - 7 * 86400_000).toISOString();
  const failureCutoff = new Date(now - 30 * 86400_000).toISOString();
  const result = await getDB().prepare(`DELETE FROM ecosystem_job_runs WHERE id IN (
    SELECT id FROM ecosystem_job_runs WHERE (status='ok' AND started_at<?)
      OR (status IN ('failed','degraded') AND started_at<?)
    ORDER BY started_at LIMIT 500
  )`).bind(cutoff, failureCutoff).run();
  return { count: Number(result.meta?.changes ?? 0), degraded: false };
}

/** A renewable database lease coordinates periodic and manual full sweeps
 * across API instances sharing the same database. Individual jobs retain their
 * own claims and can still be run independently. */
export async function processEcosystemWorkers(now = Date.now()): Promise<{ processed: number; status: string }> {
  const db = getDB();
  const owner = crypto.randomUUID();
  const leaseMs = 5 * 60_000;
  const acquired = await db.prepare(`INSERT INTO ecosystem_worker_leases(name,owner_id,expires_at)
    VALUES('sweep',?,?) ON CONFLICT(name) DO UPDATE SET owner_id=excluded.owner_id,
    expires_at=excluded.expires_at WHERE ecosystem_worker_leases.expires_at<=?`)
    .bind(owner, Date.now() + leaseMs, Date.now()).run();
  if (Number(acquired.meta?.changes ?? 0) !== 1) return { processed: 0, status: "busy" };
  let renewal: Promise<void> = Promise.resolve();
  let leaseHealthy = true;
  const heartbeat = setInterval(() => {
    renewal = renewal.then(async () => {
      const result = await db.prepare("UPDATE ecosystem_worker_leases SET expires_at=? WHERE name='sweep' AND owner_id=?")
        .bind(Date.now() + leaseMs, owner).run();
      if (Number(result.meta?.changes ?? 0) !== 1) leaseHealthy = false;
    }).catch(() => { leaseHealthy = false; });
  }, 30_000);
  heartbeat.unref?.();
  try {
    const result = await runEcosystemSweep(now);
    await renewal;
    return leaseHealthy ? result : { ...result, status: "degraded" };
  } finally {
    clearInterval(heartbeat);
    await renewal;
    await db.prepare("DELETE FROM ecosystem_worker_leases WHERE name='sweep' AND owner_id=?")
      .bind(owner).run().catch(() => {});
  }
}

async function runEcosystemSweep(now: number): Promise<{ processed: number; status: string }> {
  const db = getDB();
  const id = crypto.randomUUID(), started = new Date(now).toISOString();
  await db.prepare("INSERT INTO ecosystem_job_runs(id,worker,started_at,status,processed,error_code) VALUES(?,'ecosystem',?,'running',0,'')")
    .bind(id, started).run();
  try {
    type Result = { count: number; degraded: boolean };
    const tasks: Array<[string, () => Promise<Result>]> = [
      ["messages", () => processDueMessages(now)],
      ["checkins", () => processMissedCheckins(now)],
      ["scheduled_checkins", () => processScheduledDateCheckins(now)],
      ["message_retention", () => purgeExpiredMessages(now)],
      ["push_notify", () => processNotificationDeliveryJobs(now, "push_notify")],
      ["notification_email", () => processNotificationDeliveryJobs(now, "notification_email")],
      ["billing_notification", () => processNotificationDeliveryJobs(now, "billing_notification")],
      ["media_delete", () => processMediaDeletionJobs(now)],
      ["broadcasts", () => processNotificationBroadcasts(now)],
      ["digests", () => processNotificationDigests(now)],
      ["notification_retention", () => processNotificationRetention(now)],
      ["meetup_reminders", () => processMeetupReminders(now)],
      ["meetup_expiry", () => processMeetupExpiry(now)],
      ["webhooks", () => processWebhookDeliveries(now)],
      ["spotlight", () => processSpotlightExpiry(now)],
      ["album_grants", () => processAlbumGrantExpiry(now)],
      ["stories", () => purgeExpiredStories(now)],
      ["time_capsules", async () => ({ count: await processDueTimeCapsules(), degraded: false })],
      ["dating_pauses", async () => ({ count: await processDueDatingPauses(), degraded: false })],
      ["legal_holds", () => processExpiredLegalHolds(now)],
      ["dsar_slas", () => processDsarSlas(now)],
      ["retention_policies", () => processRetentionPolicies(now)],
      ["account_deletions", () => processDueAccountDeletions(now)],
      ["run_history_retention", () => pruneWorkerHistory(now)],
      ["export_expiry", () => processExportExpiry(now)],
    ];
    // Await every task, even when one fails, before allowing the next sweep.
    const results = await Promise.all(tasks.map(async ([worker, run]) => {
      const startedAt = Date.now();
      try {
        const result = await run();
        return { worker, ...result, durationMs: Date.now() - startedAt };
      } catch (error) {
        return { worker, count: 0, degraded: true, durationMs: Date.now() - startedAt,
          errorCode: error instanceof Error ? error.name.slice(0, 80) : "unknown" };
      }
    }));
    const processed = results.reduce((sum, result) => sum + result.count, 0);
    const status = results.some((result) => result.degraded) ? "degraded" : "ok";
    await db.prepare("UPDATE ecosystem_job_runs SET finished_at=?,status=?,processed=?,details_json=? WHERE id=?")
      .bind(nowIso(), status, processed, JSON.stringify(results), id).run();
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
  | "notification_email"
  | "billing_notification"
  | "media_delete"
  | "notifications"
  | "meetups"
  | "webhooks"
  | "spotlight"
  | "stories"
  | "time_capsules"
  | "dating_pauses"
  | "legal_holds"
  | "dsar_slas"
  | "retention_policies"
  | "scheduled_checkins"
  | "message_retention"
  | "broadcasts"
  | "digests"
  | "notification_retention"
  | "meetup_reminders"
  | "meetup_expiry"
  | "album_grants"
  | "account_deletions"
  | "run_history_retention"
  | "export_expiry";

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
      case "run_history_retention": result = await pruneWorkerHistory(now); break;
      case "export_expiry": result = await processExportExpiry(now); break;
      case "scheduled_checkins": result = await processScheduledDateCheckins(now); break;
      case "message_retention": result = await purgeExpiredMessages(now); break;
      case "broadcasts": result = await processNotificationBroadcasts(now); break;
      case "digests": result = await processNotificationDigests(now); break;
      case "notification_retention": result = await processNotificationRetention(now); break;
      case "meetup_reminders": result = await processMeetupReminders(now); break;
      case "meetup_expiry": result = await processMeetupExpiry(now); break;
      case "album_grants": result = await processAlbumGrantExpiry(now); break;
      case "account_deletions": result = await processDueAccountDeletions(now); break;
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
        result = await processNotificationDeliveryJobs(now, "push_notify");
        break;
      case "notification_email":
        result = await processNotificationDeliveryJobs(now, "notification_email");
        break;
      case "billing_notification":
        result = await processNotificationDeliveryJobs(now, "billing_notification");
        break;
      case "media_delete":
        result = await processMediaDeletionJobs(now);
        break;
      case "notifications": {
        const [b, d, r, e, billing] = await Promise.all([
          processNotificationBroadcasts(now),
          processNotificationDigests(now),
          processNotificationRetention(now),
          processNotificationDeliveryJobs(now, "notification_email"),
          processNotificationDeliveryJobs(now, "billing_notification"),
        ]);
        result = { count: b.count + d.count + r.count + e.count + billing.count, degraded: b.degraded || d.degraded || r.degraded || e.degraded || billing.degraded };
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
      .prepare("UPDATE ecosystem_job_runs SET finished_at=?,status=?,processed=?,details_json=? WHERE id=?")
      .bind(nowIso(), status, result.count, JSON.stringify([{ worker, ...result, durationMs: Math.max(0, Date.now() - now) }]), id)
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
    activeSweep = processEcosystemWorkers().catch((error) => {
      console.error("ecosystem worker startup failed:", error instanceof Error ? error.name : "unknown");
    }).finally(() => { running = false; activeSweep = null; });
  };
  run();
  timer = setInterval(run, POLL_MS);
  timer.unref?.();
}

export async function stopEcosystemWorkers(): Promise<void> {
  if (timer) clearInterval(timer);
  timer = null;
  await activeSweep;
}
