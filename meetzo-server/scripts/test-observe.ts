/**
 * Behaviour contract for the observation layer: `npm run test:observe`.
 *
 * These are the tables that were empty in production while the API was busy
 * serving traffic, because their only writer lived in a Cloudflare worker /
 * Vercel route that the static web export cannot run. The tests are about the
 * properties that make those dashboards honest: that every sign-in leaves
 * exactly one row, that a device the account has used before is never called
 * new, that a first login never alerts, that the path aggregation cannot be
 * flooded by per-user URLs, and that the retention sweep actually reclaims rows
 * instead of silently growing a 10 GB analytics table on a free-tier disk.
 *
 * Runs against the real migrations applied to a temporary database file, which
 * is deleted on the way out — no fixtures are left behind.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { D1DatabaseAdapter } from "../src/db/d1.js";
import { runMigrations } from "../src/migrate.js";
import {
  normalizeTrafficPath,
  queueTraffic,
  flushTraffic,
  recordEmailBroadcast,
  recordLoginEvent,
  runRetentionSweep,
} from "../src/server/observe.js";

let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail?: string): void {
  if (ok) { passed++; console.log(`PASS  ${name}`); }
  else { failed++; console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`); }
}

const tmpDb = path.join(os.tmpdir(), `meetzo-observe-test-${process.pid}.db`);
for (const suffix of ["", "-wal", "-shm"]) {
  try { fs.rmSync(`${tmpDb}${suffix}`, { force: true }); } catch { /* not there yet */ }
}

