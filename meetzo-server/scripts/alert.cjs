#!/usr/bin/env node
/**
 * Ops alert for a failed systemd unit.
 *
 * Backups are only worth having if a failure is noticed. Until now a failed
 * `meetzo-backup.service` wrote last-status.json and exited 1, and nobody read
 * either: the retention sweep would happily prune every remaining snapshot 14
 * days later and the first hint of trouble would be a restore that cannot find
 * a file. This script is wired as `OnFailure=` on the backup and restore-drill
 * units, so a failure reaches the operator's inbox (and Telegram, when a chat
 * id is configured) within minutes.
 *
 * It never fails the unit further: whatever happens, it exits 0 — the original
 * non-zero exit of the backup is the fact systemd should record.
 *
 * Manual run:  node scripts/alert.cjs --unit=meetzo-backup.service --test
 */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const APP_DIR = path.join(__dirname, "..");
const BACKUP_DIR = process.env.BACKUP_DIR || "/opt/meetzo/backups";
const STATE_FILE = path.join(BACKUP_DIR, ".last-alert.json");
// The same unit failing every hour should not mean an email every hour.
const REPEAT_WINDOW_MS = 6 * 60 * 60 * 1000;

const args = process.argv.slice(2);
const arg = (name, fallback = "") => {
  const flag = `--${name}=`;
  const hit = args.find((a) => a.startsWith(flag));
  return hit ? hit.slice(flag.length) : fallback;
};

const unit = arg("unit", "unknown unit");
const isTest = args.includes("--test");

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function ageOf(iso) {
  const at = new Date(iso).getTime();
  if (!Number.isFinite(at)) return "unknown";
  const mins = Math.round((Date.now() - at) / 60000);
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

function newestSnapshot() {
  try {
    const files = fs.readdirSync(BACKUP_DIR)
      .filter((f) => /^meetzo-\d{8}-\d{6}\.db$/.test(f))
      .sort();
    const file = files[files.length - 1];
    if (!file) return "no snapshot on disk";
    const stamp = file.match(/(\d{8})-(\d{6})/);
    const when = stamp
      ? `${stamp[1].slice(0, 4)}-${stamp[1].slice(4, 6)}-${stamp[1].slice(6, 8)} ${stamp[2].slice(0, 2)}:${stamp[2].slice(2, 4)} UTC`
      : file;
    return `${file} (${when}, ${Math.round(fs.statSync(path.join(BACKUP_DIR, file)).size / 1024 / 1024)} MB, ${files.length} set(s) kept)`;
  } catch (err) {
    return `backup directory unreadable: ${err.message}`;
  }
}

/**
 * Recipients: OPS_ALERT_EMAIL wins, otherwise the mailboxes behind ADMIN_UIDS.
 * Nothing personal is hardcoded in the repository.
 */
function recipients() {
  const explicit = (process.env.OPS_ALERT_EMAIL || "")
    .split(",")
    .map((e) => e.trim())
    .filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
  if (explicit.length) return explicit;

  const adminUids = (process.env.ADMIN_UIDS || "").split(",").map((u) => u.trim()).filter(Boolean);
  if (!adminUids.length) return [];
  try {
    const Database = require("better-sqlite3");
    const db = new Database(process.env.DB_PATH || path.join(APP_DIR, "data", "meetzo.db"), { readonly: true });
    const rows = db.prepare(`SELECT email FROM profiles WHERE uid IN (${adminUids.map(() => "?").join(",")})`).all(...adminUids);
    db.close();
    return rows.map((r) => String(r.email || "").trim()).filter(Boolean);
  } catch {
    return [];
  }
}

function lastLines(unitName, count = 6) {
  try {
    const { execFileSync } = require("node:child_process");
    return execFileSync("journalctl", ["-u", unitName, "-n", String(count), "--no-pager", "-p", "warning"], {
      encoding: "utf8",
      timeout: 4000,
    }).split("\n").filter((l) => l.trim() && !l.startsWith("No journal")).join("\n");
  } catch {
    return "(journal not readable by this service)";
  }
}

async function main() {
  const status = readJson(path.join(BACKUP_DIR, "last-status.json"));
  const failedStatus = status && status.ok === false ? status : null;
  const headline = failedStatus ? failedStatus.error : `${unit} exited non-zero`;

  const body = [
    `Unit:      ${unit}`,
    `Detected:  ${new Date().toISOString()}`,
    `Failure:   ${headline}`,
    failedStatus ? `Since:     ${ageOf(failedStatus.at)}` : "",
    "",
    `Newest snapshot: ${newestSnapshot()}`,
    "",
    "Last log lines:",
    lastLines(unit),
    "",
    "What to do:",
    "  ssh -i <key> ubuntu@<vm>   sudo systemctl start meetzo-backup.service",
    "  cat /opt/meetzo/backups/last-status.json",
    "  journalctl -u meetzo-backup.service -n 40 --no-pager",
  ].filter((l) => l !== undefined).join("\n");

  const subject = `[meetzo] ${isTest ? "test alert: " : ""}${unit} failed`;

  const targets = recipients();
  const sent = [];

  if (process.env.RESEND_API_KEY && targets.length) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: process.env.RESEND_FROM || process.env.OTP_FROM_EMAIL || "Meetzo <onboarding@resend.dev>",
          to: targets,
          subject,
          text: body,
        }),
        signal: AbortSignal.timeout(15000),
      });
      sent.push(`email:${res.ok ? "ok" : `http ${res.status}`}`);
    } catch (err) {
      sent.push(`email:failed (${err.message})`);
    }
  } else {
    sent.push(`email:skipped (${process.env.RESEND_API_KEY ? "no recipients configured" : "no RESEND_API_KEY"})`);
  }

  if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_OPS_CHAT_ID) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: process.env.TELEGRAM_OPS_CHAT_ID,
          text: `${subject}\n\n${body}`,
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(10000),
      });
      sent.push(`telegram:${res.ok ? "ok" : `http ${res.status}`}`);
    } catch (err) {
      sent.push(`telegram:failed (${err.message})`);
    }
  } else {
    sent.push("telegram:skipped (TELEGRAM_OPS_CHAT_ID not set)");
  }

  // Record the alert so a unit that keeps failing does not keep mailing.
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify({ unit, at: new Date().toISOString(), sent: sent.join(", ") }, null, 2), { mode: 0o600 });
  } catch {
    /* best effort */
  }

  console.log(`[alert] ${subject} -> ${sent.join(", ")}`);
}

// Never mask the original failure, and never loop: exit 0 whatever happens.
const gate = (() => {
  if (isTest) return true;
  const state = readJson(STATE_FILE);
  if (!state) return true;
  if (state.unit !== unit) return true;
  const at = new Date(state.at).getTime();
  return !Number.isFinite(at) || Date.now() - at >= REPEAT_WINDOW_MS;
})();

if (!gate) {
  console.log(`[alert] suppressed — ${unit} was already alerted about within ${REPEAT_WINDOW_MS / 3600000}h`);
} else {
  main().catch((err) => console.error(`[alert] unexpected: ${err.message}`)).finally(() => process.exit(0));
}
