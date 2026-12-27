import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "meetzo-notification-outbox-"));
process.env.DB_PATH = join(dir, "test.sqlite");
const { getDB, closeDB } = await import("../src/server/env.js");
try {
  const { runMigrations } = await import("../src/migrate.js");
  const { createNotification, canDeliverNotificationPush, deliverNotificationEmail } = await import("../src/server/notifications.js");
  const { nextPushDeliveryTime } = await import("../src/server/pushDispatch.js");
  const quiet = { quietHours: { enabled: true, start: "22:00", end: "07:00", timeZone: "UTC" } };
  assert.equal(nextPushDeliveryTime(quiet, new Date("2026-12-27T23:30:00Z")), "2026-12-28T07:00:00.000Z");
  assert.equal(nextPushDeliveryTime(quiet, new Date("2026-12-27T10:00:00Z")), null);
  assert.equal(nextPushDeliveryTime({ quietHours: { ...quiet.quietHours, timeZone: "America/New_York" } },
    new Date("2026-03-08T04:30:00Z")), "2026-03-08T11:00:00.000Z", "DST changes are respected");
  runMigrations(process.env.DB_PATH);
  const db = getDB().raw;
  const input = { uid: "member", category: "match" as const, kind: "match_created", title: "New match", dedupeKey: "match:one" };
  const first = await createNotification(input);
  assert.ok(first?.created);
  assert.equal((await createNotification(input))?.created, false);
  const jobs = db.prepare("SELECT payload_json FROM durable_jobs WHERE kind='push_notify'").all() as Array<{ payload_json: string }>;
  assert.equal(jobs.length, 1);
  const payload = JSON.parse(jobs[0].payload_json);
  assert.equal(payload.notificationId, first.id);
  assert.equal(await canDeliverNotificationPush("member", payload.notificationCategory, first.id), true);
  assert.equal(await canDeliverNotificationPush("other", payload.notificationCategory, first.id), false);
  assert.equal(await canDeliverNotificationPush("member", "billing", first.id), false);
  db.prepare("UPDATE notifications SET archived_at=? WHERE id=?").run(new Date().toISOString(), first.id);
  assert.equal(await canDeliverNotificationPush("member", payload.notificationCategory, first.id), false);
  db.prepare("UPDATE notifications SET archived_at=NULL,expires_at=? WHERE id=?")
    .run("2000-01-01T00:00:00.000Z", first.id);
  assert.equal(await canDeliverNotificationPush("member", payload.notificationCategory, first.id), false);
  db.prepare("UPDATE notifications SET expires_at=NULL WHERE id=?").run(first.id);
  const stamp = new Date().toISOString();
  db.prepare(`INSERT INTO notification_preferences(uid,in_app_json,push_json,email_json,digest_frequency,digest_hour,created_at,updated_at)
    VALUES(?, '{}', '{"match":false}', '{}', 'off', 9, ?, ?)` ).run("member", stamp, stamp);
  assert.equal(await canDeliverNotificationPush("member", "match", first.id), false);
  db.prepare("INSERT INTO profiles(uid,full_name,email,created_at,updated_at) VALUES('member','Member','member@example.com',?,?)").run(stamp, stamp);
  db.prepare("UPDATE notification_preferences SET email_json='{\"match\":true}' WHERE uid='member'").run();
  const emailed = await createNotification({ ...input, dedupeKey: "match:email", email: true, push: false });
  assert.ok(emailed?.created);
  assert.equal((await createNotification({ ...input, dedupeKey: "match:email", email: true, push: false }))?.created, false);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM durable_jobs WHERE kind='notification_email'").get() as { n: number }).n, 1);
  db.prepare("UPDATE notification_preferences SET email_json='{}' WHERE uid='member'").run();
  assert.equal(await deliverNotificationEmail("member", emailed.id), true, "disabled email is skipped without contacting the provider");
  db.exec("CREATE TRIGGER reject_push BEFORE INSERT ON durable_jobs BEGIN SELECT RAISE(ABORT, 'queue unavailable'); END");
  await assert.rejects(createNotification({ ...input, uid: "other", dedupeKey: "match:two" }));
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE uid='other'").get() as { n: number }).n, 0);
  console.log("notification outbox ok");
} finally {
  closeDB();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