async function main(): Promise<void> {
  runMigrations(tmpDb);
  const db = new D1DatabaseAdapter(tmpDb);

  try {
    await db.prepare(
      "INSERT INTO profiles (uid, email, full_name, created_at, updated_at) VALUES (?, ?, ?, datetime('now'), datetime('now'))"
    ).bind("u_alert", "alert@example.com", "Alertable").run();
    await db.prepare(
      "INSERT INTO profiles (uid, full_name, created_at, updated_at) VALUES (?, ?, datetime('now'), datetime('now'))"
    ).bind("u_noemail", "No Email").run();

    const day = "2026-11-05";
    const at = (minutes: number) => `${day}T09:${String(minutes).padStart(2, "0")}:00.000Z`;

    // ---- login_logs -------------------------------------------------------
    const first = await recordLoginEvent(db, {
      uid: "u_alert", device: "Chrome on Windows", ip: "1.1.1.1", country: "IN", createdAt: at(1),
    });
    check("first sign-in is recorded", first.logged);
    check("first sign-in does not alert (nobody to compare against)", first.alertDue === false);

    const count1 = await db.prepare("SELECT COUNT(*) AS c FROM login_logs WHERE uid = 'u_alert'").first<{ c: number }>();
    check("one row per sign-in", Number(count1?.c) === 1, `rows=${count1?.c}`);

    const again = await recordLoginEvent(db, {
      uid: "u_alert", device: "Chrome on Windows", ip: "1.1.1.1", country: "IN", createdAt: at(5),
    });
    check("a returning device is not called new", again.alertDue === false);

    const moved = await recordLoginEvent(db, {
      uid: "u_alert", device: "Firefox on Linux", ip: "1.1.1.1", country: "IN", createdAt: at(9),
    });
    check("a different device on an existing account alerts", moved.alertDue === true);

    const settled = await recordLoginEvent(db, {
      uid: "u_alert", device: "Firefox on Linux", ip: "1.1.1.1", country: "IN", createdAt: at(12),
    });
    check("the alerted device is remembered, not re-alerted", settled.alertDue === false);

    const newIp = await recordLoginEvent(db, {
      uid: "u_alert", device: "Chrome on Windows", ip: "8.8.8.8", country: "US", createdAt: at(15),
    });
    check("a new IP from a known device counts as new", newIp.alertDue === true);

    const anonymous = await recordLoginEvent(db, {
      uid: "u_noemail", device: "Android", ip: "2.2.2.2", country: "", createdAt: at(1),
    });
    check("an account with no email is still logged", anonymous.logged);
    check("an account with no email cannot be alerted", anonymous.alertDue === false);

    // A device last used before the retention window is, from the account's
    // point of view, brand new again.
    await db.prepare(
      "INSERT INTO login_logs (uid, device, ip, country, created_at) VALUES (?, ?, ?, ?, ?)"
    ).bind("u_alert", "Old laptop", "9.9.9.9", "DE", "2020-01-01T00:00:00.000Z").run();
    const stale = await recordLoginEvent(db, {
      uid: "u_alert", device: "Old laptop", ip: "9.9.9.9", country: "DE", createdAt: at(20),
    });
    check("a device older than the memory window alerts again", stale.alertDue === true);

    const deviceRow = await db.prepare(
      "SELECT device, ip, country FROM login_logs WHERE created_at = ?"
    ).bind(at(20)).first<{ device: string; ip: string; country: string }>();
    check("device, ip and country are stored verbatim",
      deviceRow?.device === "Old laptop" && deviceRow?.ip === "9.9.9.9" && deviceRow?.country === "DE");

    // ---- traffic paths ----------------------------------------------------
    check("uuid segments collapse", normalizeTrafficPath("/api/admin/user-detail/3f2a9b1c-77d7-4b0f-9d3a-1c2b3d4e5f60") === "/api/admin/user-detail/:id");
    check("numeric segments collapse, file names do not", normalizeTrafficPath("/photos/42/1024.jpg") === "/photos/:id/1024.jpg");
    check("numeric id segments collapse", normalizeTrafficPath("/api/matches/1024/messages") === "/api/matches/:id/messages");
    check("ordinary paths are untouched", normalizeTrafficPath("/api/discover") === "/api/discover");
    check("path length is capped", normalizeTrafficPath("/api/" + "a".repeat(400)).length <= 120);

    const beforeTraffic = Number((await db.prepare("SELECT COUNT(*) AS c FROM traffic_log").first<{ c: number }>())?.c ?? 0);
    // Recent means recent at run time: a pinned calendar date silently ages
    // past the 7-day retention window and the sweep then deletes it.
    const recentMinute = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
    queueTraffic({ method: "GET", path: "/api/discover", status: 200, country: "IN", ms: 41, created_at: recentMinute(30) });
    queueTraffic({ method: "POST", path: "/api/swipe", status: 429, country: "US", ms: 7, created_at: recentMinute(31) });
    await flushTraffic(db);
    const afterTraffic = Number((await db.prepare("SELECT COUNT(*) AS c FROM traffic_log").first<{ c: number }>())?.c ?? 0);
    check("a batched flush writes every queued request in one statement", afterTraffic - beforeTraffic === 2, `delta=${afterTraffic - beforeTraffic}`);
    await flushTraffic(db);
    const afterEmptyFlush = Number((await db.prepare("SELECT COUNT(*) AS c FROM traffic_log").first<{ c: number }>())?.c ?? 0);
    check("the queue drains (an empty flush writes nothing)", afterEmptyFlush === afterTraffic);

    // ---- email_log --------------------------------------------------------
    await recordEmailBroadcast({
      senderUid: "u_alert", subject: "We fixed the deck", body: "x".repeat(9_000), recipients: 128,
    }, db);
    const emailRow = await db.prepare("SELECT sender_uid, subject, recipient_count, length(body) AS len FROM email_log").first<{ sender_uid: string; subject: string; recipient_count: number; len: number }>();
    check("a broadcast is auditable", emailRow?.sender_uid === "u_alert" && emailRow?.subject === "We fixed the deck");
    check("the recipient count is recorded", Number(emailRow?.recipient_count) === 128);
    check("the stored body is bounded", Number(emailRow?.len) <= 5_000, `len=${emailRow?.len}`);

    // ---- retention --------------------------------------------------------
    const isoOld = "2020-01-01T00:00:00.000Z";
    await db.prepare("INSERT INTO traffic_log (method, path, status, country, ms, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind("GET", "/api/ancient", 200, "IN", 1, isoOld).run();
    await db.prepare("INSERT INTO events (uid, name, page, locale, data, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind("u_alert", "swipe", "/deck", "en", "{}", isoOld).run();
    // An expired rate-limit window must go; a live one must stay. The column
    // carries TEXT affinity, which is exactly why the sweep casts it.
    await db.prepare("INSERT INTO rate_limits (key, count, window_start, window_seconds) VALUES (?, ?, ?, ?)")
      .bind("expired-key", 1, String(Date.now() - 10 * 60_000), 60).run();
    await db.prepare("INSERT INTO rate_limits (key, count, window_start, window_seconds) VALUES (?, ?, ?, ?)")
      .bind("live-key", 1, String(Date.now()), 60).run();

    const swept = await runRetentionSweep(db);
    check("the sweep prunes ancient traffic", swept.traffic >= 1, JSON.stringify(swept));
    check("the sweep prunes expired rate-limit windows", swept.rateLimits === 1, JSON.stringify(swept));
    check("a live rate-limit window survives",
      (await db.prepare("SELECT COUNT(*) AS c FROM rate_limits WHERE key = 'live-key'").first<{ c: number }>())?.c === 1);
    check("ancient traffic rows are gone",
      (await db.prepare("SELECT COUNT(*) AS c FROM traffic_log WHERE created_at = ?").bind(isoOld).first<{ c: number }>())?.c === 0);
    check("ancient events are gone",
      (await db.prepare("SELECT COUNT(*) AS c FROM events WHERE created_at = ?").bind(isoOld).first<{ c: number }>())?.c === 0);
    check("recent traffic survives the sweep",
      (await db.prepare("SELECT COUNT(*) AS c FROM traffic_log WHERE path = '/api/discover'").first<{ c: number }>())?.c === 1);
    check("the login history survives its own sweep",
      (await db.prepare("SELECT COUNT(*) AS c FROM login_logs WHERE uid = 'u_alert'").first<{ c: number }>())!.c >= 6);
  } finally {
    db.close();
    for (const suffix of ["", "-wal", "-shm"]) {
      try { fs.rmSync(`${tmpDb}${suffix}`, { force: true }); } catch { /* already gone */ }
    }
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
